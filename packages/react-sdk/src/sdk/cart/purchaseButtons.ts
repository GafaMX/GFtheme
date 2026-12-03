import type { CartLineType } from "../client/types";
import { useCartStore } from "./cartStore";

/**
 * Botones de compra en HTML plano.
 *
 * Cualquier elemento de la pagina del socio puede abrir el checkout con un
 * producto ya cargado, solo con atributos:
 *
 *   <button data-gf-buy data-gf-combo-id="971">Comprar paquete</button>
 *   <button data-gf-buy data-gf-membership-id="358">Suscribirme</button>
 *   <button data-gf-buy data-gf-product-id="12" data-gf-brand="fitspin">Comprar</button>
 *   <button data-gf-reserve data-gf-meeting-id="84213">Reservar esta clase</button>
 *   <a href="#" data-gf-cart>Ver carrito (<span data-gf-cart-count>0</span>)</a>
 *   <button data-gf-account>Mi cuenta</button>
 *
 * Marca y sede son opcionales: sin ellas el checkout resuelve la primera de la
 * compañia, que es lo normal en un sitio de un solo estudio.
 */

export type PurchaseIntent = {
  type: CartLineType;
  id: number;
  brandSlug?: string;
  locationSlug?: string;
  locationId?: number;
};

/** Reserva de una clase concreta disparada desde el HTML del socio. */
export type ReserveIntent = {
  meetingId: number;
  brandSlug?: string;
  locationSlug?: string;
  locationId?: number;
};

export type PurchaseButtonsOptions = {
  /** Abre el checkout con el producto ya seleccionado. */
  onPurchase: (intent: PurchaseIntent, opener: Element) => void;
  /** Abre la reserva de una clase por id. */
  onReserve?: (intent: ReserveIntent) => void;
  /** Abre el checkout sin preseleccion (icono/boton de carrito). */
  onOpenCart: (opener: Element) => void;
  /** Abre el popup de cuenta (login / perfil). */
  onOpenAccount?: () => void;
  root?: Document | Element;
};

const BUY_SELECTOR = "[data-gf-buy]";
const RESERVE_SELECTOR = "[data-gf-reserve]";
const CART_SELECTOR = "[data-gf-cart]";
const ACCOUNT_SELECTOR = "[data-gf-account]";
const COUNT_SELECTOR = "[data-gf-cart-count]";

function firstDataset(el: HTMLElement, ...keys: string[]): string | undefined {
  const data = el.dataset as Record<string, string | undefined>;
  for (const key of keys) {
    const value = data[key];
    if (value) return value;
  }
  return undefined;
}

function readIntent(element: Element): PurchaseIntent | null {
  const el = element as HTMLElement;
  const pairs: Array<[CartLineType, string | undefined]> = [
    ["combo", firstDataset(el, "gfComboId", "bqComboId")],
    ["membership", firstDataset(el, "gfMembershipId", "bqMembershipId")],
    ["product", firstDataset(el, "gfProductId", "bqProductId")],
  ];

  for (const [type, raw] of pairs) {
    if (!raw) continue;
    const id = Number(raw);
    if (!Number.isFinite(id)) continue;
    const locationIdRaw = firstDataset(el, "gfLocationId", "bqLocationId");
    const locationId = locationIdRaw != null ? Number(locationIdRaw) : NaN;
    return {
      type,
      id,
      brandSlug: firstDataset(el, "gfBrand", "bqBrand", "buqBrand"),
      locationSlug: firstDataset(el, "gfLocation", "bqLocation"),
      locationId: Number.isFinite(locationId) ? locationId : undefined,
    };
  }

  return null;
}

function readReserveIntent(element: Element): ReserveIntent | null {
  const el = element as HTMLElement;
  const raw = firstDataset(el, "gfMeetingId", "bqMeetingId", "gfReserve");
  const meetingId = Number(raw);
  if (!raw || !Number.isFinite(meetingId)) return null;

  const locationIdRaw = firstDataset(el, "gfLocationId", "bqLocationId");
  const locationId = locationIdRaw != null ? Number(locationIdRaw) : NaN;

  return {
    meetingId,
    brandSlug: firstDataset(el, "gfBrand", "bqBrand", "buqBrand"),
    locationSlug: firstDataset(el, "gfLocation", "bqLocation"),
    locationId: Number.isFinite(locationId) ? locationId : undefined,
  };
}

/** Mantiene los contadores [data-gf-cart-count] al dia con el carrito. */
function renderCartCount(root: Document | Element) {
  const total = useCartStore.getState().lines.reduce((sum, line) => sum + line.amount, 0);
  root.querySelectorAll<HTMLElement>(COUNT_SELECTOR).forEach((node) => {
    node.textContent = String(total);
    // Permite ocultar el badge con CSS cuando el carrito esta vacio.
    node.dataset.gfCartEmpty = total === 0 ? "true" : "false";
  });
}

/**
 * Escucha en delegacion: sirve para botones que el socio pinta despues
 * (sliders, filtros, contenido cargado por AJAX) sin re-inicializar nada.
 */
export function bootstrapPurchaseButtons(options: PurchaseButtonsOptions): () => void {
  if (typeof document === "undefined") return () => undefined;

  const root = options.root ?? document;
  const host = root instanceof Document ? root : root.ownerDocument ?? document;

  const handleClick = (event: Event) => {
    const target = event.target as Element | null;
    if (!target) return;

    const buyButton = target.closest(BUY_SELECTOR);
    if (buyButton && (root === host || root.contains(buyButton))) {
      const intent = readIntent(buyButton);
      if (intent) {
        event.preventDefault();
        options.onPurchase(intent, buyButton);
        return;
      }
    }

    const reserveButton = options.onReserve ? target.closest(RESERVE_SELECTOR) : null;
    if (reserveButton && (root === host || root.contains(reserveButton))) {
      const intent = readReserveIntent(reserveButton);
      if (intent) {
        event.preventDefault();
        options.onReserve?.(intent);
        return;
      }
    }

    const cartButton = target.closest(CART_SELECTOR);
    if (cartButton && (root === host || root.contains(cartButton))) {
      event.preventDefault();
      options.onOpenCart(cartButton);
      return;
    }

    const accountButton = target.closest(ACCOUNT_SELECTOR);
    if (accountButton && options.onOpenAccount && (root === host || root.contains(accountButton))) {
      event.preventDefault();
      options.onOpenAccount();
    }
  };

  host.addEventListener("click", handleClick);
  renderCartCount(root);
  const unsubscribe = useCartStore.subscribe(() => renderCartCount(root));

  return () => {
    host.removeEventListener("click", handleClick);
    unsubscribe();
  };
}
