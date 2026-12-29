import { afterEach, expect, it, vi } from "vitest";
import { createHttpGafaClient, readCanCancelRenewal, readRenewalStatus } from "./httpGafaClient";
import { clearStoredToken, writeStoredToken } from "./tokenStorage";

afterEach(() => {
  clearStoredToken();
  vi.unstubAllGlobals();
});

async function list(rows: unknown[]) {
  writeStoredToken("fixture");
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ data: rows, current_page: 1, last_page: 1 })));
  const client = createHttpGafaClient({ apiBaseUrl: "https://example.test", companyId: 219 });
  return client.listUserMemberships("insight-studio");
}

it("mapea renewal_status y can_cancel_renewal conservando marca, auto_renews, next_payment y card", async () => {
  const [row] = await list([
    {
      id: 9,
      membership: { name: "Membresía mensual" },
      expiration_date: "2027-01-16T05:59:59.000000Z",
      auto_renews: true,
      next_payment: { date: "2027-01-16", amount: 1299, currency: "MXN" },
      card: { brand: "visa", last4: "4242" },
      renewal_status: "active",
      can_cancel_renewal: true,
    },
  ]);
  expect(row).toEqual(
    expect.objectContaining({
      id: 9,
      brandSlug: "insight-studio",
      autoRenews: true,
      expiresAt: "2027-01-16T05:59:59.000000Z",
      nextPayment: { date: "2027-01-16", amount: 1299, currency: "MXN" },
      card: { brand: "visa", last4: "4242" },
      renewalStatus: "active",
      canCancelRenewal: true,
    }),
  );
});

it("renovación ya cancelada: cancelled, can_cancel_renewal false, auto_renews false, next_payment null", async () => {
  const [row] = await list([
    {
      id: 9,
      membership: { name: "Membresía mensual" },
      expiration_date: "2027-01-16T05:59:59.000000Z",
      auto_renews: false,
      next_payment: null,
      renewal_status: "cancelled",
      can_cancel_renewal: false,
    },
  ]);
  expect(row.renewalStatus).toBe("cancelled");
  expect(row.canCancelRenewal).toBe(false);
  expect(row.autoRenews).toBe(false);
  expect(row.nextPayment).toBeUndefined();
});

it("sin los campos nuevos quedan undefined (backend anterior)", async () => {
  const [row] = await list([{ id: 3, membership: { name: "Mes" }, auto_renews: true }]);
  expect(row.renewalStatus).toBeUndefined();
  expect(row.canCancelRenewal).toBeUndefined();
  expect(row.brandSlug).toBe("insight-studio");
});

it("valida estrictamente renewal_status y parsea can_cancel_renewal de forma segura", () => {
  expect(readRenewalStatus("active")).toBe("active");
  expect(readRenewalStatus("cancelled")).toBe("cancelled");
  expect(readRenewalStatus("none")).toBe("none");
  expect(readRenewalStatus("unknown")).toBe("unknown");
  expect(readRenewalStatus("ACTIVE")).toBe("active");
  expect(readRenewalStatus("paused")).toBeUndefined();
  expect(readRenewalStatus(1)).toBeUndefined();
  expect(readRenewalStatus(null)).toBeUndefined();
  expect(readRenewalStatus(undefined)).toBeUndefined();

  expect(readCanCancelRenewal(true)).toBe(true);
  expect(readCanCancelRenewal(1)).toBe(true);
  expect(readCanCancelRenewal("1")).toBe(true);
  expect(readCanCancelRenewal(false)).toBe(false);
  expect(readCanCancelRenewal(0)).toBe(false);
  expect(readCanCancelRenewal("false")).toBe(false);
  expect(readCanCancelRenewal(undefined)).toBeUndefined();
  expect(readCanCancelRenewal(null)).toBeUndefined();
  expect(readCanCancelRenewal("yes")).toBeUndefined();
});

it("cancelMembershipRenewal hace POST .../cancel-renewal con body {} y parsea el 200 idempotente", async () => {
  writeStoredToken("fixture");
  const fetchMock = vi.fn(async () =>
    Response.json({
      renewal_status: "cancelled",
      can_cancel_renewal: false,
      auto_renews: false,
      next_payment: null,
      expiration_date: "2027-01-15",
    }),
  );
  vi.stubGlobal("fetch", fetchMock);
  const client = createHttpGafaClient({ apiBaseUrl: "https://example.test", companyId: 219 });
  const result = await client.cancelMembershipRenewal!({ brandSlug: "insight-studio", membershipId: 9 });
  expect(result).toEqual({
    renewalStatus: "cancelled",
    canCancelRenewal: false,
    autoRenews: false,
    nextPayment: null,
    expirationDate: "2027-01-15",
  });
  const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
  expect(url).toBe("https://example.test/api/me/brand/insight-studio/memberships/9/cancel-renewal");
  expect(init.method).toBe("POST");
  expect((init.headers as Record<string, string>).Authorization).toBe("Bearer fixture");
  expect(String(init.body)).toBe("");
});

it("cancelMembershipRenewal acepta la respuesta envuelta en data", async () => {
  writeStoredToken("fixture");
  vi.stubGlobal(
    "fetch",
    vi.fn(async () =>
      Response.json({ data: { renewal_status: "cancelled", can_cancel_renewal: false, auto_renews: false, next_payment: null, expiration_date: "2027-01-15" } }),
    ),
  );
  const client = createHttpGafaClient({ apiBaseUrl: "https://example.test", companyId: 219 });
  const result = await client.cancelMembershipRenewal!({ brandSlug: "insight-studio", membershipId: 9 });
  expect(result.renewalStatus).toBe("cancelled");
  expect(result.expirationDate).toBe("2027-01-15");
});

it("cancelMembershipRenewal propaga el message del backend en 409", async () => {
  writeStoredToken("fixture");
  vi.stubGlobal(
    "fetch",
    vi.fn(async () =>
      Response.json({ message: "Esta membresía no tiene una renovación automática activa." }, { status: 409 }),
    ),
  );
  const client = createHttpGafaClient({ apiBaseUrl: "https://example.test", companyId: 219 });
  await expect(
    client.cancelMembershipRenewal!({ brandSlug: "insight-studio", membershipId: 9 }),
  ).rejects.toThrow("Esta membresía no tiene una renovación automática activa.");
});
