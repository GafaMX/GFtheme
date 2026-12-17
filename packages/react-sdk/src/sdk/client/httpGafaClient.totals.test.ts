import { afterEach, describe, expect, it, vi } from "vitest";
import { createHttpGafaClient } from "./httpGafaClient";
import { clearStoredToken, writeStoredToken } from "./tokenStorage";

function jsonResponse(body: unknown) {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
}

function client() {
  return createHttpGafaClient({ apiBaseUrl: "https://buq.partners", companyId: 120 });
}

describe("getUserActivityTotals", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    clearStoredToken();
  });

  it("parsea el contrato real de gafa.fit (strings con comas, time_sum string y reservations_cancelled_count)", async () => {
    writeStoredToken("token-de-prueba");
    const fetchMock = vi.fn(async () =>
      jsonResponse({
        id: 415835,
        time_sum: "1495",
        favorite_staff: "MARISSA GONZÁLEZ, LESLIE MARTÍNEZ, SAY MARTINEZ",
        favorite_time: "07:10, 18:00, 06:10",
        reservations_without_cancelled_count: 38,
        reservations_cancelled_count: 9,
        attended_count: 28,
        no_show_count: 2,
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const totals = await client().getUserActivityTotals();

    expect(String(fetchMock.mock.calls[0]?.[0])).toBe("https://buq.partners/api/me/totals?only_totals=true");
    expect(totals).toEqual({
      reservedCount: 38,
      attendedCount: 28,
      noShowCount: 2,
      cancelledCount: 9,
      attendedMinutes: 1495,
      favoriteStaff: ["MARISSA GONZÁLEZ", "LESLIE MARTÍNEZ", "SAY MARTINEZ"],
      favoriteSchedules: ["07:10", "18:00", "06:10"],
    });
  });

  it("maneja respuesta null o vacía {} sin crashear", async () => {
    writeStoredToken("token-de-prueba");
    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse(null)));

    await expect(client().getUserActivityTotals()).resolves.toEqual({
      reservedCount: 0,
      attendedCount: 0,
      noShowCount: 0,
      cancelledCount: 0,
      attendedMinutes: 0,
      favoriteStaff: [],
      favoriteSchedules: [],
    });

    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse({})));

    await expect(client().getUserActivityTotals()).resolves.toEqual({
      reservedCount: 0,
      attendedCount: 0,
      noShowCount: 0,
      cancelledCount: 0,
      attendedMinutes: 0,
      favoriteStaff: [],
      favoriteSchedules: [],
    });
  });

  it("mantiene compatibilidad con arrays y llaves legacy/buq-next", async () => {
    writeStoredToken("token-de-prueba");
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        jsonResponse({
          reservations_without_cancelled_count: 10,
          attended_count: 8,
          no_show_count: 1,
          cancelled_count: 3,
          attended_minutes: 420,
          favorite_staff: ["Ana", { name: "Beto" }, { job: "Coach Carla" }],
          favorite_schedules: ["08:00", { label: "19:00" }, { name: "07:00" }],
        }),
      ),
    );

    await expect(client().getUserActivityTotals()).resolves.toEqual({
      reservedCount: 10,
      attendedCount: 8,
      noShowCount: 1,
      cancelledCount: 3,
      attendedMinutes: 420,
      favoriteStaff: ["Ana", "Beto", "Coach Carla"],
      favoriteSchedules: ["08:00", "19:00", "07:00"],
    });
  });

  it("devuelve ceros sin llamar a fetch cuando no hay token", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    await expect(client().getUserActivityTotals()).resolves.toEqual({
      reservedCount: 0,
      attendedCount: 0,
      noShowCount: 0,
      cancelledCount: 0,
      attendedMinutes: 0,
      favoriteStaff: [],
      favoriteSchedules: [],
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
