import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { createGafaSdk, type GafaSdk } from "./runtime";
import { clearStoredToken, writeStoredToken } from "./client/tokenStorage";

const CONFIG = { apiBaseUrl: "https://example.gafa.fit", companyId: 80, publicClientId: "demo-client" };

let sdk: GafaSdk | null = null;

function boot(): GafaSdk {
  sdk = createGafaSdk(CONFIG, { useMockClient: true });
  return sdk;
}

/** El detalle de la clase (y el gate de login) viven en el overlay de reserva. */
function overlayText() {
  return document.querySelector(".gafa-reservation-overlay")?.textContent ?? "";
}

describe("openReservation", () => {
  afterEach(() => {
    sdk?.unmountAll();
    sdk = null;
    document.body.innerHTML = "";
    clearStoredToken();
    localStorage.clear();
  });

  it("abre el detalle de una clase por id, sin calendario montado", async () => {
    writeStoredToken("token-de-prueba");
    boot().openReservation({ meetingId: 1, brandSlug: "demo-studio", locationSlug: "roma-norte" });

    await waitFor(() => {
      expect(overlayText()).toContain("Detalle de reserva");
      expect(overlayText()).toContain("Coach Demo");
      expect(overlayText()).toContain("Ubicación");
      expect(overlayText()).toContain("Trae toalla y zapatos de indoor");
    });
    const hero = document.querySelector(".gafa-reservation-hero");
    const title = hero?.querySelector("#reservation-title");
    const notes = hero?.querySelector(".gafa-reservation-notes");
    expect(notes?.textContent).toContain("Trae toalla y zapatos de indoor");
    expect(title?.nextElementSibling).toBe(notes);
    expect(document.querySelector(".gafa-reservation-summary + .gafa-reservation-notes")).toBeNull();
  });

  it.each([
    ["en", "Location"],
    ["fr", "Lieu"],
    ["es", "Ubicación"],
  ] as const)("openReservation usa el idioma %s del SDK en el detalle", async (language, locationLabel) => {
    writeStoredToken("token-de-prueba");
    sdk = createGafaSdk({ ...CONFIG, language }, { useMockClient: true });
    sdk.openReservation({ meetingId: 1, brandSlug: "demo-studio", locationSlug: "roma-norte" });

    await waitFor(() => {
      expect(overlayText()).toContain(locationLabel);
    });
    if (language !== "es") {
      expect(overlayText()).not.toContain("Ubicación");
    }
  });

  it("openReservation({ language }) pisa el idioma del SDK", async () => {
    writeStoredToken("token-de-prueba");
    sdk = createGafaSdk({ ...CONFIG, language: "en" }, { useMockClient: true });
    sdk.openReservation({
      meetingId: 1,
      language: "fr",
      brandSlug: "demo-studio",
      locationSlug: "roma-norte",
    });

    await waitFor(() => {
      expect(overlayText()).toContain("Lieu");
    });
    expect(overlayText()).not.toContain("Location");
    expect(overlayText()).not.toContain("Ubicación");
  });

  it("muestra la disponibilidad antes del login y reanuda la misma clase al entrar", async () => {
    const { createMockGafaClient } = await import("./client/gafaClient");
    const mock = createMockGafaClient();
    const getReservationContext = vi.fn(mock.getReservationContext!);
    const createReservation = vi.fn(mock.createReservation!);
    sdk = createGafaSdk(CONFIG, { client: { ...mock, getReservationContext, createReservation } });
    sdk.openReservation({ meetingId: 1 });

    const details = await screen.findByRole("dialog", { name: "Training" });
    expect(within(details).getByText("Disponibilidad")).toBeTruthy();
    expect(within(details).getByText("Quedan 8")).toBeTruthy();
    expect(within(details).queryByLabelText("Contraseña")).toBeNull();
    expect(getReservationContext).not.toHaveBeenCalled();

    fireEvent.click(within(details).getByRole("button", { name: "Continuar reserva" }));
    const login = await screen.findByRole("dialog", { name: "Inicia sesión para reservar" });
    expect(within(login).getByText("Functional Training")).toBeTruthy();
    expect(getReservationContext).not.toHaveBeenCalled();
    fireEvent.change(within(login).getByLabelText("Email"), { target: { value: "demo@example.test" } });
    fireEvent.change(within(login).getByLabelText("Contraseña"), { target: { value: "ejemplo" } });
    fireEvent.click(within(login).getByRole("button", { name: "Entrar" }));

    const resumed = await screen.findByRole("dialog", { name: "Training" });
    expect(await within(resumed).findByRole("option", { name: "Lugar 1" })).toBeTruthy();
    expect(getReservationContext).toHaveBeenCalledWith(expect.objectContaining({ meetingId: 1 }));
    expect(createReservation).not.toHaveBeenCalled();
  });

  it("una clase llena sin lista de espera muestra el cupo y no solicita login", async () => {
    boot().openReservation({
      meetingId: 42,
      meeting: { id: 42, name: "Ride", startsAt: "2026-12-02T18:00:00Z", available: 0, capacity: 40, waitlistAvailable: false },
    });

    const details = await screen.findByRole("dialog", { name: "Ride" });
    expect(within(details).getByText("Llena")).toBeTruthy();
    expect(within(details).getByRole<HTMLButtonElement>("button", { name: "Clase llena" }).disabled).toBe(true);
  });

  it("el fancy de login sale en document.body y pinta el logo del estudio", async () => {
    const trap = document.createElement("section");
    trap.style.transform = "translateZ(0)";
    document.body.appendChild(trap);

    boot().openReservation({ meetingId: 1 });
    fireEvent.click(await screen.findByRole("button", { name: "Continuar reserva" }));

    await waitFor(() => {
      const overlay = document.querySelector(".gafa-reservation-overlay");
      expect(overlay?.parentElement).toBe(document.body);
      expect(overlayText()).toContain("Inicia sesión para reservar");
    });
    await waitFor(() => {
      expect(document.querySelector(".gafa-studio-logo")?.getAttribute("src") ?? "").toContain(
        "demo-studio-logo",
      );
    });
    trap.remove();
  });

  it("el contrato viejo client.openReservationCheckout abre el mismo modal", async () => {
    writeStoredToken("token-de-prueba");
    await boot().client.openReservationCheckout({
      meetingId: 2,
      brandSlug: "demo-studio",
      locationSlug: "condesa",
    });

    await waitFor(() => {
      expect(overlayText()).toContain("Detalle de reserva");
      expect(overlayText()).toContain("Coach Ana");
    });
  });

  it("avisa cuando la clase ya no esta publicada", async () => {
    boot().openReservation({ meetingId: 404 });

    await waitFor(() => {
      expect(overlayText()).toContain("No encontramos esa clase");
    });
  });

  it("un boton [data-gf-reserve] de la pagina abre la reserva", async () => {
    writeStoredToken("token-de-prueba");
    boot().enablePurchaseButtons();

    document.body.innerHTML = `<button data-gf-reserve data-gf-meeting-id="1">Reservar</button>`;
    document.querySelector("button")?.click();

    await waitFor(() => {
      expect(overlayText()).toContain("Detalle de reserva");
      expect(overlayText()).toContain("Coach Demo");
    });
  });

  it("no apila modales: abrir otra clase reemplaza la anterior", async () => {
    writeStoredToken("token-de-prueba");
    const instance = boot();
    const first = instance.openReservation({ meetingId: 1 });
    await waitFor(() => expect(overlayText()).toContain("Coach Demo"));

    instance.openReservation({ meetingId: 2 });
    await waitFor(() => {
      expect(document.querySelectorAll(".gafa-reservation-overlay")).toHaveLength(1);
      expect(overlayText()).toContain("Coach Ana");
    });

    first.close();
    await waitFor(() => {
      expect(document.querySelectorAll(".gafa-reservation-overlay")).toHaveLength(1);
    });
  });

  it("openReservationCheckout resuelve handle y emite eventos de lifecycle", async () => {
    writeStoredToken("token-de-prueba");
    const instance = boot();
    const events: string[] = [];
    const unsubscribeOpened = instance.on("buq:checkout:opened", (event) => {
      const detail = event.detail as { context: { kind: string; meetingId?: string | number } };
      events.push(`${detail.context.kind}:${detail.context.meetingId}`);
    });
    const unsubscribeClosed = instance.on("buq:checkout:closed", (event) => {
      const detail = event.detail as { kind: string; meetingId?: string | number };
      events.push(`closed:${detail.kind}:${detail.meetingId}`);
    });

    const handle = await instance.openReservationCheckout({
      meetingId: 2,
      brandSlug: "demo-studio",
      locationSlug: "condesa",
    });

    expect(handle.type).toBe("reservation");
    expect(handle.context).toMatchObject({
      kind: "reservation",
      meetingId: 2,
      brandSlug: "demo-studio",
      locationSlug: "condesa",
    });

    await waitFor(() => {
      expect(overlayText()).toContain("Coach Ana");
      expect(events).toContain("reservation:2");
    });

    handle.close();

    await waitFor(() => {
      expect(document.querySelectorAll(".gafa-reservation-overlay")).toHaveLength(0);
      expect(events).toContain("closed:reservation:2");
    });

    unsubscribeOpened();
    unsubscribeClosed();
  });

  it.each(["failed", "disabled"])("clase llena con template %s no permite comprar para waitlist", async (mode) => {
    writeStoredToken("token-de-prueba");
    const { createMockGafaClient } = await import("./client/gafaClient");
    const mock = createMockGafaClient();
    sdk = createGafaSdk(CONFIG, { client: {
      ...mock,
      getReservationContext: async (payload) => {
        if (mode === "failed") throw new Error("Template unavailable");
        const context = await mock.getReservationContext!(payload);
        return { ...context, waitlistAvailable: false, paymentOptions: [] };
      },
    } });
    sdk.openReservation({ meetingId: 2, brandSlug: "demo-studio", locationSlug: "condesa" });
    await waitFor(() => expect(overlayText()).toContain("Clase llena"), { timeout: 5000 });
    expect(overlayText()).not.toContain("Comprar y unirme a la lista");
    const full = Array.from(document.querySelectorAll("button")).find((button) => button.textContent === "Clase llena");
    expect(full?.disabled).toBe(true);
  });

  it("en una clase llena sin crédito que aplique lleva a comprar para la waitlist", async () => {
    writeStoredToken("token-de-prueba");
    boot().openReservation({ meetingId: 2, brandSlug: "demo-studio", locationSlug: "condesa" });

    await waitFor(() => {
      expect(overlayText()).toContain("Lista de espera");
      expect(overlayText()).toContain("Comprar y unirme a la lista");
    });

    const buy = Array.from(document.querySelectorAll("button")).find((button) =>
      button.textContent?.includes("Comprar y unirme a la lista"),
    );
    expect(buy).toBeTruthy();
    buy?.click();

    await waitFor(() => {
      const checkout = document.querySelector(".gafa-checkout-overlay")?.textContent ?? "";
      expect(checkout).toMatch(/lista de espera/i);
      expect(checkout).toMatch(/Paquetes/);
    });
  });

  it("con crédito válido el CTA une a la waitlist y confirma la espera", async () => {
    writeStoredToken("token-de-prueba");
    const { createMockGafaClient } = await import("./client/gafaClient");
    const mock = createMockGafaClient();
    const client = {
      ...mock,
      getReservationContext: async (payload: Parameters<NonNullable<typeof mock.getReservationContext>>[0]) => {
        const context = await mock.getReservationContext!(payload);
        return {
          ...context,
          waitlistAvailable: true,
          paymentOptions: [
            { id: "credits--1--2099-01-01", kind: "credit" as const, name: "10 clases", remaining: 5 },
          ],
        };
      },
    };
    sdk = createGafaSdk(CONFIG, { client });
    sdk.openReservation({ meetingId: 2, brandSlug: "demo-studio", locationSlug: "condesa" });

    await waitFor(() => {
      expect(overlayText()).toContain("Unirme a la lista de espera");
    });

    const join = Array.from(document.querySelectorAll("button")).find((button) =>
      button.textContent?.includes("Unirme a la lista de espera"),
    );
    join?.click();

    await waitFor(() => {
      expect(overlayText()).toContain("Estás en la lista de espera");
    });
  });

  it("sin crédito no deja comprar hasta elegir lugar, y el checkout ancla ese lugar", async () => {
    writeStoredToken("token-de-prueba");
    const { createMockGafaClient } = await import("./client/gafaClient");
    const mock = createMockGafaClient();
    const client = {
      ...mock,
      getReservationContext: async (payload: Parameters<NonNullable<typeof mock.getReservationContext>>[0]) => {
        const context = await mock.getReservationContext!(payload);
        return { ...context, paymentOptions: [] };
      },
    };
    sdk = createGafaSdk(CONFIG, { client });
    sdk.openReservation({ meetingId: 1, brandSlug: "demo-studio", locationSlug: "roma-norte" });

    await waitFor(() => {
      expect(overlayText()).toContain("Elige tu lugar en el mapa");
    });

    const blocked = Array.from(document.querySelectorAll("button")).find((button) =>
      button.textContent?.includes("Elige tu lugar en el mapa"),
    ) as HTMLButtonElement | undefined;
    expect(blocked?.disabled).toBe(true);

    const seat = document.querySelector('[aria-label="Lugar 1"]') as HTMLButtonElement | null;
    expect(seat).toBeTruthy();
    seat?.click();

    await waitFor(() => {
      expect(overlayText()).toContain("Comprar lugar 1");
    });

    const buy = Array.from(document.querySelectorAll("button")).find((button) =>
      button.textContent?.includes("Comprar lugar 1"),
    );
    buy?.click();

    await waitFor(() => {
      const checkout = document.querySelector(".gafa-checkout-overlay")?.textContent ?? "";
      expect(checkout).toMatch(/Lugar 1/);
    });
  });

  it("con crédito manda el lugar elegido en createReservation", async () => {
    writeStoredToken("token-de-prueba");
    const { createMockGafaClient } = await import("./client/gafaClient");
    const mock = createMockGafaClient();
    const createReservation = vi.fn(async () => ({ reservationId: 99, isWaitlist: false }));
    const client = { ...mock, createReservation };
    sdk = createGafaSdk(CONFIG, { client });
    sdk.openReservation({ meetingId: 1, brandSlug: "demo-studio", locationSlug: "roma-norte" });

    await waitFor(() => {
      expect(document.querySelector('[aria-label="Lugar 1"]')).toBeTruthy();
    });
    (document.querySelector('[aria-label="Lugar 1"]') as HTMLButtonElement).click();

    await waitFor(() => {
      expect(overlayText()).toContain("Reservar lugar 1");
    });
    const reserve = Array.from(document.querySelectorAll("button")).find((button) =>
      button.textContent?.includes("Reservar lugar 1"),
    );
    reserve?.click();

    await waitFor(() => {
      expect(createReservation).toHaveBeenCalledWith(
        expect.objectContaining({ meetingId: 1, seatObjectId: 1, selectedCredit: "credits--1--2099-01-01" }),
      );
    });
  });

  it("con varios lugares reserva el lote y no pide mail", async () => {
    writeStoredToken("token-de-prueba");
    const { createMockGafaClient } = await import("./client/gafaClient");
    const mock = createMockGafaClient();
    const createReservation = vi.fn(async () => ({ reservationId: 99, isWaitlist: false }));
    const client = { ...mock, createReservation };
    sdk = createGafaSdk(CONFIG, { client });
    sdk.openReservation({ meetingId: 1, brandSlug: "demo-studio", locationSlug: "roma-norte" });

    await waitFor(() => {
      expect(document.querySelector('[aria-label="Lugar 3"]')).toBeTruthy();
    });
    for (const label of ["1", "2", "3"]) {
      const seat = document.querySelector(`[aria-label="Lugar ${label}"]`) as HTMLButtonElement;
      seat.click();
      await waitFor(() => {
        expect(seat.getAttribute("aria-selected")).toBe("true");
      });
    }

    await waitFor(() => {
      expect(overlayText()).toContain("Reservar 3 lugares");
      expect(overlayText()).toContain("Agregar invitados (2)");
    });

    const reserve = Array.from(document.querySelectorAll("button")).find((button) =>
      button.textContent?.includes("Reservar 3 lugares"),
    );
    reserve?.click();

    await waitFor(() => {
      expect(createReservation).toHaveBeenCalledWith(
        expect.objectContaining({
          meetingId: 1,
          seatObjectId: 1,
          seatObjectIds: [1, 2, 3],
          // Una sola opción válida: igual se manda explícita para que gafa.fit
          // no elija otra (membresía / primer crédito) para el lote.
          selectedCredit: "credits--1--2099-01-01",
        }),
      );
    });
  });

  it("con membresía sola e invitados manda a comprar, no reserva nativa", async () => {
    writeStoredToken("token-de-prueba");
    const { createMockGafaClient } = await import("./client/gafaClient");
    const mock = createMockGafaClient();
    const createReservation = vi.fn(async () => ({ reservationId: 99, isWaitlist: false }));
    const client = {
      ...mock,
      createReservation,
      getReservationContext: async (payload: Parameters<NonNullable<typeof mock.getReservationContext>>[0]) => {
        const context = await mock.getReservationContext!(payload);
        return {
          ...context,
          paymentOptions: [{ id: "memberships--1--2099-01-01", kind: "membership" as const, name: "Ili" }],
        };
      },
    };
    sdk = createGafaSdk(CONFIG, { client });
    sdk.openReservation({ meetingId: 1, brandSlug: "demo-studio", locationSlug: "roma-norte" });

    await waitFor(() => {
      expect(document.querySelector('[aria-label="Lugar 2"]')).toBeTruthy();
    });
    const first = document.querySelector('[aria-label="Lugar 1"]') as HTMLButtonElement;
    const second = document.querySelector('[aria-label="Lugar 2"]') as HTMLButtonElement;
    first.click();
    await waitFor(() => expect(first.getAttribute("aria-selected")).toBe("true"));
    second.click();
    await waitFor(() => expect(second.getAttribute("aria-selected")).toBe("true"));

    await waitFor(() => {
      expect(overlayText()).toContain("Comprar 2 lugares");
    });
    const buy = Array.from(document.querySelectorAll("button")).find((button) =>
      button.textContent?.includes("Comprar 2 lugares"),
    );
    buy?.click();

    await waitFor(() => {
      expect(document.querySelector(".gafa-checkout-overlay")).toBeTruthy();
    });
    expect(createReservation).not.toHaveBeenCalled();
  });
});
