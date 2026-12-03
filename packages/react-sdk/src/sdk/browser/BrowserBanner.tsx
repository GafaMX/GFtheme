import { useState } from "react";
import { createRoot } from "react-dom/client";
import { ExternalLink, X } from "lucide-react";
import { safeStorage } from "../storage/safeStorage";
import { ThemeProvider, type GafaBrandTheme } from "../theme/theme";
import type { SdkLang } from "../widgets/bookedMeeting";
import { browserBannerCopy } from "./frases";
import { buildChromeIntent, shouldShowBrowserBanner } from "./inAppBrowser";
import "./browserBanner.css";

const DISMISS_KEY = "gafa-sdk:browser-banner-dismissed";
// Shared with the standalone loader, including when sessionStorage is blocked.
const DISMISSED_ATTR = "data-gafa-browser-banner-dismissed";
const HOST_ATTR = "data-gafa-browser-banner-root";

function wasDismissed(): boolean {
  return document.documentElement.hasAttribute(DISMISSED_ATTR) ||
    safeStorage.getItem("session", DISMISS_KEY) === "1";
}

function BrowserBanner({ language }: { language: SdkLang }) {
  const [dismissed, setDismissed] = useState(false);
  if (dismissed || wasDismissed()) return null;

  const copy = browserBannerCopy[language];
  const userAgent = window.navigator.userAgent;
  const android = /Android/i.test(userAgent);
  const ios = /iPhone|iPad|iPod/i.test(userAgent) ||
    (/Macintosh/i.test(userAgent) && window.navigator.maxTouchPoints > 1);

  function dismiss() {
    safeStorage.setItem("session", DISMISS_KEY, "1");
    document.documentElement.setAttribute(DISMISSED_ATTR, "");
    setDismissed(true);
  }

  return (
    <section
      className="gafa-browser-banner"
      role="region"
      aria-label={copy.title}
      lang={language}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.stopPropagation();
          dismiss();
        }
      }}
    >
      <div className="gafa-browser-banner__content">
        <strong>{copy.title}</strong>
        <p>{android ? copy.android : ios ? copy.ios : copy.other}</p>
        {android && (
          <a className="gafa-browser-banner__chrome" href={buildChromeIntent(window.location)}>
            {copy.chrome}
            <ExternalLink size={16} aria-hidden="true" />
          </a>
        )}
      </div>
      <button type="button" className="gafa-browser-banner__dismiss" aria-label={copy.dismiss} onClick={dismiss}>
        <X size={20} aria-hidden="true" />
      </button>
    </section>
  );
}

export function mountBrowserBanner({
  language,
  theme,
  storageScope,
}: {
  language: SdkLang;
  theme?: GafaBrandTheme;
  storageScope: string;
}): (() => void) | undefined {
  if (typeof document === "undefined" || !document.body || wasDismissed() ||
    document.querySelector(`[${HOST_ATTR}]`) ||
    !shouldShowBrowserBanner(window.navigator.userAgent)) return;

  const host = document.createElement("div");
  host.setAttribute(HOST_ATTR, "");
  const root = createRoot(host);
  document.body.appendChild(host);
  root.render(
    <ThemeProvider theme={theme} storageScope={storageScope}>
      <BrowserBanner language={language} />
    </ThemeProvider>,
  );

  return () => {
    root.unmount();
    host.remove();
  };
}
