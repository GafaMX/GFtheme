import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CheckoutConfig, GafaClient, Meeting } from "../client/types";
import type { GafaPayIsland, GafaPayWidgetProps } from "../payments/gafaPay";
import { CheckoutModal, GATEWAY_ERROR_POLL } from "../widgets/CheckoutModal";
import { CHARGE_STATUS_POLL, installChargeAttemptFetch, resetChargeAttemptState } from "../payments/gafaPayChargeStatus";
import { useCartStore, type CartLine } from "./cartStore";
import { clearToasts } from "../toast/toastStore";
import { resetToastHostForTests } from "../toast/ToastHost";

const { mocks } = vi.hoisted(() => ({
  mocks: {
    loadGafaPay: vi.fn(),
    mountGafaPayWidget: vi.fn(),
    waitForWidgetContent: vi.fn(),
    ensureLegacyPaypalCheckout: vi.fn(),
  },
}));

vi.mock("../payments/gafaPay", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../payments/gafaPay")>();
  return {
    ...actual,
    loadGafaPay: mocks.loadGafaPay,
    mountGafaPayWidget: mocks.mountGafaPayWidget,
    waitForWidgetContent: mocks.waitForWidgetContent,
    ensureLegacyPaypalCheckout: mocks.ensureLegacyPaypalCheckout,
  };
});

const cartLine: CartLine = {
  key: "fitspin:combo:971",
  id: 971,
  type: "combo",
  name: "SCULPT",
  price: 275,
  priceLabel: "$275",
  amount: 1,
  brandSlug: "fitspin",
  locationSlug: "polanco",
  expirationLabel: "Expira en 30 días",
};

function checkoutConfig(): CheckoutConfig {
  return {
    brandSlug: "fitspin",
    locationSlug: "polanco",
    currency: { prefix: "$", suffix: "MXN", code: "MXN" },
    paymentMethods: [{ id: 3, name: "Stripe", slug: "stripe" }],
    giftCardsEnabled: false,
    discountCodesEnabled: false,
    canRedeemStoreCredit: false,
    combos: [],
    memberships: [],
    products: [],
    gafapayClientId: "282",
    gafapayClientSecret: "secret",
    companiesId: 1,
    locationId: 122,
    userProfileId: 4412,
    usersId: 99,
    urls: {
      reservation: "https://buq.partners/api/reservate",
      initialPurchase: "https://buq.partners/api/purchase",
      initialPurchaseStatus: "https://buq.partners/api/status",
    },
  };
}

function mockClient(overrides: Partial<GafaClient> = {}): GafaClient {
  return {
    listBrands: async () => [{ id: 1, name: "Fitspin", slug: "fitspin" }],
    listLocations: async () => [{ id: 122, name: "POLANCO", slug: "polanco", brandSlug: "fitspin" }],
    listCombos: async () => [],
    listMemberships: async () => [],
    getProfile: async () => ({
      id: 4412,
      name: "Ana Pérez",
      email: "ana@fitspin.mx",
      firstName: "Ana",
      lastName: "Pérez",
      phone: "5550000000",
    }),
    getCheckoutConfig: async () => checkoutConfig(),
    previewPurchase: vi.fn(async () => undefined),
    reservatePurchase: vi.fn(async () => ({ purchaseId: 88 })),
    initialPurchase: vi.fn(async () => ({ purchaseId: 88, checkoutToken: "chk_1" })),
    pollInitialPurchaseStatus: vi.fn(async () => ({ code: 1, reservationId: 77 })),
    login: async () => ({ access_token: "t" }),
    logout: () => undefined,
    register: async () => ({}),
    requestPasswordReset: async () => undefined,
    resetPassword: async () => undefined,
    openCheckout: async () => undefined,
    openReservationCheckout: async () => undefined,
    listServices: async () => [],
    listStaff: async () => [],
    listMeetings: async () => [],
    listRegistrationFields: async () => [],
    listUserCredits: async () => [],
    listUserMemberships: async () => [],
    listUserReservations: async () => [],
    listUserPurchases: async () => [],
    cancelReservation: async () => undefined,
    ...overrides,
  } as GafaClient;
}

function renderPay(
  client: GafaClient,
  extras: {
    showMembershipOptions?: boolean;
    onClose?: () => void;
    meeting?: Meeting | null;
    seatObjectId?: number;
    seatObjectIds?: number[];
    seatLabel?: string;
  } = {},
) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: 0 } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <CheckoutModal
        client={client}
        brandSlug="fitspin"
        locationSlug="polanco"
        skipCatalog={true}
        meeting={extras.meeting}
        seatObjectId={extras.seatObjectId}
        seatObjectIds={extras.seatObjectIds}
        seatLabel={extras.seatLabel}
        showMembershipOptions={extras.showMembershipOptions}
        onClose={extras.onClose ?? (() => undefined)}
      />
    </QueryClientProvider>,
  );
}

const API = "https://gafapay-api.azurewebsites.net";
const CHARGE_URL = API + "/api/stripe.processpayment";

type StatusReply = { status: number; body?: unknown } | "network";

describe("CheckoutModal: GafaPay dice si el intento se cobró (attempt_id + stripe.chargestatus)", () => {
  let lastProps: GafaPayWidgetProps | undefined;
  const defaultPoll = { ...GATEWAY_ERROR_POLL };
  const defaultStatusPoll = { ...CHARGE_STATUS_POLL };
  const originalFetch = window.fetch;
  let chargeBodies: Record<string, unknown>[];
  let statusUrls: string[];
  let statusAuth: (string | undefined)[];
  let statusReplies: StatusReply[];

  beforeEach(() => {
    GATEWAY_ERROR_POLL.intervalMs = 5;
    CHARGE_STATUS_POLL.intervalMs = 5;
    chargeBodies = [];
    statusUrls = [];
    statusAuth = [];
    statusReplies = [];
    lastProps = undefined;
    useCartStore.setState({ lines: [cartLine], reservation: null });
    window.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === CHARGE_URL) {
        chargeBodies.push(JSON.parse(String(init?.body)));
        throw new TypeError("Failed to fetch");
      }
      if (url.startsWith(API + "/api/stripe.chargestatus?")) {
        statusUrls.push(url);
        statusAuth.push((init?.headers as Record<string, string> | undefined)?.Authorization);
        const reply = statusReplies.length > 1 ? statusReplies.shift()! : statusReplies[0];
        if (!reply || reply === "network") throw new TypeError("Failed to fetch");
        return new Response(JSON.stringify(reply.body ?? {}), { status: reply.status, headers: { "Content-Type": "application/json" } });
      }
      throw new Error("fetch inesperado " + url);
    }) as typeof window.fetch;
    installChargeAttemptFetch();
    mocks.loadGafaPay.mockResolvedValue({
      React: { createElement: () => null },
      ReactDOM: { render: () => undefined, unmountComponentAtNode: () => true },
      elements: { StripePayment: function StripePayment() {} },
    });
    mocks.mountGafaPayWidget.mockImplementation((_runtime, _container, _slug, props: GafaPayWidgetProps): GafaPayIsland => {
      lastProps = props;
      return { update: (next) => { lastProps = next; }, unmount: () => undefined };
    });
    mocks.waitForWidgetContent.mockResolvedValue(undefined);
    mocks.ensureLegacyPaypalCheckout.mockResolvedValue(undefined);
  });

  afterEach(() => {
    Object.assign(GATEWAY_ERROR_POLL, defaultPoll);
    Object.assign(CHARGE_STATUS_POLL, defaultStatusPoll);
    cleanup();
    clearToasts();
    resetToastHostForTests();
    useCartStore.setState({ lines: [], reservation: null });
    delete window._handleStripePayment;
    window.fetch = originalFetch;
    resetChargeAttemptState();
    vi.clearAllMocks();
  });

  const payButton = () => screen.getByRole("button", { name: /pagar/i }) as HTMLButtonElement;
  const paidAfter = (id = 99) => ({ id, name: cartLine.name, total: cartLine.price, status: "Pagada", createdAt: new Date().toISOString() });

  /** Como GafaPayFront: onStartPayAction, POST del cobro con su fetch, y el error si falla. */
  async function payAndCutConnection(client: GafaClient) {
    renderPay(client);
    await waitFor(() => expect(payButton().disabled).toBe(false));
    window._handleStripePayment = async () => {
      lastProps?.onStartPayAction();
      try {
        await window.fetch(CHARGE_URL, {
          method: "POST",
          headers: { Accept: "application/json", "Content-Type": "application/json", Authorization: "Bearer brand-token" },
          body: JSON.stringify({ customerEmail: "ana@fitspin.mx", stripeToken: "tok_1", lineItems: [] }),
        });
      } catch (err) {
        lastProps?.onGafaPayErrAction({ message: (err as Error).message });
      }
    };
    fireEvent.click(payButton());
  }

  it("el cobro lleva attempt_id (UUID) y la consulta usa la misma base, marca y Authorization", async () => {
    statusReplies = [{ status: 200, body: { status: "not_charged", charge_id: null, order_registered: false } }];
    await payAndCutConnection(mockClient({ listUserPurchases: vi.fn().mockResolvedValue([]) }));
    await screen.findByRole("alert");
    const id = String(chargeBodies[0].attempt_id);
    expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(chargeBodies[0].stripeToken).toBe("tok_1");
    const url = new URL(statusUrls[0]);
    expect(url.origin + url.pathname).toBe(API + "/api/stripe.chargestatus");
    expect(url.searchParams.get("brand")).toBe("fitspin");
    expect(url.searchParams.get("attempt_id")).toBe(id);
    expect(statusAuth[0]).toBe("Bearer brand-token");
  });

  it("not_charged: error claro + «No se hizo ningún cargo a tu tarjeta.», Pagar activo y el siguiente clic manda otro attempt_id", async () => {
    statusReplies = [{ status: 200, body: { status: "not_charged", charge_id: null, order_registered: false } }];
    const client = mockClient({ listUserPurchases: vi.fn().mockResolvedValue([]) });
    await payAndCutConnection(client);
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toBe("Se cortó la conexión con el procesador de pago antes de recibir su respuesta. No se hizo ningún cargo a tu tarjeta.");
    await waitFor(() => expect(payButton().disabled).toBe(false));
    expect(screen.queryByRole("button", { name: "Ver historial de compras" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Revisar compra" })).toBeNull();
    expect(document.body.textContent ?? "").not.toMatch(/cobrarte dos veces|revisa tu historial|sin decir la causa/i);
    expect(client.reservatePurchase).not.toHaveBeenCalled();
    fireEvent.click(payButton());
    await waitFor(() => expect(chargeBodies).toHaveLength(2));
    expect(chargeBodies[1].attempt_id).not.toBe(chargeBodies[0].attempt_id);
  });

  it("charged: relee el historial y va a gracias", async () => {
    let charged = false;
    statusReplies = [{ status: 200, body: { status: "charged", charge_id: "ch_1", order_registered: true } }];
    const listUserPurchases = vi.fn(async () => (charged ? [paidAfter()] : []));
    const client = mockClient({ listUserPurchases });
    const statusFetch = window.fetch;
    window.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const res = await statusFetch(input, init);
      if (String(input).includes("stripe.chargestatus")) charged = true;
      return res;
    }) as typeof window.fetch;
    await payAndCutConnection(client);
    await waitFor(() => expect(screen.getByText(/orden #99/i)).toBeTruthy());
    expect(statusUrls).toHaveLength(1);
    expect(screen.queryByRole("alert")).toBeNull();
    expect(client.reservatePurchase).not.toHaveBeenCalled();
  });

  it("processing → charged: muestra «Confirmando tu pago…» con Pagar desactivado y luego gracias", async () => {
    CHARGE_STATUS_POLL.intervalMs = 120;
    let charged = false;
    statusReplies = [
      { status: 200, body: { status: "processing", charge_id: null, order_registered: false } },
      { status: 200, body: { status: "processing", charge_id: null, order_registered: false } },
      { status: 200, body: { status: "charged", charge_id: "ch_2", order_registered: true } },
    ];
    const listUserPurchases = vi.fn(async () => {
      if (statusUrls.length >= 3) charged = true;
      return charged ? [paidAfter()] : [];
    });
    await payAndCutConnection(mockClient({ listUserPurchases }));
    await waitFor(() => {
      const button = screen.getByRole("button", { name: "Confirmando tu pago…" }) as HTMLButtonElement;
      expect(button.disabled).toBe(true);
    });
    await waitFor(() => expect(screen.getByText(/orden #99/i)).toBeTruthy(), { timeout: 3000 });
    expect(statusUrls).toHaveLength(3);
  });

  it("charged sin registro (order_registered false y sin compra en el historial): aviso de cargo hecho, referencia = attempt_id", async () => {
    statusReplies = [{ status: 200, body: { status: "charged", charge_id: "ch_3", order_registered: false } }];
    await payAndCutConnection(mockClient({ listUserPurchases: vi.fn().mockResolvedValue([]) }));
    await screen.findByText("El cargo a tu tarjeta se realizó. Contacta al estudio con la referencia para que complete el registro de tu compra.");
    const id = String(chargeBodies[0].attempt_id);
    expect(document.querySelector(".gafa-checkout-purchase-notice__reference strong")?.textContent).toBe(id.slice(0, 8));
    expect(screen.queryByRole("button", { name: /^pagar/i })).toBeNull();
  });

  it("endpoint 404: vuelve al camino del historial sin cambios (aviso con la causa, sin reintento)", async () => {
    statusReplies = [{ status: 404, body: { message: "Not Found" } }];
    const listUserPurchases = vi.fn().mockResolvedValue([]);
    await payAndCutConnection(mockClient({ listUserPurchases }));
    await screen.findByRole("button", { name: "Ver historial de compras" });
    expect(document.querySelector(".gafa-checkout-purchase-notice [role='status']")?.textContent)
      .toBe("Se cortó la conexión con el procesador de pago antes de recibir su respuesta.");
    expect(statusUrls).toHaveLength(1);
    expect(screen.queryByText(/No se hizo ningún cargo/)).toBeNull();
    expect(screen.getByRole("button", { name: "Revisar compra" })).toBeTruthy();
    // 1 lectura base + 1 al fallar + GATEWAY_ERROR_POLL.attempts relecturas
    expect(listUserPurchases).toHaveBeenCalledTimes(2 + GATEWAY_ERROR_POLL.attempts);
  });

  it("red caída al consultar: reintenta y usa la respuesta cuando llega (not_charged)", async () => {
    statusReplies = ["network", "network", { status: 200, body: { status: "not_charged", charge_id: null, order_registered: false } }];
    await payAndCutConnection(mockClient({ listUserPurchases: vi.fn().mockResolvedValue([]) }));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toMatch(/No se hizo ningún cargo a tu tarjeta\.$/);
    expect(statusUrls).toHaveLength(3);
    await waitFor(() => expect(payButton().disabled).toBe(false));
  });

  it("red caída en todas las consultas: agota ~30 s y vuelve al camino del historial", async () => {
    CHARGE_STATUS_POLL.attempts = 3;
    statusReplies = ["network"];
    await payAndCutConnection(mockClient({ listUserPurchases: vi.fn().mockResolvedValue([]) }));
    await screen.findByRole("button", { name: "Ver historial de compras" });
    expect(statusUrls).toHaveLength(3);
    expect(screen.queryByText(/No se hizo ningún cargo/)).toBeNull();
  });
});
