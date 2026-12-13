const DEFAULT_LOCALE = "es-MX";

export function resolveSdkLocale(locale?: string, fallback = DEFAULT_LOCALE): string {
  return supportedLocale(locale) ?? supportedLocale(fallback) ?? DEFAULT_LOCALE;
}

function supportedLocale(locale?: string): string | undefined {
  const value = locale?.trim();
  if (!value) return undefined;
  if (value.toLowerCase() === "es") return DEFAULT_LOCALE;
  try {
    return Intl.DateTimeFormat.supportedLocalesOf(value)[0];
  } catch {
    return undefined;
  }
}
