import { afterEach, describe, expect, it, vi } from "vitest";
import { safeStorage } from "./safeStorage";

afterEach(() => {
  vi.restoreAllMocks();
  safeStorage.removeItem("local", "test");
  safeStorage.removeItem("session", "test");
});

describe("safeStorage", () => {
  it("keeps separate maps and can remove values without browser storage", () => {
    vi.spyOn(window, "localStorage", "get").mockReturnValue(null as unknown as Storage);
    vi.spyOn(window, "sessionStorage", "get").mockImplementation(() => {
      throw new DOMException("The operation is insecure", "SecurityError");
    });

    expect(safeStorage.isAvailable("local")).toBe(false);
    expect(safeStorage.isAvailable("session")).toBe(false);
    safeStorage.setItem("local", "test", "local value");
    safeStorage.setItem("session", "test", "session value");
    expect(safeStorage.getItem("local", "test")).toBe("local value");
    expect(safeStorage.getItem("session", "test")).toBe("session value");

    safeStorage.removeItem("local", "test");
    expect(safeStorage.getItem("local", "test")).toBeNull();
    expect(safeStorage.getItem("session", "test")).toBe("session value");
  });

  it("uses memory when a write fails but a read still returns an older value", () => {
    localStorage.setItem("test", "old");
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("The operation is insecure", "SecurityError");
    });

    expect(safeStorage.isAvailable("local")).toBe(false);
    expect(safeStorage.setItem("local", "test", "new")).toBe(false);
    expect(safeStorage.getItem("local", "test")).toBe("new");
    safeStorage.removeItem("local", "test");
    expect(safeStorage.getItem("local", "test")).toBeNull();
  });

  it("masks a persisted value when removal throws", () => {
    localStorage.setItem("test", "old");
    vi.spyOn(Storage.prototype, "removeItem").mockImplementation(() => {
      throw new DOMException("The operation is insecure", "SecurityError");
    });
    safeStorage.removeItem("local", "test");
    expect(safeStorage.getItem("local", "test")).toBeNull();
  });

  it("probes browser storage without leaving a key behind", () => {
    const length = localStorage.length;
    expect(safeStorage.isAvailable("local")).toBe(true);
    expect(localStorage.length).toBe(length);
  });
});
