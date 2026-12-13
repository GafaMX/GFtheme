import { afterEach, describe, expect, it, vi } from "vitest";
import { waitFor } from "@testing-library/react";
import { createGafaSdk, type GafaSdk } from "../runtime";
import { createMockGafaClient } from "../client/gafaClient";
import { clearStoredToken } from "../client/tokenStorage";
import type { GafaClient, Meeting } from "../client/types";
import { addDays, toIsoDate } from "./calendarRange";

const CONFIG = { apiBaseUrl: "https://example.gafa.fit", companyId: 80, publicClientId: "demo-client" };
let sdk: GafaSdk | null = null;

function meetingOn(iso: string, id: number): Meeting {
  return {
    id,
    name: "Disponible",
    startsAt: `${iso}T23:00:00-06:00`,
    timezone: "America/Mexico_City",
    passed: false,
    brandSlug: "bikla",
    availability: "available",
    available: 6,
    capacity: 12,
    location: { id: 355, name: "Centro", slug: "centro", brandSlug: "bikla", calendarDays: 9 },
    service: { id: 1, name: "BICI" },
  };
}

describe("el calendario pide /meetings una sola vez por sede al cargar", () => {
  afterEach(() => {
    sdk?.unmountAll();
    sdk = null;
    document.body.innerHTML = "";
    clearStoredToken();
  });

  it("horizonte + ventana visible + ventana siguiente = 1 request", async () => {
    const today = new Date();
    const meetings = [0, 1, 2, 3].map((offset, index) => meetingOn(toIsoDate(addDays(today, offset)), 100 + index));
    const listMeetings = vi.fn(async () => meetings);
    const client: GafaClient = {
      ...createMockGafaClient(),
      listBrands: async () => [{ id: 1, name: "Bikla", slug: "bikla", timeZone: "America/Mexico_City" }],
      listLocations: async () => [{ id: 355, name: "Centro", slug: "centro", brandSlug: "bikla", calendarDays: 9 }],
      listMeetings,
    };

    sdk = createGafaSdk(CONFIG, { client });
    const root = document.createElement("div");
    document.body.appendChild(root);
    sdk.mountCalendar(root, { view: "day", allowViewChange: false });

    await waitFor(() => {
      expect(root.textContent).toContain("6/12 lugares");
    });
    // Margen para que el prefetch de la ventana siguiente tuviera oportunidad de disparar.
    await new Promise((resolve) => setTimeout(resolve, 300));

    expect(listMeetings).toHaveBeenCalledTimes(1);
  });
});
