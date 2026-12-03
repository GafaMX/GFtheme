import type { SdkLang } from "../widgets/bookedMeeting";

export const browserBannerCopy = {
  es: {
    title: "Abrir en tu navegador",
    ios: "Toca ⋯ y luego “Abrir en Safari”.",
    android: "Continúa en Chrome para reservar.",
    other: "Abre esta página en tu navegador habitual para reservar.",
    chrome: "Abrir en Chrome",
    dismiss: "Cerrar aviso",
  },
  en: {
    title: "Open in your browser",
    ios: "Tap ⋯, then “Open in Safari”.",
    android: "Continue in Chrome to book.",
    other: "Open this page in your regular browser to book.",
    chrome: "Open in Chrome",
    dismiss: "Dismiss notice",
  },
  fr: {
    title: "Ouvrir dans votre navigateur",
    ios: "Touchez ⋯, puis « Ouvrir dans Safari ».",
    android: "Continuez dans Chrome pour réserver.",
    other: "Ouvrez cette page dans votre navigateur habituel pour réserver.",
    chrome: "Ouvrir dans Chrome",
    dismiss: "Fermer l’avis",
  },
} satisfies Record<SdkLang, Record<string, string>>;
