import { currencySymbolGoesAfter, type MoneyCurrency } from "./money";

export function roundMoney(amount: number): number {
  if (!Number.isFinite(amount)) return 0;
  return Math.round((amount + Number.EPSILON * Math.max(1, Math.abs(amount))) * 100) / 100;
}

export function maxStoreCredit(balance: number, totalBeforeCredit: number): number {
  // Round down so a sub-cent balance never becomes more credit than the user has.
  const available = Math.min(balance, totalBeforeCredit);
  return Number.isFinite(available)
    ? Math.max(0, Math.floor((available + Number.EPSILON * Math.abs(available)) * 100) / 100)
    : 0;
}

/** Default card minimums in major currency units. Studios can override these in checkout config. */
const MINIMUM_CARD_CHARGES: Readonly<Partial<Record<string, number>>> = {
  MXN: 10,
  USD: 0.50,
  EUR: 0.50,
  GBP: 0.30,
};

export function minimumCardCharge(currencyCode: string, override?: number): number {
  if (override !== undefined && Number.isFinite(override) && override >= 0) return roundMoney(override);
  return MINIMUM_CARD_CHARGES[currencyCode] ?? 0.50;
}

export function adjustStoreCredit(requested: number, total: number, minimum: number): number {
  const remainder = roundMoney(total - requested);
  if (requested <= 0 || remainder <= 0 || remainder >= minimum) return requested;
  return Math.max(0, roundMoney(total - minimum));
}

export function splitEnrollmentStoreCredit(
  requested: number,
  membershipTotal: number,
  enrollmentTotal: number,
  minimum: number,
): { membership: number; enrollment: number } {
  if (requested >= roundMoney(membershipTotal + enrollmentTotal)) {
    return { membership: membershipTotal, enrollment: enrollmentTotal };
  }
  if (requested >= enrollmentTotal) {
    if (membershipTotal > 0 && membershipTotal < minimum) return { membership: 0, enrollment: 0 };
    return {
      membership: adjustStoreCredit(roundMoney(requested - enrollmentTotal), membershipTotal, minimum),
      enrollment: enrollmentTotal,
    };
  }
  // A card charge for enrollment depends on the first payment saving the card.
  if (enrollmentTotal < minimum || membershipTotal <= 0 || membershipTotal < minimum) {
    return { membership: 0, enrollment: 0 };
  }
  const enrollment = Math.min(requested, roundMoney(enrollmentTotal - minimum));
  const membership = Math.min(roundMoney(requested - enrollment), roundMoney(membershipTotal - minimum));
  return { membership, enrollment };
}

export function storeCreditNumberFormat(currency: MoneyCurrency, language?: string) {
  const options = { minimumFractionDigits: 2, maximumFractionDigits: 2 };
  try {
    return new Intl.NumberFormat(currency.locale || language || "es", options);
  } catch {
    return new Intl.NumberFormat(undefined, options);
  }
}

export function formatStoreCreditMoney(
  amount: number,
  currency: MoneyCurrency,
  formatter: Intl.NumberFormat,
) {
  const number = formatter.format(amount);
  return currencySymbolGoesAfter(currency.prefix, currency.code)
    ? `${number}${currency.prefix}`
    : `${currency.prefix}${number}`;
}

export function parseStoreCredit(value: string, formatter: Intl.NumberFormat): {
  amount: number;
  display?: string;
} | undefined {
  const text = value.trim().replace(/\s/g, "");
  if (!/^(?:\d+(?:[.,]\d{3})*[.,]?\d{0,2}|[.,]\d{1,2})$/.test(text)) return undefined;
  const decimal = Math.max(text.lastIndexOf(","), text.lastIndexOf("."));
  const fraction = text.slice(decimal + 1);
  const singleSeparator = /^\d+([.,])\d{3}$/.exec(text);
  const grouping = singleSeparator && formatter.formatToParts(1234567).find((part) => part.type === "group")?.value;
  const roundedDecimal = Boolean(singleSeparator && singleSeparator[1] !== grouping);
  const amount = decimal < 0 || (fraction.length === 3 && !roundedDecimal)
    ? Number(text.replace(/[.,]/g, ""))
    : Number(`${text.slice(0, decimal).replace(/[.,]/g, "")}.${fraction}`);
  if (!Number.isFinite(amount)) return undefined;
  if (!roundedDecimal) return { amount };
  const rounded = roundMoney(amount);
  return { amount: rounded, display: formatter.format(rounded) };
}

const copy = {
  es: {
    title: "Usar mi crédito en tienda",
    amount: "Monto a usar",
    useAll: "Usar todo",
    max: (amount: string) => `Máximo ${amount}`,
    minimum: (amount: string) => `Ajustamos el crédito para respetar el mínimo de ${amount} con tarjeta.`,
    belowMinimum: (amount: string) => `El pago con tarjeta requiere un mínimo de ${amount}.`,
    directPayment: "Elige otro método de pago para usar tu crédito en tienda.",
    checkPurchase: "Revisar compra",
    pendingPurchase: (reference: string) => `No pudimos confirmar tu compra. Revisa tu historial de compras o contacta al estudio antes de intentarlo de nuevo. Referencia ${reference}.`,
    chargedNotRegistered: (reference: string) => `El cargo a tu tarjeta se realizó. Contacta al estudio con la referencia ${reference} para que complete el registro de tu compra.`,
    available: "Disponible",
    empty: "Aún no tienes crédito a favor…",
    payWithCard: (amount: string) => `Pagas ${amount} con tarjeta`,
    coversOrder: "Cubre todo tu pedido",
    summary: "Crédito en tienda",
    fullyCovered: "Tu crédito en tienda cubre todo el pedido",
    fromCredit: (amount: string) => `${amount} salen de tu crédito en tienda`,
    remainder: (amount: string) => `Completa el resto, ${amount}, con tarjeta`,
    totalChanged: (amount: string) => `El total que confirmó el estudio es ${amount}. Revisa tu pedido.`,
    validationFailed: "No pudimos validar tu crédito en tienda. Intenta de nuevo.",
    pay: (amount: string) => `Pagar ${amount}`,
    confirm: "Confirmar pedido",
    subtotal: "Subtotal",
    total: "Total",
    discount: "Descuento",
  },
  en: {
    title: "Use my store credit",
    amount: "Amount to use",
    useAll: "Use all",
    max: (amount: string) => `Maximum ${amount}`,
    minimum: (amount: string) => `Credit was adjusted to meet the ${amount} card minimum.`,
    belowMinimum: (amount: string) => `Card payments require a minimum of ${amount}.`,
    directPayment: "Choose another payment method to use your store credit.",
    checkPurchase: "Check purchase",
    pendingPurchase: (reference: string) => `We couldn’t confirm your purchase. Check your purchase history or contact the studio before trying again. Reference ${reference}.`,
    chargedNotRegistered: (reference: string) => `Your card was charged. Contact the studio with reference ${reference} so they can finish registering your purchase.`,
    available: "Available",
    empty: "You don’t have any store credit yet…",
    payWithCard: (amount: string) => `Pay ${amount} by card`,
    coversOrder: "Covers your entire order",
    summary: "Store credit",
    fullyCovered: "Your store credit covers the entire order",
    fromCredit: (amount: string) => `${amount} comes from your store credit`,
    remainder: (amount: string) => `Pay the remaining ${amount} by card`,
    totalChanged: (amount: string) => `The studio confirmed a total of ${amount}. Review your order.`,
    validationFailed: "We couldn’t validate your store credit. Try again.",
    pay: (amount: string) => `Pay ${amount}`,
    confirm: "Confirm order",
    subtotal: "Subtotal",
    total: "Total",
    discount: "Discount",
  },
  fr: {
    title: "Utiliser mon crédit boutique",
    amount: "Montant à utiliser",
    useAll: "Tout utiliser",
    max: (amount: string) => `Maximum ${amount}`,
    minimum: (amount: string) => `Le crédit a été ajusté pour respecter le minimum de ${amount} par carte.`,
    belowMinimum: (amount: string) => `Le paiement par carte exige un minimum de ${amount}.`,
    directPayment: "Choisissez un autre moyen de paiement pour utiliser votre crédit boutique.",
    checkPurchase: "Vérifier la commande",
    pendingPurchase: (reference: string) => `Nous n’avons pas pu confirmer votre achat. Consultez votre historique d’achats ou contactez le studio avant de réessayer. Référence ${reference}.`,
    chargedNotRegistered: (reference: string) => `Votre carte a été débitée. Communiquez la référence ${reference} au studio pour qu’il finalise l’enregistrement de votre achat.`,
    available: "Disponible",
    empty: "Vous n’avez pas encore de crédit boutique…",
    payWithCard: (amount: string) => `Vous payez ${amount} par carte`,
    coversOrder: "Couvre toute votre commande",
    summary: "Crédit boutique",
    fullyCovered: "Votre crédit boutique couvre toute la commande",
    fromCredit: (amount: string) => `${amount} sont déduits de votre crédit boutique`,
    remainder: (amount: string) => `Réglez le solde de ${amount} par carte`,
    totalChanged: (amount: string) => `Le studio a confirmé un total de ${amount}. Vérifiez votre commande.`,
    validationFailed: "Impossible de valider votre crédit boutique. Réessayez.",
    pay: (amount: string) => `Payer ${amount}`,
    confirm: "Confirmer la commande",
    subtotal: "Sous-total",
    total: "Total",
    discount: "Réduction",
  },
};

export function storeCreditCopy(language?: string) {
  const base = language?.toLowerCase().split("-")[0];
  return base === "en" || base === "fr" ? copy[base] : copy.es;
}
