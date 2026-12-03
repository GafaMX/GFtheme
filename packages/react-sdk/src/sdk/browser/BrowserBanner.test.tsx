import { act, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createGafaSdk } from "../runtime";
import { bootGafaSdkFromDom } from "../embed";
import type { GafaSdkConfigInput } from "../config";
import { safeStorage } from "../storage/safeStorage";
import { browserBannerCopy } from "./frases";
import { buildChromeIntent, isInAppBrowser, shouldShowOpenInBrowserBanner } from "./inAppBrowser";

const safari = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 Version/18.5 Mobile/15E148 Safari/604.1";
const instagram = `${safari} Instagram 380.0.0.0.1`;
const chrome = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/136.0.0.0 Mobile Safari/537.36";
const webview = "Mozilla/5.0 (Linux; Android 14; Pixel 8; wv) AppleWebKit/537.36 Version/4.0 Chrome/136.0.0.0 Mobile Safari/537.36";

describe("in-app browser detection", () => {
  it.each([
    [instagram, true],
    [`${safari} [FBAN/FBIOS]`, true],
    [`${safari} [FBAV/500.0]`, true],
    [`${chrome} [FB_IAB/FB4A]`, true],
    [webview, false],
    [safari, false],
    [chrome, false],
  ])("detects %s as %s", (ua, inApp) => {
    expect(isInAppBrowser(ua)).toBe(inApp);
    expect(shouldShowOpenInBrowserBanner({ userAgent: ua, hasWidgets: true })).toBe(false);
    expect(shouldShowOpenInBrowserBanner({ userAgent: ua, hasWidgets: true, mountTimedOut: true })).toBe(inApp);
  });

  it.each([
    ["http://studio.example:8080", "studio.example:8080", "http"],
    ["https://studio.example", "studio.example", "https"],
  ])("builds the Android intent with the original scheme and fragment for %s", (origin, host, scheme) => {
    const location = new URL(`${origin}/reservar/caf%C3%A9?service=7&lang=fr#calendar%20view#today`);
    expect(buildChromeIntent(location)).toBe(
      `intent://${host}/reservar/caf%C3%A9?service=7&lang=fr#calendar%20view#today#Intent;scheme=${scheme};package=com.android.chrome;end`,
    );
  });
});

describe("browser banner", () => {
  let sdk: ReturnType<typeof createGafaSdk> | undefined;

  async function mountWidget(language: string, ua: string, config: Partial<GafaSdkConfigInput> = {}) {
    vi.spyOn(window.navigator, "userAgent", "get").mockReturnValue(ua);
    const target = document.createElement("div");
    document.body.appendChild(target);
    sdk ??= createGafaSdk({ companyId: 80, language, analyticsEnabled: false, ...config }, { useMockClient: true });
    await act(() => { sdk!.mountHeaderControls(target); });
    return target;
  }

  afterEach(async () => {
    await act(() => sdk?.unmountAll());
    sdk = undefined;
    delete window.GafaThemeSDK;
    delete window.GafaSdk;
    delete window.GafaSdkReady;
    delete window.__GAFA_DISABLE_OPEN_IN_BROWSER_BANNER__;
    vi.useRealTimers();
    document.body.removeAttribute("data-gf-webview");
    document.body.removeAttribute("data-buq-disable-open-in-browser-banner");
    vi.restoreAllMocks();
    safeStorage.removeItem("session", "gafa-sdk:browser-banner-dismissed");
    document.cookie = "buq_aviso_navegador=; Path=/; Max-Age=0";
    document.documentElement.removeAttribute("data-gafa-browser-banner-dismissed");
    document.body.innerHTML = "";
    window.history.replaceState(null, "", "/");
  });

  it.each([
    ["es-MX", "es"], ["en-US", "en"], ["fr-CA", "fr"],
  ] as const)("shows %s studio copy with Safari instructions", async (language, lang) => {
    const copy = browserBannerCopy[lang];
    vi.spyOn(window, "sessionStorage", "get").mockReturnValue(null as unknown as Storage);
    await mountWidget(language, instagram);
    const banner = screen.getByRole("region", { name: copy.title });
    expect(banner.getAttribute("lang")).toBe(lang);
    expect(within(banner).getByText(copy.ios)).toBeTruthy();
    expect(within(banner).queryByRole("link")).toBeNull();
    expect(within(banner).getByRole("button", { name: copy.dismiss })).toBeTruthy();
  });

  it("shows one Chrome action across widget roots and remembers keyboard dismissal for this session", async () => {
    vi.spyOn(window, "localStorage", "get").mockReturnValue(null as unknown as Storage);
    window.history.replaceState(null, "", "/reservar?service=7#schedule");
    const first = await mountWidget("en", webview);
    await mountWidget("en", webview);
    const banner = screen.getByRole("region", { name: "Open in your browser" });
    expect(within(banner).getByRole("link", { name: "Open in Chrome" }).getAttribute("href")).toBe(
      `intent://${window.location.host}/reservar?service=7#schedule#Intent;scheme=${window.location.protocol.slice(0, -1)};package=com.android.chrome;end`,
    );
    const close = within(banner).getByRole("button", { name: "Dismiss notice" });
    close.focus();
    await act(async () => { fireEvent.keyDown(close, { key: "Escape" }); });
    expect(document.querySelector("[data-gafa-browser-banner-root]")).toBeNull();
    expect(Number(sessionStorage.getItem("gafa-sdk:browser-banner-dismissed"))).toBeGreaterThan(Date.now());
    expect(document.cookie).toContain("buq_aviso_navegador=1");
    document.documentElement.removeAttribute("data-gafa-browser-banner-dismissed");
    await act(() => sdk?.destroy());
    await act(() => { sdk!.mountHeaderControls(first); });
    expect(screen.queryByRole("region", { name: "Open in your browser" })).toBeNull();
  });

  it("remembers a dismissal in memory when storage and cookies are blocked", async () => {
    vi.spyOn(window, "sessionStorage", "get").mockReturnValue(null as unknown as Storage);
    const blockedCookie = () => { throw new DOMException("Blocked", "SecurityError"); };
    Object.defineProperty(document, "cookie", { configurable: true, get: blockedCookie, set: blockedCookie });
    try {
      const first = await mountWidget("es", instagram);
      await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Cerrar aviso" })); });
      expect(document.querySelector("[data-gafa-browser-banner-root]")).toBeNull();
      expect(Number(safeStorage.getItem("session", "gafa-sdk:browser-banner-dismissed"))).toBeGreaterThan(Date.now());
      document.documentElement.removeAttribute("data-gafa-browser-banner-dismissed");
      await act(() => sdk?.destroy());
      await act(() => { sdk!.mountHeaderControls(first); });
      expect(screen.queryByRole("region", { name: "Abrir en tu navegador" })).toBeNull();
    } finally {
      Reflect.deleteProperty(document, "cookie");
    }
  });

  it("honors a first-party dismissal cookie with both storage objects blocked", async () => {
    document.cookie = "buq_aviso_navegador=1; Path=/; Max-Age=86400; SameSite=Lax";
    vi.spyOn(window, "localStorage", "get").mockReturnValue(null as unknown as Storage);
    vi.spyOn(window, "sessionStorage", "get").mockReturnValue(null as unknown as Storage);
    await mountWidget("en", instagram);
    expect(screen.queryByRole("region", { name: "Open in your browser" })).toBeNull();
  });

  it("remembers cookie dismissal across a new widget mount without page memory", async () => {
    const session = vi.spyOn(window, "sessionStorage", "get").mockReturnValue(null as unknown as Storage);
    vi.spyOn(window, "localStorage", "get").mockReturnValue(null as unknown as Storage);
    const first = await mountWidget("en", instagram);
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Dismiss notice" })); });
    expect(document.cookie).toContain("buq_aviso_navegador=1");

    document.documentElement.removeAttribute("data-gafa-browser-banner-dismissed");
    session.mockRestore();
    safeStorage.removeItem("session", "gafa-sdk:browser-banner-dismissed");
    vi.spyOn(window, "sessionStorage", "get").mockReturnValue(null as unknown as Storage);
    window.history.replaceState(null, "", "/another-page");
    await act(() => sdk?.destroy());
    await act(() => { sdk!.mountHeaderControls(first); });
    expect(screen.queryByRole("region", { name: "Open in your browser" })).toBeNull();
  });

  it.each(["class", "data-buq-dock"])("measures the bottom dock identified by %s", async (attribute) => {
    const dock = document.createElement("div");
    dock.setAttribute(attribute, attribute === "class" ? "aw-tabs" : "");
    dock.style.position = "relative";
    vi.spyOn(window, "localStorage", "get").mockReturnValue(null as unknown as Storage);
    document.body.appendChild(dock);
    vi.spyOn(dock, "getBoundingClientRect").mockReturnValue(DOMRect.fromRect({
      y: window.innerHeight - 72, width: 390, height: 72,
    }));
    await mountWidget("en", instagram);
    const banner = screen.getByRole("region", { name: "Open in your browser" });
    expect(banner.style.getPropertyValue("--gafa-browser-banner-dock-offset")).toBe("72px");
  });

  it.each([safari, chrome, webview, instagram])("stays hidden when the widget renders and storage works in %s", async (ua) => {
    await mountWidget("en", ua);
    expect(screen.queryByRole("region", { name: "Open in your browser" })).toBeNull();
  });

  it("suppresses the notice through SDK config even in Instagram with blocked storage", async () => {
    vi.spyOn(window, "sessionStorage", "get").mockReturnValue(null as unknown as Storage);
    await mountWidget("en", instagram, { disableOpenInBrowserBanner: true });
    expect(screen.queryByRole("region", { name: "Open in your browser" })).toBeNull();
  });

  it("honors an app WebView marker when storage is blocked", async () => {
    document.body.setAttribute("data-gf-webview", "true");
    vi.spyOn(window, "localStorage", "get").mockReturnValue(null as unknown as Storage);
    await mountWidget("en", webview);
    expect(screen.queryByRole("region", { name: "Open in your browser" })).toBeNull();
  });

  it("removes an existing notice when data-gf-options opts out", async () => {
    vi.spyOn(window.navigator, "userAgent", "get").mockReturnValue(instagram);
    vi.spyOn(window, "sessionStorage", "get").mockReturnValue(null as unknown as Storage);
    const options = document.createElement("script");
    options.setAttribute("data-gf-options", "");
    options.type = "application/json";
    options.textContent = '{"COMPANY_ID":80,"language":"en","ANALYTICS":false,"TOKENMOVIL":"registration-field"}';
    document.body.appendChild(options);
    document.body.insertAdjacentHTML("beforeend", '<div data-gafa-v2="login-register"></div>');
    await act(() => { sdk = bootGafaSdkFromDom(document, window, { useMockClient: true }); });
    expect(screen.getByRole("region", { name: "Open in your browser" })).toBeTruthy();

    options.textContent = '{"COMPANY_ID":80,"language":"en","ANALYTICS":false,"disableOpenInBrowserBanner":true}';
    await act(() => { sdk = bootGafaSdkFromDom(document, window, { useMockClient: true }); });
    expect(screen.queryByRole("region", { name: "Open in your browser" })).toBeNull();
  });

  it("honors the app window flag before mounting even with blocked storage", async () => {
    window.__GAFA_DISABLE_OPEN_IN_BROWSER_BANNER__ = true;
    vi.spyOn(window, "sessionStorage", "get").mockReturnValue(null as unknown as Storage);
    await mountWidget("en", instagram);
    expect(screen.queryByRole("region", { name: "Open in your browser" })).toBeNull();
  });

  it("closes an existing SDK notice when the app injects the window flag", async () => {
    vi.useFakeTimers();
    vi.spyOn(window, "sessionStorage", "get").mockReturnValue(null as unknown as Storage);
    await mountWidget("en", instagram);
    expect(screen.getByRole("region", { name: "Open in your browser" })).toBeTruthy();

    window.__GAFA_DISABLE_OPEN_IN_BROWSER_BANNER__ = true;
    await act(() => { vi.advanceTimersByTime(250); });
    expect(screen.queryByRole("region", { name: "Open in your browser" })).toBeNull();
    expect(document.querySelector("[data-gafa-browser-banner-root]")).toBeNull();
    expect(safeStorage.getItem("session", "gafa-sdk:browser-banner-dismissed")).toBeNull();
  });

  it("suppresses the notice with the embed opt-out data attribute", async () => {
    document.body.setAttribute("data-buq-disable-open-in-browser-banner", "");
    vi.spyOn(window, "localStorage", "get").mockReturnValue(null as unknown as Storage);
    await mountWidget("en", instagram);
    expect(document.querySelector("[data-gafa-browser-banner-root]")).toBeNull();
  });

  it("requires a widget even when storage fails after the mount deadline", () => {
    vi.spyOn(window, "localStorage", "get").mockReturnValue(null as unknown as Storage);
    expect(shouldShowOpenInBrowserBanner({ userAgent: instagram, hasWidgets: false, mountTimedOut: true })).toBe(false);
  });
});
