import { safeStorage } from "../storage/safeStorage";

declare global {
  interface Window {
    __GAFA_DISABLE_OPEN_IN_BROWSER_BANNER__?: boolean;
  }
}

const APP_WEBVIEW_SELECTOR = '[data-gafa-webview="true"], [data-gf-webview="true"]';
const OPT_OUT_ATTR = "data-buq-disable-open-in-browser-banner";

export function isBrowserBannerDisabledByPage(): boolean {
  return window.__GAFA_DISABLE_OPEN_IN_BROWSER_BANNER__ === true ||
    Boolean(document.querySelector(APP_WEBVIEW_SELECTOR)) ||
    Array.from(document.querySelectorAll(`[${OPT_OUT_ATTR}]`)).some((element) =>
      !/^(false|0|no)$/i.test(element.getAttribute(OPT_OUT_ATTR)!.trim()),
    );
}

export function isInAppBrowser(userAgent: string): boolean {
  return /Instagram|FBAN|FBAV|FB_IAB/i.test(userAgent);
}

const DISMISS_KEY = "gafa-sdk:browser-banner-dismissed";
const DISMISSED_ATTR = "data-gafa-browser-banner-dismissed";
const DISMISS_COOKIE = "buq_aviso_navegador=1";
const DISMISS_SECONDS = 86_400;

export function wasBrowserBannerDismissed(): boolean {
  const now = Date.now();
  if (Number(document.documentElement.getAttribute(DISMISSED_ATTR)) > now ||
    Number(safeStorage.getItem("session", DISMISS_KEY)) > now) return true;
  try {
    return document.cookie.split(";").some((cookie) => cookie.trim() === DISMISS_COOKIE);
  } catch {
    return false;
  }
}

export function dismissBrowserBanner(): void {
  const expires = String(Date.now() + DISMISS_SECONDS * 1000);
  document.documentElement.setAttribute(DISMISSED_ATTR, expires);
  safeStorage.setItem("session", DISMISS_KEY, expires);
  try {
    document.cookie = `${DISMISS_COOKIE}; Path=/; Max-Age=${DISMISS_SECONDS}; SameSite=Lax`;
  } catch {
    // The page marker and safeStorage memory cover cookie restrictions.
  }
}

export function shouldShowOpenInBrowserBanner({
  userAgent,
  hasWidgets,
  mountTimedOut = false,
  disabled = false,
}: {
  userAgent: string;
  hasWidgets: boolean;
  mountTimedOut?: boolean;
  disabled?: boolean;
}): boolean {
  return hasWidgets && !disabled && !isBrowserBannerDisabledByPage() && !wasBrowserBannerDismissed() && (
    !safeStorage.isAvailable("local") || !safeStorage.isAvailable("session") ||
    (mountTimedOut && isInAppBrowser(userAgent))
  );
}

export function buildChromeIntent(
  location: Pick<Location, "host" | "pathname" | "search" | "hash" | "protocol">,
): string {
  const scheme = location.protocol.slice(0, -1);
  // Android parses the last # as the intent delimiter, keeping the page fragment in the data URI.
  return `intent://${location.host}${location.pathname}${location.search}${location.hash}#Intent;scheme=${scheme};package=com.android.chrome;end`;
}
