import { describe, expect, it } from "vitest";
import { formatChargeAmount, formatNextChargeDate, membershipBillingCopy, membershipBillingView } from "./membershipBilling";

const next = { date: "2027-01-02", amount: 1299, currency: "MXN" };

describe("membershipBillingView", () => {
  it("sin datos no hay bloque", () => {
    expect(membershipBillingView(undefined, undefined, "es")).toBeNull();
  });

  it("próximo cobro completo + tarjeta", () => {
    const view = membershipBillingView(next, { brand: "visa", last4: "4242" }, "es");
    expect(view?.nextCharge?.date).toBe("2 de enero de 2027");
    expect(view?.nextCharge?.amount.replace(/\s/g, " ")).toBe("MXN 1,299.00");
    expect(view?.card).toBe("Visa •••• 4242");
  });

  it("cada parte sale sola, y solo completa", () => {
    expect(membershipBillingView(undefined, { brand: "visa", last4: "4242" }, "es")).toEqual({
      nextCharge: null,
      card: "Visa •••• 4242",
    });
    expect(membershipBillingView(next, undefined, "es")?.card).toBeNull();
    expect(membershipBillingView({ ...next, currency: "XX" }, undefined, "es")).toBeNull();
    expect(membershipBillingView({ ...next, date: "no es fecha" }, undefined, "es")).toBeNull();
  });

  it("la tarjeta sin marca muestra solo los últimos 4", () => {
    expect(membershipBillingView(undefined, { last4: "0005" }, "es")?.card).toBe("•••• 0005");
  });
});

describe("formato por idioma", () => {
  it("fecha larga en ES / EN / FR, sin correrse de día", () => {
    expect(formatNextChargeDate("2027-01-02", "es")).toBe("2 de enero de 2027");
    expect(formatNextChargeDate("2027-01-02", "en")).toBe("January 2, 2027");
    expect(formatNextChargeDate("2027-01-02", "fr")).toBe("2 janvier 2027");
    expect(formatNextChargeDate("2027-03-05 00:00:00", "es")).toBe("5 de marzo de 2027");
    expect(formatNextChargeDate("basura", "es")).toBeNull();
  });

  it("monto con código de moneda", () => {
    expect(formatChargeAmount(1299, "MXN", "en")?.replace(/\s/g, " ")).toBe("MXN 1,299.00");
    expect(formatChargeAmount(1299, "MXN", "fr")?.replace(/\s/g, " ")).toMatch(/1\s?299,00\sMXN|MXN 1\s?299,00/);
    expect(formatChargeAmount(10, "no", "es")).toBeNull();
  });

  it("textos en ES / EN / FR", () => {
    expect(membershipBillingCopy.es).toEqual({ nextCharge: "Próximo cobro", card: "Tarjeta" });
    expect(membershipBillingCopy.en.nextCharge).toBe("Next charge");
    expect(membershipBillingCopy.fr.nextCharge).toBe("Prochain prélèvement");
  });
});
