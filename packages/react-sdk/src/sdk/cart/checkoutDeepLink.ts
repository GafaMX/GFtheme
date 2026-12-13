import type { CartLineType } from "../client/types";
import { useCartStore } from "./cartStore";

/**
 * Link directo al checkout: `https://sitio/?paquete=123` abre el checkout del
 * SDK con ese paquete ya elegido (con sesión va a pagar; sin sesión pide
 * cuenta y sigue a pagar). Mismo patrón que `auth/passwordResetLink`: se
 * captura al cargar el script, se usa una sola vez y se limpia de la URL.
 *
 * Params (ES y EN), cada uno un entero positivo:
 *   `?paquete=` / `?package=`      → combo
 *   `?membresia=` / `?membership=` → membresía
 *   `?producto=` / `?product=`     → producto de tienda
 */
export const CHECKOUT_DEEP_LINK_PARAMS: ReadonlyArray<readonly [string, CartLineType]> = [
  ["paquete", "combo"],
  ["package", "combo"],
  ["membresia", "membership"],
  ["membership", "membership"],
  ["producto", "product"],
  ["product", "product"],
];

export type CheckoutDeepLink = {
  type: CartLineType;
  id: number;
  /** Nombre del param con el que llegó (para limpiarlo de la URL). */
  param: string;
};

/** Solo enteros positivos "limpios": `123`. No `1e3`, `12.5`, `-4`, `abc` ni `0`. */
function parsePositiveId(value: string | null): number | null {
  if (!value || !/^\d+$/.test(value.trim())) return null;
  const id = Number(value.trim());
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

export function parseCheckoutDeepLink(search: string): CheckoutDeepLink | null {
  const params = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);
  for (const [param, type] of CHECKOUT_DEEP_LINK_PARAMS) {
    const id = parsePositiveId(params.get(param));
    if (id != null) return { type, id, param };
  }
  return null;
}

/**
 * Quita SOLO el param consumido y deja el resto de la URL tal cual (otros
 * params, orden, codificación y hash). `replaceState`: no crea entrada de
 * historial ni recarga, así que al cerrar el checkout o recargar no se reabre.
 */
export function stripCheckoutDeepLinkParam(
  param: string,
  win: Pick<Window, "location" | "history" | "document"> | undefined = typeof window === "undefined"
    ? undefined
    : window,
): void {
  if (!win?.location?.search) return;
  const kept = win.location.search
    .slice(1)
    .split("&")
    .filter((pair) => {
      if (!pair) return false;
      let key = pair.split("=")[0];
      try {
        key = decodeURIComponent(key.replace(/\+/g, " "));
      } catch {
        // clave mal codificada: no es la nuestra
      }
      return key !== param;
    });
  const search = kept.length ? `?${kept.join("&")}` : "";
  try {
    win.history.replaceState(
      win.history.state,
      "",
      `${win.location.pathname}${search}${win.location.hash}`,
    );
  } catch {
    // iframe sandbox / history bloqueado: el link ya se consumió en memoria
  }
}

let captured: CheckoutDeepLink | null = null;

/**
 * Se llama al cargar el script (antes del fetch del Hub): un router o plugin
 * de traducción del sitio puede reescribir la URL antes de que el SDK arranque.
 */
export function captureCheckoutDeepLink(): void {
  if (typeof window === "undefined") return;
  captured = parseCheckoutDeepLink(window.location.search) ?? captured;
}

/** Devuelve el link pendiente UNA sola vez y lo borra de memoria y de la URL. */
export function takeCheckoutDeepLink(): CheckoutDeepLink | null {
  const link =
    captured ?? (typeof window === "undefined" ? null : parseCheckoutDeepLink(window.location.search));
  captured = null;
  if (link) stripCheckoutDeepLinkParam(link.param);
  return link;
}

type DeepLinkOpener = {
  deferCheckoutDeepLink?(open: () => void): boolean;
  openCheckout(props: {
    preselect: { type: CartLineType; id: number };
    skipCatalog: boolean;
    deepLink: boolean;
  }): unknown;
};

/**
 * Arranque del SDK: si la URL trae un link directo, REEMPLAZA el carrito por
 * ese único artículo y abre el checkout. `true` si abrió algo.
 */
export function openCheckoutDeepLink(sdk: DeepLinkOpener): boolean {
  const link = takeCheckoutDeepLink();
  if (!link) return false;
  const open = () => {
    try {
      const cart = useCartStore.getState();
      cart.replaceLines([]);
      cart.clearReservation();
      sdk.openCheckout({
        preselect: { type: link.type, id: link.id },
        skipCatalog: true,
        deepLink: true,
      });
      return true;
    } catch (error) {
      console.warn("[gafa-sdk] No se pudo abrir el link directo:", error instanceof Error ? error.message : error);
      return false;
    }
  };
  return sdk.deferCheckoutDeepLink?.(open) ? false : open();
}

const MISS_COPY = {
  combo: {
    es: "Este paquete ya no está disponible. Elige otro de la lista.",
    en: "This package is no longer available. Please choose another one from the list.",
    fr: "Ce forfait n'est plus disponible. Choisissez-en un autre dans la liste.",
  },
  membership: {
    es: "Esta membresía ya no está disponible. Elige otra de la lista.",
    en: "This membership is no longer available. Please choose another one from the list.",
    fr: "Cet abonnement n'est plus disponible. Choisissez-en un autre dans la liste.",
  },
  product: {
    es: "Este producto ya no está disponible. Elige otro de la lista.",
    en: "This product is no longer available. Please choose another one from the list.",
    fr: "Ce produit n'est plus disponible. Choisissez-en un autre dans la liste.",
  },
} as const;

/** Aviso sobre el listado cuando el link apunta a algo que no se puede comprar. */
export function deepLinkMissNotice(type: CartLineType, language?: string): string {
  const value = language?.trim().toLowerCase();
  const lang = value?.startsWith("en") ? "en" : value?.startsWith("fr") ? "fr" : "es";
  return MISS_COPY[type][lang];
}
