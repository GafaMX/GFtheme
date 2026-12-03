import { afterEach, describe, expect, it } from "vitest";
import { fireEvent, waitFor } from "@testing-library/react";
import { createGafaSdk, type GafaSdk } from "../runtime";
import { clearStoredToken } from "../client/tokenStorage";

const CONFIG = { apiBaseUrl: "https://example.gafa.fit", companyId: 80, publicClientId: "demo-client" };
const CASA_ONZE = { ...CONFIG, companyId: 146 };

let sdk: GafaSdk | null = null;

function mountCalendar(
  view: "day" | "week",
  options?: { companyId?: number; showWeekMeetingNotes?: boolean },
) {
  sdk = createGafaSdk(
    { ...CONFIG, companyId: options?.companyId ?? CONFIG.companyId },
    { useMockClient: true },
  );
  const root = document.createElement("div");
  document.body.appendChild(root);
  sdk.mountCalendar(root, {
    view,
    allowViewChange: false,
    ...(options?.showWeekMeetingNotes !== undefined
      ? { showWeekMeetingNotes: options.showWeekMeetingNotes }
      : {}),
  });
  return root;
}

describe("notas extra de la clase en el calendario", () => {
  afterEach(() => {
    sdk?.unmountAll();
    sdk = null;
    document.body.innerHTML = "";
    clearStoredToken();
  });

  it("en vista de día pinta una sola línea bajo el nombre, sin la i compacta", async () => {
    const root = mountCalendar("day");

    await waitFor(() => {
      const desc = root.querySelector(".gafa-meeting-desc");
      expect(desc?.textContent).toContain("Trae toalla y zapatos de indoor");
      expect(root.querySelector(".gafa-meeting-extra")).toBeNull();
    });
  });

  it("en semana la i se puede enfocar y muestra la nota sin abrir la reserva", async () => {
    const root = mountCalendar("week");

    await waitFor(() => {
      expect(root.querySelector("button.gafa-meeting-extra")).toBeTruthy();
    });
    const info = root.querySelector<HTMLButtonElement>("button.gafa-meeting-extra")!;
    const tip = document.getElementById(info.getAttribute("aria-controls")!)!;
    expect(info.getAttribute("aria-label")).toMatch(/^Información de la clase: .+/);
    expect(info.parentElement?.closest("button")).toBeNull();
    expect(root.querySelector(".gafa-meeting-desc")).toBeNull();
    expect(tip.hidden).toBe(true);

    info.focus();
    expect(document.activeElement).toBe(info);
    fireEvent.click(info);
    expect(info.getAttribute("aria-expanded")).toBe("true");
    expect(tip.hidden).toBe(false);
    expect(tip.textContent).toContain("Trae toalla y zapatos de indoor");
    expect(document.querySelector(".gafa-reservation-overlay")).toBeNull();
    fireEvent.keyDown(info, { key: "Escape" });
    expect(tip.hidden).toBe(true);
  });

  it("si la clase no trae nota, no pinta línea ni i", async () => {
    const root = mountCalendar("day");

    await waitFor(() => {
      expect(root.querySelectorAll(".gafa-meeting-card").length).toBeGreaterThan(1);
    });

    const cards = Array.from(root.querySelectorAll(".gafa-meeting-card"));
    const withoutNotes = cards.filter((card) => !card.querySelector(".gafa-meeting-desc"));
    expect(withoutNotes.length).toBeGreaterThan(0);
  });

  it("Casa Onze en semana pinta el texto bajo el nombre y quita la i", async () => {
    const root = mountCalendar("week", { companyId: CASA_ONZE.companyId });

    await waitFor(() => {
      expect(root.querySelector(".gafa-meeting-desc")?.textContent).toContain(
        "Trae toalla y zapatos de indoor",
      );
    });

    expect(root.querySelector(".gafa-meeting-extra")).toBeNull();
    expect(root.querySelector(".gafa-meeting-card[data-week-notes='inline']")).toBeTruthy();
    const withoutNotes = Array.from(root.querySelectorAll(".gafa-meeting-card")).filter(
      (card) => !card.querySelector(".gafa-meeting-desc"),
    );
    expect(withoutNotes.length).toBeGreaterThan(0);
  });

  it("Casa Onze en día sigue igual: una línea, sin i", async () => {
    const root = mountCalendar("day", { companyId: CASA_ONZE.companyId });

    await waitFor(() => {
      const desc = root.querySelector(".gafa-meeting-desc");
      expect(desc?.textContent).toContain("Trae toalla y zapatos de indoor");
      expect(root.querySelector(".gafa-meeting-extra")).toBeNull();
      expect(root.querySelector(".gafa-meeting-card[data-compact='true']")).toBeNull();
    });
  });

  it("SHOW_WEEK_MEETING_NOTES prende el texto en otra marca", async () => {
    const root = mountCalendar("week", { companyId: 80, showWeekMeetingNotes: true });

    await waitFor(() => {
      expect(root.querySelector(".gafa-meeting-desc")?.textContent).toContain(
        "Trae toalla y zapatos de indoor",
      );
    });
    expect(root.querySelector(".gafa-meeting-extra")).toBeNull();
  });

  it("false explícito deja la i aunque sea Casa Onze", async () => {
    const root = mountCalendar("week", { companyId: 146, showWeekMeetingNotes: false });

    await waitFor(() => {
      expect(root.querySelector(".gafa-meeting-extra")).toBeTruthy();
    });
    expect(root.querySelector(".gafa-meeting-desc")).toBeNull();
  });
});
