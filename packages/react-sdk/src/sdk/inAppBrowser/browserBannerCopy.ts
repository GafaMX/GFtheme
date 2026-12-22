import type { SdkLang } from "../widgets/bookedMeeting";

// Keep the standalone loader's copy in sync. It must work without the bundle.
export const browserBannerCopy = {
  es: {
    title: "Abrir en tu navegador",
    ios: 'Toca ⋯ y luego "Abrir en Safari".',
    android: "Abrir en Chrome",
    generic: "Abre esta página en tu navegador habitual.",
    close: "Cerrar aviso",
  },
  en: {
    title: "Open in your browser",
    ios: 'Tap ⋯, then "Open in Safari".',
    android: "Open in Chrome",
    generic: "Open this page in your usual browser.",
    close: "Dismiss notice",
  },
  fr: {
    title: "Ouvrir dans votre navigateur",
    ios: 'Touchez ⋯, puis « Ouvrir dans Safari ».',
    android: "Ouvrir dans Chrome",
    generic: "Ouvrez cette page dans votre navigateur habituel.",
    close: "Fermer l’avis",
  },
} satisfies Record<SdkLang, Record<string, string>>;
