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

  var BANNER_DISMISS_KEY = "gafa-sdk:browser-banner-dismissed";
  var BANNER_DISMISS_ATTR = "data-gafa-browser-banner-dismissed";
  var DISABLE_BANNER_ATTR = "data-buq-disable-open-in-browser-banner";
  var BANNER_DISMISS_COOKIE = "buq_aviso_navegador=1; Path=/; Max-Age=86400; SameSite=Lax";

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
      // Like mountPurchaseButton in the registry, existing triggers use delegation.
      if (shortcode === "purchase-button" && (element.querySelector("button, a") || element.textContent.trim())) {
        return false;
      }
      return WIDGET_SHORTCODES.indexOf(shortcode) !== -1;
    });
  }

  function isInAppBrowser(ua) {
    return /\b(?:Instagram|FBAN|FBAV|FB_IAB)\b/i.test(ua);
  }

  // Keep the native probe in sync with storage/safeStorage.ts.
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

  function wasBannerDismissed() {
    if (document.documentElement.hasAttribute(BANNER_DISMISS_ATTR)) return true;
    try {
      if (window.sessionStorage.getItem(BANNER_DISMISS_KEY) === "1") return true;
    } catch (e) {}
    try {
      return /(?:^|;\s*)buq_aviso_navegador=1(?:;|$)/.test(document.cookie);
    } catch (e) {
      return false;
    }
  }

  function rememberBannerDismissal() {
    try {
      window.sessionStorage.setItem(BANNER_DISMISS_KEY, "1");
    } catch (e) {}
    try {
      document.cookie = BANNER_DISMISS_COOKIE;
    } catch (e) {}
  }

  function isBrowserBannerDisabled(options, config) {
    if (
      window.__GAFA_DISABLE_OPEN_IN_BROWSER_BANNER__ === true ||
      options.disableOpenInBrowserBanner === true ||
      (config && config.disableOpenInBrowserBanner === true)
    ) return true;

    return Array.prototype.some.call(document.querySelectorAll("[" + DISABLE_BANNER_ATTR + "]"), function (node) {
      return !/^(false|0|no)$/i.test(node.getAttribute(DISABLE_BANNER_ATTR).trim());
    });
  }

  function shouldShowOpenInBrowserBanner(ua, options, config, failed) {
    if (
      !hasSdkMountPoint() ||
      sdkHasMounted() ||
      isBrowserBannerDisabled(options, config) ||
      wasBannerDismissed() ||
      document.querySelector("[data-gafa-browser-banner]")
    ) return false;
    return !canUseStorage("localStorage") || !canUseStorage("sessionStorage") ||
      (failed && isInAppBrowser(ua));
  }

  // Keep this in sync with watchBottomDock in browserBanner.ts.
  function watchBottomDock(host) {
    function update() {
      var height = document.documentElement.clientHeight || window.innerHeight;
      var offset = 0;
      var studioDockSelector = ".aw-tabs, [data-buq-dock]";
      var docks = document.querySelectorAll(studioDockSelector + ", nav, [role='navigation'], [data-gafa-bottom-dock], .gafa-concierge-bar");
      Array.prototype.forEach.call(docks, function (dock) {
        var rect = dock.getBoundingClientRect();
        if (!rect.height || rect.top < height / 2 || rect.top >= height) return;
        if (dock.matches(studioDockSelector)) {
          offset = Math.max(offset, height - rect.top);
          return;
        }
        for (var element = dock; element && element !== document.body; element = element.parentElement) {
          var style = window.getComputedStyle(element);
          if ((style.position === "fixed" || style.position === "sticky") && style.bottom !== "auto") {
            offset = Math.max(offset, height - rect.top);
            break;
          }
        }
      });
      host.style.setProperty("--gafa-banner-dock-offset", offset + "px");
    }

    var observer = new MutationObserver(update);
    observer.observe(document.body, { subtree: true, childList: true });
    window.addEventListener("resize", update);
    update();
    return function () {
      observer.disconnect();
      window.removeEventListener("resize", update);
    };
  }

  // Keep in sync with safeIntentPath in browserBanner.ts.
  function safeIntentPath(pathname) {
    var decoded = pathname;
    try {
      decoded = decodeURIComponent(pathname);
    } catch (e) {
      decoded = pathname.replace(/%3f|%23|%26|%3d/gi, function (encoded) {
        return decodeURIComponent(encoded);
      });
    }
    if (!/[?&#](?:token|email)=/i.test(decoded)) return pathname;
    return pathname.split(/%3f|%23|%26|[?&#]/i, 1)[0] || "/";
  }

  function showBrowserBanner(failed) {
    if (!document.body) return false;
    var sdk = window.GafaThemeSDK;
    var config = sdk && sdk.config;
    var options = readHostOptions();
    var html = document.documentElement;
    var ua = window.navigator.userAgent;
    if (!shouldShowOpenInBrowserBanner(ua, options, config, failed)) return false;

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
    var host = document.createElement("div");
    host.setAttribute("data-gafa-browser-banner", "loader");
    host.style.cssText =
      "position:fixed;z-index:1000;left:0;right:0;bottom:var(--gafa-banner-dock-offset,0px);" +
      "width:calc(100% - 24px);max-width:420px;margin:0 auto;padding-bottom:8px;" +
      "padding-bottom:max(8px,env(safe-area-inset-bottom,0px));pointer-events:none";

    var banner = document.createElement("section");
    banner.setAttribute("role", "region");
    banner.setAttribute("aria-label", copy.title);
    banner.lang = language;
    banner.style.cssText =
      "display:flex;align-items:center;gap:6px;box-sizing:border-box;pointer-events:auto;" +
      "padding:4px 6px 4px 12px;font:inherit;font-size:14px;line-height:1.35;" +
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
    content.style.cssText = "flex:1;min-width:0";
    var title = document.createElement("strong");
    title.textContent = copy.title;
    title.style.fontSize = "15px";
    content.appendChild(title);
    banner.appendChild(content);
    var location = window.location;
    var isIOS = /\b(?:iPhone|iPad|iPod)\b/i.test(ua) ||
      (/\bMacintosh\b/i.test(ua) && window.navigator.maxTouchPoints > 1);
    var android = /\bAndroid\b/i.test(ua) && /^https?:$/.test(location.protocol) && location.host;
    if (android) {
      var action = document.createElement("a");
      action.href = "intent://" + location.host + safeIntentPath(location.pathname) +
        "#Intent;scheme=" + location.protocol.slice(0, -1) + ";package=com.android.chrome;end";
      action.textContent = copy.android;
      action.style.cssText = "display:inline-flex;align-items:center;justify-content:center;min-height:44px;min-width:44px;" +
        "max-width:44%;padding:0 9px;text-align:center;color:inherit;border:1px solid currentColor;" +
        "border-radius:8px;font-weight:600";
      banner.appendChild(action);
    } else {
      var instruction = document.createElement("p");
      instruction.textContent = isIOS ? copy.ios : copy.generic;
      instruction.style.margin = "2px 0 0";
      content.appendChild(instruction);
    }

    var close = document.createElement("button");
    close.type = "button";
    close.setAttribute("aria-label", copy.close);
    close.textContent = "×";
    close.style.cssText = "min-width:44px;min-height:44px;cursor:pointer;padding:0;" +
      "color:inherit;background:none;border:0;font:inherit;font-size:24px;line-height:1";
    banner.appendChild(close);
    function checkOptOut() {
      var currentSdk = window.GafaThemeSDK;
      return isBrowserBannerDisabled(options, currentSdk && currentSdk.config);
    }
    var observer = new MutationObserver(function () {
      if (
        !host.isConnected ||
        !hasSdkMountPoint() ||
        sdkHasMounted() ||
        checkOptOut() ||
        html.hasAttribute(BANNER_DISMISS_ATTR)
      ) remove();
    });
    function onStorage(event) {
      if (event.key !== BANNER_DISMISS_KEY || event.newValue !== "1") return;
      try {
        if (event.storageArea === window.sessionStorage) remove();
      } catch (e) {}
    }
    function remove() {
      observer.disconnect();
      window.removeEventListener("storage", onStorage);
      window.clearInterval(optOutTimer);
      stopWatchingDock();
      host.remove();
    }
    function dismiss() {
      rememberBannerDismissal();
      // Remember the dismissal on this page even when storage and cookies fail.
      html.setAttribute(BANNER_DISMISS_ATTR, "");
      remove();
    }
    close.addEventListener("click", dismiss);
    banner.addEventListener("keydown", function (event) {
      if (event.key === "Escape") dismiss();
    });
    host.appendChild(banner);
    document.body.appendChild(host);
    var stopWatchingDock = watchBottomDock(host);
    window.addEventListener("storage", onStorage);
    var optOutTimer = window.setInterval(function () {
      var currentSdk = window.GafaThemeSDK;
      if (window.__GAFA_DISABLE_OPEN_IN_BROWSER_BANNER__ === true ||
          (currentSdk && currentSdk.config && currentSdk.config.disableOpenInBrowserBanner === true)) remove();
    }, 2000);
    observer.observe(html, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: [BANNER_DISMISS_ATTR, DISABLE_BANNER_ATTR],
    });
    return true;
  }

  function startBrowserBanner() {
    showBrowserBanner(false);
  }

  function showConfirmedFailure() {
    showBrowserBanner(true);
  }
  window.addEventListener("gafa-sdk:mount-error", showConfirmedFailure, { once: true });

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", startBrowserBanner, { once: true });
  } else {
    startBrowserBanner();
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
      if (queue.length) {
        loadNext();
      } else if (src !== FALLBACK) {
        enqueue(FALLBACK);
      } else {
        showConfirmedFailure();
      }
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
