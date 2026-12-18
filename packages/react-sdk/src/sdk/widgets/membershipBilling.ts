import type { MembershipCardInfo, MembershipNextPayment } from "../client/types";
import type { SdkLang } from "./bookedMeeting";
import { formatCardLabel } from "./cardChangeCopy";

/** «Próximo cobro» y «Tarjeta» en la membresía del perfil. ES / EN / FR. */
export const membershipBillingCopy = {
  es: { nextCharge: "Próximo cobro", card: "Tarjeta" },
  en: { nextCharge: "Next charge", card: "Card" },
  fr: { nextCharge: "Prochain prélèvement", card: "Carte" },
} as const satisfies Record<SdkLang, { nextCharge: string; card: string }>;

const LOCALES: Record<SdkLang, string> = { es: "es-MX", en: "en-US", fr: "fr-FR" };

/**
 * Fecha larga del próximo cobro. `YYYY-MM-DD` se toma como día de calendario (sin pasar por UTC,
 * para que no se corra un día en México); con hora se respeta el instante.
 */
export function formatNextChargeDate(value: string, lang: SdkLang): string | null {
  const dayOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
  const date = dayOnly
    ? new Date(Number(dayOnly[1]), Number(dayOnly[2]) - 1, Number(dayOnly[3]))
    : new Date(value.trim().replace(" ", "T"));
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleDateString(LOCALES[lang], { day: "numeric", month: "long", year: "numeric" });
}

/** «MXN 1,299.00»: código de moneda + monto con dos decimales. null si la moneda no es válida. */
export function formatChargeAmount(amount: number, currency: string, lang: SdkLang): string | null {
  try {
    return new Intl.NumberFormat(LOCALES[lang], {
      style: "currency",
      currency,
      currencyDisplay: "code",
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(amount);
  } catch {
    return null;
  }
}

export type MembershipBillingView = {
  nextCharge: { date: string; amount: string } | null;
  card: string | null;
};

/**
 * Lo que se pinta en el bloque informativo. Cada parte sale sola y solo con datos completos;
 * sin nada, devuelve null y el bloque no se renderiza. Nunca se deduce del catálogo ni de `expiresAt`.
 */
export function membershipBillingView(
  nextPayment: MembershipNextPayment | undefined,
  card: MembershipCardInfo | undefined,
  lang: SdkLang,
): MembershipBillingView | null {
  const date = nextPayment ? formatNextChargeDate(nextPayment.date, lang) : null;
  const amount = nextPayment ? formatChargeAmount(nextPayment.amount, nextPayment.currency, lang) : null;
  const nextCharge = date && amount ? { date, amount } : null;
  const cardLabel = card ? formatCardLabel(card.brand, card.last4) : null;
  if (!nextCharge && !cardLabel) return null;
  return { nextCharge, card: cardLabel };
}
