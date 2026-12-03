import React, { useState } from "react";
import { createRoot } from "react-dom/client";
import type { GafaSdkConfig } from "../config";
import { safeStorage } from "../storage/safeStorage";
import { ThemeProvider } from "../theme/theme";
import { parseSdkLang } from "../widgets/bookedMeeting";
import { BANNER_DISMISS_ATTR, BANNER_DISMISS_KEY, buildChromeIntent, isInAppBrowser, isIOS } from "./browserBanner";
import { browserBannerCopy } from "./browserBannerCopy";
import "./browserBanner.css";

function wasDismissed(doc: Document): boolean {
  return doc.documentElement.hasAttribute(BANNER_DISMISS_ATTR) ||
    safeStorage.getItem("session", BANNER_DISMISS_KEY) === "1";
}

function BrowserBanner({ doc, language }: { doc: Document; language: GafaSdkConfig["language"] }) {
  const [dismissed, setDismissed] = useState(() => wasDismissed(doc));
  if (dismissed || !doc.defaultView) return null;

  const { location, navigator } = doc.defaultView;
  const copy = browserBannerCopy[parseSdkLang(language)];
  const intent = /\bAndroid\b/i.test(navigator.userAgent) ? buildChromeIntent(location) : null;
  const instruction = isIOS(navigator.userAgent, navigator.maxTouchPoints) ? copy.ios : copy.generic;

  function dismiss() {
    safeStorage.setItem("session", BANNER_DISMISS_KEY, "1");
    // The standalone loader may be using its own in-memory fallback.
    doc.documentElement.setAttribute(BANNER_DISMISS_ATTR, "");
    setDismissed(true);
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
        {intent ? (
          <a className="gafa-browser-banner__action" href={intent}>{copy.android}</a>
        ) : (
          <p>{instruction}</p>
        )}
      </div>
      <button className="gafa-browser-banner__dismiss" type="button" aria-label={copy.close} onClick={dismiss}>
        <span aria-hidden="true">×</span>
      </button>
    </section>
  );
}

export function mountBrowserBanner(doc: Document, config: GafaSdkConfig): (() => void) | undefined {
  if (config.disableOpenInBrowserBanner || config.tokenMovil?.trim()) return;
  if (!doc.body || !doc.defaultView || wasDismissed(doc)) return;
  if (doc.querySelector('[data-gafa-browser-banner="sdk"]')) return;
  if (
    !isInAppBrowser(doc.defaultView.navigator.userAgent) &&
    safeStorage.isAvailable("local") && safeStorage.isAvailable("session")
  ) return;

  const host = doc.createElement("div");
  host.setAttribute("data-gafa-browser-banner", "sdk");
  doc.body.appendChild(host);
  const root = createRoot(host);
  root.render(
    <ThemeProvider theme={config.theme} storageScope={`${config.companyId}:${config.publicClientId ?? "x"}`}>
      <BrowserBanner doc={doc} language={config.language} />
    </ThemeProvider>,
  );

  return () => {
    root.unmount();
    host.remove();
  };
}
