import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CatalogItem, CheckoutConfig, GafaClient } from "../client/types";
import type { GafaPayIsland, GafaPayWidgetProps } from "../payments/gafaPay";
import { CheckoutModal } from "../widgets/CheckoutModal";
import { useCartStore } from "./cartStore";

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

const otherCombo: CatalogItem = {
  id: 12,
  name: "Otro paquete",
  price: 100,
  type: "combo",
};

/** Lo que `/brand/x/combos` devuelve con hide_in_front=1 y solo un link directo ve. */
const privateCombo: CatalogItem = {
  id: 3312,
  name: "Sweat Hours privado",
  price: 500,
  type: "combo",
  raw: { id: 3312, hide_in_front: 1 },
};

const freeHidden: CatalogItem = {
  id: 4001,
  name: "Interno gratis",
  price: 0,
  priceFinal: 0,
  type: "combo",
  raw: { id: 4001, hide_in_front: 1, price: 0 },
};

const sculpt: CatalogItem = {
  id: 971,
  name: "SCULPT",
  price: 275,
  type: "combo",
};

const unlimited: CatalogItem = {
  id: 50,
  name: "Ilimitada",
  price: 999,
  type: "membership",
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
    listCombos: async () => [otherCombo],
    listMemberships: async () => [],
    listProducts: async () => [],
    getProfile: async () => ({
      id: 4412,
      name: "Ana Pérez",
      email: "ana@fitspin.mx",
      firstName: "Ana",
      lastName: "Pérez",
    }),
    getCheckoutConfig: async () => checkoutConfig(),
    previewPurchase: vi.fn(async () => undefined),
    reservatePurchase: vi.fn(async () => ({ purchaseId: 88 })),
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

function renderDeep(
  client: GafaClient,
  preselect: { type: "combo" | "membership" | "product"; id: number },
  language?: string,
) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: 0 } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <CheckoutModal
        client={client}
        preselect={preselect}
        skipCatalog
        deepLink
        language={language}
        onClose={() => undefined}
      />
    </QueryClientProvider>,
  );
}

describe("CheckoutModal link directo", () => {
  beforeEach(() => {
    useCartStore.setState({ lines: [], reservation: null });
    localStorage.removeItem("gafa-sdk:cart-v1");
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
    useCartStore.setState({ lines: [], reservation: null });
    localStorage.removeItem("gafa-sdk:cart-v1");
    vi.clearAllMocks();
  });

  it("con sesión: el paquete llega directo a pagar", async () => {
    const client = mockClient({ listCombos: async () => [sculpt, otherCombo] });
    renderDeep(client, { type: "combo", id: 971 });

    await waitFor(() => {
      expect((screen.getByRole("button", { name: /pagar/i }) as HTMLButtonElement).disabled).toBe(false);
    });
    expect(screen.getByText("SCULPT")).toBeTruthy();
    expect(screen.queryByText("Otro paquete")).toBeNull();
    expect(screen.queryByRole("heading", { name: /lo sentimos/i })).toBeNull();
  });

  it("sin sesión: pide cuenta con el paquete ya en el carrito y, al entrar, va a pagar", async () => {
    let signedIn = false;
    const client = mockClient({
      listCombos: async () => [sculpt],
      getProfile: async () =>
        signedIn ? { id: 4412, name: "Ana", email: "ana@fitspin.mx", firstName: "Ana" } : null,
      login: async () => {
        signedIn = true;
        return { access_token: "t" };
      },
      listRegistrationFields: async () => [],
    });
    renderDeep(client, { type: "combo", id: 971 });

    expect(await screen.findByRole("heading", { name: "Inicia sesión para pagar" })).toBeTruthy();
    expect(useCartStore.getState().lines.map((line) => line.id)).toEqual([971]);

    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "ana@fitspin.mx" } });
    fireEvent.change(screen.getByLabelText("Contraseña"), { target: { value: "secret1" } });
    fireEvent.click(screen.getByRole("button", { name: "Entrar" }));

    await waitFor(() => {
      expect((screen.getByRole("button", { name: /pagar/i }) as HTMLButtonElement).disabled).toBe(false);
    });
    expect(screen.getByText("SCULPT")).toBeTruthy();
  });

  it("un paquete oculto (hide_in_front) se compra por link: el cliente recibe includeHidden", async () => {
    const listCombos = vi.fn(async (_slug: string, options?: { includeHidden?: boolean }) =>
      options?.includeHidden ? [privateCombo, otherCombo] : [otherCombo],
    );
    renderDeep(mockClient({ listCombos }), { type: "combo", id: 3312 });

    await waitFor(() => {
      expect((screen.getByRole("button", { name: /pagar/i }) as HTMLButtonElement).disabled).toBe(false);
    });
    expect(screen.getByText("Sweat Hours privado")).toBeTruthy();
    expect(listCombos).toHaveBeenCalledWith("fitspin", { includeHidden: true });
  });

  it("miss: muestra el listado con el aviso, no «Lo sentimos» (sin sesión)", async () => {
    const client = mockClient({
      listCombos: async () => [otherCombo],
      getProfile: async () => null,
    });
    renderDeep(client, { type: "combo", id: 404 });

    await waitFor(() => {
      expect(screen.getByText("Este paquete ya no está disponible. Elige otro de la lista.")).toBeTruthy();
    });
    expect(screen.getByRole("heading", { name: "Elige tu plan" })).toBeTruthy();
    expect(await screen.findByText("Otro paquete")).toBeTruthy();
    expect(screen.queryByRole("heading", { name: /lo sentimos/i })).toBeNull();
    expect(useCartStore.getState().lines).toEqual([]);
  });

  it("miss con sesión (Buq responde 200 = no existe): también listado con aviso", async () => {
    const client = mockClient({
      listCombos: async () => [otherCombo],
      previewPurchase: vi.fn(async () => undefined),
    });
    renderDeep(client, { type: "combo", id: 404 });

    await waitFor(() => {
      expect(screen.getByText("Este paquete ya no está disponible. Elige otro de la lista.")).toBeTruthy();
    });
    expect(await screen.findByText("Otro paquete")).toBeTruthy();
    expect(screen.queryByRole("heading", { name: /lo sentimos/i })).toBeNull();
    expect(client.reservatePurchase).not.toHaveBeenCalled();
  });

  it("otro tipo con el mismo número no cuenta: ?paquete=50 no vende la membresía 50", async () => {
    const client = mockClient({
      listCombos: async () => [otherCombo],
      listMemberships: async () => [unlimited],
      previewPurchase: vi.fn(async () => undefined),
    });
    renderDeep(client, { type: "combo", id: 50 });

    await waitFor(() => {
      expect(screen.getByText("Este paquete ya no está disponible. Elige otro de la lista.")).toBeTruthy();
    });
    expect(useCartStore.getState().lines).toEqual([]);
  });

  it("el aviso sigue el idioma y el tipo (EN paquete, FR membresía, ES producto)", async () => {
    renderDeep(mockClient({ listCombos: async () => [otherCombo] }), { type: "combo", id: 404 }, "en");
    expect(
      await screen.findByText("This package is no longer available. Please choose another one from the list."),
    ).toBeTruthy();
    cleanup();

    renderDeep(mockClient({ listCombos: async () => [otherCombo] }), { type: "membership", id: 404 }, "fr");
    expect(
      await screen.findByText("Cet abonnement n'est plus disponible. Choisissez-en un autre dans la liste."),
    ).toBeTruthy();
    cleanup();

    renderDeep(mockClient({ listCombos: async () => [otherCombo] }), { type: "product", id: 404 }, "es");
    expect(
      await screen.findByText("Este producto ya no está disponible. Elige otro de la lista."),
    ).toBeTruthy();
  });

  it("una regla de Buq (tope / membresía activa) sigue bloqueando con su mensaje", async () => {
    const client = mockClient({
      listCombos: async () => [],
      listMemberships: async () => [],
      previewPurchase: vi.fn(async () => {
        throw new Error("Lo sentimos, no puedes adquirir esta membresía porque ya cuentas con una igual activa.");
      }),
    });
    renderDeep(client, { type: "membership", id: 50 });

    await waitFor(() => {
      expect(screen.getByRole("alert").textContent ?? "").toMatch(/ya cuentas con una igual activa/i);
    });
    expect(screen.queryByText(/ya no está disponible/i)).toBeNull();
    expect(screen.queryByRole("button", { name: /pagar/i })).toBeNull();
  });

  it("un oculto de $0 por link es un miss: listado con aviso, nada en el carrito ni a pagar", async () => {
    const reservatePurchase = vi.fn(async () => ({ purchaseId: 1 }));
    const client = mockClient({
      // Como el cliente real: solo el link directo ve lo oculto.
      listCombos: async (_slug: string, options?: { includeHidden?: boolean }) =>
        options?.includeHidden ? [freeHidden, otherCombo] : [otherCombo],
      reservatePurchase,
    });
    renderDeep(client, { type: "combo", id: 4001 });

    expect(
      await screen.findByText("Este paquete ya no está disponible. Elige otro de la lista."),
    ).toBeTruthy();
    expect(screen.queryByText("Interno gratis")).toBeNull();
    expect(await screen.findByText("Otro paquete")).toBeTruthy();
    expect(useCartStore.getState().lines).toEqual([]);
    expect((screen.getByRole("button", { name: /ir a pagar/i }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.queryByRole("button", { name: /continuar/i })).toBeNull();
    expect(reservatePurchase).not.toHaveBeenCalled();
  });

  it("un oculto que llega a total $0 (descuento / carrito guardado) se quita y se avisa", async () => {
    useCartStore.getState().addItem({
      id: 4001,
      type: "combo",
      name: "Interno gratis",
      price: 0,
      priceLabel: "$0",
      brandSlug: "fitspin",
      raw: { id: 4001, hide_in_front: 1 },
    });
    const reservatePurchase = vi.fn(async () => ({ purchaseId: 1 }));
    const client = mockClient({ listCombos: async () => [otherCombo], reservatePurchase });
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 0 } } });
    render(
      <QueryClientProvider client={queryClient}>
        <CheckoutModal client={client} skipCatalog onClose={() => undefined} />
      </QueryClientProvider>,
    );

    expect(
      await screen.findByText("Este paquete ya no está disponible. Elige otro de la lista."),
    ).toBeTruthy();
    expect(useCartStore.getState().lines).toEqual([]);
    expect(reservatePurchase).not.toHaveBeenCalled();
  });

  it("el aviso se borra al agregar otro artículo, sin pantalla de revisión", async () => {
    const client = mockClient({ listCombos: async () => [otherCombo], getProfile: async () => null });
    renderDeep(client, { type: "combo", id: 404 });

    const notice = "Este paquete ya no está disponible. Elige otro de la lista.";
    expect(await screen.findByText(notice)).toBeTruthy();
    fireEvent.click(await screen.findByRole("button", { name: /agregar/i }));

    await waitFor(() => expect(screen.queryByText(notice)).toBeNull());
    expect(useCartStore.getState().lines.map((line) => line.id)).toEqual([12]);
    expect(screen.queryByText(/revisando tu compra/i)).toBeNull();
  });

  it("el aviso no sobrevive al cierre: un checkout nuevo arranca limpio", async () => {
    const client = mockClient({ listCombos: async () => [otherCombo], getProfile: async () => null });
    const first = renderDeep(client, { type: "combo", id: 404 });
    const notice = "Este paquete ya no está disponible. Elige otro de la lista.";
    expect(await screen.findByText(notice)).toBeTruthy();
    first.unmount();

    renderDeep(client, { type: "combo", id: 12 });
    await screen.findByRole("heading", { name: "Inicia sesión para pagar" });
    expect(screen.queryByText(notice)).toBeNull();
  });
});
