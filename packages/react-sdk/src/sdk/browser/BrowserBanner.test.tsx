import { act, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createGafaSdk } from "../runtime";
import { safeStorage } from "../storage/safeStorage";
import { browserBannerCopy } from "./frases";
import { buildChromeIntent, isInAppBrowser, shouldShowBrowserBanner } from "./inAppBrowser";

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
    [webview, true],
    [safari, false],
    [chrome, false],
  ])("detects %s as %s", (ua, inApp) => {
    expect(isInAppBrowser(ua)).toBe(inApp);
    expect(shouldShowBrowserBanner(ua)).toBe(inApp);
  });

  it("builds the Android HTTPS intent from the current host, path and query", () => {
    const location = new URL("https://studio.example:443/reservar/caf%C3%A9?service=7&lang=fr#calendar");
    expect(buildChromeIntent(location)).toBe(
      "intent://studio.example/reservar/caf%C3%A9?service=7&lang=fr#Intent;scheme=https;package=com.android.chrome;end",
    );
  });
});

describe("browser banner", () => {
  let sdk: ReturnType<typeof createGafaSdk> | undefined;

  async function mountWidget(language: string, ua: string) {
    vi.spyOn(window.navigator, "userAgent", "get").mockReturnValue(ua);
    const target = document.createElement("div");
    document.body.appendChild(target);
    sdk ??= createGafaSdk({ companyId: 80, language, analyticsEnabled: false }, { useMockClient: true });
    await act(() => { sdk!.mountHeaderControls(target); });
    return target;
  }

  afterEach(async () => {
    await act(() => sdk?.unmountAll());
    sdk = undefined;
    vi.restoreAllMocks();
    safeStorage.removeItem("session", "gafa-sdk:browser-banner-dismissed");
    document.documentElement.removeAttribute("data-gafa-browser-banner-dismissed");
    document.body.innerHTML = "";
    window.history.replaceState(null, "", "/");
  });

  it.each([
    ["es-MX", "es"], ["en-US", "en"], ["fr-CA", "fr"],
  ] as const)("shows %s studio copy with Safari instructions", async (language, lang) => {
    const copy = browserBannerCopy[lang];
    await mountWidget(language, instagram);
    const banner = screen.getByRole("region", { name: copy.title });
    expect(banner.getAttribute("lang")).toBe(lang);
    expect(within(banner).getByText(copy.ios)).toBeTruthy();
    expect(within(banner).queryByRole("link")).toBeNull();
    expect(within(banner).getByRole("button", { name: copy.dismiss })).toBeTruthy();
  });

  it("shows one Chrome action across widget roots and remembers keyboard dismissal for this session", async () => {
    window.history.replaceState(null, "", "/reservar?service=7");
    const first = await mountWidget("en", webview);
    await mountWidget("en", webview);
    const banner = screen.getByRole("region", { name: "Open in your browser" });
    expect(within(banner).getByRole("link", { name: "Open in Chrome" }).getAttribute("href")).toBe(
      `intent://${window.location.host}/reservar?service=7#Intent;scheme=https;package=com.android.chrome;end`,
    );
    const close = within(banner).getByRole("button", { name: "Dismiss notice" });
    close.focus();
    fireEvent.keyDown(close, { key: "Escape" });
    expect(screen.queryByRole("region", { name: "Open in your browser" })).toBeNull();
    expect(sessionStorage.getItem("gafa-sdk:browser-banner-dismissed")).toBe("1");
    document.documentElement.removeAttribute("data-gafa-browser-banner-dismissed");
    await act(() => sdk?.destroy());
    await act(() => { sdk!.mountHeaderControls(first); });
    expect(screen.queryByRole("region", { name: "Open in your browser" })).toBeNull();
  });

  it("remembers a click dismissal in memory when session storage is blocked", async () => {
    vi.spyOn(window, "sessionStorage", "get").mockReturnValue(null as unknown as Storage);
    const first = await mountWidget("es", instagram);
    fireEvent.click(screen.getByRole("button", { name: "Cerrar aviso" }));
    expect(safeStorage.getItem("session", "gafa-sdk:browser-banner-dismissed")).toBe("1");
    document.documentElement.removeAttribute("data-gafa-browser-banner-dismissed");
    await act(() => sdk?.destroy());
    await act(() => { sdk!.mountHeaderControls(first); });
    expect(screen.queryByRole("region", { name: "Abrir en tu navegador" })).toBeNull();
  });

  it.each([safari, chrome])("stays hidden in a working regular browser", async (ua) => {
    await mountWidget("en", ua);
    expect(screen.queryByRole("region", { name: "Open in your browser" })).toBeNull();
  });
});
