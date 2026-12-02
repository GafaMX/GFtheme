export function resolveSdkLocale(locale?: string, fallback = "es"): string {
  try {
    return Intl.DateTimeFormat.supportedLocalesOf(locale?.trim() || fallback)[0] ?? fallback;
  } catch {
    return fallback;
  }
}
