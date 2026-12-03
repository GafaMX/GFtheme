type StorageKind = "local" | "session";
type MemoryEntry = { value: string | null; pending: boolean };

const memory: Record<StorageKind, Map<string, MemoryEntry>> = {
  local: new Map(),
  session: new Map(),
};

// Access the Window getter only inside callers' try blocks.
function browserStorage(kind: StorageKind): Storage | null | undefined {
  return kind === "local" ? window.localStorage : window.sessionStorage;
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
        const value = storage.getItem(key);
        if (value == null) memory[kind].delete(key);
        else memory[kind].set(key, { value, pending: false });
        return value ?? null;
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
        if (storage.getItem(key) == null) {
          memory[kind].delete(key);
          return;
        }
      }
    } catch {
      // Mask a stale native value after a failed removal (e.g. logout).
    }
    memory[kind].set(key, { value: null, pending: true });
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
