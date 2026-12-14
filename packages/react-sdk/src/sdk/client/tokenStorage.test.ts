import { afterEach, expect, it, vi } from "vitest";
import { createHttpGafaClient } from "./httpGafaClient";
import { clearStoredToken, readStoredToken, writeStoredToken } from "./tokenStorage";

const key = "gafafitSDKAutorization";
const client = () => createHttpGafaClient({
  apiBaseUrl: "https://buq.partners", companyId: 1, publicClientId: "demo", clientSecret: "demo",
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  clearStoredToken();
});

it.each(["null", "SecurityError"])("keeps sending the token after a transient %s", async (failure) => {
  writeStoredToken("signed-in");
  if (failure === "SecurityError") expect(readStoredToken()).toBe("signed-in");
  const fetchMock = vi.fn(async (_url: string, _init: RequestInit) => Response.json({ data: [] }));
  vi.stubGlobal("fetch", fetchMock);
  const reads = vi.spyOn(Storage.prototype, "getItem");
  if (failure === "null") reads.mockReturnValueOnce(null);
  else reads.mockImplementationOnce(() => { throw new DOMException("Blocked by WebView", "SecurityError"); });

  await client().listBrands();
  expect(new Headers(fetchMock.mock.calls[0][1].headers).get("Authorization")).toBe("Bearer signed-in");
  expect(localStorage.getItem(key)).toBeTruthy();
});

it("writes the empty logout marker when removeItem is silently dropped", async () => {
  writeStoredToken("signed-in");
  const remove = vi.spyOn(Storage.prototype, "removeItem").mockImplementation(() => undefined);

  await expect(client().logout()).resolves.toBeUndefined();
  expect(remove).toHaveBeenCalledWith(key);
  expect(localStorage.getItem(key)).toBe("");
  expect(readStoredToken()).toBeNull();
});

it.each(["SecurityError", "discarded"])("uses the new login if setItem fails: %s", async (failure) => {
  if (failure === "SecurityError") writeStoredToken("old");
  const oldValue = localStorage.getItem(key);
  const write = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
    if (failure === "SecurityError") throw new DOMException("Blocked by WebView", "SecurityError");
  });
  const fetchMock = vi.fn(async (url: string, _init: RequestInit) =>
    url.endsWith("/oauth/token") ? Response.json({ access_token: "new" }) : Response.json({ data: [] }));
  vi.stubGlobal("fetch", fetchMock);

  const http = client();
  await expect(http.login({ email: "test@example.test", password: "fixture" }))
    .resolves.toEqual({ access_token: "new" });
  expect(localStorage.getItem(key)).toBe(oldValue);
  await http.listBrands();
  expect(new Headers(fetchMock.mock.lastCall?.[1].headers).get("Authorization")).toBe("Bearer new");

  write.mockRestore();
  writeStoredToken("persisted");
  expect(readStoredToken()).toBe("persisted");
  localStorage.removeItem(key);
  expect(readStoredToken()).toBeNull();
});

it.each(["logout", "401"])("keeps this page signed out after %s when storage discards both mutations", async (action) => {
  writeStoredToken("old");
  const persisted = localStorage.getItem(key);
  vi.spyOn(Storage.prototype, "removeItem").mockImplementation(() => undefined);
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => undefined);
  const http = client();
  if (action === "logout") {
    await http.logout();
  } else {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(null, { status: 401 })));
    expect(await http.getProfile()).toBeNull();
  }

  expect(localStorage.getItem(key)).toBe(persisted);
  expect(readStoredToken()).toBeNull();
  const fetchMock = vi.fn(async (_url: string, _init: RequestInit) => Response.json({ data: [] }));
  vi.stubGlobal("fetch", fetchMock);
  await http.listBrands();
  expect(new Headers(fetchMock.mock.lastCall?.[1].headers).has("Authorization")).toBe(false);

  vi.restoreAllMocks();
  writeStoredToken("new");
  expect(readStoredToken()).toBe("new");
});

it("picks up a different token written by another tab after a quota-limited logout", async () => {
  writeStoredToken("old");
  const remove = vi.spyOn(Storage.prototype, "removeItem").mockImplementation(() => undefined);
  const write = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
    throw new DOMException("Quota exceeded", "QuotaExceededError");
  });

  await client().logout();
  expect(readStoredToken()).toBeNull();
  remove.mockRestore();
  write.mockRestore();

  // The second module shares localStorage, with its own in-memory state.
  vi.resetModules();
  const otherTab = await import("./tokenStorage");
  otherTab.writeStoredToken("old");
  expect(readStoredToken()).toBeNull();
  otherTab.writeStoredToken("new");
  expect(readStoredToken()).toBe("new");
  localStorage.removeItem(key);
  expect(readStoredToken()).toBeNull();
});
