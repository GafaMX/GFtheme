import { afterEach, expect, it, vi } from "vitest";
import { safeStorage } from "./safeStorage";

afterEach(() => {
  vi.restoreAllMocks();
  safeStorage.removeItem("local", "test-key");
  safeStorage.removeItem("session", "test-key");
});

it("keeps local and session fallbacks separate when storage is unavailable", () => {
  vi.spyOn(window, "localStorage", "get").mockReturnValue(null as unknown as Storage);
  vi.spyOn(window, "sessionStorage", "get").mockImplementation(() => {
    throw new DOMException("The operation is insecure", "SecurityError");
  });

  expect(safeStorage.isAvailable("local")).toBe(false);
  expect(safeStorage.isAvailable("session")).toBe(false);
  safeStorage.setItem("local", "test-key", "local value");
  safeStorage.setItem("session", "test-key", "session value");
  expect(safeStorage.getItem("local", "test-key")).toBe("local value");
  expect(safeStorage.getItem("session", "test-key")).toBe("session value");

  safeStorage.removeItem("local", "test-key");
  expect(safeStorage.getItem("local", "test-key")).toBeNull();
  expect(safeStorage.getItem("session", "test-key")).toBe("session value");
});

it("uses a newer fallback value when native writes fail but reads still succeed", () => {
  safeStorage.setItem("local", "test-key", "older value");
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
    throw new DOMException("Storage is full", "QuotaExceededError");
  });

  expect(safeStorage.isAvailable("local")).toBe(false);
  expect(safeStorage.setItem("local", "test-key", "newer value")).toBe(false);
  expect(safeStorage.getItem("local", "test-key")).toBe("newer value");
});

it("keeps writes in memory when a storage object silently drops them", () => {
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => undefined);
  expect(safeStorage.isAvailable("session")).toBe(false);
  expect(safeStorage.setItem("session", "test-key", "page value")).toBe(false);
  expect(safeStorage.getItem("session", "test-key")).toBe("page value");
});

it("does not bring back a cleared value after native removal fails", () => {
  safeStorage.setItem("local", "test-key", "older value");
  vi.spyOn(Storage.prototype, "removeItem").mockImplementation(() => {
    throw new DOMException("The operation is insecure", "SecurityError");
  });

  safeStorage.removeItem("local", "test-key");
  vi.restoreAllMocks();
  expect(safeStorage.getItem("local", "test-key")).toBeNull();
});

it("masks a stale value when storage silently drops the removal", () => {
  localStorage.setItem("test-key", "older value");
  vi.spyOn(Storage.prototype, "removeItem").mockImplementation(() => undefined);

  safeStorage.removeItem("local", "test-key");
  expect(localStorage.getItem("test-key")).toBe("older value");
  expect(safeStorage.getItem("local", "test-key")).toBeNull();
});

it("checks native reads, writes and removes without leaving a probe key", () => {
  const storage = window.sessionStorage;
  const originalLength = storage.length;
  expect(safeStorage.isAvailable("session")).toBe(true);
  expect(storage.length).toBe(originalLength);
});
