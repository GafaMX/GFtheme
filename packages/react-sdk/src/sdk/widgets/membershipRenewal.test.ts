import { describe, expect, it } from "vitest";
import {
  canShowCancelRenewal,
  cancelRenewalErrorMessage,
  fillRenewalCopy,
  formatMembershipExpirationDate,
  membershipExpirationDay,
  membershipRenewalCopy,
} from "./membershipRenewal";

describe("fecha de vencimiento sin corrimiento de día", () => {
  it("Carbon ISO-8601 UTC del GET y fecha calendario del POST dan el mismo día", () => {
    expect(membershipExpirationDay("2027-01-16T05:59:59.000000Z")).toEqual({ year: 2027, month: 1, day: 15 });
    expect(membershipExpirationDay("2027-01-15")).toEqual({ year: 2027, month: 1, day: 15 });
    expect(formatMembershipExpirationDate("2027-01-16T05:59:59.000000Z", "es")).toBe("15 de enero de 2027");
    expect(formatMembershipExpirationDate("2027-01-15", "es")).toBe("15 de enero de 2027");
  });

  it("acepta hora de pared sin zona y offsets", () => {
    expect(formatMembershipExpirationDate("2027-01-15 23:59:59", "es")).toBe("15 de enero de 2027");
    expect(formatMembershipExpirationDate("2027-01-15T23:59:59-06:00", "es")).toBe("15 de enero de 2027");
  });

  it("no depende de la zona horaria del navegador", () => {
    const previous = process.env.TZ;
    try {
      for (const tz of ["UTC", "Europe/Paris", "Asia/Tokyo", "America/Los_Angeles", "Pacific/Kiritimati"]) {
        process.env.TZ = tz;
        expect(formatMembershipExpirationDate("2027-01-16T05:59:59.000000Z", "es"), tz).toBe("15 de enero de 2027");
        expect(formatMembershipExpirationDate("2027-01-15", "es"), tz).toBe("15 de enero de 2027");
      }
    } finally {
      process.env.TZ = previous;
    }
  });

  it("traduce el mes", () => {
    expect(formatMembershipExpirationDate("2027-01-15", "en")).toBe("January 15, 2027");
    expect(formatMembershipExpirationDate("2027-01-16T05:59:59.000000Z", "fr")).toBe("15 janvier 2027");
  });

  it("sin fecha o inválida devuelve null", () => {
    expect(formatMembershipExpirationDate(undefined, "es")).toBeNull();
    expect(formatMembershipExpirationDate("", "es")).toBeNull();
    expect(formatMembershipExpirationDate("no-es-fecha", "es")).toBeNull();
  });
});

describe("textos ES / EN / FR", () => {
  it("usa los textos exactos en español", () => {
    const es = membershipRenewalCopy.es;
    expect(es.cancel).toBe("Cancelar renovación automática");
    expect(fillRenewalCopy(es.body, { name: "Mensual", date: "15 de enero de 2027" })).toBe(
      "Tu membresía Mensual seguirá activa hasta el 15 de enero de 2027. Después ya no se hará ningún cobro. Esta acción no genera reembolso.",
    );
    expect(es.confirm).toBe("Sí, cancelar renovación");
    expect(es.keep).toBe("Mantener renovación");
    expect(fillRenewalCopy(es.cancelled, { date: "15 de enero de 2027" })).toBe(
      "Renovación cancelada · activa hasta 15 de enero de 2027",
    );
  });

  it("tiene EN y FR", () => {
    expect(membershipRenewalCopy.en.cancel).toBe("Cancel auto-renewal");
    expect(membershipRenewalCopy.fr.cancel).toBe("Annuler le renouvellement automatique");
    for (const lang of ["en", "fr"] as const) {
      for (const value of Object.values(membershipRenewalCopy[lang])) expect(value.length).toBeGreaterThan(0);
    }
  });
});

describe("visibilidad del botón", () => {
  it("solo con canCancelRenewal true y renewalStatus active, cliente y marca", () => {
    expect(canShowCancelRenewal({ brandSlug: "insight", renewalStatus: "active", canCancelRenewal: true }, true)).toBe(true);
    expect(canShowCancelRenewal({ brandSlug: "insight", renewalStatus: "active", canCancelRenewal: true }, false)).toBe(false);
    expect(canShowCancelRenewal({ renewalStatus: "active", canCancelRenewal: true }, true)).toBe(false);
    expect(canShowCancelRenewal({ brandSlug: "insight" }, true)).toBe(false);
    expect(canShowCancelRenewal({ brandSlug: "insight", renewalStatus: "cancelled", canCancelRenewal: false }, true)).toBe(false);
    expect(canShowCancelRenewal({ brandSlug: "insight", renewalStatus: "none", canCancelRenewal: false }, true)).toBe(false);
    expect(canShowCancelRenewal({ brandSlug: "insight", renewalStatus: "unknown", canCancelRenewal: false }, true)).toBe(false);
    expect(canShowCancelRenewal({ brandSlug: "insight", renewalStatus: "active", canCancelRenewal: false }, true)).toBe(false);
  });
});

describe("errores", () => {
  it("muestra el message del backend y el genérico traducido si no hay", () => {
    expect(cancelRenewalErrorMessage(new Error("Esta membresía no tiene una renovación automática activa."), "es")).toBe(
      "Esta membresía no tiene una renovación automática activa.",
    );
    expect(cancelRenewalErrorMessage(new Error("No pudimos completar la solicitud. Inténtalo de nuevo."), "en")).toBe(
      membershipRenewalCopy.en.error,
    );
    expect(cancelRenewalErrorMessage(undefined, "fr")).toBe(membershipRenewalCopy.fr.error);
  });
});
