// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const LOADER = readFileSync(resolve(__dirname, "../../../../scripts/gafa-sdk-loader.js"), "utf8");
const FALLBACK =
  "https://cdn.jsdelivr.net/gh/GafaMX/GFtheme@cdn-live/docs/v2-sdk/gafa-sdk.bundle.js";

function runLoader() {
  // El loader es un IIFE de navegador: se evalua en el global de jsdom.
  (0, eval)(LOADER);
}

function injectedScripts(): string[] {
  return [...document.querySelectorAll("script")].map((node) => node.getAttribute("src") ?? "");
}

describe("gafa-sdk-loader: tiempo limite al consultar GitHub", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    delete (window as unknown as Record<string, unknown>).__GAFA_SDK_LOADER__;
    document.head.innerHTML = "";
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("si VERSION.txt no responde, carga el bundle de respaldo a los 3.5 s", async () => {
    const fetchMock = vi.fn(
      (_url: string, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => reject(new Error("aborted")));
        }),
    );
    vi.stubGlobal("fetch", fetchMock);

    runLoader();
    expect(injectedScripts()).toEqual([]);

    await vi.advanceTimersByTimeAsync(3400);
    expect(injectedScripts()).toEqual([]);

    await vi.advanceTimersByTimeAsync(200);
    expect(injectedScripts()).toEqual([FALLBACK]);
    // Solo se intento VERSION.txt: con GitHub lento no se consulta tambien su API.
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("si VERSION.txt responde rapido, usa el bundle estampado como siempre", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("commit=abc\nbundle=gafa-sdk.bundle.20261205T050240Z.js\n")),
    );

    runLoader();
    await vi.advanceTimersByTimeAsync(10);

    expect(injectedScripts()).toEqual([
      "https://cdn.jsdelivr.net/gh/GafaMX/GFtheme@cdn-live/docs/v2-sdk/gafa-sdk.bundle.20261205T050240Z.js",
    ]);
  });

  it("si VERSION.txt falla (no es timeout), conserva la ruta por el tip de la rama", async () => {
    const fetchMock = vi.fn(async (url: string) =>
      url.includes("raw.githubusercontent.com")
        ? new Response("nope", { status: 404 })
        : new Response("0123456789abcdef0123456789abcdef01234567"),
    );
    vi.stubGlobal("fetch", fetchMock);

    runLoader();
    await vi.advanceTimersByTimeAsync(10);

    expect(injectedScripts()[0]).toBe(
      "https://cdn.jsdelivr.net/gh/GafaMX/GFtheme@0123456789abcdef0123456789abcdef01234567/docs/v2-sdk/gafa-sdk.bundle.js",
    );
  });
});
