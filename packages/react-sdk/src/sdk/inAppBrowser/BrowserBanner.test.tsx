import { act, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { legacyOptionsToConfig, parseSdkConfig, type GafaSdkConfigInput } from "../config";
import { safeStorage } from "../storage/safeStorage";
import { mountBrowserBanner } from "./BrowserBanner";
import { BANNER_DISMISS_ATTR, BANNER_DISMISS_COOKIE, BANNER_DISMISS_KEY, buildChromeIntent } from "./browserBanner";

const safari = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1";
const chrome = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/129.0.0.0 Mobile Safari/537.36";
const instagram = `${safari} Instagram 350.0.0.0`;
const webView = chrome.replace("Pixel 8)", "Pixel 8; wv)");
let unmount: (() => void) | undefined;
let mountPoint: HTMLElement;

beforeEach(() => {
  mountPoint = document.body.appendChild(document.createElement("div"));
});

function mount(userAgent: string, language?: string, options?: Partial<GafaSdkConfigInput>) {
  vi.spyOn(window.navigator, "userAgent", "get").mockReturnValue(userAgent);
  const config = parseSdkConfig({ companyId: 1, language, ...options });
  act(() => { unmount = mountBrowserBanner(mountPoint, config); });
}

afterEach(() => {
  act(() => unmount?.());
  unmount = undefined;
  vi.restoreAllMocks();
  delete window.__GAFA_DISABLE_OPEN_IN_BROWSER_BANNER__;
  document.cookie = "buq_aviso_navegador=; Path=/; Max-Age=0";
  document.documentElement.removeAttribute(BANNER_DISMISS_ATTR);
  safeStorage.removeItem("session", BANNER_DISMISS_KEY);
  window.history.replaceState(null, "", "/");
  vi.useRealTimers();
  document.body.replaceChildren();
});

it("builds Chrome intents that preserve only the scheme, host and path", () => {
  const url = new URL("https://studio.example:8443/reservar/clase?token=SECRET123&email=socio%40mail.com#otp=123456");
  expect(buildChromeIntent(url)).toBe(
    "intent://studio.example:8443/reservar/clase#Intent;scheme=https;package=com.android.chrome;end",
  );
  expect(buildChromeIntent(new URL("http://studio.example/schedule#tomorrow"))).toBe(
    "intent://studio.example/schedule#Intent;scheme=http;package=com.android.chrome;end",
  );
  expect(buildChromeIntent(new URL("file:///calendar.html"))).toBeNull();
});

it("omits reset credentials encoded in the pathname", () => {
  const url = new URL("https://studio.example/es/reservar%3Ftoken%3Dfixture%26email%3Dana%40buq.mx");
  expect(buildChromeIntent(url)).toBe(
    "intent://studio.example/es/reservar#Intent;scheme=https;package=com.android.chrome;end",
  );
});

it.each([
  ["es-MX", "Abrir en tu navegador", 'Toca ⋯ y luego "Abrir en Safari".'],
  ["en-US", "Open in your browser", 'Tap ⋯, then "Open in Safari".'],
  ["fr-CA", "Ouvrir dans votre navigateur", "Touchez ⋯, puis « Ouvrir dans Safari »."],
])("shows the iOS instructions in %s without a navigation action", (language, title, copy) => {
  vi.spyOn(window, "sessionStorage", "get").mockReturnValue(null as unknown as Storage);
  mount(instagram, language);
  const banner = screen.getByRole("region", { name: title });
  expect(within(banner).getByText(copy)).toBeDefined();
  expect(within(banner).queryByRole("link")).toBeNull();
});

it("offers Chrome and remembers keyboard dismissal when Android WebView storage is blocked", () => {
  vi.spyOn(window, "localStorage", "get").mockReturnValue(null as unknown as Storage);
  window.history.replaceState(null, "", "/reservar?token=SECRET123&email=socio%40mail.com#code=123");
  mount(webView, "en");
  const banner = screen.getByRole("region", { name: "Open in your browser" });
  const href = within(banner).getByRole("link", { name: "Open in Chrome" }).getAttribute("href");
  expect(href).toBe(buildChromeIntent(window.location));
  expect(href).not.toMatch(/token=|email=|code=/);
  const close = within(banner).getByRole("button", { name: "Dismiss notice" });
  close.focus();
  fireEvent.keyDown(close, { key: "Escape" });
  expect(screen.queryByRole("region")).toBeNull();
  expect(document.querySelector("[data-gafa-browser-banner]")).toBeNull();
  expect(safeStorage.getItem("session", BANNER_DISMISS_KEY)).toBe("1");
  expect(document.cookie).toContain("buq_aviso_navegador=1");

  act(() => unmount?.());
  document.documentElement.removeAttribute(BANNER_DISMISS_ATTR);
  mount(webView, "en");
  expect(screen.queryByRole("region")).toBeNull();
});

it("skips the banner when the dismissal cookie is present and storage is blocked", () => {
  document.cookie = BANNER_DISMISS_COOKIE;
  vi.spyOn(window, "sessionStorage", "get").mockReturnValue(null as unknown as Storage);
  mount(instagram, "es");
  expect(unmount).toBeUndefined();
  expect(screen.queryByRole("region")).toBeNull();
});

it("remembers a dismissal across remounts using the cookie when storage is blocked", () => {
  const storageGetter = vi.spyOn(window, "sessionStorage", "get").mockReturnValue(null as unknown as Storage);
  mount(instagram, "es");
  fireEvent.click(screen.getByRole("button", { name: "Cerrar aviso" }));
  expect(document.cookie).toContain("buq_aviso_navegador=1");
  expect(document.querySelector("[data-gafa-browser-banner]")).toBeNull();
  act(() => unmount?.());

  // Simulate a fresh document with the same cookie and no page memory.
  document.documentElement.removeAttribute(BANNER_DISMISS_ATTR);
  storageGetter.mockRestore();
  safeStorage.removeItem("session", BANNER_DISMISS_KEY);
  vi.spyOn(window, "sessionStorage", "get").mockReturnValue(null as unknown as Storage);
  mount(instagram, "es");
  expect(unmount).toBeUndefined();
  expect(screen.queryByRole("region")).toBeNull();
});

it("remembers dismissal in memory when storage and cookies both throw", () => {
  const blocked = () => { throw new DOMException("The operation is insecure", "SecurityError"); };
  vi.spyOn(window, "sessionStorage", "get").mockImplementation(blocked);
  vi.spyOn(document, "cookie", "get").mockImplementation(blocked);
  vi.spyOn(document, "cookie", "set").mockImplementation(blocked);
  mount(instagram, "es");
  fireEvent.click(screen.getByRole("button", { name: "Cerrar aviso" }));
  expect(safeStorage.getItem("session", BANNER_DISMISS_KEY)).toBe("1");
  expect(screen.queryByRole("region")).toBeNull();
});

it.each([safari, chrome, webView, instagram])("stays hidden after mounting with working storage (%s)", (userAgent) => {
  mount(userAgent);
  expect(unmount).toBeUndefined();
  expect(screen.queryByRole("region")).toBeNull();
});

it.each([
  parseSdkConfig({ companyId: 1, disableOpenInBrowserBanner: true }),
  legacyOptionsToConfig({ COMPANY_ID: 1, disableOpenInBrowserBanner: true }),
])("honors the app opt-out from programmatic or embed config", (config) => {
  vi.spyOn(window.navigator, "userAgent", "get").mockReturnValue(instagram);
  vi.spyOn(window, "localStorage", "get").mockReturnValue(null as unknown as Storage);
  act(() => { unmount = mountBrowserBanner(mountPoint, config); });
  expect(unmount).toBeUndefined();
  expect(screen.queryByRole("region")).toBeNull();
});

it("still shows with blocked storage when the page sets the registration field TOKENMOVIL", () => {
  vi.spyOn(window, "sessionStorage", "get").mockReturnValue(null as unknown as Storage);
  mount(instagram, "en", { tokenMovil: "registration-field" });
  expect(screen.getByRole("region", { name: "Open in your browser" })).toBeDefined();
});

it("never mounts the notice if the app already set the window flag", () => {
  vi.spyOn(window, "sessionStorage", "get").mockReturnValue(null as unknown as Storage);
  window.__GAFA_DISABLE_OPEN_IN_BROWSER_BANNER__ = true;
  mount(instagram, "en");
  expect(unmount).toBeUndefined();
  expect(document.querySelector('[data-gafa-browser-banner="sdk"]')).toBeNull();
});

it("honors a runtime flag set after the SDK starts mounting but before React commits", () => {
  vi.spyOn(window, "sessionStorage", "get").mockReturnValue(null as unknown as Storage);
  vi.spyOn(window.navigator, "userAgent", "get").mockReturnValue(instagram);
  act(() => {
    unmount = mountBrowserBanner(mountPoint, parseSdkConfig({ companyId: 1, language: "en" }));
    window.__GAFA_DISABLE_OPEN_IN_BROWSER_BANNER__ = true;
  });
  expect(screen.queryByRole("region")).toBeNull();
});

it("removes the visible notice and container when the app sets its window flag", () => {
  vi.spyOn(window, "sessionStorage", "get").mockReturnValue(null as unknown as Storage);
  mount(instagram, "en");
  expect(screen.getByRole("region", { name: "Open in your browser" })).toBeDefined();
  act(() => { window.__GAFA_DISABLE_OPEN_IN_BROWSER_BANNER__ = true; });
  expect(document.querySelector("[data-gafa-browser-banner]")).toBeNull();
  act(() => unmount?.());
  unmount = undefined;
  expect(window.__GAFA_DISABLE_OPEN_IN_BROWSER_BANNER__).toBe(true);
});

it("honors the data-buq-disable-open-in-browser-banner attribute with blocked storage", () => {
  document.body.appendChild(document.createElement("script")).setAttribute("data-buq-disable-open-in-browser-banner", "");
  vi.spyOn(window, "sessionStorage", "get").mockReturnValue(null as unknown as Storage);
  mount(instagram, "en");
  expect(document.querySelector("[data-gafa-browser-banner]")).toBeNull();
});

it("requires a connected SDK mount point even with blocked storage", () => {
  mountPoint.remove();
  vi.spyOn(window, "localStorage", "get").mockReturnValue(null as unknown as Storage);
  mount(instagram);
  expect(unmount).toBeUndefined();
  expect(screen.queryByRole("region")).toBeNull();
});

it.each([".aw-tabs", "[data-buq-dock]"])("measures and offsets above the studio dock %s", (selector) => {
  const dock = document.body.appendChild(document.createElement("div"));
  if (selector === ".aw-tabs") dock.className = "aw-tabs";
  else dock.setAttribute("data-buq-dock", "");
  vi.spyOn(dock, "getBoundingClientRect").mockReturnValue(new DOMRect(0, window.innerHeight - 56, 390, 56));
  vi.spyOn(window, "localStorage", "get").mockReturnValue(null as unknown as Storage);

  mount(instagram, "en");
  const host = document.querySelector<HTMLElement>('[data-gafa-browser-banner="sdk"]');
  expect(host?.style.getPropertyValue("--gafa-banner-dock-offset")).toBe("56px");
});

it("watches late DOM opt-out and session dismissal without polling storage", async () => {
  vi.useFakeTimers();
  const session = window.sessionStorage;
  vi.spyOn(window, "localStorage", "get").mockReturnValue(null as unknown as Storage);
  const reads = vi.spyOn(Storage.prototype, "getItem");
  mount(instagram, "en");
  reads.mockClear();

  act(() => vi.advanceTimersByTime(10_000));
  expect(reads).not.toHaveBeenCalled();
  await act(async () => {
    document.body.appendChild(document.createElement("meta")).setAttribute("data-buq-disable-open-in-browser-banner", "");
  });
  expect(document.querySelector("[data-gafa-browser-banner]")).toBeNull();
  document.querySelector("meta")?.remove();

  mount(instagram, "en");
  act(() => {
    session.setItem(BANNER_DISMISS_KEY, "1");
    window.dispatchEvent(new StorageEvent("storage", { key: BANNER_DISMISS_KEY, newValue: "1", storageArea: session }));
  });
  expect(document.querySelector("[data-gafa-browser-banner]")).toBeNull();
});
