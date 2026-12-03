import { currencySymbolGoesAfter, type MoneyCurrency } from "./money";

// Stripe's settlement currency minimums in major units. Studios can override
// these via CheckoutConfig.minimumCardCharge if their processor requires it.
// https://docs.stripe.com/currencies#minimum-and-maximum-charge-amounts
const STRIPE_CARD_MINIMUM: Readonly<Record<string, number>> = {
  USD: 0.50, AED: 2, ARS: 0.50, AUD: 0.50, BRL: 0.50, CAD: 0.50, CHF: 0.50,
  COP: 0.50, CZK: 15, DKK: 2.50, EUR: 0.50, GBP: 0.30, HKD: 4, HUF: 175,
  IDR: 0.50, ILS: 0.50, INR: 0.50, JPY: 50, KRW: 50, MXN: 10, MYR: 2,
  NOK: 3, NZD: 0.50, PHP: 0.50, PLN: 2, RON: 2, RUB: 0.50, SEK: 3,
  SGD: 0.50, THB: 10, ZAR: 0.50,
};

export function minimumCardCharge(currencyCode: string, override?: number): number {
  const configured = roundMoney(override ?? 0);
  return configured > 0 ? configured : STRIPE_CARD_MINIMUM[currencyCode.toUpperCase()] ?? 0.50;
}

export function adjustStoreCreditForMinimum(credit: number, total: number, minimum: number): number {
  const remaining = roundMoney(total - credit);
  if (credit <= 0 || remaining <= 0 || remaining >= minimum) return credit;
  return Math.max(0, roundMoney(total - minimum));
}

export function roundMoney(amount: number): number {
  if (!Number.isFinite(amount)) return 0;
  return Math.round((amount + Number.EPSILON * Math.max(1, Math.abs(amount))) * 100) / 100;
}

export function maxStoreCredit(balance: number, totalBeforeCredit: number): number {
  return Math.max(0, roundMoney(Math.min(balance, totalBeforeCredit)));
}

export function storeCreditNumberFormat(currency: MoneyCurrency, language?: string) {
  const locale = currency.locale ?? language ?? "es";
  const options = { minimumFractionDigits: 2, maximumFractionDigits: 2 };
  try {
    return new Intl.NumberFormat(locale, options);
  } catch {
    return new Intl.NumberFormat("es", options);
  }
}

export function formatStoreCreditMoney(amount: number, currency: MoneyCurrency, formatter: Intl.NumberFormat) {
  const number = formatter.format(amount);
  return currencySymbolGoesAfter(currency.prefix, currency.code)
    ? `${number}${currency.prefix}`
    : `${currency.prefix}${number}`;
}

export function parseStoreCredit(value: string, formatter: Intl.NumberFormat): {
  amount: number;
  display?: string;
} | undefined {
  const text = value.trim().replace(/[\u00a0\u202f]/g, " ");
  const group = formatter.formatToParts(1234567)
    .find((part) => part.type === "group")?.value.replace(/[\u00a0\u202f]/g, " ");
  const grouped = /^[1-9]\d{0,2}([., ])\d{3}(?:\1\d{3})*$/.exec(text);
  const single = /^(\d*)([.,])(\d{0,3})$/.exec(text);
  // One separator followed by three digits is grouping only in that locale.
  // Repeated groups and mixed separators let us accept amounts pasted from elsewhere.
  if (/^\d+$/.test(text) || (grouped && (!single || grouped[1] === group))) {
    const amount = Number(text.replace(/[., ]/g, ""));
    return Number.isFinite(amount) ? { amount } : undefined;
  }
  let normalized: string;
  let fraction: string;
  if (single && (single[1] || single[3])) {
    normalized = `${single[1]}.${single[3]}`;
    fraction = single[3];
  } else {
    const mixed = /^([1-9]\d{0,2}([., ])\d{3}(?:\2\d{3})*)([.,])(\d{1,3})$/.exec(text);
    if (!mixed || mixed[2] === mixed[3]) return undefined;
    normalized = `${mixed[1].replace(/[., ]/g, "")}.${mixed[4]}`;
    fraction = mixed[4];
  }
  const parsed = Number(normalized);
  if (!Number.isFinite(parsed)) return undefined;
  const amount = roundMoney(parsed);
  return fraction.length === 3 ? { amount, display: formatter.format(amount) } : { amount };
}

const copy = {
  es: {
    title: "Usar mi crédito en tienda",
    amount: "Monto a usar",
    useAll: "Usar todo",
    max: (amount: string) => `Máximo ${amount}`,
    available: "Disponible",
    empty: "Aún no tienes crédito a favor…",
    minimumAdjusted: (min: string) => `Ajustamos tu crédito para que el cargo a tu tarjeta sea de al menos ${min}`,
    belowCardMinimum: (min: string) => `El pago con tarjeta requiere un mínimo de ${min}.`,
    summary: "Crédito en tienda",
    fullyCovered: "Tu crédito en tienda cubre todo el pedido",
    totalChanged: (amount: string) => `El total que confirmó el estudio es ${amount}. Revisa tu pedido.`,
    validationFailed: "No pudimos validar tu crédito en tienda. Intenta de nuevo.",
    purchaseUnconfirmed: "No pudimos confirmar tu compra. Revisa tu historial de compras o contacta al estudio antes de intentarlo de nuevo.",
    chargedNotRegistered: "El cargo a tu tarjeta se realizó, pero la compra no quedó registrada. Contacta al estudio para que complete el registro.",
    purchaseReference: (reference: string) => `Referencia de compra: ${reference}`,
    doNotPayAgain: "No vuelvas a pagar.",
    copyReference: "Copiar",
    copiedReference: "Referencia copiada.",
    copyReferenceFailed: "No pudimos copiar la referencia. Puedes seleccionar el texto para copiarlo.",
    registerPurchase: "Registrar compra",
    registeringPurchase: "Registrando compra…",
    registerCreditContext: "Consultaremos tu historial antes de volver a enviar el registro.",
    registerContext: "Usa este botón para volver a enviar el registro de este pedido.",
    checkPayment: "Revisar pago",
    checkPaymentContext: "Consulta el estado de tu pago.",
    invalidAmount: "Ingresa un monto válido.",
    reviewOrder: "Revisa tu pedido y paga de forma segura. Si quieres agregar más, vuelve al paso anterior.",
    reviewCoveredOrder: "Revisa tu pedido antes de confirmarlo.",
    payable: "Pagas",
    payOrder: "Pagar",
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
    available: "Available",
    empty: "You don’t have any store credit yet…",
    minimumAdjusted: (min: string) => `We adjusted your credit so your card is charged at least ${min}`,
    belowCardMinimum: (min: string) => `Card payments require a minimum of ${min}.`,
    summary: "Store credit",
    fullyCovered: "Your store credit covers the entire order",
    totalChanged: (amount: string) => `The studio confirmed a total of ${amount}. Review your order.`,
    validationFailed: "We couldn’t validate your store credit. Try again.",
    purchaseUnconfirmed: "We couldn’t confirm your purchase. Check your purchase history or contact the studio before trying again.",
    chargedNotRegistered: "Your card was charged, but your purchase wasn’t registered. Contact the studio to complete the registration.",
    purchaseReference: (reference: string) => `Purchase reference: ${reference}`,
    doNotPayAgain: "Do not pay again.",
    copyReference: "Copy",
    copiedReference: "Reference copied.",
    copyReferenceFailed: "We couldn’t copy the reference. You can select the text to copy it.",
    registerPurchase: "Register purchase",
    registeringPurchase: "Registering purchase…",
    registerCreditContext: "We’ll check your purchase history before resubmitting the registration.",
    registerContext: "Use this button to resubmit the registration for this order.",
    checkPayment: "Check payment",
    checkPaymentContext: "Check the status of your payment.",
    invalidAmount: "Enter a valid amount.",
    reviewOrder: "Review your order and pay securely. Go back if you’d like to add more items.",
    reviewCoveredOrder: "Review your order before confirming it.",
    payable: "You pay",
    payOrder: "Pay",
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
    available: "Disponible",
    empty: "Vous n’avez pas encore de crédit boutique…",
    minimumAdjusted: (min: string) => `Nous avons ajusté votre crédit pour que le montant débité sur votre carte soit d’au moins ${min}`,
    belowCardMinimum: (min: string) => `Le paiement par carte exige un minimum de ${min}.`,
    summary: "Crédit boutique",
    fullyCovered: "Votre crédit boutique couvre toute la commande",
    totalChanged: (amount: string) => `Le studio a confirmé un total de ${amount}. Vérifiez votre commande.`,
    validationFailed: "Impossible de valider votre crédit boutique. Réessayez.",
    purchaseUnconfirmed: "Nous n’avons pas pu confirmer votre achat. Consultez votre historique d’achats ou contactez le studio avant de réessayer.",
    chargedNotRegistered: "Votre carte a été débitée, mais votre achat n’a pas été enregistré. Contactez le studio pour qu’il termine l’enregistrement.",
    purchaseReference: (reference: string) => `Référence de l’achat : ${reference}`,
    doNotPayAgain: "Ne payez pas une deuxième fois.",
    copyReference: "Copier",
    copiedReference: "Référence copiée.",
    copyReferenceFailed: "Impossible de copier la référence. Vous pouvez sélectionner le texte pour le copier.",
    registerPurchase: "Enregistrer l’achat",
    registeringPurchase: "Enregistrement de l’achat…",
    registerCreditContext: "Nous consulterons votre historique d’achats avant de renvoyer la demande d’enregistrement.",
    registerContext: "Utilisez ce bouton pour renvoyer la demande d’enregistrement de cette commande.",
    checkPayment: "Vérifier le paiement",
    checkPaymentContext: "Vérifiez l’état de votre paiement.",
    invalidAmount: "Saisissez un montant valide.",
    reviewOrder: "Vérifiez votre commande et payez en toute sécurité. Revenez à l’étape précédente pour ajouter des articles.",
    reviewCoveredOrder: "Vérifiez votre commande avant de la confirmer.",
    payable: "À payer",
    payOrder: "Payer",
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
