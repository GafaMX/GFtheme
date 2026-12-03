import { useLayoutEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { ExternalLink, X } from "lucide-react";
import { ThemeProvider } from "../theme/theme";
import type { GafaSdkConfig } from "../config";
import type { SdkLang } from "../widgets/bookedMeeting";
import { browserBannerCopy } from "./frases";
import {
  buildChromeIntent,
  dismissBrowserBanner,
  isBrowserBannerDisabledByApp,
  shouldShowOpenInBrowserBanner,
  wasBrowserBannerDismissed,
} from "./inAppBrowser";
import { positionAboveBottomNavigation } from "./browserBannerLayout";
import "./browserBanner.css";

const HOST_ATTR = "data-gafa-browser-banner-root";

function BrowserBanner({ language }: { language: SdkLang }) {
  const bannerRef = useRef<HTMLElement>(null);
  const [hidden, setHidden] = useState(false);
  const visible = !hidden && !isBrowserBannerDisabledByApp() && !wasBrowserBannerDismissed();
  useLayoutEffect(() => {
    const banner = bannerRef.current;
    if (!banner) return;
    positionAboveBottomNavigation(banner);
    // App UserScripts and floating docks can arrive after the first widget renders.
    const interval = window.setInterval(() => {
      if (isBrowserBannerDisabledByApp()) setHidden(true);
      else positionAboveBottomNavigation(banner);
    }, 250);
    return () => window.clearInterval(interval);
  }, [visible]);
  if (!visible) return null;

  const copy = browserBannerCopy[language];
  const userAgent = window.navigator.userAgent;
  const android = /Android/i.test(userAgent);
  const ios = /iPhone|iPad|iPod/i.test(userAgent) ||
    (/Macintosh/i.test(userAgent) && window.navigator.maxTouchPoints > 1);

  function dismiss() {
    dismissBrowserBanner();
    setHidden(true);
  }

  return (
    <section
      ref={bannerRef}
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
        {!android && <p>{ios ? copy.ios : copy.other}</p>}
      </div>
      {android && (
        <a className="gafa-browser-banner__chrome" href={buildChromeIntent(window.location)}>
          {copy.chrome}
          <ExternalLink size={16} aria-hidden="true" />
        </a>
      )}
      <button type="button" className="gafa-browser-banner__dismiss" aria-label={copy.dismiss} onClick={dismiss}>
        <X size={20} aria-hidden="true" />
      </button>
    </section>
  );
}

export function mountBrowserBanner(
  config: Pick<GafaSdkConfig, "language" | "theme" | "disableOpenInBrowserBanner">,
  storageScope: string,
): (() => void) | undefined {
  if (typeof document === "undefined" || !document.body || document.querySelector(`[${HOST_ATTR}]`) ||
    !shouldShowOpenInBrowserBanner(window.navigator.userAgent, config.disableOpenInBrowserBanner)) return;

  const host = document.createElement("div");
  host.setAttribute(HOST_ATTR, "");
  const root = createRoot(host);
  document.body.appendChild(host);
  root.render(
    <ThemeProvider theme={config.theme} storageScope={storageScope}>
      <BrowserBanner language={config.language} />
    </ThemeProvider>,
  );

  return () => {
    root.unmount();
    host.remove();
  };
}
