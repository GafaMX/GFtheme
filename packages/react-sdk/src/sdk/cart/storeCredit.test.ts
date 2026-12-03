import { describe, expect, it } from "vitest";
import { parseStoreCredit, storeCreditNumberFormat } from "./storeCredit";

describe("parseStoreCredit", () => {
  it.each([
    ["es-MX", 1.50, "1.50"],
    ["es-ES", 1500, undefined],
    ["en-US", 1.50, "1.50"],
    ["fr-FR", 1.50, "1,50"],
  ])("respeta el separador de %s y acepta importes pegados", (locale, singleDot, display) => {
    const formatter = storeCreditNumberFormat({ prefix: "", suffix: "", code: "", locale });
    expect(parseStoreCredit("0.500", formatter)).toEqual({ amount: 0.50, display: formatter.format(0.50) });
    expect(parseStoreCredit("1.500", formatter)).toEqual(display ? { amount: singleDot, display } : { amount: singleDot });
    expect(parseStoreCredit("1.500.000", formatter)).toEqual({ amount: 1500000 });
    expect(parseStoreCredit("1,500.50", formatter)).toEqual({ amount: 1500.50 });
    expect(parseStoreCredit("1.500,50", formatter)).toEqual({ amount: 1500.50 });
    expect(parseStoreCredit("1\u202f500,50", formatter)).toEqual({ amount: 1500.50 });
  });

  it.each(["1..500", "1.50.000", "1,5.50", "12 34", "1,500.50.00", "-1", "$25"])("rechaza %j", (value) => {
    expect(parseStoreCredit(value, new Intl.NumberFormat("es-ES"))).toBeUndefined();
  });
});
