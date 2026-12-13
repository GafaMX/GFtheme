import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { configFromDraft, draftFromConfig } from "../../../../sdk-hub/public/configModel.js";
import { createMockGafaClient } from "../client/gafaClient";
import { clearStoredToken } from "../client/tokenStorage";
import type { Meeting } from "../client/types";
import { resolveSdkLocale } from "../locale";
import { createGafaSdk, type GafaSdk } from "../runtime";
import { availabilityLabel, formatCalendarDay } from "./calendarCopy";

let sdk: GafaSdk | undefined;

const spanishLabels = [
  "Día", "Semana", "Hoy", "Filtros", "Fecha", "Horario", "Disponibilidad", "Ubicación",
  "Continuar reserva", "Seguir viendo horarios", "Clase llena", "Unirme a la lista de espera",
  "Elige tu lugar en el mapa", "Reservar con mi paquete", "Casi listo", "Inicia sesión para reservar",
  "Iniciar sesión", "Crear cuenta", "Contraseña", "Entrar", "¿Olvidaste tu contraseña?",
  "Todos", "Servicio", "Franja horaria", "Sin horarios", "Detalle de reserva", "Cerrar reserva",
];

function expectLocalized(root: HTMLElement) {
  for (const label of spanishLabels) {
    expect(within(root).queryAllByText(label), label).toHaveLength(0);
    expect(within(root).queryAllByLabelText(label), label).toHaveLength(0);
  }
}

function mountCalendar(language: string) {
  const client = createMockGafaClient();
  const starts = new Date();
  starts.setUTCDate(starts.getUTCDate() + 1);
  starts.setUTCHours(16, 0, 0, 0);
  const available: Meeting = {
    id: 10,
    name: "Sculpt",
    startsAt: starts.toISOString(),
    brandSlug: "demo-studio",
    location: { id: 1, name: "Roma Norte", slug: "roma-norte" },
    service: { id: 1, name: "Sculpt" },
    staff: { id: 1, name: "Ana" },
    available: 12,
    capacity: 12,
    hasSeatMap: true,
  };
  const meetings: Meeting[] = [
    available,
    { ...available, id: 11, name: "Flow", service: { id: 2, name: "Flow" }, available: 1 },
    { ...available, id: 12, name: "Power", service: { id: 3, name: "Power" }, available: 0 },
    { ...available, id: 13, name: "Core", service: { id: 4, name: "Core" }, available: 0, waitlistAvailable: true },
  ];
  sdk = createGafaSdk({
    ...configFromDraft({}, { ...draftFromConfig({}), language }),
    companyId: 80,
    analyticsEnabled: false,
  }, {
    client: {
      ...client,
      listMeetings: async () => meetings,
      getMeeting: async ({ meetingId }) => meetings.find(({ id }) => id === Number(meetingId)) ?? null,
      getReservationContext: async (input) => {
        const context = await client.getReservationContext!(input);
        return {
          ...context,
          seatMap: input.meetingId === 11 ? undefined : context.seatMap,
          paymentOptions: [{ id: "pack", kind: "credit", name: "Flow Pack", remaining: 5 }],
        };
      },
    },
  });
  const root = document.createElement("div");
  document.body.appendChild(root);
  sdk.mountCalendar(root, { view: "week", filters: { location: true } });
  return root;
}

afterEach(() => {
  sdk?.unmountAll();
  sdk = undefined;
  clearStoredToken();
  document.body.innerHTML = "";
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("idioma del calendario configurado desde el Hub", () => {
  it.each([
    {
      language: "en", day: "Day", week: "Week", today: "Today", filters: "Filters",
      location: "Location", availability: "Availability", full: "Class full",
      waitlist: "Join the waitlist", continue: "Continue booking", browse: "Keep browsing classes",
      login: "Sign in to book", register: "Create account", password: "Password",
      email: "Email", submit: "Sign in", forgot: "Forgot your password?", recovery: "Reset your password",
      chooseSpot: "Choose your spot on the map", bookSpot: "Book spot 1", usePackage: "Book with my package",
    },
    {
      language: "fr", day: "Jour", week: "Semaine", today: "Aujourd’hui", filters: "Filtres",
      location: "Lieu", availability: "Disponibilité", full: "Cours complet",
      waitlist: "Rejoindre la liste d’attente", continue: "Continuer la réservation", browse: "Continuer à consulter les horaires",
      login: "Connectez-vous pour réserver", register: "Créer un compte", password: "Mot de passe",
      email: "Adresse e-mail", submit: "Se connecter", forgot: "Mot de passe oublié ?", recovery: "Réinitialisez votre mot de passe",
      chooseSpot: "Choisissez votre place sur le plan", bookSpot: "Réserver la place 1", usePackage: "Réserver avec mon forfait",
    },
  ])("renderiza calendario, reserva y acceso en $language", async (copy) => {
    const root = within(mountCalendar(copy.language));
    await root.findByText("Sculpt", undefined, { timeout: 5_000 });
    expect(root.getByRole("button", { name: copy.day })).toBeTruthy();
    expect(root.getByRole("button", { name: copy.week })).toBeTruthy();
    expect(root.getByRole("button", { name: copy.today })).toBeTruthy();
    fireEvent.click(root.getByRole("button", { name: copy.filters }));
    expect(root.getByRole("combobox", { name: copy.location })).toBeTruthy();
    expectLocalized(document.body);
    fireEvent.click(root.getByRole("button", { name: copy.filters }));

    for (const [className, action] of [["Power", copy.full], ["Core", copy.waitlist]]) {
      fireEvent.click(root.getByText(className));
      const dialog = within(await screen.findByRole("dialog", { name: className }));
      expect(dialog.getByRole("button", { name: action })).toBeTruthy();
      expectLocalized(screen.getByRole("dialog"));
      fireEvent.click(dialog.getByRole("button", { name: copy.browse }));
    }

    fireEvent.click(root.getByText("Sculpt"));
    const details = within(await screen.findByRole("dialog", { name: "Sculpt" }));
    expect(details.getByText(copy.location)).toBeTruthy();
    expect(details.getByText(copy.availability)).toBeTruthy();
    expectLocalized(screen.getByRole("dialog"));
    fireEvent.click(details.getByRole("button", { name: copy.continue }));

    const auth = within(await screen.findByRole("dialog", { name: copy.login }));
    expect(auth.getByRole("button", { name: copy.register })).toBeTruthy();
    expect(auth.getByLabelText(copy.email)).toBeTruthy();
    expect(auth.getByLabelText(copy.password)).toBeTruthy();
    expectLocalized(screen.getByRole("dialog"));
    fireEvent.click(auth.getByRole("button", { name: copy.forgot }));
    expect(await screen.findByRole("dialog", { name: copy.recovery })).toBeTruthy();
    expectLocalized(screen.getByRole("dialog"));
    fireEvent.click(auth.getByRole("button", { name: /^←/ }));
    fireEvent.change(auth.getByLabelText(copy.email), { target: { value: "demo@example.com" } });
    fireEvent.change(auth.getByLabelText(copy.password), { target: { value: "demo-password" } });
    const form = auth.getByLabelText(copy.password).closest("form")!;
    fireEvent.click(within(form).getByRole("button", { name: copy.submit }));

    const signedIn = within(await screen.findByRole("dialog", { name: "Sculpt" }));
    const chooseSpot = await signedIn.findByRole("button", { name: copy.chooseSpot });
    expect((chooseSpot as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(signedIn.getAllByRole("option")[0]);
    expect(signedIn.getByRole("button", { name: copy.bookSpot })).toBeTruthy();
    expectLocalized(screen.getByRole("dialog"));
    fireEvent.click(signedIn.getByRole("button", { name: copy.browse }));

    fireEvent.click(root.getByText("Flow"));
    const packageBooking = within(await screen.findByRole("dialog", { name: "Flow" }));
    expect(await packageBooking.findByRole("button", { name: copy.usePackage })).toBeTruthy();
    expectLocalized(screen.getByRole("dialog"));
  }, 15_000);

  it("adapta la vista inicial al contenedor y conserva la elección manual", async () => {
    let width = 390;
    let onResize: () => void = () => {};
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(() => new DOMRect(0, 0, width, 0));
    vi.stubGlobal("innerWidth", 1280);
    vi.stubGlobal("ResizeObserver", class {
      constructor(callback: () => void) { onResize = callback; }
      observe() {}
      disconnect() {}
    });

    const root = within(mountCalendar("es"));
    await waitFor(() => expect(root.getByRole("button", { name: "Día", pressed: true })).toBeTruthy());
    width = 900;
    act(onResize);
    expect(root.getByRole("button", { name: "Semana", pressed: true })).toBeTruthy();
    fireEvent.click(root.getByRole("button", { name: "Día" }));
    act(onResize);
    expect(root.getByRole("button", { name: "Día", pressed: true })).toBeTruthy();
  });
});

describe("fechas y disponibilidad localizadas", () => {
  it("mantiene la fecha corta en español", () => {
    expect(formatCalendarDay(new Date("2026-12-13T12:00:00Z"), resolveSdkLocale("es"), "UTC")).toBe("Dom 13 de dic");
  });

  it("distingue aforo completo de lugares restantes y maneja el singular", () => {
    const meeting: Meeting = { id: 1, name: "Sculpt", capacity: 12, available: 12 };
    expect(availabilityLabel(meeting, "es", "es-MX")).toBe("12 lugares");
    expect(availabilityLabel({ ...meeting, available: 2 }, "es", "es-MX")).toBe("Quedan 2");
    expect(availabilityLabel({ ...meeting, available: 1 }, "es", "es-MX")).toBe("Queda 1");
    expect(availabilityLabel({ ...meeting, available: 1 }, "fr", "fr")).toBe("Il reste 1 place");
  });
});
