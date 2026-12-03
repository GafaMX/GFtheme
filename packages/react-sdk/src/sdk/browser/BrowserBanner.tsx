import { useLayoutEffect, useRef } from "react";
import { createRoot } from "react-dom/client";
import { ExternalLink, X } from "lucide-react";
import { ThemeProvider } from "../theme/theme";
import type { GafaSdkConfig } from "../config";
import type { SdkLang } from "../widgets/bookedMeeting";
import { browserBannerCopy } from "./frases";
import {
  buildChromeIntent,
  dismissBrowserBanner,
  isBrowserBannerDisabledByPage,
  shouldShowOpenInBrowserBanner,
  wasBrowserBannerDismissed,
} from "./inAppBrowser";
import { positionAboveBottomNavigation } from "./browserBannerLayout";
import "./browserBanner.css";

const HOST_ATTR = "data-gafa-browser-banner-root";

function BrowserBanner({ language, onClose }: { language: SdkLang; onClose: () => void }) {
  const bannerRef = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const banner = bannerRef.current;
    if (!banner) return;
    const update = () => {
      if (isBrowserBannerDisabledByPage() || wasBrowserBannerDismissed()) onClose();
      else positionAboveBottomNavigation(banner);
    };
    // App UserScripts and floating docks can arrive after the first widget renders.
    update();
    window.dispatchEvent(new Event("buq:sdk:browser-banner-rendered"));
    const interval = window.setInterval(update, 250);
    return () => window.clearInterval(interval);
  }, [onClose]);

  const copy = browserBannerCopy[language];
  const userAgent = window.navigator.userAgent;
  const android = /Android/i.test(userAgent);
  const ios = /iPhone|iPad|iPod/i.test(userAgent) ||
    (/Macintosh/i.test(userAgent) && window.navigator.maxTouchPoints > 1);

  function dismiss() {
    dismissBrowserBanner();
    onClose();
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
  widget: Element,
): (() => void) | undefined {
  if (typeof document === "undefined" || !document.body || document.querySelector(`[${HOST_ATTR}]`) ||
    !shouldShowOpenInBrowserBanner({
      userAgent: window.navigator.userAgent,
      hasWidgets: widget.isConnected,
      disabled: config.disableOpenInBrowserBanner,
    })) return;

  const host = document.createElement("div");
  host.setAttribute(HOST_ATTR, "");
  const root = createRoot(host);
  document.body.appendChild(host);
  let mounted = true;
  function remove() {
    if (!mounted) return;
    mounted = false;
    root.unmount();
    host.remove();
  }

  root.render(
    <ThemeProvider theme={config.theme} storageScope={storageScope}>
      <BrowserBanner language={config.language} onClose={() => queueMicrotask(remove)} />
    </ThemeProvider>,
  );

  return remove;
}
