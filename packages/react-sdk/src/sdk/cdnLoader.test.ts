import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { browserBannerCopy } from "./browser/frases";
import { bootGafaSdk, bootGafaSdkFromDom } from "./embed";
import { parseSdkConfig } from "./config";
import { SDK_RENDERED_ATTR } from "./lifecycle";
import {
  GAFA_SDK_FALLBACK_BUNDLE,
  GAFA_SDK_GITHUB_TIP,
  GAFA_SDK_PUBLIC_SCRIPT,
  GAFA_SDK_VERSION_URLS,
  parseEmbedVersion,
  resolveBundleUrl,
} from "./cdnLoader";

const LOADER_PATH = resolve(__dirname, "../../../../scripts/gafa-sdk-loader.js");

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

  afterEach(async () => {
    await act(() => window.GafaThemeSDK?.unmountAll?.());
    delete window.GafaThemeSDK;
    delete window.GafaSdk;
    delete window.GafaSdkReady;
    delete window.__GAFA_DISABLE_OPEN_IN_BROWSER_BANNER__;
    delete host.__GAFA_SDK_LOADER__;
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    document.head.innerHTML = "";
    document.body.innerHTML = "";
    // Suppress the notice to release any watcher left by a failed assertion.
    document.body.setAttribute("data-gafa-webview", "true");
    window.dispatchEvent(new Event("buq:sdk:ready"));
    document.body.removeAttribute("data-gafa-webview");
    vi.useRealTimers();
    document.documentElement.removeAttribute("lang");
    document.documentElement.removeAttribute("data-gf-autoscan");
    document.documentElement.removeAttribute("data-gafa-browser-banner-dismissed");
    sessionStorage.removeItem("gafa-sdk:browser-banner-dismissed");
    document.cookie = "buq_aviso_navegador=; Path=/; Max-Age=0";
    window.history.replaceState(null, "", "/");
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

  const instagram = "Mozilla/5.0 (iPhone) Instagram";
  const webview = "Mozilla/5.0 (Linux; Android 14; wv) Version/4.0 Chrome/136.0.0.0";
  const mountPoint = '<div data-gafa-v2="meetings-calendar"></div>';
  const fallbackBanner = () => document.querySelector<HTMLElement>("[data-gafa-browser-banner-fallback]");

  function startPendingLoader() {
    vi.useFakeTimers();
    const timers = vi.spyOn(window, "setTimeout");
    vi.stubGlobal("fetch", vi.fn().mockReturnValue(new Promise(() => undefined)));
    // eslint-disable-next-line no-eval
    eval(readFileSync(LOADER_PATH, "utf8"));
    return timers;
  }

  it.each([
    { configured: "es-MX", html: "en", lang: "es" },
    { configured: "en-GB", html: "fr", lang: "en" },
    { configured: "", html: "fr-CA", lang: "fr" },
    { configured: "", html: "", lang: "es" },
  ] as const)("shows localized plain DOM after nine seconds ($configured, $html)", ({ configured, html, lang }) => {
    vi.spyOn(window.navigator, "userAgent", "get").mockReturnValue(instagram);
    document.documentElement.lang = html;
    document.body.innerHTML = `<script data-gafa-options type="application/json">{"language":"${configured}"}</script>${mountPoint}`;
    startPendingLoader();

    vi.advanceTimersByTime(8999);
    expect(screen.queryByRole("region")).toBeNull();
    vi.advanceTimersByTime(1);
    const copy = browserBannerCopy[lang];
    const banner = screen.getByRole("region", { name: copy.title });
    expect(banner.getAttribute("lang")).toBe(lang);
    expect(within(banner).getByText(copy.ios)).toBeTruthy();
    expect(within(banner).queryByRole("link")).toBeNull();

    const close = within(banner).getByRole("button", { name: copy.dismiss });
    close.focus();
    fireEvent.keyDown(close, { key: "Escape" });
    expect(screen.queryByRole("region")).toBeNull();
    expect(fallbackBanner()).toBeNull();
    expect(Number(sessionStorage.getItem("gafa-sdk:browser-banner-dismissed"))).toBeGreaterThan(Date.now());
    expect(document.cookie).toContain("buq_aviso_navegador=1");
  });

  it("offers the Android intent even when sessionStorage throws", () => {
    vi.spyOn(window.navigator, "userAgent", "get").mockReturnValue(webview);
    vi.spyOn(window, "sessionStorage", "get").mockImplementation(() => {
      throw new DOMException("The operation is insecure", "SecurityError");
    });
    document.documentElement.lang = "en";
    document.body.innerHTML = `
      <script data-gf-options type="application/json">{"THEME":{"colors":{"brand":"#176b58"}}}</script>
      ${mountPoint}
    `;
    window.history.replaceState(null, "", "/calendar?location=2#schedule");
    const timers = startPendingLoader();
    expect(timers).not.toHaveBeenCalledWith(expect.any(Function), 9000);
    expect(fallbackBanner()?.getAttribute("data-gafa-browser-banner-fallback")).toBe("storage");

    const banner = screen.getByRole("region", { name: "Open in your browser" });
    expect(banner.style.getPropertyValue("--gafa-banner-brand")).toBe("#176b58");
    expect(within(banner).getByRole("link", { name: "Open in Chrome" }).getAttribute("href")).toBe(
      `intent://${window.location.host}/calendar?location=2#schedule#Intent;scheme=${window.location.protocol.slice(0, -1)};package=com.android.chrome;end`,
    );
    fireEvent.click(screen.getByRole("button", { name: "Dismiss notice" }));
    expect(screen.queryByRole("region")).toBeNull();
    expect(document.documentElement.hasAttribute("data-gafa-browser-banner-dismissed")).toBe(true);
    expect(document.cookie).toContain("buq_aviso_navegador=1");
  });

  it.each([
    "Mozilla/5.0 Chrome/136.0.0.0",
    "Mozilla/5.0 Version/18.0 Safari/605.1.15",
    webview,
  ])("does not arm a timeout for healthy storage in %s", (ua) => {
    vi.spyOn(window.navigator, "userAgent", "get").mockReturnValue(ua);
    document.body.innerHTML = mountPoint;
    const timers = startPendingLoader();
    expect(timers).not.toHaveBeenCalledWith(expect.any(Function), 9000);
    vi.advanceTimersByTime(9000);
    expect(fallbackBanner()).toBeNull();
  });

  it.each([
    "",
    '<div data-gf-theme="fancy"></div>',
    '<div data-gafa-v2="purchase-button"><button>Buy</button></div>',
    '<div data-gf-theme="unknown-widget"></div>',
  ])("does not arm a timeout without a rendering shortcode: %s", (body) => {
    vi.spyOn(window.navigator, "userAgent", "get").mockReturnValue(instagram);
    document.body.innerHTML = body;
    const timers = startPendingLoader();
    expect(timers).not.toHaveBeenCalledWith(expect.any(Function), 9000);
  });

  it("waits for DOMContentLoaded to find shortcodes below a head script", () => {
    vi.spyOn(document, "readyState", "get").mockReturnValue("loading");
    vi.spyOn(window.navigator, "userAgent", "get").mockReturnValue(instagram);
    const timers = startPendingLoader();
    expect(timers).not.toHaveBeenCalledWith(expect.any(Function), 9000);
    document.body.innerHTML = mountPoint;
    document.dispatchEvent(new Event("DOMContentLoaded"));
    expect(timers).toHaveBeenCalledWith(expect.any(Function), 9000);
    vi.advanceTimersByTime(9000);
    expect(fallbackBanner()).not.toBeNull();
  });

  it("does not arm a timeout when auto-scan is off", () => {
    vi.spyOn(window.navigator, "userAgent", "get").mockReturnValue(instagram);
    document.body.innerHTML = mountPoint;
    document.documentElement.setAttribute("data-gf-autoscan", "off");
    const timers = startPendingLoader();
    expect(timers).not.toHaveBeenCalledWith(expect.any(Function), 9000);
  });

  it.each([
    '<script data-gf-options type="application/json">{"disableOpenInBrowserBanner":true}</script>',
    '<script data-gafa-options type="application/json">{"disableOpenInBrowserBanner":true}</script>',
    '<div data-gf-webview="true"></div>',
    '<div data-gafa-webview="true"></div>',
    '<script data-buq-disable-open-in-browser-banner></script>',
  ])("does not arm a timeout for an app opt-out: %s", (options) => {
    vi.spyOn(window.navigator, "userAgent", "get").mockReturnValue(instagram);
    vi.spyOn(window, "sessionStorage", "get").mockReturnValue(null as unknown as Storage);
    document.body.innerHTML = options + mountPoint;
    const timers = startPendingLoader();
    expect(timers).not.toHaveBeenCalledWith(expect.any(Function), 9000);
    expect(fallbackBanner()).toBeNull();
  });

  it.each(["FBAN/FBIOS", "FBAV/500.0", "FB_IAB/FB4A"])("arms the timeout for Facebook UA marker %s", (marker) => {
    vi.spyOn(window.navigator, "userAgent", "get").mockReturnValue(`${webview} [${marker}]`);
    document.body.innerHTML = mountPoint;
    const timers = startPendingLoader();
    expect(timers).toHaveBeenCalledWith(expect.any(Function), 9000);
    vi.advanceTimersByTime(9000);
    expect(fallbackBanner()).not.toBeNull();
  });

  it.each([webview, "Mozilla/5.0 Chrome/136.0.0.0", instagram])("shows immediately on storage failure in %s", (ua) => {
    vi.spyOn(window.navigator, "userAgent", "get").mockReturnValue(ua);
    vi.spyOn(window, "localStorage", "get").mockReturnValue(null as unknown as Storage);
    document.body.innerHTML = mountPoint;
    startPendingLoader();
    expect(fallbackBanner()?.getAttribute("data-gafa-browser-banner-fallback")).toBe("storage");
  });

  it("honors an app window flag already present when the loader runs", () => {
    vi.spyOn(window.navigator, "userAgent", "get").mockReturnValue(instagram);
    window.__GAFA_DISABLE_OPEN_IN_BROWSER_BANNER__ = true;
    document.body.innerHTML = mountPoint;
    const timers = startPendingLoader();
    expect(timers).not.toHaveBeenCalledWith(expect.any(Function), 9000);
  });

  it("honors a late app window flag before either fallback or SDK render", async () => {
    vi.spyOn(window.navigator, "userAgent", "get").mockReturnValue(instagram);
    document.body.innerHTML = mountPoint;
    const timers = startPendingLoader();
    expect(timers).toHaveBeenCalledWith(expect.any(Function), 9000);

    vi.advanceTimersByTime(8999);
    window.__GAFA_DISABLE_OPEN_IN_BROWSER_BANNER__ = true;
    vi.advanceTimersByTime(1);
    expect(fallbackBanner()).toBeNull();

    const config = parseSdkConfig({ companyId: 80, analyticsEnabled: false });
    await act(() => { bootGafaSdk(config, document, window, { useMockClient: true }); });
    expect(document.querySelector(`[${SDK_RENDERED_ATTR}="1"]`)).not.toBeNull();
    expect(screen.queryByRole("region", { name: "Abrir en tu navegador" })).toBeNull();
  });

  it("does not treat the TOKENMOVIL registration field as an app opt-out", () => {
    vi.spyOn(window.navigator, "userAgent", "get").mockReturnValue(instagram);
    document.body.innerHTML =
      '<script data-gf-options type="application/json">{"TOKENMOVIL":"registration-field"}</script>' + mountPoint;
    startPendingLoader();
    vi.advanceTimersByTime(9000);
    expect(fallbackBanner()).not.toBeNull();
  });

  it("takes down a visible fallback when the app flag arrives", () => {
    vi.spyOn(window.navigator, "userAgent", "get").mockReturnValue(instagram);
    document.body.innerHTML = mountPoint;
    startPendingLoader();
    vi.advanceTimersByTime(9000);
    expect(fallbackBanner()).not.toBeNull();

    window.__GAFA_DISABLE_OPEN_IN_BROWSER_BANNER__ = true;
    vi.advanceTimersByTime(250);
    expect(fallbackBanner()).toBeNull();
  });

  it.each([
    { shortcode: "meetings-calendar", late: false },
    { shortcode: "login-register", late: true },
  ])("recognizes the real SDK render of $shortcode (late: $late)", async ({ shortcode, late }) => {
    vi.spyOn(window.navigator, "userAgent", "get").mockReturnValue(instagram);
    document.body.innerHTML = `
      <script data-gafa-options type="application/json">{"COMPANY_ID":80,"ANALYTICS":false}</script>
      <div data-gafa-v2="${shortcode}"></div>
    `;
    const mount = document.querySelector("[data-gafa-v2]")!;
    const timers = startPendingLoader();
    expect(timers).toHaveBeenCalledWith(expect.any(Function), 9000);
    if (late) {
      vi.advanceTimersByTime(9000);
      expect(fallbackBanner()).not.toBeNull();
    }

    await act(async () => {
      bootGafaSdkFromDom(document, window, { useMockClient: true });
      expect(mount.getAttribute("data-gafa-sdk-root")).toBe("1");
      expect(mount.getAttribute(SDK_RENDERED_ATTR)).toBeNull();
    });
    expect(mount.getAttribute(SDK_RENDERED_ATTR)).toBe("1");
    expect(mount.querySelector(".gafa-sdk")).not.toBeNull();
    vi.advanceTimersByTime(9000);
    expect(fallbackBanner()).toBeNull();
    expect(document.querySelector("[data-gafa-browser-banner-root]")).toBeNull();
  });

  it("removes a visible timeout notice when the SDK starts with the app opt-out", async () => {
    vi.spyOn(window.navigator, "userAgent", "get").mockReturnValue(instagram);
    document.body.innerHTML = mountPoint;
    startPendingLoader();
    vi.advanceTimersByTime(9000);
    expect(fallbackBanner()).not.toBeNull();

    const config = parseSdkConfig({ companyId: 80, analyticsEnabled: false, disableOpenInBrowserBanner: true });
    await act(() => { bootGafaSdk(config, document, window, { useMockClient: true }); });
    expect(screen.queryByRole("region", { name: "Abrir en tu navegador" })).toBeNull();
  });

  it("honors a first-party dismissal cookie when storage is blocked", () => {
    document.cookie = "buq_aviso_navegador=1; Path=/; Max-Age=86400; SameSite=Lax";
    vi.spyOn(window, "localStorage", "get").mockReturnValue(null as unknown as Storage);
    vi.spyOn(window, "sessionStorage", "get").mockReturnValue(null as unknown as Storage);
    document.body.innerHTML = mountPoint;
    const timers = startPendingLoader();
    expect(timers).not.toHaveBeenCalledWith(expect.any(Function), 9000);
    vi.advanceTimersByTime(9000);
    expect(fallbackBanner()).toBeNull();
  });

  it.each(['class="aw-tabs"', "data-buq-dock"])("reserves space above a studio dock with %s", (attribute) => {
    vi.spyOn(window.navigator, "userAgent", "get").mockReturnValue(instagram);
    document.body.innerHTML = mountPoint + `<footer style="position:relative" ${attribute}></footer>`;
    const dock = document.querySelector("footer")!;
    vi.spyOn(dock, "getBoundingClientRect").mockReturnValue(DOMRect.fromRect({
      y: window.innerHeight - 56, width: 390, height: 56,
    }));
    startPendingLoader();
    vi.advanceTimersByTime(9000);
    const banner = fallbackBanner() as HTMLElement;
    expect(banner.style.getPropertyValue("--gafa-browser-banner-dock-offset")).toBe("56px");
    expect(banner.style.zIndex).toBe("1000");
  });

  it("honors dismissal from an earlier page in the same session", () => {
    vi.spyOn(window.navigator, "userAgent", "get").mockReturnValue(instagram);
    document.body.innerHTML = mountPoint;
    sessionStorage.setItem("gafa-sdk:browser-banner-dismissed", String(Date.now() + 60000));
    startPendingLoader();
    vi.advanceTimersByTime(9000);
    expect(fallbackBanner()).toBeNull();
  });

  it("does not show a storage-failure notice without an SDK widget", () => {
    vi.spyOn(window.navigator, "userAgent", "get").mockReturnValue(instagram);
    vi.spyOn(window, "sessionStorage", "get").mockReturnValue(null as unknown as Storage);
    const timers = startPendingLoader();
    expect(timers).not.toHaveBeenCalledWith(expect.any(Function), 9000);
    expect(fallbackBanner()).toBeNull();
  });

  it("keeps the storage-failure notice visible as the themed SDK banner takes over", async () => {
    vi.spyOn(window.navigator, "userAgent", "get").mockReturnValue(instagram);
    vi.spyOn(window, "localStorage", "get").mockReturnValue(null as unknown as Storage);
    document.body.innerHTML = mountPoint;
    startPendingLoader();
    expect(fallbackBanner()?.getAttribute("data-gafa-browser-banner-fallback")).toBe("storage");

    const config = parseSdkConfig({ companyId: 80, analyticsEnabled: false });
    await act(() => { bootGafaSdk(config, document, window, { useMockClient: true }); });
    expect(fallbackBanner()).toBeNull();
    expect(screen.getByRole("region", { name: "Abrir en tu navegador" })).toBeTruthy();
  });
});
