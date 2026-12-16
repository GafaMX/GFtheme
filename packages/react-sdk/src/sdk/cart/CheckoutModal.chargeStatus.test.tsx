import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CheckoutConfig, GafaClient, Meeting } from "../client/types";
import type { GafaPayIsland, GafaPayWidgetProps } from "../payments/gafaPay";
import { CheckoutModal, GATEWAY_ERROR_POLL } from "../widgets/CheckoutModal";
import { CHARGE_STATUS_POLL, installChargeAttemptFetch, resetChargeAttemptState } from "../payments/gafaPayChargeStatus";
import { forgetReservateClaimsInMemory } from "../payments/reservateClaims";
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
  let statusCredentials: (RequestCredentials | undefined)[];
  let statusReplies: StatusReply[];
  /** Respuestas del POST de cobro; vacío = se corta la conexión. */
  let chargeReplies: { status: number; body: unknown }[];
  let events: string[];

  beforeEach(() => {
    GATEWAY_ERROR_POLL.intervalMs = 5;
    CHARGE_STATUS_POLL.intervalMs = 5;
    chargeBodies = [];
    statusUrls = [];
    statusAuth = [];
    statusCredentials = [];
    statusReplies = [];
    chargeReplies = [];
    events = [];
    lastProps = undefined;
    useCartStore.setState({ lines: [cartLine], reservation: null });
    window.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === CHARGE_URL) {
        chargeBodies.push(JSON.parse(String(init?.body)));
        events.push("charge");
        const reply = chargeReplies.shift();
        if (!reply) throw new TypeError("Failed to fetch");
        return new Response(JSON.stringify(reply.body), { status: reply.status, headers: { "Content-Type": "application/json" } });
      }
      if (url.startsWith(API + "/api/stripe.chargestatus?")) {
        statusUrls.push(url);
        events.push("status");
        statusAuth.push((init?.headers as Record<string, string> | undefined)?.Authorization);
        statusCredentials.push(init?.credentials);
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
    window.sessionStorage.clear();
    forgetReservateClaimsInMemory();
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

  it("el cobro lleva attempt_id (UUID) y la consulta usa la misma base y Authorization, sin brand ni credentials", async () => {
    statusReplies = [{ status: 200, body: { status: "not_charged", charge_id: null, order_registered: false } }];
    await payAndCutConnection(mockClient({ listUserPurchases: vi.fn().mockResolvedValue([]) }));
    await screen.findByRole("alert");
    const id = String(chargeBodies[0].attempt_id);
    expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(chargeBodies[0].stripeToken).toBe("tok_1");
    const url = new URL(statusUrls[0]);
    expect(url.origin + url.pathname).toBe(API + "/api/stripe.chargestatus");
    expect([...url.searchParams.keys()]).toEqual(["attempt_id"]);
    expect(url.searchParams.get("attempt_id")).toBe(id);
    expect(statusAuth[0]).toBe("Bearer brand-token");
    expect(statusCredentials[0]).toBe("omit");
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

  /** Historial vacío; la compra aparece pagada cuando el checkout la registra con su propio /reservate. */
  function registeringClient(overrides: Partial<GafaClient> = {}) {
    let registered = false;
    const reservatePurchase = vi.fn(async (payload: { paymentData?: unknown }) => {
      registered = true;
      void payload;
      return { purchaseId: 99 };
    });
    const listUserPurchases = vi.fn(async () => (registered ? [paidAfter()] : []));
    return { reservatePurchase, listUserPurchases, client: mockClient({ listUserPurchases, reservatePurchase, ...overrides }) };
  }

  it("charged (historial vacío): el checkout registra la compra con /reservate usando order_token y va a gracias", async () => {
    statusReplies = [{ status: 200, body: { status: "charged", charge_id: "ch_1", order_registered: true, order_token: "otok_1" } }];
    const { client, reservatePurchase } = registeringClient();
    await payAndCutConnection(client);
    await waitFor(() => expect(screen.getByText(/orden #99/i)).toBeTruthy());
    expect(statusUrls).toHaveLength(1);
    expect(reservatePurchase).toHaveBeenCalledTimes(1);
    expect(reservatePurchase.mock.calls[0][0]).toMatchObject({ paymentData: "otok_1", brandSlug: "fitspin", locationSlug: "polanco" });
    expect(screen.queryByRole("alert")).toBeNull();
    expect(document.body.textContent ?? "").not.toMatch(/contacta al estudio/i);
  });

  it("charged y la compra ya está pagada en el historial: no vuelve a registrar", async () => {
    statusReplies = [{ status: 200, body: { status: "charged", charge_id: "ch_1", order_registered: true, order_token: "otok_1" } }];
    const reservatePurchase = vi.fn(async () => ({ purchaseId: 5 }));
    const listUserPurchases = vi.fn().mockResolvedValueOnce([]).mockResolvedValueOnce([]).mockResolvedValue([paidAfter()]);
    await payAndCutConnection(mockClient({ listUserPurchases, reservatePurchase }));
    await waitFor(() => expect(screen.getByText(/orden #99/i)).toBeTruthy());
    expect(reservatePurchase).not.toHaveBeenCalled();
  });

  it("charged: un segundo error de GafaPay o un éxito tardío no registran dos veces", async () => {
    statusReplies = [{ status: 200, body: { status: "charged", charge_id: "ch_1", order_registered: true, order_token: "otok_1" } }];
    const { client, reservatePurchase } = registeringClient();
    await payAndCutConnection(client);
    await waitFor(() => expect(statusUrls).toHaveLength(1));
    lastProps?.onGafaPayErrAction({ message: "Failed to fetch" });
    lastProps?.onGafaPaySuccessAction({ message: "tok_tardio" });
    await waitFor(() => expect(screen.getByText(/orden #99/i)).toBeTruthy());
    expect(reservatePurchase).toHaveBeenCalledTimes(1);
  });

  it("charged pero /reservate falla: aviso de cargo hecho con la referencia (= attempt_id) y sin reintento de pago", async () => {
    statusReplies = [{ status: 200, body: { status: "charged", charge_id: "ch_3", order_registered: true, order_token: "otok_3" } }];
    const reservatePurchase = vi.fn().mockRejectedValue(Object.assign(new Error("Validation"), { status: 422 }));
    await payAndCutConnection(mockClient({ listUserPurchases: vi.fn().mockResolvedValue([]), reservatePurchase }));
    await screen.findByText("El cargo a tu tarjeta se realizó. Contacta al estudio con la referencia para que complete el registro de tu compra.");
    expect(reservatePurchase).toHaveBeenCalledTimes(1);
    const id = String(chargeBodies[0].attempt_id);
    expect(document.querySelector(".gafa-checkout-purchase-notice__reference strong")?.textContent).toBe(id.slice(0, 8));
    expect(screen.queryByRole("button", { name: /^pagar/i })).toBeNull();
  });

  it("charged sin order_token en todas las consultas: aviso de cargo hecho y NO llama /reservate", async () => {
    statusReplies = [{ status: 200, body: { status: "charged", charge_id: "ch_4", order_registered: false, order_token: null } }];
    const { client, reservatePurchase } = registeringClient();
    await payAndCutConnection(client);
    await screen.findByText(/El cargo a tu tarjeta se realizó/);
    expect(reservatePurchase).not.toHaveBeenCalled();
    expect(statusUrls).toHaveLength(CHARGE_STATUS_POLL.attempts);
  });

  it("charged sin order_token y luego con token: registra con ese token", async () => {
    statusReplies = [
      { status: 200, body: { status: "charged", charge_id: "ch_4", order_registered: false, order_token: null } },
      { status: 200, body: { status: "charged", charge_id: "ch_4", order_registered: true, order_token: "otok_4" } },
    ];
    const { client, reservatePurchase } = registeringClient();
    await payAndCutConnection(client);
    await waitFor(() => expect(screen.getByText(/orden #99/i)).toBeTruthy());
    expect(reservatePurchase).toHaveBeenCalledTimes(1);
    expect(reservatePurchase.mock.calls[0][0]).toMatchObject({ paymentData: "otok_4" });
  });

  it("éxito de GafaPay y luego un error: solo el callback de éxito registra (una vez)", async () => {
    const { client, reservatePurchase } = registeringClient();
    renderPay(client);
    await waitFor(() => expect(payButton().disabled).toBe(false));
    window._handleStripePayment = async () => {
      lastProps?.onStartPayAction();
      await window.fetch(CHARGE_URL, {
        method: "POST",
        headers: { Authorization: "Bearer brand-token" },
        body: JSON.stringify({ stripeToken: "tok_1" }),
      }).catch(() => undefined);
      lastProps?.onGafaPaySuccessAction({ message: "otok_ok" });
      lastProps?.onGafaPayErrAction({ message: "Failed to fetch" });
    };
    fireEvent.click(payButton());
    await waitFor(() => expect(screen.getByText(/orden #99/i)).toBeTruthy());
    expect(reservatePurchase).toHaveBeenCalledTimes(1);
    expect(reservatePurchase.mock.calls[0][0]).toMatchObject({ paymentData: "otok_ok" });
    expect(statusUrls).toHaveLength(0);
  });

  describe("attempt_id ya registrado en esta pestaña (otro montaje o antes de recargar)", () => {
    const FIXED = "0f8f1b2c-3d4e-4a5b-8c6d-7e8f9a0b1c2d";
    beforeEach(() => {
      vi.spyOn(crypto, "randomUUID").mockReturnValue(FIXED);
      window.sessionStorage.setItem("gafa-sdk:reservate-claims:fitspin", JSON.stringify([FIXED + "|purchase"]));
    });
    afterEach(() => {
      vi.restoreAllMocks();
    });

    it("recuperación charged: no vuelve a llamar /reservate; aviso de cargo hecho", async () => {
      statusReplies = [{ status: 200, body: { status: "charged", charge_id: "ch_7", order_registered: true, order_token: "otok_7" } }];
      const { client, reservatePurchase } = registeringClient();
      await payAndCutConnection(client);
      await screen.findByText(/El cargo a tu tarjeta se realizó/);
      expect(chargeBodies[0].attempt_id).toBe(FIXED);
      expect(reservatePurchase).not.toHaveBeenCalled();
    });

    it("callback de éxito: tampoco vuelve a llamar /reservate", async () => {
      const { client, reservatePurchase } = registeringClient();
      renderPay(client);
      await waitFor(() => expect(payButton().disabled).toBe(false));
      window._handleStripePayment = async () => {
        lastProps?.onStartPayAction();
        await window.fetch(CHARGE_URL, { method: "POST", headers: {}, body: JSON.stringify({ stripeToken: "tok_1" }) }).catch(() => undefined);
        lastProps?.onGafaPaySuccessAction({ message: "otok_ok" });
      };
      fireEvent.click(payButton());
      await screen.findByText(/El cargo a tu tarjeta se realizó/);
      expect(reservatePurchase).not.toHaveBeenCalled();
    });
  });

  it("processing → charged: muestra «Confirmando tu pago…» con Pagar desactivado, registra la compra y va a gracias", async () => {
    CHARGE_STATUS_POLL.intervalMs = 120;
    statusReplies = [
      { status: 200, body: { status: "processing", charge_id: null, order_registered: false } },
      { status: 200, body: { status: "processing", charge_id: null, order_registered: false } },
      { status: 200, body: { status: "charged", charge_id: "ch_2", order_registered: true, order_token: "otok_2" } },
    ];
    const { client, reservatePurchase } = registeringClient();
    await payAndCutConnection(client);
    await waitFor(() => {
      const button = screen.getByRole("button", { name: "Confirmando tu pago…" }) as HTMLButtonElement;
      expect(button.disabled).toBe(true);
    });
    await waitFor(() => expect(screen.getByText(/orden #99/i)).toBeTruthy(), { timeout: 3000 });
    expect(statusUrls).toHaveLength(3);
    expect(reservatePurchase).toHaveBeenCalledTimes(1);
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

  it.each([[422], [403], [405]])("estado %i (ERROR-10/12/01): sin endpoint utilizable, vuelve al historial sin reintentar", async (status) => {
    statusReplies = [{ status, body: { message: "ERROR" } }];
    await payAndCutConnection(mockClient({ listUserPurchases: vi.fn().mockResolvedValue([]) }));
    await screen.findByRole("button", { name: "Ver historial de compras" });
    expect(statusUrls).toHaveLength(1);
    expect(screen.queryByText(/No se hizo ningún cargo/)).toBeNull();
  });

  it("429: espera y vuelve a preguntar hasta tener respuesta", async () => {
    statusReplies = [{ status: 429, body: {} }, { status: 200, body: { status: "not_charged", charge_id: null, order_registered: false } }];
    await payAndCutConnection(mockClient({ listUserPurchases: vi.fn().mockResolvedValue([]) }));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toMatch(/No se hizo ningún cargo a tu tarjeta\.$/);
    expect(statusUrls).toHaveLength(2);
  });

  describe("ERROR-13 (409): GafaPay pide consultar chargestatus con el mismo attempt_id", () => {
    const ERROR_13 = "ERROR-13: Consulta stripe.chargestatus con el mismo attempt_id (no reintentes con otro)";
    const processing = { status: 200, body: { status: "processing", charge_id: null, order_registered: false, order_token: null } };
    const notCharged = { status: 200, body: { status: "not_charged", charge_id: null, order_registered: false, order_token: null } };

    /** Como GafaPayFront (checkStatus + catch): el 409 llega como "Ocurrió un error al completar el pago con Stripe. <error>". */
    function frontpaySubmit() {
      window._handleStripePayment = async () => {
        lastProps?.onStartPayAction();
        try {
          const response = await window.fetch(CHARGE_URL, {
            method: "POST",
            headers: { Accept: "application/json", "Content-Type": "application/json", Authorization: "Bearer brand-token" },
            body: JSON.stringify({ customerEmail: "ana@fitspin.mx", stripeToken: "tok_1", lineItems: [] }),
          });
          if (response.status < 200 || response.status >= 300) throw await response.json();
          lastProps?.onGafaPaySuccessAction({ message: (await response.json()).message });
        } catch (err) {
          const e = err as { error?: string; message?: string };
          lastProps?.onGafaPayErrAction({ message: "Ocurrió un error al completar el pago con Stripe. " + (e.error ?? e.message ?? "") });
        }
      };
    }

    async function payAndGet409(client: GafaClient, body: unknown = { error: ERROR_13, code: 409 }) {
      chargeReplies = [{ status: 409, body }];
      renderPay(client);
      await waitFor(() => expect(payButton().disabled).toBe(false));
      frontpaySubmit();
      fireEvent.click(payButton());
    }

    function historyClient(overrides: Partial<GafaClient> = {}) {
      const listUserPurchases = vi.fn(async () => {
        events.push("history");
        return [];
      });
      return mockClient({ listUserPurchases, ...overrides });
    }

    it("va directo a chargestatus (sin leer el historial antes), muestra «Confirmando tu pago…» y processing → charged registra con order_token", async () => {
      CHARGE_STATUS_POLL.intervalMs = 120;
      statusReplies = [processing, processing, { status: 200, body: { status: "charged", charge_id: "ch_13", order_registered: true, order_token: "otok_13" } }];
      const { client, reservatePurchase } = registeringClient();
      await payAndGet409(client);
      await waitFor(() => {
        const button = screen.getByRole("button", { name: "Confirmando tu pago…" }) as HTMLButtonElement;
        expect(button.disabled).toBe(true);
      });
      await waitFor(() => expect(screen.getByText(/orden #99/i)).toBeTruthy(), { timeout: 3000 });
      const afterCharge = events.slice(events.indexOf("charge") + 1);
      expect(afterCharge[0]).toBe("status");
      expect(statusUrls).toHaveLength(3);
      for (const url of statusUrls) expect(new URL(url).searchParams.get("attempt_id")).toBe(chargeBodies[0].attempt_id);
      expect(reservatePurchase).toHaveBeenCalledTimes(1);
      expect(reservatePurchase.mock.calls[0][0]).toMatchObject({ paymentData: "otok_13" });
      expect(chargeBodies).toHaveLength(1);
    });

    it("not_charged: «El pago no se completó. No se hizo ningún cargo a tu tarjeta.» sin el texto técnico de GafaPay; el siguiente clic usa otro attempt_id", async () => {
      statusReplies = [processing, notCharged];
      const client = historyClient();
      await payAndGet409(client);
      const alert = await screen.findByRole("alert");
      expect(alert.textContent).toBe("El pago no se completó. No se hizo ningún cargo a tu tarjeta.");
      expect(document.body.textContent ?? "").not.toMatch(/ERROR-13|chargestatus|attempt_id/);
      expect(events.slice(events.indexOf("charge") + 1)[0]).toBe("status");
      await waitFor(() => expect(payButton().disabled).toBe(false));
      chargeReplies = [];
      fireEvent.click(payButton());
      await waitFor(() => expect(chargeBodies).toHaveLength(2));
      expect(chargeBodies[1].attempt_id).not.toBe(chargeBodies[0].attempt_id);
    });

    it("processing hasta agotar: Pagar sigue bloqueado («Revisar compra»), nunca dice «No se hizo ningún cargo» y Revisar compra vuelve a consultar el MISMO attempt_id", async () => {
      CHARGE_STATUS_POLL.attempts = 3;
      statusReplies = [processing];
      await payAndGet409(historyClient());
      await screen.findByText("Todavía no tenemos la confirmación del cobro de tu tarjeta. Toca «Revisar compra» para consultarla de nuevo.");
      expect(screen.queryByText(/No se hizo ningún cargo/)).toBeNull();
      expect(document.body.textContent ?? "").not.toMatch(/ERROR-13|chargestatus/);
      expect(screen.queryByRole("button", { name: /^pagar/i })).toBeNull();
      expect(statusUrls).toHaveLength(3);
      statusReplies = [notCharged];
      fireEvent.click(screen.getByRole("button", { name: "Revisar compra" }));
      const alert = await screen.findByRole("alert");
      expect(alert.textContent).toBe("El pago no se completó. No se hizo ningún cargo a tu tarjeta.");
      expect(statusUrls).toHaveLength(4);
      expect(new URL(statusUrls[3]).searchParams.get("attempt_id")).toBe(chargeBodies[0].attempt_id);
      expect(chargeBodies).toHaveLength(1);
    });

    it("sin resolver: un nuevo envío del formulario de GafaPay reusa el MISMO attempt_id (nunca acuña otro)", async () => {
      CHARGE_STATUS_POLL.attempts = 2;
      statusReplies = [processing];
      await payAndGet409(historyClient());
      await screen.findByRole("button", { name: "Revisar compra" });
      chargeReplies = [{ status: 409, body: { error: ERROR_13, code: 409 } }];
      await window._handleStripePayment?.();
      expect(chargeBodies).toHaveLength(2);
      expect(chargeBodies[1].attempt_id).toBe(chargeBodies[0].attempt_id);
    });

    it("409 aunque el mensaje no traiga el código (solo el status que vio el envoltorio de fetch): también va directo a chargestatus", async () => {
      statusReplies = [notCharged];
      await payAndGet409(historyClient(), { code: 409 });
      const alert = await screen.findByRole("alert");
      expect(alert.textContent).toBe("El pago no se completó. No se hizo ningún cargo a tu tarjeta.");
      expect(events.slice(events.indexOf("charge") + 1)[0]).toBe("status");
    });
  });
});
