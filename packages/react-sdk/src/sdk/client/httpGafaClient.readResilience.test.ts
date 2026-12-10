import { afterEach, describe, expect, it, vi } from "vitest";
import { createHttpGafaClient, READ_TIMEOUT_MS } from "./httpGafaClient";

function jsonResponse(body: unknown) {
  return new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });
}

function client() {
  return createHttpGafaClient({ apiBaseUrl: "https://buq.partners", companyId: 1 });
}

const BRANDS = { data: [{ id: 1, name: "Bikla", slug: "bikla" }] };

describe("lecturas al API", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("dos GET identicos a la vez comparten un solo request y cada uno recibe su copia", async () => {
    const fetchMock = vi.fn(async () => jsonResponse(BRANDS));
    vi.stubGlobal("fetch", fetchMock);
    const api = client();

    const [a, b] = await Promise.all([api.listBrands(), api.listBrands()]);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(a).toEqual(b);
    expect(a).not.toBe(b);
  });

  it("no es cache: un GET posterior vuelve a ir a la red", async () => {
    const fetchMock = vi.fn(async () => jsonResponse(BRANDS));
    vi.stubGlobal("fetch", fetchMock);
    const api = client();

    await api.listBrands();
    await api.listBrands();

    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("un fallo en vuelo no se queda pegado: el siguiente intento vuelve a pedir", async () => {
    const fetchMock = vi
      .fn()
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockResolvedValue(jsonResponse(BRANDS));
    vi.stubGlobal("fetch", fetchMock);
    const api = client();
    vi.spyOn(console, "error").mockImplementation(() => undefined);

    await expect(api.listBrands()).rejects.toThrow();
    await expect(api.listBrands()).resolves.toHaveLength(1);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("un GET colgado se corta a los 20 s con un mensaje claro", async () => {
    vi.useFakeTimers();
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const fetchMock = vi.fn(
      (_url: unknown, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
        }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const pending = client().listBrands();
    const assertion = expect(pending).rejects.toMatchObject({
      status: 0,
      message: expect.stringContaining("tardó demasiado"),
    });
    await vi.advanceTimersByTimeAsync(READ_TIMEOUT_MS + 10);
    await assertion;
  });

  it("un GET que responde a tiempo no se aborta", async () => {
    vi.useFakeTimers();
    let signal: AbortSignal | undefined;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: unknown, init?: RequestInit) => {
        signal = init?.signal ?? undefined;
        return jsonResponse(BRANDS);
      }),
    );

    await client().listBrands();
    await vi.advanceTimersByTimeAsync(READ_TIMEOUT_MS * 2);

    expect(signal?.aborted).toBe(false);
  });
});
