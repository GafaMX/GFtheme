import { describe, expect, it } from "vitest";
import type { Meeting } from "./types";
import {
  availabilityFromCapacity,
  meetingCapacity,
  isSoldOut,
  offersWaitlist,
  readWaitlistAvailable,
  fullClassAction,
  showsWaitlistPill,
} from "./meetingAvailability";

function meeting(overrides: Partial<Meeting> = {}): Meeting {
  return {
    id: 1,
    name: "CIKLE",
    startsAt: "2026-08-24T18:45:00",
    ...overrides,
  };
}

describe("isSoldOut", () => {
  it("0 lugares libres es lleno", () => {
    expect(isSoldOut(meeting({ available: 0, capacity: 13 }))).toBe(true);
  });

  it("availability waitlist o available como string también es lleno", () => {
    expect(isSoldOut(meeting({ availability: "waitlist" }))).toBe(true);
    expect(isSoldOut(meeting({ available: "0" as unknown as number, capacity: 13 }))).toBe(true);
  });

  it("con cupo libre no está lleno", () => {
    expect(isSoldOut(meeting({ available: 3, capacity: 13 }))).toBe(false);
  });
});

describe("offersWaitlist", () => {
  it("sin elegibilidad explícita una clase llena no ofrece waitlist", () => {
    for (const waitlistAvailable of [undefined, false]) {
      const full = meeting({ available: 0, waitlistAvailable, availability: "waitlist" });
      expect(offersWaitlist(full)).toBe(false);
      expect(showsWaitlistPill(full)).toBe(false);
    }
  });

  it("acepta elegibilidad explícita y el opt-in por marca", () => {
    expect(offersWaitlist(meeting({ available: 0, waitlistAvailable: true }))).toBe(true);
    expect(offersWaitlist(meeting({ available: 0, legacyWaitlist: true }))).toBe(true);
    expect(offersWaitlist(meeting({ available: 0, brandSlug: "masvoltio", waitlistAvailable: false }))).toBe(true);
    expect(offersWaitlist(meeting({ available: 0, brandSlug: "masvoltio", legacyWaitlist: false }))).toBe(false);
  });

  it("no ofrece waitlist en clases pasadas ni ya reservadas", () => {
    expect(offersWaitlist(meeting({ available: 0, passed: true }))).toBe(false);
    expect(offersWaitlist(meeting({ available: 0, isReserved: true }))).toBe(false);
  });
});

describe("meetingCapacity", () => {
  it("lee el cupo explícito y el de los adaptadores con cantidades anidadas", () => {
    expect(meetingCapacity(meeting({ available: 40, capacity: 40 }))).toEqual({ available: 40, capacity: 40 });
    expect(meetingCapacity(meeting({ availability: { capacity: 40, reserved: 3 } }))).toEqual({ available: 37, capacity: 40 });
  });
});

describe("readWaitlistAvailable", () => {
  it("lee is_valid_for_waitlist del template y del listado", () => {
    expect(readWaitlistAvailable({ is_valid_for_waitlist: true })).toBe(true);
    expect(readWaitlistAvailable({ waitlist_available: 0 })).toBe(false);
    expect(readWaitlistAvailable({ maps_id: 3 })).toBeUndefined();
  });
});

describe("availabilityFromCapacity", () => {
  it("mapea 0 disponibles a waitlist aunque el listado mande false", () => {
    expect(availabilityFromCapacity({ available: 0 })).toBe("sold-out");
    expect(availabilityFromCapacity({ available: 0, waitlistAvailable: false })).toBe("sold-out");
    expect(availabilityFromCapacity({ available: 5 })).toBe("available");
  });
});

describe("fullClassAction", () => {
  const ready = { soldOut: true, contextReady: true };

  it("con waitlist y crédito: unirse ahora (el servidor descuenta)", () => {
    expect(fullClassAction({ ...ready, waitlistEnabled: true, hasPaymentOption: true })).toBe("join-waitlist");
  });

  it("con waitlist y sin crédito: hay que comprar, luego el reservate te mete a la lista", () => {
    expect(fullClassAction({ ...ready, waitlistEnabled: true, hasPaymentOption: false })).toBe("buy-to-waitlist");
  });

  it("estudio sin waitlist: clase llena, no se ofrece lista", () => {
    expect(fullClassAction({ ...ready, waitlistEnabled: false, hasPaymentOption: true })).toBe("full");
    expect(fullClassAction({ ...ready, waitlistEnabled: false, hasPaymentOption: false })).toBe("full");
  });

  it("sin contexto todavía no decide", () => {
    expect(
      fullClassAction({ soldOut: true, waitlistEnabled: true, hasPaymentOption: true, contextReady: false }),
    ).toBe("none");
  });
});
