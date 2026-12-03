import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import {
  GAFA_SDK_FALLBACK_BUNDLE,
  GAFA_SDK_GITHUB_TIP,
  GAFA_SDK_PUBLIC_SCRIPT,
  GAFA_SDK_VERSION_URLS,
  parseEmbedVersion,
  resolveBundleUrl,
} from "./cdnLoader";
import { bootGafaSdkFromDom } from "./embed";
import { BANNER_DISMISS_ATTR, BANNER_DISMISS_COOKIE, BANNER_DISMISS_KEY, buildChromeIntent } from "./inAppBrowser/browserBanner";
import { browserBannerCopy } from "./inAppBrowser/browserBannerCopy";
import type { GafaSdk } from "./runtime";
import { bootstrapableWidgets } from "./widgets/registry";

const LOADER_PATH = resolve(__dirname, "../../../../scripts/gafa-sdk-loader.js");
const safari = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1";
const chrome = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/129.0.0.0 Mobile Safari/537.36";
const webView = chrome.replace("Pixel 8)", "Pixel 8; wv)");
const instagram = `${safari} Instagram 350.0.0.0`;

describe("cdnLoader", () => {
  it("la URL pública de los sitios no cambia", () => {
    expect(GAFA_SDK_PUBLIC_SCRIPT).toBe(
      "https://cdn.jsdelivr.net/gh/GafaMX/GFtheme@cdn-live/docs/v2-sdk/gafa-sdk.js",
    );
  });

  it("lee el nombre stampado del bundle desde VERSION.txt", () => {
    const parsed = parseEmbedVersion(
      "commit=8256c6b2c7f3ae5d43a0c7ac32438359a18f012d\nshort=8256c6b\nbundle=gafa-sdk.bundle.20260825T001201Z.js\n",
    );
    expect(parsed.bundle).toBe("gafa-sdk.bundle.20260825T001201Z.js");
    expect(resolveBundleUrl("bundle=gafa-sdk.bundle.20260825T001201Z.js\n")).toBe(
      "https://cdn.jsdelivr.net/gh/GafaMX/GFtheme@cdn-live/docs/v2-sdk/gafa-sdk.bundle.20260825T001201Z.js",
    );
  });

  it("un VERSION viejo sin bundle= no pinnea un commit (raw puede ir atrasado)", () => {
    expect(resolveBundleUrl("commit=a5f01af76509b24a483a9b7722e6279a754e3732\n")).toBe(
      GAFA_SDK_FALLBACK_BUNDLE,
    );
  });

  it("sin VERSION cae al bundle @cdn-live", () => {
    expect(resolveBundleUrl("")).toBe(GAFA_SDK_FALLBACK_BUNDLE);
  });
});

describe("gafa-sdk-loader.js", () => {
  const host = window as Window & { __GAFA_SDK_LOADER__?: boolean };
  let sdk: GafaSdk | undefined;

  afterEach(() => {
    act(() => sdk?.unmountAll());
    sdk = undefined;
    delete host.__GAFA_SDK_LOADER__;
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    delete window.GafaThemeSDK;
    delete window.GafaSdk;
    delete window.GafaSdkReady;
    delete window.GAFA_SDK_AUTOSCAN;
    delete window.__GAFA_DISABLE_OPEN_IN_BROWSER_BANNER__;
    document.cookie = "gf_oib_dismissed=; Path=/; Max-Age=0";
    document.documentElement.removeAttribute("lang");
    document.documentElement.removeAttribute(BANNER_DISMISS_ATTR);
    window.history.replaceState(null, "", "/");
    sessionStorage.removeItem(BANNER_DISMISS_KEY);
    document.head.innerHTML = "";
    document.body.innerHTML = "";
    sessionStorage.removeItem("gafa-sdk-cdn-sha");
    sessionStorage.removeItem("gafa-sdk-password-reset-link");
  });

  it("está alineado con las URLs del helper y no pide otra rama", () => {
    const source = readFileSync(LOADER_PATH, "utf8");
    expect(source).toContain(GAFA_SDK_PUBLIC_SCRIPT);
    expect(source).toContain(GAFA_SDK_VERSION_URLS[0]);
    expect(source).toContain(GAFA_SDK_GITHUB_TIP);
    expect(source).toContain(GAFA_SDK_FALLBACK_BUNDLE);
    expect(source).not.toMatch(/cdn-live-\d/);
  });

  it("inyecta el bundle stampado que publica VERSION.txt en GitHub raw", async () => {
    const source = readFileSync(LOADER_PATH, "utf8");
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      text: async () => "bundle=gafa-sdk.bundle.20260825T000000Z.js\ncommit=deadbeef\n",
    });
    vi.stubGlobal("fetch", fetchMock);

    // eslint-disable-next-line no-eval
    eval(source);

    expect(fetchMock).toHaveBeenCalledWith(GAFA_SDK_VERSION_URLS[0], { cache: "no-store" });
    expect(fetchMock).not.toHaveBeenCalledWith(GAFA_SDK_GITHUB_TIP, expect.anything());
    await waitFor(() => {
      const injected = [...document.querySelectorAll("script")].map((node) => node.getAttribute("src"));
      expect(injected).toEqual([
        "https://cdn.jsdelivr.net/gh/GafaMX/GFtheme@cdn-live/docs/v2-sdk/gafa-sdk.bundle.20260825T000000Z.js",
      ]);
    });
  });

  it("si raw no trae bundle= pide el tip de GitHub y pinnea el SHA", async () => {
    const source = readFileSync(LOADER_PATH, "utf8");
    const fetchMock = vi.fn(async (url: string) => {
      if (String(url).includes("VERSION.txt")) {
        return { ok: true, text: async () => "commit=a5f01af\nbytes=717173\n" };
      }
      return { ok: true, text: async () => "a03b67912d4d8fea7f126ec5bfdecc4302e9d842\n" };
    });
    vi.stubGlobal("fetch", fetchMock);

    // eslint-disable-next-line no-eval
    eval(source);

    await waitFor(() => {
      const injected = [...document.querySelectorAll("script")].map((node) => node.getAttribute("src"));
      expect(injected).toContain(
        "https://cdn.jsdelivr.net/gh/GafaMX/GFtheme@a03b67912d4d8fea7f126ec5bfdecc4302e9d842/docs/v2-sdk/gafa-sdk.bundle.js",
      );
    });
  });

  it("snapshot de token+email ANTES de bajar el bundle (carrera con Weglot)", () => {
    const source = readFileSync(LOADER_PATH, "utf8");
    vi.stubGlobal("fetch", vi.fn().mockReturnValue(new Promise(() => undefined)));
    window.history.replaceState(null, "", "/reservar#horario?token=tok123&email=ana+1@buq.mx");

    // eslint-disable-next-line no-eval
    eval(source);

    expect(sessionStorage.getItem("gafa-sdk-password-reset-link")).toContain("token=tok123");
    expect(sessionStorage.getItem("gafa-sdk-password-reset-link")).toContain("ana+1@buq.mx");
  });

  it("si raw falla carga el bundle estable @cdn-live", async () => {
    const source = readFileSync(LOADER_PATH, "utf8");
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));

    // eslint-disable-next-line no-eval
    eval(source);

    await waitFor(() => {
      const injected = [...document.querySelectorAll("script")].map((node) => node.getAttribute("src"));
      expect(injected).toContain(GAFA_SDK_FALLBACK_BUNDLE);
    });
  });

  function startTimeout(userAgent: string) {
    vi.useFakeTimers();
    vi.stubGlobal("fetch", vi.fn().mockReturnValue(new Promise(() => undefined)));
    vi.spyOn(window.navigator, "userAgent", "get").mockReturnValue(userAgent);
    // eslint-disable-next-line no-eval
    eval(readFileSync(LOADER_PATH, "utf8"));
  }

  function calendarPage(options: Record<string, unknown> = {}, attribute = "data-gafa-options") {
    document.body.innerHTML = `
      <script ${attribute} type="application/json">
        ${JSON.stringify({ COMPANY_ID: 1, ANALYTICS: false, ...options })}
      </script>
      <div data-gafa-v2="meetings-calendar"></div>
    `;
  }

  function bootCalendar() {
    act(() => {
      sdk = bootGafaSdkFromDom(document, window, { useMockClient: true });
    });
    return sdk!;
  }

  it.each([
    ["es", "", ""],
    ["en", "", "en-US"],
    ["fr", "fr-CA", "en-US"],
  ] as const)("shows the localized %s fallback after nine seconds without the bundle", (language, studio, html) => {
    document.documentElement.lang = html;
    calendarPage({ language: studio, THEME: { colors: { accent: "#102030" } } });
    startTimeout(instagram);
    vi.advanceTimersByTime(8999);
    expect(screen.queryByRole("region")).toBeNull();
    vi.advanceTimersByTime(1);

    const copy = browserBannerCopy[language];
    const banner = screen.getByRole("region", { name: copy.title });
    expect(banner.getAttribute("lang")).toBe(language);
    expect(banner.style.getPropertyValue("--gafa-banner-accent")).toBe("#102030");
    expect(within(banner).getByText(copy.ios)).toBeDefined();
    const close = within(banner).getByRole("button", { name: copy.close });
    close.focus();
    fireEvent.keyDown(close, { key: "Escape" });
    expect(screen.queryByRole("region")).toBeNull();
    expect(sessionStorage.getItem(BANNER_DISMISS_KEY)).toBe("1");
  });


  it.each([safari, chrome, webView])("keeps the notice hidden on a slow mount with working storage and UA %s", (ua) => {
    calendarPage({ TOKENMOVIL: null });
    startTimeout(ua);
    expect(vi.getTimerCount()).toBe(1);
    vi.advanceTimersByTime(9000);
    expect(screen.queryByRole("region")).toBeNull();
  });

  it.each([
    `${safari} [FBAN/FBIOS;]`,
    `${safari} [FBAV/485.0.0.39.84;]`,
    `${webView} [FB_IAB/FB4A;]`,
  ])("shows a timeout notice in Facebook or Messenger (%s)", (ua) => {
    calendarPage();
    startTimeout(ua);
    vi.advanceTimersByTime(9000);
    expect(screen.getByRole("region", { name: "Abrir en tu navegador" })).toBeDefined();
  });

  it.each(["missing", "empty", "legacy-only", "unsupported"] as const)("does not arm the timer on a %s widget page", (kind) => {
    document.body.innerHTML = {
      missing: "",
      empty: '<div data-gafa-v2></div>',
      "legacy-only": '<div data-gf-theme="fancy" data-gafa-v2="meetings-calendar"></div>',
      unsupported: '<div data-gf-theme="cross-sell"></div>',
    }[kind];
    startTimeout(instagram);
    expect(vi.getTimerCount()).toBe(0);
    vi.advanceTimersByTime(9000);
    expect(screen.queryByRole("region")).toBeNull();
  });

  it.each(bootstrapableWidgets().filter(({ shortcode }) => shortcode !== "fancy").map(({ shortcode }) => shortcode))(
    "arms the timer on the registered %s shortcode once the document is ready",
    (shortcode) => {
      vi.spyOn(document, "readyState", "get").mockReturnValue("loading");
      startTimeout(instagram);
      expect(vi.getTimerCount()).toBe(0);
      document.body.innerHTML = `<div data-gf-theme="${shortcode}"></div>`;
      document.dispatchEvent(new Event("DOMContentLoaded"));
      expect(vi.getTimerCount()).toBe(1);
    },
  );

  it("shows the Chrome intent before a late mount and removes it when the real calendar commits", async () => {
    calendarPage({ language: "en" });
    window.history.replaceState(null, "", "/reservar?studio=1#horario");
    window.GAFA_SDK_AUTOSCAN = false;
    const calendarSdk = bootCalendar();
    expect(window.GafaThemeSDK).toBe(calendarSdk);
    expect(document.querySelector('[data-gafa-sdk-root="1"]')).toBeNull();
    startTimeout(`${webView} [FB_IAB/FB4A;]`);

    vi.advanceTimersByTime(9000);
    const banner = screen.getByRole("region", { name: "Open in your browser" });
    expect(within(banner).getByRole("link", { name: "Open in Chrome" }).getAttribute("href")).toBe(
      buildChromeIntent(window.location),
    );

    act(() => calendarSdk.mount());
    expect(document.querySelector('[data-gafa-sdk-root="1"] > .gafa-sdk .gafa-calendar-toolbar')).not.toBeNull();
    await Promise.resolve(); // MutationObserver handles a successful late commit.
    expect(document.querySelector('[data-gafa-browser-banner="loader"]')).toBeNull();
  });

  it("does not arm a timer when the real SDK already rendered the calendar", () => {
    calendarPage();
    bootCalendar();
    expect(document.querySelector('[data-gafa-sdk-root="1"] > .gafa-sdk .gafa-calendar-toolbar')).not.toBeNull();

    startTimeout(instagram);
    expect(vi.getTimerCount()).toBe(0);
    vi.advanceTimersByTime(9000);
    expect(screen.queryByRole("region")).toBeNull();
  });

  it("shows the notice in a generic WebView with null storage", () => {
    calendarPage();
    vi.spyOn(window, "localStorage", "get").mockReturnValue(null as unknown as Storage);
    startTimeout(webView);
    vi.advanceTimersByTime(9000);
    expect(screen.getByRole("link", { name: "Abrir en Chrome" })).toBeDefined();
  });

  it("shows the notice in regular Safari with blocked storage and allows dismissal", () => {
    calendarPage();
    vi.spyOn(window, "sessionStorage", "get").mockImplementation(() => {
      throw new DOMException("The operation is insecure", "SecurityError");
    });
    startTimeout(safari);
    vi.advanceTimersByTime(9000);
    fireEvent.click(screen.getByRole("button", { name: "Cerrar aviso" }));
    expect(screen.queryByRole("region")).toBeNull();
    expect(document.documentElement.hasAttribute(BANNER_DISMISS_ATTR)).toBe(true);
    expect(document.cookie).toContain("gf_oib_dismissed=1");
  });

  it("does not show the timeout banner when storage is blocked and the dismissal cookie is present", () => {
    calendarPage();
    document.cookie = BANNER_DISMISS_COOKIE;
    vi.spyOn(window, "sessionStorage", "get").mockReturnValue(null as unknown as Storage);
    startTimeout(instagram);
    vi.advanceTimersByTime(9000);
    expect(screen.queryByRole("region")).toBeNull();
  });

  it("uses the dismissal cookie after returning on another page with blocked storage", () => {
    calendarPage();
    vi.spyOn(window, "sessionStorage", "get").mockReturnValue(null as unknown as Storage);
    startTimeout(instagram);
    vi.advanceTimersByTime(9000);
    fireEvent.click(screen.getByRole("button", { name: "Cerrar aviso" }));

    window.history.replaceState(null, "", "/otra-pagina");
    delete host.__GAFA_SDK_LOADER__;
    document.documentElement.removeAttribute(BANNER_DISMISS_ATTR);
    calendarPage();
    startTimeout(instagram);
    vi.advanceTimersByTime(9000);
    expect(screen.queryByRole("region")).toBeNull();
  });

  it.each(["data-gf-options", "data-gafa-options"])("honors app opt-out in %s before the SDK arrives", (attribute) => {
    calendarPage({ disableOpenInBrowserBanner: true }, attribute);
    vi.spyOn(window, "sessionStorage", "get").mockReturnValue(null as unknown as Storage);
    startTimeout(instagram);
    vi.advanceTimersByTime(9000);
    expect(screen.queryByRole("region")).toBeNull();
  });

  it("honors the opt-out from the initialized SDK config before a widget renders", () => {
    calendarPage();
    vi.stubGlobal("GafaThemeSDK", { mount: vi.fn(), config: { disableOpenInBrowserBanner: true } });
    startTimeout(instagram);
    vi.advanceTimersByTime(9000);
    expect(screen.queryByRole("region")).toBeNull();
  });

  it("honors the window flag injected after the loader starts and before the deadline", () => {
    calendarPage();
    startTimeout(instagram);
    expect(vi.getTimerCount()).toBe(1);
    vi.advanceTimersByTime(8500);
    window.__GAFA_DISABLE_OPEN_IN_BROWSER_BANNER__ = true;
    vi.advanceTimersByTime(500);
    expect(document.querySelector('[data-gafa-browser-banner="loader"]')).toBeNull();
  });

  it("still shows the eligible timeout notice on websites carrying TOKENMOVIL", () => {
    calendarPage({ TOKENMOVIL: "registration-field" });
    startTimeout(instagram);
    vi.advanceTimersByTime(9000);
    expect(screen.getByRole("region", { name: "Abrir en tu navegador" })).toBeDefined();
  });
});
