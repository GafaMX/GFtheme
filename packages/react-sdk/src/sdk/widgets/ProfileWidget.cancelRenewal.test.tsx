import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { CancelMembershipRenewalResult, GafaClient, UserMembership, UserProfile } from "../client/types";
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

const profile: UserProfile = { id: 1, name: "Ana Insight", email: "ana@insight.test", storeCreditTotal: "0" };

function mockClient(
  memberships: () => UserMembership[],
  cancel?: (payload: { brandSlug: string; membershipId: number }) => Promise<CancelMembershipRenewalResult>,
): GafaClient {
  return {
    getProfile: async () => profile,
    listBrands: async () => [{ id: 239, name: "Insight Studio", slug: "insight-studio" }],
    listUserCredits: async () => [],
    listUserMemberships: async () => memberships(),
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
    startMembershipCardChange: vi.fn(() => new Promise(() => undefined)),
    confirmMembershipCardChange: vi.fn(),
    ...(cancel ? { cancelMembershipRenewal: vi.fn(cancel) } : {}),
  } as unknown as GafaClient;
}

function renderBalance(client: GafaClient, language?: string) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 0 } } });
  const invalidate = vi.spyOn(queryClient, "invalidateQueries");
  const utils = render(
    <QueryClientProvider client={queryClient}>
      <ProfileWidget client={client} brandSlug="insight-studio" initialTab="balance" language={language} />
    </QueryClientProvider>,
  );
  return { ...utils, invalidate };
}

const active: UserMembership = {
  id: 9,
  name: "Membresía mensual",
  expiresAt: "2027-01-16T05:59:59.000000Z",
  brandSlug: "insight-studio",
  autoRenews: true,
  nextPayment: { date: "2027-01-16", amount: 1299, currency: "MXN" },
  card: { brand: "visa", last4: "4242" },
  renewalStatus: "active",
  canCancelRenewal: true,
};

const EXACT_BODY =
  "Tu membresía Membresía mensual seguirá activa hasta el 15 de enero de 2027. Después ya no se hará ningún cobro. Esta acción no genera reembolso.";

describe("perfil: Cancelar renovación automática", () => {
  it("muestra el botón cuando can_cancel_renewal y renewal_status active", async () => {
    renderBalance(mockClient(() => [active], async () => ({ renewalStatus: "cancelled", canCancelRenewal: false, autoRenews: false, nextPayment: null })));
    const button = await screen.findByRole("button", { name: "Cancelar renovación automática" });
    const article = button.closest("article")!;
    expect(article.textContent).toContain("Próximo cobro");
    expect(article.textContent).toContain("Tarjeta");
    expect(within(article).getByRole("button", { name: "Cambiar tarjeta" })).toBeTruthy();
  });

  it("no lo muestra si faltan los campos nuevos, si es pago único o si el cliente no sabe cancelar", async () => {
    const { renewalStatus: _s, canCancelRenewal: _c, ...legacy } = active;
    renderBalance(mockClient(() => [legacy], async () => ({ renewalStatus: "cancelled", canCancelRenewal: false, autoRenews: false, nextPayment: null })));
    await screen.findByText("Membresía mensual");
    expect(screen.queryByRole("button", { name: "Cancelar renovación automática" })).toBeNull();
    cleanup();

    renderBalance(
      mockClient(
        () => [{ ...active, autoRenews: false, renewalStatus: "none", canCancelRenewal: false, nextPayment: undefined }],
        async () => ({ renewalStatus: "cancelled", canCancelRenewal: false, autoRenews: false, nextPayment: null }),
      ),
    );
    await screen.findByText("Membresía mensual");
    expect(screen.queryByRole("button", { name: "Cancelar renovación automática" })).toBeNull();
    cleanup();

    renderBalance(mockClient(() => [active]));
    await screen.findByText("Membresía mensual");
    expect(screen.queryByRole("button", { name: "Cancelar renovación automática" })).toBeNull();
  });

  it("abre el ConfirmDialog con el texto exacto y los dos botones; «Mantener renovación» lo cierra sin llamar", async () => {
    const client = mockClient(() => [active], async () => ({ renewalStatus: "cancelled", canCancelRenewal: false, autoRenews: false, nextPayment: null }));
    renderBalance(client);
    fireEvent.click(await screen.findByRole("button", { name: "Cancelar renovación automática" }));
    const dialog = await screen.findByRole("alertdialog");
    expect(dialog.textContent).toContain(EXACT_BODY);
    expect(within(dialog).getByRole("button", { name: "Sí, cancelar renovación" })).toBeTruthy();
    fireEvent.click(within(dialog).getByRole("button", { name: "Mantener renovación" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(client.cancelMembershipRenewal).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Cancelar renovación automática" })).toBeTruthy();
  });

  it("al confirmar llama al endpoint, invalida memberships y pasa a «Renovación cancelada» ocultando cobro y botones", async () => {
    let cancelled = false;
    const client = mockClient(
      () => [
        cancelled
          ? { ...active, renewalStatus: "cancelled", canCancelRenewal: false, autoRenews: false, nextPayment: undefined }
          : active,
      ],
      async () => {
        cancelled = true;
        return {
          renewalStatus: "cancelled",
          canCancelRenewal: false,
          autoRenews: false,
          nextPayment: null,
          expirationDate: "2027-01-15",
        };
      },
    );
    const { invalidate } = renderBalance(client);
    fireEvent.click(await screen.findByRole("button", { name: "Cancelar renovación automática" }));
    const dialog = await screen.findByRole("alertdialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Sí, cancelar renovación" }));

    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(client.cancelMembershipRenewal).toHaveBeenCalledWith({ brandSlug: "insight-studio", membershipId: 9 });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ["profile", "memberships"] });
    const status = await screen.findByText("Renovación cancelada · activa hasta 15 de enero de 2027");
    const article = status.closest("article")!;
    await waitFor(() => expect(article.textContent).not.toContain("Próximo cobro"));
    expect(within(article).queryByRole("button", { name: "Cambiar tarjeta" })).toBeNull();
    expect(within(article).queryByRole("button", { name: "Cancelar renovación automática" })).toBeNull();
    // La tarjeta guardada sigue visible; no se pidió ocultarla.
    expect(article.textContent).toContain("Tarjeta");
    // «Vence el» y el estado cancelado muestran el mismo día.
    expect(article.textContent).toContain("Vence el 15 de enero de 2027");
  });

  it("si el backend ya devuelve renewal_status cancelled, muestra el estado sin botón", async () => {
    renderBalance(
      mockClient(
        () => [{ ...active, renewalStatus: "cancelled", canCancelRenewal: false, autoRenews: false, nextPayment: undefined }],
        async () => ({ renewalStatus: "cancelled", canCancelRenewal: false, autoRenews: false, nextPayment: null }),
      ),
    );
    expect(await screen.findByText("Renovación cancelada · activa hasta 15 de enero de 2027")).toBeTruthy();
    expect(screen.queryByText("Próximo cobro")).toBeNull();
    expect(screen.queryByRole("button", { name: "Cambiar tarjeta" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Cancelar renovación automática" })).toBeNull();
  });

  it("si falla, deja el diálogo abierto con el message del backend", async () => {
    const client = mockClient(() => [active], async () => {
      throw new Error("Esta membresía no tiene una renovación automática activa.");
    });
    renderBalance(client);
    fireEvent.click(await screen.findByRole("button", { name: "Cancelar renovación automática" }));
    const dialog = await screen.findByRole("alertdialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Sí, cancelar renovación" }));
    expect(await within(dialog).findByText("Esta membresía no tiene una renovación automática activa.")).toBeTruthy();
    expect(screen.getByRole("alertdialog")).toBeTruthy();
  });

  it("traduce botón y diálogo a EN y FR", async () => {
    renderBalance(
      mockClient(() => [active], async () => ({ renewalStatus: "cancelled", canCancelRenewal: false, autoRenews: false, nextPayment: null })),
      "en",
    );
    fireEvent.click(await screen.findByRole("button", { name: "Cancel auto-renewal" }));
    let dialog = await screen.findByRole("alertdialog");
    expect(within(dialog).getByRole("button", { name: "Yes, cancel renewal" })).toBeTruthy();
    expect(within(dialog).getByRole("button", { name: "Keep renewal" })).toBeTruthy();
    expect(dialog.textContent).toContain("January 15, 2027");
    cleanup();

    renderBalance(
      mockClient(() => [active], async () => ({ renewalStatus: "cancelled", canCancelRenewal: false, autoRenews: false, nextPayment: null })),
      "fr",
    );
    fireEvent.click(await screen.findByRole("button", { name: "Annuler le renouvellement automatique" }));
    dialog = await screen.findByRole("alertdialog");
    expect(within(dialog).getByRole("button", { name: "Oui, annuler le renouvellement" })).toBeTruthy();
    expect(within(dialog).getByRole("button", { name: "Conserver le renouvellement" })).toBeTruthy();
  });
});
