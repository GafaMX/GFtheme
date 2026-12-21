import { findIneligibleLines, isEligibilityRejection } from "../cart/eligibility";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { reportCheckoutChargedNotRegistered } from "../client/apiError";
import type {
  CartLineType,
  CatalogItem,
  CheckoutConfig,
  DiscountCodeResult,
  GafaClient,
  InitialPurchasePayload,
  Meeting,
} from "../client/types";
import {
  cartSubtotal,
  formatMoney,
  useCartStore,
  type CartLine,
  type CartReservationContext,
} from "../cart/cartStore";
import { purchaseAmountCap } from "../cart/purchaseCap";
import { AuthWidget, type AuthStage } from "./AuthWidget";
import { ConfirmDialog } from "./ConfirmDialog";
import { SdkBodyOverlay } from "./SdkBodyOverlay";
import { StudioLogo } from "./StudioLogo";
import type { CaptchaProvider } from "../captcha/CaptchaProvider";
import { isSoldOut, offersWaitlist } from "../client/meetingAvailability";
import { findOneCreditCombo, resolveSeatObjectIds } from "../reservation/simultaneousSeats";
import {
  loadGafaPay,
  mountGafaPayWidget,
  triggerGafaPayConfirm,
  waitForWidgetContent,
  widgetContentTimeoutMs,
  ensureLegacyPaypalCheckout,
  installPayPalButtonCapture,
  isPaypalCheckoutCancelMessage,
  PAY_FORM_LOAD_ERROR,
  PAYPAL_CTA_HIT_ID,
  type GafaPayIsland,
  type GafaPayLineItem,
  type GafaPaySuccess,
  type GafaPayWidgetProps,
} from "../payments/gafaPay";
import { storeCreditLineItems } from "../payments/storeCreditLineItems";
import { findPurchasableItem, sameCatalogId } from "../cart/findPurchasable";
import {
  itemAlreadyInCart,
  lineTypeOf,
  parseCrossSell,
  purchaseAssociation,
  resolveCrossSellItems,
} from "../cart/crossSell";
import { installStripeCardTheme } from "../payments/stripeCardStyle";
import { paymentErrorText, humanizeCheckoutError, isClearPreChargeDecline } from "../payments/checkoutErrorMessage";
import { showToast } from "../toast/toastStore";
import { claimReservate } from "../payments/reservateClaims";
import {
  armChargeAttempt,
  armedChargeAttempt,
  disarmChargeAttempt,
  pollChargeStatus,
  markChargeUnresolved,
  resolveChargeAttempt,
  isChargeUnresolved,
  chargeNeedsStatusCheck,
  type ChargeAttempt,
  type ChargeStatusOutcome,
} from "../payments/gafaPayChargeStatus";
import { ToastHost } from "../toast/ToastHost";
import { useGafaThemeOptional } from "../theme/theme";
import { deepLinkMissNotice } from "../cart/checkoutDeepLink";
import {
  CHECKOUT_CATALOG_STALE_MS,
  checkoutCatalogQueryKey,
  fetchCheckoutCatalog,
} from "../cart/checkoutCatalog";
import { resolveDiscountAmount } from "../cart/discountCode";
import {
  GIFT_CODE_CHECK_DEBOUNCE_MS,
  formatGiftCodeDisplay,
  generateShortGiftCode,
  giftCodeAvailability,
  isPlausibleGiftCode,
  normalizeGiftCode,
  preferShortGeneratedCode,
} from "../cart/giftCard";
import { gafaFitProductType } from "../cart/gafaFitCart";
import { resolveMoneyCurrency } from "../cart/money";
import {
  adjustStoreCredit,
  formatStoreCreditMoney,
  maxStoreCredit,
  minimumCardCharge,
  roundMoney,
  splitEnrollmentStoreCredit,
  storeCreditCopy,
  storeCreditNumberFormat,
} from "../cart/storeCredit";
import {
  checkoutTokenFromHostedData,
  pollRecurrenteUntilDone,
  watchNextPopup,
} from "../cart/recurrenteCheckout";
import { toFormBody } from "../client/formBody";
import {
  cartHasMembership,
  paymentMethodsForCart,
  readShowMembershipOptions,
  syncGafaPayMembershipToggles,
  membershipPaymentFrequency,
} from "../cart/membershipPayOptions";
import {
  detectEnrollmentNeed,
  discountableLines,
  hideEnrollmentFromCatalog,
  isEnrollmentComboId,
  isEnrollmentLine,
  membershipChargeLines,
  parseMembershipEnrollment,
  readMembershipEnrollmentFromOptions,
  syncEnrollmentCartLines,
  enrollmentCopy,
  enrollmentLabel,
  type EnrollmentChargeFailedNotice,
  type MembershipEnrollmentConfig,
} from "../cart/membershipEnrollment";
import { runSplitEnrollmentCheckout } from "../cart/enrollmentCheckout";
import { chargeEnrollmentWithSavedCard, enrollmentLineItems } from "../payments/enrollmentCharge";
import { CloseIcon } from "./sdkIcons";
import { CheckoutPurchaseNotice } from "./CheckoutPurchaseNotice";
import { CheckoutStoreCredit } from "./CheckoutStoreCredit";

/**
 * PayPal cierra la ventana tanto al pagar como al cancelar. Si soltamos el CTA
 * al instante, el socio pica otra vez y salen ráfagas de compras Pendiente.
 */
export const PAYPAL_CLOSE_HOLD_MS = 8_000;

/**
 * After an ambiguous GafaPay error (network, 5xx/HTML, parse, unknown) the charge may
 * still be registering. Re-read the history for about 12 s before giving up.
 * Mutable only so tests can shrink the wait.
 */
export const GATEWAY_ERROR_POLL = { intervalMs: 3_000, attempts: 4 };

function stagingPayWarning(): string | null {
  if (typeof window === "undefined") return null;
  const env = new URLSearchParams(window.location.search).get("buq-env");
  if (env === "staging" || env === "dev" || env === "development") {
    return "Estás en staging: GafaPay puede cobrar en el Stripe de producción. No uses una tarjeta real.";
  }
  return null;
}

function readEmbedOptionsJson(documentRef: Document | null = typeof document === "undefined" ? null : document): Record<string, unknown> | null {
  if (!documentRef) return null;
  const script =
    documentRef.querySelector("[data-gafa-options]") ?? documentRef.querySelector("[data-gf-options]");
  const json = script?.textContent?.trim();
  if (!json) return null;
  try {
    const parsed = JSON.parse(json) as unknown;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

function readMembershipEnrollmentFromDom(): MembershipEnrollmentConfig | null {
  return readMembershipEnrollmentFromOptions(readEmbedOptionsJson());
}

function readMockPay(explicit?: boolean): boolean {
  if (explicit === true) return true;
  if (explicit === false) return false;
  if (typeof window !== "undefined") {
    const flag = new URLSearchParams(window.location.search).get("mock-pay");
    if (flag === "1" || flag === "true") return true;
  }
  const options = readEmbedOptionsJson();
  const raw = options?.MOCK_PAY ?? options?.mockPay;
  return raw === true || raw === "true" || raw === 1 || raw === "1";
}

export type CheckoutModalProps = {
  client: GafaClient;
  captcha?: CaptchaProvider;
  /** Sin marca/sede (compra suelta desde un boton HTML) se resuelve la primera. */
  brandSlug?: string;
  locationSlug?: string;
  /** ID numerico de sede (data-gf-location-id); se traduce a slug. */
  locationId?: number;
  locationName?: string;
  /** Si viene del calendario: pre-carga contexto de reserva. */
  meeting?: Meeting | null;
  seatObjectId?: number;
  seatObjectIds?: number[];
  seatLabel?: string;
  invitedData?: Record<string, { name: string; email: string }>;
  /** Producto que dispara la compra (boton HTML): se agrega solo al abrir. */
  preselect?: { type: CartLineType; id: number } | null;
  /**
   * `preselect` viene de un link directo (`?paquete=123`). Cambia dos cosas:
   * se resuelve también lo `hide_in_front` (link privado) y, si no se puede
   * comprar, se abre el listado con un aviso en vez de la pantalla «Lo sentimos».
   */
  deepLink?: boolean;
  /**
   * Compra directa (COMPRAR en la pagina de paquetes): salta el catalogo
   * y abre en pagar. El socio puede volver atras para agregar mas.
   * Default: true cuando hay `preselect`.
   */
  skipCatalog?: boolean;
  gafaPayFrontUrl?: string;
  /** Default oculto. El embed también lo enciende con SHOW_MEMBERSHIP_OPTIONS. */
  showMembershipOptions?: boolean;
  /** Oferta del Hub / options: footer del carrito y thank you. */
  crossSell?: unknown;
  /** Matrícula opt-in. Si no viene, se lee de `MEMBERSHIP_ENROLLMENT` en el embed. */
  membershipEnrollment?: unknown;
  /** SDK language (es / en / fr). Default enrollment copy follows this when the brand omits `label`. */
  language?: string;
  /**
   * Checkout de prueba: no carga GafaPay ni cobra tarjetas reales.
   * También se enciende con `MOCK_PAY` o `?mock-pay=1`.
   */
  mockPay?: boolean;
  /** Segundo cobro de matrícula (tests / preview). */
  chargeEnrollmentFee?: () => Promise<GafaPaySuccess>;
  onClose: () => void;
  onCompleted?: (result: { purchaseId?: number | null; reservationId?: number }) => void;
};

type CheckoutStep = "shop" | "auth" | "pay" | "thanks";
type CatalogTab = "packages" | "memberships" | "products";

/**
 * El titulo del paso de cuenta lo pone SOLO el hero del checkout (el AuthWidget
 * va sin header), asi que aqui tiene que decir cual de sus formularios se ve.
 */
const AUTH_COPY: Record<AuthStage, { title: string; description: string }> = {
  login: {
    title: "Inicia sesión para pagar",
    description: "Tu carrito te espera; solo necesitamos tu cuenta para cobrar.",
  },
  register: {
    title: "Crea tu cuenta para pagar",
    description: "Tu carrito te espera; creamos tu cuenta y seguimos con el cobro.",
  },
  "password-recovery": {
    title: "Recupera tu contraseña",
    description: "Te enviamos un correo para entrar y terminar tu compra.",
  },
  "password-reset": {
    title: "Elige tu nueva contraseña",
    description: "La guardamos, entras a tu cuenta y terminas tu compra.",
  },
};

const PAYMENT_ALREADY_SUBMITTED = "GafaPay payment data was already submitted";
/** Este attempt_id ya pidió /reservate (en esta vista, otro montaje o antes de recargar la pestaña). */
const RESERVATE_ALREADY_CLAIMED = "This payment attempt was already registered";

type PurchasePart = "purchase" | "membership" | "enrollment";
// "not-found": the history was read against a valid baseline and has no new purchase.
// "other-status": there is a new purchase since the baseline that is not a matching paid one.
type PurchaseRecovery = "confirmed" | "registered-part" | "unconfirmed" | "not-found" | "other-status";
type PaymentAttempt = {
  key: string;
  reference: string;
  confirm?: (result: GafaPaySuccess) => Promise<void>;
  recover: (part: PurchasePart) => Promise<PurchaseRecovery>;
  // A write or an uncertain gateway call already needs reconciliation.
  settlementStarted: boolean;
  /** Stripe card charge of the last Pagar click; its attempt_id lets GafaPay say if it was charged. */
  charge?: ChargeAttempt;
  /** Ambiguous GafaPay error of this attempt; "Revisar compra" asks GafaPay again with it. */
  gatewayError?: { message?: string; conflict: boolean };
};

// Derived from the charge attempt_id when there is one, so support can find it in GafaPay/Stripe
// (metadata buq_attempt_id).
function purchaseDiagnosticReference(attempt: PaymentAttempt, part: PurchasePart): string {
  const base = attempt.charge?.id ?? attempt.reference;
  return part === "purchase" ? base : `${base}:${part}`;
}

function cartPurchaseKey(lines: CartLine[]): string {
  return lines.map((line) => `${line.type}:${line.id}:${line.amount}`).join("|");
}

/** Frase de Buq (límite de paquete o membresía ya activa) para la pantalla de bloqueo. */
function reservationPurchaseSeats(reservation: CartReservationContext | null) {
  const ids = resolveSeatObjectIds({
    seatObjectId: reservation?.seatObjectId,
    seatObjectIds: reservation?.seatObjectIds,
  });
  return {
    seatObjectId: ids[0],
    seatObjectIds: ids.length ? ids : undefined,
    invitedData: reservation?.invitedData,
  };
}

function reservationSeatCaption(reservation: CartReservationContext): string {
  if (!reservation.seatLabel) return "";
  const many = resolveSeatObjectIds(reservation).length > 1;
  return ` · ${many ? "Lugares" : "Lugar"} ${reservation.seatLabel}`;
}

function purchaseRuleMessage(err: unknown): string {
  const text = (err instanceof Error ? err.message : "").replace(/\s+/g, " ").trim();
  if (!text || /failed to fetch|networkerror|load failed|typeerror/i.test(text)) {
    return "No pudimos revisar si puedes comprar esto. Cierra e inténtalo de nuevo.";
  }
  if (text.length <= 220 && !/ERROR-\d+|undefined is not/i.test(text)) return text;
  return humanizeCheckoutError(text);
}

/**
 * Checkout nativo v2 (reemplaza al Fancy legacy). Cuando nace de una clase,
 * el catalogo trae SOLO los paquetes/membresias que esa clase acepta
 * (combosSelection/membershipSelection del create-form-template).
 */
export function CheckoutModal({
  client,
  captcha,
  brandSlug: brandSlugProp,
  locationSlug: locationSlugProp,
  locationId,
  locationName,
  meeting,
  seatObjectId,
  seatObjectIds,
  seatLabel,
  invitedData,
  preselect,
  deepLink,
  skipCatalog,
  gafaPayFrontUrl,
  showMembershipOptions: showMembershipOptionsProp,
  crossSell: crossSellProp,
  membershipEnrollment: membershipEnrollmentProp,
  language,
  mockPay: mockPayProp,
  chargeEnrollmentFee,
  onClose,
  onCompleted,
}: CheckoutModalProps) {
  const showMembershipOptions = readShowMembershipOptions(undefined, showMembershipOptionsProp);
  const crossSell = useMemo(() => parseCrossSell(crossSellProp), [crossSellProp]);
  const enrollmentConfig = useMemo(
    () =>
      parseMembershipEnrollment(membershipEnrollmentProp) ??
      readMembershipEnrollmentFromDom(),
    [membershipEnrollmentProp],
  );
  const feeLabel = enrollmentLabel(enrollmentConfig, language);
  const feeCopy = enrollmentCopy(enrollmentConfig, language);
  const mockPay = readMockPay(mockPayProp);
  const lines = useCartStore((s) => s.lines);
  const reservation = useCartStore((s) => s.reservation);
  const addItem = useCartStore((s) => s.addItem);
  const removeItem = useCartStore((s) => s.removeItem);
  const setAmount = useCartStore((s) => s.setAmount);
  const setReservation = useCartStore((s) => s.setReservation);
  const clearReservation = useCartStore((s) => s.clearReservation);
  const resetAfterPurchase = useCartStore((s) => s.resetAfterPurchase);
  // Si el socio quita la clase, no la re-anclamos mientras el modal siga
  // abierto con la misma reunion (el prop `meeting` no se borra solo).
  const droppedMeetingIdRef = useRef<number | null>(null);

  const persistedCart = useCartStore.getState();
  const wantsDirectPay =
    skipCatalog !== false &&
    (Boolean(preselect) || skipCatalog === true || (!meeting && persistedCart.lines.length > 0));
  const stayOnPayRef = useRef(wantsDirectPay);
  const [step, setStep] = useState<CheckoutStep>(wantsDirectPay ? "pay" : "shop");
  // Solo aplica en movil (en desktop el carrito siempre esta desplegado).
  // Arranca cerrado: en catalogo y en pago el detalle de lineas se asoma
  // con el chevron, para no comerse la pantalla.
  const [cartOpen, setCartOpen] = useState(false);
  const [lockedBrandSlug, setLockedBrandSlug] = useState<string | undefined>(
    brandSlugProp ?? persistedCart.lines[0]?.brandSlug,
  );
  const [preselectStatus, setPreselectStatus] = useState<"idle" | "loading" | "ready" | "miss">(
    preselect ? "loading" : "idle",
  );
  /** Pantalla v1 «Lo sentimos»: el clic no abre catálogo ni formulario de pago. */
  const [purchaseNotice, setPurchaseNotice] = useState<{ title: string; message: string } | null>(null);
  /** Link directo que no se pudo comprar: aviso sobre el listado (no bloquea). */
  const [catalogNotice, setCatalogNotice] = useState<string | null>(null);
  /** Unidades en el carrito cuando salió el aviso: sumar otra cosa lo borra. */
  const noticeCartCount = useRef(0);
  const [purchaseChecking, setPurchaseChecking] = useState(false);
  const purchaseClearKey = useRef<string | null>(null);
  const [tab, setTab] = useState<CatalogTab>("packages");
  const [authStage, setAuthStage] = useState<AuthStage>("login");
  const [query, setQuery] = useState("");
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [termsPromptOpen, setTermsPromptOpen] = useState(false);
  const [termsAttention, setTermsAttention] = useState(false);
  const [discountOpen, setDiscountOpen] = useState(false);
  const [discountCode, setDiscountCode] = useState("");
  const [appliedDiscount, setAppliedDiscount] = useState<DiscountCodeResult | null>(null);
  const [discountStatus, setDiscountStatus] = useState<"idle" | "checking" | "ok" | "error">("idle");
  const [discountError, setDiscountError] = useState<string>();
  const [storeCredit, setStoreCredit] = useState<{ shopper: string; amount: number }>();
  const [serverCreditTotal, setServerCreditTotal] = useState<{ key: string; total: number }>();
  const [convertGift, setConvertGift] = useState(false);
  const [giftCode, setGiftCode] = useState("");
  const [giftStatus, setGiftStatus] = useState<"idle" | "checking" | "ok" | "error">("idle");
  const [giftHint, setGiftHint] = useState<string>();
  const [selectedMethodId, setSelectedMethodId] = useState<number | null>(null);
  function reportPayError(raw?: string | null) {
    setChargeHold(false);
    showToast(humanizeCheckoutError(raw), "error");
  }
  // El formulario del proveedor vive fuera de React. Sin el listo, "Pagar"
  // no cobra; si solo faltan los términos, el botón sí responde.
  const [paymentReady, setPaymentReady] = useState(false);
  const [paying, setPaying] = useState(false);
  /** Error ambiguo de GafaPay: releyendo el historial antes de decidir. */
  const [confirmingPayment, setConfirmingPayment] = useState(false);
  /** GafaPay confirmó que el intento NO se cobró: error claro y Pagar activo. */
  const [chargeFailure, setChargeFailure] = useState<string>();
  /** Membresía: como v1, guardar tarjeta + renovar van ON y ocultos. */
  const [saveCard, setSaveCard] = useState(true);
  const [autoRenew, setAutoRenew] = useState(true);
  const [membershipOptsOpen, setMembershipOptsOpen] = useState(false);
  /** Bloquea el cierre mientras se registra el cargo; un error libera el modal. */
  const [chargeHold, setChargeHold] = useState(false);
  const chargedRef = useRef(false);
  const payActionRef = useRef(false);
  const sentPaymentDataRef = useRef(new Set<string>());
  const paymentAttemptRef = useRef<PaymentAttempt | null>(null);
  const [invalidCreditShopper, setInvalidCreditShopper] = useState<string>();
  const [pendingPurchase, setPendingPurchase] = useState<{
    part: PurchasePart;
    reference: string;
    charged: boolean;
    /** Error claro de lo que pasó; se conserva al pulsar «Revisar compra». */
    error: string;
  }>();
  const chargeStartedRef = useRef<number | null>(null);
  const priorPurchasesRef = useRef<Set<number> | null>(null);

  function warnCheckout(message: string, notice?: EnrollmentChargeFailedNotice) {
    console.warn(`[gafa-sdk] ${message}`);
    client.reportCheckoutWarning?.(message, notice);
  }

  async function recoverPurchase(part: PurchasePart): Promise<PurchaseRecovery> {
    if (!brandSlug) return "unconfirmed";
    try {
      // Always read the history, even without a usable baseline or when only one leg failed.
      const purchases = await client.listUserPurchases(brandSlug);
      const before = priorPurchasesRef.current;
      const started = chargeStartedRef.current;
      const lines = part === "enrollment" ? (enrollmentLine ? [enrollmentLine] : [])
        : part === "membership" ? chargeLines : relevantLines;
      if (!before || started === null || lines.length !== 1) return "unconfirmed";
      const [line] = lines;
      const amount = part === "enrollment" ? roundMoney(enrollmentTotal - enrollmentCredit)
        : part === "membership" ? membershipExpectedTotal : expectedTotal;
      const hasNewPurchase = purchases.some((purchase) => !before.has(purchase.id));
      const matches = new Map(purchases.filter((purchase) => {
        const created = purchase.createdAt ? new Date(purchase.createdAt.replace(" ", "T")).getTime() : NaN;
        const itemMatches = purchase.itemId == null
          ? purchase.name === line.name
          : sameCatalogId(purchase.itemId, line.id);
        return !before.has(purchase.id) &&
          created >= started - 1000 && created <= Date.now() + 1000 &&
          Math.abs(Number(purchase.total) - amount) < 0.01 &&
          (purchase.items?.length ?? 1) === 1 && itemMatches &&
          /^(paid|pagada|pagado|completada|completed|complete|success)$/i.test(purchase.status ?? "");
      }).map((purchase) => [purchase.id, purchase]));
      if (matches.size === 0) return hasNewPurchase ? "other-status" : "not-found";
      if (matches.size !== 1) return "unconfirmed";
      const classBooking = Boolean(reservation || linkedReservationId);
      if (part === "membership" || (part === "enrollment" && classBooking)) return "registered-part";
      // A paid purchase is in the history: never invite another payment. For a class the
      // seat may still be registering, so the thank-you says the charge is in but pending.
      await finishHostedPurchase({
        purchaseId: part === "purchase" ? matches.keys().next().value : undefined,
        confirmed: !classBooking,
      });
      return "confirmed";
    } catch {
      return "unconfirmed";
    }
  }

  /** Hecho concreto cuando no hay mensaje de la pasarela: lo que dice el historial. */
  function recoveryFact(outcome: PurchaseRecovery): string {
    switch (outcome) {
      case "registered-part":
        return "La compra aparece pagada en tu historial, pero el registro no se completó.";
      case "other-status":
        return "Tu historial tiene una compra nueva que todavía no aparece como pagada.";
      case "not-found":
        return "No aparece ninguna compra nueva en tu historial.";
      default:
        return "No se pudo leer tu historial de compras para ver si el pago quedó registrado.";
    }
  }

  async function checkPurchase(
    attempt: PaymentAttempt,
    part: PurchasePart,
    cardCharged: boolean,
    report = false,
    detail?: string,
  ) {
    const outcome = await attempt.recover(part);
    if (outcome === "confirmed") return;
    const reference = purchaseDiagnosticReference(attempt, part);
    setPendingPurchase({ part, reference, charged: cardCharged, error: detail ?? recoveryFact(outcome) });
    if (cardCharged && (outcome === "unconfirmed" || outcome === "not-found" || outcome === "other-status") && report) reportCheckoutChargedNotRegistered(reference, part);
  }

  function settleUnconfirmedPayment(): boolean {
    const attempt = paymentAttemptRef.current;
    if (!attempt?.confirm) return Boolean(attempt?.settlementStarted);
    attempt.settlementStarted = true;
    attempt.confirm = undefined;
    setPaying(true);
    void checkPurchase(
      attempt,
      splitEnrollment ? "membership" : "purchase",
      false,
      false,
      "Se cerró la ventana de pago antes de recibir la confirmación del cobro.",
    )
      .finally(() => setPaying(false));
    return true;
  }

  // GafaPay's answer for this attempt_id (it asks Stripe). "done" = the error is settled here;
  // otherwise GafaPay had no final answer and the history path decides.
  async function settleByChargeStatus(
    attempt: PaymentAttempt,
    part: PurchasePart,
    charge: ChargeAttempt,
    outcome: PurchaseRecovery,
  ): Promise<{ done: true } | { done: false; outcome: PurchaseRecovery }> {
    const message = attempt.gatewayError?.message;
    const conflict = Boolean(attempt.gatewayError?.conflict);
    const status: ChargeStatusOutcome = outcome !== "registered-part"
      ? await pollChargeStatus(charge)
      : { kind: "unknown", reason: "not-sent" };
    if (status.kind === "not_charged") {
      if (message) console.warn("[gafa-sdk] Error de GafaPay sin cargo: " + message);
      resolveChargeAttempt(charge);
      paymentAttemptRef.current = null;
      setPendingPurchase(undefined);
      setChargeHold(false);
      // ERROR-13 trae una instrucción para el checkout, no una causa para el cliente.
      setChargeFailure((conflict ? creditCopy.paymentNotCompleted : paymentErrorTextFor(message)) + " " + creditCopy.noChargeMade);
      return { done: true };
    }
    if (status.kind === "charged") {
      resolveChargeAttempt(charge);
      // GafaPay confirmed the charge, but the success callback (with the payment data for
      // /reservate) never arrived. 1) A paid purchase may already be in the history.
      outcome = await attempt.recover(part);
      if (outcome === "confirmed") return { done: true };
      // 2) Register the Buq purchase ourselves with the charge id, once. A purchase part
      // other than "purchase" (membership + enrollment fee) and memberships that expect a
      // subscription are not recreated by GafaPay's recovery, so they keep the notice.
      const subscriptionExpected = membershipPurchase && autoRenew;
      // payment_data is GafaPay's order_token: the same value its success message carries.
      if (outcome !== "registered-part" && part === "purchase" && !subscriptionExpected && status.orderToken) {
        if (message) console.warn("[gafa-sdk] GafaPay cobró (" + (status.chargeId ?? "sin charge_id") + ") sin confirmación al checkout; se registra la compra: " + message);
        chargedRef.current = true;
        setPendingPurchase(undefined);
        setChargeHold(true);
        // completePurchase claims the attempt synchronously; claimReservate (attempt_id, also in
        // sessionStorage) and sentPaymentDataRef block a second /reservate.
        attempt.settlementStarted = false;
        await completePurchase(status.orderToken);
        return { done: true };
      }
      const reference = purchaseDiagnosticReference(attempt, part);
      if (message) console.warn("[gafa-sdk] GafaPay cobró (" + (status.chargeId ?? "sin charge_id") + ") pero la compra no se pudo registrar sola: " + message);
      chargedRef.current = true;
      setPendingPurchase({ part, reference, charged: true, error: recoveryFact(outcome) });
      reportCheckoutChargedNotRegistered(reference, part);
      return { done: true };
    }
    // "processing", red caída o sin endpoint: nunca es "no se cobró".
    return { done: false, outcome };
  }

  // GafaPay reported an error after Pagar. Only a clear pre-charge decline AND a history
  // with no new purchase of any status is a plain decline (toast, retry). A paid purchase
  // goes to the thank-you screen. Anything ambiguous is re-read for a few seconds (the
  // charge may still be registering); if it is still not paid, the notice shows the
  // concrete cause of the error and keeps retry locked so nobody is charged twice.
  // ERROR-13 (409) goes straight to GafaPay's status for the SAME attempt_id.
  // Returns true when the error was already settled here.
  async function settleGatewayError(message?: string): Promise<boolean> {
    const attempt = paymentAttemptRef.current;
    if (!attempt?.confirm) return Boolean(attempt?.settlementStarted);
    attempt.settlementStarted = true;
    attempt.confirm = undefined;
    setPaying(true);
    const part = splitEnrollment ? "membership" : "purchase";
    const charge = attempt.charge;
    const conflict = chargeNeedsStatusCheck(message, charge);
    const clearDecline = !conflict && isClearPreChargeDecline(message);
    disarmChargeAttempt(charge);
    attempt.gatewayError = { message, conflict };
    // Until GafaPay gives a final answer, a new Pagar click reuses this attempt_id.
    if (charge && !clearDecline) markChargeUnresolved(charge);
    try {
      // ERROR-13: no history read first; GafaPay's status for this attempt decides.
      const straightToStatus = conflict && Boolean(charge?.sent);
      if (straightToStatus) setConfirmingPayment(true);
      let outcome: PurchaseRecovery = straightToStatus ? "unconfirmed" : await attempt.recover(part);
      if (outcome === "confirmed") return true;
      if (clearDecline && outcome === "not-found") {
        paymentAttemptRef.current = null;
        return false;
      }
      if (!clearDecline) {
        setConfirmingPayment(true);
        // Without the endpoint, or without a final answer, the history path below decides as before.
        if (charge) {
          const settled = await settleByChargeStatus(attempt, part, charge, outcome);
          if (settled.done) return true;
          outcome = settled.outcome;
        }
        for (let poll = 0; poll < GATEWAY_ERROR_POLL.attempts && outcome !== "registered-part"; poll += 1) {
          await new Promise((resolve) => window.setTimeout(resolve, GATEWAY_ERROR_POLL.intervalMs));
          outcome = await attempt.recover(part);
          if (outcome === "confirmed") return true;
        }
      }
      if (message) console.warn("[gafa-sdk] Error de GafaPay sin confirmar: " + message);
      setPendingPurchase({
        part,
        reference: purchaseDiagnosticReference(attempt, part),
        charged: false,
        error: conflict ? creditCopy.chargeStillConfirming : paymentErrorTextFor(message, recoveryFact(outcome)),
      });
      return true;
    } finally {
      setConfirmingPayment(false);
      setPaying(false);
    }
  }

  const hostedAbortRef = useRef<AbortController | null>(null);
  const hostedSettledRef = useRef(false);
  const stopPopupWatchRef = useRef<(() => void) | null>(null);
  const paypalFlowRef = useRef(false);
  const paypalHoldTimerRef = useRef(0);
  const giftCheckSeq = useRef(0);
  const giftTypingRef = useRef(false);
  const giftValidateRef = useRef<
    (code: string, seq: number, options?: { regenerateIfTaken?: boolean }) => Promise<void>
  >(async () => undefined);
  const [thanks, setThanks] = useState<{
    purchaseId?: number | null;
    reservationId?: number;
    /** undefined mientras gafa.fit confirma; false si se quedó sin resolver. */
    confirmed?: boolean;
    isWaitlist?: boolean;
    paidTotal: number;
    usedStoreCredit?: boolean;
    reservationSnapshot: CartReservationContext | null;
    linesSnapshot: CartLine[];
  } | null>(null);
  const [enrollmentPhase, setEnrollmentPhase] = useState<"idle" | "charging">("idle");
  const [needsEnrollmentFee, setNeedsEnrollmentFee] = useState(true);
  /** Reserva ya creada: las compras extra (thank you → pay) van con reservations_id. */
  const [linkedReservationId, setLinkedReservationId] = useState<number | undefined>();

  // Compra suelta (boton HTML): sin marca/sede explicitas se toma la primera
  // de la compañia, que es lo que un sitio de un solo estudio espera.
  const brandsQuery = useQuery({
    queryKey: ["checkout", "brands"],
    queryFn: () => client.listBrands(),
    staleTime: 300_000,
  });
  const brandSlug = lockedBrandSlug ?? brandSlugProp ?? lines[0]?.brandSlug ?? brandsQuery.data?.[0]?.slug;

  const locationsQuery = useQuery({
    queryKey: ["checkout", "locations", brandSlug],
    queryFn: () => client.listLocations(brandSlug),
    enabled: Boolean(brandSlug) && (!locationSlugProp || locationId != null),
    staleTime: 300_000,
  });
  const locationFromId =
    locationId != null
      ? locationsQuery.data?.find((location) => sameCatalogId(location.id, locationId))
      : undefined;
  const locationSlug =
    locationSlugProp ??
    locationFromId?.slug ??
    lines.find((line) => line.locationSlug)?.locationSlug ??
    locationsQuery.data?.[0]?.slug;
  const resolvedLocationName =
    locationName ?? locationFromId?.name ?? (locationSlugProp ? undefined : locationsQuery.data?.[0]?.name);

  function dropPendingClass() {
    if (chargeHold) return;
    if (meeting?.id != null) droppedMeetingIdRef.current = Number(meeting.id);
    clearReservation();
  }

  // Compra con clase anclada (chip / catalogo recortado). False si la quitaron
  // para pagar el paquete sin reservar todavia.
  const classAttached =
    Boolean(reservation) ||
    (meeting != null && droppedMeetingIdRef.current !== Number(meeting.id));
  const waitlistPurchase = Boolean(
    classAttached && meeting && (offersWaitlist(meeting) || isSoldOut(meeting)),
  );

  // Al abrir desde una clase: anclar el contexto de reserva al carrito.
  useEffect(() => {
    if (!meeting || !brandSlug || !locationSlug) return;
    const meetingId = Number(meeting.id);
    if (droppedMeetingIdRef.current === meetingId) return;
    setReservation({
      meetingId,
      meetingName: meeting.name,
      serviceName: meeting.service?.name ?? meeting.serviceName,
      startsAt: meeting.startsAt ?? meeting.start ?? meeting.startTime ?? "",
      timezone: meeting.timezone,
      brandSlug,
      locationSlug,
      locationName: locationName ?? meeting.location?.name,
      staffName: meeting.staffName,
      seatObjectId: resolveSeatObjectIds({ seatObjectId, seatObjectIds })[0],
      seatObjectIds: resolveSeatObjectIds({ seatObjectId, seatObjectIds }),
      seatLabel,
      invitedData,
    });
  }, [
    meeting,
    brandSlug,
    locationSlug,
    locationName,
    seatObjectId,
    seatObjectIds,
    seatLabel,
    invitedData,
    setReservation,
  ]);

  // Al pasar a pago/login, cierra el detalle de lineas. En movil el listado
  // se come el formulario; en desktop el CSS lo ignora y el carrito sigue
  // visible.
  useEffect(() => {
    if (step !== "shop") setCartOpen(false);
  }, [step]);

  // El catalogo se puede ver SIN sesion: el login se pide al ir a pagar, no
  // al abrir. Comprar desde un boton de la pagina no deberia empezar con un
  // muro de login ni con un error de catalogo.
  const profileQuery = useQuery({
    queryKey: ["checkout", "profile"],
    queryFn: () => client.getProfile(),
    staleTime: 60_000,
  });
  const isSignedIn = Boolean(profileQuery.data);

  const configQuery = useQuery({
    queryKey: ["checkout", "config", brandSlug, locationSlug, classAttached ? meeting?.id : undefined],
    queryFn: async () => {
      try {
        const anchored = await client.getCheckoutConfig!({
          brandSlug: brandSlug!,
          locationSlug: locationSlug!,
          meetingId: classAttached ? meeting?.id : undefined,
          defaultStoreTab: classAttached ? undefined : "products",
        });
        return { ...anchored, meetingAnchored: Boolean(classAttached && meeting?.id != null) };
      } catch (error) {
        // Clase llena / waitlist: el create-form a veces no arma el fancy y
        // el catálogo queda vacío. Reintentamos la sede sin anclar la clase.
        if (classAttached && meeting?.id != null) {
          const unanchored = await client.getCheckoutConfig!({
            brandSlug: brandSlug!,
            locationSlug: locationSlug!,
          });
          return { ...unanchored, meetingAnchored: false };
        }
        throw error;
      }
    },
    enabled: Boolean(client.getCheckoutConfig && brandSlug && locationSlug && isSignedIn),
    staleTime: 60_000,
    retry: 1,
  });

  const config = configQuery.data;
  const hasTerms = Boolean(config?.termsConditionsLink);

  const relevantLines = classAttached
    ? lines.filter((line) => !brandSlug || line.brandSlug === brandSlug)
    : lines;
  const purchaseKey = cartPurchaseKey(relevantLines);
  const membershipPurchase = cartHasMembership(relevantLines);
  const paymentMethods = paymentMethodsForCart(config?.paymentMethods ?? [], membershipPurchase);

  // Compra suelta: el catalogo de la MARCA (listCombos), no el recorte de la
  // sede en create-form-template. Si no, un paquete de Lomas no aparece cuando
  // el checkout resolvio Cancun como primera sede.
  const catalogQuery = useQuery({
    queryKey: checkoutCatalogQueryKey(brandSlug),
    queryFn: () => fetchCheckoutCatalog(client, brandSlug!),
    enabled: Boolean(brandSlug),
    staleTime: CHECKOUT_CATALOG_STALE_MS,
  });

  // Los lugares que se acaban de pasar mandan sobre el `reservation`
  // persistido: en el primer render el store aún trae el de un checkout
  // anterior (otra clase u otro N).
  const incomingSeatCount = meeting ? resolveSeatObjectIds({ seatObjectId, seatObjectIds }).length : 0;
  const guestSeatCount =
    incomingSeatCount > 0
      ? incomingSeatCount
      : resolveSeatObjectIds({
          seatObjectId: reservation?.seatObjectId,
          seatObjectIds: reservation?.seatObjectIds,
        }).length;
  const hideMembershipsForGuests = guestSeatCount > 1;
  // Varios lugares: SOLO paquetes del fancy anclado a esta clase. Nunca el
  // catálogo de la marca (mezcla disciplinas) ni el reintento sin clase.
  const multiSeatClass = classAttached && guestSeatCount > 1;
  const classCombos = config?.meetingAnchored ? (config?.combos ?? []) : [];
  const combosRaw = multiSeatClass
    ? classCombos
    : classAttached
      ? ((config?.combos?.length ? config.combos : catalogQuery.data?.combos) ?? [])
      : (catalogQuery.data?.combos ?? config?.combos ?? []);
  const combos = hideEnrollmentFromCatalog(combosRaw, enrollmentConfig);
  const enrollmentCombo =
    enrollmentConfig != null
      ? (combosRaw.find((item) => item.id === enrollmentConfig.comboId) ??
        catalogQuery.data?.combos?.find((item) => item.id === enrollmentConfig.comboId) ??
        config?.combos?.find((item) => item.id === enrollmentConfig.comboId) ??
        null)
      : null;
  const guestPackMissing =
    multiSeatClass && configQuery.isFetched && !findOneCreditCombo(classCombos);
  const membershipsRaw = classAttached
    ? ((config?.memberships?.length ? config.memberships : catalogQuery.data?.memberships) ?? [])
    : (catalogQuery.data?.memberships ?? config?.memberships ?? []);
  const memberships = hideMembershipsForGuests ? [] : membershipsRaw;
  // /product(s) no es público en varias compañías (404 → []). Un array vacío
  // no es nullish, así que hay que caer a productsSelection del fancy.
  const products = classAttached
    ? ((config?.products?.length ? config.products : catalogQuery.data?.products) ?? [])
    : (catalogQuery.data?.products?.length ? catalogQuery.data.products : (config?.products ?? []));
  useEffect(() => {
    const available: CatalogTab[] = [];
    if (combos.length) available.push("packages");
    if (memberships.length) available.push("memberships");
    if (products.length) available.push("products");
    if (!available.length || available.includes(tab)) return;
    setTab(available[0]);
  }, [tab, combos.length, memberships.length, products.length]);
  const offerQuery = useQuery({
    queryKey: ["checkout", "cross-sell", brandSlug, crossSell?.items],
    queryFn: () =>
      resolveCrossSellItems(client, crossSell!.items, { combos, memberships, products }, brandSlug),
    enabled: Boolean(crossSell && brandSlug && (step === "pay" || step === "auth" || step === "thanks")),
    staleTime: CHECKOUT_CATALOG_STALE_MS,
  });
  const catalogCurrency = useMemo(() => {
    for (const item of [...combos, ...memberships, ...products]) {
      const resolved = resolveMoneyCurrency(item.raw?.currency ?? item.currency);
      if (resolved) return resolved;
    }
    return null;
  }, [combos, memberships, products]);
  const checkoutBrand = brandsQuery.data?.find((brand) => brand.slug === brandSlug);
  const brandCurrency = checkoutBrand?.currency;
  const currency = config?.currency ?? brandCurrency ?? catalogCurrency ?? { prefix: "$", suffix: "MXN", code: "MXN" };
  const studioCurrency = config?.storeCreditCurrency !== undefined
    ? config.storeCreditCurrency
    : [config?.currency, checkoutBrand?.storeCreditCurrency === undefined ? brandCurrency : checkoutBrand.storeCreditCurrency]
        .find((value) => value && /^[A-Z]{3}$/i.test(value.code?.trim()));
  const storeCreditEnabled = config?.canRedeemStoreCredit === true && Boolean(studioCurrency);
  const creditCurrency = studioCurrency ?? currency;
  const creditCopy = storeCreditCopy(language ?? creditCurrency.locale);
  // Error de pago en el idioma del checkout (los textos con copy propio siguen creditCopy).
  const paymentErrorTextFor = (raw?: string | null, fallback?: string) => paymentErrorText(raw, fallback, creditCopy);
  const creditFormatter = useMemo(
    () => storeCreditNumberFormat(creditCurrency, language),
    [creditCurrency, language],
  );
  const creditMoney = (amount: number) => formatStoreCreditMoney(amount, creditCurrency, creditFormatter);

  // Se prefija UNA vez por (clase, N). Si cambia N se vuelve a ajustar; si el
  // usuario mueve la cantidad a mano después, se respeta.
  const guestPackKey = useRef<string | null>(null);
  useEffect(() => {
    if (preselect || !brandSlug) return;
    if (!multiSeatClass || !classCombos.length) return;
    const packKey = `${reservation?.meetingId ?? meeting?.id ?? ""}:${guestSeatCount}`;
    if (guestPackKey.current === packKey) return;
    const oneCredit = findOneCreditCombo(classCombos);
    const existingPack = oneCredit
      ? lines.find((line) => line.type === "combo" && String(line.id) === String(oneCredit.id))
      : undefined;
    if (existingPack) {
      guestPackKey.current = packKey;
      if (existingPack.amount !== guestSeatCount) setAmount(existingPack.key, guestSeatCount);
      return;
    }
    if (lines.some((line) => line.type === "combo" && !isEnrollmentLine(line, enrollmentConfig))) {
      // Otro paquete ya elegido por el usuario: no se toca.
      guestPackKey.current = packKey;
      return;
    }
    if (!oneCredit) return;
    guestPackKey.current = packKey;
    const price = oneCredit.priceFinal ?? oneCredit.price ?? 0;
    addItem({
      id: oneCredit.id,
      type: "combo",
      name: oneCredit.name,
      price,
      priceLabel: formatMoney(price, currency.prefix, ""),
      brandSlug,
      locationSlug,
      amount: guestSeatCount,
      expirationLabel: oneCredit.expirationDays ? `Expira en ${oneCredit.expirationDays} días` : undefined,
      raw: oneCredit.raw,
    });
  }, [
    addItem,
    brandSlug,
    classCombos,
    currency.prefix,
    guestSeatCount,
    lines,
    locationSlug,
    meeting?.id,
    multiSeatClass,
    preselect,
    reservation?.meetingId,
    setAmount,
  ]);

  const eligibleMembershipId = relevantLines.find(
    (line) => line.type === "membership" && enrollmentConfig?.membershipIds.includes(line.id),
  )?.id;

  useEffect(() => {
    if (!enrollmentConfig || !brandSlug) return;
    if (!eligibleMembershipId || !isSignedIn) {
      setNeedsEnrollmentFee(true);
      return;
    }
    let cancelled = false;
    void detectEnrollmentNeed({
      config: enrollmentConfig,
      client,
      brandSlug,
      membershipId: eligibleMembershipId,
    }).then((needed) => {
      if (!cancelled) setNeedsEnrollmentFee(needed);
    });
    return () => {
      cancelled = true;
    };
  }, [enrollmentConfig, brandSlug, client, isSignedIn, eligibleMembershipId]);

  useEffect(() => {
    if (!enrollmentConfig) return;
    const next = syncEnrollmentCartLines({
      config: enrollmentConfig,
      lines,
      combo: enrollmentCombo,
      needsFee: needsEnrollmentFee,
      brandSlug,
      locationSlug,
      currency,
      language,
    });
    const same =
      next.length === lines.length &&
      next.every((line, index) => {
        const current = lines[index];
        return (
          current &&
          current.key === line.key &&
          current.amount === line.amount &&
          current.price === line.price &&
          current.role === line.role &&
          current.locked === line.locked &&
          current.name === line.name
        );
      });
    if (same) return;
    useCartStore.getState().replaceLines(next);
  }, [
    enrollmentConfig,
    lines,
    enrollmentCombo,
    needsEnrollmentFee,
    brandSlug,
    locationSlug,
    currency.prefix,
    currency.code,
    currency.suffix,
    language,
  ]);

  // Query deshabilitada (todavia no hay marca) reporta isLoading=false y el
  // catalogo vacio: eso pintaba "no hay paquetes" / "esta clase no tiene..."
  // antes de pedir nada. Skeleton hasta que haya fetch real (exito o error).
  const catalogBusy = classAttached
    ? (!configQuery.isFetched && !configQuery.isError && (profileQuery.isPending || Boolean(isSignedIn))) ||
      (configQuery.isError && !catalogQuery.isFetched && !catalogQuery.isError)
    : !catalogQuery.isFetched && !catalogQuery.isError;

  useEffect(() => {
    if (paymentMethods.length === 0) {
      if (selectedMethodId != null) setSelectedMethodId(null);
      return;
    }
    const stillValid = paymentMethods.some((method) => method.id === selectedMethodId);
    if (selectedMethodId != null && stillValid) return;
    setSelectedMethodId(paymentMethods[0].id);
  }, [paymentMethods, selectedMethodId]);

  const selectedMethod = paymentMethods.find((method) => method.id === selectedMethodId) ?? null;

  const search = query.trim().toLowerCase();

  const catalogItems = useMemo(() => {
    if (search) return [];
    return tab === "packages" ? combos : tab === "memberships" ? memberships : products;
  }, [tab, combos, memberships, products, search]);

  /**
   * Buscar no depende de la pestaña activa: escribir "mem" desde Paquetes
   * tiene que encontrar la membresia igual. Los resultados salen agrupados
   * por tipo para no perder el contexto.
   */
  const searchGroups = useMemo(() => {
    if (!search) return null;
    const match = (items: CatalogItem[]) =>
      items.filter((item) => item.name.toLowerCase().includes(search));
    return [
      { key: "packages" as const, label: "Paquetes", items: match(combos) },
      { key: "memberships" as const, label: "Membresías", items: match(memberships) },
      { key: "products" as const, label: "Productos", items: match(products) },
    ].filter((group) => group.items.length > 0);
  }, [search, combos, memberships, products]);

  const searchTotal = searchGroups?.reduce((sum, group) => sum + group.items.length, 0) ?? 0;

  const chargeLines = membershipChargeLines(relevantLines, enrollmentConfig);
  const enrollmentLine = relevantLines.find((line) => isEnrollmentLine(line, enrollmentConfig));
  const subtotal = cartSubtotal(relevantLines);
  const discountableSubtotal = cartSubtotal(discountableLines(relevantLines, enrollmentConfig));
  const discountAmount = resolveDiscountAmount(appliedDiscount, discountableSubtotal);
  const discountLabel = appliedDiscount?.label;
  const totalBeforeCredit = Math.max(0, roundMoney(subtotal - discountAmount));
  const creditBalance = Math.max(0, config?.storeCreditBalance ?? 0);
  const creditMax = storeCreditEnabled ? maxStoreCredit(creditBalance, totalBeforeCredit) : 0;
  const creditShopper = JSON.stringify([brandSlug, config?.userProfileId ?? profileQuery.data?.id, studioCurrency?.code]);
  const requestedStoreCredit = storeCredit?.shopper === creditShopper ? storeCredit.amount : 0;
  const requestedCredit = Math.min(requestedStoreCredit, creditMax);
  const invalidCreditInput = creditMax > 0 && invalidCreditShopper === creditShopper;
  const cardMinimum = minimumCardCharge(creditCurrency.code.toUpperCase(), config?.minimumCardCharge);
  const enrollmentTotal = roundMoney(enrollmentLine ? enrollmentLine.price * enrollmentLine.amount : 0);
  const membershipBeforeCredit = Math.max(0, roundMoney(cartSubtotal(chargeLines) - discountAmount));
  const splitEnrollment = Boolean(enrollmentConfig) && enrollmentTotal > 0 && totalBeforeCredit > 0;
  const splitCredit = splitEnrollment && requestedCredit > 0
    ? splitEnrollmentStoreCredit(requestedCredit, membershipBeforeCredit, enrollmentTotal, cardMinimum)
    : { membership: 0, enrollment: 0 };
  const enrollmentCredit = splitCredit.enrollment;
  const membershipCredit = splitCredit.membership;
  const usedStoreCredit = splitEnrollment ? roundMoney(membershipCredit + enrollmentCredit)
    : adjustStoreCredit(requestedCredit, totalBeforeCredit, cardMinimum);
  const expectedTotal = roundMoney(totalBeforeCredit - usedStoreCredit);
  const checkoutCopy = usedStoreCredit > 0 ? creditCopy : storeCreditCopy();
  const checkoutMoney = (amount: number) => usedStoreCredit > 0 ? creditMoney(amount) : formatMoney(amount, currency.prefix, "");
  const belowCardMinimum = requestedCredit > 0 && expectedTotal > 0 && expectedTotal < cardMinimum;
  const minimumNotice = belowCardMinimum
    ? creditCopy.belowCardMinimum(creditMoney(cardMinimum))
    : usedStoreCredit < requestedCredit ? creditCopy.minimum(creditMoney(cardMinimum)) : undefined;
  // The legacy hosted flow creates a purchase before the provider confirms payment.
  const needsDirectMethod = usedStoreCredit > 0 && expectedTotal > 0 && selectedMethod?.slug === "recurrente";
  const creditPaymentKey = JSON.stringify([
    creditShopper, locationSlug, purchaseKey, selectedMethodId, subtotal, discountAmount,
    discountStatus === "ok" ? discountCode.trim() : null, resolvedGiftCode(), usedStoreCredit,
    membershipCredit, enrollmentCredit,
    reservation?.meetingId, linkedReservationId, reservationPurchaseSeats(reservation), saveCard, autoRenew,
  ]);
  const creditTotalDiffers = usedStoreCredit > 0 && serverCreditTotal?.key === creditPaymentKey;
  const total = creditTotalDiffers ? serverCreditTotal.total : expectedTotal;
  const membershipExpectedTotal = splitEnrollment ? roundMoney(membershipBeforeCredit - membershipCredit) : expectedTotal;
  const providerLines = splitEnrollment || usedStoreCredit === 0 ? chargeLines : relevantLines;
  const paymentCurrency = usedStoreCredit > 0 ? studioCurrency?.code : config?.currency?.code;
  const isFreeTotal = relevantLines.length > 0 && total <= 0;
  const envWarning = step === "pay" && !isFreeTotal ? stagingPayWarning() : null;
  const cartCount = relevantLines.reduce((sum, line) => sum + line.amount, 0);

  const waitingOnTerms = hasTerms && !termsAccepted;
  const waitingOnGift = convertGift && giftStatus !== "ok";
  const paymentLocked = paying || Boolean(pendingPurchase);
  const creditPaymentKeyRef = useRef(creditPaymentKey);
  creditPaymentKeyRef.current = creditPaymentKey;
  useEffect(() => {
    if (requestedStoreCredit !== requestedCredit) {
      setStoreCredit({ shopper: creditShopper, amount: requestedCredit });
    }
  }, [creditShopper, requestedStoreCredit, requestedCredit]);
  useEffect(() => {
    setServerCreditTotal((current) => current?.key === creditPaymentKey ? current : undefined);
  }, [creditPaymentKey]);

  useEffect(() => {
    if (!storeCreditEnabled || step !== "pay" || creditMax <= 0) setInvalidCreditShopper(undefined);
  }, [storeCreditEnabled, step, creditMax]);

  const canPay =
    relevantLines.length > 0 &&
    Boolean(profileQuery.data) &&
    !waitingOnTerms &&
    !waitingOnGift &&
    !(usedStoreCredit > 0 && discountStatus === "checking") &&
    !creditTotalDiffers &&
    !pendingPurchase &&
    !invalidCreditInput &&
    !belowCardMinimum &&
    !needsDirectMethod &&
    !paying &&
    (isFreeTotal || mockPay || (Boolean(selectedMethod) && paymentReady));
  const purchaseAlreadyClear = purchaseClearKey.current === purchaseKey && purchaseKey.length > 0;
  const holdPayForm =
    !mockPay &&
    step === "pay" &&
    !pendingPurchase &&
    !purchaseNotice &&
    Boolean(client.previewPurchase) &&
    relevantLines.length > 0 &&
    (profileQuery.isPending ||
      (isSignedIn &&
        !configQuery.isError &&
        (configQuery.isLoading || purchaseChecking || !purchaseAlreadyClear)));
  const reviewingDirect =
    Boolean(preselect) &&
    !purchaseNotice &&
    !catalogNotice &&
    preselectStatus !== "idle" &&
    preselectStatus !== "ready";
  const reviewingPurchase = reviewingDirect || holdPayForm;

  function resolvedGiftCode(): string | null {
    if (!convertGift || giftStatus !== "ok") return null;
    return normalizeGiftCode(giftCode) || null;
  }

  function reportCreditTotalChange(serverTotal: number) {
    showToast(creditCopy.totalChanged(checkoutMoney(serverTotal)), "error");
  }

  async function applyDiscount() {
    if (!client.checkDiscountCode || !discountCode.trim() || !brandSlug || !locationSlug) return;
    setDiscountStatus("checking");
    setDiscountError(undefined);
    setAppliedDiscount(null);
    try {
      const result = await client.checkDiscountCode({
        brandSlug,
        locationSlug,
        code: discountCode.trim(),
        userProfileId: config?.userProfileId ?? profileQuery.data?.id,
        urlTemplate: config?.urls.checkDiscountCode,
        lines: discountableLines(relevantLines, enrollmentConfig).map((line) => ({
          id: line.id,
          type: line.type,
        })),
      });
      if (!result.valid) {
        setDiscountStatus("error");
        setDiscountError(result.message ?? "Código no válido");
        return;
      }
      setAppliedDiscount(result);
      setDiscountStatus("ok");
    } catch {
      setDiscountStatus("error");
      setDiscountError("Código no válido");
    }
  }

  giftValidateRef.current = async (code, seq, options) => {
    const compact = normalizeGiftCode(code);
    if (!isPlausibleGiftCode(compact)) {
      if (seq !== giftCheckSeq.current) return;
      setGiftStatus("error");
      setGiftHint(compact ? "código no válido" : "escribe un código");
      return;
    }
    if (!client.checkGiftCode || !brandSlug || !locationSlug) {
      if (seq !== giftCheckSeq.current) return;
      setGiftStatus("ok");
      setGiftHint("Código válido");
      return;
    }
    setGiftStatus("checking");
    setGiftHint("revisando…");
    try {
      const check = async (candidate: string) =>
        client.checkGiftCode!({
          brandSlug,
          locationSlug,
          code: candidate,
          urlTemplate: config?.urls.checkGiftCode,
        });

      let availability = giftCodeAvailability(await check(compact));
      if (seq !== giftCheckSeq.current) return;

      if (availability.status === "taken" && options?.regenerateIfTaken) {
        for (let i = 0; i < 4; i += 1) {
          const next = generateShortGiftCode();
          setGiftCode(formatGiftCodeDisplay(next));
          availability = giftCodeAvailability(await check(next));
          if (seq !== giftCheckSeq.current) return;
          if (availability.status === "available") {
            setGiftStatus("ok");
            setGiftHint("Código válido");
            return;
          }
        }
      }

      if (availability.status === "available") {
        setGiftStatus("ok");
        setGiftHint("Código válido");
        return;
      }
      setGiftStatus("error");
      setGiftHint(availability.message);
    } catch {
      if (seq !== giftCheckSeq.current) return;
      setGiftStatus("error");
      setGiftHint("no pudimos validar el código");
    }
  };

  async function assignGeneratedGiftCode() {
    giftTypingRef.current = false;
    const seq = ++giftCheckSeq.current;
    setGiftStatus("checking");
    setGiftHint("generando…");
    let candidate = generateShortGiftCode();
    if (client.generateGiftCode && brandSlug && locationSlug) {
      try {
        const server = await client.generateGiftCode({
          brandSlug,
          locationSlug,
          urlTemplate: config?.urls.generateGiftCode,
        });
        if (seq !== giftCheckSeq.current) return;
        candidate = preferShortGeneratedCode(server);
      } catch {
        if (seq !== giftCheckSeq.current) return;
      }
    }
    setGiftCode(formatGiftCodeDisplay(candidate));
    await giftValidateRef.current(candidate, seq, { regenerateIfTaken: true });
  }

  function handleAdd(item: CatalogItem, brandForItem?: string) {
    const slug = brandForItem ?? brandSlug;
    if (!slug) return;
    if (isEnrollmentComboId(enrollmentConfig, item.id) && item.type !== "membership") {
      showToast(feeCopy.cannotBuyAlone, "error");
      return;
    }
    const type = lineTypeOf(item);
    const price = item.priceFinal ?? item.price ?? 0;
    addItem({
      id: item.id,
      type,
      name: item.name,
      price,
      priceLabel: formatMoney(price, currency.prefix, ""),
      brandSlug: slug,
      locationSlug,
      expirationLabel: item.expirationDays ? `Expira en ${item.expirationDays} días` : undefined,
      raw: catalogCartRaw(item),
    });
  }

  function handleThanksAdd(item: CatalogItem, brandForItem?: string) {
    const reservationId = thanks?.reservationId;
    paymentAttemptRef.current = null;
    chargedRef.current = false;
    setChargeHold(false);
    handleAdd(item, brandForItem);
    if (reservationId) setLinkedReservationId(reservationId);
    stayOnPayRef.current = true;
    setStep("pay");
  }

  // Boton HTML de compra: el ID llega solo. Se busca en TODAS las marcas de
  // la compañia (no solo la primera sede) y se agrega UNA vez.
  const preselectDone = useRef(false);

  /** Aviso del link directo sobre el listado; se borra al sumar otro artículo. */
  function showCatalogNotice(type: CartLineType) {
    noticeCartCount.current = useCartStore
      .getState()
      .lines.reduce((sum, line) => sum + line.amount, 0);
    setCatalogNotice(deepLinkMissNotice(type, language));
  }

  const storeCartCount = lines.reduce((sum, line) => sum + line.amount, 0);
  useEffect(() => {
    if (!catalogNotice || storeCartCount <= noticeCartCount.current) return;
    // Eligió o agregó otra cosa: el aviso ya no aplica y la compra directa terminó.
    setCatalogNotice(null);
    setPreselectStatus("idle");
  }, [catalogNotice, storeCartCount]);

  // Lo oculto (hide_in_front) nunca se confirma en $0, ni con un descuento:
  // se quita y se trata como no disponible.
  useEffect(() => {
    if (!isFreeTotal) return;
    const hidden = relevantLines.filter(
      (line) => (line.raw as { hide_in_front?: unknown } | undefined)?.hide_in_front,
    );
    if (hidden.length === 0) return;
    hidden.forEach((line) => removeItem(line.key));
    showCatalogNotice(hidden[0].type);
    stayOnPayRef.current = false;
    setStep("shop");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isFreeTotal, relevantLines]);
  useEffect(() => {
    if (!preselect || preselectDone.current) return;
    let cancelled = false;
    setPreselectStatus("loading");
    void findPurchasableItem(
      client,
      preselect,
      brandSlugProp ?? lockedBrandSlug,
      deepLink ? { includeHidden: true, strictType: true } : undefined,
    ).then((match) => {
      if (cancelled) return;
      if (!match || (match.type === "combo" && isEnrollmentComboId(enrollmentConfig, match.item.id))) {
        // userPosibilities ya lo ocultó (tope de compras). No abrir el catálogo:
        // v1 mostraba el error en el clic, sin formulario de pago.
        // El combo de matrícula tampoco se vende suelto.
        preselectDone.current = true;
        setPreselectStatus("miss");
        stayOnPayRef.current = false;
        if (match && isEnrollmentComboId(enrollmentConfig, match.item.id)) {
          setPurchaseNotice({
            title: "Lo sentimos",
            message: feeCopy.cannotBuySolo,
          });
        }
        return;
      }
      preselectDone.current = true;
      setLockedBrandSlug(match.brandSlug);
      setTab(match.type === "membership" ? "memberships" : match.type === "product" ? "products" : "packages");
      const price = match.item.priceFinal ?? match.item.price ?? 0;
      addItem({
        id: match.item.id,
        type: match.type,
        name: match.item.name,
        price,
        priceLabel: formatMoney(price, currency.prefix, ""),
        brandSlug: match.brandSlug,
        locationSlug: locationSlugProp,
        expirationLabel: match.item.expirationDays ? `Expira en ${match.item.expirationDays} días` : undefined,
        raw: catalogCartRaw(match.item),
      });
      setPreselectStatus("ready");
    });
    return () => {
      cancelled = true;
    };
    // currency.prefix es estable por marca; addItem viene del store.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [preselect, client, brandSlugProp]);

  // Compra directa que no está en el catálogo de la sesión: igual preguntamos
  // a Buq. 422 = límite o membresía repetida. 200 = el producto no existe.
  useEffect(() => {
    if (purchaseNotice || catalogNotice || preselectStatus !== "miss" || !preselect) return;
    if (profileQuery.isLoading) return;
    // Link directo a algo que no existe: se ve el listado con un aviso, no el
    // bloqueo. Un rechazo de regla de Buq (tope, membresía activa) sí bloquea.
    const showNotAvailable = () => {
      if (deepLink) {
        showCatalogNotice(preselect.type);
        setTab(preselect.type === "membership" ? "memberships" : preselect.type === "product" ? "products" : "packages");
        stayOnPayRef.current = false;
        setStep("shop");
        return;
      }
      setPurchaseNotice({
        title: "Lo sentimos",
        message: "Este producto ya no está disponible.",
      });
    };
    if (!isSignedIn || !client.previewPurchase) {
      showNotAvailable();
      return;
    }
    if (!profileQuery.data || !brandSlug || !locationSlug) return;
    if (configQuery.isLoading) return;
    if (configQuery.isError) {
      setPurchaseNotice({
        title: "Lo sentimos",
        message: "No pudimos revisar si puedes comprar esto. Cierra e inténtalo de nuevo.",
      });
      return;
    }

    let cancelled = false;
    const profile = profileQuery.data;
    const paymentTypeId = selectedMethod?.id ?? paymentMethods[0]?.id ?? 0;
    setPurchaseChecking(true);
    void client
      .previewPurchase({
        brandSlug,
        locationSlug,
        userId: config?.userProfileId ?? profile.id,
        ...purchaseAssociation({
          meetingId: reservation?.meetingId,
          reservationId: linkedReservationId,
        }),
        lines: [
          {
            id: preselect.id,
            type: preselect.type,
            amount: 1,
            companiesId: config?.companiesId,
          },
        ],
        paymentTypeId,
        csrfToken: config?.csrfToken ?? null,
        subscribe: preselect.type === "membership",
        setPayment: preselect.type === "membership",
        ...reservationPurchaseSeats(reservation),
      })
      .then(() => {
        if (cancelled) return;
        setPurchaseChecking(false);
        showNotAvailable();
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setPurchaseChecking(false);
        if (deepLink && (err as { status?: unknown } | null)?.status === 404) {
          showNotAvailable();
          return;
        }
        setPurchaseNotice({ title: "Lo sentimos", message: purchaseRuleMessage(err) });
      });
    return () => {
      cancelled = true;
    };
    // El veredicto es por el id del botón, no por cada render del carrito.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    purchaseNotice,
    catalogNotice,
    preselectStatus,
    preselect?.id,
    preselect?.type,
    profileQuery.isLoading,
    profileQuery.data,
    isSignedIn,
    brandSlug,
    locationSlug,
    configQuery.isLoading,
    configQuery.isError,
    client,
  ]);

  useEffect(() => {
    return () => {
      hostedAbortRef.current?.abort();
      stopPopupWatchRef.current?.();
      if (paypalHoldTimerRef.current) window.clearTimeout(paypalHoldTimerRef.current);
    };
  }, []);

  // Compra directa: login si falta, si no el paso de pago. Si el socio vuelve
  // al catalogo a proposito, ya no lo empujamos otra vez a pagar.
  useEffect(() => {
    if (!stayOnPayRef.current) return;
    if (step === "shop" || step === "thanks") return;
    if (profileQuery.isLoading || profileQuery.isFetching) return;
    const next: CheckoutStep = isSignedIn ? "pay" : "auth";
    if (step !== next) setStep(next);
  }, [isSignedIn, profileQuery.isFetching, profileQuery.isLoading, step]);

  useEffect(() => {
    if (!convertGift || !giftTypingRef.current) return;
    const seq = ++giftCheckSeq.current;
    const handle = window.setTimeout(() => {
      void giftValidateRef.current(giftCode, seq);
    }, GIFT_CODE_CHECK_DEBOUNCE_MS);
    return () => window.clearTimeout(handle);
  }, [giftCode, convertGift]);

  /** Segunda mitad del pago: con payment_data ya tokenizado por GafaPay. */
  async function completePurchase(
    paymentData: unknown,
    recurring = false,
    subscriptionId: string | number | null = null,
  ) {
    const attempt = paymentAttemptRef.current;
    if (!attempt || attempt.settlementStarted) return;
    // Claim settlement synchronously before the first write.
    attempt.settlementStarted = true;
    attempt.confirm = undefined;
    setPaying(true);
    const profile = profileQuery.data;
    const reservationSnapshot = reservation;
    const linesSnapshot = relevantLines;

    // Carritos guardados antes de que las líneas cargaran `raw` (localStorage)
    // no traen el JSON del API: se resuelve del catálogo de la sede al pagar.
    const rawFor = (line: CartLine): Record<string, unknown> | undefined => {
      if (line.raw) return line.raw;
      const pools =
        line.type === "membership"
          ? [memberships, config?.memberships ?? []]
          : line.type === "product"
            ? [products, config?.products ?? []]
            : [combos, config?.combos ?? []];
      for (const pool of pools) {
        const hit = pool.find((item) => sameCatalogId(item.id, line.id));
        if (hit?.raw) return hit.raw;
      }
      return undefined;
    };

    try {
      const paymentTypeId = selectedMethod?.id ?? paymentMethods[0]?.id ?? 0;
      if (!profile || !client.reservatePurchase || !brandSlug || !locationSlug) {
        throw new Error("No pudimos completar la compra. Recarga e inténtalo de nuevo.");
      }
      if (!isFreeTotal && !selectedMethod && !mockPay) {
        throw new Error("No pudimos completar la compra. Recarga e inténtalo de nuevo.");
      }

      const seats = reservationPurchaseSeats(reservation);
      const association = purchaseAssociation({
        meetingId: reservation?.meetingId,
        reservationId: linkedReservationId,
      });
      const reservateSubset = (
        subset: CartLine[],
        extras: {
          paymentData: unknown;
          subscriptionId: string | number | null;
          discountCode: string | null;
          usedStoreCredit: number;
          attemptPart?: PurchasePart;
          subscribe: boolean;
          setPayment: boolean;
        },
      ) => {
        const paymentForm = toFormBody({ payment_data: extras.paymentData });
        paymentForm.sort();
        const paymentKey = paymentForm.toString();
        if (paymentKey && sentPaymentDataRef.current.has(paymentKey)) {
          throw new Error(PAYMENT_ALREADY_SUBMITTED);
        }
        // At most ONE /reservate per attempt_id, whichever path asks (success callback or
        // charged recovery), across remounts and reloads of this tab.
        const attemptId = attempt.charge?.id;
        if (attemptId && !claimReservate(brandSlug, attemptId, extras.attemptPart ?? "purchase")) {
          throw new Error(RESERVATE_ALREADY_CLAIMED);
        }
        if (paymentKey) sentPaymentDataRef.current.add(paymentKey);
        return client.reservatePurchase!({
          brandSlug,
          locationSlug,
          userId: config?.userProfileId ?? profile.id,
          ...association,
          lines: subset.map((line) => ({
            id: line.id,
            type: line.type,
            amount: line.amount,
            name: line.name,
            price: line.price,
            companiesId: config?.companiesId,
            raw: rawFor(line),
          })),
          paymentTypeId,
          paymentData: extras.paymentData,
          subscriptionId: extras.subscriptionId,
          csrfToken: config?.csrfToken ?? null,
          discountCode: extras.discountCode,
          ...(extras.usedStoreCredit > 0 ? { usedStoreCredit: extras.usedStoreCredit } : {}),
          // A gift code identifies the main purchase. The separate enrollment fee keeps its own record.
          giftCode: usedStoreCredit > 0 && extras.attemptPart === "enrollment" ? null : resolvedGiftCode(),
          subscribe: extras.subscribe,
          setPayment: extras.setPayment,
          ...seats,
        });
      };

      if (splitEnrollment && enrollmentConfig) {
        const membershipId = linesSnapshot.find((line) => line.type === "membership")?.id;
        const split = await runSplitEnrollmentCheckout({
          config: enrollmentConfig,
          language,
          lines: linesSnapshot,
          membershipPayment: {
            message: paymentData,
            subscriptionId,
            recurringPayment: recurring,
          },
          discountCode: discountStatus === "ok" ? discountCode.trim() : null,
          membershipStoreCredit: membershipCredit,
          enrollmentStoreCredit: enrollmentCredit,
          saveCard: membershipPurchase ? saveCard : false,
          autoRenew: membershipPurchase ? autoRenew : false,
          logContext: {
            companyId: config?.companiesId,
            userId: profile.id,
            customerName: [profile.firstName, profile.lastName].filter(Boolean).join(" ").trim() || profile.name,
            customerEmail: profile.email,
            membershipId,
            membershipName: linesSnapshot.find((line) => line.type === "membership")?.name,
          },
          reservate: async (payload) => {
            const purchase = await reservateSubset(payload.lines, {
              paymentData: payload.paymentData,
              subscriptionId: payload.subscriptionId,
              discountCode: payload.discountCode,
              usedStoreCredit: payload.usedStoreCredit ?? 0,
              attemptPart: payload.lines.some((line) => isEnrollmentLine(line, enrollmentConfig))
                ? "enrollment" : "membership",
              subscribe: payload.subscribe,
              setPayment: payload.setPayment,
            });
            return purchase.total;
          },
          chargeEnrollment: async () => {
            setEnrollmentPhase("charging");
            if (chargeEnrollmentFee) return chargeEnrollmentFee();
            if (mockPay) {
              return { message: { mock: true, kind: "enrollment" }, recurringPayment: false };
            }
            const clientId = config?.gafapayClientId;
            const clientSecret = config?.gafapayClientSecret;
            if (!clientId || !clientSecret) {
              throw new Error(feeCopy.missingGafaPay);
            }
            return chargeEnrollmentWithSavedCard({
              order: {
                customerName: [profile.firstName, profile.lastName].filter(Boolean).join(" ").trim(),
                customerEmail: profile.email,
                customerPhone: profile.phone ?? undefined,
                lineItems: enrollmentLineItems(
                  enrollmentLine!.name,
                  roundMoney(enrollmentTotal - enrollmentCredit),
                  enrollmentLine!.id,
                ),
                currency: paymentCurrency,
              },
              generalData: {
                companiesId: config?.companiesId,
                locationsId: config?.locationId,
                adminProfilesId: null,
                usersProfilesId: config?.userProfileId,
                usersId: config?.usersId,
              },
              credentials: { clientId, clientSecret, scriptUrl: gafaPayFrontUrl },
              gafaPayFrontUrl,
              slug: selectedMethod?.slug,
              label: feeLabel,
            });
          },
        });
        setEnrollmentPhase("idle");
        if (!split.enrollmentOk) {
          // Only the explicit decline path may alert the studio to a failed charge.
          if (!split.enrollmentPayment && split.log && /card declined|tarjeta rechazada|cobro rechazado/i.test(split.notice?.error ?? "")) {
            console.error(split.log);
            warnCheckout(split.log, split.notice);
            if (split.warning) showToast(split.warning, "error");
          }
          const charged = Boolean(split.enrollmentPayment) && split.notice?.error !== PAYMENT_ALREADY_SUBMITTED;
          await checkPurchase(
            attempt, "enrollment", charged, true,
            paymentErrorTextFor(split.notice?.error, "No se pudo cobrar o registrar la matrícula."),
          );
          return;
        }
        const paidTotal = usedStoreCredit > 0
          ? roundMoney((split.membershipTotal ?? membershipExpectedTotal) +
              (split.enrollmentTotal ?? enrollmentTotal - enrollmentCredit))
          : total;
        if (usedStoreCredit > 0 && paidTotal !== total) {
          reportCreditTotalChange(paidTotal);
        }
        setThanks({
          purchaseId: undefined,
          confirmed: true,
          isWaitlist: waitlistPurchase,
          paidTotal,
          usedStoreCredit: usedStoreCredit > 0,
          reservationSnapshot,
          linesSnapshot,
        });
        if (usedStoreCredit > 0) void configQuery.refetch();
        setStoreCredit(undefined);
        resolveChargeAttempt();
        resetAfterPurchase();
        setStep("thanks");
        onCompleted?.({});
        return;
      }

      // The provider already charged. Submit the registration only once.
      const purchase = await reservateSubset(linesSnapshot, {
        paymentData: isFreeTotal ? undefined : paymentData,
        subscriptionId,
        discountCode: discountStatus === "ok" ? discountCode.trim() : null,
        usedStoreCredit,
        subscribe: membershipPurchase ? autoRenew : recurring,
        setPayment: membershipPurchase ? saveCard : recurring,
      });

      const purchaseId = purchase.purchaseId;
      const reservationId = purchase.reservationId;
      const paidTotal = usedStoreCredit > 0 && purchase.total !== undefined ? roundMoney(purchase.total) : total;
      if (usedStoreCredit > 0 && paidTotal !== total) reportCreditTotalChange(paidTotal);
      setThanks({
        purchaseId,
        reservationId,
        confirmed: true,
        isWaitlist: Boolean(purchase.isWaitlist) || waitlistPurchase,
        paidTotal,
        usedStoreCredit: usedStoreCredit > 0,
        reservationSnapshot,
        linesSnapshot,
      });
      if (usedStoreCredit > 0) void configQuery.refetch();
      setStoreCredit(undefined);
      resolveChargeAttempt();
      resetAfterPurchase();
      setStep("thanks");
      onCompleted?.({ purchaseId, reservationId });
    } catch (error) {
      const charged = chargedRef.current && !(error instanceof Error && error.message === PAYMENT_ALREADY_SUBMITTED);
      const alreadyClaimed = error instanceof Error && error.message === RESERVATE_ALREADY_CLAIMED;
      await checkPurchase(
        attempt, splitEnrollment ? "membership" : "purchase", charged, true,
        alreadyClaimed
          ? undefined
          : paymentErrorTextFor(error instanceof Error ? error.message : undefined, "No se pudo registrar la compra."),
      );
    } finally {
      setPaying(false);
    }
  }

  function purchaseLinesPayload(subset: CartLine[] = relevantLines) {
    const rawFor = (line: CartLine): Record<string, unknown> | undefined => {
      if (line.raw) return line.raw;
      const pools =
        line.type === "membership"
          ? [memberships, config?.memberships ?? []]
          : line.type === "product"
            ? [products, config?.products ?? []]
            : [combos, config?.combos ?? []];
      for (const pool of pools) {
        const hit = pool.find((item) => sameCatalogId(item.id, line.id));
        if (hit?.raw) return hit.raw;
      }
      return undefined;
    };
    return subset.map((line) => ({
      id: line.id,
      type: line.type,
      amount: line.amount,
      name: line.name,
      price: line.price,
      companiesId: config?.companiesId,
      raw: rawFor(line),
    }));
  }

  function handleGafaPaySuccess(result: GafaPaySuccess) {
    const attempt = paymentAttemptRef.current;
    const confirm = attempt?.confirm;
    if (attempt?.settlementStarted || (usedStoreCredit > 0 && !confirm)) return;
    if (!attempt) ensurePaymentAttempt();
    // Paridad con el fancy v1: `ht.payment_data = e.message` y luego
    // BuySystemStep POSTea a `/reservate` (paymentByCard / paymentByToken).
    hostedSettledRef.current = true;
    paypalFlowRef.current = false;
    if (paypalHoldTimerRef.current) {
      window.clearTimeout(paypalHoldTimerRef.current);
      paypalHoldTimerRef.current = 0;
    }
    stopPopupWatchRef.current?.();
    stopPopupWatchRef.current = null;
    const recurring = Boolean(result.recurringPayment);
    const subscriptionId = result.subscriptionId ?? null;
    if (membershipPurchase && autoRenew && !subscriptionId) {
      warnCheckout("El cobro de membresía con renovación no devolvió un subscription id.");
    }
    chargedRef.current = true;
    setChargeHold(true);
    disarmChargeAttempt(attempt?.charge);
    if (confirm) {
      void confirm(result);
      return;
    }
    void completePurchase(result.message, recurring, subscriptionId);
  }

  async function finishHostedPurchase(result: {
    purchaseId?: number | null;
    reservationId?: number;
    isWaitlist?: boolean;
    confirmed?: boolean;
  }) {
    setPendingPurchase(undefined);
    setChargeFailure(undefined);
    const paidTotal = total;
    setThanks({
      purchaseId: result.purchaseId,
      reservationId: result.reservationId,
      confirmed: result.confirmed ?? true,
      isWaitlist: Boolean(result.isWaitlist) || waitlistPurchase,
      paidTotal,
      usedStoreCredit: usedStoreCredit > 0,
      reservationSnapshot: reservation,
      linesSnapshot: relevantLines,
    });
    if (usedStoreCredit > 0) void configQuery.refetch();
    setStoreCredit(undefined);
    resolveChargeAttempt();
    resetAfterPurchase();
    setStep("thanks");
    onCompleted?.({ purchaseId: result.purchaseId, reservationId: result.reservationId });
  }

  async function handleHostedCheckout(data: unknown) {
    if (usedStoreCredit > 0) return;
    const attempt = ensurePaymentAttempt();
    if (attempt.settlementStarted) return;
    const profile = profileQuery.data;
    if (!profile || !selectedMethod || !brandSlug || !locationSlug) {
      setPaying(false);
      reportPayError("No pudimos abrir el pago. Recarga e inténtalo de nuevo.");
      return;
    }
    const checkoutToken = checkoutTokenFromHostedData(data);
    if (!checkoutToken) {
      setPaying(false);
      reportPayError("No pudimos iniciar el pago. Intenta de nuevo.");
      return;
    }

    const payload: InitialPurchasePayload = {
      brandSlug,
      locationSlug,
      userId: config?.userProfileId ?? profile.id,
      ...purchaseAssociation({
        meetingId: reservation?.meetingId,
        reservationId: linkedReservationId,
      }),
      lines: purchaseLinesPayload(chargeLines.length ? chargeLines : relevantLines),
      paymentTypeId: selectedMethod.id,
      paymentData: data,
      csrfToken: config?.csrfToken ?? null,
      discountCode: discountStatus === "ok" ? discountCode.trim() : null,
      giftCode: resolvedGiftCode(),
      checkoutToken,
      ...reservationPurchaseSeats(reservation),
      subscribe: membershipPurchase ? autoRenew : false,
      setPayment: membershipPurchase ? saveCard : false,
    };

    attempt.settlementStarted = true;
    attempt.confirm = undefined;
    setPaying(true);
    hostedAbortRef.current?.abort();
    const abort = new AbortController();
    hostedAbortRef.current = abort;
    hostedSettledRef.current = false;
    try {
      if (!client.initialPurchase || !client.pollInitialPurchaseStatus) {
        throw new Error("Esta marca no tiene configurado el pago con tarjeta.");
      }
      const pending = await client.initialPurchase(payload);
      const purchaseId = pending.purchaseId;
      const token = pending.checkoutToken?.trim() || checkoutToken;
      if (purchaseId == null) {
        throw new Error("No se pudo crear la compra pendiente.");
      }
      const done = await pollRecurrenteUntilDone({
        client,
        brandSlug,
        locationSlug,
        checkoutToken: token,
        pendingPurchaseId: purchaseId,
        signal: abort.signal,
      });
      hostedSettledRef.current = true;
      stopPopupWatchRef.current?.();
      stopPopupWatchRef.current = null;
      await finishHostedPurchase({ purchaseId, reservationId: done.reservationId });
    } catch (error) {
      await checkPurchase(
        attempt, "purchase", false, false,
        paymentErrorTextFor(error instanceof Error ? error.message : undefined, "El pago alojado no se completó."),
      );
    } finally {
      setPaying(false);
    }
  }

  function releaseHostedWait(definitiveCancellation = false) {
    if (hostedSettledRef.current) return;
    if (paypalHoldTimerRef.current) {
      window.clearTimeout(paypalHoldTimerRef.current);
      paypalHoldTimerRef.current = 0;
    }
    paypalFlowRef.current = false;
    hostedAbortRef.current?.abort();
    hostedAbortRef.current = null;
    stopPopupWatchRef.current?.();
    stopPopupWatchRef.current = null;
    if (definitiveCancellation) {
      if (paymentAttemptRef.current && !paymentAttemptRef.current.settlementStarted) {
        paymentAttemptRef.current.confirm = undefined;
      }
      if (!paymentAttemptRef.current?.settlementStarted) setPaying(false);
      return;
    }
    if (!settleUnconfirmedPayment()) setPaying(false);
  }

  function onHostedPopupClosed() {
    if (hostedSettledRef.current) return;
    // PayPal: la ventana se cierra al pagar. Esperamos onAuthorize/onCancel.
    if (paypalFlowRef.current) {
      if (paypalHoldTimerRef.current) window.clearTimeout(paypalHoldTimerRef.current);
      paypalHoldTimerRef.current = window.setTimeout(() => {
        paypalHoldTimerRef.current = 0;
        if (hostedSettledRef.current || chargedRef.current) return;
        releaseHostedWait();
      }, PAYPAL_CLOSE_HOLD_MS);
      return;
    }
    releaseHostedWait();
  }

  function startHostedPopupWatch(options?: { missMs?: number; missMessage?: string }) {
    if (stopPopupWatchRef.current) return;
    hostedSettledRef.current = false;
    stopPopupWatchRef.current = watchNextPopup(() => {
      onHostedPopupClosed();
    }, options?.missMs
      ? {
          missMs: options.missMs,
          onMiss: () => {
            releaseHostedWait();
            if (!paymentAttemptRef.current?.settlementStarted) {
              reportPayError(options.missMessage ?? "No pudimos abrir el pago. Intenta de nuevo.");
            }
          },
        }
      : undefined);
  }

  /**
   * Mismas reglas que `/reservate` (primera vez, tope de compras, membresía
   * ya activa) pero sin cargo. Si Buq responde 422, no se abre GafaPay.
   */
  /** Pregunta a Buq por un subconjunto del carrito (sin cobro). */
  async function previewLines(subset: CartLine[]) {
    if (!client.previewPurchase) return;
    const profile = profileQuery.data;
    if (!profile || !brandSlug || !locationSlug) {
      throw new Error("No pudimos completar la compra. Recarga e inténtalo de nuevo.");
    }
    const paymentTypeId = selectedMethod?.id ?? paymentMethods[0]?.id ?? 0;
    const membership = cartHasMembership(subset);
    await client.previewPurchase({
      brandSlug,
      locationSlug,
      userId: config?.userProfileId ?? profile.id,
      ...purchaseAssociation({
        meetingId: reservation?.meetingId,
        reservationId: linkedReservationId,
      }),
      lines: purchaseLinesPayload(subset),
      paymentTypeId,
      csrfToken: config?.csrfToken ?? null,
      discountCode: null,
      giftCode: null,
      subscribe: membership ? autoRenew : false,
      setPayment: membership ? saveCard : false,
      seatObjectId: reservation?.seatObjectId,
    });
  }

  /**
   * Buq rechazó el carrito por una regla de producto: averigua qué línea fue,
   * la saca del carrito (también del guardado) y avisa solo de esa. Devuelve
   * true si quedó algo válido para seguir pagando.
   */
  async function purgeRejectedLines(
    err: unknown,
  ): Promise<{ kept: boolean; message: string; drop: () => void } | null> {
    if (!isEligibilityRejection(err) || relevantLines.length === 0) return null;
    const { bad, error } = await findIneligibleLines(relevantLines, err, (line) => previewLines([line]));
    if (!bad.length) return null;
    const names = bad.map((line) => line.name).join(", ");
    const reason = purchaseRuleMessage(error);
    const kept = bad.length < relevantLines.length;
    return {
      kept,
      message: kept ? `Quitamos ${names} de tu carrito. ${reason}` : reason,
      // El que llama avisa primero y luego borra: borrar re-renderiza el carrito.
      drop: () => bad.forEach((line) => removeItem(line.key)),
    };
  }

  async function assertCanPurchase(redeemStoreCredit = false) {
    const credit = redeemStoreCredit ? usedStoreCredit : 0;
    if (!client.previewPurchase) {
      if (credit > 0) throw new Error(creditCopy.validationFailed);
      return true;
    }
    const profile = profileQuery.data;
    if (!profile || !brandSlug || !locationSlug) {
      throw new Error("No pudimos completar la compra. Recarga e inténtalo de nuevo.");
    }
    const key = cartPurchaseKey(relevantLines);
    const hasExtras =
      (discountStatus === "ok" && discountCode.trim().length > 0) || Boolean(resolvedGiftCode()) || credit > 0;
    if (!hasExtras && purchaseClearKey.current === key) return true;
    const paymentTypeId = selectedMethod?.id ?? paymentMethods[0]?.id ?? 0;
    const purchaseContext = {
      brandSlug,
      locationSlug,
      userId: config?.userProfileId ?? profile.id,
      ...purchaseAssociation({
        meetingId: reservation?.meetingId,
        reservationId: linkedReservationId,
      }),
      paymentTypeId,
      csrfToken: config?.csrfToken ?? null,
      ...reservationPurchaseSeats(reservation),
    };
    const splitCredit = credit > 0 && splitEnrollment;
    const mainCredit = splitCredit ? membershipCredit : credit;
    const result = await client.previewPurchase({
      ...purchaseContext,
      lines: purchaseLinesPayload(!splitCredit && (credit > 0 || !chargeLines.length) ? relevantLines : chargeLines),
      discountCode: discountStatus === "ok" ? discountCode.trim() : null,
      giftCode: resolvedGiftCode(),
      ...(mainCredit > 0 ? { usedStoreCredit: mainCredit } : {}),
      subscribe: membershipPurchase ? autoRenew : false,
      setPayment: membershipPurchase ? saveCard : false,
    });
    if (credit > 0) {
      if (creditPaymentKeyRef.current !== creditPaymentKey) return false;
      const expectedEnrollment = roundMoney(enrollmentTotal - enrollmentCredit);
      const enrollmentResult = splitCredit && enrollmentLine
        ? await client.previewPurchase({
            ...purchaseContext,
            lines: purchaseLinesPayload([enrollmentLine]),
            ...(enrollmentCredit > 0 ? { usedStoreCredit: enrollmentCredit } : {}),
            subscribe: false,
            setPayment: false,
          })
        : undefined;
      if (creditPaymentKeyRef.current !== creditPaymentKey) return false;
      const expectedMain = splitCredit ? membershipExpectedTotal : expectedTotal;
      const actualMain = roundMoney(result?.total ?? expectedMain);
      const actualEnrollment = splitCredit ? roundMoney(enrollmentResult?.total ?? expectedEnrollment) : 0;
      if (actualMain !== expectedMain || (splitCredit && actualEnrollment !== expectedEnrollment)) {
        setServerCreditTotal({ key: creditPaymentKey, total: roundMoney(actualMain + actualEnrollment) });
        return false;
      }
    }
    if (!hasExtras) purchaseClearKey.current = key;
    return true;
  }

  // Al entrar a pagar (membresía que sigue en el catálogo, o carrito ya armado)
  // las reglas corren antes de pintar la tarjeta.
  useEffect(() => {
    if (purchaseNotice || step !== "pay" || pendingPurchase) return;
    if (mockPay) {
      purchaseClearKey.current = purchaseKey;
      setPurchaseChecking(false);
      return;
    }
    if (!client.previewPurchase || !isSignedIn || !profileQuery.data) return;
    if (!brandSlug || !locationSlug || relevantLines.length === 0) return;
    if (configQuery.isLoading || configQuery.isError) return;
    if (purchaseClearKey.current === purchaseKey) {
      setPurchaseChecking(false);
      return;
    }
    let cancelled = false;
    setPurchaseChecking(true);
    void assertCanPurchase()
      .then(() => {
        if (cancelled) return;
        setPurchaseChecking(false);
      })
      .catch(async (err: unknown) => {
        if (cancelled) return;
        const purged = await purgeRejectedLines(err).catch(() => null);
        if (cancelled) return;
        setPurchaseChecking(false);
        if (purged?.kept) {
          // Lo válido sigue: el efecto vuelve a correr con el carrito limpio.
          showToast(purged.message, "error");
          purged.drop();
          return;
        }
        setPurchaseNotice({ title: "Lo sentimos", message: purged?.message ?? purchaseRuleMessage(err) });
        purged?.drop();
      });
    return () => {
      cancelled = true;
      if (!mockPay) setPurchaseChecking(false);
    };
    // assertCanPurchase lee el carrito y la config de este render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    mockPay,
    purchaseNotice,
    step,
    pendingPurchase,
    isSignedIn,
    profileQuery.data,
    brandSlug,
    locationSlug,
    configQuery.isLoading,
    configQuery.isError,
    client,
    purchaseKey,
  ]);

  async function proceedToPay() {
    if (paying || payActionRef.current) return;
    payActionRef.current = true;
    try {
      const attempt = paymentAttemptRef.current;
      if (pendingPurchase && attempt?.settlementStarted) {
        setPaying(true);
        try {
          // Same attempt_id still without a final answer: ask GafaPay again before the history.
          const charge = attempt.charge;
          if (charge && !pendingPurchase.charged && isChargeUnresolved(charge)) {
            setConfirmingPayment(true);
            const settled = await settleByChargeStatus(attempt, pendingPurchase.part, charge, "unconfirmed");
            if (settled.done) return;
          }
          await checkPurchase(attempt, pendingPurchase.part, pendingPurchase.charged, false, pendingPurchase.error);
        } finally {
          setConfirmingPayment(false);
          setPaying(false);
        }
        return;
      }
      if (attempt?.confirm || attempt?.settlementStarted) return;
      if (invalidCreditInput || belowCardMinimum || needsDirectMethod || creditTotalDiffers || waitingOnGift ||
          (usedStoreCredit > 0 && discountStatus === "checking")) return;
      ensurePaymentAttempt();
      await performPayment();
    } finally {
      payActionRef.current = false;
    }
  }

  async function performPayment() {
    if (!client.reservatePurchase && (isFreeTotal || selectedMethod?.slug !== "recurrente")) {
      reportPayError("No pudimos completar la compra. Recarga e inténtalo de nuevo.");
      return;
    }
    if (isFreeTotal) {
      setPaying(true);
      try {
        if (!await assertCanPurchase(true)) {
          setPaying(false);
          return;
        }
      } catch (err) {
        setPaying(false);
        reportPayError(err instanceof Error ? err.message : "No pudimos completar la compra.");
        return;
      }
      if (usedStoreCredit > 0) {
        priorPurchasesRef.current = await client.listUserPurchases(brandSlug!)
          .then((items) => new Set(items.map((item) => item.id)))
          .catch(() => null);
        if (creditPaymentKeyRef.current !== creditPaymentKey) {
          setPaying(false);
          return;
        }
        chargeStartedRef.current = Date.now();
      }
      await completePurchase(undefined);
      return;
    }
    if (!paymentReady && !mockPay) {
      reportPayError("El formulario de pago todavía no está listo.");
      return;
    }
    if (paypalFlowRef.current && selectedMethod?.slug === "paypal") {
      return;
    }
    setPaying(true);
    try {
      if (!await assertCanPurchase(true)) {
        setPaying(false);
        return;
      }
    } catch (err) {
      const purged = await purgeRejectedLines(err).catch(() => null);
      setPaying(false);
      if (purged && !purged.kept) {
        setPurchaseNotice({ title: "Lo sentimos", message: purged.message });
        purged.drop();
        return;
      }
      reportPayError(purged?.message ?? (err instanceof Error ? err.message : "No pudimos completar la compra."));
      purged?.drop();
      return;
    }
    if (mockPay) {
      priorPurchasesRef.current = await client.listUserPurchases(brandSlug!)
        .then((items) => new Set(items.map((item) => item.id)))
        .catch(() => null);
      if (usedStoreCredit > 0 && creditPaymentKeyRef.current !== creditPaymentKey) {
        setPaying(false);
        return;
      }
      chargeStartedRef.current = Date.now();
      preparePaymentConfirmation();
      handleGafaPaySuccess({
        message: { mock: true, kind: "membership" },
        subscriptionId: membershipPurchase && autoRenew ? "sub_mock_membership" : null,
        recurringPayment: Boolean(membershipPurchase && autoRenew),
      });
      return;
    }
    if (selectedMethod?.slug === "recurrente") {
      startHostedPopupWatch();
    } else if (selectedMethod?.slug === "paypal") {
      paypalFlowRef.current = true;
      startHostedPopupWatch({
        missMs: 4000,
        missMessage: "No pudimos abrir PayPal. Intenta de nuevo.",
      });
    }
    // Stripe/Conekta: la confirmación vive en el widget de GafaPay.
    try {
      if (membershipPurchase) {
        const root = document.querySelector(".gafa-checkout-paymount__island");
        if (!root || !await syncGafaPayMembershipToggles(root, { saveCard, autoRenew })) {
          warnCheckout("No se verificaron las opciones de membresía; se bloqueó el cobro.");
          setPaying(false);
          reportPayError("No pudimos activar las opciones de la membresía. Intenta de nuevo.");
          return;
        }
      }
      priorPurchasesRef.current = await client.listUserPurchases(brandSlug!)
        .then((items) => new Set(items.map((item) => item.id)))
        .catch(() => null);
      if (usedStoreCredit > 0 && creditPaymentKeyRef.current !== creditPaymentKey) {
        releaseHostedWait();
        setPaying(false);
        return;
      }
      chargeStartedRef.current = Date.now();
      preparePaymentConfirmation();
      armStripeCharge(true);
      const triggered = await triggerGafaPayConfirm(selectedMethod?.slug ?? "");
      if (!triggered) {
        if (paymentAttemptRef.current) paymentAttemptRef.current.confirm = undefined;
        paypalFlowRef.current = false;
        stopPopupWatchRef.current?.();
        stopPopupWatchRef.current = null;
        setPaying(false);
        reportPayError(
          selectedMethod?.slug === "paypal"
            ? "No pudimos abrir PayPal. Intenta de nuevo."
            : selectedMethod?.slug === "recurrente"
              ? "No pudimos abrir el pago. Intenta de nuevo."
              : "El procesador de pago aún no está listo. Intenta de nuevo.",
        );
      }
    } catch (err) {
      if (settleUnconfirmedPayment()) return;
      paypalFlowRef.current = false;
      setPaying(false);
      const raw = err instanceof Error ? err.message : "";
      reportPayError(
        /is not a function/i.test(raw)
          ? "El procesador de pago aún no está listo. Intenta de nuevo."
          : raw || "No pudimos iniciar el pago. Intenta de nuevo.",
      );
    }
  }

  function ensurePaymentAttempt(): PaymentAttempt {
    const current = paymentAttemptRef.current;
    if (current && (current.key === creditPaymentKey || current.settlementStarted || current.confirm)) return current;
    const attempt: PaymentAttempt = {
      key: creditPaymentKey,
      reference: typeof crypto.randomUUID === "function"
        ? crypto.randomUUID()
        : Array.from(crypto.getRandomValues(new Uint32Array(4)), (value) => value.toString(16).padStart(8, "0")).join(""),
      recover: recoverPurchase,
      settlementStarted: false,
    };
    paymentAttemptRef.current = attempt;
    return attempt;
  }

  /**
   * Stripe card charge: one attempt_id per Pagar click (fresh=true). GafaPay's own submit
   * (onStart) only arms one if the click did not already. GafaPayFront adds nothing itself:
   * the fetch wrapper puts attempt_id on the charge request while it is armed.
   */
  function armStripeCharge(fresh = false) {
    const attempt = paymentAttemptRef.current;
    if (!attempt || selectedMethod?.slug !== "stripe" || !brandSlug) return;
    if (!fresh && attempt.charge && armedChargeAttempt() === attempt.charge) return;
    disarmChargeAttempt(attempt.charge);
    attempt.charge = armChargeAttempt({
      amount: splitEnrollment ? membershipExpectedTotal : total,
    });
  }

  function preparePaymentConfirmation() {
    const attempt = ensurePaymentAttempt();
    if (attempt.settlementStarted || attempt.confirm) return;
    attempt.confirm = (result) => completePurchase(
      result.message,
      Boolean(result.recurringPayment),
      result.subscriptionId ?? null,
    );
  }

  function handlePayClick() {
    setChargeFailure(undefined);
    if (pendingPurchase) {
      void proceedToPay();
      return;
    }
    if (reviewingPurchase || purchaseNotice || creditTotalDiffers) return;
    if (!relevantLines.length) {
      reportPayError("Agrega un paquete o membresía para continuar.");
      return;
    }
    if (waitingOnTerms) {
      setTermsPromptOpen(true);
      return;
    }
    if (!canPay) {
      if (waitingOnGift) {
        reportPayError("Revisa el código de GiftCard.");
        return;
      }
      if (!isFreeTotal && !paymentReady) {
        reportPayError("El formulario de pago todavía no está listo.");
      }
      return;
    }
    void proceedToPay();
  }

  function acceptTermsAndPay() {
    setTermsAccepted(true);
    setTermsAttention(false);
    setTermsPromptOpen(false);
    void proceedToPay();
  }

  const blockDismiss = (chargeHold || paying) && step !== "thanks" && !pendingPurchase;

  function requestClose() {
    if (blockDismiss || payActionRef.current) return;
    onClose();
  }

  return (
    <>
    <SdkBodyOverlay
      className="gafa-checkout-overlay"
      role="dialog"
      aria-modal="true"
      aria-labelledby="gafa-checkout-title"
      data-gafa-membership-options={showMembershipOptions ? "true" : undefined}
      data-charge-hold={blockDismiss ? "true" : undefined}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && step !== "thanks") requestClose();
      }}
    >
      <ToastHost />
      <div className="gafa-checkout" data-step={purchaseNotice ? "blocked" : step}>
        {blockDismiss ? null : (
          <button className="gafa-checkout__close" type="button" aria-label="Cerrar" onClick={requestClose}>
            <CloseIcon />
          </button>
        )}

        {purchaseNotice ? (
          <div className="gafa-checkout-block" role="alert">
            <div className="gafa-checkout-block__copy">
              <h2 id="gafa-checkout-title">{purchaseNotice.title}</h2>
              <p>{purchaseNotice.message}</p>
            </div>
            <button className="gafa-sdk-button gafa-checkout__cta" type="button" onClick={requestClose}>
              Cerrar
            </button>
          </div>
        ) : step !== "thanks" ? (
          <div className="gafa-checkout__layout">
            <section className="gafa-checkout__main">
              {reservation ? (
                <div className="gafa-checkout__context">
                  <span className="gafa-checkout__context-dot" aria-hidden="true" />
                  <span className="gafa-checkout__context-text">
                    {reservation.serviceName ?? reservation.meetingName} ·{" "}
                    {formatMeetingWhen(reservation.startsAt, reservation.timezone)}
                  </span>
                  {blockDismiss ? null : <RemoveClassButton onClick={dropPendingClass} />}
                </div>
              ) : null}

              <header className="gafa-checkout__hero">
                {step === "auth" ? <StudioLogo client={client} brandSlug={brandSlug} alt="" /> : null}
                <h2 id="gafa-checkout-title">
                  {step === "auth"
                    ? AUTH_COPY[authStage].title
                    : step === "shop"
                      ? reservation
                        ? waitlistPurchase
                          ? "Compra para la lista de espera"
                          : "Compra para reservar"
                        : "Elige tu plan"
                      : "Pago"}
                </h2>
                {step !== "pay" || usedStoreCredit === 0 ? (
                  <p>
                    {step === "auth"
                      ? AUTH_COPY[authStage].description
                      : step === "shop"
                        ? reservation
                          ? waitlistPurchase
                            ? "Al pagar te sumamos a la lista de espera y se descuenta el crédito."
                            : guestPackMissing
                              ? classCombos.length
                                ? `Para reservar ${guestSeatCount} lugares necesitas un paquete de esta clase con al menos ${guestSeatCount} créditos. Elige uno de la lista.`
                                : `Para reservar ${guestSeatCount} lugares necesitas un paquete de esta clase con al menos ${guestSeatCount} créditos. No hay paquetes en línea para esta clase; escríbele al estudio.`
                              : "Estos son los planes que aplican para esta clase."
                          : "Agrega paquetes o membresías."
                        : isFreeTotal
                          ? "El total es $0. Confirma el pedido."
                          : "Revisa tu pedido y paga de forma segura. Si quieres agregar más, vuelve al paso anterior."}
                  </p>
                ) : null}
              </header>

                {step === "pay" && usedStoreCredit > 0 && !isFreeTotal && !creditTotalDiffers && !reviewingPurchase ? (
                  <div className="gafa-checkout-credit-notice">
                    <strong>{creditCopy.fromCredit(checkoutMoney(usedStoreCredit))}</strong>
                    <p>{creditCopy.remainder(checkoutMoney(total))}</p>
                  </div>
                ) : null}

              {step === "auth" ? (
                <div className="gafa-checkout-auth">
                  <AuthWidget
                    client={client}
                    captcha={captcha}
                    brandSlug={brandSlug}
                    initialView="login"
                    hideHeader
                    onStageChange={setAuthStage}
                    onAuthenticated={() => {
                      // El plan ya está en el carrito: tras login/registro se
                      // paga, no se vuelve al catálogo. stayOnPay cubre el
                      // refetch de perfil (invitado → socio).
                      stayOnPayRef.current = true;
                      void profileQuery.refetch().finally(() => setStep("pay"));
                    }}
                  />
                </div>
              ) : step === "shop" ? (
                <>
                  {catalogNotice ? (
                    <div className="gafa-checkout-notice" role="status">
                      {catalogNotice}
                    </div>
                  ) : null}
                  <div className="gafa-checkout__toolbar">
                    {combos.length || memberships.length || products.length ? (
                    <div className="gafa-checkout-tabs" role="tablist" aria-label="Tipo de producto">
                      {combos.length ? (
                      <button
                        type="button"
                        role="tab"
                        aria-selected={tab === "packages"}
                        data-active={tab === "packages" ? "true" : undefined}
                        onClick={() => setTab("packages")}
                      >
                        Paquetes
                        <em>{combos.length}</em>
                      </button>
                      ) : null}
                      {memberships.length ? (
                      <button
                        type="button"
                        role="tab"
                        aria-selected={tab === "memberships"}
                        data-active={tab === "memberships" ? "true" : undefined}
                        onClick={() => setTab("memberships")}
                      >
                        Membresías
                        <em>{memberships.length}</em>
                      </button>
                      ) : null}
                      {products.length ? (
                      <button
                        type="button"
                        role="tab"
                        aria-selected={tab === "products"}
                        data-active={tab === "products" ? "true" : undefined}
                        onClick={() => setTab("products")}
                      >
                        Productos
                        <em>{products.length}</em>
                      </button>
                      ) : null}
                    </div>
                    ) : null}

                    <label className="gafa-checkout-search">
                      <svg width="13" height="13" viewBox="0 0 14 14" fill="none" aria-hidden="true">
                        <circle cx="6" cy="6" r="4.4" stroke="currentColor" strokeWidth="1.4" />
                        <path d="M9.4 9.4L13 13" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
                      </svg>
                      <input
                        value={query}
                        onChange={(event) => setQuery(event.target.value)}
                        placeholder="Buscar"
                        aria-label="Buscar en todo el catálogo"
                      />
                    </label>
                  </div>

                  {catalogBusy ? (
                    <CatalogSkeleton />
                  ) : searchGroups ? (
                    <div className="gafa-checkout-results">
                      {searchGroups.map((group) => (
                        <section key={group.key}>
                          <h3 className="gafa-checkout-results__title">
                            {group.label} <span>{group.items.length}</span>
                          </h3>
                          <div className="gafa-checkout-grid">
                            {group.items.map((item) => (
                              <ProductCard
                                key={`${item.type}-${item.id}`}
                                item={item}
                                currency={currency}
                                inCartAmount={amountInCart(relevantLines, item)}
                                onAdd={() => handleAdd(item)}
                              />
                            ))}
                          </div>
                        </section>
                      ))}
                    </div>
                  ) : (
                    <div className="gafa-checkout-grid">
                      {catalogItems.map((item) => (
                        <ProductCard
                          key={`${item.type}-${item.id}`}
                          item={item}
                          currency={currency}
                          inCartAmount={amountInCart(relevantLines, item)}
                          onAdd={() => handleAdd(item)}
                        />
                      ))}
                    </div>
                  )}

                  {!catalogBusy &&
                  ((configQuery.isError && !combos.length && !memberships.length && catalogQuery.isError) ||
                    (!classAttached && catalogQuery.isError && !combos.length && !memberships.length)) ? (
                    <p className="gafa-sdk-state gafa-sdk-state--error">
                      No pudimos cargar el catálogo de esta sede.
                    </p>
                  ) : null}

                  {!catalogBusy &&
                  !catalogQuery.isError &&
                  !(configQuery.isError && !combos.length && !memberships.length) &&
                  (search ? searchTotal === 0 : catalogItems.length === 0) ? (
                    <p className="gafa-sdk-state">
                      {search
                        ? "Nada coincide con tu búsqueda."
                        : tab === "packages"
                          ? classAttached
                            ? "Esta clase no tiene paquetes disponibles."
                            : "No hay paquetes disponibles."
                          : tab === "memberships"
                            ? classAttached
                              ? "Esta clase no tiene membresías disponibles."
                              : "No hay membresías disponibles."
                            : "No hay productos disponibles."}
                    </p>
                  ) : null}
                </>
              ) : pendingPurchase ? (
                <CheckoutPurchaseNotice
                  key={pendingPurchase.reference}
                  reference={pendingPurchase.reference}
                  charged={pendingPurchase.charged}
                  error={pendingPurchase.error}
                  copy={creditCopy}
                  client={client}
                  brandSlug={brandSlug}
                  accountId={profileQuery.data?.id}
                />
              ) : creditTotalDiffers ? (
                <p className="gafa-sdk-state gafa-sdk-state--error" role="alert">
                  {creditCopy.totalChanged(checkoutMoney(total))}
                </p>
              ) : reviewingPurchase ? (
                <PaySkeleton withMethods={!isFreeTotal} label="Revisando tu compra…" />
              ) : isFreeTotal ? (
                <div className="gafa-checkout-free" role="status">
                  <span className="gafa-checkout-free__mark" aria-hidden="true">
                    <svg width="16" height="16" viewBox="0 0 14 14" fill="none">
                      <path
                        d="M2 7.5L5.5 11L12 3.5"
                        stroke="currentColor"
                        strokeWidth="1.8"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    </svg>
                  </span>
                  <div>
                    <strong>{usedStoreCredit > 0 ? creditCopy.fullyCovered : "Pedido cubierto"}</strong>
                    {usedStoreCredit === 0 ? <p>No hace falta tarjeta ni PayPal.</p> : null}
                  </div>
                </div>
              ) : (
                <>
                {chargeFailure ? (
                  <div className="gafa-sdk-state gafa-sdk-state--error gafa-checkout-charge-failure" role="alert">
                    {chargeFailure}
                  </div>
                ) : null}
                <PayPanel
                  methods={paymentMethods}
                  selectedMethodId={selectedMethodId}
                  onSelectMethod={(id) => {
                    if (paymentLocked) return;
                    setSelectedMethodId(id);
                  }}
                  configLoading={configQuery.isLoading}
                  config={config}
                  currencyCode={paymentCurrency}
                  gafaPayFrontUrl={gafaPayFrontUrl}
                  lines={providerLines}
                  discountAmount={discountAmount}
                  storeCreditChargeTotal={usedStoreCredit > 0 ? (splitEnrollment ? membershipExpectedTotal : total) : undefined}
                  mockPay={mockPay}
                  enrollmentLabel={enrollmentLine ? feeLabel : undefined}
                  customer={{
                    email: profileQuery.data?.email,
                    firstName: profileQuery.data?.firstName,
                    lastName: profileQuery.data?.lastName,
                    phone: profileQuery.data?.phone ?? undefined,
                  }}
                  onSuccess={handleGafaPaySuccess}
                  onHostedCheckout={handleHostedCheckout}
                  onHostedClose={releaseHostedWait}
                  onStart={() => {
                    preparePaymentConfirmation();
                    armStripeCharge();
                    setPaying(true);
                    if (selectedMethod?.slug === "paypal") paypalFlowRef.current = true;
                    if (selectedMethod?.slug === "recurrente" || selectedMethod?.slug === "paypal") {
                      startHostedPopupWatch();
                    }
                  }}
                  onReadyChange={setPaymentReady}
                  paypalBusy={selectedMethod?.slug === "paypal" && paying}
                  paypalLocked={selectedMethod?.slug === "paypal" && (waitingOnTerms || invalidCreditInput)}
                  onPaypalLockedClick={() => {
                    if (invalidCreditInput) return;
                    setTermsPromptOpen(true);
                    setTermsAttention(true);
                  }}
                  onError={async (message) => {
                    if (isPaypalCheckoutCancelMessage(message)) {
                      releaseHostedWait(true);
                      return;
                    }
                    if (await settleGatewayError(message)) return;
                    paypalFlowRef.current = false;
                    if (paypalHoldTimerRef.current) {
                      window.clearTimeout(paypalHoldTimerRef.current);
                      paypalHoldTimerRef.current = 0;
                    }
                    setPaying(false);
                    reportPayError(message);
                  }}
                  membershipOptions={
                    membershipPurchase
                      ? {
                          saveCard,
                          autoRenew,
                          open: membershipOptsOpen,
                          visible: showMembershipOptions,
                          onToggle: () => setMembershipOptsOpen((current) => !current),
                          onSaveCard: setSaveCard,
                          onAutoRenew: setAutoRenew,
                        }
                      : undefined
                  }
                  payCta={
                    selectedMethod?.slug === "recurrente"
                      ? {
                          label: checkoutCopy.pay(checkoutMoney(total)),
                          busyLabel: "Esperando el pago…",
                          busy: paying,
                          disabled:
                            paying ||
                            invalidCreditInput ||
                            relevantLines.length === 0 ||
                            (!waitingOnTerms && !canPay),
                          onClick: handlePayClick,
                        }
                      : undefined
                  }
                />
                </>
              )}
              {needsDirectMethod && !pendingPurchase ? <p role="status">{creditCopy.directPayment}</p> : null}
            </section>

            <aside
              className="gafa-checkout__cart"
              aria-label="Tu pedido"
              data-open={cartOpen ? "true" : undefined}
            >
              {/* Solo movil: el carrito vive como barra fija abajo. Sin esto el
                  total y "Ir a pagar" quedaban debajo de todo el catalogo y
                  habia que scrollear a ciegas para pagar. */}
              <button
                className="gafa-checkout__cart-toggle"
                type="button"
                aria-expanded={cartOpen}
                aria-label={cartOpen ? "Ocultar productos del carrito" : "Ver productos del carrito"}
                onClick={() => setCartOpen((value) => !value)}
              >
                <span>
                  {cartCount === 0
                    ? "Carrito vacío"
                    : `${cartCount} ${cartCount === 1 ? "artículo" : "artículos"}`}
                </span>
                <strong>{checkoutMoney(total)}</strong>
                <svg width="12" height="12" viewBox="0 0 14 14" fill="none" aria-hidden="true">
                  <path d="M2 9L7 4l5 5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </button>

              <div className="gafa-checkout__cart-head">
                <h3>{resolvedLocationName ?? "Tu pedido"}</h3>
                {cartCount ? (
                  <span>
                    {cartCount} {cartCount === 1 ? "artículo" : "artículos"}
                  </span>
                ) : null}
              </div>

              {reservation ? (
                <div className="gafa-checkout__reserve-chip">
                  <div className="gafa-checkout__reserve-chip-text">
                    <strong>{reservation.serviceName ?? reservation.meetingName}</strong>
                    <small>
                      {formatMeetingWhen(reservation.startsAt, reservation.timezone)}
                      {reservationSeatCaption(reservation)}
                    </small>
                  </div>
                  {blockDismiss || paymentLocked ? null : <RemoveClassButton onClick={dropPendingClass} />}
                </div>
              ) : null}

              {reviewingDirect && relevantLines.length === 0 ? (
                <div className="gafa-checkout-line-skel" aria-busy="true" aria-live="polite">
                  <span className="gafa-sr-only">Agregando tu plan…</span>
                  <span className="gafa-skeleton gafa-checkout-line-skel__name" aria-hidden="true" />
                  <span className="gafa-skeleton gafa-checkout-line-skel__meta" aria-hidden="true" />
                  <span className="gafa-skeleton gafa-checkout-line-skel__controls" aria-hidden="true" />
                </div>
              ) : relevantLines.length === 0 ? (
                <div className="gafa-checkout__empty">
                  <svg width="34" height="34" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                    <path
                      d="M4 6h2l2.2 10.4A1.6 1.6 0 0 0 9.77 17.7h7.06a1.6 1.6 0 0 0 1.56-1.25L20 9H7"
                      stroke="currentColor"
                      strokeWidth="1.5"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                    <circle cx="10" cy="20.4" r="1.15" fill="currentColor" />
                    <circle cx="16.4" cy="20.4" r="1.15" fill="currentColor" />
                  </svg>
                  <p>Tu carrito está vacío</p>
                  <small>Agrega algo del catálogo para continuar.</small>
                </div>
              ) : (
                <ul className="gafa-checkout__lines" inert={paymentLocked}>
                  {relevantLines.map((line) => {
                    const lockedLine = Boolean(line.locked || isEnrollmentLine(line, enrollmentConfig));
                    return (
                    <li key={line.key} data-enrollment={lockedLine ? "true" : undefined}>
                      <div className="gafa-checkout__line-info">
                        <strong>{line.name}</strong>
                        {line.expirationLabel ? <span>{line.expirationLabel}</span> : null}
                      </div>
                      <div className="gafa-checkout__line-actions">
                        {lockedLine ? (
                          <span className="gafa-checkout__stepper" aria-label={`Cantidad de ${line.name}`}>
                            <span>1</span>
                          </span>
                        ) : (
                          <LineQty line={line} onSetAmount={setAmount} />
                        )}
                        <strong className="gafa-checkout__line-price">
                          {checkoutMoney(line.price * line.amount)}
                        </strong>
                        {lockedLine ? (
                          <span className="gafa-checkout__line-lock" title="Se quita si quitas la membresía">
                            fijo
                          </span>
                        ) : (
                        <button
                          className="gafa-checkout__line-remove"
                          type="button"
                          aria-label={`Eliminar ${line.name}`}
                          onClick={() => removeItem(line.key)}
                        >
                          <CloseIcon size={11} strokeWidth={1.5} />
                        </button>
                        )}
                      </div>
                    </li>
                    );
                  })}
                </ul>
              )}

              {step === "pay" ? (
                <div className="gafa-checkout__extras" inert={paymentLocked}>
                  {storeCreditEnabled ? (
                    <CheckoutStoreCredit
                      key={creditShopper}
                      balance={creditBalance}
                      max={creditMax}
                      amount={usedStoreCredit}
                      requested={requestedCredit}
                      total={total}
                      minimumNotice={minimumNotice}
                      currency={creditCurrency}
                      formatter={creditFormatter}
                      copy={creditCopy}
                      locked={paymentLocked}
                      invalid={invalidCreditInput}
                      onChange={(amount) => setStoreCredit({ shopper: creditShopper, amount })}
                      onInvalidChange={(invalid) => setInvalidCreditShopper(invalid ? creditShopper : undefined)}
                    />
                  ) : null}
                  {config?.discountCodesEnabled !== false && client.checkDiscountCode ? (
                    <PromoDisclosure
                      kind="discount"
                      linkLabel="¿Tienes un código de descuento?"
                      open={discountOpen}
                      onToggle={() => setDiscountOpen((v) => !v)}
                      value={discountCode}
                      onChange={(value) => {
                        setDiscountCode(value);
                        if (discountStatus === "error") {
                          setDiscountStatus("idle");
                          setDiscountError(undefined);
                        }
                      }}
                      onApply={applyDiscount}
                      status={discountStatus}
                      hint={
                        discountStatus === "ok"
                          ? (discountLabel ?? "Descuento aplicado")
                          : discountStatus === "error"
                            ? (discountError ?? "Código no válido")
                            : undefined
                      }
                    />
                  ) : null}

                  {config?.giftCardsEnabled ? (
                    <PromoDisclosure
                      kind="gift"
                      linkLabel="Convertir en GiftCard"
                      open={convertGift}
                      onToggle={() => {
                        const next = !convertGift;
                        setConvertGift(next);
                        if (next) {
                          void assignGeneratedGiftCode();
                          return;
                        }
                        giftTypingRef.current = false;
                        giftCheckSeq.current += 1;
                        setGiftCode("");
                        setGiftStatus("idle");
                        setGiftHint(undefined);
                      }}
                      value={giftCode}
                      onChange={(value) => {
                        giftTypingRef.current = true;
                        setGiftStatus("checking");
                        setGiftHint("revisando…");
                        setGiftCode(value.toUpperCase());
                      }}
                      onApply={assignGeneratedGiftCode}
                      status={giftStatus}
                      hint={giftHint}
                      info="Convierte esta compra en una GiftCard para regalar. El código se activa al pagar y se canjea en el estudio."
                      persistField
                      inputLabel="Código de GiftCard"
                      applyAriaLabel="Generar otro código"
                      applyLabel={<RefreshGiftIcon />}
                    />
                  ) : null}

                  {hasTerms ? (
                    <CheckField
                      className="gafa-checkout__terms"
                      attention={termsAttention || termsPromptOpen}
                      checked={termsAccepted}
                      onChange={(next) => {
                        setTermsAccepted(next);
                        if (next) setTermsAttention(false);
                      }}
                    >
                      Acepto los{" "}
                      <a href={config!.termsConditionsLink!} target="_blank" rel="noreferrer">
                        términos y condiciones
                      </a>
                    </CheckField>
                  ) : null}
                </div>
              ) : null}

              {(step === "pay" || step === "auth") && !paymentLocked ? (
                <CrossSellOffer
                  placement="pay"
                  title={crossSell?.payTitle}
                  offers={(offerQuery.data ?? []).filter((offer) => !itemAlreadyInCart(relevantLines, offer.ref))}
                  currency={currency}
                  reservationId={linkedReservationId}
                  onAdd={(item, brand) => handleAdd(item, brand)}
                />
              ) : null}
              {(step === "pay" || step === "auth") && linkedReservationId && (offerQuery.data ?? []).every((offer) => itemAlreadyInCart(relevantLines, offer.ref)) ? (
                <p className="gafa-checkout__cross-sell-link">Se suma a tu reserva #{linkedReservationId}</p>
              ) : null}

              <div className="gafa-checkout__total">
                {discountAmount > 0 || usedStoreCredit > 0 ? (
                  <div className="gafa-checkout__total-row">
                    <span>{checkoutCopy.subtotal}</span>
                    <span>{checkoutMoney(subtotal)}</span>
                  </div>
                ) : null}
                {discountAmount > 0 ? (
                  <div className="gafa-checkout__total-row gafa-checkout__total-row--discount">
                    <span>{checkoutCopy.discount}</span>
                    <span>−{checkoutMoney(discountAmount)}</span>
                  </div>
                ) : null}
                {usedStoreCredit > 0 ? (
                  <div className="gafa-checkout__total-row gafa-checkout__total-row--discount">
                    <span>{creditCopy.summary}</span>
                    <span>−{checkoutMoney(usedStoreCredit)}</span>
                  </div>
                ) : null}
                <div className="gafa-checkout__total-row gafa-checkout__total-row--grand" aria-live="polite">
                  <span>{checkoutCopy.total}</span>
                  <strong>
                    {checkoutMoney(total)}
                    <em>{currency.suffix}</em>
                  </strong>
                </div>
              </div>

              {envWarning ? <p className="gafa-checkout__env-warn">{envWarning}</p> : null}
              {enrollmentLine && step === "pay" ? (
                <p className="gafa-checkout__env-warn" data-enrollment-note="true">
                  {mockPay ? "Modo de prueba: no se cobra con tarjeta real. " : ""}
                  {feeCopy.twoCharges}
                </p>
              ) : null}

              {/* En el paso de login la accion es "Entrar" del propio formulario:
                  dejar aqui un "Ir a pagar" deshabilitado era un boton muerto. */}
              {step === "auth" ? null : step === "shop" ? (
                <button
                  className="gafa-sdk-button gafa-checkout__cta"
                  type="button"
                  disabled={!relevantLines.length}
                  onClick={() => {
                    stayOnPayRef.current = true;
                    setStep(isSignedIn ? "pay" : "auth");
                  }}
                >
                  {isFreeTotal ? "Continuar" : "Ir a pagar"}
                </button>
              ) : (
                <div
                  className="gafa-checkout__cta-wrap"
                  data-paypal={!isFreeTotal && usedStoreCredit === 0 && selectedMethod?.slug === "paypal" ? "true" : undefined}
                  data-paypal-locked={
                    selectedMethod?.slug === "paypal" && waitingOnTerms ? "true" : undefined
                  }
                  data-busy={paying ? "true" : undefined}
                >
                  <button
                    className="gafa-sdk-button gafa-checkout__cta"
                    data-recovery={pendingPurchase ? "true" : undefined}
                    type="button"
                    disabled={
                      paying ||
                      (!pendingPurchase && invalidCreditInput) ||
                      creditTotalDiffers ||
                      reviewingPurchase ||
                      relevantLines.length === 0 ||
                      (!pendingPurchase && !waitingOnTerms && !canPay)
                    }
                    onClick={handlePayClick}
                  >
                    {paying
                      ? confirmingPayment
                        ? creditCopy.confirmingPayment
                        : selectedMethod?.slug === "recurrente"
                        ? "Esperando el pago…"
                        : selectedMethod?.slug === "paypal"
                          ? "Esperando PayPal…"
                          : enrollmentPhase === "charging"
                            ? feeCopy.charging
                          : chargeHold
                            ? "Registrando compra…"
                            : "Procesando…"
                      : pendingPurchase
                        ? creditCopy.checkPurchase
                        : isFreeTotal
                          ? checkoutCopy.confirm
                          : checkoutCopy.pay(checkoutMoney(total))}
                  </button>
                  {!isFreeTotal && selectedMethod?.slug === "paypal" && usedStoreCredit === 0 && !invalidCreditInput ? (
                    <div id={PAYPAL_CTA_HIT_ID} className="gafa-checkout__paypal-hit" aria-hidden="true" />
                  ) : null}
                </div>
              )}

              {!blockDismiss && !reviewingPurchase && !paymentLocked &&
                (step === "pay" || step === "auth") ? (
                <button
                  className="gafa-checkout__backlink"
                  type="button"
                  onClick={() => {
                    stayOnPayRef.current = false;
                    setStep("shop");
                  }}
                >
                  ← Agregar otro paquete o membresía
                </button>
              ) : null}
            </aside>
          </div>
        ) : (
          <ThanksPanel
            thanks={thanks}
            firstName={profileQuery.data?.firstName}
            currency={thanks?.usedStoreCredit ? creditCurrency : currency}
            formatAmount={thanks?.usedStoreCredit ? creditMoney : (amount) => formatMoney(amount, currency.prefix, "")}
            onClose={onClose}
            crossSellTitle={crossSell?.thanksTitle}
            offers={(offerQuery.data ?? []).filter(
              (offer) => !itemAlreadyInCart(thanks?.linesSnapshot ?? [], offer.ref),
            )}
            onAddOffer={handleThanksAdd}
          />
        )}
      </div>
    </SdkBodyOverlay>
    {termsPromptOpen && config?.termsConditionsLink ? (
      <ConfirmDialog
        title="Acepta los términos"
        description={
          <>
            Para cobrar necesitamos que aceptes los{" "}
            <a href={config.termsConditionsLink} target="_blank" rel="noreferrer">
              términos y condiciones
            </a>
            .
          </>
        }
        confirmLabel="Aceptar y pagar"
        cancelLabel="Volver"
        onConfirm={acceptTermsAndPay}
        onDismiss={() => {
          setTermsPromptOpen(false);
          setTermsAttention(true);
        }}
      />
    ) : null}
    </>
  );
}

/** El carrito solo lee `raw.reservations_max`; copia el tope tipado si hace falta. */
function catalogCartRaw(item: CatalogItem): Record<string, unknown> | undefined {
  const cap = purchaseAmountCap(item);
  const persistSubscribable =
    item.type === "membership" && item.raw?.subscribable == null && item.subscribable != null;
  if (!item.raw && cap == null && !persistSubscribable) return undefined;
  const raw = { ...(item.raw ?? {}) };
  if (cap != null && raw.reservations_max == null) raw.reservations_max = cap;
  // El JSON de Buq ya trae `subscribable`; si el catálogo lo normalizó y `raw`
  // no, el checkout de membresía recurrente tiene que ver el mismo flag.
  if (persistSubscribable) raw.subscribable = item.subscribable;
  return raw;
}

/** Cuantas unidades de este item ya estan en el carrito. */
function amountInCart(lines: CartLine[], item: CatalogItem): number {
  const type: CartLineType =
    item.type === "membership" ? "membership" : item.type === "product" ? "product" : "combo";
  return lines.find((line) => line.id === item.id && line.type === type)?.amount ?? 0;
}

function CatalogSkeleton() {
  return (
    <div className="gafa-checkout-catalog-loading" aria-busy="true" aria-live="polite">
      <div className="gafa-checkout-grid" aria-hidden="true">
        {Array.from({ length: 6 }, (_, index) => (
          <div className="gafa-checkout-product gafa-checkout-product--skel" key={index}>
            <span className="gafa-skeleton gafa-checkout-product-skel__price" />
            <span className="gafa-skeleton gafa-checkout-product-skel__title" />
            <span className="gafa-skeleton gafa-checkout-product-skel__meta" />
            <span className="gafa-skeleton gafa-checkout-product-skel__btn" />
          </div>
        ))}
      </div>
      <p className="gafa-sr-only">Cargando catálogo…</p>
    </div>
  );
}

/* Loader del paso de pago: las mismas cajas que va a pintar GafaPay (tarjeta
   guardada + tarjeta nueva), no un texto gris que nadie lee. */
function PaySkeleton({ withMethods = false, label }: { withMethods?: boolean; label: string }) {
  return (
    <div className="gafa-checkout-pay-skel" aria-busy="true" aria-live="polite">
      <span className="gafa-sr-only">{label}</span>
      {withMethods ? (
        <div className="gafa-checkout-pay-skel__methods" aria-hidden="true">
          <span className="gafa-skeleton gafa-checkout-pay-skel__pill" />
          <span className="gafa-skeleton gafa-checkout-pay-skel__pill" />
        </div>
      ) : null}
      <div className="gafa-checkout-pay-skel__card" aria-hidden="true">
        <span className="gafa-skeleton gafa-checkout-pay-skel__brand" />
        <span className="gafa-skeleton gafa-checkout-pay-skel__number" />
      </div>
      <div className="gafa-checkout-pay-skel__card" aria-hidden="true">
        <span className="gafa-skeleton gafa-checkout-pay-skel__brand" />
        <span className="gafa-skeleton gafa-checkout-pay-skel__number" />
      </div>
    </div>
  );
}

function LineQty({
  line,
  onSetAmount,
}: {
  line: CartLine;
  onSetAmount: (key: string, amount: number) => void;
}) {
  const cap = purchaseAmountCap(line);
  const atCap = cap != null && line.amount >= cap;
  const locked = cap === 1;
  return (
    <div className="gafa-checkout__stepper" aria-label={`Cantidad de ${line.name}`}>
      {locked ? null : (
        <button type="button" aria-label="Quitar uno" onClick={() => onSetAmount(line.key, line.amount - 1)}>
          −
        </button>
      )}
      <span>{line.amount}</span>
      {locked ? null : (
        <button
          type="button"
          aria-label="Agregar uno"
          disabled={atCap}
          onClick={() => onSetAmount(line.key, line.amount + 1)}
        >
          +
        </button>
      )}
    </div>
  );
}

function ProductCard({
  item,
  currency,
  inCartAmount,
  onAdd,
}: {
  item: CatalogItem;
  currency: { prefix: string; suffix: string; code: string };
  inCartAmount: number;
  onAdd: () => void;
}) {
  const price = item.priceFinal ?? item.price ?? 0;
  const cap = purchaseAmountCap(item);
  const atCap = cap != null && inCartAmount >= cap;
  const compareAt =
    item.hasDiscount && item.price != null && item.priceFinal != null && item.price > item.priceFinal
      ? formatMoney(item.price, currency.prefix, "")
      : null;
  return (
    <article className="gafa-checkout-product" data-in-cart={inCartAmount > 0 ? "true" : undefined}>
      {item.description ? (
        <span className="gafa-checkout-product__info">
          <button type="button" aria-label={`Detalles de ${item.name}`}>
            i
          </button>
          <span role="tooltip" className="gafa-checkout-product__tooltip">
            {item.description}
          </span>
        </span>
      ) : null}

      <div className="gafa-checkout-product__price">
        {compareAt ? <s>{compareAt}</s> : null}
        <strong>{formatMoney(price, currency.prefix, "")}</strong>
      </div>
      <h3>{item.name}</h3>
      <p className="gafa-checkout-product__meta">
        {[
          item.expirationDays ? `Vigencia ${item.expirationDays} días` : null,
          item.subscribable ? "Suscripción" : null,
        ]
          .filter(Boolean)
          .join(" · ") || "\u00A0"}
      </p>
      <button className="gafa-checkout-product__add" type="button" disabled={atCap} onClick={onAdd}>
        {atCap
          ? cap === 1
            ? "En el carrito"
            : `Máximo (${inCartAmount})`
          : inCartAmount > 0
            ? `Agregar otro (${inCartAmount})`
            : "Agregar"}
      </button>
    </article>
  );
}

function PayPanel({
  methods,
  selectedMethodId,
  onSelectMethod,
  configLoading,
  config,
  currencyCode,
  gafaPayFrontUrl,
  lines,
  discountAmount,
  storeCreditChargeTotal,
  customer,
  onSuccess,
  onHostedCheckout,
  onHostedClose,
  onStart,
  onReadyChange,
  onError,
  payCta,
  paypalBusy,
  paypalLocked,
  onPaypalLockedClick,
  membershipOptions,
  mockPay,
  enrollmentLabel,
}: {
  methods: CheckoutConfig["paymentMethods"];
  selectedMethodId: number | null;
  onSelectMethod: (id: number) => void;
  configLoading: boolean;
  config?: CheckoutConfig;
  currencyCode?: string;
  gafaPayFrontUrl?: string;
  lines: CartLine[];
  discountAmount: number;
  storeCreditChargeTotal?: number;
  customer: { email?: string; firstName?: string; lastName?: string; phone?: string };
  onSuccess: (result: GafaPaySuccess) => void;
  onHostedCheckout: (data: unknown) => void;
  onHostedClose: () => void;
  onStart: () => void;
  onReadyChange: (ready: boolean) => void;
  onError: (message: string) => void;
  payCta?: {
    label: string;
    busyLabel: string;
    busy: boolean;
    disabled: boolean;
    onClick: () => void;
  };
  paypalBusy?: boolean;
  paypalLocked?: boolean;
  onPaypalLockedClick?: () => void;
  membershipOptions?: {
    saveCard: boolean;
    autoRenew: boolean;
    open: boolean;
    visible: boolean;
    onToggle: () => void;
    onSaveCard: (value: boolean) => void;
    onAutoRenew: (value: boolean) => void;
  };
  mockPay?: boolean;
  enrollmentLabel?: string;
}) {
  const [loadState, setLoadState] = useState<"idle" | "loading" | "ready" | "error">("idle");
  const [mountNonce, setMountNonce] = useState(0);
  const selected = methods.find((method) => method.id === selectedMethodId) ?? null;
  const mountRef = useRef<HTMLDivElement | null>(null);
  const islandRef = useRef<GafaPayIsland | null>(null);
  // Los callbacks cambian en cada render; el widget vive fuera de React y no
  // debe re-montarse por eso.
  const handlersRef = useRef({
    onSuccess,
    onError,
    onStart,
    onHostedCheckout,
    onHostedClose,
    onSaveCard: membershipOptions?.onSaveCard,
    onAutoRenew: membershipOptions?.onAutoRenew,
  });
  handlersRef.current = {
    onSuccess,
    onError,
    onStart,
    onHostedCheckout,
    onHostedClose,
    onSaveCard: membershipOptions?.onSaveCard,
    onAutoRenew: membershipOptions?.onAutoRenew,
  };

  useEffect(() => {
    onReadyChange(mockPay || loadState === "ready");
  }, [loadState, onReadyChange, mockPay]);

  // lineItems con el descuento repartido, igual que el fancy v1.
  const lineItems = useMemo<GafaPayLineItem[]>(() => {
    let remaining = storeCreditChargeTotal === undefined ? discountAmount : 0;
    const sorted = [...lines].sort((a, b) => a.price - b.price);
    const items = sorted.map((line) => {
      const unit = line.price;
      let perUnitDiscount = 0;
      if (remaining > 0) {
        perUnitDiscount = Math.min(unit, remaining / line.amount);
        remaining = Math.max(0, remaining - perUnitDiscount * line.amount);
      }
      return {
        name: line.name,
        unitPrice: Math.max(0, unit - perUnitDiscount),
        quantity: line.amount,
        product_type: gafaFitProductType(line.type),
        product_id: line.id,
        height: 1,
        length: 1,
        weight: 1,
        width: 1,
      };
    });
    return storeCreditChargeTotal === undefined ? items : storeCreditLineItems(items, storeCreditChargeTotal);
  }, [lines, discountAmount, storeCreditChargeTotal]);

  const widgetProps: GafaPayWidgetProps = useMemo(
    () => ({
      order: {
        customerName: [customer.firstName, customer.lastName].filter(Boolean).join(" ").trim(),
        customerEmail: customer.email,
        customerPhone: customer.phone,
        lineItems,
        currency: currencyCode,
      },
      generalData: {
        companiesId: config?.companiesId,
        locationsId: config?.locationId,
        adminProfilesId: null,
        usersProfilesId: config?.userProfileId,
        usersId: config?.usersId,
      },
      // GafaPay Recurrente deshabilita su botón si esto es falsy. Los términos
      // los exigimos en nuestro CTA; aquí hay que dejarlo pasar.
      termsAndConditions:
        selected?.slug === "recurrente" || selected?.slug === "paypal"
          ? true
          : (config?.termsConditionsLink ?? null),
      hasRecurringPayment: Boolean(membershipOptions),
      // Sin esto GAFAPay cobra pero no crea la suscripción.
      paymentFrequency: membershipOptions?.autoRenew ? membershipPaymentFrequency(lines) : null,
      onStartPayAction: () => handlersRef.current.onStart(),
      onGafaPaySuccessAction: (result) => handlersRef.current.onSuccess(result),
      onGafaPayErrAction: ({ message }) =>
        handlersRef.current.onError(message ?? "Ocurrió un error durante el pago."),
      onCheckoutOpenAction: (data) => handlersRef.current.onHostedCheckout(data),
      onCheckoutCloseAction: () => handlersRef.current.onHostedClose(),
      changePaymentSystemProperties: ({ recurringPayment, saveCard: nextSave }) => {
        if (typeof nextSave === "boolean") handlersRef.current.onSaveCard?.(nextSave);
        if (typeof recurringPayment === "boolean") handlersRef.current.onAutoRenew?.(recurringPayment);
      },
    }),
    [lineItems, config?.companiesId, config?.locationId, config?.userProfileId, config?.usersId, currencyCode, config?.termsConditionsLink, selected?.slug, customer.email, customer.firstName, customer.lastName, customer.phone, membershipOptions, lines],
  );

  // Cambios de carrito/cliente actualizan props sin re-montar: tirar el iframe
  // de Stripe borraria la tarjeta que el usuario ya escribio.
  const propsRef = useRef(widgetProps);
  propsRef.current = widgetProps;

  const clientId = config?.gafapayClientId;
  const clientSecret = config?.gafapayClientSecret;
  const slug = selected?.slug;
  const paypalCreditTotal = slug === "paypal" ? storeCreditChargeTotal : undefined;
  const colorScheme = useGafaThemeOptional()?.scheme ?? "light";

  // El wrap de color no debe remountar GafaPay: al cleanup se perdía Stripe.js
  // y el formulario se quedaba en skeleton (Ocho Soles / theme host).
  useEffect(() => {
    if (slug !== "stripe") return;
    return installStripeCardTheme(colorScheme);
  }, [slug, colorScheme]);

  // El montaje del formulario puede repetirse antes de enviar un pago.
  useEffect(() => {
    if (mockPay) return;
    if (!slug || !clientId || !clientSecret) return;
    let cancelled = false;
    let stopPaypalCapture: () => void = () => undefined;
    setLoadState("loading");

    const reportLoadError = (error: unknown) => {
      const raw = error instanceof Error ? error.message : undefined;
      showToast(
        humanizeCheckoutError(
          raw && /render/i.test(raw)
            ? "PayPal no terminó de cargar. Cierra el checkout e inténtalo de nuevo."
            : raw,
        ),
        "error",
      );
    };

    const mountOnce = async () => {
      const runtime = await loadGafaPay({ clientId, clientSecret, scriptUrl: gafaPayFrontUrl });
      if (cancelled || !mountRef.current) return;
      // PaypalPayment del frontpay exige checkout.js ANTES de pintar el
      // <div id="paypal">; si no, window.paypal es el DIV y revienta.
      if (slug === "paypal") await ensureLegacyPaypalCheckout();
      if (cancelled || !mountRef.current) return;
      stopPaypalCapture();
      if (slug === "paypal") stopPaypalCapture = installPayPalButtonCapture();
      const container = mountRef.current;
      islandRef.current?.unmount();
      islandRef.current = mountGafaPayWidget(runtime, container, slug, propsRef.current);
      await waitForWidgetContent(container, widgetContentTimeoutMs());
    };

    (async () => {
      try {
        await mountOnce();
        if (cancelled) return;
        setLoadState("ready");
      } catch {
        if (cancelled) return;
        try {
          await new Promise((resolve) => window.setTimeout(resolve, 400));
          if (cancelled) return;
          await mountOnce();
          if (cancelled) return;
          setLoadState("ready");
        } catch (second) {
          if (cancelled) return;
          setLoadState("error");
          reportLoadError(second);
        }
      }
    })();

    return () => {
      cancelled = true;
      stopPaypalCapture();
      islandRef.current?.unmount();
      islandRef.current = null;
    };
  }, [slug, clientId, clientSecret, gafaPayFrontUrl, mountNonce, mockPay, paypalCreditTotal]);

  useEffect(() => {
    // checkout.js no tolera un segundo render: el botón se duplica / parpadea.
    if (loadState !== "ready" || slug === "paypal") return;
    islandRef.current?.update(widgetProps);
  }, [widgetProps, loadState, slug]);

  useEffect(() => {
    if (loadState !== "ready" || !mountRef.current || !membershipOptions) return;
    syncGafaPayMembershipToggles(mountRef.current, {
      saveCard: membershipOptions.saveCard,
      autoRenew: membershipOptions.autoRenew,
    });
  }, [loadState, membershipOptions]);

  useEffect(() => {
    if (mockPay || configLoading || !selected || (clientId && clientSecret)) return;
    showToast("El pago no está disponible. Contacta al estudio.", "error");
  }, [clientId, clientSecret, configLoading, selected, mockPay]);

  return (
    <div className="gafa-checkout-pay">
      {configLoading && !mockPay ? <PaySkeleton withMethods label="Cargando métodos de pago…" /> : null}

      {methods.length > 1 ? (
        <div className="gafa-checkout-methods" role="tablist" aria-label="Método de pago">
          {methods.map((method) => (
            <button
              key={method.id}
              type="button"
              role="tab"
              aria-selected={method.id === selectedMethodId}
              data-active={method.id === selectedMethodId ? "true" : undefined}
              onClick={() => onSelectMethod(method.id)}
            >
              {method.slug === "stripe" ? <CardIcon /> : method.slug === "paypal" ? <PaypalIcon /> : method.slug === "recurrente" ? <CardIcon /> : null}
              {method.slug === "stripe" ? "Tarjeta" : method.slug === "recurrente" ? "Tarjeta" : method.name}
            </button>
          ))}
        </div>
      ) : null}

      {!configLoading && methods.length === 0 ? (
        <p className="gafa-sdk-state">Esta sede no tiene métodos de pago en línea activos.</p>
      ) : null}

      {mockPay ? (
        <div className="gafa-checkout-free" role="status" data-mock-pay="true">
          <span className="gafa-checkout-free__mark" aria-hidden="true">
            <svg width="16" height="16" viewBox="0 0 14 14" fill="none">
              <path
                d="M2 7.5L5.5 11L12 3.5"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </span>
          <div>
            <strong>Pago de prueba</strong>
            <p>
              {enrollmentLabel
                ? enrollmentCopy({ label: enrollmentLabel }).mockPayNote
                : "No se cobra con tarjeta real."}
            </p>
          </div>
        </div>
      ) : null}

      {/* GafaPayFront trae su propio React 16: este div es suyo, nuestro React
          nunca toca lo que hay dentro (ver payments/gafaPay.ts). */}
      <div
        className="gafa-checkout-paymount"
        data-state={loadState}
        data-method={slug || undefined}
        data-store-credit={storeCreditChargeTotal !== undefined ? "true" : undefined}
        data-membership={membershipOptions ? "true" : undefined}
        data-busy={slug === "paypal" && paypalBusy ? "true" : undefined}
        data-locked={slug === "paypal" && paypalLocked ? "true" : undefined}
        onClick={
          slug === "paypal" && paypalLocked
            ? (event) => {
                event.preventDefault();
                event.stopPropagation();
                onPaypalLockedClick?.();
              }
            : undefined
        }
      >
        {slug === "paypal" ? (
          <div className="gafa-checkout-paypal-copy">
            <span className="gafa-checkout-paypal-copy__mark" aria-hidden="true">
              <PaypalMark />
            </span>
            <div>
              <strong>Pagar con PayPal</strong>
              <p>Te llevamos a PayPal para confirmar. No guardamos tu cuenta.</p>
            </div>
          </div>
        ) : null}
        {slug === "recurrente" ? (
          <div className="gafa-checkout-cardpay">
            <div className="gafa-checkout-paypal-copy">
              <span className="gafa-checkout-paypal-copy__mark" aria-hidden="true">
                <CardIcon />
              </span>
              <div>
                <strong>Pagar con tarjeta</strong>
                <p>Se abre una ventana segura para confirmar tu pago.</p>
              </div>
            </div>
            {payCta ? (
              <button
                className="gafa-sdk-button gafa-checkout__cta"
                type="button"
                disabled={payCta.disabled}
                onClick={payCta.onClick}
              >
                {payCta.busy ? payCta.busyLabel : payCta.label}
              </button>
            ) : null}
          </div>
        ) : null}
        <div
          className="gafa-checkout-paymount__island gafa-pay-native"
          ref={mountRef}
          inert={slug === "paypal" && storeCreditChargeTotal !== undefined}
        />

        {membershipOptions ? (
          <div
            className="gafa-checkout-membership"
            data-open={membershipOptions.open ? "true" : undefined}
            data-visible={membershipOptions.visible ? "true" : undefined}
            hidden={!membershipOptions.visible}
          >
            <button
              className="gafa-checkout-promo__link"
              type="button"
              aria-expanded={membershipOptions.open}
              onClick={membershipOptions.onToggle}
            >
              Opciones de la membresía
            </button>
            {membershipOptions.open ? (
              <div className="gafa-checkout-membership__fields">
                <CheckField
                  checked={membershipOptions.saveCard}
                  onChange={membershipOptions.onSaveCard}
                >
                  Guardar mi tarjeta para la próxima compra
                </CheckField>
                <CheckField
                  checked={membershipOptions.autoRenew}
                  onChange={membershipOptions.onAutoRenew}
                >
                  Renovar automáticamente al vencer
                </CheckField>
              </div>
            ) : null}
          </div>
        ) : null}

        {loadState === "loading" ? (
          <PaySkeleton label="Conectando con el procesador de pago…" />
        ) : null}

        {loadState === "error" ? (
          <div className="gafa-checkout-pay-retry" role="alert">
            <p className="gafa-sdk-state gafa-sdk-state--error">{PAY_FORM_LOAD_ERROR}</p>
            <button
              className="gafa-sdk-button"
              type="button"
              onClick={() => {
                setLoadState("loading");
                setMountNonce((current) => current + 1);
              }}
            >
              Reintentar
            </button>
          </div>
        ) : null}
      </div>
    </div>
  );
}

function PromoDisclosure({
  kind,
  linkLabel,
  open,
  onToggle,
  value,
  onChange,
  onApply,
  status,
  hint,
  info,
  persistField = false,
  inputLabel,
  applyLabel,
  applyAriaLabel,
}: {
  kind?: "discount" | "gift";
  linkLabel: string;
  open: boolean;
  onToggle: () => void;
  value: string;
  onChange: (value: string) => void;
  onApply: () => void | Promise<void>;
  status: "idle" | "checking" | "ok" | "error";
  hint?: string;
  info?: string;
  persistField?: boolean;
  inputLabel?: string;
  applyLabel?: React.ReactNode;
  applyAriaLabel?: string;
}) {
  if (status === "ok" && hint && !persistField) {
    return (
      <small className="gafa-checkout-promo__applied" data-kind={kind} data-status="ok">
        <svg width="12" height="12" viewBox="0 0 14 14" fill="none" aria-hidden="true">
          <path d="M2 7.5L5.5 11L12 3.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        {hint}
      </small>
    );
  }

  return (
    <div className="gafa-checkout-promo" data-kind={kind} data-status={status}>
      <div className="gafa-checkout-promo__head">
        <button className="gafa-checkout-promo__link" type="button" aria-expanded={open} onClick={onToggle}>
          {linkLabel}
        </button>
        {open && info ? (
          <span className="gafa-checkout-promo__info">
            <button type="button" aria-label="Más información">
              i
            </button>
            <span role="tooltip" className="gafa-checkout-promo__tooltip">
              {info}
            </span>
          </span>
        ) : null}
      </div>
      {open ? (
        <>
          <div className="gafa-checkout-promo__row">
            <input
              value={value}
              autoFocus
              aria-label={inputLabel}
              spellCheck={false}
              autoCapitalize="characters"
              autoCorrect="off"
              onChange={(event) => onChange(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  void onApply();
                }
              }}
              placeholder="Código"
            />
            <button
              type="button"
              aria-label={applyAriaLabel}
              onClick={() => void onApply()}
              disabled={status === "checking" || (!persistField && !value.trim())}
            >
              {status === "checking" ? "…" : (applyLabel ?? "Aplicar")}
            </button>
          </div>
          {status === "ok" && persistField && hint ? (
            <small className="gafa-checkout-promo__applied" data-status="ok" aria-live="polite">
              <svg width="12" height="12" viewBox="0 0 14 14" fill="none" aria-hidden="true">
                <path d="M2 7.5L5.5 11L12 3.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              {hint}
            </small>
          ) : status === "error" && hint ? (
            <small>{hint}</small>
          ) : null}
        </>
      ) : null}
    </div>
  );
}

function ThanksPanel({
  thanks,
  firstName,
  currency,
  formatAmount,
  onClose,
  crossSellTitle,
  offers,
  onAddOffer,
}: {
  thanks: {
    purchaseId?: number | null;
    reservationId?: number;
    confirmed?: boolean;
    isWaitlist?: boolean;
    paidTotal: number;
    reservationSnapshot: CartReservationContext | null;
    linesSnapshot: CartLine[];
  } | null;
  firstName?: string;
  currency: { prefix: string; suffix: string };
  formatAmount: (value: number) => string;
  onClose: () => void;
  crossSellTitle?: string;
  offers?: Array<{ item: CatalogItem; brandSlug?: string }>;
  onAddOffer?: (item: CatalogItem, brandSlug?: string) => void;
}) {
  const reservation = thanks?.reservationSnapshot;
  const lines = thanks?.linesSnapshot ?? [];
  const paidTotal = thanks?.paidTotal ?? lines.reduce((sum, line) => sum + line.price * line.amount, 0);
  const isFreeOrder = paidTotal <= 0;

  return (
    <div className="gafa-checkout-thanks">
      <div className="gafa-checkout-thanks__badge" aria-hidden="true">
        <svg width="26" height="26" viewBox="0 0 24 24" fill="none">
          <path d="M4 12.5L9.5 18L20 6.5" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </div>
      <h2 id="gafa-checkout-title">
        {thanks?.isWaitlist
          ? "Estás en la lista de espera"
          : reservation && thanks?.confirmed !== false
            ? "¡Reserva confirmada!"
            : "¡Gracias por tu compra!"}
      </h2>
      <p>
        {firstName ? `${firstName}, tu` : "Tu"} {isFreeOrder ? "pedido" : "pago"} quedó registrado
        {thanks?.purchaseId ? ` (orden #${thanks.purchaseId})` : ""}. Te enviamos el detalle por correo.
      </p>

      {thanks?.confirmed === false ? (
        <p className="gafa-checkout-thanks__pending" role="status">
          {reservation
            ? "Tu cobro ya se hizo, pero seguimos confirmando tu lugar en la clase. Si en unos minutos no aparece en tus reservas, escríbenos con el número de orden."
            : "Tu cobro ya se hizo, pero seguimos confirmando la compra. Si en unos minutos no ves tus créditos, escríbenos con el número de orden."}
        </p>
      ) : null}


      {reservation ? (
        <div className="gafa-checkout-thanks__card">
          <span>Tu clase</span>
          <strong>{reservation.serviceName ?? reservation.meetingName}</strong>
          <p>
            {formatMeetingWhen(reservation.startsAt, reservation.timezone)}
            {reservation.locationName ? ` · ${reservation.locationName}` : ""}
            {reservationSeatCaption(reservation)}
          </p>
          {thanks?.reservationId ? <small>Reserva #{thanks.reservationId}</small> : null}
        </div>
      ) : null}

      {lines.length > 0 ? (
        <ul className="gafa-checkout-thanks__lines">
          {lines.map((line) => (
            <li key={line.key}>
              <span>
                {line.name}
                {line.amount > 1 ? ` × ${line.amount}` : ""}
              </span>
              <strong>{formatAmount(line.price * line.amount)}</strong>
            </li>
          ))}
          <li className="gafa-checkout-thanks__total">
            <span>{isFreeOrder ? "Total" : "Total pagado"}</span>
            <strong>
              {[formatAmount(paidTotal), currency.suffix].filter(Boolean).join(" ")}
            </strong>
          </li>
        </ul>
      ) : null}

      <CrossSellOffer
        placement="thanks"
        title={crossSellTitle}
        offers={offers ?? []}
        currency={currency}
        reservationId={thanks?.reservationId}
        onAdd={(item, brand) => onAddOffer?.(item, brand)}
      />

      <button className="gafa-sdk-button" type="button" onClick={onClose}>
        {reservation ? "Volver al calendario" : "Seguir explorando"}
      </button>
    </div>
  );
}

function CrossSellOffer({
  placement,
  title,
  offers,
  currency,
  reservationId,
  onAdd,
}: {
  placement: "pay" | "thanks";
  title?: string;
  offers: Array<{ item: CatalogItem; brandSlug?: string }>;
  currency: { prefix: string; suffix: string };
  reservationId?: number;
  onAdd: (item: CatalogItem, brandSlug?: string) => void;
}) {
  if (!offers.length) return null;
  return (
    <aside
      className={
        placement === "thanks" ? "gafa-checkout-thanks__cross-sell" : "gafa-checkout__cross-sell"
      }
      data-placement={placement}
      data-count={offers.length}
      aria-label={title || "Sugerencias"}
    >
      {title ? (
        <p className="gafa-checkout__cross-sell-title" role="heading" aria-level={4}>
          {title}
        </p>
      ) : null}
      <ul className="gafa-checkout__cross-sell-list">
        {offers.map((offer) => {
          const price = offer.item.priceFinal ?? offer.item.price ?? 0;
          return (
            <li key={`${lineTypeOf(offer.item)}:${offer.item.id}`} className="gafa-checkout__cross-sell-item">
              <div className="gafa-checkout__cross-sell-copy">
                <strong>{offer.item.name}</strong>
                {offer.item.expirationDays ? <span>Vigencia {offer.item.expirationDays} días</span> : null}
              </div>
              <strong className="gafa-checkout__cross-sell-price">
                {formatMoney(price, currency.prefix, "")}
              </strong>
              <button
                className="gafa-checkout__cross-sell-add"
                type="button"
                aria-label={`Agregar ${offer.item.name}`}
                onClick={() => onAdd(offer.item, offer.brandSlug)}
              >
                Agregar
              </button>
            </li>
          );
        })}
      </ul>
      {reservationId ? (
        <p className="gafa-checkout__cross-sell-link">Se suma a tu reserva #{reservationId}</p>
      ) : null}
    </aside>
  );
}

function RemoveClassButton({ onClick }: { onClick: () => void }) {
  return (
    <button
      className="gafa-checkout__line-remove"
      type="button"
      aria-label="Quitar clase"
      onClick={onClick}
    >
      <CloseIcon size={11} strokeWidth={1.5} />
    </button>
  );
}

function CardIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <rect x="2.5" y="5" width="19" height="14" rx="2.4" stroke="currentColor" strokeWidth="1.6" />
      <path d="M2.5 9.6h19" stroke="currentColor" strokeWidth="1.6" />
    </svg>
  );
}

function PaypalIcon() {
  return (
    <svg width="14" height="15" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M7.2 21l.7-4.5H5L7.4 3h7.1c2.9 0 4.7 1.6 4.3 4.3-.5 3.4-2.7 4.9-5.9 4.9h-2.4L9.6 21H7.2z"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function PaypalMark() {
  return (
    <svg width="28" height="28" viewBox="0 0 24 24" aria-hidden="true">
      <path
        d="M7.2 21l.7-4.5H5L7.4 3h7.1c2.9 0 4.7 1.6 4.3 4.3-.5 3.4-2.7 4.9-5.9 4.9h-2.4L9.6 21H7.2z"
        fill="currentColor"
      />
    </svg>
  );
}

function RefreshGiftIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path
        d="M13.4 8A5.4 5.4 0 0 1 4.2 11.7"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
      <path
        d="M2.6 8A5.4 5.4 0 0 1 11.8 4.3"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
      <path
        d="M13.5 3.1v3.3h-3.3"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M2.5 12.9V9.6h3.3"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function CheckField({
  checked,
  onChange,
  children,
  className,
  attention,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  children: React.ReactNode;
  className?: string;
  attention?: boolean;
}) {
  return (
    <label
      className={["gafa-check-row", className].filter(Boolean).join(" ")}
      data-attention={attention ? "true" : undefined}
    >
      <input
        className="gafa-check-input"
        type="checkbox"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
      />
      <span className="gafa-check-box" aria-hidden="true" />
      <span className="gafa-check-row__text">{children}</span>
    </label>
  );
}

function formatMeetingWhen(value: string, timeZone?: string) {
  const date = new Date(value.includes("T") ? value : value.replace(" ", "T"));
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat("es-MX", {
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    ...(timeZone ? { timeZone } : {}),
  }).format(date);
}
