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
import { clearPasswordResetLink } from "./auth/passwordResetLink";
import { safeStorage } from "./storage/safeStorage";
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
    vi.restoreAllMocks();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    delete window.GafaThemeSDK;
    delete window.GafaSdk;
    delete window.GafaSdkReady;
    delete window.GAFA_SDK_AUTOSCAN;
    delete window.__GAFA_DISABLE_OPEN_IN_BROWSER_BANNER__;
    document.cookie = "buq_aviso_navegador=; Path=/; Max-Age=0";
    document.documentElement.removeAttribute("lang");
    document.documentElement.removeAttribute(BANNER_DISMISS_ATTR);
    window.history.replaceState(null, "", "/");
    safeStorage.removeItem("session", BANNER_DISMISS_KEY);
    document.head.innerHTML = "";
    document.body.innerHTML = "";
    sessionStorage.removeItem("gafa-sdk-cdn-sha");
    clearPasswordResetLink();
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

    expect(fetchMock).toHaveBeenCalledWith(GAFA_SDK_VERSION_URLS[0], {
      cache: "no-store",
      signal: expect.any(AbortSignal),
    });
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
    const schedule = vi.spyOn(window, "setTimeout");
    vi.stubGlobal("fetch", vi.fn().mockReturnValue(new Promise(() => undefined)));
    vi.spyOn(window.navigator, "userAgent", "get").mockReturnValue(userAgent);
    // eslint-disable-next-line no-eval
    eval(readFileSync(LOADER_PATH, "utf8"));
    return schedule;
  }

  function reportMountFailure() {
    window.dispatchEvent(new Event("gafa-sdk:mount-error"));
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
  ] as const)("shows the localized %s fallback after a confirmed mount failure", (language, studio, html) => {
    document.documentElement.lang = html;
    calendarPage({ language: studio, THEME: { colors: { accent: "#102030" } } });
    startTimeout(instagram);
    expect(screen.queryByRole("region")).toBeNull();
    reportMountFailure();

    const copy = browserBannerCopy[language];
    const banner = screen.getByRole("region", { name: copy.title });
    expect(banner.getAttribute("lang")).toBe(language);
    expect(banner.style.getPropertyValue("--gafa-banner-accent")).toBe("#102030");
    expect(within(banner).getByText(copy.ios)).toBeDefined();
    const close = within(banner).getByRole("button", { name: copy.close });
    close.focus();
    fireEvent.keyDown(close, { key: "Escape" });
    expect(document.querySelector("[data-gafa-browser-banner]")).toBeNull();
    expect(sessionStorage.getItem(BANNER_DISMISS_KEY)).toBe("1");
    expect(document.cookie).toContain("buq_aviso_navegador=1");
  });


  it.each([safari, chrome, webView])("keeps the notice hidden on a slow mount with working storage and UA %s", (ua) => {
    calendarPage({ TOKENMOVIL: null });
    const schedule = startTimeout(ua);
    expect(schedule).not.toHaveBeenCalledWith(expect.any(Function), 9000);
    vi.advanceTimersByTime(9000);
    expect(screen.queryByRole("region")).toBeNull();
  });

  it.each([
    `${safari} [FBAN/FBIOS;]`,
    `${safari} [FBAV/485.0.0.39.84;]`,
    `${webView} [FB_IAB/FB4A;]`,
  ])("shows a mount-failure notice in Facebook or Messenger (%s)", (ua) => {
    calendarPage();
    startTimeout(ua);
    reportMountFailure();
    expect(screen.getByRole("region", { name: "Abrir en tu navegador" })).toBeDefined();
  });

  it.each(["missing", "empty", "legacy-only", "unsupported"] as const)("ignores mount errors without a supported widget on a %s page", (kind) => {
    document.body.innerHTML = {
      missing: "",
      empty: '<div data-gafa-v2></div>',
      "legacy-only": '<div data-gf-theme="fancy" data-gafa-v2="meetings-calendar"></div>',
      unsupported: '<div data-gf-theme="cross-sell"></div>',
    }[kind];
    vi.spyOn(window, "sessionStorage", "get").mockReturnValue(null as unknown as Storage);
    const schedule = startTimeout(instagram);
    expect(schedule).not.toHaveBeenCalledWith(expect.any(Function), 9000);
    vi.advanceTimersByTime(9000);
    expect(screen.queryByRole("region")).toBeNull();
  });

  it.each(bootstrapableWidgets().filter(({ shortcode }) => shortcode !== "fancy").map(({ shortcode }) => shortcode))(
    "recognizes confirmed failures on the registered %s shortcode",
    (shortcode) => {
      document.body.innerHTML = `<div data-gf-theme="${shortcode}"></div>`;
      startTimeout(instagram);
      expect(document.querySelector("[data-gafa-browser-banner]")).toBeNull();
      reportMountFailure();
      expect(document.querySelector("[data-gafa-browser-banner]")).not.toBeNull();
    },
  );

  it("skips the timeout on a page with only delegated purchase buttons", () => {
    document.body.innerHTML = [
      '<button data-gf-theme="purchase-button" data-gf-combo-id="10">Comprar</button>',
      '<div data-gafa-v2="purchase-button"><a href="#">Comprar</a></div>',
      '<button data-gf-buy data-gf-product-id="20">Comprar</button>',
    ].join("");
    const schedule = startTimeout(instagram);

    expect(schedule).not.toHaveBeenCalledWith(expect.any(Function), 9000);
    vi.advanceTimersByTime(9000);
    expect(document.querySelector("[data-gafa-browser-banner]")).toBeNull();
  });

  it("keeps a healthy slow WebView banner-free and removes the notice after recovery from a confirmed failure", async () => {
    calendarPage({ language: "en" });
    window.GAFA_SDK_AUTOSCAN = false;
    const calendarSdk = bootCalendar();
    expect(window.GafaThemeSDK).toBe(calendarSdk);
    expect(document.querySelector('[data-gafa-sdk-root="1"]')).toBeNull();
    window.history.replaceState(null, "", "/reservar%3Ftoken%3DSECRET123%26email%3Dsocio%40mail.com#otp=123456");
    startTimeout(`${webView} [FB_IAB/FB4A;]`);

    vi.advanceTimersByTime(10_000);
    expect(screen.queryByRole("region")).toBeNull();
    reportMountFailure();
    const banner = screen.getByRole("region", { name: "Open in your browser" });
    const href = within(banner).getByRole("link", { name: "Open in Chrome" }).getAttribute("href");
    expect(href).toBe(buildChromeIntent(new URL("/reservar", window.location.origin)));
    expect(href).not.toMatch(/SECRET123|socio|otp=/);
    clearPasswordResetLink();

    act(() => calendarSdk.mount());
    expect(document.querySelector('[data-gafa-sdk-root="1"] > .gafa-sdk .gafa-calendar-toolbar')).not.toBeNull();
    await Promise.resolve(); // MutationObserver handles a successful late commit.
    expect(document.querySelector('[data-gafa-browser-banner="loader"]')).toBeNull();
  });

  it("waits for the fallback script error before showing a load-failure notice", async () => {
    calendarPage();
    vi.useFakeTimers();
    vi.spyOn(window.navigator, "userAgent", "get").mockReturnValue(instagram);
    const fetchMock = vi.fn((_url: string, init?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => reject(new Error("aborted")));
      }),
    );
    vi.stubGlobal("fetch", fetchMock);
    eval(readFileSync(LOADER_PATH, "utf8"));

    await vi.advanceTimersByTimeAsync(3500);
    expect(document.querySelector("script[src]")?.getAttribute("src")).toBe(GAFA_SDK_FALLBACK_BUNDLE);
    expect(document.querySelector("[data-gafa-browser-banner]")).toBeNull();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(document.querySelector('[data-gafa-browser-banner="loader"]')).toBeNull();
    document.querySelector("script[src]")!.dispatchEvent(new Event("error"));
    expect(document.querySelector('[data-gafa-browser-banner="loader"]')).not.toBeNull();
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it("does not arm a timer when the real SDK already rendered the calendar", () => {
    calendarPage();
    bootCalendar();
    expect(document.querySelector('[data-gafa-sdk-root="1"] > .gafa-sdk .gafa-calendar-toolbar')).not.toBeNull();

    const schedule = startTimeout(instagram);
    expect(schedule).not.toHaveBeenCalledWith(expect.any(Function), 9000);
    vi.advanceTimersByTime(9000);
    expect(screen.queryByRole("region")).toBeNull();
  });

  it("keeps Instagram with working storage banner-free when the calendar mounts before the deadline", () => {
    calendarPage();
    startTimeout(instagram);
    expect(screen.queryByRole("region")).toBeNull();
    vi.advanceTimersByTime(1000);
    bootCalendar();
    expect(document.querySelector('[data-gafa-sdk-root="1"] > .gafa-sdk .gafa-calendar-toolbar')).not.toBeNull();

    vi.advanceTimersByTime(8000);
    expect(document.querySelector("[data-gafa-browser-banner]")).toBeNull();
  });

  it("hands an immediate blocked-storage notice off to the mounted SDK", async () => {
    calendarPage();
    vi.spyOn(window, "localStorage", "get").mockReturnValue(null as unknown as Storage);
    startTimeout(chrome);
    expect(document.querySelector('[data-gafa-browser-banner="loader"]')).not.toBeNull();
    bootCalendar();
    await Promise.resolve();
    expect(document.querySelector('[data-gafa-browser-banner="loader"]')).toBeNull();
    expect(document.querySelector('[data-gafa-browser-banner="sdk"]')).not.toBeNull();
  });

  it("offsets above the data-buq-dock before the SDK has loaded", () => {
    calendarPage();
    const dock = document.body.appendChild(document.createElement("div"));
    dock.setAttribute("data-buq-dock", "");
    vi.spyOn(dock, "getBoundingClientRect").mockReturnValue(new DOMRect(0, window.innerHeight - 64, 390, 64));
    vi.spyOn(window, "localStorage", "get").mockReturnValue(null as unknown as Storage);
    startTimeout(chrome);
    const host = document.querySelector<HTMLElement>('[data-gafa-browser-banner="loader"]');
    expect(host?.style.getPropertyValue("--gafa-banner-dock-offset")).toBe("64px");
  });

  it("shows the notice immediately in a generic WebView with null storage", () => {
    calendarPage();
    vi.spyOn(window, "localStorage", "get").mockReturnValue(null as unknown as Storage);
    startTimeout(webView);
    expect(screen.getByRole("link", { name: "Abrir en Chrome" })).toBeDefined();
  });

  it("shows the notice in regular Safari with blocked storage and allows dismissal", () => {
    calendarPage();
    vi.spyOn(window, "sessionStorage", "get").mockImplementation(() => {
      throw new DOMException("The operation is insecure", "SecurityError");
    });
    startTimeout(safari);
    fireEvent.click(screen.getByRole("button", { name: "Cerrar aviso" }));
    expect(document.querySelector("[data-gafa-browser-banner]")).toBeNull();
    expect(document.documentElement.hasAttribute(BANNER_DISMISS_ATTR)).toBe(true);
    expect(document.cookie).toContain("buq_aviso_navegador=1");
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

  it("honors the window flag injected after the loader starts and before a confirmed failure", () => {
    calendarPage();
    startTimeout(instagram);
    window.__GAFA_DISABLE_OPEN_IN_BROWSER_BANNER__ = true;
    reportMountFailure();
    expect(document.querySelector('[data-gafa-browser-banner="loader"]')).toBeNull();
  });

  it("honors the data attribute before the bundle arrives", () => {
    calendarPage();
    document.querySelector("[data-gafa-options]")!.setAttribute("data-buq-disable-open-in-browser-banner", "");
    vi.spyOn(window, "localStorage", "get").mockReturnValue(null as unknown as Storage);
    startTimeout(instagram);
    vi.advanceTimersByTime(9000);
    expect(document.querySelector("[data-gafa-browser-banner]")).toBeNull();
  });

  it("removes the plain-DOM banner if the app opts out after it is visible", () => {
    calendarPage();
    vi.spyOn(window, "sessionStorage", "get").mockReturnValue(null as unknown as Storage);
    startTimeout(safari);
    expect(document.querySelector('[data-gafa-browser-banner="loader"]')).not.toBeNull();
    window.__GAFA_DISABLE_OPEN_IN_BROWSER_BANNER__ = true;
    vi.advanceTimersByTime(2000);
    expect(document.querySelector("[data-gafa-browser-banner]")).toBeNull();
  });

  it("still shows the eligible failure notice on websites carrying TOKENMOVIL", () => {
    calendarPage({ TOKENMOVIL: "registration-field" });
    startTimeout(instagram);
    reportMountFailure();
    expect(screen.getByRole("region", { name: "Abrir en tu navegador" })).toBeDefined();
  });
});
