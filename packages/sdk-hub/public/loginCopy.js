const copy = {
  es: {
    description: "El tablero de lo que está pasando en el SDK. Sitios, reservas, compras — con nombres, no con IDs.",
    label: "Llave de operación",
    placeholder: "Tu llave de operación",
    submit: "Entrar",
    local: "Local: buq-hub-dev",
    missing: "Falta la llave de operación del Hub en este entorno.",
    invalid: "La llave de operación no es válida.",
  },
  en: {
    description: "View SDK activity by site, booking, and purchase.",
    label: "Operation key",
    placeholder: "Your operation key",
    submit: "Sign in",
    local: "Local: buq-hub-dev",
    missing: "The Hub operation key is missing in this environment.",
    invalid: "The operation key is invalid.",
  },
  fr: {
    description: "Consultez l’activité du SDK par site, réservation et achat.",
    label: "Clé d’opération",
    placeholder: "Votre clé d’opération",
    submit: "Se connecter",
    local: "Local : buq-hub-dev",
    missing: "La clé d’opération du Hub est absente de cet environnement.",
    invalid: "La clé d’opération est invalide.",
  },
};

/** @param {readonly string[]} languages */
export function resolveLoginCopy(languages) {
  for (const tag of languages) {
    const lang = tag.toLowerCase().split("-")[0];
    if (lang === "es" || lang === "en" || lang === "fr") return { lang, ...copy[lang] };
  }
  return { lang: "es", ...copy.es };
}
