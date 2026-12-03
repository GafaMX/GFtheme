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

  var banner = null;
  var dismissedAttr = "data-gafa-browser-banner-dismissed";
  var dismissKey = "gafa-sdk:browser-banner-dismissed";

  function sdkMounted() {
    if (!window.GafaThemeSDK || typeof window.GafaThemeSDK.mount !== "function") return false;
    var autoscan = document.documentElement.getAttribute("data-gf-autoscan") ||
      (document.body && document.body.getAttribute("data-gf-autoscan"));
    if (window.GAFA_SDK_AUTOSCAN === false || autoscan === "off" || autoscan === "false") return true;
    var calendar = '[data-gf-theme="meetings-calendar"], [data-gafa-v2="meetings-calendar"]';
    if (!document.querySelector(calendar)) return true;
    return Boolean(document.querySelector(
      '[data-gf-theme="meetings-calendar"][data-gafa-sdk-root="1"],' +
      '[data-gafa-v2="meetings-calendar"][data-gafa-sdk-root="1"]',
    ));
  }

  var mountTimer = window.setTimeout(showTimeoutBanner, 9000);
  window.addEventListener("buq:sdk:ready", clearTimeoutBanner);
  window.addEventListener("buq:sdk:mounted", clearTimeoutBanner);

  function stopWatchingMount() {
    window.clearTimeout(mountTimer);
    window.removeEventListener("buq:sdk:ready", clearTimeoutBanner);
    window.removeEventListener("buq:sdk:mounted", clearTimeoutBanner);
    if (banner) banner.remove();
  }

  function clearTimeoutBanner() {
    if (sdkMounted()) stopWatchingMount();
  }

  function readBannerOptions() {
    var node = document.querySelector("[data-gafa-options]") || document.querySelector("[data-gf-options]");
    try {
      return node ? JSON.parse(node.textContent) || {} : {};
    } catch (e) {
      return {};
    }
  }

  function supportedLanguage(value) {
    var prefix = typeof value === "string" ? value.trim().toLowerCase().slice(0, 2) : "";
    return /^(es|en|fr)$/.test(prefix) ? prefix : "";
  }

  function showTimeoutBanner() {
    if (sdkMounted() || document.querySelector("[data-gafa-browser-banner-root]") ||
      document.documentElement.hasAttribute(dismissedAttr)) {
      stopWatchingMount();
      return;
    }
    try {
      if (window.sessionStorage.getItem(dismissKey) === "1") {
        stopWatchingMount();
        return;
      }
    } catch (e) {}

    var options = readBannerOptions();
    var sdkConfig = window.GafaThemeSDK && window.GafaThemeSDK.config;
    var language = supportedLanguage(sdkConfig && sdkConfig.language) ||
      supportedLanguage(options.language) || supportedLanguage(document.documentElement.lang) || "es";
    // Mirrors the SDK's browser/frases.ts. This loader runs without the bundle.
    var copy = {
      es: {
        title: "Abrir en tu navegador",
        ios: "Toca ⋯ y luego “Abrir en Safari”.",
        android: "Continúa en Chrome para reservar.",
        other: "Abre esta página en tu navegador habitual para reservar.",
        chrome: "Abrir en Chrome",
        dismiss: "Cerrar aviso",
      },
      en: {
        title: "Open in your browser",
        ios: "Tap ⋯, then “Open in Safari”.",
        android: "Continue in Chrome to book.",
        other: "Open this page in your regular browser to book.",
        chrome: "Open in Chrome",
        dismiss: "Dismiss notice",
      },
      fr: {
        title: "Ouvrir dans votre navigateur",
        ios: "Touchez ⋯, puis « Ouvrir dans Safari ».",
        android: "Continuez dans Chrome pour réserver.",
        other: "Ouvrez cette page dans votre navigateur habituel pour réserver.",
        chrome: "Ouvrir dans Chrome",
        dismiss: "Fermer l’avis",
      },
    }[language];

    var ua = window.navigator.userAgent;
    var android = /Android/i.test(ua);
    var ios = /iPhone|iPad|iPod/i.test(ua) ||
      (/Macintosh/i.test(ua) && window.navigator.maxTouchPoints > 1);
    var theme = (sdkConfig && sdkConfig.theme) || options.THEME || options.theme || {};
    var colors = theme.colors || {};
    banner = document.createElement("section");
    banner.setAttribute("data-gafa-browser-banner-timeout", "");
    banner.setAttribute("role", "region");
    banner.setAttribute("aria-label", copy.title);
    banner.lang = language;
    banner.style.cssText = "position:fixed;z-index:9990;left:50%;transform:translateX(-50%);" +
      "bottom:12px;bottom:calc(12px + env(safe-area-inset-bottom, 0px));" +
      "box-sizing:border-box;width:calc(100% - 24px);max-width:32rem;display:flex;align-items:flex-start;" +
      "gap:8px;padding:12px;border-radius:var(--gafa-radius-md, 16px);font:inherit;font-size:14px;line-height:1.4;" +
      "text-align:start;background-color:var(--gafa-color-surface-raised, var(--sdk-input-bg, var(--gafa-banner-surface, Canvas)));" +
      "color:var(--gafa-color-text, var(--sdk-text-color, var(--gafa-banner-text, CanvasText)));" +
      "border:1px solid var(--gafa-color-border, var(--sdk-border-color, var(--gafa-banner-border, var(--gafa-banner-brand, currentColor))));";
    if (theme.colorScheme === "light" || theme.colorScheme === "dark") {
      banner.style.colorScheme = theme.colorScheme;
    }
    if (colors.surfaceRaised || colors.surface) {
      banner.style.setProperty("--gafa-banner-surface", colors.surfaceRaised || colors.surface);
    }
    if (colors.text) banner.style.setProperty("--gafa-banner-text", colors.text);
    if (colors.border) banner.style.setProperty("--gafa-banner-border", colors.border);
    if (colors.brand || colors.primary) {
      banner.style.setProperty("--gafa-banner-brand", colors.brand || colors.primary);
    }

    var content = document.createElement("div");
    content.style.cssText = "flex:1;min-width:0;padding:3px";
    var title = document.createElement("strong");
    title.style.cssText = "display:block;font-size:1.125rem";
    title.textContent = copy.title;
    content.appendChild(title);
    var instruction = document.createElement("p");
    instruction.style.cssText = "margin:4px 0 0;color:inherit";
    instruction.textContent = android ? copy.android : ios ? copy.ios : copy.other;
    content.appendChild(instruction);
    if (android) {
      var chrome = document.createElement("a");
      var location = window.location;
      chrome.href = "intent://" + location.host + location.pathname + location.search +
        "#Intent;scheme=https;package=com.android.chrome;end";
      chrome.textContent = copy.chrome;
      chrome.style.cssText = "display:inline-flex;align-items:center;min-width:44px;min-height:44px;" +
        "box-sizing:border-box;margin-top:10px;padding:0 12px;font-weight:600;text-decoration:none;" +
        "border:1px solid var(--gafa-color-primary, var(--gafa-banner-brand, currentColor));" +
        "border-radius:var(--gafa-radius-md, 16px);" +
        "background-color:var(--gafa-color-primary, ButtonFace);color:var(--gafa-color-primary-text, ButtonText);";
      content.appendChild(chrome);
    }
    banner.appendChild(content);

    var close = document.createElement("button");
    close.type = "button";
    close.textContent = "×";
    close.setAttribute("aria-label", copy.dismiss);
    close.style.cssText = "display:inline-grid;place-items:center;min-width:44px;min-height:44px;" +
      "padding:0;color:inherit;background:transparent;border:1px solid currentColor;" +
      "border-radius:var(--gafa-radius-md, 16px);font-size:20px;cursor:pointer;";
    close.addEventListener("click", dismissBanner);
    banner.appendChild(close);
    banner.addEventListener("keydown", function (event) {
      if (event.key === "Escape") {
        event.stopPropagation();
        dismissBanner();
      }
    });
    (document.body || document.documentElement).appendChild(banner);
  }

  function dismissBanner() {
    document.documentElement.setAttribute(dismissedAttr, "");
    try {
      window.sessionStorage.setItem(dismissKey, "1");
    } catch (e) {}
    stopWatchingMount();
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
