import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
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

function mockClient(memberships: UserMembership[], withCardChange = true): GafaClient {
  const base = {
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
  };
  return (withCardChange
    ? {
        ...base,
        startMembershipCardChange: vi.fn(() => new Promise(() => undefined)),
        confirmMembershipCardChange: vi.fn(),
      }
    : base) as unknown as GafaClient;
}

function renderBalance(client: GafaClient, language?: string) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 0 } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <ProfileWidget client={client} brandSlug="fitspin" initialTab="balance" language={language} />
    </QueryClientProvider>,
  );
}

const renewing: UserMembership = { id: 9, name: "Ilimitada mensual", expiresAt: "2027-01-02", brandSlug: "fitspin", autoRenews: true };
const oneOff: UserMembership = { id: 10, name: "Mes de prueba", expiresAt: "2027-01-02", brandSlug: "fitspin" };

describe("perfil: Cambiar tarjeta en la membresía", () => {
  it("sale en la membresía con cobro automático, sin pago rechazado, y abre el popup", async () => {
    const client = mockClient([renewing, oneOff]);
    renderBalance(client);

    const button = await screen.findByRole("button", { name: "Cambiar tarjeta" });
    expect(screen.getAllByRole("button", { name: "Cambiar tarjeta" })).toHaveLength(1);
    expect(button.closest("article")?.textContent).toMatch(/Ilimitada mensual/);
    expect(screen.queryByRole("button", { name: /Cancelar membresía/ })).toBeNull();

    fireEvent.click(button);
    expect(await screen.findByRole("dialog", { name: "Cambiar tarjeta" })).toBeTruthy();
    await waitFor(() =>
      expect(client.startMembershipCardChange).toHaveBeenCalledWith({ brandSlug: "fitspin", membershipId: 9 }),
    );
  });

  it("no sale si la membresía no se renueva sola o si gafa.fit no tiene el endpoint", async () => {
    renderBalance(mockClient([oneOff]));
    await screen.findByText("Mes de prueba");
    expect(screen.queryByRole("button", { name: "Cambiar tarjeta" })).toBeNull();
    cleanup();

    renderBalance(mockClient([renewing], false));
    await screen.findByText("Ilimitada mensual");
    expect(screen.queryByRole("button", { name: "Cambiar tarjeta" })).toBeNull();
  });

  it("usa el idioma del SDK en el botón", async () => {
    renderBalance(mockClient([renewing]), "en");
    expect(await screen.findByRole("button", { name: "Change card" })).toBeTruthy();
    cleanup();
    renderBalance(mockClient([renewing]), "fr");
    expect(await screen.findByRole("button", { name: "Changer de carte" })).toBeTruthy();
  });
});
