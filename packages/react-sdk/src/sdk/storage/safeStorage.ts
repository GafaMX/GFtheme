type StorageKind = "local" | "session";

type MemoryEntry = {
  value: string | null;
  pending: boolean;
};

const memory = {
  local: new Map<string, MemoryEntry>(),
  session: new Map<string, MemoryEntry>(),
};

function browserStorage(kind: StorageKind): Storage | null | undefined {
  if (typeof window === "undefined") return null;
  return kind === "local" ? window.localStorage : window.sessionStorage;
}

export const safeStorage = {
  getItem(kind: StorageKind, key: string): string | null {
    const fallback = memory[kind].get(key);
    // A failed write or removal still wins over an older browser value.
    if (fallback?.pending) return fallback.value;
    try {
      const storage = browserStorage(kind);
      if (storage) {
        const value = storage.getItem(key) ?? null;
        if (value === null) memory[kind].delete(key);
        else memory[kind].set(key, { value, pending: false });
        return value;
      }
    } catch {
      // A browser can throw even when accessing the storage object itself.
    }
    return fallback?.value ?? null;
  },

  /** Returns whether the value was persisted to browser storage. */
  setItem(kind: StorageKind, key: string, value: string): boolean {
    try {
      const storage = browserStorage(kind);
      if (storage) {
        storage.setItem(key, value);
        memory[kind].set(key, { value, pending: false });
        return true;
      }
    } catch {
      // Keep the current value for this page.
    }
    memory[kind].set(key, { value, pending: true });
    return false;
  },

  removeItem(kind: StorageKind, key: string): void {
    try {
      const storage = browserStorage(kind);
      if (storage) {
        storage.removeItem(key);
        memory[kind].delete(key);
        return;
      }
    } catch {
      // Mask any older browser value for this page.
    }
    memory[kind].set(key, { value: null, pending: true });
  },

  isAvailable(kind: StorageKind): boolean {
    try {
      const storage = browserStorage(kind);
      if (!storage) return false;
      const key = `gafa-sdk:storage-probe:${Math.random().toString(36).slice(2)}`;
      storage.setItem(key, "1");
      try {
        return storage.getItem(key) === "1";
      } finally {
        storage.removeItem(key);
      }
    } catch {
      return false;
    }
  },
};
