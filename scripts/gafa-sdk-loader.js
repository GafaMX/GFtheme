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
  // Sin limite, un raw.githubusercontent / api.github.com lento (webview de
  // Instagram, red movil) dejaba el calendario esperando el VERSION.txt antes
  // de pedir el bundle. Pasado el limite se usa el bundle de respaldo (jsDelivr).
  var VERSION_TIMEOUT_MS = 3500;
  var TIP_TIMEOUT_MS = 3500;
  var anchor = typeof document !== "undefined" ? document.currentScript : null;
  var queue = [];
  var loading = false;

  var banner = null;
  var dismissedAttr = "data-gafa-browser-banner-dismissed";
  var dismissKey = "gafa-sdk:browser-banner-dismissed";
  var dismissCookie = "buq_aviso_navegador=1";
  var dismissSeconds = 86400;
  var optOutAttr = "data-buq-disable-open-in-browser-banner";

  // Declarative shortcodes that render UI. Fancy and delegated buy links have no React root.
  var renderingShortcodes = [
    "meetings-calendar", "combo-list", "membership-list", "staff-list", "service-list",
    "login", "register", "password-recovery", "login-register", "login-register-pages",
    "profile-info", "purchase-button", "concierge",
  ];
  var renderedAttr = "data-gafa-sdk-rendered";
  var mountPoints = [];
  var mountTimer;
  var mountObserver;
  var visibleBannerTimer;
  var showingStorageFailure = false;

  function collectMountPoints() {
    return Array.prototype.filter.call(
      document.querySelectorAll("[data-gf-theme], [data-gafa-v2]"),
      function (node) {
        var name = node.getAttribute("data-gf-theme") || node.getAttribute("data-gafa-v2");
        if (name === "purchase-button" && !node.hasAttribute(renderedAttr)) {
          // A blank purchase-button mounts a widget; authored content is handled by delegation.
          return !node.querySelector("button, a") && !node.textContent.trim();
        }
        return renderingShortcodes.indexOf(name) !== -1;
      },
    );
  }

  function hasRenderedWidget() {
    return mountPoints.some(function (node) {
      if (!node.isConnected) return false;
      if (node.getAttribute(renderedAttr) === "1") return true;
      // A cached older bundle still renders ThemeProvider directly inside its registered root.
      return node.getAttribute("data-gafa-sdk-root") === "1" &&
        node.firstElementChild && node.firstElementChild.matches(".gafa-sdk[data-color-scheme]");
    });
  }

  function bundleConfig() {
    return (window.GafaThemeSDK && window.GafaThemeSDK.config) || {};
  }

  function bannerDisabled() {
    return window.__GAFA_DISABLE_OPEN_IN_BROWSER_BANNER__ === true ||
      bundleConfig().disableOpenInBrowserBanner === true ||
      readBannerOptions().disableOpenInBrowserBanner === true ||
      Boolean(document.querySelector('[data-gafa-webview="true"], [data-gf-webview="true"]')) ||
      Array.prototype.some.call(document.querySelectorAll("[" + optOutAttr + "]"), function (node) {
        return !/^(false|0|no)$/i.test(node.getAttribute(optOutAttr).trim());
      });
  }

  // Same write/read/remove probe as the SDK. Keep native property access inside the try.
  function storageAvailable(property) {
    try {
      var storage = window[property];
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

  function wasBannerDismissed() {
    var now = Date.now();
    if (Number(document.documentElement.getAttribute(dismissedAttr)) > now) return true;
    try {
      if (Number(window.sessionStorage.getItem(dismissKey)) > now) return true;
    } catch (e) {}
    try {
      return document.cookie.split(";").some(function (cookie) { return cookie.trim() === dismissCookie; });
    } catch (e) {
      return false;
    }
  }

  function isInAppBrowser() {
    return /Instagram|FBAN|FBAV|FB_IAB/i.test(window.navigator.userAgent);
  }

  function storageBlocked() {
    return !storageAvailable("localStorage") || !storageAvailable("sessionStorage");
  }

  function hasMountPoints() {
    return mountPoints.some(function (node) { return node.isConnected; });
  }

  function sdkBannerRendered() {
    return Boolean(document.querySelector("[data-gafa-browser-banner-root] .gafa-browser-banner"));
  }

  function shouldShowOpenInBrowserBanner(blocked, mountTimedOut) {
    return hasMountPoints() && !bannerDisabled() && !wasBannerDismissed() &&
      (blocked || (mountTimedOut && isInAppBrowser() && !hasRenderedWidget()));
  }

  function startWatchingMount() {
    mountPoints = collectMountPoints();
    if (!hasMountPoints() || bannerDisabled() || wasBannerDismissed() || sdkBannerRendered()) return;

    var blocked = storageBlocked();
    if (shouldShowOpenInBrowserBanner(blocked, false)) {
      showBanner(true);
    } else {
      var autoscan = document.documentElement.getAttribute("data-gf-autoscan");
      if (autoscan === null && document.body) autoscan = document.body.getAttribute("data-gf-autoscan");
      if (window.GAFA_SDK_AUTOSCAN === false || autoscan === "off" || autoscan === "false" ||
        !isInAppBrowser() || hasRenderedWidget()) return;
      mountTimer = window.setTimeout(function () {
        var nowBlocked = storageBlocked();
        if (shouldShowOpenInBrowserBanner(nowBlocked, true) && !sdkBannerRendered()) showBanner(nowBlocked);
        else stopWatchingMount();
      }, 9000);
    }
    if (typeof MutationObserver === "function") {
      mountObserver = new MutationObserver(clearTimeoutBanner);
      mountPoints.forEach(function (node) {
        mountObserver.observe(node, { attributeFilter: [renderedAttr], childList: true });
      });
    }
    window.addEventListener("buq:sdk:ready", clearTimeoutBanner);
    window.addEventListener("buq:sdk:browser-banner-rendered", clearTimeoutBanner);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", startWatchingMount, { once: true });
  } else {
    startWatchingMount();
  }

  function stopWatchingMount() {
    window.clearTimeout(mountTimer);
    window.clearInterval(visibleBannerTimer);
    if (mountObserver) mountObserver.disconnect();
    window.removeEventListener("buq:sdk:ready", clearTimeoutBanner);
    window.removeEventListener("buq:sdk:browser-banner-rendered", clearTimeoutBanner);
    if (banner) banner.remove();
    banner = null;
  }

  function clearTimeoutBanner() {
    if (bannerDisabled() || wasBannerDismissed() || sdkBannerRendered() ||
      (!showingStorageFailure && hasRenderedWidget()) || !hasMountPoints()) stopWatchingMount();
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

  // Mirrors browserBannerLayout.ts. The standalone loader has no access to the bundle.
  function positionAboveBottomNavigation() {
    var viewportHeight = window.innerHeight;
    var offset = 0;
    document.querySelectorAll("nav, [role=navigation], [data-gafa-bottom-dock], [data-gafa-concierge-bar], .aw-tabs, [data-buq-dock]").forEach(function (node) {
      for (var container = node; container && container !== document.body; container = container.parentElement) {
        var style = window.getComputedStyle(container);
        var isBottomPositioned = (style.position === "fixed" || style.position === "sticky") &&
          style.bottom !== "auto";
        if (!isBottomPositioned && !container.matches("[data-gafa-bottom-dock], .aw-tabs, [data-buq-dock]")) continue;
        var rect = container.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0 && rect.top > viewportHeight / 2 &&
          rect.top < viewportHeight && style.visibility !== "hidden") {
          offset = Math.max(offset, viewportHeight - rect.top);
        }
        break;
      }
    });
    var property = "--gafa-browser-banner-dock-offset";
    var value = offset + "px";
    if (banner.style.getPropertyValue(property) !== value) banner.style.setProperty(property, value);
  }

  function showBanner(blocked) {
    showingStorageFailure = blocked;
    var options = readBannerOptions();
    var sdkConfig = bundleConfig();
    var language = supportedLanguage(sdkConfig.language) ||
      supportedLanguage(options.language) || supportedLanguage(document.documentElement.lang) || "es";
    // Mirrors the SDK's browser/frases.ts. This loader runs without the bundle.
    var copy = {
      es: {
        title: "Abrir en tu navegador",
        ios: "Toca ⋯ y luego “Abrir en Safari”.",
        other: "Abre esta página en tu navegador habitual para reservar.",
        chrome: "Abrir en Chrome",
        dismiss: "Cerrar aviso",
      },
      en: {
        title: "Open in your browser",
        ios: "Tap ⋯, then “Open in Safari”.",
        other: "Open this page in your regular browser to book.",
        chrome: "Open in Chrome",
        dismiss: "Dismiss notice",
      },
      fr: {
        title: "Ouvrir dans votre navigateur",
        ios: "Touchez ⋯, puis « Ouvrir dans Safari ».",
        other: "Ouvrez cette page dans votre navigateur habituel pour réserver.",
        chrome: "Ouvrir dans Chrome",
        dismiss: "Fermer l’avis",
      },
    }[language];

    var ua = window.navigator.userAgent;
    var android = /Android/i.test(ua);
    var ios = /iPhone|iPad|iPod/i.test(ua) ||
      (/Macintosh/i.test(ua) && window.navigator.maxTouchPoints > 1);
    var theme = sdkConfig.theme || options.THEME || options.theme || {};
    var colors = theme.colors || {};
    banner = document.createElement("section");
    banner.setAttribute("data-gafa-browser-banner-fallback", blocked ? "storage" : "timeout");
    banner.setAttribute("role", "region");
    banner.setAttribute("aria-label", copy.title);
    banner.lang = language;
    banner.style.cssText = "position:fixed;z-index:1000;left:50%;transform:translateX(-50%);" +
      "--gafa-browser-banner-clearance:max(var(--gafa-browser-banner-dock-offset, 0px), var(--gafa-browser-banner-bottom-offset, 0px));" +
      "bottom:8px;bottom:calc(8px + var(--gafa-browser-banner-clearance));" +
      "box-sizing:border-box;width:calc(100% - 24px);max-width:32rem;display:flex;align-items:center;" +
      "gap:8px;padding:8px;padding-bottom:calc(8px + max(0px, env(safe-area-inset-bottom, 0px) - var(--gafa-browser-banner-clearance)));" +
      "border-radius:var(--gafa-radius-md, 16px);font:inherit;font-size:14px;line-height:1.4;" +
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
    content.style.cssText = "flex:1;min-width:0;padding-inline-start:4px";
    var title = document.createElement("strong");
    title.style.cssText = "display:block;font-size:1rem";
    title.textContent = copy.title;
    content.appendChild(title);
    if (!android) {
      var instruction = document.createElement("p");
      instruction.style.cssText = "margin:2px 0 0;color:inherit";
      instruction.textContent = ios ? copy.ios : copy.other;
      content.appendChild(instruction);
    }
    banner.appendChild(content);
    if (android) {
      var chrome = document.createElement("a");
      var location = window.location;
      chrome.href = "intent://" + location.host + location.pathname + location.search + location.hash +
        "#Intent;scheme=" + location.protocol.slice(0, -1) + ";package=com.android.chrome;end";
      chrome.textContent = copy.chrome;
      chrome.style.cssText = "display:inline-flex;align-items:center;min-width:44px;min-height:44px;" +
        "box-sizing:border-box;flex:0 0 auto;padding:0 8px;font-weight:600;text-decoration:none;" +
        "border:1px solid var(--gafa-color-primary, var(--gafa-banner-brand, currentColor));" +
        "border-radius:var(--gafa-radius-md, 16px);" +
        "background-color:var(--gafa-color-primary, ButtonFace);color:var(--gafa-color-primary-text, ButtonText);";
      banner.appendChild(chrome);
    }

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
    positionAboveBottomNavigation();
    visibleBannerTimer = window.setInterval(function () {
      clearTimeoutBanner();
      if (banner) positionAboveBottomNavigation();
    }, 250);
  }

  function dismissBanner() {
    var expires = String(Date.now() + dismissSeconds * 1000);
    document.documentElement.setAttribute(dismissedAttr, expires);
    try {
      window.sessionStorage.setItem(dismissKey, expires);
    } catch (e) {}
    try {
      document.cookie = dismissCookie + "; Path=/; Max-Age=" + dismissSeconds + "; SameSite=Lax";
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

  // fetch() con tiempo limite. Rechaza con Error("timeout") si se pasa; usa
  // AbortController cuando existe para cortar la conexion de verdad.
  function fetchWithTimeout(url, options, ms) {
    return new Promise(function (resolve, reject) {
      var done = false;
      var controller =
        typeof AbortController !== "undefined" ? new AbortController() : null;
      var timer = setTimeout(function () {
        if (done) return;
        done = true;
        if (controller) {
          try {
            controller.abort();
          } catch (e) {}
        }
        reject(new Error("timeout"));
      }, ms);
      var init = {};
      for (var k in options) init[k] = options[k];
      if (controller) init.signal = controller.signal;
      fetch(url, init).then(
        function (r) {
          if (done) return;
          done = true;
          clearTimeout(timer);
          resolve(r);
        },
        function (err) {
          if (done) return;
          done = true;
          clearTimeout(timer);
          reject(err);
        },
      );
    });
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
    fetchWithTimeout(
      GITHUB_TIP,
      {
        cache: "no-store",
        headers: { Accept: "application/vnd.github.sha" },
      },
      TIP_TIMEOUT_MS,
    )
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

  fetchWithTimeout(RAW_VERSION, { cache: "no-store" }, VERSION_TIMEOUT_MS)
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
    .catch(function (err) {
      // Timeout = GitHub esta lento desde esta red: ni siquiera se consulta su
      // API (tambien seria lenta), se va directo al bundle de respaldo.
      if (err && err.message === "timeout") {
        enqueue(FALLBACK);
        return;
      }
      tipBundle();
    });
})();
