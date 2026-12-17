type StorageKind = "local" | "session";
const TOMBSTONE = "gafa-sdk:removed:v1";

type MemoryEntry = { value: string | null; pending: boolean };

const memory: Record<StorageKind, Map<string, MemoryEntry>> = {
  local: new Map(),
  session: new Map(),
};

// Access the Window getter only inside callers' try blocks.
function browserStorage(kind: StorageKind): Storage | null | undefined {
  return kind === "local" ? window.localStorage : window.sessionStorage;
}

if (typeof window !== "undefined") {
  window.addEventListener("storage", ({ key, storageArea }) => {
    if (!storageArea) return;
    for (const kind of ["local", "session"] as const) {
      try {
        if (storageArea !== browserStorage(kind)) continue;
        if (key === null) memory[kind].clear();
        else memory[kind].delete(key);
      } catch {
        // A blocked getter cannot identify this event's storage area.
      }
    }
  });
}

export const safeStorage = {
  getItem(kind: StorageKind, key: string): string | null {
    if (typeof window === "undefined") return null;
    const cached = memory[kind].get(key);
    // A failed write/remove is newer than whatever the browser still has.
    if (cached?.pending) return cached.value;
    try {
      const storage = browserStorage(kind);
      if (storage) {
        let value = storage.getItem(key);
        if (value == null && cached?.value != null) {
          // Some in-app browsers intermittently report a missing key.
          value = storage.getItem(key);
        }
        const current = value === TOMBSTONE ? null : value ?? null;
        if (current === null) memory[kind].delete(key);
        else memory[kind].set(key, { value: current, pending: false });
        return current;
      }
    } catch {
      // The last known value is still usable for this page.
    }
    return cached?.value ?? null;
  },

  /** Returns whether the browser persisted the value. */
  setItem(kind: StorageKind, key: string, value: string): boolean {
    if (typeof window === "undefined") return false;
    let persisted = false;
    try {
      const storage = browserStorage(kind);
      if (storage) {
        storage.setItem(key, value);
        persisted = storage.getItem(key) === value;
      }
    } catch {
      // The in-memory value takes precedence for this page.
    }
    memory[kind].set(key, { value, pending: !persisted });
    return persisted;
  },

  removeItem(kind: StorageKind, key: string): void {
    if (typeof window === "undefined") return;
    try {
      const storage = browserStorage(kind);
      if (storage) {
        storage.removeItem(key);
        if (storage.getItem(key) == null && storage.getItem(key) == null) {
          memory[kind].delete(key);
          return;
        }
      }
    } catch {
      // Some browsers block removal while still allowing writes.
    }

    let persisted = false;
    try {
      const storage = browserStorage(kind);
      if (storage) {
        storage.setItem(key, TOMBSTONE);
        persisted = storage.getItem(key) === TOMBSTONE;
      }
    } catch {
      // Keep the deletion in memory while the browser blocks persistence.
    }
    memory[kind].set(key, { value: null, pending: !persisted });
  },

  /** Exercises native reads and writes without consulting the memory fallback. */
  isAvailable(kind: StorageKind): boolean {
    if (typeof window === "undefined") return false;
    try {
      const storage = browserStorage(kind);
      if (!storage) return false;
      const key = `gafa-sdk:storage-probe:${Math.random().toString(36).slice(2)}`;
      storage.setItem(key, "1");
      try {
        if (storage.getItem(key) !== "1") return false;
      } finally {
        storage.removeItem(key);
      }
      return storage.getItem(key) == null;
    } catch {
      return false;
    }
  },
};
