/**
 * Stripe.js oficial (js.stripe.com/v3) para el popup de «Cambiar tarjeta».
 * El checkout sigue usando el widget de GAFApay; esto solo monta el Payment
 * Element de un SetupIntent que crea gafa.fit para el socio con sesión.
 */
export const STRIPE_JS_URL = "https://js.stripe.com/v3/";

export type StripeJsElement = {
  mount(target: HTMLElement): void;
  destroy(): void;
  on(event: "ready" | "loaderror", handler: () => void): void;
};

export type StripeJsElements = {
  create(type: "payment", options?: Record<string, unknown>): StripeJsElement;
};

export type StripeJs = {
  elements(options: Record<string, unknown>): StripeJsElements;
  confirmSetup(options: {
    elements: StripeJsElements;
    redirect: "if_required";
    confirmParams: { return_url: string };
  }): Promise<unknown>;
};

type StripeFactory = (publishableKey: string, options?: Record<string, unknown>) => StripeJs;

let scriptPromise: Promise<void> | null = null;

function stripeFactory(): StripeFactory | undefined {
  const candidate = (window as unknown as { Stripe?: unknown }).Stripe;
  return typeof candidate === "function" ? (candidate as StripeFactory) : undefined;
}

function loadScript(): Promise<void> {
  if (stripeFactory()) return Promise.resolve();
  if (scriptPromise) return scriptPromise;
  scriptPromise = new Promise<void>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>('script[src^="' + STRIPE_JS_URL + '"]');
    const script = existing ?? document.createElement("script");
    script.addEventListener("load", () => resolve(), { once: true });
    script.addEventListener(
      "error",
      () => {
        scriptPromise = null;
        if (!existing) script.remove();
        reject(new Error("No se pudo cargar Stripe.js"));
      },
      { once: true },
    );
    if (!existing) {
      script.src = STRIPE_JS_URL;
      script.async = true;
      document.head.appendChild(script);
    }
  });
  return scriptPromise;
}

export async function loadStripeJs(publishableKey: string, stripeAccount?: string): Promise<StripeJs> {
  await loadScript();
  const factory = stripeFactory();
  if (!factory) throw new Error("Stripe.js no disponible");
  return factory(publishableKey, stripeAccount ? { stripeAccount } : undefined);
}
