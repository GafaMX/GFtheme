import { describe, expect, it } from "vitest";
import { adjustStoreCredit, maxStoreCredit, minimumCardCharge, parseStoreCredit } from "./storeCredit";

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

describe("store credit input", () => {
  it.each([
    ["1,234.56", 1234.56],
    ["1.234,56", 1234.56],
    ["1\u202f234,56", 1234.56],
    ["25,01", 25.01],
    ["25.01", 25.01],
    [".5", 0.5],
    ["0", 0],
    ["", undefined],
    ["-2", undefined],
    ["text", undefined],
  ])("reads %j as %s", (input, parsed) => {
    expect(parseStoreCredit(input)).toBe(parsed);
  });
});
