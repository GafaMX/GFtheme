import type {
  AuthCredentials,
  Brand,
  CartLineType,
  ClassRating,
  CatalogItem,
  CatalogListOptions,
  CheckoutConfig,
  CheckoutPayload,
  CreateReservationPayload,
  CustomFieldValues,
  CreateReservationResult,
  FrontPaymentMethod,
  GafaClient,
  InitialPurchasePayload,
  InitialPurchaseResult,
  InitialPurchaseStatus,
  Location,
  Meeting,
  MeetingFilters,
  MeetingLookup,
  PasswordResetPayload,
  PasswordResetRequestPayload,
  RegisterPayload,
  ReservationCheckoutPayload,
  ReservationContext,
  ReservationPaymentOption,
  SeatMap,
  SeatMapObject,
  Service,
  StaffMember,
  SubmitClassRatingPayload,
  UserCredit,
  UserMembership,
  MembershipCardInfo,
  MembershipNextPayment,
  MembershipRenewalStatus,
  UserProfile,
  UserPurchase,
  UserReservation,
  UserActivityTotals,
  UpdateProfilePayload,
} from "./types";
import { DEFAULT_CAPTCHA_SECRET_KEY, type GafaSdkConfig } from "../config";
import { buildCheckDiscountUrl, parseDiscountCheckResponse } from "../cart/discountCode";
import {
  buildCheckGiftUrl,
  buildGenerateGiftUrl,
  extractGeneratedGiftCode,
  giftCardsEnabledFromUrls,
  parseGiftCodeCheckResponse,
} from "../cart/giftCard";
import { partitionGafaFitCart } from "../cart/gafaFitCart";
import { formatCatalogAmount, resolveMoneyCurrency } from "../cart/money";
import { roundMoney } from "../cart/storeCredit";
import { purchaseAmountCap } from "../cart/purchaseCap";
import { toFormBody } from "./formBody";
import {
  clearStoredToken,
  readStoredToken,
  subscribeToAuthChanges,
  writeStoredToken,
} from "./tokenStorage";
import { readHasSeatMap } from "./seatMapHint";
import { availabilityFromCapacity, readWaitlistAvailable } from "./meetingAvailability";
import { staffLabel } from "./staffLabel";
import { resolveSeatObjectIds, readSimultaneousReservations } from "../reservation/simultaneousSeats";
import {
  firstFieldError,
  logFailedApiCall,
  parseApiErrorPayload,
  userFacingApiErrorMessage,
} from "./apiError";
import { assertSafeTestRequest } from "./safeTestGuard";
import { parseMembershipEnrollment } from "../cart/membershipEnrollment";
import { fetchHubReservationRating, submitHubReservationRating } from "../ratings/hubRatings";

type PaginatedResponse<T> = { data: T[] } | T[];

type RawLocation = {
  id: number;
  name: string;
  slug: string;
  calendar_days?: number;
};

type RawCheckoutCurrency = {
  prefijo?: string;
  sufijo?: string;
  code3?: string;
  code?: string;
  iso?: string;
  locale?: string;
};

type RawBrand = {
  id: number;
  name: string;
  slug: string;
  /** Logo del estudio. La API lo llama `pic`. */
  pic?: string | null;
  logo?: string | null;
  picture?: string | null;
  /** Fitspin vende Cancún (UTC-5) desde una marca con horario propio. */
  time_zone?: string | null;
  terms_conditions_link?: string | null;
  gafapay_brand_id?: number | null;
  gafapay_client_id?: string | number | null;
  gafapay_client_secret?: string | null;
  currency?: RawCheckoutCurrency | string | null;
};

type RawCatalogItem = {
  id: number;
  name: string;
  description?: string | null;
  short_description?: string | null;
  price?: number | string | null;
  price_final?: number | string | null;
  has_discount?: boolean;
  expiration_days?: number | null;
  credits?: number | null;
  subscribable?: boolean | number | null;
  hide_in_front?: boolean | number | null;
  reservations_min?: number | string | null;
  reservations_max?: number | string | null;
  currency?: string | { prefijo?: string; sufijo?: string; code3?: string } | null;
};

type RawUserProfile = {
  id: number;
  email?: string;
  username?: string;
  first_name?: string;
  last_name?: string;
  name?: string;
  birth_date?: string | null;
  gender?: string | null;
  phone?: string | null;
  cel_phone?: string | null;
  address?: string | null;
  external_number?: string | null;
  internal_number?: string | null;
  postal_code?: string | null;
  municipality?: string | null;
  city?: string | null;
  credits_label?: string;
  picture_web?: string | null;
  picture?: string | null;
  store_credit_total?: string | number | null;
  created_at?: string;
  /**
   * Valores de campos especiales. gafa.fit no los documenta ni los devuelve de
   * forma estable en `/me` (a hoy no llegan): se leen defensivamente en las dos
   * formas plausibles y, si no vienen, los campos se pintan vacios.
   */
  custom_fields?: unknown;
  catalog_values?: unknown;
  /** Marcas en TURNSTILE_BRANDS; null/ausente en el resto. No inventarlo. */
  turnstile_card_no?: string | number | null;
};

type RawUserCredit = {
  id?: number;
  total: number;
  expiration_date?: string;
  credits_id?: number;
  purchase_items_id?: number;
  credit: { id: number; name: string };
  purchase_item?: { id?: number; item_name?: string | null } | null;
};

type RawUserMembership = {
  id: number;
  created_at?: string;
  expiration_date?: string;
  memberships_id?: number;
  membership?: { id?: number; name?: string };
  auto_renews?: boolean | number | string | null;
  next_payment?: { date?: unknown; amount?: unknown; currency?: unknown } | null;
  card?: { brand?: unknown; last4?: unknown } | null;
  renewal_status?: unknown;
  can_cancel_renewal?: unknown;
};

type RawCancelRenewalResult = {
  renewal_status?: unknown;
  can_cancel_renewal?: unknown;
  auto_renews?: unknown;
  next_payment?: RawUserMembership["next_payment"];
  expiration_date?: unknown;
};

type RawCardChangeForm = {
  publishable_key?: string;
  stripe_account?: string | null;
  client_secret?: string;
  setup_intent_id?: string;
};

type RawCardChangeResult = {
  card?: RawUserMembership["card"];
};

type RawStaff = { id?: number; name?: string; lastname?: string; job?: string | null; apodo?: string | null };

type RawReservation = {
  id: number;
  meeting_start?: string;
  start?: string;
  timezone?: string | null;
  hash_qr?: string | null;
  cancelled?: boolean;
  canBeCancelled?: boolean;
  canBeCancelledWithoutCredit?: boolean;
  cancelation_dead_line?: string | null;
  cancelation_without_credit_dead_line?: string | null;
  is_overbooking?: number;
  is_waitlist?: boolean | number | string;
  isWaitlist?: boolean | number | string;
  waitlist_number?: number | string | null;
  waitlistNumber?: number | string | null;
  meeting_position?: number | string | null;
  credit?: { id?: number; name?: string } | null;
  location?: { name?: string } | string | null;
  brand?: { slug?: string; time_zone?: string | null } | string | null;
  staff?: RawStaff;
  staff_id?: number | string | null;
  meetings_id?: number | string | null;
  meeting_id?: number | string | null;
  substitute_staff?: RawStaff | null;
  service?: { name?: string } | string | null;
  meetings?: {
    id?: number | string;
    service?: { name?: string };
    staff?: RawStaff;
    substitute_staff?: RawStaff | null;
    start?: string;
  };
  object?: { position_number?: number; position_text?: string };
};

/** `reservation-future` a veces viene como un solo grupo `{reservations,waitlists}`
 *  y a veces como array de grupos / paginado. */
type RawReservationGroup = {
  reservations?: RawReservation[];
  waitlists?: RawReservation[];
};

function asItemList<T>(value: unknown): T[] {
  if (Array.isArray(value)) return value as T[];
  if (value && typeof value === "object" && Array.isArray((value as { data?: unknown }).data)) {
    return (value as { data: T[] }).data;
  }
  return [];
}

function truthyFlag(value: unknown): boolean {
  return value === true || value === 1 || value === "1" || value === "true";
}

/** El v1 marca waitlist por el array `waitlists`; a veces el API las mete en
 *  `reservations` con `is_waitlist` / `waitlist_number`. */
function itemIsWaitlist(raw: RawReservation): boolean {
  if (truthyFlag(raw.is_waitlist) || truthyFlag(raw.isWaitlist)) return true;
  if (raw.waitlist_number != null && raw.waitlist_number !== "") return true;
  if (raw.waitlistNumber != null && raw.waitlistNumber !== "") return true;
  return false;
}

function waitlistPositionOf(raw: RawReservation): string | undefined {
  const n = raw.waitlist_number ?? raw.waitlistNumber;
  if (n == null || n === "") return undefined;
  return String(n);
}

type RawPurchase = {
  id: number;
  total: number;
  created_at?: string;
  currency?: { prefijo?: string };
  items?: Array<{
    item_name?: string;
    item_id?: number;
    items_id?: number;
    memberships_id?: number;
    product_type?: string;
    item_type?: string;
    type?: string;
  }>;
  location?: { name?: string } | string | null;
  status?: string | { name?: string } | null;
  payment_type?: string | null;
  paymentType?: string | null;
};

type RawUserTotalsFavoriteItem = string | { name?: string; job?: string; label?: string };

type RawUserTotals = {
  reservations_without_cancelled_count?: number | string | null;
  attended_count?: number | string | null;
  no_show_count?: number | string | null;
  reservations_cancelled_count?: number | string | null;
  cancelled_count?: number | string | null;
  time_sum?: number | string | null;
  attended_minutes?: number | string | null;
  favorite_staff?: string | RawUserTotalsFavoriteItem[] | null;
  favorite_time?: string | RawUserTotalsFavoriteItem[] | null;
  favorite_schedules?: string | RawUserTotalsFavoriteItem[] | null;
};

function parseTotalsFavorites(
  value: string | RawUserTotalsFavoriteItem[] | null | undefined,
  mode: "staff" | "schedule",
): string[] {
  if (!value) return [];
  if (typeof value === "string") {
    return value
      .split(/,|<br\s*\/?>/i)
      .map((item) => item.trim())
      .filter(Boolean);
  }
  if (Array.isArray(value)) {
    return value
      .map((item) => {
        if (typeof item === "string") return item.trim();
        if (!item || typeof item !== "object") return "";
        const text = mode === "staff" ? item.job || item.name || "" : item.label || item.name || "";
        return String(text).trim();
      })
      .filter(Boolean);
  }
  return [];
}

type RawCustomFieldGroup = {
  id: number;
  name: string;
  description?: string | null;
  active_fields?: Array<{
    id: number;
    name: string;
    type: string;
    validation?: string | null;
    help_text?: string | null;
    default_value?: string | null;
    catalog_field_options?: Array<{ id: number; name: string }>;
  }>;
};

type TokenResponse = {
  access_token: string;
  [key: string]: unknown;
};

/**
 * Cuerpo de `BuySystemStep.sendForm` / `sendInitialPurchaseForm` del fancy v1.
 * Stripe cobra y otorga créditos en `reservate` (`paymentByCard` / `paymentByToken`);
 * `initial-purchase` es solo Recurrente.
 */
function buildPurchaseFormBody(payload: InitialPurchasePayload): Record<string, unknown> {
  const partitioned = partitionGafaFitCart(payload.lines);
  const body: Record<string, unknown> = {
    _token: payload.csrfToken ?? "",
    users_id: payload.userId,
    meetings_id: payload.meetingId ?? "",
    reservations_id: payload.reservationId ?? "",
    meeting_data: "",
    payment_types_id: payload.paymentTypeId || "",
    discountCode: payload.discountCode ?? "",
    giftCode: payload.giftCode ?? "",
    selected_credit: payload.selectedCredit ?? "",
    invited_data: payload.invitedData ?? "",
    signature: "",
    subscriptionId: payload.subscriptionId ?? "",
    subscribe: payload.subscribe ? "true" : "false",
    set_payment: payload.setPayment ? "true" : "false",
    test: payload.dryRun ? "true" : "false",
    combos_id: partitioned.combosId,
    combos_amounts: partitioned.combosAmounts,
    memberships_id: partitioned.membershipsId,
    memberships_amounts: partitioned.membershipsAmounts,
    products_id: partitioned.productsId,
    products_amounts: partitioned.productsAmounts,
    cart: partitioned.cart,
    combo: partitioned.combo,
    membership: partitioned.membership,
    product: partitioned.product,
    pending_purchase_id: "",
  };

  if (payload.checkoutToken) {
    body.checkout_token = payload.checkoutToken;
  }
  const usedStoreCredit = roundMoney(payload.usedStoreCredit ?? 0);
  if (usedStoreCredit > 0) {
    body.used_store_credit = usedStoreCredit.toFixed(2);
  }
  const seatIds = resolveSeatObjectIds(payload);
  if (seatIds.length) {
    body.map_objectsSelected = seatIds.map((id) => ({ id }));
  }
  if (payload.paymentData != null) {
    body.payment_data = payload.paymentData;
  }
  return body;
}

/** gafa.fit manda booleanos como true/1/"1"; cualquier otra cosa es "no". */
function readAutoRenews(value: unknown): boolean {
  return value === true || value === 1 || value === "1" || value === "true";
}

/**
 * `next_payment` de gafa.fit: `{ date, amount, currency }`. Solo vale completo; si falta algo
 * (o el monto no es numérico) es undefined y el perfil no muestra «Próximo cobro».
 */
export function readNextPayment(raw: RawUserMembership["next_payment"]): MembershipNextPayment | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const date = typeof raw.date === "string" ? raw.date.trim() : "";
  const currency = typeof raw.currency === "string" ? raw.currency.trim().toUpperCase() : "";
  const amount =
    typeof raw.amount === "number"
      ? raw.amount
      : typeof raw.amount === "string" && raw.amount.trim() !== ""
        ? Number(raw.amount)
        : Number.NaN;
  if (!date || !/^[A-Z]{3}$/.test(currency) || !Number.isFinite(amount) || amount < 0) return undefined;
  return { date, amount, currency };
}

/** `card` de gafa.fit: `{ brand, last4 }`. Sin 4 dígitos no hay tarjeta que mostrar. */
export function readMembershipCard(raw: RawUserMembership["card"]): MembershipCardInfo | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const last4 = (typeof raw.last4 === "string" || typeof raw.last4 === "number" ? String(raw.last4) : "")
    .replace(/\D/g, "")
    .slice(-4);
  if (last4.length !== 4) return undefined;
  const brand = typeof raw.brand === "string" && raw.brand.trim() ? raw.brand.trim() : undefined;
  return { brand, last4 };
}

const RENEWAL_STATUSES: readonly MembershipRenewalStatus[] = ["active", "cancelled", "none", "unknown"];

/** `renewal_status`: solo los valores del contrato; si falta o es otro valor, undefined. */
export function readRenewalStatus(value: unknown): MembershipRenewalStatus | undefined {
  if (typeof value !== "string") return undefined;
  const normalized = value.trim().toLowerCase();
  return (RENEWAL_STATUSES as readonly string[]).includes(normalized)
    ? (normalized as MembershipRenewalStatus)
    : undefined;
}

/** `can_cancel_renewal`: boolean estricto (acepta 1/0 y "1"/"0"/"true"/"false"). Si falta, undefined. */
export function readCanCancelRenewal(value: unknown): boolean | undefined {
  if (value === true || value === 1 || value === "1" || value === "true") return true;
  if (value === false || value === 0 || value === "0" || value === "false") return false;
  return undefined;
}

/** Laravel a veces envuelve en `{ data: ... }`. */
function unwrapData<T>(payload: unknown): T | undefined {
  if (!payload || typeof payload !== "object") return undefined;
  const data = (payload as { data?: unknown }).data;
  return (data && typeof data === "object" ? data : payload) as T;
}

function readNumericId(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "") {
    const n = Number(value);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

function readPurchaseTotal(data: Record<string, unknown> | null | undefined): number | undefined {
  const purchase = data?.purchase;
  const total = readNumericId(
    purchase && typeof purchase === "object" ? (purchase as { total?: unknown }).total : undefined,
  ) ?? readNumericId(data?.total);
  return total != null && total >= 0 ? total : undefined;
}

function parsePurchaseResult(data: Record<string, unknown> | null | undefined): InitialPurchaseResult {
  const purchase = data?.purchase;
  const purchaseId =
    readNumericId(data?.purchase_id) ??
    readNumericId(purchase) ??
    (purchase && typeof purchase === "object" ? readNumericId((purchase as { id?: unknown }).id) : null);

  const reservation = data?.reservation;
  const first = Array.isArray(reservation) ? reservation[0] : reservation;
  const firstRecord = first && typeof first === "object" ? (first as { id?: unknown; is_waitlist?: unknown }) : null;
  const reservationId = firstRecord ? readNumericId(firstRecord.id) : readNumericId(first);

  return {
    purchaseId,
    checkoutToken: typeof data?.checkout_token === "string" ? data.checkout_token : null,
    total: readPurchaseTotal(data),
    reservationId: reservationId ?? undefined,
    isWaitlist: Boolean(firstRecord?.is_waitlist),
    raw: data,
  };
}

/**
 * Tiempo maximo de una lectura (GET) al API. Sin limite, un API saturado dejaba
 * el calendario cargando indefinidamente (en el incidente del 9-dic el p95 llego
 * a 6-12 s). Con 20 s se corta lo colgado sin cortar lo lento pero sano; el
 * runtime reintenta una vez (`retry: 1`).
 */
export const READ_TIMEOUT_MS = 20_000;
const TIMEOUT_MESSAGE = "El servidor tardó demasiado en responder. Inténtalo de nuevo.";

/** Cada quien que comparte un request recibe su propia copia: nadie muta la de otro. */
function cloneShared<T>(value: T): T {
  if (value === null || typeof value !== "object" || typeof structuredClone !== "function") return value;
  try {
    return structuredClone(value);
  } catch {
    return value;
  }
}

class GafaApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly fieldErrors?: Record<string, string[]>,
  ) {
    super(message);
    this.name = "GafaApiError";
  }
}

/** create-form-template respondió HTML de error (clase llena, etc.) sin el
 *  bloque del meeting. No tiene sentido reintentar: el servidor ya contestó. */
export class ReservationFormUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ReservationFormUnavailableError";
  }
}


/**
 * Cada compra es un paquete distinto aunque el tipo interno (`CDMXnew`) se
 * repita. El id de UI es el `purchase_items_id`; `creditTypeId` queda para
 * cruzar reservas. Sin purchase_item se fabrica un id que no colisione entre
 * filas de la misma respuesta.
 */
function mapUserCredit(raw: RawUserCredit, index: number): UserCredit {
  const purchaseItemId = raw.purchase_items_id ?? raw.purchase_item?.id;
  const creditTypeId = raw.credit?.id ?? raw.credits_id;
  const uniqueId =
    purchaseItemId ??
    (raw.id && raw.id !== creditTypeId ? raw.id : undefined) ??
    1_000_000_000 + (creditTypeId ?? 0) * 10_000 + index;

  return {
    id: uniqueId,
    creditTypeId,
    name: raw.purchase_item?.item_name || raw.credit?.name || "Paquete",
    total: Number(raw.total) || 0,
    expiresAt: raw.expiration_date,
  };
}

type RawStaffCatalog = {
  id: number;
  name: string;
  lastname?: string;
  description?: string;
  job?: string;
  apodo?: string;
  picture_web?: string | null;
  picture?: string | null;
  pic?: string | null;
};

type RawMeeting = {
  id: number;
  start?: string;
  start_date?: string;
  timezone?: string;
  end?: string;
  end_date?: string;
  type?: string;
  title?: string;
  /** Nota extra de la clase (la que el admin escribe en el back). */
  description?: string | null;
  available?: number | string;
  capacity?: number;
  is_reserved?: number | boolean;
  passed?: boolean;
  is_valid_for_waitlist?: boolean | number | string;
  waitlist_available?: boolean | number | string;
  is_waitlist_available?: boolean | number | string;
  service?: { id: number; name: string };
  staff?: RawStaffCatalog;
  room?: { id: number; name: string; maps_id?: number | null; map_id?: number | null; has_map?: boolean | number | null };
  rooms_id?: number | null;
  maps_id?: number | null;
  map_id?: number | null;
  has_map?: boolean | number | null;
  map?: unknown;
  location?: { id: number; name: string };
};

/**
 * Cliente HTTP directo a la API publica de gafa.fit (routes/api.php), sin depender del
 * script legacy window.GafaFitSDK. Cubre solo lectura de catalogo (brand/location/staff/
 * service/meetings/combos/membership), que no requieren OAuth: basta el header
 * GAFAFIT-COMPANY. Login y checkout siguen sin implementarse aqui (ver `legacy` fallback).
 */
/**
 * PHP a veces imprime un Warning en HTML (`<br /> <b>Warning</b>…`) antes del
 * JSON. Se intenta rescatar el JSON que viene detrás; si no hay, error amable
 * en lugar de "Unexpected token '<'".
 */
export async function readJsonSafe<T>(response: Response): Promise<T> {
  const text = await response.text();
  if (!text.trim()) return undefined as T;
  try {
    return JSON.parse(text) as T;
  } catch {
    const start = text.search(/[{[]/);
    if (start > 0) {
      try {
        const parsed = JSON.parse(text.slice(start)) as T;
        console.warn("[gafa-sdk] respuesta con HTML antes del JSON:", text.slice(0, start).replace(/<[^>]+>/g, "").trim().slice(0, 300));
        return parsed;
      } catch {
        // sigue al error amable
      }
    }
    console.warn("[gafa-sdk] respuesta no JSON:", response.url, response.status, text.replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim().slice(0, 300));
    throw new GafaApiError(
      "Tuvimos un problema con el servidor. Inténtalo de nuevo en unos minutos.",
      response.status >= 500 ? response.status : 502,
    );
  }
}

export function createHttpGafaClient(config: GafaSdkConfig, legacy?: GafaClient): GafaClient {
  const baseUrl = config.apiBaseUrl.replace(/\/$/, "");
  // La API anida location/meetings bajo brand/{slug}; el widget solo conoce el locationId,
  // asi que recordamos la location completa (con su slug y brand) cuando se listan.
  const locationById = new Map<number, Location>();
  // Las reservas se pintan en la hora de la SEDE, no en la del navegador: una
  // clase de Cancún (UTC-5) vista desde CDMX salía una hora antes.
  const brandTimeZoneBySlug = new Map<string, string>();
  // Cache en memoria para no desencriptar en cada request, pero SIEMPRE se
  // resincroniza con localStorage: el login puede ocurrir en otra instancia del
  // cliente (otro mount / otro widget root) y dejar esta copia vieja en null.
  // Si eso pasa, getProfile() devolvia null, el calendario borraba el token
  // recien escrito y el siguiente clic pedia login otra vez con "Mi cuenta" en verde.
  let token: string | null = readStoredToken();

  function syncTokenFromStorage(): string | null {
    token = readStoredToken();
    return token;
  }

  if (typeof window !== "undefined") {
    subscribeToAuthChanges(() => {
      syncTokenFromStorage();
    });
  }

  function authHeaders(): Record<string, string> {
    syncTokenFromStorage();
    const headers: Record<string, string> = {
      Accept: "application/json",
      "GAFAFIT-COMPANY": String(config.companyId),
    };
    if (token) headers.Authorization = `Bearer ${token}`;
    return headers;
  }

  async function request(url: string, init: RequestInit = {}): Promise<Response> {
    const method = String(init.method ?? "GET").toUpperCase();
    if (config.safeTestMode) assertSafeTestRequest(method, url);

    // Solo lecturas llevan tiempo limite. Un POST (compra, reserva, login) NO se
    // aborta por reloj: cortarlo a media peticion no cancela el cobro en el
    // servidor y el usuario no sabria si se hizo.
    const isRead = method === "GET" || method === "HEAD";
    const controller = isRead && typeof AbortController !== "undefined" ? new AbortController() : null;
    let timedOut = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let abortFromCaller: (() => void) | undefined;
    if (controller) {
      timer = setTimeout(() => {
        timedOut = true;
        controller.abort();
      }, READ_TIMEOUT_MS);
      const callerSignal = init.signal;
      if (callerSignal) {
        if (callerSignal.aborted) controller.abort();
        else {
          abortFromCaller = () => controller.abort();
          callerSignal.addEventListener("abort", abortFromCaller, { once: true });
        }
      }
    }

    try {
      return await fetch(url, controller ? { ...init, signal: controller.signal } : init);
    } catch (cause) {
      const excerpt = timedOut
        ? `timeout after ${READ_TIMEOUT_MS} ms`
        : cause instanceof Error
          ? cause.message
          : String(cause ?? "network error");
      logFailedApiCall({ method, url, status: 0, bodyExcerpt: excerpt });
      throw new GafaApiError(timedOut ? TIMEOUT_MESSAGE : userFacingApiErrorMessage({ status: 0 }), 0);
    } finally {
      if (timer !== undefined) clearTimeout(timer);
      if (abortFromCaller) init.signal?.removeEventListener("abort", abortFromCaller);
    }
  }

  async function parseErrorBody(response: Response, method: string, requestUrl: string): Promise<GafaApiError> {
    const text = await response.text().catch(() => "");
    const status = response.status;
    logFailedApiCall({
      method,
      url: response.url || requestUrl,
      status,
      bodyExcerpt: text,
    });
    const body = parseApiErrorPayload(text);
    const fieldError = firstFieldError(body?.errors);
    return new GafaApiError(
      userFacingApiErrorMessage({ status, message: body?.message, fieldError }),
      status,
      body?.errors,
    );
  }

  // GET identicos que llegan mientras otro igual sigue en vuelo (brand, location,
  // sites... los piden a la vez varios widgets/hooks) comparten el mismo request.
  // No es cache: al terminar se descarta, asi que un refetch posterior siempre
  // va a la red. La llave incluye el Authorization para no cruzar sesiones.
  const inflightGets = new Map<string, { promise: Promise<unknown>; shared: boolean }>();

  async function apiGet<T>(path: string, params?: Record<string, string | number | boolean | undefined>): Promise<T> {
    const url = new URL(`${baseUrl}/api${path}`);
    Object.entries(params ?? {}).forEach(([key, value]) => {
      if (value !== undefined) url.searchParams.set(key, String(value));
    });

    const href = url.toString();
    const headers = authHeaders();
    const key = `${headers.Authorization ?? ""}\n${href}`;

    const pending = inflightGets.get(key);
    if (pending) {
      pending.shared = true;
      return cloneShared((await pending.promise) as T);
    }

    const entry = {
      shared: false,
      promise: (async () => {
        const response = await request(href, { headers });

        if (!response.ok) {
          throw await parseErrorBody(response, "GET", href);
        }

        return readJsonSafe<T>(response);
      })() as Promise<unknown>,
    };
    inflightGets.set(key, entry);
    const release = () => {
      if (inflightGets.get(key) === entry) inflightGets.delete(key);
    };
    entry.promise.then(release, release);

    const result = (await entry.promise) as T;
    // Si alguien mas comparte este resultado, cada quien trabaja sobre su copia.
    return entry.shared ? cloneShared(result) : result;
  }

  async function apiPost<T>(path: string, body: Record<string, string | number | boolean | undefined>): Promise<T> {
    const form = new URLSearchParams();
    Object.entries(body).forEach(([key, value]) => {
      if (value !== undefined) form.set(key, String(value));
    });

    const href = `${baseUrl}${path}`;
    const response = await request(href, {
      method: "POST",
      headers: authHeaders(),
      body: form,
    });

    if (!response.ok) {
      throw await parseErrorBody(response, "POST", href);
    }

    if (response.status === 204) return undefined as T;
    return readJsonSafe(response);
  }

  function normalizeProfile(raw: RawUserProfile): UserProfile {
    const store =
      raw.store_credit_total == null || raw.store_credit_total === ""
        ? undefined
        : String(raw.store_credit_total);

    return {
      id: raw.id,
      email: raw.email ?? raw.username ?? "",
      firstName: raw.first_name,
      lastName: raw.last_name,
      name: [raw.first_name, raw.last_name].filter(Boolean).join(" ") || raw.name || raw.email || "",
      birthDate: raw.birth_date,
      gender: raw.gender,
      phone: raw.phone ?? raw.cel_phone,
      address: raw.address,
      externalNumber: raw.external_number,
      internalNumber: raw.internal_number,
      postalCode: raw.postal_code,
      municipality: raw.municipality,
      city: raw.city,
      creditsLabel: raw.credits_label,
      photoUrl: raw.picture_web ?? raw.picture ?? undefined,
      storeCreditTotal: store,
      memberSince: raw.created_at,
      customFields: readCustomFieldValues(raw),
      turnstileCardNo: readTurnstileCardNo(raw.turnstile_card_no),
    };
  }

  /**
   * El backend manda el numero ya generado. Aqui solo se lee: string tal cual,
   * o number → string. Null/vacio/ausente se respeta; no se calcula nada.
   */
  function readTurnstileCardNo(value: unknown): string | null | undefined {
    if (value === undefined) return undefined;
    if (value === null) return null;
    if (typeof value === "number" && Number.isFinite(value)) return String(value);
    if (typeof value === "string") {
      const trimmed = value.trim();
      return trimmed ? trimmed : null;
    }
    return undefined;
  }

  /**
   * Los valores de campos especiales pueden llegar como mapa anidado
   * (`{grupo: {campo: valor}}`) o como lista de filas de la tabla de catalogos.
   * Cualquier otra forma se ignora en silencio: es preferible pintar el campo
   * vacio que inventar un valor.
   */
  function readCustomFieldValues(raw: RawUserProfile): CustomFieldValues | undefined {
    const source = raw.custom_fields ?? raw.catalog_values;
    if (!source || typeof source !== "object") return undefined;

    const values: CustomFieldValues = {};

    const put = (groupId: unknown, fieldId: unknown, value: unknown) => {
      if (groupId == null || fieldId == null || value == null) return;
      const group = String(groupId);
      values[group] = { ...(values[group] ?? {}), [String(fieldId)]: String(value) };
    };

    if (Array.isArray(source)) {
      source.forEach((row) => {
        if (!row || typeof row !== "object") return;
        const entry = row as Record<string, unknown>;
        put(
          entry.catalogs_groups_id ?? entry.group_id ?? entry.groups_id,
          entry.catalogs_fields_id ?? entry.fields_id ?? entry.field_id,
          entry.value ?? entry.text ?? entry.name,
        );
      });
    } else {
      Object.entries(source as Record<string, unknown>).forEach(([groupId, fields]) => {
        if (!fields || typeof fields !== "object") return;
        Object.entries(fields as Record<string, unknown>).forEach(([fieldId, value]: [string, unknown]) => {
          // `custom_fields[grupo][0][campo][0]` en la ida; en la vuelta puede
          // traer el mismo anidado con indices intermedios.
          if (value && typeof value === "object" && !Array.isArray(value)) {
            Object.entries(value as Record<string, unknown>).forEach(([innerId, innerValue]) =>
              put(groupId, innerId, unwrapFirst(innerValue)),
            );
            return;
          }
          put(groupId, fieldId, unwrapFirst(value));
        });
      });
    }

    return Object.keys(values).length ? values : undefined;
  }

  function unwrapFirst(value: unknown): unknown {
    return Array.isArray(value) ? value[0] : value;
  }

  function encodeCustomFields(customFields?: CustomFieldValues): Record<string, string> {
    const encoded: Record<string, string> = {};
    Object.entries(customFields ?? {}).forEach(([groupId, fields]) => {
      Object.entries(fields).forEach(([fieldId, value]) => {
        encoded[`custom_fields[${groupId}][0][${fieldId}][0]`] = value;
      });
    });
    return encoded;
  }

  function locationLabel(location?: { name?: string } | string | null): string | undefined {
    if (!location) return undefined;
    return typeof location === "string" ? location : location.name;
  }

  function brandSlugFrom(raw: RawReservation, fallback: string): string {
    if (typeof raw.brand === "string" && raw.brand) return raw.brand;
    if (raw.brand && typeof raw.brand === "object" && raw.brand.slug) return raw.brand.slug;
    return fallback;
  }

  function reservationMeetingId(raw: RawReservation): number | undefined {
    return (
      readNumericId(raw.meetings?.id) ??
      readNumericId(raw.meetings_id) ??
      readNumericId(raw.meeting_id) ??
      undefined
    );
  }

  function reservationStaffId(raw: RawReservation): number | undefined {
    const staff = raw.meetings?.substitute_staff ?? raw.substitute_staff ?? raw.meetings?.staff ?? raw.staff;
    return readNumericId(staff?.id) ?? readNumericId(raw.staff_id) ?? undefined;
  }

  function normalizeReservation(raw: RawReservation, brandSlug: string, isWaitlist: boolean): UserReservation {
    const staff = raw.meetings?.staff ?? raw.staff;
    const seat =
      raw.object?.position_text ??
      raw.object?.position_number ??
      raw.meeting_position ??
      undefined;
    const waitlistPosition = waitlistPositionOf(raw);
    const brandSlugResolved = brandSlugFrom(raw, brandSlug);
    const brandTimeZone = typeof raw.brand === "object" ? raw.brand?.time_zone?.trim() : undefined;
    const service =
      raw.meetings?.service?.name ??
      (raw.service && typeof raw.service === "object" ? raw.service.name : undefined) ??
      (typeof raw.service === "string" ? raw.service : undefined) ??
      "Reserva";

    return {
      id: raw.id,
      serviceName: service,
      startsAt: raw.meeting_start ?? raw.meetings?.start ?? raw.start ?? "",
      timezone: raw.timezone?.trim() || brandTimeZone || brandTimeZoneBySlug.get(brandSlugResolved),
      locationName: locationLabel(raw.location),
      staffName: staffLabel(staff),
      meetingId: reservationMeetingId(raw),
      staffId: reservationStaffId(raw),
      brandSlug: brandSlugResolved,
      isWaitlist,
      isOverbooking: raw.is_overbooking === 1,
      // El legacy distingue membresia de credito por `credit === null`, no por un campo propio.
      // `credit.name` es el TIPO de credito (interno del estudio), no el paquete
      // que compro el socio: se guarda para poder resolver el paquete por id.
      creditId: raw.credit?.id ?? null,
      creditTypeName: raw.credit ? (raw.credit.name ?? null) : null,
      waitlistPosition: isWaitlist ? waitlistPosition : undefined,
      seatLabel: !isWaitlist && seat !== undefined && seat !== null ? String(seat) : undefined,
      qrHash: isWaitlist ? undefined : (raw.hash_qr ?? undefined),
      cancelled: Boolean(raw.cancelled),
      // v1 siempre deja salir de la lista; el API de waitlist casi nunca manda canBeCancelled.
      canCancel: isWaitlist ? true : Boolean(raw.canBeCancelled || raw.canBeCancelledWithoutCredit),
      cancelableUntil: isWaitlist ? undefined : (
        raw.canBeCancelled && raw.cancelation_dead_line == null
          ? undefined
          : raw.cancelation_without_credit_dead_line ?? raw.cancelation_dead_line ?? undefined
      ),
      refundableUntil: isWaitlist ? undefined : (raw.cancelation_dead_line ?? undefined),
      cancellationWithoutCredit: !isWaitlist && !raw.canBeCancelled && raw.canBeCancelledWithoutCredit === true,
    };
  }

  function unwrap<T>(response: PaginatedResponse<T>): T[] {
    return Array.isArray(response) ? response : response.data;
  }

  /** reservation-future/past: objeto unico, array de grupos, o paginado. */
  function unwrapReservationGroups(response: unknown): RawReservationGroup[] {
    if (Array.isArray(response)) {
      if (response.length === 0) return [];
      const first = response[0];
      if (first && typeof first === "object") {
        const row = first as Record<string, unknown>;
        if ("reservations" in row || "waitlists" in row || "waitlist" in row) {
          return response.map((group) => normalizeReservationGroup(group));
        }
        if ("meeting_start" in row || "waitlist_number" in row || "is_waitlist" in row) {
          return splitFlatReservations(response as RawReservation[]);
        }
      }
      return response as RawReservationGroup[];
    }
    if (response && typeof response === "object") {
      const obj = response as Record<string, unknown>;
      if (Array.isArray(obj.data)) return unwrapReservationGroups(obj.data);
      if ("reservations" in obj || "waitlists" in obj || "waitlist" in obj) {
        return [normalizeReservationGroup(obj)];
      }
    }
    return [];
  }

  function normalizeReservationGroup(group: unknown): RawReservationGroup {
    const row = group && typeof group === "object" ? (group as Record<string, unknown>) : {};
    return {
      reservations: asItemList<RawReservation>(row.reservations),
      waitlists: asItemList<RawReservation>(row.waitlists ?? row.waitlist ?? row.waiting_lists),
    };
  }

  function splitFlatReservations(items: RawReservation[]): RawReservationGroup[] {
    return [
      {
        reservations: items.filter((item) => !itemIsWaitlist(item)),
        waitlists: items.filter((item) => itemIsWaitlist(item)),
      },
    ];
  }

  /** Laravel: `{ data, current_page, last_page }` o `meta.current_page`. */
  function laravelPageMeta(response: unknown): { page: number; lastPage: number } | null {
    if (!response || typeof response !== "object" || Array.isArray(response)) return null;
    const obj = response as Record<string, unknown>;
    const meta = obj.meta && typeof obj.meta === "object" && !Array.isArray(obj.meta)
      ? (obj.meta as Record<string, unknown>)
      : obj;
    const page = Number(meta.current_page ?? obj.current_page);
    const lastPage = Number(meta.last_page ?? obj.last_page);
    if (!Number.isFinite(page) || !Number.isFinite(lastPage) || lastPage < 1) return null;
    return { page, lastPage };
  }

  /**
   * El catálogo de Buq.partners pagina (15 por página, id desc). Sin esto, los
   * combos/membresías/productos que caen en la página 2+ "ya no están disponibles".
   * Pide per_page alto y recorre todas las páginas hasta last_page (tope de seguridad).
   * Si la respuesta no trae meta de paginación (array plano), termina en la primera.
   */
  const CATALOG_PER_PAGE = 100;
  const CATALOG_MAX_PAGES = 50;
  async function apiGetAllPages<T>(
    path: string,
    params: Record<string, string | number | boolean | undefined> = {},
  ): Promise<T[]> {
    const acc: T[] = [];
    for (let page = 1; page <= CATALOG_MAX_PAGES; page += 1) {
      const response = await apiGet<PaginatedResponse<T>>(path, { ...params, per_page: CATALOG_PER_PAGE, page });
      const items = unwrap(response);
      acc.push(...items);
      const meta = laravelPageMeta(response);
      if (!meta || page >= meta.lastPage || items.length === 0) break;
    }
    return acc;
  }

  function reservationsFromResponse(response: unknown, brandSlug: string): UserReservation[] {
    return unwrapReservationGroups(response).flatMap((group) => [
      ...asItemList<RawReservation>(group.reservations).map((raw) =>
        normalizeReservation(raw, brandSlug, itemIsWaitlist(raw)),
      ),
      ...asItemList<RawReservation>(group.waitlists).map((raw) =>
        normalizeReservation(raw, brandSlug, true),
      ),
    ]);
  }

  function normalizeMeeting(raw: RawMeeting, brandSlug: string, location?: Location): Meeting {
    const available =
      typeof raw.available === "number"
        ? raw.available
        : typeof raw.available === "string" && raw.available.trim() !== ""
          ? Number(raw.available)
          : undefined;
    const waitlistAvailable = readWaitlistAvailable(raw);
    const description = typeof raw.description === "string" ? raw.description.replace(/\s+/g, " ").trim() : "";
    return {
      id: raw.id,
      name: raw.service?.name ?? raw.type ?? "Clase",
      startsAt: raw.start ?? raw.start_date ?? "",
      timezone: raw.timezone,
      endsAt: raw.end ?? raw.end_date,
      description: description || undefined,
      brandSlug,
      service: raw.service,
      serviceId: raw.service?.id,
      serviceName: raw.service?.name,
      staff: raw.staff
        ? {
            id: raw.staff.id,
            name: raw.staff.name,
            lastname: raw.staff.lastname,
            job: raw.staff.job ?? undefined,
            apodo: raw.staff.apodo ?? undefined,
            bio: raw.staff.description ?? raw.staff.job,
            photoUrl: raw.staff.picture_web || raw.staff.picture || raw.staff.pic || undefined,
          }
        : undefined,
      staffId: raw.staff?.id,
      staffName: staffLabel(raw.staff),
      location,
      locationSlug: location?.slug,
      available: typeof available === "number" && Number.isFinite(available) ? available : undefined,
      capacity: raw.capacity,
      isReserved: Boolean(raw.is_reserved),
      passed: raw.passed,
      hasSeatMap: readHasSeatMap(raw),
      waitlistAvailable,
      availability: availabilityFromCapacity({
        available: typeof available === "number" && Number.isFinite(available) ? available : undefined,
        is_reserved: raw.is_reserved,
        waitlistAvailable,
      }),
    };
  }

  function checkoutCurrency(raw: RawBrand["currency"]): CheckoutConfig["currency"] | undefined {
    // A symbol alone cannot identify the studio's currency.
    if (raw && typeof raw === "object") {
      const code = raw.code3 ?? raw.code ?? raw.iso;
      if (typeof code !== "string" || !code.trim()) return undefined;
    }
    const currency = resolveMoneyCurrency(raw);
    if (!currency || !/^[A-Z]{3}$/.test(currency.code)) return undefined;
    const locale = typeof raw === "object" ? raw?.locale : undefined;
    return locale ? { ...currency, locale } : currency;
  }

  function normalizeBrand(raw: RawBrand): Brand {
    if (raw.time_zone) brandTimeZoneBySlug.set(raw.slug, raw.time_zone);
    return {
      id: raw.id,
      name: raw.name,
      slug: raw.slug,
      logoUrl: raw.pic || raw.logo || raw.picture || undefined,
      timeZone: raw.time_zone ?? undefined,
      termsConditionsLink: raw.terms_conditions_link ?? null,
      gafapayBrandId: raw.gafapay_brand_id ?? null,
      gafapayClientId:
        config.safeTestMode || raw.gafapay_client_id == null ? null : String(raw.gafapay_client_id),
      gafapayClientSecret: config.safeTestMode ? null : (raw.gafapay_client_secret ?? null),
      currency: resolveMoneyCurrency(raw.currency) ?? undefined,
      storeCreditCurrency: checkoutCurrency(raw.currency) ?? null,
    };
  }

  function moneyNumber(value: number | string | null | undefined): number | undefined {
    if (value == null || value === "") return undefined;
    const n = typeof value === "number" ? value : Number(String(value).replace(/,/g, ""));
    return Number.isFinite(n) ? n : undefined;
  }

  function formatCatalogPrice(amount: number | undefined, currencyRaw: unknown): string | undefined {
    return formatCatalogAmount(amount, currencyRaw);
  }

  function normalizeCatalogItem(
    raw: RawCatalogItem,
    type: "combo" | "membership" | "product",
    options?: CatalogListOptions,
  ): CatalogItem | null {
    // hide_in_front: no se lista en el catálogo. Solo un link directo
    // (`?paquete=`) lo pide con includeHidden: es un link privado.
    if (raw.hide_in_front && !options?.includeHidden) return null;
    const price = moneyNumber(raw.price);
    const priceFinal = moneyNumber(raw.price_final) ?? price;
    const money = resolveMoneyCurrency(raw.currency);
    const currency = money?.code;
    return {
      id: raw.id,
      name: raw.name,
      description: raw.short_description || raw.description || undefined,
      price,
      priceFinal,
      priceLabel: formatCatalogPrice(priceFinal, raw.currency ?? money),
      compareAtPriceLabel:
        raw.has_discount && price != null && priceFinal != null && price > priceFinal
          ? formatCatalogPrice(price, raw.currency ?? money)
          : undefined,
      currency,
      type,
      expirationDays: raw.expiration_days ?? undefined,
      hasDiscount: Boolean(raw.has_discount),
      credits: raw.credits ?? undefined,
      subscribable: Boolean(raw.subscribable),
      reservationsMax: purchaseAmountCap({ raw: raw as unknown as Record<string, unknown> }),
      ctaLabel: "Agregar",
      // El JSON íntegro: v1 manda el combo entero en el cart de
      // `/reservate` y gafa.fit puede leer claves que no normalizamos.
      raw: { ...(raw as Record<string, unknown>) },
    };
  }

  function readFancyBlock(doc: Document, name: string): string | null {
    return doc.querySelector(`.CreateReservationFancy--${name}`)?.textContent?.trim() || null;
  }

  function parseJsonBlock<T>(raw: string | null): T | null {
    if (!raw) return null;
    const candidates = [raw, raw.replace(/&quot;/g, '"').replace(/&amp;/g, "&").replace(/&#039;/g, "'")];
    for (const candidate of candidates) {
      try {
        return JSON.parse(candidate) as T;
      } catch {
        // siguiente candidato
      }
    }
    return null;
  }

  async function apiGetUrl<T>(absoluteOrPath: string, params?: Record<string, string | number | boolean | undefined>): Promise<T> {
    const url = absoluteOrPath.startsWith("http")
      ? new URL(absoluteOrPath)
      : new URL(`${baseUrl}/api${absoluteOrPath}`);
    Object.entries(params ?? {}).forEach(([key, value]) => {
      if (value !== undefined) url.searchParams.set(key, String(value));
    });
    const href = url.toString();
    const response = await request(href, { headers: authHeaders() });
    if (!response.ok) throw await parseErrorBody(response, "GET", href);
    return readJsonSafe(response);
  }

  async function apiPostFormUrl<T>(
    absoluteOrPath: string,
    body: Record<string, unknown>,
  ): Promise<T> {
    const url = absoluteOrPath.startsWith("http") ? absoluteOrPath : `${baseUrl}${absoluteOrPath}`;
    const form = toFormBody(body);
    const response = await request(url, {
      method: "POST",
      headers: {
        ...authHeaders(),
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: form,
    });
    if (!response.ok) throw await parseErrorBody(response, "POST", url);
    if (response.status === 204) return undefined as T;
    return readJsonSafe(response);
  }

  /**
   * Sin sesión: catálogo público. Con sesión: `userPosibilities`, el mismo
   * listado que el theme v1 (`GetBrandComboListforUser` /
   * `GetBrandMembershipListForUser`). Ahí Buq aplica mínimo/máximo de compras
   * y categoría. La ruta pública no autentica, así que un Bearer ahí no filtra.
   */
  async function listPurchaseCatalog(
    brandSlug: string,
    kind: "combo" | "membership",
    options?: CatalogListOptions,
  ): Promise<CatalogItem[]> {
    const type = kind === "combo" ? "combo" : "membership";
    const publicPath = kind === "combo" ? `/brand/${brandSlug}/combos` : `/brand/${brandSlug}/membership`;
    const authedPath =
      kind === "combo"
        ? `/brand/${brandSlug}/combos/userPosibilities`
        : `/brand/${brandSlug}/membership/userPosibilities`;

    const load = async (path: string) => {
      const items = await apiGetAllPages<RawCatalogItem>(path, { only_actives: true });
      return items
        .map((item) => normalizeCatalogItem(item, type, options))
        .filter((item): item is CatalogItem => Boolean(item));
    };

    if (!syncTokenFromStorage()) return load(publicPath);
    try {
      return await load(authedPath);
    } catch (error) {
      if (error instanceof GafaApiError && error.status === 401) return load(publicPath);
      throw error;
    }
  }

  function wrapHubRatingError(error: unknown): GafaApiError {
    if (error instanceof GafaApiError) return error;
    const status = Number((error as { status?: number })?.status ?? 0);
    const message = error instanceof Error ? error.message : "No pudimos guardar tu calificación. Inténtalo de nuevo.";
    return new GafaApiError(message, status);
  }

  const httpClient: GafaClient = {
    async listBrands() {
      const response = await apiGet<PaginatedResponse<RawBrand>>("/brand");
      return unwrap(response).map(normalizeBrand);
    },

    async listLocations(brandSlug) {
      if (!brandSlug) return [];
      // Igual que el theme legacy: sin only_actives salen sedes de prueba e inactivas.
      const response = await apiGet<PaginatedResponse<RawLocation>>(`/brand/${brandSlug}/location`, {
        only_actives: true,
      });
      const locations = unwrap(response).map((location) => ({
        id: location.id,
        name: location.name,
        slug: location.slug,
        calendarDays: location.calendar_days,
        brandSlug,
      }));
      locations.forEach((location) => locationById.set(location.id, location));
      return locations;
    },

    async listStaff(brandSlug) {
      if (!brandSlug) return [];
      const response = await apiGet<PaginatedResponse<RawStaffCatalog>>(`/brand/${brandSlug}/staff`);
      return unwrap(response).map((staff) => ({
        id: staff.id,
        name: staff.name,
        lastname: staff.lastname,
        job: staff.job ?? undefined,
        apodo: staff.apodo ?? undefined,
        bio: staff.description ?? staff.job,
        photoUrl: staff.picture_web || staff.picture || staff.pic || undefined,
      }));
    },

    async listServices(brandSlug) {
      if (!brandSlug) return [];
      const response = await apiGet<PaginatedResponse<Service>>(`/brand/${brandSlug}/service`);
      return unwrap(response);
    },

    async listCombos(brandSlug, options) {
      return listPurchaseCatalog(brandSlug, "combo", options);
    },

    async listMemberships(brandSlug, options) {
      return listPurchaseCatalog(brandSlug, "membership", options);
    },

    async listProducts(brandSlug, options) {
      if (!brandSlug) return [];
      // Algunas compañías exponen /product, otras /products; si no es público
      // (404) el checkout sigue con productsSelection del create-form-template.
      for (const path of [`/brand/${brandSlug}/product`, `/brand/${brandSlug}/products`]) {
        try {
          const items = await apiGetAllPages<RawCatalogItem>(path, { only_actives: true });
          return items
            .map((item) => normalizeCatalogItem(item, "product", options))
            .filter((item): item is CatalogItem => Boolean(item));
        } catch {
          // siguiente ruta — 404 si el endpoint no es público en esa compañía
        }
      }
      return [];
    },

    async listMeetings(filters: MeetingFilters = {}) {
      if (!filters.locationId) return [];

      const locationId = Number(filters.locationId);
      const location = locationById.get(locationId);
      const brandSlug = location?.brandSlug;

      if (!brandSlug) {
        throw new Error(
          `No se conoce la marca de la ubicacion ${locationId}. Llama listLocations(brandSlug) antes de listMeetings.`,
        );
      }

      const start = filters.from ?? filters.startDate ?? new Date().toISOString().slice(0, 10);
      const defaultEnd = new Date(start);
      defaultEnd.setDate(defaultEnd.getDate() + 14);
      const end = filters.to ?? filters.endDate ?? defaultEnd.toISOString().slice(0, 10);

      const raw = await apiGet<RawMeeting[]>(`/brand/${brandSlug}/location/${locationId}/meetings`, {
        start,
        end,
        only_actives: true,
        reducePopulation: true,
      });

      return raw
        .filter((meeting) => (filters.serviceId ? meeting.service?.id === Number(filters.serviceId) : true))
        .filter((meeting) => (filters.staffId ? meeting.staff?.id === Number(filters.staffId) : true))
        .map((meeting) => normalizeMeeting(meeting, brandSlug, location));
    },

    /**
     * La API no expone una clase suelta por id: solo el listado por sede. Se
     * recorren las sedes candidatas dentro de su ventana publicada
     * (`calendar_days`) hasta encontrarla, que es donde el calendario podria
     * mostrarla de todos modos.
     */
    async getMeeting(payload: MeetingLookup): Promise<Meeting | null> {
      const meetingId = Number(payload.meetingId);
      if (!Number.isFinite(meetingId)) return null;

      const brandSlugs = payload.brandSlug
        ? [payload.brandSlug]
        : (await httpClient.listBrands()).map((brand) => brand.slug);

      for (const brandSlug of brandSlugs) {
        const locations = await httpClient.listLocations(brandSlug);
        const candidates = payload.locationSlug
          ? locations.filter((location) => location.slug === payload.locationSlug)
          : payload.locationId != null
            ? locations.filter((location) => location.id === Number(payload.locationId))
            : locations;

        for (const location of candidates) {
          const from = new Date();
          const to = new Date(from);
          to.setDate(to.getDate() + (location.calendarDays ?? 14));

          const meetings = await httpClient.listMeetings({
            locationId: location.id,
            from: from.toISOString().slice(0, 10),
            to: to.toISOString().slice(0, 10),
          });

          const found = meetings.find((meeting) => Number(meeting.id) === meetingId);
          if (found) return found;
        }
      }

      return null;
    },

    async getProfile(): Promise<UserProfile | null> {
      // Captura el Bearer con el que ESTE request va a hablarle a /me. Si mientras
      // tanto hay un login nuevo, un 401 viejo en vuelo NO debe borrar el token
      // recien guardado (era exactamente el bug de "mapa ok → siguiente clic
      // pide login otra vez").
      const usedToken = syncTokenFromStorage();
      if (!usedToken) return null;

      try {
        const raw = await apiGet<RawUserProfile>("/me");
        const profile = normalizeProfile(raw);

        // El wallet a veces no viene en /me; el legacy lo pide aparte.
        if (profile.storeCreditTotal == null) {
          try {
            const store = await apiGet<{ store_credit?: string | number } | string | number>("/me/store-credit");
            const value =
              typeof store === "object" && store && "store_credit" in store
                ? store.store_credit
                : store;
            if (value != null && value !== "") profile.storeCreditTotal = String(value);
          } catch {
            // sin wallet; no es critico
          }
        }

        return profile;
      } catch (error) {
        if (error instanceof GafaApiError && error.status === 401) {
          if (readStoredToken() === usedToken) {
            token = null;
            clearStoredToken();
          }
          return null;
        }
        throw error;
      }
    },

    async listRegistrationFields(brandSlug) {
      if (!brandSlug) return [];

      // El "1" es el catalogo de textos especiales; el legacy lo tiene igual de
      // hardcodeado (GafaThemeSDK.renderLoginRegister).
      const raw = await apiGet<RawCustomFieldGroup[]>(`/special-text/form/1/${brandSlug}`, {
        section: "register",
      });

      return (Array.isArray(raw) ? raw : []).map((group) => ({
        id: group.id,
        name: group.name,
        description: group.description,
        fields: (group.active_fields ?? []).map((field) => ({
          id: field.id,
          name: field.name,
          type: field.type,
          required: Boolean(field.validation && field.validation.includes("required")),
          helpText: field.help_text,
          defaultValue: field.default_value,
          options: (field.catalog_field_options ?? []).map((option) => ({ id: option.id, name: option.name })),
        })),
      }));
    },

    async listUserCredits(brandSlug) {
      if (!token || !brandSlug) return [];
      const response = await apiGet<PaginatedResponse<RawUserCredit>>(`/me/brand/${brandSlug}/credits`, {
        per_page: 100,
      });
      return unwrap(response)
        .filter((raw) => (Number(raw.total) || 0) > 0)
        .map((raw, index) => mapUserCredit(raw, index))
        .sort((a, b) => (a.expiresAt ?? "").localeCompare(b.expiresAt ?? ""));
    },

    async listUserMemberships(brandSlug) {
      if (!token || !brandSlug) return [];
      const acc: UserMembership[] = [];
      for (let page = 1; page <= 20; page += 1) {
        const response = await apiGet<PaginatedResponse<RawUserMembership>>(`/me/brand/${brandSlug}/memberships`, {
          per_page: 50,
          page,
        });
        acc.push(
          ...unwrap(response).map((raw) => ({
            id: raw.id,
            name: raw.membership?.name ?? "Membresía",
            membershipId: readNumericId(raw.memberships_id) ?? readNumericId(raw.membership?.id) ?? undefined,
            startedAt: raw.created_at,
            expiresAt: raw.expiration_date,
            brandSlug,
            autoRenews: readAutoRenews(raw.auto_renews),
            nextPayment: readNextPayment(raw.next_payment),
            card: readMembershipCard(raw.card),
            renewalStatus: readRenewalStatus(raw.renewal_status),
            canCancelRenewal: readCanCancelRenewal(raw.can_cancel_renewal),
          })),
        );
        const meta = laravelPageMeta(response);
        if (!meta || page >= meta.lastPage) break;
      }
      return acc;
    },

    async cancelMembershipRenewal({ brandSlug, membershipId }) {
      const raw = unwrapData<RawCancelRenewalResult>(
        await apiPost<unknown>(
          `/api/me/brand/${encodeURIComponent(brandSlug)}/memberships/${encodeURIComponent(String(membershipId))}/cancel-renewal`,
          {},
        ),
      );
      const expiration = typeof raw?.expiration_date === "string" ? raw.expiration_date.trim() : "";
      return {
        renewalStatus: readRenewalStatus(raw?.renewal_status) ?? "unknown",
        canCancelRenewal: readCanCancelRenewal(raw?.can_cancel_renewal) ?? false,
        autoRenews: readAutoRenews(raw?.auto_renews),
        nextPayment: readNextPayment(raw?.next_payment) ?? null,
        expirationDate: expiration || undefined,
      };
    },

    async startMembershipCardChange({ brandSlug, membershipId }) {
      const raw = unwrapData<RawCardChangeForm>(
        await apiPost<unknown>(`/api/me/brand/${brandSlug}/memberships/${membershipId}/card-change`, {}),
      );
      const publishableKey = raw?.publishable_key?.trim();
      const clientSecret = raw?.client_secret?.trim();
      const setupIntentId = raw?.setup_intent_id?.trim();
      if (!publishableKey || !clientSecret || !setupIntentId || !/^seti_/.test(setupIntentId)) {
        throw new Error("Respuesta de cambio de tarjeta incompleta.");
      }
      return {
        publishableKey,
        stripeAccount: raw?.stripe_account?.trim() || undefined,
        clientSecret,
        setupIntentId,
      };
    },

    async confirmMembershipCardChange({ brandSlug, membershipId, setupIntentId }) {
      const raw = unwrapData<RawCardChangeResult>(
        await apiPost<unknown>(`/api/me/brand/${brandSlug}/memberships/${membershipId}/card-change/confirm`, {
          setup_intent_id: setupIntentId,
        }),
      );
      const card = readMembershipCard(raw?.card);
      return {
        cardBrand: card?.brand,
        last4: card?.last4,
      };
    },

    async listUserReservations(brandSlug, when = "future") {
      if (!token || !brandSlug) return [];

      const path = when === "past" ? "reservation-past" : "reservation-future";
      if (when !== "past") {
        const response = await apiGet<unknown>(`/me/brand/${brandSlug}/${path}`, {
          reducePopulation: true,
        });
        return reservationsFromResponse(response, brandSlug).sort((a, b) =>
          (a.startsAt || "").localeCompare(b.startsAt || ""),
        );
      }

      // Historial: si Laravel pagina, hay que recorrer; si no, un solo GET basta.
      const acc: UserReservation[] = [];
      for (let page = 1; page <= 20; page += 1) {
        const response = await apiGet<unknown>(`/me/brand/${brandSlug}/${path}`, {
          reducePopulation: true,
          per_page: 50,
          page,
        });
        acc.push(...reservationsFromResponse(response, brandSlug));
        const meta = laravelPageMeta(response);
        if (!meta || page >= meta.lastPage) break;
      }
      return acc.sort((a, b) => (a.startsAt || "").localeCompare(b.startsAt || ""));
    },

    async listUserPurchases(brandSlug) {
      if (!token || !brandSlug) return [];
      const acc: UserPurchase[] = [];
      for (let page = 1; page <= 20; page += 1) {
        const response = await apiGet<PaginatedResponse<RawPurchase>>(`/me/brand/${brandSlug}/purchases`, {
          reducePopulation: true,
          per_page: 50,
          page,
        });
        acc.push(
          ...unwrap(response).map((raw) => {
            const status =
              typeof raw.status === "string"
                ? raw.status
                : raw.status && typeof raw.status === "object"
                  ? raw.status.name
                  : undefined;
            const items = (raw.items ?? []).map((item) => ({
              id: readNumericId(item.item_id) ?? readNumericId(item.items_id) ?? undefined,
              name: item.item_name,
              type: item.item_type ?? item.type,
              productType: item.product_type,
              membershipId: readNumericId(item.memberships_id) ?? undefined,
            }));
            const first = items[0];
            return {
              id: raw.id,
              name: first?.name ?? "Compra",
              total: raw.total,
              currencyPrefix: raw.currency?.prefijo,
              createdAt: raw.created_at,
              locationName: locationLabel(raw.location),
              status,
              paymentType: raw.payment_type ?? raw.paymentType ?? undefined,
              itemType: first?.type ?? first?.productType,
              itemId: first?.membershipId ?? first?.id,
              items,
            };
          }),
        );
        const meta = laravelPageMeta(response);
        if (!meta || page >= meta.lastPage) break;
      }
      return acc;
    },

    async getReservationRating(brandSlug, reservationId): Promise<ClassRating | null> {
      const usedToken = syncTokenFromStorage();
      if (!usedToken || !brandSlug) return null;
      if (config.safeTestMode) {
        assertSafeTestRequest("GET", `${config.hubUrl || "https://hub.buq.partners"}/v1/ratings/mine`);
      }
      try {
        return await fetchHubReservationRating({
          hubUrl: config.hubUrl,
          companyId: config.companyId,
          token: usedToken,
          reservationId: Number(reservationId),
        });
      } catch (error) {
        const status = (error as { status?: number }).status;
        if (status === 404) return null;
        throw wrapHubRatingError(error);
      }
    },

    async submitReservationRating(payload: SubmitClassRatingPayload): Promise<ClassRating> {
      const usedToken = syncTokenFromStorage();
      if (!usedToken) throw new GafaApiError("Inicia sesión para calificar.", 401);
      if (config.safeTestMode) {
        assertSafeTestRequest("POST", `${config.hubUrl || "https://hub.buq.partners"}/v1/ratings`);
      }
      try {
        return await submitHubReservationRating({
          hubUrl: config.hubUrl,
          payload: {
            companyId: config.companyId,
            token: usedToken,
            brandSlug: payload.brandSlug,
            reservationId: payload.reservationId,
            classStars: payload.classStars,
            staffStars: payload.staffStars,
            comment: payload.comment,
          },
        });
      } catch (error) {
        throw wrapHubRatingError(error);
      }
    },

    async cancelReservation(brandSlug, reservationId) {
      await apiPost(`/api/me/brand/${brandSlug}/reservation-future/${reservationId}/cancel`, {});
    },

    async cancelWaitlist(brandSlug, waitlistId) {
      await apiPost(`/api/me/brand/${brandSlug}/waitlist/remove/${waitlistId}`, {});
    },

    async getUserActivityTotals(): Promise<UserActivityTotals> {
      if (!token) {
        return {
          reservedCount: 0,
          attendedCount: 0,
          noShowCount: 0,
          cancelledCount: 0,
          attendedMinutes: 0,
          favoriteStaff: [],
          favoriteSchedules: [],
        };
      }

      const raw = await apiGet<RawUserTotals | null>("/me/totals", { only_totals: true });
      if (!raw || typeof raw !== "object") {
        return {
          reservedCount: 0,
          attendedCount: 0,
          noShowCount: 0,
          cancelledCount: 0,
          attendedMinutes: 0,
          favoriteStaff: [],
          favoriteSchedules: [],
        };
      }

      const staff = parseTotalsFavorites(raw.favorite_staff, "staff");
      const schedules = parseTotalsFavorites(raw.favorite_time ?? raw.favorite_schedules, "schedule");

      return {
        reservedCount: Number(raw.reservations_without_cancelled_count ?? 0) || 0,
        attendedCount: Number(raw.attended_count ?? 0) || 0,
        noShowCount: Number(raw.no_show_count ?? 0) || 0,
        cancelledCount: Number(raw.reservations_cancelled_count ?? raw.cancelled_count ?? 0) || 0,
        attendedMinutes: Number(raw.time_sum ?? raw.attended_minutes ?? 0) || 0,
        favoriteStaff: staff,
        favoriteSchedules: schedules,
      };
    },

    async updateProfile(payload: UpdateProfilePayload): Promise<UserProfile> {
      const body: Record<string, string> = {};
      if (payload.firstName != null) body.first_name = payload.firstName;
      if (payload.lastName != null) body.last_name = payload.lastName;
      if (payload.email != null) body.email = payload.email;
      if (payload.birthDate != null) body.birth_date = payload.birthDate;
      if (payload.gender != null) body.gender = payload.gender;
      if (payload.phone != null) body.phone = payload.phone;
      if (payload.address != null) body.address = payload.address;
      if (payload.externalNumber != null) body.external_number = payload.externalNumber;
      if (payload.internalNumber != null) body.internal_number = payload.internalNumber;
      if (payload.postalCode != null) body.postal_code = payload.postalCode;
      if (payload.municipality != null) body.municipality = payload.municipality;
      if (payload.city != null) body.city = payload.city;
      if (payload.password) {
        body.password = payload.password;
        body.password_confirmation = payload.passwordConfirmation ?? payload.password;
      }
      // Mismo encoding que el registro (`custom_fields[grupo][0][campo][0]`):
      // solo se mandan los que el socio toco, para no borrar lo que ya tenia.
      Object.assign(body, encodeCustomFields(payload.customFields));

      const raw = await apiPost<RawUserProfile>("/api/me", body);
      // Algunos backends no regresan el perfil completo en PutMe: reconsultamos.
      try {
        const fresh = await apiGet<RawUserProfile>("/me");
        return normalizeProfile({ ...raw, ...fresh });
      } catch {
        return normalizeProfile(raw);
      }
    },

    /**
     * El backend no expone el mapa de salon como JSON: vive dentro del HTML del
     * create-form-template (el mismo que alimenta al fancy legacy). Aqui se pide
     * ese HTML y se parsean sus bloques ocultos (meeting con mapa+ocupados,
     * creditos validos, perfil) para poder pintar un flujo 100% nativo.
     */
    async getReservationContext(payload: ReservationCheckoutPayload): Promise<ReservationContext> {
      if (!token) throw new Error("Necesitas iniciar sesion para reservar.");

      const me = await apiGet<{ id: number }>("/me");
      const userProfileId = me.id;

      const url = new URL(
        `${baseUrl}/api/brand/${payload.brandSlug}/location/${payload.locationSlug}/reservation/create-form-template`,
      );
      url.searchParams.set("meetings_id", String(payload.meetingId));
      url.searchParams.set("users_id", String(userProfileId));

      const href = url.toString();
      const response = await request(href, { headers: authHeaders() });
      if (!response.ok) {
        throw await parseErrorBody(response, "GET", href);
      }
      const htmlText = await response.text();

      const doc = new DOMParser().parseFromString(htmlText, "text/html");
      const readBlock = (name: string): string | null =>
        doc.querySelector(`.CreateReservationFancy--${name}`)?.textContent?.trim() || null;

      const errorList = doc.querySelector("#CreateReservationFancyTemplate--errors ul");
      const meetingRaw = readBlock("meeting");
      if (!meetingRaw) {
        const serverError = errorList?.textContent?.trim();
        throw new ReservationFormUnavailableError(
          serverError || "El servidor no devolvio la informacion de la reserva.",
        );
      }

      const meetingData = JSON.parse(meetingRaw) as {
        id: number;
        map?: {
          id: number;
          name: string;
          rows: number;
          columns: number;
          capacity: number;
          objects?: Array<{
            id: number;
            position_row: number;
            position_column: number;
            width: number;
            height: number;
            position_text?: string | null;
            is_blocked?: boolean;
            positions?: {
              type?: string;
              image?: string | null;
              image_disabled?: string | null;
              image_selected?: string | null;
            };
          }>;
        } | null;
        reservation?: Array<{ maps_objects_id: number }>;
        is_valid_for_waitlist?: boolean;
      };

      const occupied = new Set((meetingData.reservation ?? []).map((r) => r.maps_objects_id));

      let seatMap: SeatMap | null = null;
      if (meetingData.map && Array.isArray(meetingData.map.objects) && meetingData.map.objects.length > 0) {
        const objects: SeatMapObject[] = meetingData.map.objects.map((obj) => ({
          id: obj.id,
          row: obj.position_row,
          column: obj.position_column,
          width: obj.width || 1,
          height: obj.height || 1,
          label: obj.position_text ?? "",
          type: obj.positions?.type ?? "public",
          isBlocked: Boolean(obj.is_blocked),
          isOccupied: occupied.has(obj.id),
          image: obj.positions?.image ?? null,
          imageDisabled: obj.positions?.image_disabled ?? null,
          imageSelected: obj.positions?.image_selected ?? null,
        }));
        seatMap = {
          id: meetingData.map.id,
          name: meetingData.map.name,
          rows: meetingData.map.rows,
          columns: meetingData.map.columns,
          capacity: meetingData.map.capacity,
          objects,
        };
      }

      // Paquetes con credito + membresias que aplican a este meeting. El id de
      // cada opcion replica el formato que el fancy manda en selected_credit:
      // credits--{id}--{exp} / memberships--{id}--{exp}.
      const paymentOptions: ReservationPaymentOption[] = [];

      const creditsRaw = readBlock("user_ValidCredits");
      if (creditsRaw) {
        try {
          const parsed = JSON.parse(creditsRaw) as Array<{
            credits_id: number;
            total: number;
            expiration_date?: string;
            purchase_items_id?: number;
            credit?: { id: number; name: string };
            purchase_item?: { item_name?: string | null; buyed?: { name?: string | null } | null } | null;
          }>;
          const entries = Array.isArray(parsed) ? parsed.filter((c) => typeof c.total !== "number" || c.total > 0) : [];

          // El template NO trae el nombre del paquete comprado, solo el tipo de
          // credito interno ("CDMXnew"). El nombre real ("5 Clases") vive en
          // /me/credits; se cruza por purchase_items_id.
          const packageNameByPurchaseItem = new Map<number, string>();
          if (entries.some((c) => !c.purchase_item?.item_name && c.purchase_items_id)) {
            try {
              const response = await apiGet<PaginatedResponse<RawUserCredit>>(
                `/me/brand/${payload.brandSlug}/credits`,
                { per_page: 100 },
              );
              for (const raw of unwrap(response)) {
                const itemId = raw.purchase_items_id ?? raw.purchase_item?.id;
                const itemName = raw.purchase_item?.item_name;
                if (itemId && itemName) packageNameByPurchaseItem.set(itemId, itemName);
              }
            } catch {
              // sin nombres de paquete; se cae al nombre del credito
            }
          }

          for (const c of entries) {
            const expiration = (c.expiration_date ?? "").slice(0, 10);
            // Lo que el usuario compro (paquete) por delante; el tipo de credito
            // interno solo como respaldo.
            const packageName =
              c.purchase_item?.buyed?.name ||
              c.purchase_item?.item_name ||
              (c.purchase_items_id ? packageNameByPurchaseItem.get(c.purchase_items_id) : undefined) ||
              c.credit?.name ||
              "Paquete";
            paymentOptions.push({
              id: `credits--${c.credits_id}--${expiration}`,
              kind: "credit",
              name: packageName,
              creditName: c.credit?.name,
              remaining: c.total,
              expiresAt: c.expiration_date,
            });
          }
        } catch {
          // sin opciones de credito
        }
      }

      const membershipsRaw = readBlock("user_ValidMembership");
      if (membershipsRaw) {
        try {
          const parsed = JSON.parse(membershipsRaw) as Array<{
            id: number;
            expiration_date?: string;
            membership?: { name?: string };
          }>;
          for (const m of Array.isArray(parsed) ? parsed : []) {
            const expiration = (m.expiration_date ?? "").slice(0, 10);
            paymentOptions.push({
              id: `memberships--${m.id}--${expiration}`,
              kind: "membership",
              name: m.membership?.name ?? "Membresía",
              expiresAt: m.expiration_date,
            });
          }
        } catch {
          // sin membresias
        }
      }

      // Igual que el fancy: lo que expira antes, primero.
      paymentOptions.sort((a, b) => (a.expiresAt ?? "").localeCompare(b.expiresAt ?? ""));

      return {
        meetingId: meetingData.id,
        brandSlug: payload.brandSlug,
        locationSlug: payload.locationSlug,
        userProfileId,
        seatMap,
        paymentOptions,
        waitlistAvailable: readWaitlistAvailable(meetingData) === true,
        simultaneousReservations: readSimultaneousReservations(readBlock("location")),
      };
    },

    /**
     * POST reservate: el mismo endpoint que usa el fancy, con el payload minimo
     * verificado contra produccion. El servidor elige el credito valido solo.
     */
    async createReservation(payload: CreateReservationPayload): Promise<CreateReservationResult> {
      const body: Record<string, string | number | boolean | undefined> = {
        users_id: payload.userProfileId,
        meetings_id: payload.meetingId,
        subscribe: false,
        set_payment: false,
        test: false,
      };
      const seatIds = resolveSeatObjectIds(payload);
      seatIds.forEach((id, index) => {
        body[`map_objectsSelected[${index}][id]`] = id;
      });
      if (payload.invitedData) {
        for (const [index, guest] of Object.entries(payload.invitedData)) {
          if (guest.name) body[`invited_data[${index}][name]`] = guest.name;
          if (guest.email) body[`invited_data[${index}][email]`] = guest.email;
        }
      }
      if (payload.selectedCredit) {
        body.selected_credit = payload.selectedCredit;
      }

      const result = await apiPost<{
        reservation?: Array<{ id: number; is_waitlist?: boolean; meeting_position?: number }>;
      }>(`/api/brand/${payload.brandSlug}/location/${payload.locationSlug}/reservation/reservate`, body);

      const first = result.reservation?.[0];
      if (!first) {
        throw new Error("El servidor no confirmo la reserva.");
      }

      return {
        reservationId: first.id,
        isWaitlist: Boolean(first.is_waitlist),
        seatLabel: first.meeting_position != null ? String(first.meeting_position) : undefined,
      };
    },

    async login(credentials: AuthCredentials) {
      if (!config.publicClientId || !config.clientSecret) {
        throw new Error("Falta publicClientId/clientSecret en la config del SDK para hacer login.");
      }

      const data = await apiPost<TokenResponse>("/oauth/token", {
        grant_type: "password",
        client_id: config.publicClientId,
        client_secret: config.clientSecret,
        username: credentials.email,
        password: credentials.password,
        scope: "*",
      });

      token = data.access_token;
      writeStoredToken(token);

      return { access_token: data.access_token };
    },

    logout() {
      token = null;
      clearStoredToken();
    },

    async register(payload: RegisterPayload) {
      // gafa.fit espera los campos especiales anidados por grupo y por campo, con
      // un indice de repeticion en medio (siempre 0 mientras no se usen grupos
      // repetibles). Se manda en notacion de corchetes porque el cuerpo es
      // form-urlencoded, no JSON.
      const customFields = encodeCustomFields(payload.customFields);

      // gafa.fit trata /api/register como un OAuth2 password-grant: exige
      // grant_type + client_id + client_secret + scope en el cuerpo (no solo en
      // headers) y el token de reCAPTCHA en AMBOS nombres. Sin esto responde 500.
      return apiPost<{ url?: string }>(`/api/register`, {
        ...customFields,
        grant_type: "password",
        client_id: config.publicClientId,
        client_secret: config.clientSecret,
        scope: "*",
        username: payload.email,
        password: payload.password,
        password_confirmation: payload.passwordConfirmation,
        first_name: payload.firstName,
        last_name: payload.lastName,
        birth_date: payload.birthDate,
        gender: payload.gender,
        tokenmovil: config.tokenMovil ?? "",
        g_recaptcha_response: payload.captchaToken,
        "g-recaptcha-response": payload.captchaToken,
        captcha_secret_key: config.captchaSecretKey || DEFAULT_CAPTCHA_SECRET_KEY,
        remote_addr: "",
      });
    },

    async requestPasswordReset(payload: PasswordResetRequestPayload) {
      await apiPost(`/api/password/email`, {
        email: payload.email,
        return_url: payload.returnUrl,
      });
    },

    async resetPassword(payload: PasswordResetPayload) {
      await apiPost(`/api/password/reset`, {
        email: payload.email,
        password: payload.password,
        password_confirmation: payload.passwordConfirmation,
        token: payload.token,
      });
    },

    async getCheckoutConfig(payload) {
      const brands = await httpClient.listBrands();
      const brand = brands.find((item) => item.slug === payload.brandSlug);
      const profile = await httpClient.getProfile();
      if (!profile) throw new Error("Inicia sesión para continuar con la compra.");

      const url = new URL(
        `${baseUrl}/api/brand/${payload.brandSlug}/location/${payload.locationSlug}/reservation/create-form-template`,
      );
      url.searchParams.set("users_id", String(profile.id));
      if (payload.meetingId != null) url.searchParams.set("meetings_id", String(payload.meetingId));
      // Sin esto el fancy de tienda no arma productsSelection (v1 manda
      // default_store_tab al abrir paquetes/membresías/productos).
      if (payload.meetingId == null) {
        url.searchParams.set("default_store_tab", payload.defaultStoreTab ?? "products");
      }

      const href = url.toString();
      const response = await request(href, { headers: authHeaders() });
      if (!response.ok) {
        throw await parseErrorBody(response, "GET", href);
      }
      const markup = await response.text();
      const doc = new DOMParser().parseFromString(markup, "text/html");

      type RawPaymentType = {
        id: number;
        name: string;
        slug: string;
        gafapay_id?: number | null;
        order?: number;
        pivot?: { front?: number | boolean | null; back?: number | boolean | null };
      };

      const paymentRaw = parseJsonBlock<RawPaymentType[]>(readFancyBlock(doc, "payment_types")) ?? [];
      const currencyRaw = parseJsonBlock<RawCheckoutCurrency | string>(readFancyBlock(doc, "currency"));

      // combosSelection / membershipSelection: SOLO lo que aplica a esta clase
      // (o el catalogo de la sede si no hay meeting). Es la misma fuente que
      // usa el fancy v1, asi que la compra siempre corresponde a la reserva.
      const combosRaw = parseJsonBlock<RawCatalogItem[]>(readFancyBlock(doc, "combosSelection")) ?? [];
      const membershipsRaw =
        parseJsonBlock<RawCatalogItem[]>(readFancyBlock(doc, "membershipSelection")) ?? [];
      const validCombos = combosRaw
        .map((item) => normalizeCatalogItem(item, "combo"))
        .filter((item): item is CatalogItem => Boolean(item));
      const validMemberships = membershipsRaw
        .map((item) => normalizeCatalogItem(item, "membership"))
        .filter((item): item is CatalogItem => Boolean(item));
      const productsRaw =
        parseJsonBlock<RawCatalogItem[]>(readFancyBlock(doc, "productsSelection")) ??
        parseJsonBlock<RawCatalogItem[]>(readFancyBlock(doc, "productSelection")) ??
        [];
      const validProducts = productsRaw
        .map((item) => normalizeCatalogItem(item, "product"))
        .filter((item): item is CatalogItem => Boolean(item));

      const userBlock = parseJsonBlock<{
        id?: number;
        users_id?: number;
        companies_id?: number;
        total_store_credit?: string | number | null;
      }>(readFancyBlock(doc, "user"));
      const locationBlock = parseJsonBlock<{ id?: number; companies_id?: number }>(
        readFancyBlock(doc, "location"),
      );
      const paymentMethods: FrontPaymentMethod[] = paymentRaw
        .filter((method) => method.pivot?.front === 1 || method.pivot?.front === true)
        .map((method) => ({
          id: method.id,
          name: method.name === "company.Paypal" ? "PayPal" : method.name,
          slug: method.slug,
          gafapayId: method.gafapay_id ?? null,
          order: method.order,
        }))
        .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));

      const urlReservation = readFancyBlock(doc, "urlReservation");
      const urlInitialPurchase = readFancyBlock(doc, "urlInitialPurchase");
      const urlInitialPurchaseStatus = readFancyBlock(doc, "urlInitialPurchaseStatus");
      const csrfToken = readFancyBlock(doc, "csrf");
      const urlCheckDiscountCode = readFancyBlock(doc, "urlCheckDiscountCode");
      const urlCheckGiftCode = readFancyBlock(doc, "urlCheckGiftCode");
      const urlGenerateGiftCode = readFancyBlock(doc, "urlGenerateCode");
      const canRedeem = readFancyBlock(doc, "canRedeemStoreCredit");

      if (!urlReservation) {
        throw new ReservationFormUnavailableError(
          "No encontramos la configuración de pago para esta sede.",
        );
      }

      const studioCurrency = checkoutCurrency(currencyRaw) ?? brand?.storeCreditCurrency;
      const rawCurrency = typeof currencyRaw === "object" ? currencyRaw : undefined;
      const checkoutConfig: CheckoutConfig = {
        brandSlug: payload.brandSlug,
        locationSlug: payload.locationSlug,
        meetingId: payload.meetingId != null ? Number(payload.meetingId) : undefined,
        currency: resolveMoneyCurrency(currencyRaw) ?? {
          prefix: rawCurrency?.prefijo ?? "$",
          suffix: rawCurrency?.sufijo ?? rawCurrency?.code3 ?? "MXN",
          code: rawCurrency?.code3 ?? "MXN",
        },
        storeCreditCurrency: studioCurrency ? {
          ...studioCurrency,
          locale: studioCurrency.locale || brand?.storeCreditCurrency?.locale || doc.documentElement.lang || undefined,
        } : null,
        minimumCardCharge: config.minimumCardCharge,
        paymentMethods,
        termsConditionsLink: brand?.termsConditionsLink ?? null,
        gafapayClientId: brand?.gafapayClientId ?? null,
        gafapayClientSecret: brand?.gafapayClientSecret ?? null,
        giftCardsEnabled: giftCardsEnabledFromUrls({
          checkGiftCode: urlCheckGiftCode,
          generateGiftCode: urlGenerateGiftCode,
        }),
        discountCodesEnabled: Boolean(urlCheckDiscountCode),
        canRedeemStoreCredit: canRedeem === "1" || canRedeem === "true",
        storeCreditBalance: readNumericId(userBlock?.total_store_credit) ?? 0,
        combos: validCombos,
        memberships: validMemberships,
        products: validProducts,
        companiesId: locationBlock?.companies_id ?? userBlock?.companies_id,
        locationId: locationBlock?.id,
        userProfileId: userBlock?.id ?? profile.id,
        usersId: userBlock?.users_id,
        csrfToken: csrfToken ?? undefined,
        urls: {
          reservation: urlReservation,
          initialPurchase: urlInitialPurchase ?? "",
          initialPurchaseStatus: urlInitialPurchaseStatus ?? "",
          checkDiscountCode: urlCheckDiscountCode ?? undefined,
          checkGiftCode: urlCheckGiftCode ?? undefined,
          generateGiftCode: urlGenerateGiftCode ?? undefined,
        },
      };
      return checkoutConfig;
    },

    async checkDiscountCode(payload) {
      const url = buildCheckDiscountUrl({
        apiBaseUrl: baseUrl,
        brandSlug: payload.brandSlug,
        locationSlug: payload.locationSlug,
        code: payload.code,
        userProfileId: payload.userProfileId,
        urlTemplate: payload.urlTemplate,
        lines: payload.lines,
      });
      const href = url.toString();
      const response = await request(href, { headers: authHeaders() });
      const data: unknown = await readJsonSafe<unknown>(response).catch(() => null);
      return parseDiscountCheckResponse(payload.code, response.ok, data);
    },

    async checkGiftCode(payload) {
      const url = buildCheckGiftUrl({
        apiBaseUrl: baseUrl,
        brandSlug: payload.brandSlug,
        locationSlug: payload.locationSlug,
        code: payload.code,
        urlTemplate: payload.urlTemplate,
      });
      const href = url.toString();
      const response = await request(href, { headers: authHeaders() });
      const data: unknown = await readJsonSafe<unknown>(response).catch(() => null);
      return parseGiftCodeCheckResponse(payload.code, response.ok, response.status, data);
    },

    async generateGiftCode(payload) {
      const url = buildGenerateGiftUrl({
        apiBaseUrl: baseUrl,
        brandSlug: payload.brandSlug,
        locationSlug: payload.locationSlug,
        urlTemplate: payload.urlTemplate,
      });
      const href = url.toString();
      const response = await request(href, { headers: authHeaders() });
      if (!response.ok) throw await parseErrorBody(response, "GET", href);
      const data: unknown = await readJsonSafe<unknown>(response).catch(() => null);
      const code = extractGeneratedGiftCode(data);
      if (!code) throw new Error("El servidor no devolvió un código de GiftCard.");
      return code;
    },

    /**
     * Stripe/PayPal: paridad con `BuySystemStep.sendForm` del fancy v1.
     * POST a `/reservation/reservate` → Stripe::paymentByCard o paymentByToken.
     * `initial-purchase` (abajo) es SOLO Recurrente y cae en unpaidPurchase,
     * que en producción truena: `$subscribe` null.
     */
    async reservatePurchase(payload: InitialPurchasePayload) {
      const url = `${baseUrl}/api/brand/${payload.brandSlug}/location/${payload.locationSlug}/reservation/reservate`;
      const data = await apiPostFormUrl<Record<string, unknown>>(
        url,
        buildPurchaseFormBody(payload),
      );
      const result = parsePurchaseResult(data);
      if (result.purchaseId == null && result.reservationId == null) {
        throw new Error("El servidor no confirmó la compra.");
      }
      return result;
    },

    /**
     * Paridad con `SelectPaymentStep`: `test=true` corre las reglas y Buq
     * devuelve 200 con purchase null, o 422 si el paquete/membresía está
     * bloqueado. Un 200 sin id NO es fallo: todavía no hay compra.
     */
    async previewPurchase(payload: InitialPurchasePayload) {
      const url = `${baseUrl}/api/brand/${payload.brandSlug}/location/${payload.locationSlug}/reservation/reservate`;
      const data = await apiPostFormUrl<Record<string, unknown> | null>(
        url,
        buildPurchaseFormBody({
          ...payload,
          dryRun: true,
          paymentData: undefined,
          checkoutToken: undefined,
        }),
      );
      const total = readPurchaseTotal(data);
      if (total !== undefined) return { total };
    },

    async initialPurchase(payload: InitialPurchasePayload) {
      const url = `${baseUrl}/api/brand/${payload.brandSlug}/location/${payload.locationSlug}/reservation/initial-purchase`;
      const data = await apiPostFormUrl<Record<string, unknown>>(url, buildPurchaseFormBody(payload));
      return parsePurchaseResult(data);
    },

    async pollInitialPurchaseStatus(payload) {
      const url = `${baseUrl}/api/brand/${payload.brandSlug}/location/${payload.locationSlug}/reservation/initial-purchase-status`;
      // El endpoint contesta 200 siempre; el detalle del fallo viaja en `error`
      // ("Hubo un error en la creación del pago"), no en `message`.
      const data = await apiGetUrl<{
        code?: number;
        message?: string;
        error?: string;
        reservation_id?: number;
      }>(url, {
        checkout_token: payload.checkoutToken,
        pending_purchase_id: payload.pendingPurchaseId,
        _: Date.now(),
      });
      return {
        code: typeof data.code === "number" ? data.code : 0,
        message: data.message ?? data.error,
        reservationId: data.reservation_id,
        raw: data,
      } satisfies InitialPurchaseStatus;
    },

    reportCheckoutWarning(message, notice) {
      const log = notice?.log ?? message;
      console.error("[gafa-sdk]", log);
      if (config.safeTestMode) return;
      const url = parseMembershipEnrollment(config.membershipEnrollment)?.failureNotifyUrl;
      if (!url) return;
      const body = notice ?? {
        kind: "enrollment_charge_failed",
        message,
        log,
        occurredAt: new Date().toISOString(),
      };
      void fetch(url, {
        method: "POST",
        headers: { Accept: "application/json", "Content-Type": "application/json" },
        body: JSON.stringify(body),
        credentials: "omit",
        mode: "cors",
        keepalive: true,
      }).catch(() => undefined);
    },

    /**
     * Puente al fancy legacy. El checkout nativo NO vive aqui (este cliente no
     * pinta UI): `createGafaSdk` reemplaza estos dos metodos para que abran los
     * modales de v2. Solo se llega a este cuerpo usando el cliente suelto.
     */
    async openCheckout(payload: CheckoutPayload) {
      if (!legacy) {
        throw new Error(
          "Este cliente no abre UI. Usa GafaThemeSDK.openCheckout({ brandSlug, preselect }) del runtime del SDK.",
        );
      }
      return legacy.openCheckout(payload);
    },

    async openReservationCheckout(payload: ReservationCheckoutPayload) {
      if (!legacy) {
        throw new Error(
          "Este cliente no abre UI. Usa GafaThemeSDK.openReservation({ meetingId, brandSlug, locationSlug }) del runtime del SDK.",
        );
      }
      return legacy.openReservationCheckout(payload);
    },
  };

  return httpClient;
}
