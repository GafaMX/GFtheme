import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, waitFor, within } from "@testing-library/react";
import { createGafaSdk, type GafaSdk } from "../runtime";
import { createMockGafaClient } from "../client/gafaClient";
import { clearStoredToken } from "../client/tokenStorage";
import type { GafaClient, Meeting } from "../client/types";
import { addDays, parseIsoDate, todayIsoInZone, toIsoDate } from "./calendarRange";

const CONFIG = { apiBaseUrl: "https://example.gafa.fit", companyId: 80, publicClientId: "demo-client" };
const BRAND_TZ = "America/Mexico_City";

let sdk: GafaSdk | null = null;

function meetingOn(iso: string, passed: boolean, id: number): Meeting {
  return {
    id,
    name: passed ? "Finalizada" : "Disponible",
    startsAt: `${iso}T08:00:00-06:00`,
    timezone: BRAND_TZ,
    passed,
    brandSlug: "fitspin",
    availability: passed ? "sold-out" : "available",
    available: passed ? 0 : 6,
    capacity: 12,
    location: { id: 1, name: "Polanco", slug: "polanco", brandSlug: "fitspin" },
    service: { id: 1, name: "BICICLETA" },
  };
}

function clientWithMeetings(meetings: Meeting[]): GafaClient {
  const base = createMockGafaClient();
  return {
    ...base,
    listBrands: async () => [{ id: 80, name: "Fitspin", slug: "fitspin", timeZone: BRAND_TZ }],
    listLocations: async () => [{ id: 1, name: "Polanco", slug: "polanco", brandSlug: "fitspin" }],
    listMeetings: async () => meetings,
    getMeeting: async ({ meetingId }) => meetings.find((item) => Number(item.id) === Number(meetingId)) ?? null,
  };
}

describe("ventana semanal desde hoy", () => {
  afterEach(() => {
    sdk?.unmountAll();
    sdk = null;
    document.body.innerHTML = "";
    clearStoredToken();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it.each([[639, "Día", "Semana"], [640, "Semana", "Día"]])(
    "a %i px parte en %s y conserva la elección de %s",
    async (width, defaultView, chosenView) => {
      const viewport = vi.spyOn(window, "innerWidth", "get").mockReturnValue(width);
      sdk = createGafaSdk(CONFIG, { useMockClient: true });
      const root = document.createElement("div");
      document.body.appendChild(root);
      sdk.mountCalendar(root, { view: "week" });
      const calendar = within(root);
      const initial = await calendar.findByRole("button", { name: defaultView, pressed: true });
      const other = calendar.getByRole("button", { name: chosenView, pressed: false });
      fireEvent.click(other);
      viewport.mockReturnValue(width === 639 ? 640 : 639);
      fireEvent(window, new Event("resize"));
      expect(initial.getAttribute("aria-pressed")).toBe("false");
      expect(other.getAttribute("aria-pressed")).toBe("true");
    },
  );

  it.each([
    ["es-MX", "Mié 2 de dic"],
    ["en-GB", "Wed 2 Dec"],
    ["fr-CA", "Mer. 2 déc."],
  ])("usa el locale de estudio %s y capitaliza solo el inicio", async (language, label) => {
    vi.setSystemTime(new Date(2026, 11, 2, 12));
    sdk = createGafaSdk({ ...CONFIG, language }, { useMockClient: true });
    const root = document.createElement("div");
    document.body.appendChild(root);
    sdk.mountCalendar(root, { view: "day" });

    await waitFor(() => {
      expect(root.querySelector(".gafa-calendar-date-button strong")?.textContent).toBe(label);
    });
  });

  it.each([
    ["en-GB", "Mo Tu We Th Fr Sa Su"],
    ["fr-CA", "lu ma me je ve sa di"],
    ["es-ES", "L M X J V S D"],
    ["es-MX", "lu ma mi ju vi sá do"],
  ])("muestra encabezados únicos de lunes a domingo para %s", async (language, expected) => {
    sdk = createGafaSdk({ ...CONFIG, language }, { useMockClient: true });
    const root = document.createElement("div");
    document.body.appendChild(root);
    sdk.mountCalendar(root, { view: "day" });

    await waitFor(() => expect(root.querySelector(".gafa-calendar-date-button")).toBeTruthy());
    fireEvent.click(root.querySelector(".gafa-calendar-date-button")!);
    const headings = Array.from(root.querySelectorAll(".gafa-datepicker__weekdays span"));
    expect(headings.map((heading) => heading.textContent)).toEqual(expected.split(" "));
  });

  it.each([
    ["es", "1 lugar", "40 lugares"],
    ["en", "1 spot", "40 spots"],
    ["fr", "1 place", "40 places"],
  ])("muestra disponibilidad en singular y plural en %s", async (language, singular, plural) => {
    const tomorrow = toIsoDate(addDays(parseIsoDate(todayIsoInZone(new Date(), BRAND_TZ)), 1));
    const meetings = [
      { ...meetingOn(tomorrow, false, 101), available: 1, capacity: 40 },
      { ...meetingOn(tomorrow, false, 102), available: 40, capacity: 40 },
    ];
    sdk = createGafaSdk({ ...CONFIG, language }, { client: clientWithMeetings(meetings) });
    const root = document.createElement("div");
    document.body.appendChild(root);
    sdk.mountCalendar(root, { view: "week", allowViewChange: false });

    const calendar = within(root);
    expect(await calendar.findByText(singular)).toBeTruthy();
    expect(calendar.getByText(plural)).toBeTruthy();
    expect(calendar.queryByText("40/40")).toBeNull();
  });

  it("pinta 7 columnas que empiezan hoy, no el lunes civil", async () => {
    sdk = createGafaSdk(CONFIG, { useMockClient: true });
    const root = document.createElement("div");
    document.body.appendChild(root);
    sdk.mountCalendar(root, { view: "week", allowViewChange: false });

    await waitFor(() => {
      expect(root.querySelectorAll(".gafa-week-grid [data-iso]").length).toBe(7);
    });

    const columns = [...root.querySelectorAll(".gafa-week-grid [data-iso]")];
    const today = toIsoDate(new Date());
    expect(columns[0]?.getAttribute("data-iso")).toBe(today);
    expect(columns[6]?.getAttribute("data-iso")).toBe(toIsoDate(addDays(new Date(), 6)));
  });

  it("si el día de consulta ya está Finalizada, esa columna no aparece", async () => {
    const todayIso = todayIsoInZone(new Date(), BRAND_TZ);
    const tomorrowIso = toIsoDate(addDays(parseIsoDate(todayIso), 1));
    sdk = createGafaSdk(CONFIG, { client: clientWithMeetings([meetingOn(todayIso, true, 1), meetingOn(tomorrowIso, false, 2)]) });
    const root = document.createElement("div");
    document.body.appendChild(root);
    sdk.mountCalendar(root, { view: "week", allowViewChange: false });

    await waitFor(() => {
      expect(root.querySelectorAll(".gafa-week-grid [data-iso]").length).toBe(7);
    });

    const columns = [...root.querySelectorAll(".gafa-week-grid [data-iso]")];
    expect(columns.map((node) => node.getAttribute("data-iso"))).not.toContain(todayIso);
    expect(columns[0]?.getAttribute("data-iso")).toBe(tomorrowIso);
    expect(columns[6]?.getAttribute("data-iso")).toBe(toIsoDate(addDays(parseIsoDate(tomorrowIso), 6)));
  });
});
