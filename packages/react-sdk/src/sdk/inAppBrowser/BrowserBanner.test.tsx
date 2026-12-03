import { act, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { legacyOptionsToConfig, parseSdkConfig } from "../config";
import { safeStorage } from "../storage/safeStorage";
import { mountBrowserBanner } from "./BrowserBanner";
import { BANNER_DISMISS_ATTR, BANNER_DISMISS_KEY, buildChromeIntent, isInAppBrowser } from "./browserBanner";

const safari = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1";
const chrome = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/129.0.0.0 Mobile Safari/537.36";
const instagram = `${safari} Instagram 350.0.0.0`;
const webView = chrome.replace("Pixel 8)", "Pixel 8; wv)");
let unmount: (() => void) | undefined;

function mount(userAgent: string, language?: string) {
  vi.spyOn(window.navigator, "userAgent", "get").mockReturnValue(userAgent);
  const config = parseSdkConfig({ companyId: 1, language });
  act(() => { unmount = mountBrowserBanner(document, config); });
}

afterEach(() => {
  act(() => unmount?.());
  unmount = undefined;
  vi.restoreAllMocks();
  document.documentElement.removeAttribute(BANNER_DISMISS_ATTR);
  safeStorage.removeItem("session", BANNER_DISMISS_KEY);
});

it.each([
  [instagram, true],
  [`${safari} [FBAN/FBIOS;FBAV/485.0.0.39.84;]`, true],
  [`${safari} [FBAV/485.0.0.39.84;]`, true],
  [`${chrome} [FB_IAB/FB4A;]`, true],
  [webView, false],
  [safari, false],
  [chrome, false],
])("detects in-app browsers in %s as %s", (ua, expected) => {
  expect(isInAppBrowser(ua)).toBe(expected);
});

it("builds Chrome intents that preserve the scheme, host, path, query and fragment", () => {
  const url = new URL("https://studio.example:8443/reservar/clase?studio=1&tag=hi%23there#schedule");
  expect(buildChromeIntent(url)).toBe(
    "intent://studio.example:8443/reservar/clase?studio=1&tag=hi%23there#schedule#Intent;scheme=https;package=com.android.chrome;end",
  );
  expect(buildChromeIntent(new URL("http://studio.example/schedule#tomorrow"))).toBe(
    "intent://studio.example/schedule#tomorrow#Intent;scheme=http;package=com.android.chrome;end",
  );
  expect(buildChromeIntent(new URL("file:///calendar.html"))).toBeNull();
});

it.each([
  ["es-MX", "Abrir en tu navegador", 'Toca ⋯ y luego "Abrir en Safari".'],
  ["en-US", "Open in your browser", 'Tap ⋯, then "Open in Safari".'],
  ["fr-CA", "Ouvrir dans votre navigateur", "Touchez ⋯, puis « Ouvrir dans Safari »."],
])("shows the iOS instructions in %s without a navigation action", (language, title, copy) => {
  mount(instagram, language);
  const banner = screen.getByRole("region", { name: title });
  expect(within(banner).getByText(copy)).toBeDefined();
  expect(within(banner).queryByRole("link")).toBeNull();
});

it("offers Chrome and remembers keyboard dismissal when Android WebView storage is blocked", () => {
  vi.spyOn(window, "localStorage", "get").mockReturnValue(null as unknown as Storage);
  mount(webView, "en");
  const banner = screen.getByRole("region", { name: "Open in your browser" });
  expect(within(banner).getByRole("link", { name: "Open in Chrome" }).getAttribute("href")).toBe(
    buildChromeIntent(window.location),
  );
  const close = within(banner).getByRole("button", { name: "Dismiss notice" });
  close.focus();
  fireEvent.keyDown(close, { key: "Escape" });
  expect(screen.queryByRole("region")).toBeNull();
  expect(safeStorage.getItem("session", BANNER_DISMISS_KEY)).toBe("1");

  act(() => unmount?.());
  document.documentElement.removeAttribute(BANNER_DISMISS_ATTR);
  mount(webView, "en");
  expect(screen.queryByRole("region")).toBeNull();
});

it("remembers click dismissal in memory when session storage is blocked", () => {
  vi.spyOn(window, "sessionStorage", "get").mockReturnValue(null as unknown as Storage);
  mount(instagram, "es");
  fireEvent.click(screen.getByRole("button", { name: "Cerrar aviso" }));
  expect(safeStorage.getItem("session", BANNER_DISMISS_KEY)).toBe("1");
  act(() => unmount?.());
  mount(instagram, "es");
  expect(screen.queryByRole("region")).toBeNull();
});

it.each([safari, chrome, webView])("stays hidden with working storage and no social-app UA", (userAgent) => {
  mount(userAgent);
  expect(unmount).toBeUndefined();
  expect(screen.queryByRole("region")).toBeNull();
});

it.each([
  { TOKENMOVIL: "app-sso" },
  { disableOpenInBrowserBanner: true },
])("suppresses the banner for app options %j even in Instagram with blocked storage", (options) => {
  vi.spyOn(window.navigator, "userAgent", "get").mockReturnValue(instagram);
  vi.spyOn(window, "localStorage", "get").mockReturnValue(null as unknown as Storage);
  const config = legacyOptionsToConfig({ COMPANY_ID: 1, ...options });
  act(() => { unmount = mountBrowserBanner(document, config); });
  expect(unmount).toBeUndefined();
  expect(screen.queryByRole("region")).toBeNull();
});
