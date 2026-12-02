import { currencySymbolGoesAfter, type MoneyCurrency } from "./money";

export function roundMoney(amount: number): number {
  if (!Number.isFinite(amount)) return 0;
  return Math.round((amount + Number.EPSILON * Math.max(1, Math.abs(amount))) * 100) / 100;
}

export function maxStoreCredit(balance: number, totalBeforeCredit: number): number {
  return Math.max(0, roundMoney(Math.min(balance, totalBeforeCredit)));
}

export function storeCreditNumberFormat(currency: MoneyCurrency, language?: string) {
  const locale = currency.locale ?? language ?? "es";
  const region = currency.code === "EUR" ? "ES" : currency.code.slice(0, 2);
  const preferred = /^es$/i.test(locale) && region ? `es-${region}` : locale;
  const options = { minimumFractionDigits: 2, maximumFractionDigits: 2 };
  try {
    return new Intl.NumberFormat(preferred, options);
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

export function parseStoreCredit(value: string, formatter: Intl.NumberFormat): number {
  const text = value.replace(/\s/g, "");
  if (!/^(?:\d+(?:[.,]\d+)*[.,]?|[.,]\d+)$/.test(text)) return 0;

  const comma = text.lastIndexOf(",");
  const dot = text.lastIndexOf(".");
  if (comma >= 0 && dot >= 0) {
    return roundMoney(Number(comma > dot ? text.replace(/\./g, "").replace(",", ".") : text.replace(/,/g, "")));
  }
  const decimal = formatter.formatToParts(1.1).find((part) => part.type === "decimal")?.value;
  if ((decimal !== "," && /^\d{1,3}(,\d{3})+$/.test(text)) || /^\d{1,3}(,\d{3}){2,}$/.test(text)) {
    return roundMoney(Number(text.replace(/,/g, "")));
  }
  if (decimal === "," && /^\d{1,3}(\.\d{3}){2,}$/.test(text)) {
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
