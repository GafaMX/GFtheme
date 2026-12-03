import { describe, expect, it } from "vitest";
import { adjustStoreCredit, maxStoreCredit, minimumCardCharge, parseStoreCredit, splitEnrollmentStoreCredit } from "./storeCredit";

describe("minimum card charge for store credit", () => {
  it.each([
    ["MXN", 10],
    ["USD", 0.50],
    ["EUR", 0.50],
    ["GBP", 0.30],
    ["GTQ", 0.50],
  ])("uses the minimum for %s", (currency, minimum) => {
    expect(minimumCardCharge(currency)).toBe(minimum);
  });

  it("uses a studio override in the studio's currency", () => {
    expect(minimumCardCharge("EUR", 1.25)).toBe(1.25);
    expect(minimumCardCharge("EUR", 0)).toBe(0);
    expect(minimumCardCharge("EUR", -1)).toBe(0.50);
  });

  it.each([
    [19.81, 20, 0.50, 19.50],
    [19.50, 20, 0.50, 19.50],
    [20, 20, 0.50, 20],
    [0.10, 0.20, 0.50, 0],
    [265.50, 275.25, 10, 265.25],
  ])("adjusts %s toward %s with a minimum of %s", (credit, total, minimum, applied) => {
    expect(adjustStoreCredit(credit, total, minimum)).toBe(applied);
  });

  it("does not round a fractional-cent balance up to an unavailable cent", () => {
    expect(maxStoreCredit(300.005, 500)).toBe(300);
    expect(maxStoreCredit(12.34, 11.25)).toBe(11.25);
  });
});

describe("allocating credit to separate enrollment and membership purchases", () => {
  it.each([
    [25, 85, 30, 10, { membership: 5, enrollment: 20 }],
    [110, 85, 30, 10, { membership: 75, enrollment: 30 }],
    [115, 85, 30, 10, { membership: 85, enrollment: 30 }],
    [4, 85, 5, 10, { membership: 0, enrollment: 0 }],
    [7, 85, 5, 10, { membership: 2, enrollment: 5 }],
    [6, 5, 5, 10, { membership: 0, enrollment: 0 }],
  ])("allocates %s against membership %s and enrollment %s with minimum %s", (requested, membership, enrollment, minimum, split) => {
    expect(splitEnrollmentStoreCredit(requested, membership, enrollment, minimum)).toEqual(split);
  });
});

describe("store credit input", () => {
  it.each([
    ["es-MX", "0.500", 0.5, "0.50"],
    ["es-ES", "0.500", undefined, undefined],
    ["en-US", "0.500", 0.5, "0.50"],
    ["fr-FR", "0.500", undefined, undefined],
    ["es-MX", "1.500", 1.5, "1.50"],
    ["es-ES", "1.500", 1500, undefined],
    ["en-US", "1.500", 1.5, "1.50"],
    ["fr-FR", "1.500", undefined, undefined],
    ["es-ES", "1.500.000", 1500000, undefined],
    ["en-US", "1.500.000", undefined, undefined],
    ["es-MX", "1,500.50", 1500.5, undefined],
    ["en-US", "1,500.50", 1500.5, undefined],
    ["es-ES", "1,500.50", undefined, undefined],
    ["es-ES", "1.500,50", 1500.5, undefined],
    ["es-MX", "1.500,50", undefined, undefined],
    ["fr-FR", "1\u202f500,50", 1500.5, undefined],
    ["fr-FR", "1 500,50", 1500.5, undefined],
    ["ar-EG", "١٬٥٠٠٫٥٠", 1500.5, undefined],
    ["es-ES", "0.500.000", undefined, undefined],
    ["en-US", "0,500", undefined, undefined],
    ["en-US", "1,50,000", undefined, undefined],
    ["en-US", "1,500.509", undefined, undefined],
    ["en-US", "1.509", undefined, undefined],
    ["es-ES", ",5", 0.5, undefined],
    ["en-US", ".", undefined, undefined],
    ["en-US", "0", 0, undefined],
    ["en-US", "", undefined, undefined],
    ["en-US", "-2", undefined, undefined],
    ["en-US", "text", undefined, undefined],
  ])("resolves %s input %j as %s", (locale, input, amount, display) => {
    const formatter = new Intl.NumberFormat(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    expect(parseStoreCredit(input, formatter)).toEqual(amount === undefined ? undefined : { amount, display });
  });
});
