import { safeStorage } from "../storage/safeStorage";

declare global {
  interface Window {
    __GAFA_DISABLE_OPEN_IN_BROWSER_BANNER__?: boolean;
  }
}

const APP_WEBVIEW_SELECTOR = '[data-gafa-webview="true"], [data-gf-webview="true"]';

export function isBrowserBannerDisabledByApp(): boolean {
  return window.__GAFA_DISABLE_OPEN_IN_BROWSER_BANNER__ === true;
}

export function isInAppBrowser(userAgent: string): boolean {
  return /Instagram|FBAN|FBAV|FB_IAB/i.test(userAgent);
}

const DISMISS_KEY = "gafa-sdk:browser-banner-dismissed";
const DISMISSED_ATTR = "data-gafa-browser-banner-dismissed";
const DISMISS_COOKIE = "gf_oib_dismissed=1";

export function wasBrowserBannerDismissed(): boolean {
  if (document.documentElement.hasAttribute(DISMISSED_ATTR) ||
    safeStorage.getItem("session", DISMISS_KEY) === "1") return true;
  try {
    return document.cookie.split(";").some((cookie) => cookie.trim() === DISMISS_COOKIE);
  } catch {
    return false;
  }
}

export function dismissBrowserBanner(): void {
  document.documentElement.setAttribute(DISMISSED_ATTR, "");
  if (safeStorage.setItem("session", DISMISS_KEY, "1")) return;
  try {
    document.cookie = `${DISMISS_COOKIE}; Path=/; Max-Age=86400; SameSite=Lax`;
  } catch {
    // The page marker and safeStorage memory cover cookie restrictions.
  }
}

export function shouldShowOpenInBrowserBanner(userAgent: string, disabled?: boolean): boolean {
  return !disabled && !isBrowserBannerDisabledByApp() &&
    !document.querySelector(APP_WEBVIEW_SELECTOR) && !wasBrowserBannerDismissed() && (
      isInAppBrowser(userAgent) || !safeStorage.isAvailable("local") || !safeStorage.isAvailable("session")
    );
}

export function buildChromeIntent(
  location: Pick<Location, "host" | "pathname" | "search" | "hash" | "protocol">,
): string {
  const scheme = location.protocol.slice(0, -1);
  // Android parses the last # as the intent delimiter, keeping the page fragment in the data URI.
  return `intent://${location.host}${location.pathname}${location.search}${location.hash}#Intent;scheme=${scheme};package=com.android.chrome;end`;
}
