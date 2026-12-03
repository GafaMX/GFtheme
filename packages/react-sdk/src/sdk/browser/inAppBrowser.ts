import { safeStorage } from "../storage/safeStorage";

declare global {
  interface Window {
    __GAFA_DISABLE_OPEN_IN_BROWSER_BANNER__?: boolean;
  }
}

export const APP_WEBVIEW_SELECTOR = '[data-gafa-webview="true"], [data-gf-webview="true"]';

export function isBrowserBannerDisabledByApp(): boolean {
  return window.__GAFA_DISABLE_OPEN_IN_BROWSER_BANNER__ === true;
}

export function isInAppBrowser(userAgent: string): boolean {
  return /Instagram|FBAN|FBAV|FB_IAB/i.test(userAgent);
}

export function shouldShowBrowserBanner(userAgent: string): boolean {
  return isInAppBrowser(userAgent) ||
    !safeStorage.isAvailable("local") ||
    !safeStorage.isAvailable("session");
}

export function buildChromeIntent(
  location: Pick<Location, "host" | "pathname" | "search" | "hash" | "protocol">,
): string {
  const scheme = location.protocol.slice(0, -1);
  // Android parses the last # as the intent delimiter, keeping the page fragment in the data URI.
  return `intent://${location.host}${location.pathname}${location.search}${location.hash}#Intent;scheme=${scheme};package=com.android.chrome;end`;
}
