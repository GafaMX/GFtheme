import { afterEach, expect, it, vi } from "vitest";

const key = "gafafitSDKAutorization";

async function reloadStorage() {
  vi.resetModules();
  const { safeStorage } = await import("../storage/safeStorage");
  const tokenStorage = await import("./tokenStorage");
  return { safeStorage, ...tokenStorage };
}

afterEach(async () => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  const { clearStoredToken } = await import("./tokenStorage");
  clearStoredToken();
});

it("retains a token when the next native read returns null", async () => {
  const sharedStorage = window.localStorage;
  const first = await reloadStorage();
  first.writeStoredToken("tok-A");
  const reloaded = await reloadStorage();
  expect(window.localStorage).toBe(sharedStorage);
  expect(reloaded.readStoredToken()).toBe("tok-A");

  vi.spyOn(Storage.prototype, "getItem").mockReturnValueOnce(null);
  expect(reloaded.readStoredToken()).toBe("tok-A");
});

it("keeps logout durable across reload when native removeItem is silently dropped", async () => {
  const { clearStoredToken, readStoredToken, writeStoredToken } = await reloadStorage();
  writeStoredToken("tok-B");
  vi.spyOn(Storage.prototype, "removeItem").mockImplementation(() => undefined);

  clearStoredToken();
  expect(readStoredToken()).toBeNull();
  const reloaded = await reloadStorage();
  expect(reloaded.readStoredToken()).toBeNull();

  reloaded.writeStoredToken("tok-C");
  expect(reloaded.readStoredToken()).toBe("tok-C");
});

it.each(["persisted", null])("never reloads a token from a silently dropped write (prior: %s)", async (prior) => {
  const sharedStorage = window.localStorage;
  const first = await reloadStorage();
  if (prior) first.writeStoredToken(prior);
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => undefined);

  first.writeStoredToken("memory-only");
  expect(first.readStoredToken()).toBe("memory-only");
  const reloaded = await reloadStorage();
  expect(window.localStorage).toBe(sharedStorage);
  expect(reloaded.readStoredToken()).toBe(prior);
  expect(reloaded.safeStorage.getItem("local", key)).toBe(sharedStorage.getItem(key));
});

it.each(["SecurityError", "null"])("uses page memory for a %s storage getter and reloads without it", async (mode) => {
  const getter = vi.spyOn(window, "localStorage", "get").mockImplementation(() => {
    if (mode === "SecurityError") throw new DOMException("Blocked by WebView", "SecurityError");
    return null as unknown as Storage;
  });
  const first = await reloadStorage();
  expect(first.safeStorage.isAvailable("local")).toBe(false);
  first.writeStoredToken("only-in-this-page");
  expect(first.readStoredToken()).toBe("only-in-this-page");

  const reloaded = await reloadStorage();
  expect(reloaded.readStoredToken()).toBeNull();
  getter.mockRestore();
  expect(reloaded.readStoredToken()).toBeNull();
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
