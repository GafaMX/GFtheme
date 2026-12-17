import { afterEach, describe, expect, it, vi } from "vitest";

afterEach(() => {
  window.sessionStorage.clear();
  vi.resetModules();
});

describe("reservateClaims: un solo /reservate por attempt_id", () => {
  it("el primero se queda con el registro; el segundo no", async () => {
    const { claimReservate, isReservateClaimed } = await import("./reservateClaims");
    expect(isReservateClaimed("fitspin", "a-1")).toBe(false);
    expect(claimReservate("fitspin", "a-1")).toBe(true);
    expect(claimReservate("fitspin", "a-1")).toBe(false);
    expect(claimReservate("fitspin", "a-1", "enrollment")).toBe(true);
  });

  it("persiste en sessionStorage por marca: una recarga (módulo nuevo) lo sigue viendo", async () => {
    const first = await import("./reservateClaims");
    first.claimReservate("fitspin", "a-2");
    expect(JSON.parse(window.sessionStorage.getItem("gafa-sdk:reservate-claims:fitspin") ?? "[]")).toEqual(["a-2|purchase"]);
    vi.resetModules();
    const reloaded = await import("./reservateClaims");
    expect(reloaded.claimReservate("fitspin", "a-2")).toBe(false);
    expect(reloaded.claimReservate("fitspin-cancun", "a-2")).toBe(true);
  });

  it("sin sessionStorage usa la memoria del módulo", async () => {
    const { claimReservate } = await import("./reservateClaims");
    const spy = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("blocked"); });
    try {
      expect(claimReservate("fitspin", "a-3")).toBe(true);
      expect(claimReservate("fitspin", "a-3")).toBe(false);
    } finally {
      spy.mockRestore();
    }
  });
});
