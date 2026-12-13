import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useCartStore } from "./cartStore";
import {
  deepLinkMissNotice,
  openCheckoutDeepLink,
  parseCheckoutDeepLink,
  stripCheckoutDeepLinkParam,
  takeCheckoutDeepLink,
} from "./checkoutDeepLink";

function setUrl(url: string) {
  window.history.replaceState(null, "", url);
}

describe("parseCheckoutDeepLink", () => {
  it("lee paquete/package como combo, membresia/membership y producto/product", () => {
    expect(parseCheckoutDeepLink("?paquete=3312")).toEqual({ type: "combo", id: 3312, param: "paquete" });
    expect(parseCheckoutDeepLink("?package=7")).toEqual({ type: "combo", id: 7, param: "package" });
    expect(parseCheckoutDeepLink("?membresia=1143")).toEqual({ type: "membership", id: 1143, param: "membresia" });
    expect(parseCheckoutDeepLink("?membership=5")).toEqual({ type: "membership", id: 5, param: "membership" });
    expect(parseCheckoutDeepLink("?producto=9")).toEqual({ type: "product", id: 9, param: "producto" });
    expect(parseCheckoutDeepLink("?product=9")).toEqual({ type: "product", id: 9, param: "product" });
  });

  it("solo acepta enteros positivos", () => {
    for (const bad of ["", "0", "-3", "12.5", "1e3", "abc", "12abc", "%20", "99999999999999999999"]) {
      expect(parseCheckoutDeepLink(`?paquete=${bad}`)).toBeNull();
    }
    expect(parseCheckoutDeepLink("")).toBeNull();
    expect(parseCheckoutDeepLink("?utm_source=ig")).toBeNull();
  });

  it("un ?product=slug de otro plugin no se confunde con un id", () => {
    expect(parseCheckoutDeepLink("?product=camiseta-azul")).toBeNull();
  });

  it("si vienen varios gana el primero válido (paquete antes que membresía)", () => {
    expect(parseCheckoutDeepLink("?membresia=2&paquete=1")?.type).toBe("combo");
    expect(parseCheckoutDeepLink("?paquete=abc&membresia=2")).toMatchObject({ type: "membership", id: 2 });
  });
});

describe("stripCheckoutDeepLinkParam", () => {
  afterEach(() => setUrl("/"));

  it("quita solo el param consumido y conserva el resto, el orden y el hash", () => {
    setUrl("/comprar?utm_source=ig&paquete=3312&lang=fr+CA#mis-paquetes");
    stripCheckoutDeepLinkParam("paquete");
    expect(window.location.pathname + window.location.search + window.location.hash).toBe(
      "/comprar?utm_source=ig&lang=fr+CA#mis-paquetes",
    );
  });

  it("sin otros params deja la URL limpia (sin ?)", () => {
    setUrl("/comprar?paquete=3312");
    stripCheckoutDeepLinkParam("paquete");
    expect(window.location.pathname + window.location.search).toBe("/comprar");
  });

  it("usa replaceState: no suma entradas al historial", () => {
    setUrl("/comprar?paquete=3312");
    const before = window.history.length;
    stripCheckoutDeepLinkParam("paquete");
    expect(window.history.length).toBe(before);
  });
});

describe("takeCheckoutDeepLink", () => {
  afterEach(() => setUrl("/"));

  it("entrega el link una sola vez y lo borra de la URL", () => {
    setUrl("/?paquete=12&x=1");
    expect(takeCheckoutDeepLink()).toMatchObject({ type: "combo", id: 12 });
    expect(window.location.search).toBe("?x=1");
    expect(takeCheckoutDeepLink()).toBeNull();
  });

  it("no toca la URL si no hay link", () => {
    setUrl("/?x=1");
    expect(takeCheckoutDeepLink()).toBeNull();
    expect(window.location.search).toBe("?x=1");
  });
});

describe("openCheckoutDeepLink", () => {
  const line = {
    id: 1,
    type: "combo" as const,
    name: "Viejo",
    price: 10,
    priceLabel: "$10",
    brandSlug: "otra",
  };

  beforeEach(() => {
    useCartStore.setState({ lines: [], reservation: null });
  });
  afterEach(() => {
    setUrl("/");
    useCartStore.setState({ lines: [], reservation: null });
  });

  it("REEMPLAZA el carrito y abre el checkout con preselect + skipCatalog, una vez", () => {
    useCartStore.getState().addItem(line);
    useCartStore.getState().setReservation({ meetingId: 5 } as never);
    setUrl("/comprar?membresia=1143");
    const openCheckout = vi.fn();

    expect(openCheckoutDeepLink({ openCheckout })).toBe(true);
    expect(openCheckout).toHaveBeenCalledTimes(1);
    expect(openCheckout).toHaveBeenCalledWith({
      preselect: { type: "membership", id: 1143 },
      skipCatalog: true,
      deepLink: true,
    });
    expect(useCartStore.getState().lines).toEqual([]);
    expect(useCartStore.getState().reservation).toBeNull();
    expect(window.location.search).toBe("");

    expect(openCheckoutDeepLink({ openCheckout })).toBe(false);
    expect(openCheckout).toHaveBeenCalledTimes(1);
  });

  it("sin link no toca el carrito ni abre nada", () => {
    useCartStore.getState().addItem(line);
    const openCheckout = vi.fn();
    expect(openCheckoutDeepLink({ openCheckout })).toBe(false);
    expect(openCheckout).not.toHaveBeenCalled();
    expect(useCartStore.getState().lines).toHaveLength(1);
  });

  it("si openCheckout tira, el arranque del SDK no se cae", () => {
    setUrl("/?paquete=1");
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const openCheckout = vi.fn(() => {
      throw new Error("boom");
    });
    expect(openCheckoutDeepLink({ openCheckout })).toBe(false);
    warn.mockRestore();
  });
});

describe("deepLinkMissNotice", () => {
  it("paquete: copy exacto ES/EN/FR", () => {
    expect(deepLinkMissNotice("combo", "es")).toBe("Este paquete ya no está disponible. Elige otro de la lista.");
    expect(deepLinkMissNotice("combo", "en")).toBe(
      "This package is no longer available. Please choose another one from the list.",
    );
    expect(deepLinkMissNotice("combo", "fr")).toBe("Ce forfait n'est plus disponible. Choisissez-en un autre dans la liste.");
  });

  it("membresía y producto adaptan el sustantivo y el género", () => {
    expect(deepLinkMissNotice("membership", "es")).toBe("Esta membresía ya no está disponible. Elige otra de la lista.");
    expect(deepLinkMissNotice("membership", "en")).toMatch(/^This membership is no longer available/);
    expect(deepLinkMissNotice("membership", "fr")).toBe(
      "Cet abonnement n'est plus disponible. Choisissez-en un autre dans la liste.",
    );
    expect(deepLinkMissNotice("product", "es")).toBe("Este producto ya no está disponible. Elige otro de la lista.");
    expect(deepLinkMissNotice("product", "fr")).toMatch(/^Ce produit n'est plus disponible/);
  });

  it("sin idioma o con variantes cae a ES / reconoce en-US y fr-CA", () => {
    expect(deepLinkMissNotice("combo")).toMatch(/^Este paquete/);
    expect(deepLinkMissNotice("combo", "en-US")).toMatch(/^This package/);
    expect(deepLinkMissNotice("combo", "fr-CA")).toMatch(/^Ce forfait/);
  });
});
