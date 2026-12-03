import { safeStorage } from "../storage/safeStorage";

export function isInAppBrowser(userAgent: string): boolean {
  return /Instagram|FBAN|FBAV|FB_IAB/i.test(userAgent) ||
    (/Android/i.test(userAgent) && /;\s*wv\)/i.test(userAgent));
}

export function shouldShowBrowserBanner(userAgent: string): boolean {
  return isInAppBrowser(userAgent) ||
    !safeStorage.isAvailable("local") ||
    !safeStorage.isAvailable("session");
}

export function buildChromeIntent(location: Pick<Location, "host" | "pathname" | "search">): string {
  return `intent://${location.host}${location.pathname}${location.search}#Intent;scheme=https;package=com.android.chrome;end`;
}
