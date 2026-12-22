import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CheckoutConfig, GafaClient, Meeting } from "../client/types";
import type { GafaPayIsland, GafaPayWidgetProps } from "../payments/gafaPay";
import { CheckoutModal, GATEWAY_ERROR_POLL, PAYPAL_CLOSE_HOLD_MS } from "../widgets/CheckoutModal";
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
    logout: async () => undefined,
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

describe("CheckoutModal Stripe / GafaPay confirm", () => {
  let lastProps: GafaPayWidgetProps | undefined;
  const defaultPoll = { ...GATEWAY_ERROR_POLL };

  beforeEach(() => {
    GATEWAY_ERROR_POLL.intervalMs = 5;
    lastProps = undefined;
    useCartStore.setState({ lines: [cartLine], reservation: null });
    mocks.loadGafaPay.mockResolvedValue({
      React: { createElement: () => null },
      ReactDOM: { render: () => undefined, unmountComponentAtNode: () => true },
      elements: { StripePayment: function StripePayment() {} },
    });
    mocks.mountGafaPayWidget.mockImplementation((_runtime, _container, _slug, props: GafaPayWidgetProps): GafaPayIsland => {
      lastProps = props;
      return {
        update: (next) => {
          lastProps = next;
        },
        unmount: () => undefined,
      };
    });
    mocks.waitForWidgetContent.mockResolvedValue(undefined);
    mocks.ensureLegacyPaypalCheckout.mockResolvedValue(undefined);
  });

  afterEach(() => {
    Object.assign(GATEWAY_ERROR_POLL, defaultPoll);
    cleanup();
    clearToasts();
    resetToastHostForTests();
    useCartStore.setState({ lines: [], reservation: null });
    delete window._handleStripePayment;
    vi.clearAllMocks();
  });

  function payButton() {
    return screen.getByRole("button", { name: /pagar/i }) as HTMLButtonElement;
  }

  async function waitUntilPayReady() {
    await waitFor(() => {
      expect(payButton().disabled).toBe(false);
    });
  }

  it.each([true, false])("recupera compra pagada después de error (reservate=%s)", async (registrationError) => {
    const listUserPurchases = vi.fn().mockResolvedValueOnce([]).mockImplementation(async () => [{
      id: 99, name: cartLine.name, total: cartLine.price, status: "Pagada", createdAt: new Date().toISOString(),
    }]);
    const client = mockClient({ listUserPurchases, reservatePurchase: vi.fn().mockRejectedValue(Object.assign(new Error("Validation"), { status: 422 })) });
    renderPay(client);
    await waitUntilPayReady();
    window._handleStripePayment = async () => {
      if (registrationError) lastProps?.onGafaPaySuccessAction({ message: "receipt" });
      else lastProps?.onGafaPayErrAction({ message: "Error al cobrar" });
    };
    fireEvent.click(payButton());
    await waitFor(() => expect(screen.getByText(/orden #99/i)).toBeTruthy());
    expect(listUserPurchases).toHaveBeenCalledTimes(2);
  });

  it("rechazo claro (ERROR-05) sin compra nueva: toast, Pagar activo y sin aviso de revisión", async () => {
    const old = { id: 7, name: cartLine.name, total: cartLine.price, status: "Pagada", createdAt: new Date().toISOString() };
    const client = mockClient({ listUserPurchases: vi.fn().mockResolvedValue([old]) });
    renderPay(client);
    await waitUntilPayReady();
    window._handleStripePayment = async () => {
      lastProps?.onStartPayAction();
      lastProps?.onGafaPayErrAction({ message: "Ocurrió un error al completar el pago con Stripe. ERROR-05: Your card was declined." });
    };
    fireEvent.click(payButton());
    await waitFor(() => {
      expect(document.querySelector(".gafa-toast")?.textContent).toMatch(/tarjeta fue rechazada/i);
    });
    await waitFor(() => expect(payButton().disabled).toBe(false));
    expect(document.body.textContent ?? "").not.toMatch(/No pudimos confirmar tu compra/);
    expect(screen.queryByRole("button", { name: "Ver historial de compras" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Revisar compra" })).toBeNull();
    expect(screen.queryByText(/gracias por tu compra/i)).toBeNull();
    expect(client.reservatePurchase).not.toHaveBeenCalled();
  });

  const paidAfter = (id = 99) => ({ id, name: cartLine.name, total: cartLine.price, status: "Pagada", createdAt: new Date().toISOString() });

  async function failWith(message: string, client: GafaClient) {
    renderPay(client);
    await waitUntilPayReady();
    window._handleStripePayment = async () => {
      lastProps?.onStartPayAction();
      lastProps?.onGafaPayErrAction({ message });
    };
    fireEvent.click(payButton());
  }

  it.each([
    ["ERROR-07 con 'Your card was declined.'", "Ocurrió un error al completar el pago con Stripe. ERROR-07: Your card was declined."],
    ["error de Stripe.js", "Your card number is incomplete."],
  ])("rechazo claro (%s) sin compra nueva: toast y Pagar activo, sin releer el historial", async (_name, message) => {
    const listUserPurchases = vi.fn().mockResolvedValue([]);
    const client = mockClient({ listUserPurchases });
    await failWith(message, client);
    await waitFor(() => expect(document.querySelector(".gafa-toast")).toBeTruthy());
    await waitFor(() => expect(payButton().disabled).toBe(false));
    expect(document.body.textContent ?? "").not.toMatch(/No pudimos confirmar tu compra/);
    expect(listUserPurchases).toHaveBeenCalledTimes(2);
    expect(client.reservatePurchase).not.toHaveBeenCalled();
  });

  it("rechazo claro pero con una compra nueva Pendiente en el historial: aviso con la causa, no reintento", async () => {
    const listUserPurchases = vi.fn().mockResolvedValueOnce([]).mockResolvedValue([{ ...paidAfter(8), status: "Pendiente" }]);
    const client = mockClient({ listUserPurchases });
    await failWith("Ocurrió un error al completar el pago con Stripe. ERROR-05: Your card was declined.", client);
    await screen.findByRole("button", { name: "Ver historial de compras" });
    expect(document.body.textContent ?? "").toMatch(/La tarjeta fue rechazada \(ERROR-05\)\./);
    expect(document.body.textContent ?? "").not.toMatch(/No pudimos confirmar tu compra/);
    expect(document.querySelector(".gafa-toast")).toBeNull();
    expect(screen.queryByRole("button", { name: /^pagar/i })).toBeNull();
    expect(listUserPurchases).toHaveBeenCalledTimes(2);
  });

  it.each([
    ["ERROR-07 con error de base de datos", "Ocurrió un error al completar el pago con Stripe. ERROR-07: SQLSTATE[HY000] [2002] Connection refused", "El procesador de pago tuvo un error interno al guardar el cobro (ERROR-07)."],
    ["Failed to fetch", "Failed to fetch", "Se cortó la conexión con el procesador de pago antes de recibir su respuesta."],
    ["Load failed", "Load failed", "Se cortó la conexión con el procesador de pago antes de recibir su respuesta."],
    ["504 HTML", "Unexpected token '<', \"<html><h\"... is not valid JSON", "El procesador de pago respondió con una página de error en lugar del resultado del cobro."],
    ["mensaje por defecto del SDK (GafaPay no mandó texto)", "Ocurrió un error durante el pago.", "Ocurrió un error durante el pago."],
    ["mensaje propio de GafaPay", "Error al cobrar", "Error al cobrar."],
  ])("error ambiguo (%s): relee el historial y sin compra muestra la causa concreta, no el aviso genérico ni el reintento", async (_name, message, cause) => {
    const listUserPurchases = vi.fn().mockResolvedValue([]);
    const client = mockClient({ listUserPurchases });
    await failWith(message, client);
    await screen.findByRole("button", { name: "Ver historial de compras" });
    const status = document.querySelector(".gafa-checkout-purchase-notice [role='status']");
    expect(status?.textContent).toBe(cause);
    expect(document.body.textContent ?? "").not.toMatch(/No pudimos confirmar tu compra/);
    expect(document.body.textContent ?? "").not.toMatch(/sin decir la causa|cobrarte dos veces|revisa tu historial/i);
    expect(screen.getByRole("button", { name: "Revisar compra" })).toBeTruthy();
    // Revisar compra (historial sin cambios) conserva el mismo error.
    const readsBefore = listUserPurchases.mock.calls.length;
    fireEvent.click(screen.getByRole("button", { name: "Revisar compra" }));
    await waitFor(() => expect(listUserPurchases.mock.calls.length).toBeGreaterThan(readsBefore));
    await waitFor(() => expect((screen.getByRole("button", { name: "Revisar compra" }) as HTMLButtonElement).disabled).toBe(false));
    expect(document.querySelector(".gafa-checkout-purchase-notice [role='status']")?.textContent)
      .toBe(cause);
    expect(document.body.textContent ?? "").not.toMatch(/No pudimos confirmar tu compra/);
    expect(document.querySelector(".gafa-toast")).toBeNull();
    expect(screen.queryByRole("button", { name: /^pagar/i })).toBeNull();
    // 1 lectura base + 1 al fallar + GATEWAY_ERROR_POLL.attempts relecturas + 1 de Revisar compra
    expect(listUserPurchases).toHaveBeenCalledTimes(3 + GATEWAY_ERROR_POLL.attempts);
    expect(client.reservatePurchase).not.toHaveBeenCalled();
  });

  it("error ambiguo: si la compra se registra tarde, la relectura la encuentra y va a gracias", async () => {
    const listUserPurchases = vi.fn()
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([])
      .mockResolvedValue([paidAfter()]);
    const client = mockClient({ listUserPurchases });
    await failWith("Failed to fetch", client);
    await waitFor(() => expect(screen.getByText(/orden #99/i)).toBeTruthy());
    expect(document.body.textContent ?? "").not.toMatch(/No pudimos confirmar tu compra/);
    expect(document.querySelector(".gafa-toast")).toBeNull();
    expect(listUserPurchases).toHaveBeenCalledTimes(4);
  });

  it("error ambiguo: mientras relee muestra «Confirmando tu pago…» con Pagar desactivado", async () => {
    GATEWAY_ERROR_POLL.intervalMs = 150;
    const client = mockClient({ listUserPurchases: vi.fn().mockResolvedValue([]) });
    await failWith("Load failed", client);
    await waitFor(() => {
      const button = screen.getByRole("button", { name: "Confirmando tu pago…" }) as HTMLButtonElement;
      expect(button.disabled).toBe(true);
    });
    await screen.findByRole("button", { name: "Ver historial de compras" });
  });

  describe("clase con lugares (Fitspin HELIPUERTO BICI)", () => {
    const classReservation = {
      meetingId: 501,
      meetingName: "HELIPUERTO BICI",
      serviceName: "HELIPUERTO BICI",
      startsAt: "2026-12-19T08:15:00",
      timezone: "America/Mexico_City",
      brandSlug: "fitspin",
      locationSlug: "polanco",
      seatObjectIds: [17, 18],
      seatLabel: "17, 18",
    };

    it("error de GafaPay pero el historial ya tiene la compra pagada: va a gracias, no al aviso", async () => {
      useCartStore.setState({ lines: [cartLine], reservation: classReservation });
      const listUserPurchases = vi.fn().mockResolvedValueOnce([]).mockResolvedValue([paidAfter(99)]);
      const client = mockClient({ listUserPurchases });
      await failWith("Failed to fetch", client);
      await waitFor(() => expect(screen.getByText(/orden #99/i)).toBeTruthy());
      expect(screen.getByText(/seguimos confirmando tu lugar en la clase/i)).toBeTruthy();
      expect(screen.queryByText(/reserva confirmada/i)).toBeNull();
      expect(screen.queryByRole("button", { name: "Revisar compra" })).toBeNull();
      expect(screen.queryByRole("button", { name: /^pagar/i })).toBeNull();
      expect(document.body.textContent ?? "").not.toMatch(/No pudimos confirmar tu compra/);
      expect(listUserPurchases).toHaveBeenCalledTimes(2);
      expect(client.reservatePurchase).not.toHaveBeenCalled();
    });

    it("cobro hecho pero reservate falla y el historial tiene la compra pagada: gracias sin volver a cobrar", async () => {
      useCartStore.setState({ lines: [cartLine], reservation: classReservation });
      const listUserPurchases = vi.fn().mockResolvedValueOnce([]).mockResolvedValue([paidAfter(99)]);
      const reservatePurchase = vi.fn().mockRejectedValue(new Error("Server Error"));
      const client = mockClient({ listUserPurchases, reservatePurchase });
      renderPay(client);
      await waitUntilPayReady();
      const stripe = vi.fn(async () => {
        lastProps?.onStartPayAction();
        lastProps?.onGafaPaySuccessAction({ message: { stripeToken: "tok_visa" } });
      });
      window._handleStripePayment = stripe;
      fireEvent.click(payButton());
      await waitFor(() => expect(screen.getByText(/orden #99/i)).toBeTruthy());
      expect(screen.getByText(/seguimos confirmando tu lugar en la clase/i)).toBeTruthy();
      expect(stripe).toHaveBeenCalledOnce();
      expect(reservatePurchase).toHaveBeenCalledOnce();
    });

    it("rechazo claro sin compra nueva: toast con la causa y se puede pagar con otra tarjeta", async () => {
      useCartStore.setState({ lines: [cartLine], reservation: classReservation });
      const client = mockClient({ listUserPurchases: vi.fn().mockResolvedValue([]) });
      await failWith("Ocurrió un error al completar el pago con Stripe. ERROR-05: Your card was declined.", client);
      await waitFor(() => {
        expect(document.querySelector(".gafa-toast")?.textContent).toMatch(/La tarjeta fue rechazada\. Prueba con otra\./);
      });
      await waitFor(() => expect(payButton().disabled).toBe(false));
      expect(document.body.textContent ?? "").not.toMatch(/No pudimos confirmar tu compra/);
    });

    it("error ambiguo sin compra pagada: muestra la causa y bloquea el reintento", async () => {
      useCartStore.setState({ lines: [cartLine], reservation: classReservation });
      const client = mockClient({ listUserPurchases: vi.fn().mockResolvedValue([]) });
      await failWith("Load failed", client);
      await screen.findByRole("button", { name: "Revisar compra" });
      expect(document.body.textContent ?? "").toMatch(/Se cortó la conexión con el procesador de pago/);
      expect(document.body.textContent ?? "").not.toMatch(/No pudimos confirmar tu compra/);
      expect(screen.queryByRole("button", { name: /^pagar/i })).toBeNull();
      expect(client.reservatePurchase).not.toHaveBeenCalled();
    });
  });

  it("historial ilegible tras un error sin texto propio: dice el hecho, no un aviso genérico", async () => {
    const listUserPurchases = vi.fn().mockResolvedValueOnce([]).mockRejectedValue(new Error("Failed to fetch"));
    const client = mockClient({ listUserPurchases });
    renderPay(client);
    await waitUntilPayReady();
    window._handleStripePayment = async () => {
      lastProps?.onStartPayAction();
      (lastProps?.onGafaPayErrAction as (e: unknown) => void)({});
    };
    fireEvent.click(payButton());
    await screen.findByRole("button", { name: "Ver historial de compras" });
    const text = document.querySelector(".gafa-checkout-purchase-notice [role='status']")?.textContent ?? "";
    expect(text).toMatch(/^Ocurrió un error durante el pago\.$/);
    expect(text).not.toMatch(/sin decir la causa|No pudimos confirmar tu compra/);
  });

  it("la espera de relectura es acotada: entre 10 y 15 s en producción", () => {
    const total = defaultPoll.intervalMs * defaultPoll.attempts;
    expect(total).toBeGreaterThanOrEqual(10_000);
    expect(total).toBeLessThanOrEqual(15_000);
  });

  it("tras un rechazo se puede reintentar con otra tarjeta y registra una sola compra", async () => {
    const client = mockClient();
    renderPay(client);
    await waitUntilPayReady();
    window._handleStripePayment = async () => {
      lastProps?.onStartPayAction();
      lastProps?.onGafaPayErrAction({ message: "Ocurrió un error al completar el pago con Stripe. ERROR-05: Your card was declined." });
    };
    fireEvent.click(payButton());
    await waitFor(() => expect(document.querySelector(".gafa-toast")).toBeTruthy());
    await waitFor(() => expect(payButton().disabled).toBe(false));

    window._handleStripePayment = async () => {
      lastProps?.onStartPayAction();
      lastProps?.onGafaPaySuccessAction({ message: { stripeToken: "tok_visa" } });
    };
    fireEvent.click(payButton());
    await waitFor(() => expect(screen.getByText(/gracias por tu compra/i)).toBeTruthy());
    expect(client.reservatePurchase).toHaveBeenCalledTimes(1);
  });

  it("si el historial no se puede leer tras un error de GafaPay, mantiene el aviso de revisión", async () => {
    const listUserPurchases = vi.fn().mockResolvedValueOnce([]).mockRejectedValue(new Error("Failed to fetch"));
    const client = mockClient({ listUserPurchases });
    renderPay(client);
    await waitUntilPayReady();
    window._handleStripePayment = async () => {
      lastProps?.onStartPayAction();
      lastProps?.onGafaPayErrAction({ message: "Error al cobrar" });
    };
    fireEvent.click(payButton());
    await screen.findByRole("button", { name: "Ver historial de compras" });
    expect(document.body.textContent ?? "").toMatch(/Error al cobrar\./);
    expect(document.body.textContent ?? "").not.toMatch(/No pudimos confirmar tu compra/);
    expect(client.reservatePurchase).not.toHaveBeenCalled();
  });

  it("si no hubo lectura previa del historial, un error de GafaPay mantiene el aviso de revisión", async () => {
    const listUserPurchases = vi.fn().mockRejectedValueOnce(new Error("Failed to fetch")).mockResolvedValue([]);
    const client = mockClient({ listUserPurchases });
    renderPay(client);
    await waitUntilPayReady();
    window._handleStripePayment = async () => {
      lastProps?.onStartPayAction();
      lastProps?.onGafaPayErrAction({ message: "Error al cobrar" });
    };
    fireEvent.click(payButton());
    await screen.findByRole("button", { name: "Ver historial de compras" });
    expect(screen.queryByRole("button", { name: /^pagar/i })).toBeNull();
  });

  it("conserva el descuento del único POST aunque expire la respuesta", async () => {
    const reservatePurchase = vi.fn().mockRejectedValueOnce(new Error("timeout")).mockResolvedValue({ purchaseId: 88 });
    const client = mockClient({
      getCheckoutConfig: async () => ({ ...checkoutConfig(), discountCodesEnabled: true }),
      checkDiscountCode: async ({ code }) => ({ valid: true, code, discountType: "percent", discountNumber: 10, label: "Descuento aplicado" }),
      reservatePurchase,
    });
    renderPay(client);
    await waitUntilPayReady();
    fireEvent.click(screen.getByRole("button", { name: /¿tienes un código de descuento/i }));
    fireEvent.change(screen.getByPlaceholderText(/código/i), { target: { value: "PROMO" } });
    fireEvent.click(screen.getByRole("button", { name: /aplicar/i }));
    await waitFor(() => expect(screen.getByText(/descuento aplicado/i)).toBeTruthy());
    window._handleStripePayment = async () => { lastProps?.onGafaPaySuccessAction({ message: "receipt" }); };
    fireEvent.click(payButton());
    await screen.findByRole("button", { name: "Ver historial de compras" });
    expect(reservatePurchase).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      discountCode: "PROMO",
      paymentData: "receipt",
    }));
  });

  it("en pago el detalle de productos arranca cerrado y se puede abrir", async () => {
    renderPay(mockClient());
    await waitFor(() => {
      expect(screen.getByRole("button", { name: /pagar/i })).toBeTruthy();
    });

    const aside = document.querySelector(".gafa-checkout__cart");
    expect(aside?.getAttribute("data-open")).not.toBe("true");
    fireEvent.click(screen.getByRole("button", { name: /ver productos del carrito/i }));
    expect(aside?.getAttribute("data-open")).toBe("true");
    expect(screen.getByText("SCULPT")).toBeTruthy();
  });

  it("el código de descuento se puede abrir sin desplegar el carrito", async () => {
    renderPay(
      mockClient({
        getCheckoutConfig: async () => ({
          ...checkoutConfig(),
          discountCodesEnabled: true,
          urls: {
            ...checkoutConfig().urls,
            checkDiscountCode:
              "https://buq.partners/api/brand/fitspin/location/polanco/reservation/check-discount-code/_|_/4412",
          },
        }),
        checkDiscountCode: async () => ({ valid: false, code: "X", message: "no" }),
      }),
    );
    await waitFor(() => {
      expect(screen.getByRole("button", { name: /pagar/i })).toBeTruthy();
    });

    const aside = document.querySelector(".gafa-checkout__cart");
    expect(aside?.getAttribute("data-open")).not.toBe("true");
    const discount = screen.getByRole("button", { name: /¿tienes un código de descuento\?/i });
    expect(discount.closest(".gafa-checkout-promo")?.getAttribute("data-kind")).toBe("discount");
    fireEvent.click(discount);
    expect(aside?.getAttribute("data-open")).not.toBe("true");
    expect(screen.getByPlaceholderText(/código/i)).toBeTruthy();
  });

  it("monta GafaPayFront con onStartPayAction (GafaPay lo llama sin optional chaining)", async () => {
    renderPay(mockClient());
    await waitUntilPayReady();

    expect(typeof lastProps?.onStartPayAction).toBe("function");
    expect(() => lastProps?.onStartPayAction()).not.toThrow();
    expect(lastProps?.order.lineItems[0]?.product_type).toBe("App\\Models\\Combos\\Combos");
  });

  it("si el formulario no carga a la primera, reintenta solo y habilita Pagar", async () => {
    mocks.waitForWidgetContent
      .mockRejectedValueOnce(new Error("No se pudo cargar el formulario de pago. Inténtalo de nuevo."))
      .mockResolvedValueOnce(undefined);

    renderPay(mockClient());
    await waitUntilPayReady();

    expect(mocks.loadGafaPay).toHaveBeenCalledTimes(2);
    expect(mocks.mountGafaPayWidget).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole("button", { name: /reintentar/i })).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("si el reintento también falla, muestra Reintentar y vuelve a montar al pulsar", async () => {
    mocks.waitForWidgetContent.mockRejectedValue(
      new Error("No se pudo cargar el formulario de pago. Inténtalo de nuevo."),
    );

    renderPay(mockClient());

    const retry = await waitFor(() => screen.getByRole("button", { name: /reintentar/i }));
    expect(screen.getAllByText(/no se pudo cargar el formulario de pago/i).length).toBeGreaterThan(0);
    expect(payButton().disabled).toBe(true);
    expect(mocks.loadGafaPay).toHaveBeenCalledTimes(2);

    mocks.waitForWidgetContent.mockResolvedValue(undefined);
    fireEvent.click(retry);
    await waitUntilPayReady();
    expect(screen.queryByRole("button", { name: /reintentar/i })).toBeNull();
    expect(mocks.loadGafaPay.mock.calls.length).toBeGreaterThanOrEqual(3);
  });

  it("el CVC inválido sale en toast, sin ERROR-05 ni texto junto al botón", async () => {
    renderPay(mockClient());
    await waitUntilPayReady();

    lastProps?.onGafaPayErrAction({
      message:
        "Ocurrió un error al completar el pago con Stripe. ERROR-05: No se pudo crear la tarjeta. Your card's security code is invalid.",
    });

    await waitFor(() => {
      expect(document.querySelector(".gafa-toast")?.textContent).toMatch(/c[oó]digo de seguridad inválido/i);
    });
    expect(document.querySelector(".gafa-checkout__error")).toBeNull();
    expect(document.body.textContent ?? "").not.toMatch(/ERROR-05/);
    expect(document.body.textContent ?? "").not.toMatch(/runtime de pago/i);
  });

  it("muestra la revisión de compras si el handler de Stripe falla tras invocarlo", async () => {
    window._handleStripePayment = async () => {
      const onStartPayAction = undefined as unknown as () => void;
      onStartPayAction();
    };

    renderPay(mockClient());
    await waitUntilPayReady();

    fireEvent.click(payButton());

    await screen.findByRole("button", { name: "Ver historial de compras" });
    expect(screen.queryByRole("button", { name: /procesando|pagar/i })).toBeNull();
  });

  it("no cobra si Buq bloquea el paquete o la membresía", async () => {
    const stripe = vi.fn();
    window._handleStripePayment = stripe;
    const client = mockClient({
      previewPurchase: vi.fn(async () => {
        throw new Error("Este producto no puede ser comprado porque ha llegado a su límite.");
      }),
    });
    renderPay(client);

    await waitFor(() => {
      expect(screen.getByRole("alert").textContent ?? "").toMatch(/ha llegado a su límite/i);
    });
    expect(screen.getByRole("heading", { name: /lo sentimos/i })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /pagar/i })).toBeNull();
    expect(stripe).not.toHaveBeenCalled();
    expect(client.reservatePurchase).not.toHaveBeenCalled();
    expect(mocks.loadGafaPay).not.toHaveBeenCalled();
    expect(document.querySelector("[data-charge-hold='true']")).toBeNull();
  });

  it("el preflight pasa antes de abrir Stripe", async () => {
    const order: string[] = [];
    const client = mockClient({
      previewPurchase: vi.fn(async () => {
        order.push("preview");
      }),
    });
    renderPay(client);
    await waitUntilPayReady();

    window._handleStripePayment = async () => {
      order.push("stripe");
      lastProps?.onGafaPaySuccessAction({ message: { stripeToken: "tok_visa" } });
    };

    fireEvent.click(payButton());

    await waitFor(() => {
      expect(screen.getByText(/gracias por tu compra/i)).toBeTruthy();
    });
    expect(order).toEqual(["preview", "stripe"]);
  });

  it("tras el cobro de GafaPay llama reservate (paymentByCard/Token) y muestra el thank you", async () => {
    const client = mockClient();
    renderPay(client);
    await waitUntilPayReady();

    window._handleStripePayment = async () => {
      lastProps?.onStartPayAction();
      lastProps?.onGafaPaySuccessAction({ message: { stripeToken: "tok_visa" } });
    };

    fireEvent.click(payButton());

    await waitFor(() => {
      expect(screen.getByText(/gracias por tu compra/i)).toBeTruthy();
    });
    expect(client.reservatePurchase).toHaveBeenCalled();
    expect(client.initialPurchase).not.toHaveBeenCalled();
    expect(screen.getByText(/orden #88/i)).toBeTruthy();
  });

  it("al pagar una clase manda el lugar elegido en reservate", async () => {
    const client = mockClient();
    renderPay(client, {
      meeting: {
        id: 849768,
        name: "HELIPUERTO BICI",
        startsAt: "2026-08-29T09:30:00",
        timezone: "America/Mexico_City",
        serviceName: "HELIPUERTO BICI",
      },
      seatObjectId: 42,
      seatLabel: "42",
    });
    await waitUntilPayReady();
    expect(screen.getByText(/Lugar 42/)).toBeTruthy();

    window._handleStripePayment = async () => {
      lastProps?.onStartPayAction();
      lastProps?.onGafaPaySuccessAction({ message: { stripeToken: "tok_visa" } });
    };
    fireEvent.click(payButton());

    await waitFor(() => expect(client.reservatePurchase).toHaveBeenCalled());
    expect(vi.mocked(client.reservatePurchase!).mock.calls[0][0]).toEqual(
      expect.objectContaining({ meetingId: 849768, seatObjectId: 42 }),
    );
  });

  it("al pagar invitados manda los N lugares", async () => {
    const client = mockClient();
    renderPay(client, {
      meeting: {
        id: 849768,
        name: "HELIPUERTO BICI",
        startsAt: "2026-08-29T09:30:00",
        timezone: "America/Mexico_City",
        serviceName: "HELIPUERTO BICI",
      },
      seatObjectIds: [10, 11, 12],
      seatLabel: "10, 11 y 12",
    });
    await waitUntilPayReady();
    expect(screen.getByText(/Lugares 10, 11 y 12/)).toBeTruthy();

    window._handleStripePayment = async () => {
      lastProps?.onStartPayAction();
      lastProps?.onGafaPaySuccessAction({ message: { stripeToken: "tok_visa" } });
    };
    fireEvent.click(payButton());

    await waitFor(() => expect(client.reservatePurchase).toHaveBeenCalled());
    expect(vi.mocked(client.reservatePurchase!).mock.calls[0][0]).toEqual(
      expect.objectContaining({ meetingId: 849768, seatObjectIds: [10, 11, 12] }),
    );
  });

  it("payment_data es el `message` de GafaPay tal cual (v1: ht.payment_data = e.message)", async () => {
    const client = mockClient();
    renderPay(client);
    await waitUntilPayReady();

    window._handleStripePayment = async () => {
      lastProps?.onStartPayAction();
      lastProps?.onGafaPaySuccessAction({
        message: "NDk0MTE4X3x8X2NoXzNVNXJZ…",
        subscriptionId: null,
        recurringPayment: false,
        webToken: "test",
      });
    };

    fireEvent.click(payButton());

    await waitFor(() => {
      expect(client.reservatePurchase).toHaveBeenCalled();
    });
    const payload = vi.mocked(client.reservatePurchase!).mock.calls[0][0];
    // Producción (Stripe viejo): el recibo base64 viaja como string plano.
    // webToken NO se manda (v1 lo ignora); subscriptionId va top-level.
    expect(payload.paymentData).toBe("NDk0MTE4X3x8X2NoXzNVNXJZ…");
    expect(payload.subscriptionId).toBeNull();
    expect(payload.subscribe).toBe(false);
    expect(payload.lines[0]).toEqual(
      expect.objectContaining({
        id: 971,
        type: "combo",
        amount: 1,
        name: "SCULPT",
        price: 275,
        companiesId: 1,
      }),
    );
  });

  it("carrito persistido sin raw: el JSON del item se resuelve del catálogo al pagar", async () => {
    // El carrito de localStorage puede venir de una versión sin `raw`.
    const client = mockClient({
      getCheckoutConfig: async () => ({
        ...checkoutConfig(),
        combos: [
          {
            id: 971,
            name: "SCULPT",
            type: "combo",
            price: 275,
            priceFinal: 275,
            raw: { id: 971, name: "SCULPT", credits: 1, expiration_days: 30, price_final: "275.00" },
          },
        ],
      }),
    });
    renderPay(client);
    await waitUntilPayReady();

    window._handleStripePayment = async () => {
      lastProps?.onStartPayAction();
      lastProps?.onGafaPaySuccessAction({ message: "recibo" });
    };

    fireEvent.click(payButton());

    await waitFor(() => {
      expect(client.reservatePurchase).toHaveBeenCalled();
    });
    expect(vi.mocked(client.reservatePurchase!).mock.calls[0][0].lines[0]?.raw).toEqual({
      id: 971,
      name: "SCULPT",
      credits: 1,
      expiration_days: 30,
      price_final: "275.00",
    });
  });

  it("si GafaPay contesta con texto, payment_data va sin envolver", async () => {
    const client = mockClient();
    renderPay(client);
    await waitUntilPayReady();

    window._handleStripePayment = async () => {
      lastProps?.onStartPayAction();
      lastProps?.onGafaPaySuccessAction({ message: "Se completó el pago." });
    };

    fireEvent.click(payButton());

    await waitFor(() => {
      expect(client.reservatePurchase).toHaveBeenCalled();
    });
    expect(vi.mocked(client.reservatePurchase!).mock.calls[0][0].paymentData).toBe(
      "Se completó el pago.",
    );
  });

  it("no manda checkout_token: eso registraba la compra como checkout de Recurrente", async () => {
    const client = mockClient();
    renderPay(client);
    await waitUntilPayReady();

    window._handleStripePayment = async () => {
      lastProps?.onStartPayAction();
      lastProps?.onGafaPaySuccessAction({ message: { id: "ch_123" } });
    };

    fireEvent.click(payButton());

    await waitFor(() => {
      expect(client.reservatePurchase).toHaveBeenCalled();
    });
    expect(vi.mocked(client.reservatePurchase!).mock.calls[0][0].checkoutToken).toBeUndefined();
    expect(client.initialPurchase).not.toHaveBeenCalled();
  });

  it("con Stripe no consulta initial-purchase-status", async () => {
    const poll = vi.fn(async () => ({ code: 1 }));
    const client = mockClient({
      pollInitialPurchaseStatus: poll,
    });
    renderPay(client);
    await waitUntilPayReady();

    window._handleStripePayment = async () => {
      lastProps?.onStartPayAction();
      lastProps?.onGafaPaySuccessAction({ message: { id: "ch_123" } });
    };

    fireEvent.click(payButton());

    await waitFor(() => {
      expect(screen.getByText(/gracias por tu compra/i)).toBeTruthy();
    });
    expect(poll).not.toHaveBeenCalled();
  });

  it("no cobra si el cliente no puede registrar la compra", async () => {
    const { reservatePurchase: _ignored, ...rest } = mockClient();
    renderPay(rest as GafaClient);
    await waitUntilPayReady();

    const stripe = vi.fn();
    window._handleStripePayment = stripe;
    fireEvent.click(payButton());

    await screen.findByText(/no pudimos completar la compra/i);
    expect(stripe).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: /procesando/i })).toBeNull();
  });

  it("si reservate trae la reserva, la muestra en el thank you sin poll", async () => {
    useCartStore.setState({
      lines: [cartLine],
      reservation: {
        meetingId: 501,
        meetingName: "HELIPUERTO BICI",
        serviceName: "HELIPUERTO BICI",
        startsAt: "2026-08-18T09:30:00",
        timezone: "America/Mexico_City",
        brandSlug: "fitspin",
        locationSlug: "polanco",
      },
    });
    const poll = vi.fn(async () => ({ code: 1, reservationId: 77 }));
    renderPay(
      mockClient({
        reservatePurchase: vi.fn(async () => ({ purchaseId: 88, reservationId: 77 })),
        pollInitialPurchaseStatus: poll,
      }),
    );
    await waitUntilPayReady();

    window._handleStripePayment = async () => {
      lastProps?.onStartPayAction();
      lastProps?.onGafaPaySuccessAction({ message: { stripeToken: "tok_visa" } });
    };

    fireEvent.click(payButton());

    await waitFor(() => {
      expect(screen.getByText(/reserva confirmada/i)).toBeTruthy();
    });
    expect(screen.getByText(/reserva #77/i)).toBeTruthy();
    expect(poll).not.toHaveBeenCalled();
  });

  it("un timeout al registrar un cobro con crédito abre un historial de solo lectura", async () => {
    const paymentData = { id: "ch_123" };
    const reservatePurchase = vi.fn().mockRejectedValueOnce(new Error("timeout")).mockResolvedValue({ purchaseId: 88 });
    const listUserPurchases = vi.fn().mockResolvedValueOnce([]).mockResolvedValueOnce([]).mockResolvedValue([
      { id: 88, name: "Compra de prueba", total: 255, status: "Pagada" },
    ]);
    const client = mockClient({
      reservatePurchase,
      listUserPurchases,
      getCheckoutConfig: async () => ({
        ...checkoutConfig(), canRedeemStoreCredit: true, storeCreditBalance: 20,
      }),
    });
    const stripe = vi.fn(async () => lastProps?.onGafaPaySuccessAction({ message: paymentData }));
    renderPay(client);
    fireEvent.click(await screen.findByRole("checkbox", { name: "Usar mi crédito en tienda" }));
    await waitUntilPayReady();
    window._handleStripePayment = stripe;
    fireEvent.click(payButton());

    const viewHistory = await screen.findByRole("button", { name: "Ver historial de compras" });
    expect(screen.getByText(/ya recibimos tu cobro/)).toBeTruthy();
    expect(reservatePurchase).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      usedStoreCredit: 20,
      paymentData,
    }));
    fireEvent.click(viewHistory);
    await screen.findByText("Compra de prueba");
    expect(screen.getByText(/ya recibimos tu cobro/)).toBeTruthy();
    expect(stripe).toHaveBeenCalledOnce();
    expect(reservatePurchase).toHaveBeenCalledOnce();
    expect(screen.queryByRole("button", { name: /registrar compra|pagar \$/i })).toBeNull();
  });

  it("mientras registra el cargo no deja cerrar y dice Registrando compra", async () => {
    const onClose = vi.fn();
    let release!: (value: { purchaseId: number }) => void;
    const reservatePurchase = vi.fn(
      () =>
        new Promise<{ purchaseId: number }>((resolve) => {
          release = resolve;
        }),
    );
    const client = mockClient({ reservatePurchase });

    renderPay(client, { onClose });
    await waitUntilPayReady();
    window._handleStripePayment = async () => {
      lastProps?.onStartPayAction();
      lastProps?.onGafaPaySuccessAction({ message: { id: "ch_123" } });
    };

    const pay = payButton();
    act(() => {
      fireEvent.click(pay);
      fireEvent.click(pay);
    });

    await waitFor(() => {
      expect(screen.getByText(/registrando compra/i)).toBeTruthy();
    });
    expect(screen.getByRole<HTMLButtonElement>("button", { name: /registrando compra/i }).disabled).toBe(true);
    expect(reservatePurchase).toHaveBeenCalledOnce();
    expect(screen.queryByRole("button", { name: /cerrar/i })).toBeNull();
    fireEvent.mouseDown(document.querySelector(".gafa-checkout-overlay")!);
    expect(onClose).not.toHaveBeenCalled();

    release({ purchaseId: 88 });
    await waitFor(() => {
      expect(screen.getByText(/gracias por tu compra/i)).toBeTruthy();
    });
    expect(screen.getByRole("button", { name: "Cerrar", exact: true })).toBeTruthy();
  });

  it("si /reservate falla, mantiene el aviso y permite cerrar el overlay", async () => {
    const onClose = vi.fn();
    const reservatePurchase = vi.fn(async () => {
      throw new Error("Server Error");
    });
    const client = mockClient({ reservatePurchase });
    const stripe = vi.fn(async () => {
      lastProps?.onStartPayAction();
      lastProps?.onGafaPaySuccessAction({ message: { id: "ch_123" } });
    });

    renderPay(client, { onClose });
    await waitUntilPayReady();
    window._handleStripePayment = stripe;

    fireEvent.click(payButton());

    await screen.findByText(/ya recibimos tu cobro/i);
    expect(stripe).toHaveBeenCalledOnce();
    expect(reservatePurchase).toHaveBeenCalledOnce();
    expect(screen.getByRole("button", { name: "Revisar compra" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /registrar compra/i })).toBeNull();
    expect(document.querySelector("[data-charge-hold='true']")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Cerrar", exact: true }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe("CheckoutModal Recurrente", () => {
  let lastProps: GafaPayWidgetProps | undefined;

  beforeEach(() => {
    lastProps = undefined;
    useCartStore.setState({ lines: [cartLine], reservation: null });
    mocks.loadGafaPay.mockResolvedValue({
      React: { createElement: () => null },
      ReactDOM: { render: () => undefined, unmountComponentAtNode: () => true },
      elements: { RecurrentePayment: function RecurrentePayment() {} },
    });
    mocks.mountGafaPayWidget.mockImplementation((_runtime, container, _slug, props: GafaPayWidgetProps): GafaPayIsland => {
      lastProps = props;
      if (container instanceof Element) {
        const wrap = document.createElement("div");
        wrap.className = "gafapay-recurrente";
        const button = document.createElement("button");
        button.type = "button";
        button.textContent = "Pago con Tarjeta";
        button.addEventListener("click", () => {
          window.open("https://app.recurrente.com/checkout-session/chk_voltio");
          props.onStartPayAction();
          props.onCheckoutOpenAction?.({
            checkout_token: "chk_voltio",
            redirect: "https://app.recurrente.com/checkout-session/chk_voltio",
          });
        });
        wrap.appendChild(button);
        container.appendChild(wrap);
      }
      return {
        update: (next) => {
          lastProps = next;
        },
        unmount: () => undefined,
      };
    });
    mocks.waitForWidgetContent.mockResolvedValue(undefined);
  });

  afterEach(() => {
    cleanup();
    useCartStore.setState({ lines: [], reservation: null });
    vi.clearAllMocks();
  });

  function recurrenteConfig(): CheckoutConfig {
    return {
      ...checkoutConfig(),
      currency: { prefix: "Q", suffix: "GTQ", code: "GTQ" },
      paymentMethods: [{ id: 9, name: "Recurrente", slug: "recurrente" }],
    };
  }

  it("el CTA abre el pago con tarjeta, POSTea initial-purchase y no llama reservate", async () => {
    const client = mockClient({
      getCheckoutConfig: async () => recurrenteConfig(),
    });
    renderPay(client);

    const pays = await waitFor(() => {
      const buttons = screen.getAllByRole("button", { name: /pagar/i });
      expect(buttons.length).toBeGreaterThanOrEqual(2);
      return buttons;
    });
    expect(document.body.textContent ?? "").not.toMatch(/Recurrente/);
    await waitFor(() => {
      expect((pays[0] as HTMLButtonElement).disabled).toBe(false);
    });

    const popup = vi.spyOn(window, "open").mockReturnValue({ closed: false } as Window);
    try {
      fireEvent.click(pays[0]);

      await waitFor(() => {
        expect(screen.getByText(/gracias por tu compra/i)).toBeTruthy();
      });
      expect(client.initialPurchase).toHaveBeenCalledWith(
        expect.objectContaining({ checkoutToken: "chk_voltio", paymentTypeId: 9 }),
      );
      expect(client.pollInitialPurchaseStatus).toHaveBeenCalled();
      expect(client.reservatePurchase).not.toHaveBeenCalled();
      expect(lastProps?.order.currency).toBe("GTQ");
      expect(lastProps?.termsAndConditions).toBe(true);
    } finally {
      popup.mockRestore();
    }
  });

  it("si se cierra la ventana de Recurrente, revisa el historial sin abrir otra compra", async () => {
    const popup = { closed: false };
    const originalOpen = window.open;
    window.open = () => popup as Window;

    const client = mockClient({
      getCheckoutConfig: async () => recurrenteConfig(),
      pollInitialPurchaseStatus: vi.fn(() => new Promise(() => undefined)),
    });
    renderPay(client);

    const pay = await waitFor(() => {
      const buttons = screen.getAllByRole("button", { name: /pagar/i });
      expect(buttons.length).toBeGreaterThanOrEqual(1);
      return buttons[0] as HTMLButtonElement;
    });
    await waitFor(() => expect(pay.disabled).toBe(false));

    fireEvent.click(pay);

    await waitFor(() => {
      expect(screen.getAllByRole("button", { name: /esperando el pago/i }).length).toBeGreaterThan(0);
    });

    popup.closed = true;

    await screen.findByRole("button", { name: "Ver historial de compras" });
    expect(screen.queryByRole("button", { name: /pagar/i })).toBeNull();
    expect(client.initialPurchase).toHaveBeenCalledOnce();
    expect(client.reservatePurchase).not.toHaveBeenCalled();
    expect(screen.queryByText(/esperando el pago/i)).toBeNull();
    expect(screen.queryByText(/gracias por tu compra/i)).toBeNull();

    window.open = originalOpen;
  });
});

describe("CheckoutModal PayPal CTA", () => {
  const originalOpen = window.open;
  let lastPaypalProps: GafaPayWidgetProps | undefined;

  beforeEach(() => {
    lastPaypalProps = undefined;
    useCartStore.setState({ lines: [cartLine], reservation: null });
    const initXO = vi.fn(() => {
      window.open("https://www.paypal.com/checkoutnow");
    });
    (window as unknown as { paypal: unknown }).paypal = {
      Button: {
        render: (_options: unknown, selector: string | Element) => {
          const node = typeof selector === "string" ? document.querySelector(selector) : selector;
          if (node instanceof HTMLElement) {
            node.innerHTML = `<div class="paypal-button" role="button">PayPal</div>`;
          }
        },
      },
      checkout: { initXO, startFlow: vi.fn(), closeXO: vi.fn() },
    };
    mocks.loadGafaPay.mockResolvedValue({
      React: { createElement: () => null },
      ReactDOM: { render: () => undefined, unmountComponentAtNode: () => true },
      elements: { PaypalPayment: function PaypalPayment() {} },
    });
    mocks.mountGafaPayWidget.mockImplementation((_runtime, container, _slug, props: GafaPayWidgetProps): GafaPayIsland => {
      lastPaypalProps = props;
      if (container instanceof Element) {
        container.innerHTML = `<div id="paypal"></div>`;
        const host = container.querySelector("#paypal");
        const paypal = (window as unknown as {
          paypal?: { Button?: { render?: (options: unknown, selector: string | Element) => unknown } };
        }).paypal;
        paypal?.Button?.render?.(
          {
            payment: () => {
              props.onStartPayAction();
              return "PAY-1";
            },
            onCancel: () => props.onGafaPayErrAction({ message: "Se canceló el pago con PayPal." }),
          },
          host ?? "#paypal",
        );
      }
      return { update: () => undefined, unmount: () => undefined };
    });
    mocks.waitForWidgetContent.mockResolvedValue(undefined);
  });

  afterEach(() => {
    cleanup();
    useCartStore.setState({ lines: [], reservation: null });
    window.open = originalOpen;
    delete (window as unknown as { paypal?: unknown }).paypal;
    vi.clearAllMocks();
  });

  function paypalOnlyClient() {
    return mockClient({
      getCheckoutConfig: async () => ({
        ...checkoutConfig(),
        paymentMethods: [{ id: 3, name: "PayPal", slug: "paypal", gafapayId: 2, order: 1 }],
      }),
    });
  }

  it("cerrar la ventana de PayPal no suelta Pagar: espera a GafaPay", async () => {
    const popup = { closed: false };
    const originalOpen = window.open;
    window.open = () => popup as Window;

    renderPay(paypalOnlyClient());
    const pay = await waitFor(() => screen.getByRole("button", { name: /pagar \$/i }) as HTMLButtonElement);
    await waitFor(() => expect(pay.disabled).toBe(false));

    fireEvent.click(pay);

    await waitFor(() => {
      expect(screen.getByRole("button", { name: /esperando paypal/i })).toBeTruthy();
    });

    popup.closed = true;
    await new Promise((resolve) => setTimeout(resolve, 500));

    expect(screen.getByRole("button", { name: /esperando paypal/i })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /pagar \$/i })).toBeNull();

    lastPaypalProps?.onGafaPayErrAction({ message: "Se canceló el pago con PayPal." });

    await waitFor(() => {
      const button = screen.getByRole("button", { name: /pagar \$/i }) as HTMLButtonElement;
      expect(button.disabled).toBe(false);
    });
    expect(screen.queryByText(/esperando paypal/i)).toBeNull();
    expect(screen.queryByText(/gracias por tu compra/i)).toBeNull();

    window.open = originalOpen;
  });

  it("durante el hold, un segundo clic no abre otro PayPal", async () => {
    const popup = { closed: false };
    const originalOpen = window.open;
    window.open = () => popup as Window;
    const initXO = (window as unknown as { paypal: { checkout: { initXO: ReturnType<typeof vi.fn> } } })
      .paypal.checkout.initXO;

    renderPay(paypalOnlyClient());
    const pay = await waitFor(() => screen.getByRole("button", { name: /pagar \$/i }) as HTMLButtonElement);
    await waitFor(() => expect(pay.disabled).toBe(false));

    fireEvent.click(pay);
    await waitFor(() => {
      expect(screen.getByRole("button", { name: /esperando paypal/i })).toBeTruthy();
    });
    expect(initXO).toHaveBeenCalledTimes(1);

    popup.closed = true;
    await new Promise((resolve) => setTimeout(resolve, 500));
    expect(document.querySelector(".gafa-checkout-paymount")?.getAttribute("data-busy")).toBe("true");

    fireEvent.click(screen.getByRole("button", { name: /esperando paypal/i }));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(initXO).toHaveBeenCalledTimes(1);

    window.open = originalOpen;
  });

  it("si PayPal cierra y GafaPay confirma, registra una sola compra", async () => {
    const popup = { closed: false };
    const originalOpen = window.open;
    window.open = () => popup as Window;
    const client = paypalOnlyClient();

    renderPay(client);
    const pay = await waitFor(() => screen.getByRole("button", { name: /pagar \$/i }) as HTMLButtonElement);
    await waitFor(() => expect(pay.disabled).toBe(false));

    fireEvent.click(pay);
    await waitFor(() => {
      expect(screen.getByRole("button", { name: /esperando paypal/i })).toBeTruthy();
    });

    popup.closed = true;
    await new Promise((resolve) => setTimeout(resolve, 500));
    expect(screen.getByRole("button", { name: /esperando paypal/i })).toBeTruthy();

    lastPaypalProps?.onGafaPaySuccessAction({ message: "NDk0MTE4X3x8X2NoXzNVNXJZ" });

    await waitFor(() => {
      expect(screen.getByText(/gracias por tu compra/i)).toBeTruthy();
    });
    expect(client.reservatePurchase).toHaveBeenCalledTimes(1);

    window.open = originalOpen;
  });

  it("si GafaPay no contesta, el hold termina en la revisión del historial", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const popup = { closed: false };
    const originalOpen = window.open;
    window.open = () => popup as Window;

    try {
      const client = paypalOnlyClient();
      renderPay(client);
      const pay = await waitFor(() => screen.getByRole("button", { name: /pagar \$/i }) as HTMLButtonElement);
      await waitFor(() => expect(pay.disabled).toBe(false));

      fireEvent.click(pay);
      await waitFor(() => {
        expect(screen.getByRole("button", { name: /esperando paypal/i })).toBeTruthy();
      });

      popup.closed = true;
      await vi.advanceTimersByTimeAsync(400);
      expect(screen.getByRole("button", { name: /esperando paypal/i })).toBeTruthy();

      await vi.advanceTimersByTimeAsync(PAYPAL_CLOSE_HOLD_MS);
      await screen.findByRole("button", { name: "Ver historial de compras" });
      expect(screen.queryByRole("button", { name: /pagar \$/i })).toBeNull();
      expect(client.reservatePurchase).not.toHaveBeenCalled();
      expect(screen.queryByText(/gracias por tu compra/i)).toBeNull();
      expect(document.querySelector(".gafa-checkout-purchase-notice [role='status']")?.textContent).toMatch(
        /^Se cerró la ventana de pago antes de recibir la confirmación del cobro\.$/,
      );
      expect(document.body.textContent ?? "").not.toMatch(/No pudimos confirmar tu compra/);
    } finally {
      window.open = originalOpen;
      vi.useRealTimers();
    }
  });

  it("si GafaPay cancela PayPal, el CTA vuelve a Pagar", async () => {
    renderPay(paypalOnlyClient());
    const pay = await waitFor(() => screen.getByRole("button", { name: /pagar \$/i }) as HTMLButtonElement);
    await waitFor(() => expect(pay.disabled).toBe(false));
    await waitFor(() => expect(document.querySelector("#gafa-paypal-cta-hit .paypal-button")).toBeTruthy());

    fireEvent.click(pay);
    await waitFor(() => {
      expect(screen.getByRole("button", { name: /esperando paypal/i })).toBeTruthy();
    });

    lastPaypalProps?.onGafaPayErrAction({ message: "Se canceló el pago con PayPal." });

    await waitFor(() => {
      const button = screen.getByRole("button", { name: /pagar \$/i }) as HTMLButtonElement;
      expect(button.disabled).toBe(false);
    });
    expect(screen.queryByText(/esperando paypal/i)).toBeNull();
    expect(screen.queryByText(/se canceló el pago con paypal/i)).toBeNull();
  });

  it("si PayPal no abre ventana, no se queda en Procesando", async () => {
    mocks.mountGafaPayWidget.mockImplementation((_runtime, container): GafaPayIsland => {
      if (container instanceof Element) {
        container.innerHTML = `<div id="paypal"></div>`;
      }
      return { update: () => undefined, unmount: () => undefined };
    });

    renderPay(paypalOnlyClient());
    const pay = await waitFor(() => screen.getByRole("button", { name: /pagar \$/i }) as HTMLButtonElement);
    await waitFor(() => expect(pay.disabled).toBe(false));

    fireEvent.click(pay);

    await waitFor(() => {
      expect(screen.getByText(/no pudimos abrir paypal/i)).toBeTruthy();
    });
    expect(screen.queryByText(/esperando paypal/i)).toBeNull();
    expect(screen.queryByText(/^procesando/i)).toBeNull();
    expect((screen.getByRole("button", { name: /pagar \$/i }) as HTMLButtonElement).disabled).toBe(false);
  });
});

const membershipLine: CartLine = {
  ...cartLine,
  key: "fitspin:membership:12",
  id: 12,
  type: "membership",
  name: "MEMBRESÍA CDMX",
  price: 3100,
  priceLabel: "$3,100",
  raw: { expiration_days: 30, subscribable: 1 },
};

const oneTimeMembershipLine: CartLine = {
  ...membershipLine,
  key: "fitspin:membership:88",
  id: 88,
  name: "Pase Buen Fin",
  raw: { expiration_days: 30, subscribable: 0 },
};

describe("CheckoutModal membresía (guardar tarjeta + renovar)", () => {
  let lastProps: GafaPayWidgetProps | undefined;

  beforeEach(() => {
    lastProps = undefined;
    useCartStore.setState({ lines: [membershipLine], reservation: null });
    mocks.loadGafaPay.mockResolvedValue({
      React: { createElement: () => null },
      ReactDOM: { render: () => undefined, unmountComponentAtNode: () => true },
      elements: { StripePayment: function StripePayment() {} },
    });
    mocks.mountGafaPayWidget.mockImplementation((_runtime, container, _slug, props: GafaPayWidgetProps): GafaPayIsland => {
      lastProps = props;
      if (container instanceof Element) {
        container.innerHTML = `
          <div class="gafapay-form__group is-checkbox">
            <input id="saveCard" type="checkbox" />
            <input id="recurringPayment" type="checkbox" />
          </div>
        `;
      }
      return {
        update: (next) => {
          lastProps = next;
        },
        unmount: () => undefined,
      };
    });
    mocks.waitForWidgetContent.mockResolvedValue(undefined);
  });

  afterEach(() => {
    cleanup();
    useCartStore.setState({ lines: [], reservation: null });
    delete window._handleStripePayment;
    vi.clearAllMocks();
  });

  it("bloquea el cobro si los checks no aceptan la renovación", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const reportCheckoutWarning = vi.fn();
    renderPay(mockClient({ reportCheckoutWarning }));
    await waitFor(() => expect((screen.getByRole("button", { name: /pagar/i }) as HTMLButtonElement).disabled).toBe(false));
    const renew = document.querySelector<HTMLInputElement>("#recurringPayment")!;
    renew.checked = false;
    renew.disabled = true;
    const charge = vi.fn();
    window._handleStripePayment = charge;
    fireEvent.click(screen.getByRole("button", { name: /pagar/i }));
    await waitFor(() => expect(reportCheckoutWarning).toHaveBeenCalled());
    expect(charge).not.toHaveBeenCalled();
    warn.mockRestore();
  });

  it("las opciones van ON y ocultas; GafaPay recibe hasRecurringPayment", async () => {
    renderPay(mockClient());
    await waitFor(() => {
      expect(screen.getByRole("button", { name: /pagar/i })).toBeTruthy();
    });
    await waitFor(() => expect(lastProps?.hasRecurringPayment).toBe(true));
    expect(lastProps?.paymentFrequency).toBe("30");
    expect(screen.queryByRole("button", { name: /opciones de la membresía/i })).toBeNull();
    expect(screen.queryByLabelText(/guardar mi tarjeta/i)).toBeNull();
    expect(screen.queryByLabelText(/renovar automáticamente/i)).toBeNull();
    expect(document.body.textContent ?? "").not.toMatch(/Recurrente/);
  });

  it("SHOW_MEMBERSHIP_OPTIONS muestra el link y los checks van ON", async () => {
    renderPay(mockClient(), { showMembershipOptions: true });
    await waitFor(() => expect(lastProps?.hasRecurringPayment).toBe(true));
    fireEvent.click(screen.getByRole("button", { name: /opciones de la membresía/i }));
    const save = screen.getByLabelText(/guardar mi tarjeta/i) as HTMLInputElement;
    const renew = screen.getByLabelText(/renovar automáticamente/i) as HTMLInputElement;
    expect(save.checked).toBe(true);
    expect(renew.checked).toBe(true);
    expect(save.className).toContain("gafa-check-input");
  });

  it("al pagar una membresía manda subscribe y set_payment en true y avisa si falta subscription id", async () => {
    const reportCheckoutWarning = vi.fn();
    const client = mockClient({ reportCheckoutWarning });
    renderPay(client);
    await waitFor(() => expect((screen.getByRole("button", { name: /pagar/i }) as HTMLButtonElement).disabled).toBe(false));

    window._handleStripePayment = async () => {
      lastProps?.onStartPayAction();
      lastProps?.onGafaPaySuccessAction({ message: { stripeToken: "tok_visa" }, recurringPayment: false });
    };
    fireEvent.click(screen.getByRole("button", { name: /pagar/i }));

    await waitFor(() => expect(client.reservatePurchase).toHaveBeenCalled());
    expect(vi.mocked(client.reservatePurchase!).mock.calls[0][0]).toEqual(
      expect.objectContaining({ subscribe: true, setPayment: true }),
    );
    expect(reportCheckoutWarning).toHaveBeenCalledWith(
      expect.stringContaining("subscription id"),
      undefined,
    );
  });

  it("si desmarcan renovar, reservate manda subscribe false", async () => {
    const client = mockClient();
    renderPay(client, { showMembershipOptions: true });
    await waitFor(() => expect((screen.getByRole("button", { name: /pagar/i }) as HTMLButtonElement).disabled).toBe(false));

    fireEvent.click(screen.getByRole("button", { name: /opciones de la membresía/i }));
    fireEvent.click(screen.getByLabelText(/renovar automáticamente/i));

    window._handleStripePayment = async () => {
      lastProps?.onStartPayAction();
      lastProps?.onGafaPaySuccessAction({ message: { stripeToken: "tok_visa" }, recurringPayment: true });
    };
    fireEvent.click(screen.getByRole("button", { name: /pagar/i }));

    await waitFor(() => expect(client.reservatePurchase).toHaveBeenCalled());
    expect(vi.mocked(client.reservatePurchase!).mock.calls[0][0]).toEqual(
      expect.objectContaining({ subscribe: false, setPayment: true }),
    );
  });
});

describe("CheckoutModal membresía no suscribible (subscribable=0)", () => {
  let lastProps: GafaPayWidgetProps | undefined;

  beforeEach(() => {
    lastProps = undefined;
    useCartStore.setState({ lines: [oneTimeMembershipLine], reservation: null });
    mocks.loadGafaPay.mockResolvedValue({
      React: { createElement: () => null },
      ReactDOM: { render: () => undefined, unmountComponentAtNode: () => true },
      elements: { StripePayment: function StripePayment() {} },
    });
    mocks.mountGafaPayWidget.mockImplementation((_runtime, container, _slug, props: GafaPayWidgetProps): GafaPayIsland => {
      lastProps = props;
      if (container instanceof Element) {
        container.innerHTML = `
          <div class="gafapay-form__group is-checkbox">
            <input id="saveCard" type="checkbox" />
            <input id="recurringPayment" type="checkbox" />
          </div>
        `;
      }
      return {
        update: (next) => {
          lastProps = next;
        },
        unmount: () => undefined,
      };
    });
    mocks.waitForWidgetContent.mockResolvedValue(undefined);
  });

  afterEach(() => {
    cleanup();
    useCartStore.setState({ lines: [], reservation: null });
    delete window._handleStripePayment;
    vi.clearAllMocks();
  });

  it("no enciende recurrente ni manda paymentFrequency", async () => {
    renderPay(mockClient());
    await waitFor(() => expect(screen.getByRole("button", { name: /pagar/i })).toBeTruthy());
    await waitFor(() => expect(lastProps?.order.lineItems.length).toBeGreaterThan(0));
    expect(lastProps?.hasRecurringPayment).toBe(false);
    expect(lastProps?.paymentFrequency ?? null).toBeNull();
    expect(screen.queryByRole("button", { name: /opciones de la membresía/i })).toBeNull();
  });

  it("paga como cobro único: subscribe false y no exige #recurringPayment", async () => {
    const reportCheckoutWarning = vi.fn();
    const client = mockClient({ reportCheckoutWarning });
    renderPay(client);
    await waitFor(() => expect((screen.getByRole("button", { name: /pagar/i }) as HTMLButtonElement).disabled).toBe(false));

    const renew = document.querySelector<HTMLInputElement>("#recurringPayment")!;
    renew.checked = false;
    renew.disabled = true;

    window._handleStripePayment = async () => {
      lastProps?.onStartPayAction();
      lastProps?.onGafaPaySuccessAction({ message: { stripeToken: "tok_visa" }, recurringPayment: false });
    };
    fireEvent.click(screen.getByRole("button", { name: /pagar/i }));

    await waitFor(() => expect(client.reservatePurchase).toHaveBeenCalled());
    expect(vi.mocked(client.reservatePurchase!).mock.calls[0][0]).toEqual(
      expect.objectContaining({ subscribe: false, setPayment: false }),
    );
    expect(reportCheckoutWarning).not.toHaveBeenCalled();
  });
});
