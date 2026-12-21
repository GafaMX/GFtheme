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
    expect(screen.getByText("$0.00 MXN")).toBeTruthy();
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
    expect(screen.getByText("$0.00 MXN")).toBeTruthy();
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
    fireEvent.change(field, { target: { value: "1,200.50" } });
    expect(field.value).toBe("275,00");
    fireEvent.blur(field);
    expect(screen.getByText("Maximum 275,00€").getAttribute("role")).toBe("status");
    fireEvent.change(field, { target: { value: "25.01" } });
    fireEvent.blur(field);
    expect(field.value).toBe("25,01");
    expect(screen.queryByText("Maximum 275,00€")).toBeNull();
    expect(screen.getByText("Disponible:").id).toBe(field.getAttribute("aria-describedby"));
    expect(screen.getByText("À payer").nextElementSibling?.textContent).toBe("249,99€ EUR");
    expect(screen.getByRole("button", { name: "Payer" })).toBeTruthy();
    expect(screen.getByText(/vérifiez votre commande et payez en toute sécurité/i)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Tout utiliser" }));
    expect(field.value).toBe("275,00");
    expect(screen.getByText("Crédit boutique").nextElementSibling?.textContent).toBe("−275,00€");
    expect(screen.getByText("Sous-total")).toBeTruthy();
    expect(document.querySelector(".gafa-checkout__total-row--grand")?.getAttribute("aria-live")).toBe("polite");
  });

  it.each(["0", ""])("apaga el crédito al salir de un monto %j", async (value) => {
    useCartStore.setState({ lines: [paidLine] });
    renderCheckout(mockClient({
      getCheckoutConfig: async () => checkoutConfig({ canRedeemStoreCredit: true, storeCreditBalance: 25 }),
    }));
    const checkbox = await screen.findByRole<HTMLInputElement>("checkbox", { name: "Usar mi crédito en tienda" });
    fireEvent.click(checkbox);
    const field = screen.getByRole("textbox", { name: "Monto a usar" });
    fireEvent.change(field, { target: { value } });
    expect((field as HTMLInputElement).value).toBe(value === "0" ? "0" : "");
    expect(screen.queryByText("Crédito en tienda")).toBeNull();
    fireEvent.blur(field);
    expect(checkbox.checked).toBe(false);
    expect(screen.queryByRole("textbox", { name: "Monto a usar" })).toBeNull();
    expect(screen.queryByText("Crédito en tienda")).toBeNull();
  });

  it.each(["-25", "abc", "1.50.000"])("marca un monto inválido %j y conserva el crédito aplicado hasta que se corrige", async (value) => {
    useCartStore.setState({ lines: [paidLine] });
    renderCheckout(mockClient({
      getCheckoutConfig: async () => checkoutConfig({ canRedeemStoreCredit: true, storeCreditBalance: 25 }),
    }));
    const checkbox = await screen.findByRole<HTMLInputElement>("checkbox", { name: "Usar mi crédito en tienda" });
    fireEvent.click(checkbox);
    const pay = screen.getByRole<HTMLButtonElement>("button", { name: "Pagar" });
    await waitFor(() => expect(pay.disabled).toBe(false));
    const field = screen.getByRole<HTMLInputElement>("textbox", { name: "Monto a usar" });
    fireEvent.change(field, { target: { value } });
    fireEvent.blur(field);
    expect(field.value).toBe(value);
    expect(field.getAttribute("aria-invalid")).toBe("true");
    expect(screen.getByRole("alert").textContent).toBe("Ingresa un monto válido.");
    expect(checkbox.checked).toBe(true);
    expect(screen.getByText("Crédito en tienda").nextElementSibling?.textContent).toBe("−$25.00");
    expect(pay.disabled).toBe(true);
    fireEvent.change(field, { target: { value: "10" } });
    expect(screen.queryByText("Ingresa un monto válido.")).toBeNull();
    await waitFor(() => expect(pay.disabled).toBe(false));
  });

  it("muestra el saldo cero con la tarjeta deshabilitada", async () => {
    useCartStore.setState({ lines: [paidLine] });
    renderCheckout(mockClient({
      getCheckoutConfig: async () => checkoutConfig({ canRedeemStoreCredit: true, storeCreditBalance: -1 }),
    }));
    const checkbox = await screen.findByRole<HTMLInputElement>("checkbox", { name: "Usar mi crédito en tienda" });
    expect(checkbox.disabled).toBe(true);
    expect(screen.getByText("Disponible:").textContent).toBe("Disponible: $0.00");
    expect(screen.getByText("Aún no tienes crédito a favor…")).toBeTruthy();
    expect(screen.queryByRole("textbox", { name: "Monto a usar" })).toBeNull();
  });

  it("deshabilita el crédito parcial por debajo del mínimo y explica el motivo", async () => {
    useCartStore.setState({ lines: [{ ...paidLine, price: 5 }] });
    renderCheckout(mockClient({
      getCheckoutConfig: async () => checkoutConfig({ canRedeemStoreCredit: true, storeCreditBalance: 4 }),
    }));
    const checkbox = await screen.findByRole<HTMLInputElement>("checkbox", { name: "Usar mi crédito en tienda" });
    const explanation = screen.getByText("El pago con tarjeta requiere un mínimo de $10.00.");
    expect(checkbox.disabled).toBe(true);
    expect(checkbox.checked).toBe(false);
    expect(checkbox.getAttribute("aria-describedby")).toBe(explanation.id);
    expect(screen.queryByText("−$0.00")).toBeNull();
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Pagar $5.00" }).disabled).toBe(true);
  });

  it("permite que el crédito cubra por completo un pedido por debajo del mínimo", async () => {
    useCartStore.setState({ lines: [{ ...paidLine, price: 5 }] });
    renderCheckout(mockClient({
      getCheckoutConfig: async () => checkoutConfig({ canRedeemStoreCredit: true, storeCreditBalance: 5 }),
    }));
    const checkbox = await screen.findByRole<HTMLInputElement>("checkbox", { name: "Usar mi crédito en tienda" });
    expect(checkbox.disabled).toBe(false);
    fireEvent.click(checkbox);
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Confirmar pedido" })).toBeTruthy();
  });

  it.each([
    ["es-MX", "1,500", "1.500"],
    ["es-ES", "1.500", "1,500"],
    ["en-US", "1,500", "1.500"],
    ["fr-FR", "1\u202f500", "1.500"],
  ])("interpreta la agrupación de %s y muestra de inmediato los decimales ambiguos", async (locale, grouped, decimal) => {
    useCartStore.setState({ lines: [{ ...paidLine, price: 2000 }] });
    renderCheckout(mockClient({
      getCheckoutConfig: async () => checkoutConfig({
        currency: { prefix: "€", suffix: "EUR", code: "EUR", locale },
        canRedeemStoreCredit: true,
        storeCreditBalance: 1800,
      }),
    }), "es");
    fireEvent.click(await screen.findByRole("checkbox", { name: "Usar mi crédito en tienda" }));
    const field = screen.getByRole<HTMLInputElement>("textbox", { name: "Monto a usar" });
    const format = new Intl.NumberFormat(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    fireEvent.change(field, { target: { value: grouped } });
    expect(screen.getByText("Crédito en tienda").nextElementSibling?.textContent).toBe(`−${format.format(1500)}€`);
    fireEvent.change(field, { target: { value: decimal } });
    expect(field.value).toBe(format.format(1.50));
    expect(screen.getByText("Crédito en tienda").nextElementSibling?.textContent).toBe(`−${format.format(1.50)}€`);
  });

  it("oculta el crédito si no hay moneda de la sede ni de la marca, aunque el catálogo tenga una", async () => {
    useCartStore.setState({ lines: [paidLine] });
    const client = mockClient({
      getCheckoutConfig: async () => checkoutConfig({
        canRedeemStoreCredit: true,
        storeCreditBalance: 25,
        currency: { prefix: "$", suffix: "", code: "" },
        combos: [{ id: 971, type: "combo", name: "SCULPT", currency: "MXN" }],
      }),
    });
    renderCheckout(client);
    const cta = await screen.findByRole<HTMLButtonElement>("button", { name: "Pagar $275" });
    await waitFor(() => expect(cta.disabled).toBe(false));
    expect(screen.queryByRole("checkbox", { name: "Usar mi crédito en tienda" })).toBeNull();
  });

  it.each([
    [{ prefix: "$", suffix: "USD", code: "USD", locale: "en-US" }, 274.51, "274.50", "$0.50", undefined],
    [{ prefix: "£", suffix: "GBP", code: "GBP", locale: "en-GB" }, 274.71, "274.70", "£0.30", undefined],
    [{ prefix: "Q", suffix: "GTQ", code: "GTQ", locale: "en-GT" }, 273.51, "273.50", "Q1.50", 1.50],
  ] as const)("ajusta a la moneda del estudio %j y respeta el mínimo exacto", async (currency, balance, adjusted, charge, override) => {
    useCartStore.setState({ lines: [paidLine] });
    renderCheckout(mockClient({
      getCheckoutConfig: async () => checkoutConfig({
        currency, canRedeemStoreCredit: true, storeCreditBalance: balance, minimumCardCharge: override,
      }),
    }), "en");
    fireEvent.click(await screen.findByRole("checkbox", { name: "Use my store credit" }));
    const field = screen.getByRole<HTMLInputElement>("textbox", { name: "Amount to use" });
    expect(field.value).toBe(adjusted);
    expect(screen.getByText(`We adjusted your credit so your card is charged at least ${charge}`).getAttribute("role")).toBe("status");
    expect(screen.getByText("You pay").nextElementSibling?.textContent).toBe(`${charge} ${currency.suffix}`);
    expect(screen.getByRole("button", { name: "Pay" })).toBeTruthy();
    fireEvent.change(field, { target: { value: adjusted.slice(0, -1) } });
    expect(screen.queryByText(/we adjusted your credit/i)).toBeNull();
    expect(screen.getByText("You pay").nextElementSibling?.textContent).toBe(`${charge} ${currency.suffix}`);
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
    expect(field.value).toBe("300.01");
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

  it("un timeout al confirmar un pedido cubierto con crédito no vuelve a llamar /reservate", async () => {
    useCartStore.setState({ lines: [paidLine] });
    const reservatePurchase = vi.fn(async () => { throw new Error("Network timeout"); });
    const client = mockClient({
      getCheckoutConfig: async () => checkoutConfig({ canRedeemStoreCredit: true, storeCreditBalance: 275 }),
      reservatePurchase,
    });
    renderCheckout(client);
    fireEvent.click(await screen.findByRole("checkbox", { name: "Usar mi crédito en tienda" }));
    const confirm = screen.getByRole<HTMLButtonElement>("button", { name: "Confirmar pedido" });
    await waitFor(() => expect(confirm.disabled).toBe(false));
    fireEvent.click(confirm);
    expect(await screen.findByText(/revisa tu historial de compras/i)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Ver historial de compras" })).toBeTruthy();
    expect(screen.queryByText("No vuelvas a pagar.")).toBeNull();
    expect(screen.queryByRole("button", { name: "Confirmar pedido" })).toBeNull();
    expect(reservatePurchase).toHaveBeenCalledOnce();
  });

  it("valida el crédito y cobra el resto exacto con GafaPay legado antes de registrar", async () => {
    useCartStore.setState({ lines: [{ ...paidLine, amount: 3 }] });
    const client = mockClient({
      getCheckoutConfig: async () => checkoutConfig({ canRedeemStoreCredit: true, storeCreditBalance: 815.01 }),
    });
    renderCheckout(client);
    fireEvent.click(await screen.findByRole("checkbox", { name: "Usar mi crédito en tienda" }));
    const cta = await screen.findByRole<HTMLButtonElement>("button", { name: "Pagar" });
    expect(screen.getByText("Pagas").nextElementSibling?.textContent).toBe("$10.00 MXN");
    expect(screen.getByText("Ajustamos tu crédito para que el cargo a tu tarjeta sea de al menos $10.00").getAttribute("role")).toBe("status");
    await waitFor(() => expect(cta.disabled).toBe(false));
    const legacyMount = mocks.mountGafaPayWidget.mock.lastCall!;
    expect(legacyMount[4]).toEqual({ legacy: true });
    const props: GafaPayWidgetProps = legacyMount[3];
    expect(props.order.lineItems).toEqual([
      expect.objectContaining({ quantity: 2, unitPrice: 3.33, totalPrice: 6.66 }),
      expect.objectContaining({ quantity: 1, unitPrice: 3.34, totalPrice: 3.34 }),
    ]);
    const confirm = vi.fn(() => {
      expect(client.previewPurchase).toHaveBeenLastCalledWith(expect.objectContaining({ usedStoreCredit: 815 }));
      props.onGafaPaySuccessAction?.({ message: { token: "charged" } });
    });
    vi.stubGlobal("_handleStripePayment", confirm);
    fireEvent.click(cta);
    await waitFor(() => expect(client.reservatePurchase).toHaveBeenCalledWith(expect.objectContaining({
      usedStoreCredit: 815,
      paymentData: { token: "charged" },
    })));
    expect(confirm).toHaveBeenCalledOnce();
    expect(client.initialPurchase).not.toHaveBeenCalled();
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
    expect(within(document.querySelector<HTMLElement>(".gafa-checkout-thanks__lines")!).getByText("$275.00")).toBeTruthy();
    expect(document.querySelector(".gafa-checkout-thanks__total strong")?.textContent?.trim()).toBe("$5.00 MXN");
    expect(client.reservatePurchase).toHaveBeenCalledOnce();
  });
});
