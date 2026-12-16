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
  const parts = formatter.formatToParts(123456789.12);
  const decimal = parts.find((part) => part.type === "decimal")?.value;
  const group = parts.find((part) => part.type === "group")?.value;
  if (!decimal) return undefined;

  const localDigits = [...formatter.formatToParts(9876543210)
    .filter((part) => part.type === "integer").map((part) => part.value).join("")];
  let text = value.trim().replace(/\p{Nd}/gu, (digit) => {
    const index = localDigits.indexOf(digit);
    return index < 0 ? digit : String(9 - index);
  });
  if (group && /\s/u.test(group)) text = text.replace(/[ \u00a0\u202f]/gu, group);
  const [whole, fraction, ...extra] = text.split(decimal);
  if (extra.length || (!whole && !fraction) || (fraction !== undefined && !/^\d{0,2}0*$/.test(fraction))) {
    return undefined;
  }

  const groups = group ? whole.split(group) : [whole];
  if (groups.length > 1) {
    const sizes = parts.filter((part) => part.type === "integer").map((part) => part.value.length);
    const lastSize = sizes[sizes.length - 1];
    const middleSize = sizes[sizes.length - 2];
    // Leading zeroes cannot introduce grouped thousands. In es-ES, 0.500
    // is invalid while 1.500 is a correctly grouped integer.
    if (!/^[1-9]\d*$/.test(groups[0]) || groups[0].length > middleSize ||
        groups[groups.length - 1].length !== lastSize ||
        groups.slice(1, -1).some((chunk) => chunk.length !== middleSize)) return undefined;
  }
  if (groups.some((chunk) => !/^\d+$/.test(chunk)) && whole !== "") return undefined;

  const amount = Number(`${groups.join("") || "0"}.${fraction ?? ""}`);
  if (!Number.isFinite(amount) || !Number.isSafeInteger(Math.round(amount * 100))) return undefined;
  return { amount, display: fraction && fraction.length > 2 ? formatter.format(amount) : undefined };
}

const copy = {
  es: {
    title: "Usar mi crédito en tienda",
    amount: "Monto a usar",
    useAll: "Usar todo",
    invalidAmount: (example: string) => `Ingresa un monto con el formato de tu estudio, por ejemplo ${example}.`,
    max: (amount: string) => `Máximo ${amount}`,
    minimum: (amount: string) => `Ajustamos el crédito para respetar el mínimo de ${amount} con tarjeta.`,
    belowCardMinimum: (min: string) => `El total del pedido es menor que el cargo mínimo de ${min}`,
    directPayment: "Elige otro método de pago para usar tu crédito en tienda.",
    checkPurchase: "Revisar compra",
    confirmingPayment: "Confirmando tu pago…",
    noChargeMade: "No se hizo ningún cargo a tu tarjeta.",
    paymentNotCompleted: "El pago no se completó.",
    processorInternalError: "El procesador de pago tuvo un error interno.",
    chargeStillConfirming: "Todavía no tenemos la confirmación del cobro de tu tarjeta. Toca «Revisar compra» para consultarla de nuevo.",
    purchaseHistory: "Ver historial de compras",
    hidePurchaseHistory: "Ocultar historial de compras",
    chargedNotRegistered: "El cargo a tu tarjeta se realizó. Contacta al estudio con la referencia para que complete el registro de tu compra.",
    alreadyCharged: "No vuelvas a pagar; ya recibimos tu cobro.",
    reference: "Referencia",
    copyReference: "Copiar",
    referenceCopied: "Referencia copiada.",
    referenceCopyFailed: "No pudimos copiar la referencia. Comparte el código que aparece arriba.",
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
    invalidAmount: (example: string) => `Enter an amount in your studio’s format, for example ${example}.`,
    max: (amount: string) => `Maximum ${amount}`,
    minimum: (amount: string) => `Credit was adjusted to meet the ${amount} card minimum.`,
    belowCardMinimum: (min: string) => `The order total is below the minimum card charge of ${min}`,
    directPayment: "Choose another payment method to use your store credit.",
    checkPurchase: "Check purchase",
    confirmingPayment: "Confirming your payment…",
    noChargeMade: "Your card was not charged.",
    paymentNotCompleted: "The payment was not completed.",
    processorInternalError: "The payment processor had an internal error.",
    chargeStillConfirming: "We don’t have the confirmation of your card charge yet. Tap “Check purchase” to check again.",
    purchaseHistory: "View purchase history",
    hidePurchaseHistory: "Hide purchase history",
    chargedNotRegistered: "Your card was charged. Give the studio this reference so they can finish registering your purchase.",
    alreadyCharged: "Please don’t pay again. We’ve received your payment.",
    reference: "Reference",
    copyReference: "Copy",
    referenceCopied: "Reference copied.",
    referenceCopyFailed: "We couldn’t copy the reference. Share the code shown above.",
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
    invalidAmount: (example: string) => `Saisissez un montant au format de votre studio, par exemple ${example}.`,
    max: (amount: string) => `Maximum ${amount}`,
    minimum: (amount: string) => `Le crédit a été ajusté pour respecter le minimum de ${amount} par carte.`,
    belowCardMinimum: (min: string) => `Le total de la commande est inférieur au montant minimum de ${min} pour un paiement par carte`,
    directPayment: "Choisissez un autre moyen de paiement pour utiliser votre crédit boutique.",
    checkPurchase: "Vérifier la commande",
    confirmingPayment: "Confirmation de votre paiement…",
    noChargeMade: "Aucun montant n’a été débité de votre carte.",
    paymentNotCompleted: "Le paiement n’a pas abouti.",
    processorInternalError: "Le processeur de paiement a rencontré une erreur interne.",
    chargeStillConfirming: "Nous n’avons pas encore la confirmation du débit de votre carte. Touchez « Vérifier la commande » pour vérifier à nouveau.",
    purchaseHistory: "Voir l’historique d’achats",
    hidePurchaseHistory: "Masquer l’historique d’achats",
    chargedNotRegistered: "Votre carte a été débitée. Communiquez cette référence au studio pour qu’il finalise l’enregistrement de votre achat.",
    alreadyCharged: "Ne payez pas à nouveau. Nous avons reçu votre paiement.",
    reference: "Référence",
    copyReference: "Copier",
    referenceCopied: "Référence copiée.",
    referenceCopyFailed: "Impossible de copier la référence. Communiquez le code affiché ci-dessus.",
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
