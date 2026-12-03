/* gafa-sdk loader v1
 * URL pública (NO cambiar en los sitios):
 *   https://cdn.jsdelivr.net/gh/GafaMX/GFtheme@cdn-live/docs/v2-sdk/gafa-sdk.js
 * Este archivo es un puntero estable. El IIFE va en gafa-sdk.bundle*.js.
 * No rotar el nombre de la rama ni pedir a los socios que editen el src.
 */
(function () {
  // BEFORE the async bundle fetch: Weglot / TranslatePress / SPA routers
  // rewrite location while VERSION.txt is in flight. Snapshot token+email
  // (query, hash, or encoded path) so the SDK still opens the popup.
  try {
    var KEY = "gafa-sdk-password-reset-link";
    function looksLikeReset(s) {
      if (!s) return false;
      var n = String(s).replace(/&amp;/gi, "&");
      try {
        n = decodeURIComponent(n);
      } catch (e) {}
      return /[?&#]token=/i.test(n) && /[?&#]email=/i.test(n);
    }
    function saveIfReset(s) {
      if (!looksLikeReset(s)) return;
      sessionStorage.setItem(KEY, s);
    }
    if (typeof window !== "undefined" && window.location) {
      saveIfReset((window.location.search || "") + (window.location.hash || ""));
      saveIfReset(window.location.href);
      try {
        var nav = performance.getEntriesByType("navigation")[0];
        if (nav && nav.name) saveIfReset(nav.name);
      } catch (e2) {}
    }
  } catch (e3) {}

  if (typeof window === "undefined" || window.__GAFA_SDK_LOADER__) {
    return;
  }
  window.__GAFA_SDK_LOADER__ = true;

  var RAW_VERSION =
    "https://raw.githubusercontent.com/GafaMX/GFtheme/cdn-live/docs/v2-sdk/VERSION.txt";
  var GITHUB_TIP = "https://api.github.com/repos/GafaMX/GFtheme/commits/cdn-live";
  var FALLBACK =
    "https://cdn.jsdelivr.net/gh/GafaMX/GFtheme@cdn-live/docs/v2-sdk/gafa-sdk.bundle.js";
  var anchor = typeof document !== "undefined" ? document.currentScript : null;
  var queue = [];
  var loading = false;

  var BANNER_DISMISS_KEY = "gafa-sdk:browser-banner-dismissed";
  var BANNER_DISMISS_ATTR = "data-gafa-browser-banner-dismissed";

  function readHostOptions() {
    var node = document.querySelector("[data-gafa-options]") || document.querySelector("[data-gf-options]");
    try {
      return node ? JSON.parse(node.textContent) || {} : {};
    } catch (e) {
      return {};
    }
  }

  // Match the renderable shortcodes in widgets/registry.ts. The legacy fancy
  // container is only a checkout host and does not render on page load.
  var WIDGET_SHORTCODES = [
    "meetings-calendar", "combo-list", "membership-list", "staff-list", "service-list",
    "login", "register", "password-recovery", "login-register", "login-register-pages",
    "profile-info", "purchase-button", "concierge",
  ];

  function hasSdkMountPoint() {
    var elements = document.querySelectorAll("[data-gf-theme], [data-gafa-v2]");
    return Array.prototype.some.call(elements, function (element) {
      var shortcode = element.getAttribute("data-gf-theme") || element.getAttribute("data-gafa-v2");
      return WIDGET_SHORTCODES.indexOf(shortcode) !== -1;
    });
  }

  // Keep these checks in sync with browserBanner.ts and storage/safeStorage.ts.
  function isInAppBrowser(ua) {
    return /\b(?:Instagram|FBAN|FBAV|FB_IAB)\b/i.test(ua);
  }

  function canUseStorage(kind) {
    try {
      var storage = window[kind];
      if (!storage) return false;
      var key = "gafa-sdk:storage-probe:" + Math.random().toString(36).slice(2);
      storage.setItem(key, "1");
      try {
        if (storage.getItem(key) !== "1") return false;
      } finally {
        storage.removeItem(key);
      }
      return storage.getItem(key) == null;
    } catch (e) {
      return false;
    }
  }

  function sdkHasMounted() {
    // runtime.tsx marks the container before React commits. ThemeProvider
    // renders the .gafa-sdk wrapper directly inside it when React commits.
    return window.GafaThemeSDK && typeof window.GafaThemeSDK.mount === "function" &&
      document.querySelector('[data-gafa-sdk-root="1"] > .gafa-sdk');
  }

  function showTimeoutBanner() {
    if (!document.body || !hasSdkMountPoint() || sdkHasMounted()) return;
    var sdk = window.GafaThemeSDK;
    var config = sdk && sdk.config;
    var options = readHostOptions();
    if (
      options.disableOpenInBrowserBanner === true ||
      (typeof options.TOKENMOVIL === "string" && options.TOKENMOVIL.trim()) ||
      (config && (config.disableOpenInBrowserBanner === true ||
        (typeof config.tokenMovil === "string" && config.tokenMovil.trim())))
    ) return;
    var html = document.documentElement;
    var ua = window.navigator.userAgent;
    if (!isInAppBrowser(ua) && canUseStorage("localStorage") && canUseStorage("sessionStorage")) return;
    if (html.hasAttribute(BANNER_DISMISS_ATTR) || document.querySelector('[data-gafa-browser-banner="sdk"] .gafa-browser-banner')) return;
    try {
      if (window.sessionStorage.getItem(BANNER_DISMISS_KEY) === "1") return;
    } catch (e) {}

    // The bundle (and its translations and styles) may never have loaded.
    var language = String((config && config.language) || options.language || html.lang).trim().toLowerCase().slice(0, 2);
    if (language !== "en" && language !== "fr") language = "es";
    // Keep in sync with browserBannerCopy.ts.
    var copy = {
      es: {
        title: "Abrir en tu navegador",
        ios: 'Toca ⋯ y luego "Abrir en Safari".',
        android: "Abrir en Chrome",
        generic: "Abre esta página en tu navegador habitual.",
        close: "Cerrar aviso",
      },
      en: {
        title: "Open in your browser",
        ios: 'Tap ⋯, then "Open in Safari".',
        android: "Open in Chrome",
        generic: "Open this page in your usual browser.",
        close: "Dismiss notice",
      },
      fr: {
        title: "Ouvrir dans votre navigateur",
        ios: 'Touchez ⋯, puis « Ouvrir dans Safari ».',
        android: "Ouvrir dans Chrome",
        generic: "Ouvrez cette page dans votre navigateur habituel.",
        close: "Fermer l’avis",
      },
    }[language];

    var theme = (config && config.theme) || options.THEME || {};
    var colors = theme.colors || {};
    var banner = document.createElement("section");
    banner.setAttribute("data-gafa-browser-banner", "loader");
    banner.setAttribute("role", "region");
    banner.setAttribute("aria-label", copy.title);
    banner.lang = language;
    banner.style.cssText =
      "position:fixed;z-index:1000;left:0;right:0;bottom:12px;bottom:max(12px,env(safe-area-inset-bottom));" +
      "width:calc(100% - 24px);max-width:420px;margin:0 auto;box-sizing:border-box;" +
      "display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:start;gap:8px;" +
      "padding:14px 10px 14px 16px;font:inherit;font-size:14px;line-height:1.45;" +
      "color:var(--gafa-color-text,var(--sdk-text-color,var(--gafa-banner-text,CanvasText)));" +
      "background:var(--gafa-color-surface,var(--sdk-background-color,var(--gafa-banner-surface,Canvas)));" +
      "border:1px solid var(--gafa-color-border,var(--sdk-border-color,var(--gafa-banner-border,currentColor)));" +
      "border-inline-start:4px solid var(--gafa-color-accent,var(--gafa-banner-accent,currentColor));" +
      "border-radius:var(--gafa-radius-md,16px)";
    if (theme.colorScheme === "light" || theme.colorScheme === "dark") banner.style.colorScheme = theme.colorScheme;
    [
      ["text", colors.text],
      ["surface", colors.surface || colors.background],
      ["border", colors.border],
      ["accent", colors.accent || colors.brand || colors.primary],
    ].forEach(function (entry) {
      if (typeof entry[1] === "string") banner.style.setProperty("--gafa-banner-" + entry[0], entry[1]);
    });

    var content = document.createElement("div");
    var title = document.createElement("strong");
    title.textContent = copy.title;
    title.style.fontSize = "16px";
    content.appendChild(title);
    var location = window.location;
    var isIOS = /\b(?:iPhone|iPad|iPod)\b/i.test(ua) ||
      (/\bMacintosh\b/i.test(ua) && window.navigator.maxTouchPoints > 1);
    var android = /\bAndroid\b/i.test(ua) && /^https?:$/.test(location.protocol) && location.host;
    if (android) {
      var action = document.createElement("a");
      action.href = "intent://" + location.host + location.pathname + location.search + location.hash +
        "#Intent;scheme=" + location.protocol.slice(0, -1) + ";package=com.android.chrome;end";
      action.textContent = copy.android;
      action.style.cssText = "display:flex;width:fit-content;align-items:center;min-height:44px;min-width:44px;" +
        "padding:0 12px;margin-top:8px;color:inherit;border:1px solid currentColor;border-radius:8px;font-weight:600";
      content.appendChild(action);
    } else {
      var instruction = document.createElement("p");
      instruction.textContent = isIOS ? copy.ios : copy.generic;
      instruction.style.margin = "4px 0 0";
      content.appendChild(instruction);
    }
    banner.appendChild(content);

    var close = document.createElement("button");
    close.type = "button";
    close.setAttribute("aria-label", copy.close);
    close.textContent = "×";
    close.style.cssText = "min-width:44px;min-height:44px;cursor:pointer;padding:0;" +
      "color:inherit;background:none;border:0;font:inherit;font-size:24px;line-height:1";
    banner.appendChild(close);
    var observer = new MutationObserver(function () {
      if (sdkHasMounted() || html.hasAttribute(BANNER_DISMISS_ATTR)) remove();
    });
    function remove() {
      observer.disconnect();
      banner.remove();
    }
    function dismiss() {
      try {
        window.sessionStorage.setItem(BANNER_DISMISS_KEY, "1");
      } catch (e) {}
      // Remember the dismissal on this page even without native storage.
      html.setAttribute(BANNER_DISMISS_ATTR, "");
      remove();
    }
    close.addEventListener("click", dismiss);
    banner.addEventListener("keydown", function (event) {
      if (event.key === "Escape") dismiss();
    });
    document.body.appendChild(banner);
    observer.observe(html, { childList: true, subtree: true, attributes: true, attributeFilter: [BANNER_DISMISS_ATTR] });
  }

  function armTimeoutBanner() {
    if (hasSdkMountPoint() && !sdkHasMounted()) window.setTimeout(showTimeoutBanner, 9000);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", armTimeoutBanner, { once: true });
  } else {
    armTimeoutBanner();
  }

  function insert(src, onerror) {
    if (!document) {
      return;
    }
    var s = document.createElement("script");
    s.src = src;
    s.crossOrigin = "anonymous";
    if (onerror) {
      s.onerror = onerror;
    }
    if (anchor && anchor.parentNode) {
      anchor.parentNode.insertBefore(s, anchor.nextSibling);
    } else {
      (document.head || document.documentElement).appendChild(s);
    }
  }

  function loadNext() {
    if (loading) {
      return;
    }
    var src = queue.shift();
    if (!src) {
      return;
    }
    loading = true;
    insert(src, function () {
      loading = false;
      loadNext();
    });
  }

  function enqueue(src) {
    if (!src || queue.indexOf(src) !== -1) {
      return;
    }
    queue.push(src);
    loadNext();
  }

  function parseBundle(text) {
    var bundle = /(?:^|\n)bundle=([A-Za-z0-9._-]+\.js)(?:\r?\n|$)/.exec(text);
    if (!bundle) {
      return null;
    }
    return (
      "https://cdn.jsdelivr.net/gh/GafaMX/GFtheme@cdn-live/docs/v2-sdk/" + bundle[1]
    );
  }

  function tipBundle() {
    var cached = null;
    try {
      cached = sessionStorage.getItem("gafa-sdk-cdn-sha");
    } catch (e) {}
    if (cached) {
      enqueue(
        "https://cdn.jsdelivr.net/gh/GafaMX/GFtheme@" +
          cached +
          "/docs/v2-sdk/gafa-sdk.bundle.js",
      );
      enqueue(FALLBACK);
      return;
    }
    fetch(GITHUB_TIP, {
      cache: "no-store",
      headers: { Accept: "application/vnd.github.sha" },
    })
      .then(function (r) {
        return r.ok ? r.text() : Promise.reject(new Error("tip"));
      })
      .then(function (sha) {
        sha = String(sha).replace(/\s+/g, "");
        if (!/^[0-9a-f]{7,40}$/.test(sha)) {
          throw new Error("sha");
        }
        try {
          sessionStorage.setItem("gafa-sdk-cdn-sha", sha);
        } catch (e2) {}
        enqueue(
          "https://cdn.jsdelivr.net/gh/GafaMX/GFtheme@" +
            sha +
            "/docs/v2-sdk/gafa-sdk.bundle.js",
        );
        enqueue(FALLBACK);
      })
      .catch(function () {
        enqueue(FALLBACK);
      });
  }

  fetch(RAW_VERSION, { cache: "no-store" })
    .then(function (r) {
      return r.ok ? r.text() : Promise.reject(new Error("version"));
    })
    .then(function (text) {
      var src = parseBundle(text);
      if (src) {
        enqueue(src);
        return;
      }
      tipBundle();
    })
    .catch(function () {
      tipBundle();
    });
})();
