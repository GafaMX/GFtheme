import type { SdkLang } from "./bookedMeeting";

/** «Cambiar tarjeta» de una membresía (perfil). ES / EN / FR. */
export const cardChangeCopy = {
  es: {
    button: "Cambiar tarjeta",
    title: "Cambiar tarjeta",
    introBefore: "Se usará para los próximos cobros de ",
    introAfter: ".",
    noCharge: "Guardarla no genera ningún cargo.",
    cancel: "Cancelar",
    save: "Guardar tarjeta",
    saving: "Guardando…",
    loading: "Preparando el formulario de tarjeta…",
    loadError: "No pudimos abrir el formulario de tarjeta. Inténtalo de nuevo.",
    retry: "Reintentar",
    saveError: "No pudimos guardar la tarjeta. Revisa los datos e inténtalo de nuevo.",
    finishError: "Tu banco aceptó la tarjeta, pero no pudimos asignarla a tu membresía. Inténtalo de nuevo.",
    doneTitle: "Tarjeta actualizada",
    doneBefore: "Los próximos cobros de ",
    doneWithCard: " se harán con ",
    doneNoCard: " se harán con tu nueva tarjeta.",
    close: "Listo",
    closeAria: "Cerrar",
  },
  en: {
    button: "Change card",
    title: "Change card",
    introBefore: "It will be used for the next charges of ",
    introAfter: ".",
    noCharge: "Saving it doesn't charge anything.",
    cancel: "Cancel",
    save: "Save card",
    saving: "Saving…",
    loading: "Preparing the card form…",
    loadError: "We couldn't open the card form. Please try again.",
    retry: "Try again",
    saveError: "We couldn't save the card. Check the details and try again.",
    finishError: "Your bank accepted the card, but we couldn't assign it to your membership. Please try again.",
    doneTitle: "Card updated",
    doneBefore: "The next charges of ",
    doneWithCard: " will use ",
    doneNoCard: " will use your new card.",
    close: "Done",
    closeAria: "Close",
  },
  fr: {
    button: "Changer de carte",
    title: "Changer de carte",
    introBefore: "Elle sera utilisée pour les prochains prélèvements de ",
    introAfter: ".",
    noCharge: "L'enregistrer n'entraîne aucun prélèvement.",
    cancel: "Annuler",
    save: "Enregistrer la carte",
    saving: "Enregistrement…",
    loading: "Préparation du formulaire de carte…",
    loadError: "Impossible d'ouvrir le formulaire de carte. Veuillez réessayer.",
    retry: "Réessayer",
    saveError: "Impossible d'enregistrer la carte. Vérifiez les informations et réessayez.",
    finishError:
      "Votre banque a accepté la carte, mais nous n'avons pas pu l'associer à votre abonnement. Veuillez réessayer.",
    doneTitle: "Carte mise à jour",
    doneBefore: "Les prochains prélèvements de ",
    doneWithCard: " se feront avec ",
    doneNoCard: " se feront avec votre nouvelle carte.",
    close: "Terminé",
    closeAria: "Fermer",
  },
} as const satisfies Record<SdkLang, Record<string, string>>;

export type CardChangeCopy = (typeof cardChangeCopy)[SdkLang];

/** «Visa •••• 4242». Sin datos de la tarjeta, null. */
export function formatCardLabel(cardBrand?: string, last4?: string): string | null {
  const digits = (last4 ?? "").replace(/\D/g, "").slice(-4);
  if (!digits) return null;
  const brand = (cardBrand ?? "").trim();
  const pretty = brand ? brand.charAt(0).toUpperCase() + brand.slice(1) : "";
  return (pretty ? pretty + " " : "") + "•••• " + digits;
}
