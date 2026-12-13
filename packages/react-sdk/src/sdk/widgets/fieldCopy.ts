import { resolveSdkLocale } from "../locale";
import { parseSdkLang, type SdkLang } from "./bookedMeeting";

/** Textos de los campos de formulario compartidos (registro y cuenta). */
export const fieldCopy = {
  es: {
    pickDate: "Elegir fecha",
    clear: "Limpiar",
    close: "Cerrar",
    selectOption: "Selecciona una opción",
    prevMonth: "Mes anterior",
    nextMonth: "Mes siguiente",
    month: "Mes",
    year: "Año",
  },
  en: {
    pickDate: "Choose a date",
    clear: "Clear",
    close: "Close",
    selectOption: "Select an option",
    prevMonth: "Previous month",
    nextMonth: "Next month",
    month: "Month",
    year: "Year",
  },
  fr: {
    pickDate: "Choisir une date",
    clear: "Effacer",
    close: "Fermer",
    selectOption: "Sélectionnez une option",
    prevMonth: "Mois précédent",
    nextMonth: "Mois suivant",
    month: "Mois",
    year: "Année",
  },
} satisfies Record<SdkLang, Record<string, string>>;

export type FieldCopy = (typeof fieldCopy)["es"];

/** Idioma de los textos y locale de los formatos, con la misma regla que el resto del SDK. */
export function resolveFieldLanguage(language?: string, locale?: string): { lang: SdkLang; locale: string; copy: FieldCopy } {
  const lang = parseSdkLang(language);
  return { lang, locale: resolveSdkLocale(locale ?? language, lang), copy: fieldCopy[lang] };
}

/** "YYYY-MM-DD" con el formato largo del locale: "13 de diciembre de 2026", "December 13, 2026". */
export function formatFieldDate(value: string, locale: string): string {
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(year, (month ?? 1) - 1, day ?? 1);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString(locale, { day: "numeric", month: "long", year: "numeric" });
}
