import { afterEach, expect, it, vi } from "vitest";
import { createHttpGafaClient } from "./httpGafaClient";
import { clearStoredToken, readStoredToken, writeStoredToken } from "./tokenStorage";

const key = "gafafitSDKAutorization";
const client = () => createHttpGafaClient({ apiBaseUrl: "https://buq.partners", companyId: 1 });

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
