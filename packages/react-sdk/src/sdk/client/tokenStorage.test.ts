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
  localStorage.clear();
  vi.resetModules();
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
  const { readStoredToken, writeStoredToken, subscribeToAuthChanges } = await import("./tokenStorage");
  const stop = subscribeToAuthChanges(vi.fn());
  writeStoredToken("tok-A");
  const oldValue = localStorage.getItem(key);
  localStorage.removeItem(key);
  window.dispatchEvent(new StorageEvent("storage", { key, oldValue, storageArea: localStorage }));

  expect(readStoredToken()).toBeNull();
  stop();
});

it("sends the cached Authorization header when storage briefly reports no token", async () => {
  const { writeStoredToken } = await import("./tokenStorage");
  const { createHttpGafaClient } = await import("./httpGafaClient");
  writeStoredToken("tok-A");
  const client = createHttpGafaClient({ apiBaseUrl: "https://buq.partners", companyId: 1 });
  const fetchMock = vi.fn(async (_url, _init: RequestInit) => Response.json({ data: [] }));
  vi.stubGlobal("fetch", fetchMock);
  vi.spyOn(Storage.prototype, "getItem").mockReturnValueOnce(null).mockReturnValueOnce(null);

  await client.listBrands();
  expect(new Headers(fetchMock.mock.calls[0][1].headers).get("Authorization")).toBe("Bearer tok-A");
});

it("keeps logout durable when removal would be ignored and the next two reads return null", async () => {
  const first = await reloadStorage();
  first.writeStoredToken("fixture");
  const remove = vi.spyOn(Storage.prototype, "removeItem").mockImplementation(() => {});
  vi.spyOn(Storage.prototype, "getItem").mockReturnValueOnce(null).mockReturnValueOnce(null);
  expect(first.clearStoredToken()).toBe(true);
  expect(remove).not.toHaveBeenCalled();
  expect(localStorage.getItem(key)).toBe("");
  expect((await reloadStorage()).readStoredToken()).toBeNull();
});

it("reports a failed logout write and keeps the current window logged out", async () => {
  const first = await reloadStorage();
  const { createHttpGafaClient } = await import("./httpGafaClient");
  first.writeStoredToken("fixture");
  vi.spyOn(Storage.prototype, "removeItem").mockImplementation(() => {});
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {});
  const client = createHttpGafaClient({ apiBaseUrl: "https://buq.partners", companyId: 1 });
  expect(await client.logout()).toBe(false);
  expect(first.readStoredToken()).toBeNull();
  expect((await reloadStorage()).readStoredToken()).toBe("fixture");
  client.dispose?.();
});

it("preserves a newer in-memory login on late delivery of a previous logout event", async () => {
  const { readStoredToken, writeStoredToken, subscribeToAuthChanges } = await reloadStorage();
  const stop = subscribeToAuthChanges(vi.fn());
  writeStoredToken("previous");
  const oldValue = localStorage.getItem(key);
  localStorage.removeItem(key);
  vi.spyOn(Storage.prototype, "setItem").mockImplementationOnce(() => {});
  expect(writeStoredToken("new")).toBe(false);
  window.dispatchEvent(new StorageEvent("storage", { key, oldValue, storageArea: localStorage }));
  expect(readStoredToken()).toBe("new");
  stop();
});

it("serializes a concurrent login after logout under the shared auth lock", async () => {
  let tail = Promise.resolve();
  const request = vi.fn((_name: string, run: () => boolean) => {
    const result = tail.then(run);
    tail = result.then(() => undefined);
    return result;
  });
  const original = Object.getOwnPropertyDescriptor(navigator, "locks");
  Object.defineProperty(navigator, "locks", { configurable: true, value: { request } });
  try {
    const tabA = await reloadStorage();
    const tabB = await reloadStorage();
    await tabA.writeStoredToken("old");
    const set = Storage.prototype.setItem;
    let login: boolean | Promise<boolean> | undefined;
    vi.spyOn(Storage.prototype, "setItem").mockImplementationOnce(function (this: Storage, markerKey, value) {
      login = tabB.writeStoredToken("new");
      set.call(this, markerKey, value);
    });
    expect(await tabA.clearStoredToken()).toBe(true);
    expect(await login).toBe(true);
    expect(tabA.readStoredToken()).toBe("new");
    expect((await reloadStorage()).readStoredToken()).toBe("new");
    expect(request.mock.calls.map(([name]) => name)).toEqual([key, key, key]);
  } finally {
    if (original) Object.defineProperty(navigator, "locks", original);
    else Reflect.deleteProperty(navigator, "locks");
  }
});

it("retries a transient null on the first read after reload", async () => {
  const first = await reloadStorage();
  first.writeStoredToken("fixture");
  const reloaded = await reloadStorage();
  vi.spyOn(Storage.prototype, "getItem").mockReturnValueOnce(null);
  expect(reloaded.readStoredToken()).toBe("fixture");
});
