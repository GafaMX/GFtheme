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

export const ambiguousStoreCreditInput = /^\d+[.,]\d{3}$/;

export function parseStoreCredit(value: string, formatter: Intl.NumberFormat): number {
  const text = value.replace(/\s/g, "");
  if (!/^(?:\d+(?:[.,]\d+)*[.,]?|[.,]\d+)$/.test(text)) return 0;

  const comma = text.lastIndexOf(",");
  const dot = text.lastIndexOf(".");
  if (comma >= 0 && dot >= 0) {
    return roundMoney(Number(comma > dot ? text.replace(/\./g, "").replace(",", ".") : text.replace(/,/g, "")));
  }
  const group = formatter.formatToParts(10000).find((part) => part.type === "group")?.value;
  if (ambiguousStoreCreditInput.test(text) && (comma >= 0 ? group === "," : group === ".")) {
    return roundMoney(Number(text.replace(/[.,]/, "")));
  }
  if (/^\d{1,3}(,\d{3}){2,}$/.test(text)) {
    return roundMoney(Number(text.replace(/,/g, "")));
  }
  if (/^\d{1,3}(\.\d{3}){2,}$/.test(text)) {
    return roundMoney(Number(text.replace(/\./g, "")));
  }
  return roundMoney(Number(text.replace(",", ".")));
}

const copy = {
  es: {
    title: "Usar mi crédito en tienda",
    amount: "Monto a usar",
    useAll: "Usar todo",
    max: (amount: string) => `Máximo ${amount}`,
    available: "Disponible",
    empty: "Aún no tienes crédito a favor…",
    payWithCard: (amount: string) => `Pagas ${amount} con tarjeta`,
    coversOrder: "Cubre todo tu pedido",
    minimumAdjusted: (min: string) => `Ajustamos tu crédito para que el cargo a tu tarjeta sea de al menos ${min}`,
    belowCardMinimum: (min: string) => `El total del pedido es menor que el cargo mínimo de ${min}`,
    summary: "Crédito en tienda",
    fullyCovered: "Tu crédito en tienda cubre todo el pedido",
    fromCredit: (amount: string) => `${amount} salen de tu crédito en tienda`,
    remainder: (amount: string) => `Completa el resto, ${amount}, con tarjeta`,
    totalChanged: (amount: string) => `El total que confirmó el estudio es ${amount}. Revisa tu pedido.`,
    validationFailed: "No pudimos validar tu crédito en tienda. Intenta de nuevo.",
    purchaseUnconfirmed: "No pudimos confirmar tu compra. Revisa tu historial de compras o contacta al estudio antes de intentarlo de nuevo.",
    chargedNotRegistered: "El cargo a tu tarjeta se realizó, pero la compra no quedó registrada. Contacta al estudio para que complete el registro.",
    purchaseReference: (reference: string) => `Referencia de compra: ${reference}`,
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
    payWithCard: (amount: string) => `Pay ${amount} by card`,
    coversOrder: "Covers your entire order",
    minimumAdjusted: (min: string) => `We adjusted your credit so your card is charged at least ${min}`,
    belowCardMinimum: (min: string) => `The order total is below the minimum card charge of ${min}`,
    summary: "Store credit",
    fullyCovered: "Your store credit covers the entire order",
    fromCredit: (amount: string) => `${amount} comes from your store credit`,
    remainder: (amount: string) => `Pay the remaining ${amount} by card`,
    totalChanged: (amount: string) => `The studio confirmed a total of ${amount}. Review your order.`,
    validationFailed: "We couldn’t validate your store credit. Try again.",
    purchaseUnconfirmed: "We couldn’t confirm your purchase. Check your purchase history or contact the studio before trying again.",
    chargedNotRegistered: "Your card was charged, but your purchase wasn’t registered. Contact the studio to complete the registration.",
    purchaseReference: (reference: string) => `Purchase reference: ${reference}`,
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
    payWithCard: (amount: string) => `Vous payez ${amount} par carte`,
    coversOrder: "Couvre toute votre commande",
    minimumAdjusted: (min: string) => `Nous avons ajusté votre crédit pour que le montant débité sur votre carte soit d’au moins ${min}`,
    belowCardMinimum: (min: string) => `Le total de la commande est inférieur au montant minimum de ${min} pour un paiement par carte`,
    summary: "Crédit boutique",
    fullyCovered: "Votre crédit boutique couvre toute la commande",
    fromCredit: (amount: string) => `${amount} sont déduits de votre crédit boutique`,
    remainder: (amount: string) => `Réglez le solde de ${amount} par carte`,
    totalChanged: (amount: string) => `Le studio a confirmé un total de ${amount}. Vérifiez votre commande.`,
    validationFailed: "Impossible de valider votre crédit boutique. Réessayez.",
    purchaseUnconfirmed: "Nous n’avons pas pu confirmer votre achat. Consultez votre historique d’achats ou contactez le studio avant de réessayer.",
    chargedNotRegistered: "Votre carte a été débitée, mais votre achat n’a pas été enregistré. Contactez le studio pour qu’il termine l’enregistrement.",
    purchaseReference: (reference: string) => `Référence de l’achat : ${reference}`,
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
