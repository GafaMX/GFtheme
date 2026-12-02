import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, waitFor, within } from "@testing-library/react";
import { createGafaSdk, type GafaSdk } from "./runtime";
import { createMockGafaClient } from "./client/gafaClient";
import { clearStoredToken, writeStoredToken } from "./client/tokenStorage";

const CONFIG = { apiBaseUrl: "https://example.gafa.fit", companyId: 80, publicClientId: "demo-client" };

let sdk: GafaSdk | null = null;

function boot(config: Partial<typeof CONFIG & { language: string; locale: string }> = {}): GafaSdk {
  sdk = createGafaSdk({ ...CONFIG, ...config }, { useMockClient: true });
  return sdk;
}

describe("Comprar desde la cuenta abre el fancy", () => {
  afterEach(() => {
    sdk?.unmountAll();
    sdk = null;
    document.body.innerHTML = "";
    clearStoredToken();
    localStorage.clear();
  });

  it("el CTA Comprar de Mis compras abre paquetes / membresías / productos", async () => {
    writeStoredToken("token-de-prueba");
    boot().openAccount();

    await waitFor(() => {
      expect(document.querySelector(".gafa-account-modal")?.textContent).toContain("Compras");
    });

    const purchasesTab = Array.from(document.querySelectorAll("button")).find(
      (button) => button.textContent?.trim() === "Compras",
    );
    expect(purchasesTab).toBeTruthy();
    fireEvent.click(purchasesTab!);

    await waitFor(() => {
      expect(document.querySelector('[aria-label="Comprar paquetes"]')).toBeTruthy();
    });

    fireEvent.click(document.querySelector('[aria-label="Comprar paquetes"]')!);

    await waitFor(() => {
      const checkout = document.querySelector(".gafa-checkout-overlay");
      expect(checkout).toBeTruthy();
      expect(checkout?.textContent).toMatch(/Paquetes/);
      expect(checkout?.textContent).toMatch(/Membresías/);
    });
  });
});

describe("inicio y disponibilidad del calendario", () => {
  afterEach(() => {
    sdk?.unmountAll();
    sdk = null;
    document.body.innerHTML = "";
    clearStoredToken();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  function mountCalendar(config: Parameters<typeof boot>[0] = {}, props: Parameters<GafaSdk["mountCalendar"]>[1] = {}) {
    const host = document.createElement("div");
    document.body.appendChild(host);
    boot(config).mountCalendar(host, props);
    return within(host);
  }

  it.each([[599, "Día"], [600, "Semana"]] as const)("a %i px arranca en vista %s", async (width, view) => {
    vi.stubGlobal("innerWidth", width);
    const calendar = mountCalendar({}, { view: "week" });
    const active = await calendar.findByRole("button", { name: view, pressed: true });
    fireEvent.click(await calendar.findByRole("button", { name: view === "Día" ? "Semana" : "Día" }));
    expect(active.getAttribute("aria-pressed")).toBe("false");
  });

  it("la fecha del 2 de diciembre conserva la preposición en minúscula", async () => {
    vi.setSystemTime(new Date(2026, 11, 2, 8));
    const calendar = mountCalendar({ locale: "es-ES" });
    expect(await calendar.findByRole("button", { name: "Mié 2 de dic" })).toBeTruthy();
  });

  it("conserva la región indicada en language y localiza la fecha", async () => {
    vi.setSystemTime(new Date(2026, 11, 2, 8));
    const calendar = mountCalendar({ language: "en-GB" });
    expect(await calendar.findByRole("button", { name: "Wed 2 Dec" })).toBeTruthy();
  });

  it("muestra el aforo disponible sin fracciones antes y después de una reserva", async () => {
    vi.setSystemTime(new Date(2026, 11, 2, 6));
    const client = createMockGafaClient();
    const listMeetings = client.listMeetings;
    client.listMeetings = async (...args) => {
      const classes = await listMeetings(...args);
      return classes.map((meeting, index) => ({
        ...meeting,
        available: index === 0 ? 40 : 39,
        capacity: 40,
        availability: "available",
      }));
    };
    sdk = createGafaSdk(CONFIG, { client });
    const host = document.createElement("div");
    document.body.appendChild(host);
    sdk.mountCalendar(host);
    const calendar = within(host);
    expect(await calendar.findByText("40 lugares")).toBeTruthy();
    expect(await calendar.findByText("Quedan 39")).toBeTruthy();
    expect(calendar.queryByText(/40\/40|39\/40/)).toBeNull();
  });

  it.each([
    ["es", "Lista de espera"],
    ["en", "Waitlist"],
    ["fr", "Liste d’attente"],
  ])("traduce la píldora de lista de espera al idioma %s", async (language, label) => {
    const calendar = mountCalendar({ language });
    const pill = await calendar.findByText(label);
    expect(pill.closest(".gafa-meeting-card[data-waitlist='true']")).toBeTruthy();
  });
});
