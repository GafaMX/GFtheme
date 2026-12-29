import type { MembershipRenewalStatus, UserMembership } from "../client/types";
import type { SdkLang } from "./bookedMeeting";

/**
 * «Cancelar renovación automática» en la membresía del perfil (Atlas #137, Insight Studio).
 * ES / EN / FR.
 */
export const membershipRenewalCopy = {
  es: {
    cancel: "Cancelar renovación automática",
    title: "Cancelar renovación automática",
    body: "Tu membresía {name} seguirá activa hasta el {date}. Después ya no se hará ningún cobro. Esta acción no genera reembolso.",
    bodyNoDate: "Tu membresía {name} seguirá activa hasta su fecha de vencimiento. Después ya no se hará ningún cobro. Esta acción no genera reembolso.",
    confirm: "Sí, cancelar renovación",
    keep: "Mantener renovación",
    busy: "Cancelando…",
    cancelled: "Renovación cancelada · activa hasta {date}",
    cancelledNoDate: "Renovación cancelada",
    error: "No pudimos cancelar la renovación. Inténtalo de nuevo.",
  },
  en: {
    cancel: "Cancel auto-renewal",
    title: "Cancel auto-renewal",
    body: "Your {name} membership will stay active until {date}. After that, you won't be charged again. This action does not issue a refund.",
    bodyNoDate: "Your {name} membership will stay active until its expiration date. After that, you won't be charged again. This action does not issue a refund.",
    confirm: "Yes, cancel renewal",
    keep: "Keep renewal",
    busy: "Cancelling…",
    cancelled: "Renewal cancelled · active until {date}",
    cancelledNoDate: "Renewal cancelled",
    error: "We couldn't cancel the renewal. Please try again.",
  },
  fr: {
    cancel: "Annuler le renouvellement automatique",
    title: "Annuler le renouvellement automatique",
    body: "Votre abonnement {name} restera actif jusqu'au {date}. Ensuite, aucun prélèvement ne sera effectué. Cette action ne donne droit à aucun remboursement.",
    bodyNoDate: "Votre abonnement {name} restera actif jusqu'à sa date d'expiration. Ensuite, aucun prélèvement ne sera effectué. Cette action ne donne droit à aucun remboursement.",
    confirm: "Oui, annuler le renouvellement",
    keep: "Conserver le renouvellement",
    busy: "Annulation…",
    cancelled: "Renouvellement annulé · actif jusqu'au {date}",
    cancelledNoDate: "Renouvellement annulé",
    error: "Nous n'avons pas pu annuler le renouvellement. Veuillez réessayer.",
  },
} as const satisfies Record<SdkLang, Record<string, string>>;

const LOCALES: Record<SdkLang, string> = { es: "es-MX", en: "en-US", fr: "fr-FR" };

/**
 * Zona en la que gafa.fit guarda `expiration_date` (fin del día, 23:59:59) y en la que el
 * perfil ya muestra «Vence el …» para los socios en México.
 */
export const MEMBERSHIP_EXPIRATION_TIME_ZONE = "America/Mexico_City";

export type CalendarDay = { year: number; month: number; day: number };

function validDay(year: number, month: number, day: number): CalendarDay | null {
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const probe = new Date(Date.UTC(year, month - 1, day));
  if (probe.getUTCMonth() !== month - 1 || probe.getUTCDate() !== day) return null;
  return { year, month, day };
}

function dayInTimeZone(date: Date, timeZone: string): CalendarDay | null {
  try {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(date);
    const get = (type: string) => Number(parts.find((part) => part.type === type)?.value);
    return validDay(get("year"), get("month"), get("day"));
  } catch {
    return null;
  }
}

/**
 * Día de calendario del vencimiento de una membresía, sin correrse por zona horaria:
 * - `YYYY-MM-DD` (respuesta de cancel-renewal) es ese mismo día.
 * - Fecha-hora SIN zona (`2027-01-15 23:59:59`) es hora de pared de gafa.fit: se toma su día.
 * - Carbon ISO-8601 CON zona (`2027-01-16T05:59:59.000000Z` = 15 ene 23:59:59 CDMX) es un
 *   instante: se toma el día en America/Mexico_City.
 */
export function membershipExpirationDay(value?: string | null): CalendarDay | null {
  const raw = typeof value === "string" ? value.trim() : "";
  if (!raw) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?\s*(Z|[+-]\d{2}:?\d{2})?)?$/i.exec(raw);
  if (!match) {
    const parsed = new Date(raw);
    return Number.isNaN(parsed.getTime()) ? null : dayInTimeZone(parsed, MEMBERSHIP_EXPIRATION_TIME_ZONE);
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hasTime = match[4] !== undefined;
  const zone = match[7];
  if (!hasTime || !zone) return validDay(year, month, day);
  const instant = new Date(raw.replace(" ", "T"));
  if (Number.isNaN(instant.getTime())) return validDay(year, month, day);
  return dayInTimeZone(instant, MEMBERSHIP_EXPIRATION_TIME_ZONE) ?? validDay(year, month, day);
}

/** «15 de enero de 2027» / «January 15, 2027» / «15 janvier 2027». null si no hay fecha válida. */
export function formatMembershipExpirationDate(value: string | null | undefined, lang: SdkLang): string | null {
  const parts = membershipExpirationDay(value);
  if (!parts) return null;
  // Mediodía UTC: el mismo día en cualquier zona entre UTC-11 y UTC+11 al formatear en UTC.
  const noon = new Date(Date.UTC(parts.year, parts.month - 1, parts.day, 12));
  return noon.toLocaleDateString(LOCALES[lang], { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
}

export function fillRenewalCopy(template: string, values: { name?: string; date?: string }): string {
  return template.replace("{name}", values.name ?? "").replace("{date}", values.date ?? "");
}

/** Botón visible solo si gafa.fit manda los campos nuevos y dice que se puede cancelar. */
export function canShowCancelRenewal(
  membership: Pick<UserMembership, "renewalStatus" | "canCancelRenewal" | "brandSlug">,
  clientSupportsCancel: boolean,
): boolean {
  return (
    clientSupportsCancel &&
    Boolean(membership.brandSlug) &&
    membership.canCancelRenewal === true &&
    membership.renewalStatus === "active"
  );
}

export function isRenewalCancelled(status: MembershipRenewalStatus | undefined): boolean {
  return status === "cancelled";
}

const GENERIC_API_FALLBACKS = new Set([
  "No pudimos conectar. Revisa tu internet e inténtalo de nuevo.",
  "Tu sesión expiró, entra de nuevo.",
  "No tienes permiso para completar esta acción. Recarga e inténtalo de nuevo.",
  "Revisa los datos ingresados.",
  "Error del servidor, inténtalo de nuevo.",
  "Demasiados intentos, espera un poco.",
  "No pudimos completar la solicitud. Inténtalo de nuevo.",
  "Algo salió mal. Vuelve a intentarlo.",
]);

/**
 * Mensaje del backend (409, etc.) si viene claro; si el cliente solo tiene su genérico
 * por status o no hay mensaje, el genérico traducido de esta acción.
 */
export function cancelRenewalErrorMessage(error: unknown, lang: SdkLang): string {
  const message = error instanceof Error ? error.message.trim() : "";
  if (!message || GENERIC_API_FALLBACKS.has(message)) return membershipRenewalCopy[lang].error;
  return message;
}
