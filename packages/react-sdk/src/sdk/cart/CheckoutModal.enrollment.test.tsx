import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CatalogItem, GafaClient, UserPurchase } from "../client/types";
import { CheckoutModal } from "../widgets/CheckoutModal";
import { useCartStore, type CartLine } from "./cartStore";
import { THE_BASE_ENROLLMENT_LABEL, enrollmentCopy } from "./membershipEnrollment";
import { clearToasts } from "../toast/toastStore";
import { resetToastHostForTests } from "../toast/ToastHost";

const ENROLLMENT = {
  comboId: 3491,
  label: THE_BASE_ENROLLMENT_LABEL,
  membershipIds: [1272, 1271, 1204],
  firstTimeScope: "any_membership" as const,
  mode: "first_purchase" as const,
};

const silver: CatalogItem = {
  id: 1271,
  name: "Silver",
  type: "membership",
  price: 85,
  priceFinal: 85,
  expirationDays: 30,
  subscribable: true,
  raw: { id: 1271, expiration_days: 30, subscribable: 1 },
};

const matricula: CatalogItem = {
  id: 3491,
  name: "Matrícula",
  type: "combo",
  price: 30,
  priceFinal: 30,
  raw: { id: 3491 },
};

const founder: CatalogItem = {
  id: 1203,
  name: "Socio Fundador",
  type: "membership",
  price: 85,
  priceFinal: 85,
  expirationDays: 30,
  subscribable: true,
  raw: { id: 1203, expiration_days: 30, subscribable: 1 },
};

const bono: CatalogItem = {
  id: 88,
  name: "Bono 10 clases",
  type: "combo",
  price: 65,
  priceFinal: 65,
};

const silverLine: CartLine = {
  key: "the-base:membership:1271",
  id: 1271,
  type: "membership",
  name: "Silver",
  price: 85,
  priceLabel: "85€",
  amount: 1,
  brandSlug: "the-base",
  locationSlug: "pozuelo",
  raw: { expiration_days: 30, subscribable: 1 },
};

function mockClient(overrides: Partial<GafaClient> = {}, storeCreditBalance = 0): GafaClient {
  return {
    listBrands: async () => [{ id: 225, name: "The Base", slug: "the-base", currency: { prefix: "€", suffix: "EUR", code: "EUR" } }],
    listLocations: async () => [{ id: 332, name: "Pozuelo", slug: "pozuelo", brandSlug: "the-base" }],
    listCombos: async () => [matricula, bono],
    listMemberships: async () => [silver, founder],
    listProducts: async () => [],
    getProfile: async () => ({
      id: 4412,
      name: "Gabriel",
      email: "gabriel@buq.mx",
      firstName: "Gabriel",
      lastName: "Arrechea",
    }),
    getCheckoutConfig: async () => ({
      brandSlug: "the-base",
      locationSlug: "pozuelo",
      currency: { prefix: "€", suffix: "EUR", code: "EUR" },
      paymentMethods: [{ id: 3, name: "Stripe", slug: "stripe" }],
      giftCardsEnabled: false,
      discountCodesEnabled: true,
      canRedeemStoreCredit: storeCreditBalance > 0,
      storeCreditBalance,
      combos: [matricula, bono],
      memberships: [silver, founder],
      products: [],
      gafapayClientId: "1",
      gafapayClientSecret: "x",
      companiesId: 204,
      locationId: 332,
      userProfileId: 4412,
      urls: {
        reservation: "https://example.test/reservate",
        initialPurchase: "https://example.test/purchase",
        initialPurchaseStatus: "https://example.test/status",
        checkDiscountCode: "https://example.test/check-discount",
      },
    }),
    previewPurchase: vi.fn(async () => undefined),
    reservatePurchase: vi.fn(async () => ({ purchaseId: 88 })),
    checkDiscountCode: vi.fn(async ({ code, lines }) => ({
      valid: true,
      code,
      discountType: "percent",
      discountNumber: 10,
      label: "Familia10",
      raw: { lines },
    })),
    listUserMemberships: vi.fn(async () => []),
    listUserPurchases: vi.fn(async () => []),
    login: async () => ({ access_token: "t" }),
    logout: async () => undefined,
    ...overrides,
  } as GafaClient;
}

function guestThenMember(overrides: Partial<GafaClient> = {}): GafaClient {
  let signedIn = false;
  return mockClient({
    ...overrides,
    getProfile: async () => {
      if (!signedIn) throw new Error("Sin sesión");
      return {
        id: 4412,
        name: "Gabriel",
        email: "gabriel@buq.mx",
        firstName: "Gabriel",
        lastName: "Arrechea",
      };
    },
    login: async () => {
      signedIn = true;
      return { access_token: "t" };
    },
    register: async () => {
      signedIn = true;
      return {};
    },
  });
}

async function signInFromCheckout() {
  fireEvent.change(screen.getByLabelText("Email"), { target: { value: "gabriel@buq.mx" } });
  fireEvent.change(screen.getByLabelText("Contraseña"), { target: { value: "secret1" } });
  fireEvent.click(screen.getByRole("button", { name: "Entrar" }));
}

function renderEnrollment(
  client: GafaClient,
  extras: {
    skipCatalog?: boolean;
    failEnrollment?: boolean;
    chargeEnrollmentFee?: () => Promise<{ message: unknown }>;
    language?: string;
    membershipEnrollment?: unknown;
  } = {},
) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: 0 } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <CheckoutModal
        client={client}
        brandSlug="the-base"
        locationSlug="pozuelo"
        skipCatalog={extras.skipCatalog ?? true}
        language={extras.language}
        membershipEnrollment={extras.membershipEnrollment ?? ENROLLMENT}
        mockPay
        chargeEnrollmentFee={extras.chargeEnrollmentFee ?? (async () => {
          if (extras.failEnrollment) throw new Error("card declined");
          return { message: { mock: true, kind: "enrollment" } };
        })}
        onClose={() => undefined}
      />
    </QueryClientProvider>,
  );
}

describe("CheckoutModal matrícula", () => {
  beforeEach(() => {
    useCartStore.setState({ lines: [silverLine], reservation: null });
  });

  afterEach(() => {
    cleanup();
    clearToasts();
    resetToastHostForTests();
    useCartStore.setState({ lines: [], reservation: null });
    vi.clearAllMocks();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it.each([
    ["es", "Inscripción"],
    ["en", "Enrollment"],
    ["fr", "Inscription"],
  ] as const)("sin etiqueta de marca en %s muestra %s", async (language, label) => {
    renderEnrollment(mockClient(), {
      language,
      membershipEnrollment: { comboId: 3491, membershipIds: [1272, 1271, 1204] },
    });
    await waitFor(() => expect(screen.getByText(`${label} · solo primer pago`)).toBeTruthy());
    if (language !== "es") {
      expect(screen.queryByText("Inscripción · solo primer pago")).toBeNull();
    }
  });

  it.each(["es", "en", "fr"] as const)("con etiqueta de marca en %s sigue Matrícula", async (language) => {
    renderEnrollment(mockClient(), { language });
    await waitFor(() => expect(screen.getByText(/matrícula · solo primer pago/i)).toBeTruthy());
    expect(screen.queryByText("Enrollment · solo primer pago")).toBeNull();
    expect(screen.queryByText("Inscription · solo primer pago")).toBeNull();
  });

  it("muestra la línea atada y el total 115€", async () => {
    renderEnrollment(mockClient(), { skipCatalog: false });
    fireEvent.click(screen.getByRole("button", { name: /ver productos del carrito/i }));
    await waitFor(() => expect(screen.getByText(/matrícula · solo primer pago/i)).toBeTruthy());
    expect(screen.getByText("fijo")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /eliminar matrícula/i })).toBeNull();
    expect(screen.getAllByText(/115\s*€/).length).toBeGreaterThan(0);
  });

  it("oculta el combo Matrícula del catálogo", async () => {
    useCartStore.setState({ lines: [], reservation: null });
    renderEnrollment(mockClient(), { skipCatalog: false });
    await waitFor(() => expect(screen.getByRole("tab", { name: /paquetes/i })).toBeTruthy());
    fireEvent.click(screen.getByRole("tab", { name: /paquetes/i }));
    await waitFor(() => expect(screen.getByText(/bono 10 clases/i)).toBeTruthy());
    expect(screen.queryByRole("heading", { name: /^matrícula$/i })).toBeNull();
    expect(screen.queryByText(/^matrícula$/i)).toBeNull();
  });

  it("el descuento no aplica a la matrícula", async () => {
    const client = mockClient();
    renderEnrollment(client);
    await waitFor(() => expect(screen.getByText(/matrícula · solo primer pago/i)).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: /¿tienes un código de descuento/i }));
    fireEvent.change(screen.getByPlaceholderText(/código/i), { target: { value: "Familia10" } });
    fireEvent.click(screen.getByRole("button", { name: /aplicar/i }));
    await waitFor(() => expect(screen.getByText(/familia10/i)).toBeTruthy());
    expect(screen.getByText(/8[.,]50/)).toBeTruthy();
    expect(vi.mocked(client.checkDiscountCode!).mock.calls[0][0].lines).toEqual([
      { id: 1271, type: "membership" },
    ]);
  });

  it("invitado con el plan en el carrito entra y cae en Pagar con matrícula", async () => {
    renderEnrollment(guestThenMember());
    expect(await screen.findByRole("heading", { name: /inicia sesión para pagar/i })).toBeTruthy();
    expect(screen.queryByRole("heading", { name: /elige tu plan/i })).toBeNull();
    await waitFor(() => expect(screen.getByText(/matrícula · solo primer pago/i)).toBeTruthy());
    await signInFromCheckout();
    await waitFor(() => expect(screen.getByText(/pago de prueba/i)).toBeTruthy());
    expect(screen.queryByRole("heading", { name: /elige tu plan/i })).toBeNull();
    expect(screen.getByText(/matrícula · solo primer pago/i)).toBeTruthy();
    expect((screen.getByRole("button", { name: /pagar 115/i }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("si al entrar resulta socio, se quita la matrícula y sigue en Pagar", async () => {
    renderEnrollment(
      guestThenMember({
        listUserMemberships: async () => [{ id: 9, membershipId: 1272, name: "Bronze" }],
      }),
    );
    expect(await screen.findByRole("heading", { name: /inicia sesión para pagar/i })).toBeTruthy();
    await waitFor(() => expect(screen.getByText(/matrícula · solo primer pago/i)).toBeTruthy());
    await signInFromCheckout();
    await waitFor(() => expect(screen.getByText(/pago de prueba/i)).toBeTruthy());
    await waitFor(() => expect(screen.queryByText(/solo primer pago/i)).toBeNull());
    expect(screen.queryByRole("heading", { name: /elige tu plan/i })).toBeNull();
    expect((screen.getByRole("button", { name: /pagar 85/i }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("desde el catálogo, Ir a pagar pide cuenta y al entrar va a Pagar (no al catálogo)", async () => {
    renderEnrollment(guestThenMember(), { skipCatalog: false });
    fireEvent.click(screen.getByRole("button", { name: /ver productos del carrito/i }));
    await waitFor(() => expect(screen.getByText(/matrícula · solo primer pago/i)).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: /ir a pagar/i }));
    expect(await screen.findByRole("heading", { name: /inicia sesión para pagar/i })).toBeTruthy();
    await signInFromCheckout();
    await waitFor(() => expect(screen.getByText(/pago de prueba/i)).toBeTruthy());
    expect(screen.queryByRole("heading", { name: /elige tu plan/i })).toBeNull();
    expect(screen.getByText(/matrícula · solo primer pago/i)).toBeTruthy();
  });

  it("con mockPay, Ir a pagar muestra el panel y no se queda revisando", async () => {
    renderEnrollment(mockClient(), { skipCatalog: false, failEnrollment: true });
    fireEvent.click(screen.getByRole("button", { name: /ver productos del carrito/i }));
    await waitFor(() => expect(screen.getByText(/matrícula · solo primer pago/i)).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: /ir a pagar/i }));
    await waitFor(() => expect(screen.getByText(/pago de prueba/i)).toBeTruthy());
    expect(screen.queryByText(/revisando tu compra/i)).toBeNull();
    expect((screen.getByRole("button", { name: /pagar/i }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("un Pagar hace dos cargos: membresía recurrente y matrícula única", async () => {
    const client = mockClient();
    renderEnrollment(client);
    await waitFor(() => {
      expect((screen.getByRole("button", { name: /pagar/i }) as HTMLButtonElement).disabled).toBe(false);
    });
    fireEvent.click(screen.getByRole("button", { name: /pagar/i }));
    await waitFor(() => expect(client.reservatePurchase).toHaveBeenCalledTimes(2));
    const [membership, enrollment] = vi.mocked(client.reservatePurchase!).mock.calls.map((call) => call[0]);
    expect(membership.lines.map((line) => line.id)).toEqual([1271]);
    expect(membership.subscribe).toBe(true);
    expect(enrollment.lines.map((line) => line.id)).toEqual([3491]);
    expect(enrollment.subscribe).toBe(false);
    expect(enrollment.discountCode).toBeNull();
    expect(screen.getByText(/gracias por tu compra/i)).toBeTruthy();
  });

  it("si el segundo cobro falla muestra el aviso en español", async () => {
    const reportCheckoutWarning = vi.fn();
    const client = mockClient({ reportCheckoutWarning });
    renderEnrollment(client, { failEnrollment: true });
    await waitFor(() => {
      expect((screen.getByRole("button", { name: /pagar/i }) as HTMLButtonElement).disabled).toBe(false);
    });
    fireEvent.click(screen.getByRole("button", { name: /pagar/i }));
    await waitFor(() => expect(screen.getAllByText(enrollmentCopy(ENROLLMENT).chargeFailed).length).toBeGreaterThan(0));
    expect(client.reservatePurchase).toHaveBeenCalled();
    expect(vi.mocked(client.reservatePurchase!).mock.calls[0][0].lines[0]?.id).toBe(1271);
    await waitFor(() => expect(reportCheckoutWarning).toHaveBeenCalled());
    const notice = reportCheckoutWarning.mock.calls[0]?.[1] as { customerEmail?: string; membershipName?: string };
    expect(notice.customerEmail).toBe("gabriel@buq.mx");
    expect(notice.membershipName).toBe("Silver");
  });

  it("reduce el crédito para respetar el mínimo y registra la membresía y matrícula por separado", async () => {
    const client = mockClient({}, 110);
    const getConfig = client.getCheckoutConfig!;
    client.getCheckoutConfig = async (payload) => ({
      ...await getConfig(payload), minimumCardCharge: 10,
    });
    const chargeEnrollmentFee = vi.fn();
    renderEnrollment(client, { chargeEnrollmentFee });
    fireEvent.click(await screen.findByRole("checkbox", { name: "Usar mi crédito en tienda" }));
    expect(screen.getByText(/ajustamos el crédito.*10[.,]00€/i)).toBeTruthy();
    fireEvent.click(await screen.findByRole("button", { name: /pagar 10[.,]00€/i }));
    await screen.findByText(/gracias por tu compra/i);
    const purchases = vi.mocked(client.reservatePurchase!).mock.calls.map(([payload]) => ({
      ids: payload.lines.map((line) => line.id),
      credit: payload.usedStoreCredit,
    }));
    expect(purchases).toEqual([{ ids: [1271], credit: 75 }, { ids: [3491], credit: 30 }]);
    expect(chargeEnrollmentFee).not.toHaveBeenCalled();
    expect(vi.mocked(client.previewPurchase!).mock.calls.map(([payload]) => payload.usedStoreCredit))
      .toEqual([75, 30]);
  });

  it("confirma dos registros sin pasarela cuando el crédito cubre todo", async () => {
    const client = mockClient({}, 115);
    const chargeEnrollmentFee = vi.fn();
    renderEnrollment(client, { chargeEnrollmentFee });
    fireEvent.click(await screen.findByRole("checkbox", { name: "Usar mi crédito en tienda" }));
    const confirm = await screen.findByRole<HTMLButtonElement>("button", { name: "Confirmar pedido" });
    await waitFor(() => expect(confirm.disabled).toBe(false));
    fireEvent.click(confirm);
    await screen.findByText(/gracias por tu compra/i);
    const purchases = vi.mocked(client.reservatePurchase!).mock.calls;
    expect(purchases.map(([payload]) => [payload.lines[0].id, payload.usedStoreCredit, payload.paymentData]))
      .toEqual([[1271, 85, undefined], [3491, 30, undefined]]);
    expect(chargeEnrollmentFee).not.toHaveBeenCalled();
  });

  it("asocia la GiftCard a la membresía y conserva el registro separado de la matrícula", async () => {
    const client = mockClient({
      generateGiftCode: vi.fn(async () => "GIFT001"),
      checkGiftCode: vi.fn(async ({ code }) => ({ valid: false, code, httpStatus: 404 })),
    }, 20);
    const getConfig = client.getCheckoutConfig!;
    client.getCheckoutConfig = async (payload) => ({ ...await getConfig(payload), giftCardsEnabled: true });
    renderEnrollment(client);
    fireEvent.click(await screen.findByRole("checkbox", { name: "Usar mi crédito en tienda" }));
    fireEvent.click(screen.getByRole("button", { name: /convertir en giftcard/i }));
    await screen.findByText(/código válido/i);
    const cta = screen.getByRole<HTMLButtonElement>("button", { name: /pagar 95[.,]00€/i });
    await waitFor(() => expect(cta.disabled).toBe(false));
    fireEvent.click(cta);
    await screen.findByText(/gracias por tu compra/i);
    const [membership, enrollment] = vi.mocked(client.reservatePurchase!).mock.calls.map(([payload]) => payload);
    expect(membership.lines.map((line) => line.id)).toEqual([1271]);
    expect(membership.giftCode).toBe("GIFT001");
    expect(enrollment.lines.map((line) => line.id)).toEqual([3491]);
    expect(enrollment.giftCode).toBeNull();
    expect(enrollment.usedStoreCredit).toBe(20);
  });

  it("revisa el historial aunque falle la lectura y conserva un solo registro de matrícula cubierta", async () => {
    const history = vi.fn<GafaClient["listUserPurchases"]>().mockRejectedValue(new Error("History unavailable"));
    const client = mockClient({
      listUserPurchases: history,
      reservatePurchase: vi.fn<NonNullable<GafaClient["reservatePurchase"]>>()
        .mockResolvedValueOnce({ purchaseId: 88, total: 85 })
        .mockRejectedValue(new Error("Lost enrollment registration response")),
    }, 30);
    const chargeEnrollmentFee = vi.fn();
    renderEnrollment(client, { chargeEnrollmentFee });
    fireEvent.click(await screen.findByRole("checkbox", { name: "Usar mi crédito en tienda" }));
    fireEvent.click(await screen.findByRole("button", { name: /pagar 85[.,]00€/i }));

    const check = await screen.findByRole("button", { name: "Revisar compra" });
    expect(history).toHaveBeenCalledTimes(3);
    expect(client.reservatePurchase).toHaveBeenCalledTimes(2);
    const [membership, fee] = vi.mocked(client.reservatePurchase!).mock.calls.map(([payload]) => payload);
    expect(membership.usedStoreCredit).toBeUndefined();
    expect(fee.usedStoreCredit).toBe(30);
    expect(fee.paymentData).toBeUndefined();
    expect(fee).not.toHaveProperty("purchaseAttemptReference");
    expect(chargeEnrollmentFee).not.toHaveBeenCalled();
    const warning = document.querySelector(".gafa-checkout-purchase-notice [role='status']");
    expect(warning?.textContent).toMatch(/^Lost enrollment registration response\.$/);
    expect(document.body.textContent).not.toContain("No pudimos confirmar tu compra");
    expect(document.body.textContent).not.toContain("sin decir la causa");
    expect(document.querySelector(".gafa-checkout-purchase-notice__reference strong")?.textContent)
      .toMatch(/^[0-9a-f]{8}$/);
    fireEvent.click(check);
    await waitFor(() => expect(history).toHaveBeenCalledTimes(4));
    expect(client.reservatePurchase).toHaveBeenCalledTimes(2);
  });

  it("detiene un cobro de matrícula con crédito cuando la respuesta del proveedor es incierta", async () => {
    const history = vi.fn<GafaClient["listUserPurchases"]>().mockResolvedValue([]);
    const chargeEnrollmentFee = vi.fn(async () => { throw new Error("Gateway response lost"); });
    const client = mockClient({ listUserPurchases: history }, 20);
    renderEnrollment(client, { chargeEnrollmentFee });
    fireEvent.click(await screen.findByRole("checkbox", { name: "Usar mi crédito en tienda" }));
    fireEvent.click(await screen.findByRole("button", { name: /pagar 95[.,]00€/i }));
    const check = await screen.findByRole("button", { name: "Revisar compra" });
    const notice = () => document.querySelector(".gafa-checkout-purchase-notice [role='status']")?.textContent ?? "";
    expect(notice()).toMatch(/^Gateway response lost\.$/);
    expect(document.body.textContent).not.toContain("No pudimos confirmar tu compra");
    expect(screen.getByRole("button", { name: "Copiar" })).toBeTruthy();
    expect(history).toHaveBeenCalledTimes(3);
    fireEvent.click(check);
    await waitFor(() => expect(history).toHaveBeenCalledTimes(4));
    // Revisar compra conserva el error real, no vuelve a un aviso genérico.
    expect(notice()).toMatch(/^Gateway response lost\.$/);
    expect(document.body.textContent).not.toContain("No pudimos confirmar tu compra");
    expect(chargeEnrollmentFee).toHaveBeenCalledOnce();
    expect(client.reservatePurchase).toHaveBeenCalledOnce();
  });

  it("reporta a Sentry la membresía cobrada con crédito si hay compras ambiguas en el historial", async () => {
    const captureException = vi.fn();
    vi.stubGlobal("Sentry", { captureException });
    const match: UserPurchase = {
      id: 88, itemId: 1271, name: "Silver", status: "paid", total: 80, createdAt: new Date().toISOString(),
    };
    const history = vi.fn<GafaClient["listUserPurchases"]>()
      .mockResolvedValueOnce([]).mockResolvedValueOnce([]).mockResolvedValue([match, { ...match, id: 89 }]);
    const client = mockClient({
      listUserPurchases: history,
      reservatePurchase: vi.fn(async () => { throw new Error("Registration timed out"); }),
    }, 35);
    renderEnrollment(client);
    fireEvent.click(await screen.findByRole("checkbox", { name: "Usar mi crédito en tienda" }));
    fireEvent.click(await screen.findByRole("button", { name: /pagar 80[.,]00€/i }));

    const check = await screen.findByRole("button", { name: "Revisar compra" });
    const [payload] = vi.mocked(client.reservatePurchase!).mock.calls[0];
    expect(payload.usedStoreCredit).toBe(5);
    const { request_reference: reference } = captureException.mock.calls[0][1].extra;
    expect(reference).toMatch(/:membership$/);
    expect(payload).not.toHaveProperty("purchaseAttemptReference");
    const warning = screen.getByText(/El cargo a tu tarjeta se realizó/);
    expect(screen.getByText(reference.slice(0, 8))).toBeTruthy();
    expect(document.body.textContent).not.toContain(reference);
    expect(warning.textContent).toContain("complete el registro");
    expect(captureException).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ name: "GafaSdkCheckoutChargedNotRegistered" }),
      { extra: { request_reference: reference, part: "membership" } },
    );
    fireEvent.click(check);
    await waitFor(() => expect(history).toHaveBeenCalledTimes(4));
    expect(captureException).toHaveBeenCalledOnce();
    expect(check.getAttribute("data-recovery")).toBe("true");
    expect(screen.getByText("No vuelvas a pagar; ya recibimos tu cobro.").tagName).toBe("STRONG");
    expect(client.reservatePurchase).toHaveBeenCalledOnce();
  });

  it("emite el diagnóstico de matrícula cobrada y recupera su registro solo desde el historial", async () => {
    const history = vi.fn<GafaClient["listUserPurchases"]>().mockResolvedValue([]);
    const client = mockClient({
      listUserPurchases: history,
      reservatePurchase: vi.fn<NonNullable<GafaClient["reservatePurchase"]>>()
        .mockResolvedValueOnce({ purchaseId: 88, total: 85 })
        .mockRejectedValue(new Error("Lost enrollment registration response")),
    }, 20);
    const chargeEnrollmentFee = vi.fn(async () => ({ message: { token: "private-payment-token" } }));
    renderEnrollment(client, { chargeEnrollmentFee });
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const eventListener = vi.fn();
    document.addEventListener("gafa:checkout-charged-not-registered", eventListener, { once: true });
    try {
      fireEvent.click(await screen.findByRole("checkbox", { name: "Usar mi crédito en tienda" }));
      fireEvent.click(await screen.findByRole("button", { name: /pagar 95[.,]00€/i }));
      const check = await screen.findByRole("button", { name: "Revisar compra" });
      const fee = vi.mocked(client.reservatePurchase!).mock.calls[1][0];
      expect(fee.usedStoreCredit).toBe(20);
      expect(screen.getByText(/El cargo a tu tarjeta se realizó/)).toBeTruthy();
      const detail = (eventListener.mock.calls[0][0] as CustomEvent).detail;
      expect(detail).toEqual({ request_reference: expect.stringMatching(/:enrollment$/), part: "enrollment" });
      expect(screen.getByText(detail.request_reference.slice(0, 8))).toBeTruthy();
      expect(consoleError).toHaveBeenCalledWith("[gafa-sdk] Checkout charged but not registered", detail);
      expect(eventListener).toHaveBeenCalledOnce();
      expect((eventListener.mock.calls[0][0] as CustomEvent).detail).toEqual(detail);

      history.mockResolvedValue([
        { id: 88, itemId: 1271, name: "Silver", status: "paid", total: 85, createdAt: new Date().toISOString() },
        { id: 89, itemId: 3491, name: "Matrícula", status: "paid", total: 10, createdAt: new Date().toISOString() },
      ]);
      fireEvent.click(check);
      await screen.findByText(/gracias por tu compra/i);
      expect(chargeEnrollmentFee).toHaveBeenCalledOnce();
      expect(client.reservatePurchase).toHaveBeenCalledTimes(2);
    } finally {
      document.removeEventListener("gafa:checkout-charged-not-registered", eventListener);
    }
  });

  it("rechaza reutilizar el token de membresía en el segundo POST", async () => {
    const chargeEnrollmentFee = vi.fn(async () => ({ message: { kind: "membership", mock: true } }));
    const client = mockClient({}, 20);
    renderEnrollment(client, { chargeEnrollmentFee });
    fireEvent.click(await screen.findByRole("checkbox", { name: "Usar mi crédito en tienda" }));
    fireEvent.click(await screen.findByRole("button", { name: /pagar 95[.,]00€/i }));

    const review = await screen.findByRole("button", { name: "Revisar compra" });
    expect(client.reservatePurchase).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      lines: [expect.objectContaining({ id: 1271 })],
      paymentData: { mock: true, kind: "membership" },
    }));
    fireEvent.click(review);
    expect(client.reservatePurchase).toHaveBeenCalledOnce();
    expect(chargeEnrollmentFee).toHaveBeenCalledOnce();
  });

  it("Socio Fundador no agrega matrícula", async () => {
    useCartStore.setState({
      lines: [
        {
          ...silverLine,
          id: 1203,
          key: "the-base:membership:1203",
          name: "Socio Fundador",
        },
      ],
      reservation: null,
    });
    renderEnrollment(mockClient());
    await waitFor(() => expect(screen.getByText(/socio fundador/i)).toBeTruthy());
    expect(screen.queryByText(/solo primer pago/i)).toBeNull();
  });
});
