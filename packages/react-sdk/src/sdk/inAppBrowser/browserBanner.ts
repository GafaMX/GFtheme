export const BANNER_DISMISS_KEY = "gafa-sdk:browser-banner-dismissed";
export const BANNER_DISMISS_ATTR = "data-gafa-browser-banner-dismissed";
export const BANNER_DISMISS_COOKIE = "buq_aviso_navegador=1; Path=/; Max-Age=86400; SameSite=Lax";

export function hasBannerDismissalCookie(doc: Document): boolean {
  try {
    return /(?:^|;\s*)buq_aviso_navegador=1(?:;|$)/.test(doc.cookie);
  } catch {
    return false;
  }
}

const DISABLE_BANNER_FLAG = "__GAFA_DISABLE_OPEN_IN_BROWSER_BANNER__";
const DISABLE_BANNER_ATTR = "data-buq-disable-open-in-browser-banner";

declare global {
  interface Window {
    __GAFA_DISABLE_OPEN_IN_BROWSER_BANNER__?: boolean;
  }
}

export function isBrowserBannerDisabled(win: Window): boolean {
  if (win[DISABLE_BANNER_FLAG] === true) return true;
  return Array.from(win.document.querySelectorAll(`[${DISABLE_BANNER_ATTR}]`)).some(
    (node) => !/^(false|0|no)$/i.test(node.getAttribute(DISABLE_BANNER_ATTR)?.trim() ?? ""),
  );
}

/** The app can inject the flag after the SDK has already started mounting. */
export function watchBrowserBannerOptOut(win: Window, onDisable: () => void): () => void {
  const original = Object.getOwnPropertyDescriptor(win, DISABLE_BANNER_FLAG);
  const doc = win.document;
  const observer = new MutationObserver(() => {
    if (doc.documentElement.hasAttribute(BANNER_DISMISS_ATTR) || isBrowserBannerDisabled(win)) onDisable();
  });
  observer.observe(doc.documentElement, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: [DISABLE_BANNER_ATTR, BANNER_DISMISS_ATTR],
  });
  const onStorage = ({ key, newValue, storageArea }: StorageEvent) => {
    if (key !== BANNER_DISMISS_KEY || newValue !== "1") return;
    try {
      if (storageArea === win.sessionStorage) onDisable();
    } catch {
      // A blocked getter cannot identify this event's storage area.
    }
  };
  win.addEventListener("storage", onStorage);
  const stopWatching = () => {
    observer.disconnect();
    win.removeEventListener("storage", onStorage);
  };

  if (original && (!original.configurable || !original.writable)) {
    // Respect host property descriptors. The fallback only checks the global flag.
    const timer = win.setInterval(() => {
      if (win[DISABLE_BANNER_FLAG] === true) onDisable();
    }, 2000);
    return () => {
      win.clearInterval(timer);
      stopWatching();
    };
  }

  let value = win[DISABLE_BANNER_FLAG];
  const setValue = (next: boolean | undefined) => {
    value = next;
    if (next === true) onDisable();
  };
  Object.defineProperty(win, DISABLE_BANNER_FLAG, {
    configurable: true,
    enumerable: original?.enumerable ?? true,
    get: () => value,
    set: setValue,
  });

  return () => {
    stopWatching();
    if (Object.getOwnPropertyDescriptor(win, DISABLE_BANNER_FLAG)?.set !== setValue) return;
    if (!original && value === undefined) {
      delete win[DISABLE_BANNER_FLAG];
      return;
    }
    Object.defineProperty(win, DISABLE_BANNER_FLAG, {
      configurable: true,
      writable: true,
      enumerable: original?.enumerable ?? true,
      value,
    });
  };
}

// The loader mirrors this for the plain-DOM timeout banner.
export function watchBottomDock(doc: Document, win: Window, host: HTMLElement): () => void {
  const update = () => {
    const height = doc.documentElement.clientHeight || win.innerHeight;
    let offset = 0;
    const studioDockSelector = ".aw-tabs, [data-buq-dock]";
    const docks = doc.querySelectorAll(`${studioDockSelector}, nav, [role='navigation'], [data-gafa-bottom-dock], .gafa-concierge-bar`);
    for (const dock of docks) {
      const rect = dock.getBoundingClientRect();
      if (!rect.height || rect.top < height / 2 || rect.top >= height) continue;
      if (dock.matches(studioDockSelector)) {
        offset = Math.max(offset, height - rect.top);
        continue;
      }
      for (let element: Element | null = dock; element && element !== doc.body; element = element.parentElement) {
        const { position, bottom } = win.getComputedStyle(element);
        if ((position === "fixed" || position === "sticky") && bottom !== "auto") {
          offset = Math.max(offset, height - rect.top);
          break;
        }
      }
    }
    host.style.setProperty("--gafa-banner-dock-offset", `${offset}px`);
  };

  const observer = new MutationObserver(update);
  observer.observe(doc.body, { subtree: true, childList: true });
  win.addEventListener("resize", update);
  update();

  return () => {
    observer.disconnect();
    win.removeEventListener("resize", update);
  };
}

export function isIOS(userAgent: string, maxTouchPoints: number): boolean {
  return /\b(?:iPhone|iPad|iPod)\b/i.test(userAgent) ||
    (/\bMacintosh\b/i.test(userAgent) && maxTouchPoints > 1);
}

// Some reset links carry an encoded query in the route itself.
function safeIntentPath(pathname: string): string {
  let decoded = pathname;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    // Inspect the recognizable delimiters even in malformed paths.
    decoded = pathname.replace(/%3f|%23|%26|%3d/gi, (encoded) => decodeURIComponent(encoded));
  }
  if (!/[?&#](?:token|email)=/i.test(decoded)) return pathname;
  return pathname.split(/%3f|%23|%26|[?&#]/i, 1)[0] || "/";
}

export function buildChromeIntent(url: Pick<Location, "protocol" | "host" | "pathname">): string | null {
  if (!/^https?:$/.test(url.protocol) || !url.host) return null;
  const scheme = url.protocol.slice(0, -1);
  return `intent://${url.host}${safeIntentPath(url.pathname)}#Intent;scheme=${scheme};package=com.android.chrome;end`;
}
