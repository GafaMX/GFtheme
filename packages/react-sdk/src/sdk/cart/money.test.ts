import { describe, expect, it } from "vitest";
import { parseGafaSdkConfig } from "../config";
import { resolveSdkLocale } from "../locale";
import { formatCatalogAmount, formatMoney, prefixForCurrencyCode, resolveMoneyCurrency } from "./money";

describe("resolveMoneyCurrency", () => {
  it("GTQ y Q no salen como dólar", () => {
    expect(resolveMoneyCurrency("GTQ")).toEqual({ prefix: "Q", suffix: "GTQ", code: "GTQ" });
    expect(resolveMoneyCurrency("Q")).toEqual({ prefix: "Q", suffix: "GTQ", code: "GTQ" });
    expect(resolveMoneyCurrency({ prefijo: "Q", sufijo: "GTQ", code3: "GTQ" })).toEqual({
      prefix: "Q",
      suffix: "GTQ",
      code: "GTQ",
    });
  });

  it("EUR usa €", () => {
    expect(resolveMoneyCurrency("EUR")).toEqual({ prefix: "€", suffix: "EUR", code: "EUR" });
    expect(prefixForCurrencyCode("eur")).toBe("€");
  });

  it("una moneda ambigua conserva el símbolo sin adjudicarle un código", () => {
    expect(resolveMoneyCurrency({ prefijo: "$" })).toEqual({ prefix: "$", suffix: "", code: "" });
    expect(resolveMoneyCurrency({ prefijo: "Q" })?.code).toBe("GTQ");
  });

  it("MXN sigue en $", () => {
    expect(resolveMoneyCurrency("MXN")?.prefix).toBe("$");
  });
});

describe("formatCatalogAmount", () => {
  it("125 GTQ es Q125, no $125", () => {
    expect(formatCatalogAmount(125, "GTQ")).toBe("Q125");
    expect(formatCatalogAmount(450, { prefijo: "Q", code3: "GTQ" })).toBe("Q450");
  });

  it("EUR no usa $ y el símbolo va al final", () => {
    expect(formatCatalogAmount(40, "EUR")).toBe("40€");
    expect(formatCatalogAmount(85, { prefijo: "€", sufijo: "EUR", code3: "EUR" })).toBe("85€");
  });

  it("utiliza el formato regional configurado por el estudio", () => {
    expect(formatCatalogAmount(85.5, "EUR", "es-ES")).toBe("85,50€");
    expect(formatCatalogAmount(85.5, "GTQ", "es-GT")).toBe("Q85.50");
  });

  it("sin moneda no inventa GTQ: $ como último recurso", () => {
    expect(formatCatalogAmount(330, undefined)).toBe("$330");
  });
});

describe("formatMoney", () => {
  it("usa agrupación y decimales de México para el español por defecto", () => {
    expect(formatMoney(1343.5, "$", "", "MXN", resolveSdkLocale("es"))).toBe("$1,343.50");
    expect(formatMoney(1343.5, "$", "", "MXN")).toBe("$1,343.50");
    expect(parseGafaSdkConfig({ companyId: 80 }).locale).toBe("es-MX");
  });

  it("respeta el locale regional explícito y usa el idioma como respaldo", () => {
    expect(parseGafaSdkConfig({ companyId: 80, language: "es", locale: "es-GT" }).locale).toBe("es-GT");
    expect(parseGafaSdkConfig({ companyId: 80, language: "fr", locale: "fr-CA" }).locale).toBe("fr-CA");
    expect(resolveSdkLocale("invalid_locale", "es")).toBe("es-MX");
  });

  it("el total del carrito puede ir sin sufijo ISO", () => {
    expect(formatMoney(575, "Q", "")).toBe("Q575");
    expect(formatMoney(575, "Q", "GTQ")).toBe("Q575 GTQ");
  });

  it("euros: 85€, no €85", () => {
    expect(formatMoney(85, "€", "")).toBe("85€");
    expect(formatMoney(85, "€", "EUR")).toBe("85€ EUR");
    expect(formatMoney(70, "$", "", "EUR")).toBe("70€");
  });
});
