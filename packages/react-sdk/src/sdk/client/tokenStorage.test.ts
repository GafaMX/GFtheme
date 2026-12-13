import { afterEach, expect, it, vi } from "vitest";

const key = "gafafitSDKAutorization";

afterEach(async () => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  const { clearStoredToken } = await import("./tokenStorage");
  clearStoredToken();
});

it("retains a token when the next native read returns null", async () => {
  const { readStoredToken, writeStoredToken } = await import("./tokenStorage");
  writeStoredToken("tok-A");
  vi.spyOn(Storage.prototype, "getItem").mockReturnValueOnce(null);

  expect(readStoredToken()).toBe("tok-A");
});

it("keeps logout durable across reload when native removeItem is silently dropped", async () => {
  const { clearStoredToken, readStoredToken, writeStoredToken } = await import("./tokenStorage");
  writeStoredToken("tok-B");
  vi.spyOn(Storage.prototype, "removeItem").mockImplementation(() => undefined);

  clearStoredToken();
  expect(readStoredToken()).toBeNull();
  vi.resetModules();
  const reloaded = await import("./tokenStorage");
  expect(reloaded.readStoredToken()).toBeNull();

  reloaded.writeStoredToken("tok-C");
  expect(reloaded.readStoredToken()).toBe("tok-C");
});

it("invalidates a cached token when another tab removes it", async () => {
  const { readStoredToken, writeStoredToken } = await import("./tokenStorage");
  writeStoredToken("tok-A");
  const oldValue = localStorage.getItem(key);
  localStorage.removeItem(key);
  window.dispatchEvent(new StorageEvent("storage", { key, oldValue, storageArea: localStorage }));

  expect(readStoredToken()).toBeNull();
});

it("sends the cached Authorization header when storage briefly reports no token", async () => {
  const { writeStoredToken } = await import("./tokenStorage");
  const { createHttpGafaClient } = await import("./httpGafaClient");
  writeStoredToken("tok-A");
  const client = createHttpGafaClient({ apiBaseUrl: "https://buq.partners", companyId: 1 });
  const fetchMock = vi.fn(async (_url, _init: RequestInit) => Response.json({ data: [] }));
  vi.stubGlobal("fetch", fetchMock);
  vi.spyOn(Storage.prototype, "getItem").mockReturnValueOnce(null);

  await client.listBrands();
  expect(new Headers(fetchMock.mock.calls[0][1].headers).get("Authorization")).toBe("Bearer tok-A");
});
