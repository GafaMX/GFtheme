import { afterEach, expect, it, vi } from "vitest";
import { createHttpGafaClient } from "./httpGafaClient";
import { clearStoredToken, writeStoredToken } from "./tokenStorage";

afterEach(() => {
  clearStoredToken();
  vi.unstubAllGlobals();
});

it("lee auto_renews y la marca de cada membresía", async () => {
  writeStoredToken("fixture");
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ data: [
    { id: 1, memberships_id: 5, membership: { name: "Ilimitada" }, expiration_date: "2027-01-02", auto_renews: 1 },
    { id: 2, memberships_id: 6, membership: { name: "Mes" }, expiration_date: "2027-01-02" },
  ], current_page: 1, last_page: 1 })));
  const client = createHttpGafaClient({ apiBaseUrl: "https://example.test", companyId: 80 });
  const rows = await client.listUserMemberships("fitspin");
  expect(rows).toEqual([
    expect.objectContaining({ id: 1, brandSlug: "fitspin", autoRenews: true }),
    expect.objectContaining({ id: 2, brandSlug: "fitspin", autoRenews: false }),
  ]);
});

it("cambia la tarjeta con el token del socio: card-change y card-change/confirm", async () => {
  writeStoredToken("fixture");
  const fetchMock = vi.fn(async (input: string) =>
    input.endsWith("/confirm")
      ? Response.json({ card: { brand: "visa", last4: "4242" } })
      : Response.json({ data: { publishable_key: "pk_test_x", stripe_account: "acct_1", client_secret: "seti_1_secret_y", setup_intent_id: "seti_1" } }),
  );
  vi.stubGlobal("fetch", fetchMock);
  const client = createHttpGafaClient({ apiBaseUrl: "https://example.test", companyId: 80 });

  const form = await client.startMembershipCardChange!({ brandSlug: "fitspin", membershipId: 9 });
  expect(form).toEqual({ publishableKey: "pk_test_x", stripeAccount: "acct_1", clientSecret: "seti_1_secret_y", setupIntentId: "seti_1" });
  expect(fetchMock).toHaveBeenLastCalledWith(
    "https://example.test/api/me/brand/fitspin/memberships/9/card-change",
    expect.objectContaining({ method: "POST", headers: expect.objectContaining({ Authorization: "Bearer fixture" }) }),
  );

  const done = await client.confirmMembershipCardChange!({ brandSlug: "fitspin", membershipId: 9, setupIntentId: "seti_1" });
  expect(done).toEqual({ cardBrand: "visa", last4: "4242" });
  const [url, init] = fetchMock.mock.calls.at(-1) as unknown as [string, RequestInit];
  expect(url).toBe("https://example.test/api/me/brand/fitspin/memberships/9/card-change/confirm");
  expect(String(init.body)).toBe("setup_intent_id=seti_1");
});

it("rechaza una respuesta sin SetupIntent", async () => {
  writeStoredToken("fixture");
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ publishable_key: "pk_test_x", client_secret: "x" })));
  const client = createHttpGafaClient({ apiBaseUrl: "https://example.test", companyId: 80 });
  await expect(client.startMembershipCardChange!({ brandSlug: "fitspin", membershipId: 9 })).rejects.toThrow();
});

it("acepta last4 numérico al confirmar el cambio de tarjeta", async () => {
  writeStoredToken("fixture");
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ card: { brand: "mastercard", last4: 4242 } })));
  const client = createHttpGafaClient({ apiBaseUrl: "https://example.test", companyId: 80 });

  const done = await client.confirmMembershipCardChange!({
    brandSlug: "fitspin",
    membershipId: 9,
    setupIntentId: "seti_1",
  });
  expect(done).toEqual({ cardBrand: "mastercard", last4: "4242" });
});
