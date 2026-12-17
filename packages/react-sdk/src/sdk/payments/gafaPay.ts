/**
 * Bridge hacia GafaPayFront (frontpay.buq.partners/main.js).
 *
 * GafaPayFront trae su PROPIO React 16.8.6 dentro del bundle. Sus componentes
 * (StripePayment, PaypalPayment...) devuelven elementos creados por ese React,
 * y React 19 los rechaza en duro: "A React Element from an older version of
 * React was rendered" (error #525). Por eso NO se pueden renderizar dentro de
 * nuestro arbol: se montan como isla, con un ReactDOM 16 aparte, en un div que
 * nuestro React reserva pero no toca.
 *
 * El bundle tambien exige su configuracion en el DOM ANTES de evaluarse:
 *
 *   <script data-gafapay-config type="application/json">
 *     { "CLIENT_ID": 282, "CLIENT_SECRET": "..." }
 *   </script>
 *
 * Esas credenciales son `gafapay_client_id` / `gafapay_client_secret` de la
 * marca (mismo contrato que usa el fancy v1).
 */

import { installChargeAttemptFetch } from "./gafaPayChargeStatus";

export type GafaPayLineItem = {
  name: string;
  unitPrice: number;
  /** Informational line total (unitPrice × quantity). */
  totalPrice?: number;
  quantity: number;
  product_type: string;
  product_id: number;
  height: number;
  length: number;
  weight: number;
  width: number;
};

export type GafaPayOrder = {
  customerName: string;
  customerEmail?: string;
  customerPhone?: string;
  lineItems: GafaPayLineItem[];
  /** ISO 4217. Recurrente lo manda al crear el checkout (GTQ, EUR, MXN). */
  currency?: string;
};

export type GafaPayGeneralData = {
  companiesId?: number;
  locationsId?: number;
  adminProfilesId?: number | null;
  usersProfilesId?: number;
  usersId?: number;
};

/**
 * Lo que GafaPayFront entrega al confirmar. El cobro ya ocurrió: lo hace el
 * navegador contra `gafapay-api` (`stripe.process.clientpaymentbycard`).
 * El fancy v1 guarda `e.message` en `payment_data` y lo manda a `/reservate`
 * (paymentByCard / paymentByToken). Recortarlo deja la compra sin créditos.
 */
export type GafaPaySuccess = {
  message: unknown;
  subscriptionId?: string | number | null;
  recurringPayment?: boolean;
  webToken?: string;
};

export type GafaPayWidgetProps = {
  order: GafaPayOrder;
  generalData: GafaPayGeneralData;
  /**
   * GafaPayFront.StripePayment.handleSubmit (y Conekta) llaman esto SIN `?.`
   * al confirmar. Si falta, el throw queda como unhandled rejection: no hay
   * cobro, ni callback de éxito/error, y el checkout se queda en "Procesando…".
   */
  onStartPayAction: () => void;
  onGafaPaySuccessAction: (result: GafaPaySuccess) => void;
  onGafaPayErrAction: (error: { err?: unknown; message?: string }) => void;
  /**
   * Recurrente: el cobro pasa en otra ventana. GafaPayFront llama esto con
   * `{ redirect, checkout_token|id }` en cuanto tiene la URL. Ahí hay que
   * POSTear `initial-purchase` y pollar el status.
   */
  onCheckoutOpenAction?: (data: unknown, done?: () => void) => void;
  onCheckoutCloseAction?: () => void;
  termsAndConditions?: string | boolean | null;
  hasRecurringPayment?: boolean;
  paymentFrequency?: string | null;
  changePaymentSystemProperties?: (props: { recurringPayment?: boolean; saveCard?: boolean }) => void;
};

type ReactLike = {
  version?: string;
  createElement: (type: unknown, props?: unknown) => unknown;
};

type ReactDomLike = {
  render: (element: unknown, container: Element) => void;
  unmountComponentAtNode: (container: Element) => boolean;
};

type GafaPayElementsGlobal = Record<string, unknown>;

declare global {
  interface Window {
    GafaPayElements?: GafaPayElementsGlobal;
    GAFAPAY_SDK_URL?: string;
    React?: ReactLike;
    ReactDOM?: ReactDomLike;
    _handleStripePayment?: () => unknown;
    _handleConektaPayment?: () => unknown;
    _handleRecurrentePayment?: () => unknown;
  }
}

export const DEFAULT_GAFAPAY_FRONT_URL = "https://frontpay.buq.partners/main.js";
export const PAY_FORM_LOAD_ERROR = "No se pudo cargar el formulario de pago. Inténtalo de nuevo.";
export const WIDGET_CONTENT_TIMEOUT_MS = 9000;
export const WIDGET_CONTENT_TIMEOUT_MOBILE_MS = 16000;
const MOBILE_VIEWPORT_MAX = 768;

/** En móvil GafaPay + Stripe.js suelen tardar más (4G, unpkg, js.stripe.com). */
export function widgetContentTimeoutMs(
  width = typeof window !== "undefined" ? window.innerWidth : WIDGET_CONTENT_TIMEOUT_MS,
): number {
  return width <= MOBILE_VIEWPORT_MAX ? WIDGET_CONTENT_TIMEOUT_MOBILE_MS : WIDGET_CONTENT_TIMEOUT_MS;
}

const REACT16_SOURCES = [
  {
    react: "https://unpkg.com/react@16.8.6/umd/react.production.min.js",
    reactDom: "https://unpkg.com/react-dom@16.8.6/umd/react-dom.production.min.js",
  },
  {
    react: "https://cdn.jsdelivr.net/npm/react@16.8.6/umd/react.production.min.js",
    reactDom: "https://cdn.jsdelivr.net/npm/react-dom@16.8.6/umd/react-dom.production.min.js",
  },
] as const;
/** API clasica que GafaPayFront.PaypalPayment llama (`paypal.Button.render`). */
const PAYPAL_CHECKOUT_JS = "https://www.paypalobjects.com/api/checkout.min.js";

let configuredFrontUrl: string | undefined;

/** Lo llama createGafaSdk con el front del entorno (production/staging/dev). */
export function setGafaPayFrontUrl(url?: string): void {
  configuredFrontUrl = url;
}

export function resolveGafaPayFrontUrl(override?: string): string {
  return override || configuredFrontUrl || (typeof window !== "undefined" ? window.GAFAPAY_SDK_URL : undefined) || DEFAULT_GAFAPAY_FRONT_URL;
}

export type GafaPayCredentials = {
  clientId: string | number;
  clientSecret: string;
  scriptUrl?: string;
};

type Runtime = {
  React: ReactLike;
  ReactDOM: ReactDomLike;
  elements: GafaPayElementsGlobal;
};

let runtimePromise: Promise<Runtime> | null = null;

function loadScript(src: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(`script[data-gafa-pay="${src}"]`);
    if (existing) {
      if (existing.dataset.loaded === "true") return resolve();
      existing.addEventListener("load", () => resolve());
      existing.addEventListener("error", () => reject(new Error(`No se pudo cargar ${src}`)));
      return;
    }

    const script = document.createElement("script");
    script.src = src;
    script.async = false; // el orden importa: config -> react -> frontpay
    script.dataset.gafaPay = src;
    script.addEventListener("load", () => {
      script.dataset.loaded = "true";
      resolve();
    });
    script.addEventListener("error", () => reject(new Error(`No se pudo cargar ${src}`)));
    document.head.appendChild(script);
  });
}

function ensureConfigElement(credentials: GafaPayCredentials): void {
  const existing = document.querySelector("[data-gafapay-config]");
  if (existing) return;

  const script = document.createElement("script");
  script.type = "application/json";
  script.setAttribute("data-gafapay-config", "");
  // El bundle lee CLIENT_ID/CLIENT_SECRET al evaluarse; si falta, se queda sin
  // token y los metodos de pago nunca llegan ("debe completar las configuraciones").
  script.textContent = JSON.stringify({
    CLIENT_ID: Number(credentials.clientId) || credentials.clientId,
    CLIENT_SECRET: credentials.clientSecret,
  });
  document.head.appendChild(script);
}

function isReact16(candidate?: ReactLike): boolean {
  return Boolean(candidate?.version && candidate.version.startsWith("16"));
}

function readReact16(): { React: ReactLike; ReactDOM: ReactDomLike } | null {
  const react = window.React;
  const reactDom = window.ReactDOM;
  if (!isReact16(react) || !reactDom?.render) return null;
  return { React: react, ReactDOM: reactDom };
}

async function loadReact16(): Promise<{ React: ReactLike; ReactDOM: ReactDomLike }> {
  const already = readReact16();
  if (already) return already;

  let lastError: unknown;
  for (const source of REACT16_SOURCES) {
    try {
      await loadScript(source.react);
      await loadScript(source.reactDom);
      const loaded = readReact16();
      if (loaded) return loaded;
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError instanceof Error ? new Error(PAY_FORM_LOAD_ERROR) : new Error(PAY_FORM_LOAD_ERROR);
}

export const PAYPAL_CTA_HIT_ID = "gafa-paypal-cta-hit";

export type PayPalButtonOptions = {
  payment?: (data: unknown, actions: unknown) => unknown;
  onAuthorize?: (...args: unknown[]) => unknown;
  onCancel?: (...args: unknown[]) => unknown;
  onError?: (error: unknown) => unknown;
  style?: Record<string, unknown>;
  [key: string]: unknown;
};

type PayPalCheckoutJs = {
  Button?: {
    render?: (options: PayPalButtonOptions, selector: string | Element) => unknown;
  };
  checkout?: {
    initXO?: () => void;
    startFlow?: (token: string) => void;
    closeXO?: () => void;
  };
};

function paypalGlobal(): PayPalCheckoutJs | undefined {
  if (typeof window === "undefined") return undefined;
  return (window as unknown as { paypal?: PayPalCheckoutJs }).paypal;
}

function hasLegacyPaypalButton(): boolean {
  return typeof paypalGlobal()?.Button?.render === "function";
}

let capturedPaypalOptions: PayPalButtonOptions | null = null;

function paymentIdFromResult(result: unknown): string | null {
  if (typeof result === "string" && result.trim()) return result.trim();
  if (!result || typeof result !== "object") return null;
  const id = (result as { id?: unknown }).id;
  if (typeof id === "string" && id.trim()) return id.trim();
  if (typeof id === "number" && Number.isFinite(id)) return String(id);
  return null;
}

/**
 * GafaPayFront pinta el botón oro en `#paypal` (centro). El CTA amarillo de
 * la derecha no puede hacer `.click()` al iframe de checkout.js: el gesto
 * no llega. Capturamos las options del `Button.render` para:
 * 1. clonar el botón encima del CTA (clic real al iframe), y
 * 2. abrir el checkout con `initXO` + `startFlow` si el socio pulsa el botón
 *    (teclado / si el overlay aún no montó).
 */
export function installPayPalButtonCapture(): () => void {
  const paypal = paypalGlobal();
  const button = paypal?.Button;
  const render = button?.render;
  if (!button || typeof render !== "function") return () => undefined;

  const original = render.bind(button);
  button.render = ((options: PayPalButtonOptions, selector: string | Element) => {
    capturedPaypalOptions = options;
    const first = original(options, selector);
    const hit = document.getElementById(PAYPAL_CTA_HIT_ID);
    if (
      hit &&
      selector !== hit &&
      selector !== `#${PAYPAL_CTA_HIT_ID}`
    ) {
      try {
        original(
          {
            ...options,
            style: {
              ...(options.style && typeof options.style === "object" ? options.style : {}),
              size: "responsive",
              shape: "rect",
              tagline: false,
            },
          },
          hit,
        );
      } catch {
        // Una sola instancia de checkout.js: el CTA usa initXO.
      }
    }
    return first;
  }) as typeof button.render;

  return () => {
    button.render = original;
    capturedPaypalOptions = null;
  };
}

export function triggerPayPalCheckout(root?: ParentNode | null): boolean {
  const paypal = paypalGlobal();
  const options = capturedPaypalOptions;
  const checkout = paypal?.checkout;
  const initXO = checkout?.initXO;
  const startFlow = checkout?.startFlow;
  const closeXO = checkout?.closeXO;
  if (options && typeof options.payment === "function" && typeof initXO === "function" && typeof startFlow === "function") {
    try {
      initXO();
    } catch {
      return clickPayPalCheckoutButton(root ?? document);
    }
    Promise.resolve()
      .then(() => options.payment?.({}, {}))
      .then((result) => {
        const id = paymentIdFromResult(result);
        if (!id) {
          closeXO?.();
          options.onError?.({ message: "No pudimos abrir PayPal. Intenta de nuevo." });
          return;
        }
        startFlow(id);
      })
      .catch((err: unknown) => {
        closeXO?.();
        options.onError?.(err);
      });
    return true;
  }
  return clickPayPalCheckoutButton(root ?? document);
}

export function isPaypalCheckoutCancelMessage(message?: string): boolean {
  return /se cancel[oó] el pago con paypal/i.test(message ?? "");
}

/**
 * GafaPayFront.PaypalPayment hace `paypal.Button.render(..., '#paypal')` y
 * asume que checkout.min.js ya esta en la pagina (en el fancy v1 lo inyectaba
 * el theme). Ademas pinta un `<div id="paypal">`: si el script no cargo,
 * `window.paypal` apunta al DIV y revienta con
 * "Cannot read properties of undefined (reading 'render')".
 */
export function ensureLegacyPaypalCheckout(): Promise<void> {
  if (hasLegacyPaypalButton()) return Promise.resolve();
  return loadScript(PAYPAL_CHECKOUT_JS).then(() => {
    if (!hasLegacyPaypalButton()) {
      throw new Error("No se pudo cargar el botón de PayPal. Intenta de nuevo.");
    }
  });
}

/**
 * Carga (una sola vez) config + React 16 + GafaPayFront y devuelve el runtime.
 * Si la pagina del socio ya tiene React 16 global (theme legacy), se reutiliza.
 */
export function loadGafaPay(credentials: GafaPayCredentials): Promise<Runtime> {
  if (typeof window === "undefined") {
    return Promise.reject(new Error("GafaPay solo funciona en navegador."));
  }
  if (runtimePromise) return runtimePromise;

  runtimePromise = (async () => {
    // Antes de evaluar frontpay: su fetch se queda con el window.fetch de ese momento.
    installChargeAttemptFetch();
    // La pagina del socio puede traer GafaPay ya cargado (theme legacy):
    // cargarlo otra vez duplicaria el script y su estado.
    const alreadyLoaded = Boolean(window.GafaPayElements);
    if (!alreadyLoaded) ensureConfigElement(credentials);

    const hostReact = window.React;
    const hostReactDom = window.ReactDOM;
    const reuseHostReact = Boolean(readReact16());

    const react16 = reuseHostReact ? readReact16()! : await loadReact16();

    // Devolver los globales como estaban: el sitio del socio puede tener su
    // propio React y no queremos pisarselo por haber cargado el nuestro.
    if (!reuseHostReact) {
      const globals = window as unknown as Record<string, unknown>;
      if (hostReact) globals.React = hostReact;
      else delete globals.React;
      if (hostReactDom) globals.ReactDOM = hostReactDom;
      else delete globals.ReactDOM;
    }

    if (!alreadyLoaded) {
      await loadScript(resolveGafaPayFrontUrl(credentials.scriptUrl));
    }

    const elements = window.GafaPayElements;
    if (!elements) {
      throw new Error(PAY_FORM_LOAD_ERROR);
    }

    return { React: react16.React, ReactDOM: react16.ReactDOM, elements };
  })().catch((error: unknown) => {
    // Sin reset, un fallo de red dejaba el checkout muerto hasta recargar.
    runtimePromise = null;
    throw error;
  });

  return runtimePromise;
}

function componentFor(elements: GafaPayElementsGlobal, slug: string): unknown {
  switch (slug) {
    case "stripe":
      return elements.StripePayment;
    case "paypal":
      return elements.PaypalPayment;
    case "conekta":
      return elements.ConektaPayment;
    case "srpago":
      return elements.SrpagoPayment;
    case "recurrente":
      return elements.RecurrentePayment;
    default:
      return elements.GenericPayment;
  }
}

export type GafaPayIsland = {
  update: (props: GafaPayWidgetProps) => void;
  unmount: () => void;
};

/**
 * El bundle de GafaPay se traga sus errores (si la marca tiene mal el
 * client_id/secret, la promesa de auth revienta por dentro y el contenedor se
 * queda vacio para siempre). Como no expone estado, se observa el DOM: si en
 * unos segundos no aparecio el formulario del proveedor, es que no arranco.
 */
export function waitForWidgetContent(
  container: Element,
  timeoutMs = widgetContentTimeoutMs(),
): Promise<void> {
  const isReady = () => Boolean(container.querySelector("iframe, form, input, button"));
  if (isReady()) return Promise.resolve();

  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      observer.disconnect();
      reject(new Error(PAY_FORM_LOAD_ERROR));
    }, timeoutMs);

    const observer = new MutationObserver(() => {
      if (!isReady()) return;
      clearTimeout(timeout);
      observer.disconnect();
      resolve();
    });

    observer.observe(container, { childList: true, subtree: true });
  });
}

/** Monta el formulario del proveedor dentro de `container` (isla React 16). */
export function mountGafaPayWidget(
  runtime: Runtime,
  container: Element,
  slug: string,
  props: GafaPayWidgetProps,
): GafaPayIsland {
  const Component = componentFor(runtime.elements, slug);
  if (typeof Component !== "function") {
    throw new Error(`GafaPay no soporta el método de pago "${slug}".`);
  }

  const render = (next: GafaPayWidgetProps) => {
    runtime.ReactDOM.render(runtime.React.createElement(Component, next), container);
  };

  render(props);

  return {
    update: render,
    unmount: () => {
      runtime.ReactDOM.unmountComponentAtNode(container);
    },
  };
}

export function hasGafaPayRuntime(): boolean {
  return typeof window !== "undefined" && Boolean(window.GafaPayElements);
}

function dispatchActivate(el: HTMLElement): void {
  el.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true }));
  el.dispatchEvent(new MouseEvent("mouseup", { bubbles: true, cancelable: true }));
  el.click();
}

function clickPayPalCheckoutButton(scope: ParentNode): boolean {
  const mount =
    scope.querySelector<HTMLElement>(".gafa-checkout-paymount[data-method='paypal']") ??
    scope.querySelector<HTMLElement>(".gafa-checkout-paymount__island") ??
    null;
  const host =
    mount?.querySelector<HTMLElement>("#paypal") ??
    scope.querySelector<HTMLElement>(".gafa-pay-native #paypal");
  if (!host) return false;
  // No clic al div vacío: eso devolvía true, el CTA se quedaba en Procesando
  // y PayPal nunca abría. checkout.js pinta `.paypal-button` (a veces sin <button>).
  const target =
    host.querySelector<HTMLElement>(".paypal-button, .paypal-button-container") ??
    host.querySelector<HTMLElement>("button, [role='button']");
  if (!target) return false;
  dispatchActivate(target);
  return true;
}

/**
 * Dispara la confirmacion del metodo activo. Cada formulario registra su
 * handler global al montarse (mismo contrato que el fancy v1). PayPal y
 * Recurrente no: el CTA amarillo hace click en el botón que montó GafaPay.
 *
 * StripePayment.handleSubmit es `async` y puede rechazar (p.ej. si falta
 * onStartPayAction). Hay que await-ear el retorno: un fire-and-forget deja
 * el throw como unhandled rejection y el UI se queda en "Procesando…".
 */
export function triggerGafaPayConfirm(slug: string, root?: ParentNode | null): Promise<boolean> {
  if (typeof window === "undefined") return Promise.resolve(false);

  let result: unknown;
  if (slug === "stripe" && window._handleStripePayment) {
    result = window._handleStripePayment();
  } else if (slug === "conekta" && window._handleConektaPayment) {
    result = window._handleConektaPayment();
  } else if (slug === "recurrente") {
    // RecurrentePayment no registra handler global: abre la ventana desde
    // el click de su botón "Pago con Tarjeta". El CTA amarillo lo dispara.
    const scope = root ?? document;
    const button = scope.querySelector<HTMLButtonElement>(
      ".gafa-checkout-paymount__island .gafapay-recurrente button, .gafapay-recurrente button",
    );
    if (!button) return Promise.resolve(false);
    button.click();
    return Promise.resolve(true);
  } else if (slug === "paypal") {
    return Promise.resolve(triggerPayPalCheckout(root ?? document));
  } else {
    return Promise.resolve(false);
  }

  return Promise.resolve(result).then(() => true);
}
