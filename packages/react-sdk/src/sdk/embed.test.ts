import { afterEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, waitFor, within } from "@testing-library/react";
import { bootGafaSdk, bootGafaSdkFromDom, bootGafaSdkFromDomWithRemote, startEmbedWhenReady, type EmbedHostWindow } from "./embed";
import { parseGafaSdkConfig } from "./config";
import { clearPasswordResetLink } from "./auth/passwordResetLink";
import { useCartStore } from "./cart/cartStore";
import { captureCheckoutDeepLink } from "./cart/checkoutDeepLink";
import { createMockGafaClient } from "./client/gafaClient";
import { clearStoredToken, writeStoredToken } from "./client/tokenStorage";

const OPTIONS_JSON = JSON.stringify({
  GAFA_FIT_URL: "https://example.gafa.fit",
  COMPANY_ID: 80,
  API_CLIENT: "demo-client",
});

function mountHost(extraHtml = "") {
  document.body.innerHTML = `
    <script data-gf-options type="application/json">${OPTIONS_JSON}</script>
    ${extraHtml}
  `;
}

describe("embed drop-in", () => {
  afterEach(() => {
    const host = window as EmbedHostWindow;
    host.GafaThemeSDK?.unmountAll();
    delete host.GafaThemeSDK;
    delete host.GafaSdk;
    delete host.GafaSdkReady;
    delete host.GAFA_SDK_AUTOSCAN;
    document.documentElement.removeAttribute("data-gf-autoscan");
    document.body.innerHTML = "";
    window.history.replaceState(null, "", "/");
    clearPasswordResetLink();
  });

  it("exige data-gf-options, igual que el theme v1", () => {
    document.body.innerHTML = `<div data-gf-theme="login-register"></div>`;
    expect(() => bootGafaSdkFromDom(document, window, { useMockClient: true })).toThrow(
      /data-gf-options/,
    );
  });

  it("expone window.GafaThemeSDK y monta login-register", async () => {
    mountHost(`<div data-gf-theme="login-register"></div>`);
    const sdk = bootGafaSdkFromDom(document, window, { useMockClient: true });
    expect((window as EmbedHostWindow).GafaThemeSDK).toBe(sdk);
    expect(sdk.config.companyId).toBe(80);
    expect(sdk.config.apiBaseUrl).toBe("https://example.gafa.fit");
    await waitFor(() => {
      expect(
        document.querySelector("[data-gf-theme='login-register']")?.childElementCount,
      ).toBeGreaterThan(0);
    });
  });

  it("updates the browser notice without replacing mounted roots on re-boot", async () => {
    const storage = vi.spyOn(window, "localStorage", "get").mockReturnValue(null as unknown as Storage);
    try {
      const calendar = document.body.appendChild(document.createElement("div"));
      const config = parseGafaSdkConfig({ companyId: 80, analyticsEnabled: false });
      const runtime = { useMockClient: true };
      let sdk: ReturnType<typeof bootGafaSdk>;
      await act(async () => {
        sdk = bootGafaSdk({ ...config, disableOpenInBrowserBanner: false }, document, window, runtime);
        sdk.mountCalendar(calendar);
      });
      const mounted = calendar.firstElementChild;
      expect(mounted).not.toBeNull();
      let rebooted: ReturnType<typeof bootGafaSdk>;
      act(() => {
        rebooted = bootGafaSdk({ ...config, disableOpenInBrowserBanner: true }, document, window, runtime);
      });
      expect(calendar.firstElementChild).toBe(mounted);
      expect(rebooted!).toBe(sdk!);
      expect(sdk!.config.disableOpenInBrowserBanner).toBe(true);
      expect(document.querySelector('[data-gafa-browser-banner="sdk"]')).toBeNull();

      act(() => {
        expect(bootGafaSdk({ ...config, disableOpenInBrowserBanner: false }, document, window, runtime)).toBe(sdk!);
      });
      expect(calendar.firstElementChild).toBe(mounted);
      expect(document.querySelector('[data-gafa-browser-banner="sdk"]')).not.toBeNull();
    } finally {
      storage.mockRestore();
    }
  });

  it("removes local auth and analytics listeners when the company changes", () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ data: [] })));
    const added = vi.spyOn(window, "addEventListener");
    const removed = vi.spyOn(window, "removeEventListener");
    const first = bootGafaSdk(parseGafaSdkConfig({ companyId: 1, analyticsEnabled: true }));
    try {
      const subscriptions = added.mock.calls.filter(([type]) =>
        ["gafa-sdk:auth-changed", "pagehide", "visibilitychange"].includes(type));
      expect(subscriptions.map(([type]) => type)).toEqual(expect.arrayContaining(["gafa-sdk:auth-changed", "pagehide", "visibilitychange"]));
      expect(added.mock.calls.some(([type]) => type === "storage")).toBe(false);
      const next = bootGafaSdk(parseGafaSdkConfig({ companyId: 2, analyticsEnabled: true }));
      expect(next).not.toBe(first);
      for (const [type, listener] of subscriptions) {
        expect(removed.mock.calls.some(([removedType, removedListener]) =>
          type === removedType && listener === removedListener)).toBe(true);
      }
    } finally {
      added.mockRestore();
      removed.mockRestore();
      vi.unstubAllGlobals();
    }
  });

  it("reports an embed mount failure to the loader", () => {
    const listener = vi.fn();
    window.addEventListener("gafa-sdk:mount-error", listener, { once: true });
    const config = parseGafaSdkConfig({ companyId: 80 });
    try {
      expect(() => bootGafaSdk({ ...config, companyId: NaN })).toThrow();
      expect(listener).toHaveBeenCalledOnce();
    } finally {
      window.removeEventListener("gafa-sdk:mount-error", listener);
    }
  });

  it.each([bootGafaSdkFromDom, bootGafaSdkFromDomWithRemote])(
    "%s reports invalid options JSON to the loader",
    async (boot) => {
      document.body.innerHTML = '<script data-gf-options type="application/json">{</script>';
      const listener = vi.fn();
      window.addEventListener("gafa-sdk:mount-error", listener, { once: true });
      try {
        await expect(Promise.resolve().then(() => boot())).rejects.toThrow(SyntaxError);
        expect(listener).toHaveBeenCalledOnce();
      } finally {
        window.removeEventListener("gafa-sdk:mount-error", listener);
      }
    },
  );

  it("startEmbedWhenReady arranca enseguida si el DOM ya está listo", () => {
    mountHost();
    const host: EmbedHostWindow = {};
    startEmbedWhenReady(document, host, { useMockClient: true });
    expect(host.GafaThemeSDK?.config.companyId).toBe(80);
    host.GafaThemeSDK?.unmountAll();
  });

  it("monta Concierge desde data-gafa-v2 y CONCIERGE en data-gf-options", async () => {
    const concierge = {
      id: "demo-studio",
      displayName: "Demo Studio",
      locale: "en-US",
      timezone: "America/New_York",
      buq: { companyId: 999, brands: [{ slug: "demo", name: "Demo", locationIds: ["1"] }] },
      studios: [{
        id: "downtown",
        name: "Downtown",
        city: "New York",
        address: "1 Demo Street",
        mapsUrl: "https://maps.google.com/?q=1+Demo+Street+New+York",
        locationId: "1",
        brandSlug: "demo",
        slug: "downtown",
      }],
      catalog: { version: "demo-1", products: [] },
      routes: {
        web: { home: "/demo-studio", calendar: "/demo-studio/calendar", packages: "/demo-studio/packages" },
        webview: { home: "/demo-studio/app", calendar: "/demo-studio/app/calendar", packages: "/demo-studio/app/packages" },
      },
      contact: { whatsapp: "15555555555" },
      copy: {
        assistantName: "Studio guide",
        greeting: "Welcome to Demo Studio.",
        title: "Studio guide",
        subtitle: "Schedules and passes.",
        fallback: "I can help with schedules, passes, locations, and bookings.",
        scope: "I can only help with this studio's schedules, passes, locations, and bookings.",
      },
      capabilities: {
        schedule: true,
        packages: true,
        memberships: false,
        account: true,
        directReservation: false,
        whatsapp: true,
      },
      theme: { mode: "dark", accent: "#8BE9FD", foreground: "#111827", icon: "calendar" },
      fallbacks: { calendar: true, packages: true, account: true, whatsapp: true },
      security: { allowedOrigins: ["https://demo.example.com"] },
    };
    document.body.innerHTML = `
      <script data-gf-options type="application/json">${JSON.stringify({
        GAFA_FIT_URL: "https://example.gafa.fit",
        COMPANY_ID: 80,
        API_CLIENT: "demo-client",
        CONCIERGE: concierge,
      })}</script>
      <section data-gafa-v2="concierge"></section>
    `;
    bootGafaSdkFromDom(document, window, { useMockClient: true });
    await waitFor(() => {
      expect(document.querySelector("[data-gafa-concierge='demo-studio']")).toBeTruthy();
      expect(document.querySelector('[aria-label="WhatsApp"]')).toBeTruthy();
    });
  });

  it("exige config declarativa y no usa Fitspin como default", () => {
    mountHost(`<section data-gafa-v2="concierge"></section>`);
    expect(() => bootGafaSdkFromDom(document, window, { useMockClient: true })).not.toThrow();
    expect(document.querySelector("[data-gafa-concierge]")).toBeNull();
    expect(document.body.textContent).not.toContain("FITSPIN Concierge");
  });

  it("CONCIERGE true arma el default live sin el JSON largo", async () => {
    document.body.innerHTML = `
      <script data-gf-options type="application/json">${JSON.stringify({
        GAFA_FIT_URL: "https://example.gafa.fit",
        COMPANY_ID: 190,
        API_CLIENT: "demo-client",
        THEME: { colorScheme: "dark", colors: { brand: "#c8ff2e" } },
        CONCIERGE: true,
      })}</script>
      <section data-gafa-v2="concierge"></section>
    `;
    bootGafaSdkFromDom(document, window, { useMockClient: true });
    await waitFor(() => {
      expect(document.querySelector("[data-gafa-concierge='company-190']")).toBeTruthy();
    });
    expect(document.querySelector('[aria-label="WhatsApp"]')).toBeNull();
  });

  it("un CONCIERGE mergeado (Hub) monta aunque el script HTML no lo traiga", async () => {
    document.body.innerHTML = `
      <script data-gf-options type="application/json">${JSON.stringify({
        COMPANY_ID: 190,
        API_CLIENT: "demo-client",
      })}</script>
      <section data-gf-theme="concierge"></section>
    `;
    bootGafaSdk(
      parseGafaSdkConfig({ companyId: 190, publicClientId: "demo-client", concierge: true }),
      document,
      window,
      { useMockClient: true },
    );
    await waitFor(() => {
      expect(document.querySelector("[data-gafa-concierge='company-190']")).toBeTruthy();
    });
  });

  /**
   * La barra flota: encenderla en el Hub tiene que bastar, sin pedirle al sitio
   * que agregue HTML.
   */
  describe("Concierge sin nodo en el HTML", () => {
    const bootWithConcierge = (concierge: unknown) =>
      bootGafaSdk(
        parseGafaSdkConfig({ companyId: 190, publicClientId: "demo-client", concierge }),
        document,
        window,
        { useMockClient: true },
      );

    it("se cuelga sola del body cuando la config la enciende", async () => {
      mountHost();
      const sdk = bootWithConcierge(true);
      await waitFor(() => {
        expect(document.querySelector("[data-gafa-concierge='company-190']")).toBeTruthy();
      });
      expect(document.querySelector("[data-gf-concierge-auto]")).toBeTruthy();
      expect(sdk.config.concierge).toBe(true);
    });

    it("no duplica la barra si el sitio ya puso su nodo", async () => {
      mountHost(`<section data-gf-theme="concierge"></section>`);
      bootWithConcierge(true);
      await waitFor(() => {
        expect(document.querySelectorAll("[data-gafa-concierge='company-190']")).toHaveLength(1);
      });
      expect(document.querySelector("[data-gf-concierge-auto]")).toBeNull();
    });

    it("una página se excluye con data-gf-concierge='off'", async () => {
      mountHost(`<div data-gf-concierge="off"></div>`);
      bootWithConcierge(true);
      await waitFor(() => {
        expect(document.querySelector("[data-gf-theme='login-register']")).toBeNull();
      });
      expect(document.querySelector("[data-gafa-concierge='company-190']")).toBeNull();
      expect(document.querySelector("[data-gf-concierge-auto]")).toBeNull();
    });

    it("apagada en la config, no aparece nada", () => {
      mountHost();
      bootWithConcierge(undefined);
      expect(document.querySelector("[data-gf-concierge-auto]")).toBeNull();
    });

    it("respeta el partial del Hub al armar la barra automática", async () => {
      mountHost();
      bootWithConcierge({ displayName: "Bunker", contact: { whatsapp: "5215512345678" } });
      await waitFor(() => {
        expect(document.querySelector('[aria-label="WhatsApp"]')).toBeTruthy();
      });
    });
  });

  it("acepta un fixture solo si el socio lo pide explicitamente", async () => {
    mountHost(`<section data-gafa-v2="concierge" data-gafa-concierge-fixture="demo-studio"></section>`);
    bootGafaSdkFromDom(document, window, { useMockClient: true });
    await waitFor(() => {
      expect(document.querySelector("[data-gafa-concierge='demo-studio']")).toBeTruthy();
      expect(document.body.textContent).not.toContain("FITSPIN Concierge");
    });
  });

  it("data-gafa-v2 es alias de data-gf-theme para no pelear con el v1", async () => {
    mountHost(`<div data-gafa-v2="login-register"></div>`);
    const sdk = bootGafaSdkFromDom(document, window, { useMockClient: true });
    expect((window as EmbedHostWindow).GafaSdk).toBe(sdk);
    expect(document.querySelector("[data-gafa-v2]")?.getAttribute("data-gf-theme")).toBe(
      "login-register",
    );
    await waitFor(() => {
      expect(document.querySelector("[data-gafa-v2]")?.childElementCount).toBeGreaterThan(0);
    });
  });

  it("login-register y mountHeaderControls aplican THEME.headerControls", async () => {
    document.body.innerHTML = `
      <script data-gf-options type="application/json">${JSON.stringify({
        GAFA_FIT_URL: "https://example.gafa.fit",
        COMPANY_ID: 80,
        API_CLIENT: "demo-client",
        THEME: { headerControls: { background: "#8D6363", fontSize: "11px" } },
      })}</script>
      <section data-gf-theme="login-register"></section>
      <div id="header-js"></div>
    `;
    const sdk = bootGafaSdkFromDom(document, window, { useMockClient: true });
    await waitFor(() => {
      expect(document.querySelector("[data-gf-theme='login-register'] .gafa-header-account")).toBeTruthy();
    });
    const declared = document.querySelector<HTMLElement>("[data-gf-theme='login-register'] .gafa-sdk");
    expect(declared?.style.getPropertyValue("--gafa-header-account-background")).toBe("#8D6363");
    expect(declared?.style.getPropertyValue("--gafa-header-account-font-size")).toBe("11px");
    sdk.mountHeaderControls("#header-js");
    await waitFor(() => {
      expect(document.querySelector("#header-js .gafa-header-account")).toBeTruthy();
    });
    const mounted = document.querySelector<HTMLElement>("#header-js .gafa-sdk");
    expect(mounted?.style.getPropertyValue("--gafa-header-account-background")).toBe("#8D6363");
    expect(document.querySelector(".gafa-header-cart")).toBeNull();
  });

  describe("readiness y ciclo de vida por root", () => {
    it("expone GafaSdkReady y buq:sdk:ready, y reusa la misma identidad", async () => {
      mountHost(`<div data-gf-theme="login-register"></div>`);
      const readyEvents: Event[] = [];
      window.addEventListener("buq:sdk:ready", (event) => {
        readyEvents.push(event);
      });

      const first = bootGafaSdkFromDom(document, window, { useMockClient: true });
      const fromWindow = await (window as EmbedHostWindow).GafaSdkReady;
      expect(fromWindow).toBe(first);
      expect(await first.ready).toBe(first);
      expect(readyEvents.length).toBeGreaterThan(0);

      const second = bootGafaSdkFromDom(document, window, { useMockClient: true });
      expect(second).toBe(first);
      expect(await (window as EmbedHostWindow).GafaSdkReady).toBe(first);
    });

    it("cambia de instancia al cambiar de compañía", async () => {
      mountHost(`<div data-gf-theme="login-register"></div>`);
      const first = bootGafaSdkFromDom(document, window, { useMockClient: true });
      const unmount = vi.spyOn(first, "unmountAll");
      const second = bootGafaSdk(
        parseGafaSdkConfig({ companyId: 190, publicClientId: "otro-cliente" }),
        document,
        window,
        { useMockClient: true },
      );
      expect(unmount).toHaveBeenCalled();
      expect(second).not.toBe(first);
      expect(await (window as EmbedHostWindow).GafaSdkReady).toBe(second);
      expect(second.config.companyId).toBe(190);
    });

    it("con auto-scan apagado igual abre la cuenta si hay link de reset", async () => {
      (window as EmbedHostWindow).GAFA_SDK_AUTOSCAN = false;
      window.history.replaceState(null, "", "/?token=tok123&email=ana@buq.mx");
      mountHost();
      bootGafaSdkFromDom(document, window, { useMockClient: true });
      await waitFor(() => {
        expect(document.querySelector(".gafa-account-modal")).not.toBeNull();
      });
    });

    it("con auto-scan apagado no monta widgets; mount(root) sí, y es idempotente", async () => {
      (window as EmbedHostWindow).GAFA_SDK_AUTOSCAN = false;
      mountHost();
      const spa = document.createElement("div");
      spa.innerHTML = `<div data-gf-theme="login-register"></div>`;
      document.body.appendChild(spa);

      const sdk = bootGafaSdkFromDom(document, window, { useMockClient: true });
      expect(spa.querySelector("[data-gf-theme='login-register']")?.childElementCount).toBe(0);

      const firstMount = sdk.mount(spa);
      expect(firstMount.widgets).toContain("login-register");
      await waitFor(() => {
        expect(spa.querySelector("[data-gf-theme='login-register']")?.childElementCount).toBeGreaterThan(0);
      });
      expect(spa.getAttribute("data-gafa-sdk-explicit")).toBe("1");

      const again = sdk.mount(spa);
      expect(again.widgets).toEqual([]);
      expect(spa.querySelectorAll("[data-gf-theme='login-register'] .gafa-sdk").length).toBe(1);
    });

    it("el auto-scan no entra a un root montado en exclusive", async () => {
      (window as EmbedHostWindow).GAFA_SDK_AUTOSCAN = false;
      mountHost();
      const spa = document.createElement("div");
      spa.innerHTML = `<div data-gf-theme="login-register"></div>`;
      document.body.appendChild(spa);
      const sdk = bootGafaSdkFromDom(document, window, { useMockClient: true });
      sdk.mount(spa);
      await waitFor(() => {
        expect(spa.querySelector("[data-gf-theme='login-register']")?.childElementCount).toBeGreaterThan(0);
      });

      delete (window as EmbedHostWindow).GAFA_SDK_AUTOSCAN;
      bootGafaSdkFromDom(document, window, { useMockClient: true });
      expect(spa.querySelectorAll("[data-gf-theme='login-register'] .gafa-sdk").length).toBe(1);
    });

    it("mount sobre el shortcode mismo, destroy idempotente y remount", async () => {
      (window as EmbedHostWindow).GAFA_SDK_AUTOSCAN = false;
      mountHost();
      const calendar = document.createElement("div");
      calendar.setAttribute("data-gf-theme", "meetings-calendar");
      document.body.appendChild(calendar);

      const sdk = bootGafaSdkFromDom(document, window, { useMockClient: true });
      expect(calendar.childElementCount).toBe(0);
      sdk.mount(calendar);
      await waitFor(() => {
        expect(calendar.childElementCount).toBeGreaterThan(0);
      });
      expect(calendar.getAttribute("data-gafa-sdk-root")).toBe("1");

      sdk.destroy(calendar);
      expect(calendar.getAttribute("data-gafa-sdk-root")).toBeNull();
      expect(calendar.getAttribute("data-gafa-sdk-explicit")).toBeNull();
      sdk.destroy(calendar);

      sdk.mount(calendar);
      await waitFor(() => {
        expect(calendar.childElementCount).toBeGreaterThan(0);
      });
    });

    it("un mount que falla no deja el root marcado", () => {
      (window as EmbedHostWindow).GAFA_SDK_AUTOSCAN = false;
      mountHost();
      const sdk = bootGafaSdkFromDom(document, window, { useMockClient: true });
      expect(() => sdk.mount("#no-existe-este-nodo")).toThrow(/not found/i);
      expect(document.querySelector("[data-gafa-sdk-root]")).toBeNull();
      expect(document.querySelector("[data-gafa-sdk-explicit]")).toBeNull();
    });
  });
});

describe("embed: link directo al checkout", () => {
  afterEach(() => {
    const host = window as EmbedHostWindow;
    host.GafaThemeSDK?.unmountAll();
    delete host.GafaThemeSDK;
    delete host.GafaSdk;
    delete host.GafaSdkReady;
    document.documentElement.removeAttribute("data-gf-autoscan");
    document.body.innerHTML = "";
    document.body.className = "";
    window.history.replaceState(null, "", "/");
    useCartStore.setState({ lines: [], reservation: null });
    localStorage.removeItem("gafa-sdk:cart-v1");
  });

  it("?paquete=1 abre el checkout con ese paquete, reemplaza el carrito y limpia la URL", async () => {
    useCartStore.getState().addItem({
      id: 77,
      type: "combo",
      name: "Viejo",
      price: 10,
      priceLabel: "$10",
      brandSlug: "demo",
    });
    window.history.replaceState(null, "", "/comprar?utm=ig&paquete=1#top");
    mountHost();
    bootGafaSdkFromDom(document, window, { useMockClient: true });

    expect(window.location.search).toBe("?utm=ig");
    expect(window.location.hash).toBe("#top");
    await waitFor(() => {
      expect(document.querySelector(".gafa-checkout-overlay")).toBeTruthy();
      expect(useCartStore.getState().lines.map((line) => line.id)).toEqual([1]);
    });
  });

  it("modo manual (data-gf-autoscan=off, como Buq-Webs): también abre", async () => {
    document.documentElement.setAttribute("data-gf-autoscan", "off");
    window.history.replaceState(null, "", "/?membership=2");
    mountHost();
    bootGafaSdkFromDom(document, window, { useMockClient: true });

    await waitFor(() => {
      expect(document.querySelector(".gafa-checkout-overlay")).toBeTruthy();
      // El mock del catálogo no marca `type`; solo importa que sea la membresía 2.
      expect(useCartStore.getState().lines.map((line) => line.id)).toEqual([2]);
    });
    expect(window.location.search).toBe("");
  });

  it("solo una vez: un segundo arranque del mismo SDK no lo reabre", async () => {
    window.history.replaceState(null, "", "/?paquete=1");
    mountHost();
    const sdk = bootGafaSdkFromDom(document, window, { useMockClient: true });
    await waitFor(() => expect(document.querySelector(".gafa-checkout-overlay")).toBeTruthy());

    const events: string[] = [];
    sdk.on("buq:checkout:opening", () => events.push("opening"));
    bootGafaSdkFromDom(document, window, { useMockClient: true });
    expect(events).toEqual([]);
  });

  it("ignora el enlace mientras el checkout está abierto y conserva el parámetro", async () => {
    mountHost();
    const sdk = bootGafaSdkFromDom(document, window, { useMockClient: true });
    const { close } = sdk.openCheckout();
    await waitFor(() => expect(document.querySelector(".gafa-checkout-overlay")).toBeTruthy());
    const overlay = document.querySelector(".gafa-checkout-overlay");
    const opens = vi.fn();
    sdk.on("buq:checkout:opening", opens);
    window.history.replaceState(null, "", "/?paquete=1");
    captureCheckoutDeepLink();

    expect(bootGafaSdkFromDom(document, window, { useMockClient: true })).toBe(sdk);
    expect(document.querySelector(".gafa-checkout-overlay")).toBe(overlay);
    expect(window.location.search).toBe("?paquete=1");
    await act(async () => { close(); });
    expect(opens).not.toHaveBeenCalled();
    expect(window.location.search).toBe("?paquete=1");
    window.history.replaceState(null, "", "/");
    bootGafaSdkFromDom(document, window, { useMockClient: true });
    expect(opens).not.toHaveBeenCalled();
  });

  it("conserva la reserva y el checkout del calendario al rearrancar con un enlace de compra", async () => {
    const mock = createMockGafaClient();
    const runtime = {
      client: {
        ...mock,
        async listMeetings() {
          const [meeting] = await mock.listMeetings();
          return [{ ...meeting, startsAt: new Date(Date.now() + 86_400_000).toISOString(), hasSeatMap: false }];
        },
        async getReservationContext(request: Parameters<NonNullable<typeof mock.getReservationContext>>[0]) {
          return { ...await mock.getReservationContext!(request), seatMap: null, paymentOptions: [] };
        },
      },
    };
    mountHost();
    const root = document.body.appendChild(document.createElement("div"));
    writeStoredToken("calendar-session");
    try {
      const sdk = bootGafaSdkFromDom(document, window, runtime);
      const mounted = sdk.mountCalendar(root, { view: "week" });
      const meeting = await waitFor(() => {
        const button = root.querySelector<HTMLButtonElement>("button.gafa-meeting-card:not(:disabled)");
        expect(button).not.toBeNull();
        return button!;
      });
      useCartStore.getState().addItem({
        id: 1, type: "combo", name: "Clase", price: 10, priceLabel: "$10", brandSlug: "demo-studio",
      });
      const lines = useCartStore.getState().lines;
      const opens = vi.fn();
      sdk.on("buq:checkout:opening", opens);
      fireEvent.click(meeting);
      const reserve = document.querySelector<HTMLElement>(".gafa-reservation-overlay")!;
      expect(reserve).not.toBeNull();
      window.history.replaceState(null, "", "/?paquete=1");
      expect(bootGafaSdkFromDom(document, window, runtime)).toBe(sdk);
      expect(document.querySelector(".gafa-reservation-overlay")).toBe(reserve);
      expect(useCartStore.getState().lines).toBe(lines);

      fireEvent.click(await within(reserve).findByRole("button", { name: "Comprar y reservar" }));
      const checkout = await waitFor(() => {
        const modal = document.querySelector(".gafa-checkout-overlay");
        expect(modal).not.toBeNull();
        return modal;
      });
      const checkoutLines = useCartStore.getState().lines;
      expect(bootGafaSdkFromDom(document, window, runtime)).toBe(sdk);
      expect(document.querySelector(".gafa-checkout-overlay")).toBe(checkout);
      expect(useCartStore.getState().lines).toBe(checkoutLines);
      expect(window.location.search).toBe("?paquete=1");
      expect(opens).not.toHaveBeenCalled();
      act(() => mounted.unmount());
      expect(sdk.isCheckoutOpen()).toBe(false);
    } finally {
      clearStoredToken();
    }
  });

  it("sin param (o con un id inválido) no abre nada ni toca el carrito", () => {
    useCartStore.getState().addItem({
      id: 77,
      type: "combo",
      name: "Viejo",
      price: 10,
      priceLabel: "$10",
      brandSlug: "demo",
    });
    window.history.replaceState(null, "", "/?paquete=abc&product=camiseta");
    mountHost();
    bootGafaSdkFromDom(document, window, { useMockClient: true });

    expect(document.querySelector(".gafa-checkout-overlay")).toBeNull();
    expect(useCartStore.getState().lines).toHaveLength(1);
    expect(window.location.search).toBe("?paquete=abc&product=camiseta");
  });

  it("el link de restablecer contraseña tiene prioridad sobre el link de compra", async () => {
    window.history.replaceState(null, "", "/?paquete=1#gafa-pw-reset?token=abc&email=a%40b.com");
    mountHost();
    bootGafaSdkFromDom(document, window, { useMockClient: true });
    await waitFor(() => expect(document.querySelector(".gafa-account-overlay, [role='dialog']")).toBeTruthy());
    expect(document.querySelector(".gafa-checkout-overlay")).toBeNull();
    clearPasswordResetLink();
  });
});
