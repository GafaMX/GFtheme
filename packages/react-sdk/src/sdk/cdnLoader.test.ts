import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import {
  GAFA_SDK_FALLBACK_BUNDLE,
  GAFA_SDK_GITHUB_TIP,
  GAFA_SDK_PUBLIC_SCRIPT,
  GAFA_SDK_VERSION_URLS,
  parseEmbedVersion,
  resolveBundleUrl,
} from "./cdnLoader";

import { BANNER_DISMISS_ATTR, BANNER_DISMISS_KEY, buildChromeIntent } from "./inAppBrowser/browserBanner";
import { browserBannerCopy } from "./inAppBrowser/browserBannerCopy";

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
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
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

  it.each([
    ["es", "", ""],
    ["en", "", "en-US"],
    ["fr", "fr-CA", "en-US"],
  ] as const)("shows the localized %s fallback after nine seconds without the bundle", (language, studio, html) => {
    document.documentElement.lang = html;
    document.body.innerHTML = `
      <script data-gafa-options type="application/json">
        {"language":"${studio}","THEME":{"colors":{"accent":"#102030"}}}
      </script>
      <div data-gafa-v2="meetings-calendar"></div>
    `;
    startTimeout("Mozilla/5.0 (iPhone) Instagram");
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

  it("shows the Chrome intent when the SDK exists but has not rendered a widget", async () => {
    document.body.innerHTML = '<div data-gafa-sdk-root="1" data-gf-theme="meetings-calendar"></div>';
    window.history.replaceState(null, "", "/reservar?studio=1#horario");
    vi.stubGlobal("GafaThemeSDK", { mount: vi.fn(), config: { language: "en" } });
    startTimeout("Mozilla/5.0 (Linux; Android 14; Pixel 8; wv)");

    vi.advanceTimersByTime(9000);
    const banner = screen.getByRole("region", { name: "Open in your browser" });
    expect(within(banner).getByRole("link", { name: "Open in Chrome" }).getAttribute("href")).toBe(
      buildChromeIntent(window.location),
    );

    document.querySelector('[data-gafa-sdk-root="1"]')!.innerHTML = '<div class="gafa-sdk"></div>';
    await Promise.resolve();
    expect(screen.queryByRole("region")).toBeNull();
  });

  it("skips the timeout notice when the SDK already rendered a widget", () => {
    document.body.innerHTML = '<div data-gafa-sdk-root="1"><div class="gafa-sdk"></div></div>';
    vi.stubGlobal("GafaThemeSDK", { mount: vi.fn() });
    startTimeout("Mozilla/5.0 Safari/605.1.15");
    vi.advanceTimersByTime(9000);
    expect(screen.queryByRole("region")).toBeNull();
  });

  it("allows the timeout notice to be dismissed when session storage throws", () => {
    vi.spyOn(window, "sessionStorage", "get").mockImplementation(() => {
      throw new DOMException("The operation is insecure", "SecurityError");
    });
    startTimeout("Mozilla/5.0 (iPhone) Instagram");
    vi.advanceTimersByTime(9000);
    fireEvent.click(screen.getByRole("button", { name: "Cerrar aviso" }));
    expect(screen.queryByRole("region")).toBeNull();
    expect(document.documentElement.hasAttribute(BANNER_DISMISS_ATTR)).toBe(true);
  });
});
