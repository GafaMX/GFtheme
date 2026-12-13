import { resolveSdkLocale } from "../locale";

export type MoneyCurrency = {
  prefix: string;
  suffix: string;
  code: string;
};

/** Prefijo visible. No uses Intl `style: currency` con MXN por default: Guatemala veía `$` en vez de `Q`. */
const PREFIX_BY_CODE: Record<string, string> = {
  MXN: "$",
  USD: "US$",
  GTQ: "Q",
  EUR: "€",
  GBP: "£",
  COP: "$",
  CLP: "$",
  ARS: "$",
  PEN: "S/",
  CRC: "₡",
  BRL: "R$",
};

export function prefixForCurrencyCode(code: string): string {
  const normalized = code.trim().toUpperCase();
  if (!normalized) return "$";
  return PREFIX_BY_CODE[normalized] ?? `${normalized} `;
}

export function resolveMoneyCurrency(raw: unknown): MoneyCurrency | null {
  if (raw == null || raw === "") return null;

  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (!trimmed) return null;
    const upper = trimmed.toUpperCase();
    if (upper === "Q" || upper === "GTQ") {
      return { prefix: "Q", suffix: "GTQ", code: "GTQ" };
    }
    if (trimmed === "€" || upper === "EUR") {
      return { prefix: "€", suffix: "EUR", code: "EUR" };
    }
    if (upper.length === 3 && /^[A-Z]{3}$/.test(upper)) {
      return { prefix: prefixForCurrencyCode(upper), suffix: upper, code: upper };
    }
    return { prefix: trimmed, suffix: "", code: "" };
  }

  if (typeof raw === "object") {
    const rec = raw as Record<string, unknown>;
    const codeRaw = rec.code3 ?? rec.code ?? rec.iso;
    const prefixRaw = rec.prefijo ?? rec.prefix;
    const suffixRaw = rec.sufijo ?? rec.suffix;
    const code = typeof codeRaw === "string" ? codeRaw.trim().toUpperCase() : "";
    const prefix = typeof prefixRaw === "string" ? prefixRaw.trim() : "";
    const suffix = typeof suffixRaw === "string" ? suffixRaw.trim() : "";
    const inferredCode = code || (/^[A-Z]{3}$/.test(suffix) ? suffix : prefix === "Q" ? "GTQ" : prefix === "€" ? "EUR" : "");
    if (!prefix && !inferredCode) return null;
    return {
      prefix: prefix || prefixForCurrencyCode(inferredCode),
      suffix: suffix || inferredCode,
      code: inferredCode,
    };
  }

  return null;
}

/** En España y la zona euro el símbolo va detrás: 85€, no €85. */
export function currencySymbolGoesAfter(prefix: string, code = ""): boolean {
  const symbol = prefix.trim();
  const normalized = code.trim().toUpperCase();
  return symbol === "€" || normalized === "EUR";
}

export function formatMoney(amount: number, prefix = "$", suffix = "", code = "", locale?: string): string {
  const formatted = new Intl.NumberFormat(resolveSdkLocale(locale), {
    minimumFractionDigits: amount % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(amount);
  const withSymbol = currencySymbolGoesAfter(prefix, code)
    ? `${formatted}€`
    : `${prefix}${formatted}`;
  return suffix ? `${withSymbol} ${suffix}` : withSymbol;
}

export function formatCatalogAmount(amount: number | undefined, currencyRaw: unknown, locale?: string): string | undefined {
  if (amount == null) return undefined;
  const currency = resolveMoneyCurrency(currencyRaw);
  if (!currency) return formatMoney(amount, "$", "", "", locale);
  return formatMoney(amount, currency.prefix, "", currency.code, locale);
}
