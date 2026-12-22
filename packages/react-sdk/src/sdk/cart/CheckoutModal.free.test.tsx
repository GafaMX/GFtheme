import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CheckoutConfig, GafaClient, InitialPurchasePayload } from "../client/types";
import type { GafaPayIsland, GafaPayWidgetProps } from "../payments/gafaPay";
import { CheckoutModal } from "../widgets/CheckoutModal";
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

const paidLine: CartLine = {
  key: "fitspin:combo:971",
  id: 971,
  type: "combo",
  name: "SCULPT",
  price: 275,
  priceLabel: "$275",
  amount: 1,
  brandSlug: "fitspin",
  locationSlug: "polanco",
};

const freeLine: CartLine = { ...paidLine, price: 0, priceLabel: "$0" };

function checkoutConfig(overrides: Partial<CheckoutConfig> = {}): CheckoutConfig {
  return {
    brandSlug: "fitspin",
    locationSlug: "polanco",
    currency: { prefix: "$", suffix: "MXN", code: "MXN", locale: "es-MX" },
    paymentMethods: [{ id: 3, name: "Stripe", slug: "stripe" }],
    giftCardsEnabled: false,
    discountCodesEnabled: true,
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
      checkDiscountCode:
        "https://buq.partners/api/brand/fitspin/location/polanco/reservation/check-discount-code/_|_/4412",
    },
    ...overrides,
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
    checkDiscountCode: vi.fn(async ({ code }) => ({
      valid: true,
      code,
      discountType: "percent",
      discountNumber: 100,
      label: "Pedido cubierto",
    })),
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

function renderCheckout(client: GafaClient, language?: string) {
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
        language={language}
        onClose={() => undefined}
      />
    </QueryClientProvider>,
  );
}

describe("CheckoutModal total $0 (sin tarjeta)", () => {
  beforeEach(() => {
    mocks.loadGafaPay.mockResolvedValue({
      React: { createElement: () => null },
      ReactDOM: { render: () => undefined, unmountComponentAtNode: () => true },
      elements: { StripePayment: function StripePayment() {} },
    });
    mocks.mountGafaPayWidget.mockImplementation(
      (_runtime, _container, _slug, _props: GafaPayWidgetProps): GafaPayIsland => ({
        update: () => undefined,
        unmount: () => undefined,
      }),
    );
    mocks.waitForWidgetContent.mockResolvedValue(undefined);
    mocks.ensureLegacyPaypalCheckout.mockResolvedValue(undefined);
  });

  afterEach(() => {
    cleanup();
    clearToasts();
    resetToastHostForTests();
    useCartStore.setState({ lines: [], reservation: null });
    vi.clearAllMocks();
    vi.unstubAllGlobals();
  });

  it("con precio 0 no monta GafaPay y confirma sin payment_data", async () => {
    useCartStore.setState({ lines: [freeLine], reservation: null });
    const client = mockClient();
    renderCheckout(client);

    await waitFor(() => {
      expect(
        (screen.getByRole("button", { name: /confirmar pedido/i }) as HTMLButtonElement).disabled,
      ).toBe(false);
    });
    expect(screen.getByText(/no hace falta tarjeta ni paypal/i)).toBeTruthy();
    expect(screen.queryByText(/pagar con tarjeta/i)).toBeNull();
    expect(mocks.loadGafaPay).not.toHaveBeenCalled();
    expect(mocks.mountGafaPayWidget).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: /confirmar pedido/i }));

    await waitFor(() => expect(client.reservatePurchase).toHaveBeenCalled());
    expect(vi.mocked(client.reservatePurchase!).mock.calls[0][0]).toEqual(
      expect.objectContaining({
        paymentTypeId: 3,
        paymentData: undefined,
      }),
    );
    expect(client.previewPurchase).toHaveBeenCalled();
    expect(client.initialPurchase).not.toHaveBeenCalled();
    expect(screen.getByText(/gracias por tu compra/i)).toBeTruthy();
    expect(screen.getByText(/pedido quedó registrado/i)).toBeTruthy();
    expect(screen.getByText(/\$0\s*MXN/)).toBeTruthy();
  });

  it("con total $0 tampoco registra un paquete bloqueado", async () => {
    useCartStore.setState({ lines: [freeLine], reservation: null });
    const client = mockClient({
      previewPurchase: vi.fn(async () => {
        throw new Error("Lo sentimos, no puedes adquirir esta membresía porque ya cuentas con una igual activa.");
      }),
    });
    renderCheckout(client);

    await waitFor(() => {
      expect(screen.getByRole("alert").textContent ?? "").toMatch(/ya cuentas con una igual activa/i);
    });
    expect(screen.getByRole("heading", { name: /lo sentimos/i })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /confirmar pedido/i })).toBeNull();
    expect(client.reservatePurchase).not.toHaveBeenCalled();
    expect(screen.queryByText(/gracias por tu compra/i)).toBeNull();
  });

  it("con descuento 100% quita la tarjeta y reserva sin payment_data", async () => {
    useCartStore.setState({ lines: [paidLine], reservation: null });
    const client = mockClient();
    renderCheckout(client);

    await waitFor(() => {
      expect((screen.getByRole("button", { name: /pagar/i }) as HTMLButtonElement).disabled).toBe(false);
    });
    expect(mocks.mountGafaPayWidget).toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: /¿tienes un código de descuento\?/i }));
    fireEvent.change(screen.getByPlaceholderText("Código"), { target: { value: "GRATIS" } });
    fireEvent.click(screen.getByRole("button", { name: /aplicar/i }));

    await waitFor(() => {
      expect(
        (screen.getByRole("button", { name: /confirmar pedido/i }) as HTMLButtonElement).disabled,
      ).toBe(false);
    });
    expect(screen.getByText(/no hace falta tarjeta ni paypal/i)).toBeTruthy();
    expect(screen.queryByText(/pagar con tarjeta/i)).toBeNull();
    expect(screen.queryByRole("button", { name: /pagar \$/i })).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: /confirmar pedido/i }));

    await waitFor(() => expect(client.reservatePurchase).toHaveBeenCalled());
    expect(vi.mocked(client.reservatePurchase!).mock.calls[0][0]).toEqual(
      expect.objectContaining({
        paymentData: undefined,
        discountCode: "GRATIS",
      }),
    );
    expect(screen.getByText(/gracias por tu compra/i)).toBeTruthy();
    expect(screen.getByText(/pedido quedó registrado/i)).toBeTruthy();
    expect(screen.getByText(/\$0\s*MXN/)).toBeTruthy();
  });

  it("habilita crédito antes de las promos y después de las líneas, en la moneda y el idioma del estudio", async () => {
    useCartStore.setState({ lines: [paidLine] });
    renderCheckout(mockClient({
      getCheckoutConfig: async () => checkoutConfig({
        canRedeemStoreCredit: true,
        storeCreditBalance: 1300,
        currency: { prefix: "€", suffix: "EUR", code: "EUR", locale: "fr-FR" },
      }),
    }), "fr");
    const checkbox = await screen.findByRole("checkbox", { name: "Utiliser mon crédit boutique" });
    const card = checkbox.closest(".gafa-checkout-credit")!;
    const extras = card.parentElement!;
    expect(extras.firstElementChild).toBe(card);
    expect(extras.previousElementSibling?.className).toBe("gafa-checkout__lines");
    expect(extras.children[1].getAttribute("data-kind")).toBe("discount");
    fireEvent.click(checkbox);
    const field = screen.getByRole<HTMLInputElement>("textbox", { name: "Montant à utiliser" });
    expect(field.value).toBe("275,00");
    expect(field.getAttribute("inputmode")).toBe("decimal");
    expect(field.getAttribute("autocomplete")).toBe("off");
    expect(within(card as HTMLElement).getByText("EUR").getAttribute("aria-hidden")).toBe("true");
    expect(screen.getByRole("button", { name: "Tout utiliser" }).getAttribute("aria-disabled")).toBe("true");
    fireEvent.change(field, { target: { value: "1\u202f200,50" } });
    expect(field.value).toBe("275,00");
    fireEvent.blur(field);
    expect(screen.getByText("Maximum 275,00€").getAttribute("role")).toBe("status");
    fireEvent.change(field, { target: { value: "25,01" } });
    fireEvent.blur(field);
    expect(field.value).toBe("25,01");
    expect(screen.queryByText("Maximum 275,00€")).toBeNull();
    expect(screen.getByText(/vous payez 249,99€ par carte/i).id).toBe(field.getAttribute("aria-describedby"));
    fireEvent.click(screen.getByRole("button", { name: "Tout utiliser" }));
    expect(field.value).toBe("275,00");
    expect(screen.getByText("Crédit boutique").nextElementSibling?.textContent).toBe("−275,00€");
    expect(screen.getByText("Sous-total")).toBeTruthy();
    expect(document.querySelector(".gafa-checkout__total-row--grand")?.getAttribute("aria-live")).toBe("polite");
  });

  it("apaga el crédito al introducir cero explícitamente", async () => {
    useCartStore.setState({ lines: [paidLine] });
    renderCheckout(mockClient({
      getCheckoutConfig: async () => checkoutConfig({ canRedeemStoreCredit: true, storeCreditBalance: 25 }),
    }));
    const checkbox = await screen.findByRole<HTMLInputElement>("checkbox", { name: "Usar mi crédito en tienda" });
    fireEvent.click(checkbox);
    const field = screen.getByRole("textbox", { name: "Monto a usar" });
    fireEvent.change(field, { target: { value: "0" } });
    fireEvent.blur(field);
    expect(checkbox.checked).toBe(false);
    expect(screen.queryByRole("textbox", { name: "Monto a usar" })).toBeNull();
    expect(screen.queryByText("Crédito en tienda")).toBeNull();
  });

  it.each(["", "-25", "abc", "1.500,50"])("mantiene el crédito y bloquea el pago con un monto inválido %j", async (value) => {
    useCartStore.setState({ lines: [paidLine] });
    const client = mockClient({
      getCheckoutConfig: async () => checkoutConfig({ canRedeemStoreCredit: true, storeCreditBalance: 25 }),
    });
    renderCheckout(client);
    const checkbox = await screen.findByRole<HTMLInputElement>("checkbox", { name: "Usar mi crédito en tienda" });
    fireEvent.click(checkbox);
    const pay = screen.getByRole<HTMLButtonElement>("button", { name: "Pagar $250.00" });
    await waitFor(() => expect(pay.disabled).toBe(false));
    const field = screen.getByRole<HTMLInputElement>("textbox", { name: "Monto a usar" });
    fireEvent.change(field, { target: { value } });
    fireEvent.blur(field);
    const error = screen.getByRole("alert");
    expect(error.textContent).toContain("Ingresa un monto");
    expect(field.getAttribute("aria-describedby")?.split(" ")).toContain(error.id);
    expect(field.getAttribute("aria-invalid")).toBe("true");
    expect(field.value).toBe(value);
    expect(checkbox.checked).toBe(true);
    expect(pay.disabled).toBe(true);
    fireEvent.click(pay);
    expect(client.reservatePurchase).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Usar todo" }));
    expect(field.value).toBe("25.00");
    expect(screen.queryByRole("alert")).toBeNull();
    expect(pay.disabled).toBe(false);
  });

  it("muestra el saldo cero con la tarjeta deshabilitada", async () => {
    useCartStore.setState({ lines: [paidLine] });
    renderCheckout(mockClient({
      getCheckoutConfig: async () => checkoutConfig({ canRedeemStoreCredit: true, storeCreditBalance: -1 }),
    }));
    const checkbox = await screen.findByRole<HTMLInputElement>("checkbox", { name: "Usar mi crédito en tienda" });
    expect(checkbox.disabled).toBe(true);
    expect(screen.getByText("Disponible: $0.00")).toBeTruthy();
    expect(screen.getByText("Aún no tienes crédito a favor…")).toBeTruthy();
    expect(screen.queryByRole("textbox", { name: "Monto a usar" })).toBeNull();
  });

  it("limita el crédito al saldo y lo reduce en silencio cuando cambian el descuento y el carrito", async () => {
    const secondLine = { ...paidLine, key: "fitspin:combo:972", id: 972, name: "Otro paquete", price: 50 };
    useCartStore.setState({ lines: [paidLine, secondLine] });
    renderCheckout(mockClient({
      getCheckoutConfig: async () => checkoutConfig({ canRedeemStoreCredit: true, storeCreditBalance: 300.005 }),
      checkDiscountCode: vi.fn(async ({ code }) => ({ valid: true, code, discountAmount: 50 })),
    }));
    fireEvent.click(await screen.findByRole("checkbox", { name: "Usar mi crédito en tienda" }));
    const field = screen.getByRole<HTMLInputElement>("textbox", { name: "Monto a usar" });
    expect(field.value).toBe("300.00");
    fireEvent.click(screen.getByRole("button", { name: /código de descuento/i }));
    fireEvent.change(screen.getByPlaceholderText("Código"), { target: { value: "PROMO" } });
    fireEvent.click(screen.getByRole("button", { name: /aplicar/i }));
    await waitFor(() => expect(field.value).toBe("275.00"));
    fireEvent.click(screen.getByRole("button", { name: "Eliminar Otro paquete" }));
    await waitFor(() => expect(field.value).toBe("225.00"));
    expect(screen.queryByText(/máximo/i)).toBeNull();
    expect(document.querySelector(".gafa-checkout__cart-toggle strong")?.textContent).toBe("$0.00");
  });

  it("confirma un total cubierto con crédito por /reservate sin pasarela", async () => {
    useCartStore.setState({ lines: [paidLine] });
    const client = mockClient({
      getCheckoutConfig: async () => checkoutConfig({ canRedeemStoreCredit: true, storeCreditBalance: 300 }),
    });
    renderCheckout(client);
    fireEvent.click(await screen.findByRole("checkbox", { name: "Usar mi crédito en tienda" }));
    expect(screen.getByText("Tu crédito en tienda cubre todo el pedido")).toBeTruthy();
    await waitFor(() => {
      expect(screen.getByRole<HTMLButtonElement>("button", { name: "Confirmar pedido" }).disabled).toBe(false);
    });
    expect(document.querySelector(".gafa-checkout-paymount")).toBeNull();
    mocks.mountGafaPayWidget.mockClear();
    fireEvent.click(screen.getByRole("button", { name: "Confirmar pedido" }));
    await waitFor(() => expect(client.reservatePurchase).toHaveBeenCalledWith(expect.objectContaining({
      usedStoreCredit: 275,
      paymentData: undefined,
    })));
    expect(client.previewPurchase).toHaveBeenLastCalledWith(expect.objectContaining({ usedStoreCredit: 275 }));
    expect(client.initialPurchase).not.toHaveBeenCalled();
    expect(mocks.mountGafaPayWidget).not.toHaveBeenCalled();
  });

  it("valida el crédito y cobra el resto exacto con GafaPay legado antes de registrar", async () => {
    useCartStore.setState({ lines: [{ ...paidLine, amount: 3 }] });
    const client = mockClient({
      getCheckoutConfig: async () => checkoutConfig({
        canRedeemStoreCredit: true,
        storeCreditBalance: 27.31,
        paymentMethods: [{ id: 7, name: "Conekta", slug: "conekta" }],
      }),
    });
    const updateWidget = vi.fn<(props: GafaPayWidgetProps) => void>();
    mocks.mountGafaPayWidget.mockReturnValue({ update: updateWidget, unmount: () => undefined });
    renderCheckout(client);
    fireEvent.click(await screen.findByRole("checkbox", { name: "Usar mi crédito en tienda" }));
    const cta = await screen.findByRole<HTMLButtonElement>("button", { name: "Pagar $797.69" });
    await waitFor(() => expect(cta.disabled).toBe(false));
    const legacyMount = mocks.mountGafaPayWidget.mock.lastCall!;
    expect(legacyMount).toHaveLength(4);
    expect(legacyMount[2]).toBe("conekta");
    const props: GafaPayWidgetProps = updateWidget.mock.lastCall?.[0] ?? legacyMount[3];
    expect(props.order.lineItems).toContainEqual(expect.objectContaining({
      quantity: 2,
      unitPrice: 265.90,
      totalPrice: 531.80,
    }));
    for (const line of props.order.lineItems) {
      expect(line.totalPrice).toBeCloseTo(line.unitPrice * line.quantity, 5);
    }
    expect(props.order.lineItems.reduce((sum, line) => sum + Math.round(line.unitPrice * 100) * line.quantity, 0))
      .toBe(79769);
    const confirm = vi.fn(() => {
      expect(client.previewPurchase).toHaveBeenLastCalledWith(expect.objectContaining({ usedStoreCredit: 27.31 }));
      props.onGafaPaySuccessAction({ message: { token: "charged" } });
      props.onGafaPaySuccessAction({ message: { token: "charged" } });
    });
    vi.stubGlobal("_handleConektaPayment", confirm);
    fireEvent.click(cta);
    await waitFor(() => expect(client.reservatePurchase).toHaveBeenCalledWith(expect.objectContaining({
      usedStoreCredit: 27.31,
      paymentData: { token: "charged" },
    })));
    expect(confirm).toHaveBeenCalledOnce();
    expect(client.reservatePurchase).toHaveBeenCalledOnce();
    expect(client.initialPurchase).not.toHaveBeenCalled();
  });

  it("ajusta el crédito al mínimo de la marca y permite cubrir todo si hay saldo", async () => {
    useCartStore.setState({ lines: [paidLine] });
    const client = mockClient({
      getCheckoutConfig: async () => checkoutConfig({
        canRedeemStoreCredit: true, storeCreditBalance: 300, minimumCardCharge: 12,
      }),
    });
    renderCheckout(client);
    fireEvent.click(await screen.findByRole("checkbox", { name: "Usar mi crédito en tienda" }));
    const field = screen.getByRole<HTMLInputElement>("textbox", { name: "Monto a usar" });
    fireEvent.change(field, { target: { value: "270.50" } });
    expect(field.value).toBe("263.00");
    expect(screen.getByText(/mínimo de \$12.00 con tarjeta/).getAttribute("role")).toBe("status");
    expect(screen.getByRole("button", { name: "Pagar $12.00" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Usar todo" }));
    expect(screen.queryByText(/mínimo de/)).toBeNull();
    expect(screen.getByRole("button", { name: "Confirmar pedido" })).toBeTruthy();
  });

  it("muestra el decimal interpretado de inmediato cuando el separador no es de miles", async () => {
    useCartStore.setState({ lines: [{ ...paidLine, price: 1700 }] });
    renderCheckout(mockClient({
      getCheckoutConfig: async () => checkoutConfig({ canRedeemStoreCredit: true, storeCreditBalance: 1600 }),
    }));
    fireEvent.click(await screen.findByRole("checkbox", { name: "Usar mi crédito en tienda" }));
    const field = screen.getByRole<HTMLInputElement>("textbox", { name: "Monto a usar" });
    fireEvent.change(field, { target: { value: "0.500" } });
    expect(field.value).toBe("0.50");
    expect(screen.getByRole("button", { name: "Pagar $1,699.50" })).toBeTruthy();
    fireEvent.change(field, { target: { value: "1,500" } });
    expect(screen.getByRole("button", { name: "Pagar $200.00" })).toBeTruthy();
  });

  it.each([
    [{ prefix: "$", suffix: "MXN", code: "MXN" }, "Pagar $1,275.50"],
    [{ prefix: "£", suffix: "", code: "MXN" }, "Pagar £1,275.50"],
    [{ prefix: "£", suffix: "", code: "£" }, "Pagar £1,275.50"],
    [{ prefix: "€", suffix: "EUR", code: "EUR", locale: "fr-FR" }, "Pagar 1,275.50€"],
  ])("conserva el precio y la moneda legacy sin crédito (%j)", async (currency, cta) => {
    const studioCurrency = currency.code === "EUR" ? currency : null;
    useCartStore.setState({ lines: [{ ...paidLine, price: 1275.5 }] });
    renderCheckout(mockClient({
      getCheckoutConfig: async () => checkoutConfig({
        currency,
        storeCreditCurrency: studioCurrency,
        canRedeemStoreCredit: true,
        storeCreditBalance: 200,
      }),
    }), "fr");
    const payButton = await screen.findByRole<HTMLButtonElement>("button", { name: cta });
    await waitFor(() => expect(payButton.disabled).toBe(false));
    const props: GafaPayWidgetProps = mocks.mountGafaPayWidget.mock.lastCall![3];
    expect(props.order.currency).toBe(currency.code);
    const checkbox = screen.queryByRole<HTMLInputElement>("checkbox", { name: /crédit boutique/i });
    if (studioCurrency) expect(checkbox?.checked).toBe(false);
    else expect(checkbox).toBeNull();
  });

  it("oculta el crédito si la marca y el formulario no indican la moneda", async () => {
    useCartStore.setState({ lines: [paidLine] });
    renderCheckout(mockClient({
      getCheckoutConfig: async () => checkoutConfig({
        canRedeemStoreCredit: true, storeCreditBalance: 300, currency: { prefix: "$", suffix: "", code: "" },
      }),
    }));
    await screen.findByRole("button", { name: "Pagar $275" });
    expect(screen.queryByRole("checkbox", { name: "Usar mi crédito en tienda" })).toBeNull();
  });

  it("combina el crédito de tienda con una GiftCard en la validación y el registro", async () => {
    useCartStore.setState({ lines: [paidLine] });
    const client = mockClient({
      getCheckoutConfig: async () => checkoutConfig({
        canRedeemStoreCredit: true, storeCreditBalance: 300, giftCardsEnabled: true,
      }),
      generateGiftCode: vi.fn(async () => "GIFT001"),
      checkGiftCode: vi.fn(async ({ code }) => ({ valid: false, code, httpStatus: 404 })),
    });
    renderCheckout(client);
    fireEvent.click(await screen.findByRole("checkbox", { name: "Usar mi crédito en tienda" }));
    fireEvent.click(screen.getByRole("button", { name: /giftcard/i }));
    await screen.findByText(/código válido/i);
    const cta = screen.getByRole<HTMLButtonElement>("button", { name: "Confirmar pedido" });
    await waitFor(() => expect(cta.disabled).toBe(false));
    fireEvent.click(cta);
    const both = expect.objectContaining({ giftCode: "GIFT001", usedStoreCredit: 275 });
    await waitFor(() => expect(client.reservatePurchase).toHaveBeenCalledWith(both));
    expect(client.previewPurchase).toHaveBeenLastCalledWith(both);
  });

  it("deduplica la confirmación y revisa sin volver a enviar el débito tras perder la respuesta", async () => {
    useCartStore.setState({ lines: [paidLine] });
    const listUserPurchases = vi.fn<GafaClient["listUserPurchases"]>().mockResolvedValue([]);
    const client = mockClient({
      getCheckoutConfig: async () => checkoutConfig({ canRedeemStoreCredit: true, storeCreditBalance: 300 }),
      listUserPurchases,
      reservatePurchase: vi.fn(async () => { throw new Error("Connection lost"); }),
    });
    renderCheckout(client);
    fireEvent.click(await screen.findByRole("checkbox", { name: "Usar mi crédito en tienda" }));
    const cta = screen.getByRole<HTMLButtonElement>("button", { name: "Confirmar pedido" });
    await waitFor(() => expect(cta.disabled).toBe(false));
    fireEvent.click(cta);
    fireEvent.click(cta);
    const checkPurchase = await screen.findByRole("button", { name: "Revisar compra" });
    expect(client.reservatePurchase).toHaveBeenCalledOnce();
    expect(document.querySelector(".gafa-checkout-purchase-notice [role='status']")?.textContent)
      .toMatch(/^Connection lost\.$/);
    expect(document.body.textContent ?? "").not.toMatch(/No pudimos confirmar tu compra/);
    const shortReference = document.querySelector(".gafa-checkout-purchase-notice__reference strong")?.textContent;
    expect(shortReference).toMatch(/^[0-9a-f]{8}$/);
    expect(vi.mocked(client.reservatePurchase!).mock.calls[0][0]).not.toHaveProperty("purchaseAttemptReference");

    fireEvent.click(checkPurchase);
    await waitFor(() => expect(listUserPurchases).toHaveBeenCalledTimes(3));
    expect(client.reservatePurchase).toHaveBeenCalledOnce();
    expect(screen.getByText(shortReference!)).toBeTruthy();
  });

  it("muestra el texto de #323 cuando el total queda debajo del cargo mínimo", async () => {
    useCartStore.setState({ lines: [{ ...paidLine, price: 5 }] });
    renderCheckout(mockClient({
      getCheckoutConfig: async () => checkoutConfig({ canRedeemStoreCredit: true, storeCreditBalance: 2 }),
    }));
    fireEvent.click(await screen.findByRole("checkbox", { name: "Usar mi crédito en tienda" }));
    expect(screen.getByText("El total del pedido es menor que el cargo mínimo de $10.00").getAttribute("role")).toBe("status");
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Pagar $5" }).disabled).toBe(true);
  });

  it("muestra el total del servidor y bloquea la confirmación si el preview difiere", async () => {
    useCartStore.setState({ lines: [paidLine] });
    const client = mockClient({
      getCheckoutConfig: async () => checkoutConfig({ canRedeemStoreCredit: true, storeCreditBalance: 300 }),
      previewPurchase: vi.fn(async ({ usedStoreCredit }: InitialPurchasePayload) =>
        usedStoreCredit ? { total: 5 } : undefined,
      ),
    });
    renderCheckout(client);
    fireEvent.click(await screen.findByRole("checkbox", { name: "Usar mi crédito en tienda" }));
    const cta = await screen.findByRole<HTMLButtonElement>("button", { name: "Confirmar pedido" });
    await waitFor(() => expect(cta.disabled).toBe(false));
    fireEvent.click(cta);
    expect((await screen.findByRole("alert")).textContent).toContain("El total que confirmó el estudio es $5.00");
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Pagar $5.00" }).disabled).toBe(true);
    expect(client.reservatePurchase).not.toHaveBeenCalled();
  });

  it("en la confirmación muestra el total definitivo de /reservate y el aviso de diferencia", async () => {
    useCartStore.setState({ lines: [paidLine] });
    const client = mockClient({
      getCheckoutConfig: async () => checkoutConfig({ canRedeemStoreCredit: true, storeCreditBalance: 300 }),
      reservatePurchase: vi.fn(async () => ({ purchaseId: 88, total: 5 })),
    });
    renderCheckout(client);
    fireEvent.click(await screen.findByRole("checkbox", { name: "Usar mi crédito en tienda" }));
    const cta = await screen.findByRole<HTMLButtonElement>("button", { name: "Confirmar pedido" });
    await waitFor(() => expect(cta.disabled).toBe(false));
    fireEvent.click(cta);
    expect(await screen.findByText("El total que confirmó el estudio es $5.00. Revisa tu pedido.")).toBeTruthy();
    expect(document.querySelector(".gafa-checkout-thanks__total strong")?.textContent?.trim()).toBe("$5.00 MXN");
    expect(client.reservatePurchase).toHaveBeenCalledOnce();
  });
});
