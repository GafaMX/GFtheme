import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { browserBannerCopy } from "./browser/frases";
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

  afterEach(() => {
    delete host.__GAFA_SDK_LOADER__;
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    document.head.innerHTML = "";
    document.body.innerHTML = "";
    // Give the loader a successful mount to release any pending timeout/listeners.
    window.GafaThemeSDK = { mount: vi.fn() } as unknown as Window["GafaThemeSDK"];
    window.dispatchEvent(new Event("buq:sdk:ready"));
    delete window.GafaThemeSDK;
    vi.useRealTimers();
    document.documentElement.removeAttribute("lang");
    document.documentElement.removeAttribute("data-gf-autoscan");
    document.documentElement.removeAttribute("data-gafa-browser-banner-dismissed");
    sessionStorage.removeItem("gafa-sdk:browser-banner-dismissed");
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

  function startPendingLoader() {
    vi.useFakeTimers();
    vi.stubGlobal("fetch", vi.fn().mockReturnValue(new Promise(() => undefined)));
    // eslint-disable-next-line no-eval
    eval(readFileSync(LOADER_PATH, "utf8"));
  }

  it.each([
    { configured: "es-MX", html: "en", lang: "es" },
    { configured: "en-GB", html: "fr", lang: "en" },
    { configured: "", html: "fr-CA", lang: "fr" },
    { configured: "", html: "", lang: "es" },
  ] as const)("shows localized plain DOM after nine seconds ($configured, $html)", ({ configured, html, lang }) => {
    vi.spyOn(window.navigator, "userAgent", "get").mockReturnValue("Mozilla/5.0 (iPhone) Instagram");
    document.documentElement.lang = html;
    document.body.innerHTML = `<script data-gafa-options type="application/json">{"language":"${configured}"}</script>`;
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
    expect(sessionStorage.getItem("gafa-sdk:browser-banner-dismissed")).toBe("1");
  });

  it("offers the Android intent even when sessionStorage throws", () => {
    vi.spyOn(window.navigator, "userAgent", "get").mockReturnValue("Mozilla/5.0 (Linux; Android 14; wv)");
    vi.spyOn(window, "sessionStorage", "get").mockImplementation(() => {
      throw new DOMException("The operation is insecure", "SecurityError");
    });
    document.documentElement.lang = "en";
    document.body.innerHTML = `
      <script data-gf-options type="application/json">{"THEME":{"colors":{"brand":"#176b58"}}}</script>
    `;
    window.history.replaceState(null, "", "/calendar?location=2");
    startPendingLoader();
    vi.advanceTimersByTime(9000);

    const banner = screen.getByRole("region", { name: "Open in your browser" });
    expect(banner.style.getPropertyValue("--gafa-banner-brand")).toBe("#176b58");
    expect(within(banner).getByRole("link", { name: "Open in Chrome" }).getAttribute("href")).toBe(
      `intent://${window.location.host}/calendar?location=2#Intent;scheme=https;package=com.android.chrome;end`,
    );
    fireEvent.click(screen.getByRole("button", { name: "Dismiss notice" }));
    expect(screen.queryByRole("region")).toBeNull();
    expect(document.documentElement.hasAttribute("data-gafa-browser-banner-dismissed")).toBe(true);
  });

  it("shows the timeout if the SDK exists but the calendar never mounted, then clears it on mount", () => {
    document.body.innerHTML = '<div data-gf-theme="meetings-calendar"></div>';
    window.GafaThemeSDK = { mount: vi.fn() } as unknown as Window["GafaThemeSDK"];
    startPendingLoader();
    vi.advanceTimersByTime(9000);
    expect(screen.getByRole("region")).toBeTruthy();

    document.querySelector("[data-gf-theme]")?.setAttribute("data-gafa-sdk-root", "1");
    window.dispatchEvent(new Event("buq:sdk:mounted"));
    expect(screen.queryByRole("region")).toBeNull();
  });

  it("stays hidden when the calendar mounts within the timeout", () => {
    document.body.innerHTML = '<div data-gafa-v2="meetings-calendar" data-gafa-sdk-root="1"></div>';
    window.GafaThemeSDK = { mount: vi.fn() } as unknown as Window["GafaThemeSDK"];
    startPendingLoader();
    vi.advanceTimersByTime(9000);
    expect(screen.queryByRole("region")).toBeNull();
  });

  it("honors dismissal from an earlier page in the same session", () => {
    sessionStorage.setItem("gafa-sdk:browser-banner-dismissed", "1");
    startPendingLoader();
    vi.advanceTimersByTime(9000);
    expect(screen.queryByRole("region")).toBeNull();
  });
});
