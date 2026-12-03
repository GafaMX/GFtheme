export const BANNER_DISMISS_KEY = "gafa-sdk:browser-banner-dismissed";
export const BANNER_DISMISS_ATTR = "data-gafa-browser-banner-dismissed";

export function isInAppBrowser(userAgent: string): boolean {
  return /\b(?:Instagram|FBAN|FBAV|FB_IAB)\b/i.test(userAgent) ||
    (/\bAndroid\b/i.test(userAgent) && /;\s*wv\)/i.test(userAgent));
}

export function isIOS(userAgent: string, maxTouchPoints: number): boolean {
  return /\b(?:iPhone|iPad|iPod)\b/i.test(userAgent) ||
    (/\bMacintosh\b/i.test(userAgent) && maxTouchPoints > 1);
}

export function buildChromeIntent(url: Pick<Location, "protocol" | "host" | "pathname" | "search">): string | null {
  if (!/^https?:$/.test(url.protocol) || !url.host) return null;
  return `intent://${url.host}${url.pathname}${url.search}#Intent;scheme=https;package=com.android.chrome;end`;
}
