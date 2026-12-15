import { afterEach, expect, it, vi } from "vitest";
import { createHttpGafaClient, readMembershipCard, readNextPayment } from "./httpGafaClient";
import { clearStoredToken, writeStoredToken } from "./tokenStorage";

afterEach(() => {
  clearStoredToken();
  vi.unstubAllGlobals();
});

async function list(rows: unknown[]) {
  writeStoredToken("fixture");
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ data: rows, current_page: 1, last_page: 1 })));
  const client = createHttpGafaClient({ apiBaseUrl: "https://example.test", companyId: 80 });
  return client.listUserMemberships("fitspin");
}

it("mapea next_payment y card de GET /me/brand/{brand}/memberships", async () => {
  const [row] = await list([
    {
      id: 1,
      membership: { name: "Ilimitada" },
      expiration_date: "2027-01-02",
      auto_renews: true,
      next_payment: { date: "2027-01-02", amount: "1299.00", currency: "mxn" },
      card: { brand: "visa", last4: "4242" },
    },
  ]);
  expect(row.nextPayment).toEqual({ date: "2027-01-02", amount: 1299, currency: "MXN" });
  expect(row.card).toEqual({ brand: "visa", last4: "4242" });
});

it("sin los campos nuevos no hay nextPayment ni card, y expiration_date no los sustituye", async () => {
  const [row] = await list([{ id: 2, membership: { name: "Mes" }, expiration_date: "2027-01-02", auto_renews: true }]);
  expect(row.nextPayment).toBeUndefined();
  expect(row.card).toBeUndefined();
  expect(row.expiresAt).toBe("2027-01-02");
});

it("descarta datos incompletos o inválidos", () => {
  expect(readNextPayment({ date: "2027-01-02", currency: "MXN" })).toBeUndefined();
  expect(readNextPayment({ date: "2027-01-02", amount: 10 })).toBeUndefined();
  expect(readNextPayment({ date: "2027-01-02", amount: "abc", currency: "MXN" })).toBeUndefined();
  expect(readNextPayment({ date: "2027-01-02", amount: -1, currency: "MXN" })).toBeUndefined();
  expect(readNextPayment({ date: "2027-01-02", amount: 10, currency: "PESOS" })).toBeUndefined();
  expect(readNextPayment(null)).toBeUndefined();
  expect(readMembershipCard({ brand: "visa" })).toBeUndefined();
  expect(readMembershipCard({ brand: "visa", last4: "12" })).toBeUndefined();
  expect(readMembershipCard({ last4: 4242 })).toEqual({ brand: undefined, last4: "4242" });
  expect(readMembershipCard(null)).toBeUndefined();
});
