import React from "react";
import { createRoot } from "react-dom/client";
import type { GafaSdkConfig } from "../config";
import { safeStorage } from "../storage/safeStorage";
import { ThemeProvider } from "../theme/theme";
import { parseSdkLang } from "../widgets/bookedMeeting";
import {
  BANNER_DISMISS_ATTR,
  BANNER_DISMISS_COOKIE,
  BANNER_DISMISS_KEY,
  buildChromeIntent,
  hasBannerDismissalCookie,
  isBrowserBannerDisabled,
  isIOS,
  watchBottomDock,
  watchBrowserBannerOptOut,
} from "./browserBanner";
import { browserBannerCopy } from "./browserBannerCopy";
import "./browserBanner.css";

function wasDismissed(doc: Document): boolean {
  return doc.documentElement.hasAttribute(BANNER_DISMISS_ATTR) ||
    safeStorage.getItem("session", BANNER_DISMISS_KEY) === "1" ||
    hasBannerDismissalCookie(doc);
}

function shouldShowOpenInBrowserBanner(doc: Document, win: Window, config: GafaSdkConfig): boolean {
  if (config.disableOpenInBrowserBanner || isBrowserBannerDisabled(win) || wasDismissed(doc)) return false;
  // A widget is already mounting. The CDN loader handles a social-browser timeout.
  return !safeStorage.isAvailable("local") || !safeStorage.isAvailable("session");
}

function BrowserBanner({ doc, language, onDismiss }: {
  doc: Document;
  language: GafaSdkConfig["language"];
  onDismiss(): void;
}) {
  const win = doc.defaultView;
  if (!win || isBrowserBannerDisabled(win) || wasDismissed(doc)) return null;

  const { location, navigator } = win;
  const copy = browserBannerCopy[parseSdkLang(language)];
  const intent = /\bAndroid\b/i.test(navigator.userAgent) ? buildChromeIntent(location) : null;
  const instruction = isIOS(navigator.userAgent, navigator.maxTouchPoints) ? copy.ios : copy.generic;

  function dismiss() {
    doc.documentElement.setAttribute(BANNER_DISMISS_ATTR, "");
    safeStorage.setItem("session", BANNER_DISMISS_KEY, "1");
    try {
      doc.cookie = BANNER_DISMISS_COOKIE;
    } catch {
      // The storage fallback still remembers this dismissal on this page.
    }
    onDismiss();
  }

  return (
    <section
      className="gafa-browser-banner"
      lang={language}
      role="region"
      aria-label={copy.title}
      onKeyDown={(event) => {
        if (event.key === "Escape") dismiss();
      }}
    >
      <div className="gafa-browser-banner__content">
        <strong>{copy.title}</strong>
        {!intent && <p>{instruction}</p>}
      </div>
      {intent && <a className="gafa-browser-banner__action" href={intent}>{copy.android}</a>}
      <button className="gafa-browser-banner__dismiss" type="button" aria-label={copy.close} onClick={dismiss}>
        <span aria-hidden="true">×</span>
      </button>
    </section>
  );
}

export function mountBrowserBanner(mountPoint: Element, config: GafaSdkConfig): (() => void) | undefined {
  const doc = mountPoint.ownerDocument;
  const win = doc.defaultView;
  if (!mountPoint.isConnected || !doc.body || !win || doc.querySelector('[data-gafa-browser-banner="sdk"]')) return;
  if (!shouldShowOpenInBrowserBanner(doc, win, config)) return;

  const host = doc.createElement("div");
  host.setAttribute("data-gafa-browser-banner", "sdk");
  doc.body.appendChild(host);
  const root = createRoot(host);
  const stopWatchingDock = watchBottomDock(doc, win, host);
  let removed = false;
  const remove = () => {
    if (removed) return;
    removed = true;
    stopWatchingOptOut();
    stopWatchingDock();
    root.unmount();
    host.remove();
  };
  const stopWatchingOptOut = watchBrowserBannerOptOut(win, remove);
  root.render(
    <ThemeProvider theme={config.theme} storageScope={`${config.companyId}:${config.publicClientId ?? "x"}`}>
      <BrowserBanner doc={doc} language={config.language} onDismiss={remove} />
    </ThemeProvider>,
  );

  return remove;
}
