import { cleanup, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import type { GafaClient, UserMembership, UserProfile } from "../client/types";
import { ProfileWidget } from "./ProfileWidget";

beforeAll(() => {
  if (typeof globalThis.ResizeObserver === "undefined") {
    globalThis.ResizeObserver = class {
      observe() {}
      unobserve() {}
      disconnect() {}
    } as typeof ResizeObserver;
  }
});

afterEach(() => cleanup());

const profile: UserProfile = { id: 1, name: "Ada Cliente", email: "ada@buq.test", storeCreditTotal: "0" };

function mockClient(memberships: UserMembership[]): GafaClient {
  return {
    getProfile: async () => profile,
    listBrands: async () => [{ id: 86, name: "Fitspin", slug: "fitspin" }],
    listUserCredits: async () => [],
    listUserMemberships: async () => memberships,
    listUserReservations: async () => [],
    listUserPurchases: async () => [],
    listLocations: async () => [],
    listServices: async () => [],
    listStaff: async () => [],
    listCombos: async () => [],
    listMemberships: async () => [],
    listMeetings: async () => [],
    listRegistrationFields: async () => [],
    cancelReservation: async () => undefined,
    logout: () => undefined,
  } as unknown as GafaClient;
}

function renderBalance(memberships: UserMembership[], language?: string) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 0 } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <ProfileWidget client={mockClient(memberships)} brandSlug="fitspin" initialTab="balance" language={language} />
    </QueryClientProvider>,
  );
}

const base: UserMembership = { id: 9, name: "Ilimitada mensual", expiresAt: "2027-01-02", brandSlug: "fitspin", autoRenews: true };
const withBilling: UserMembership = {
  ...base,
  nextPayment: { date: "2027-01-02", amount: 1299, currency: "MXN" },
  card: { brand: "visa", last4: "4242" },
};

describe("perfil: Próximo cobro y Tarjeta en la membresía", () => {
  it("sale con fecha, monto, marca y últimos 4 cuando gafa.fit los manda", async () => {
    const { container } = renderBalance([withBilling]);
    await screen.findByText("Ilimitada mensual");
    const block = container.querySelector("[data-membership-billing]");
    expect(block).not.toBeNull();
    const text = (block?.textContent ?? "").replace(/\s/g, " ");
    expect(text).toContain("Próximo cobro");
    expect(text).toContain("2 de enero de 2027");
    expect(text).toContain("MXN 1,299.00");
    expect(text).toContain("Tarjeta");
    expect(text).toContain("Visa •••• 4242");
    expect(block?.closest("article")?.textContent).toContain("Ilimitada mensual");
  });

  it("NO sale si la respuesta no trae los campos (aunque haya expiresAt y precio)", async () => {
    const { container } = renderBalance([base]);
    await screen.findByText("Ilimitada mensual");
    expect(container.querySelector("[data-membership-billing]")).toBeNull();
    expect(screen.queryByText("Próximo cobro")).toBeNull();
    expect(screen.queryByText("Tarjeta")).toBeNull();
    // «Vence el» sigue siendo solo vencimiento.
    expect(screen.getByText(/^Vence el /)).toBeTruthy();
  });

  it("solo tarjeta, o solo próximo cobro, muestra solo esa parte", async () => {
    renderBalance([{ ...base, card: { last4: "1111" } }]);
    await screen.findByText("Ilimitada mensual");
    expect(screen.getByText("Tarjeta")).toBeTruthy();
    expect(screen.queryByText("Próximo cobro")).toBeNull();
    cleanup();
    renderBalance([{ ...base, nextPayment: withBilling.nextPayment }]);
    await screen.findByText("Ilimitada mensual");
    expect(screen.getByText("Próximo cobro")).toBeTruthy();
    expect(screen.queryByText("Tarjeta")).toBeNull();
  });

  it("usa el idioma del SDK", async () => {
    renderBalance([withBilling], "en");
    expect(await screen.findByText("Next charge")).toBeTruthy();
    expect(screen.getByText("Card")).toBeTruthy();
    expect(screen.getByText("January 2, 2027")).toBeTruthy();
    cleanup();
    renderBalance([withBilling], "fr");
    expect(await screen.findByText("Prochain prélèvement")).toBeTruthy();
    expect(screen.getByText("Carte")).toBeTruthy();
  });

  it("no hay «Cancelar membresía»", async () => {
    renderBalance([withBilling]);
    await screen.findByText("Ilimitada mensual");
    expect(screen.queryByText(/Cancelar membresía/)).toBeNull();
  });
});
