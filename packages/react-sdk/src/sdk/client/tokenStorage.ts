import CryptoJS from "crypto-js";

const STORAGE_KEY = "gafafitSDKAutorization";
// Misma key hardcodeada que usa el SDK legacy (gafa.fit/resources/assets/js/sdk/GafaFitRequests.js).
// No es proteccion real (la key vive en el bundle publico) -- se replica solo para que el
// token sea legible por widgets legacy y por el WebView de buq-app en la misma pagina/sesion.
const ENCRYPTION_KEY = "z9kFLKUk@5SF8FD*J*Lz";

let activeStorageKey = STORAGE_KEY;
let syncLegacy = true;

function hostOf(apiBaseUrl: string): string | null {
  try {
    return new URL(apiBaseUrl, "https://buq.partners").hostname.toLowerCase();
  } catch {
    return null;
  }
}

function isProductionHost(host: string | null): boolean {
  if (!host) return true;
  return (
    host === "buq.partners" ||
    host.endsWith(".buq.partners") ||
    host === "gafa.fit" ||
    host.endsWith(".gafa.fit")
  );
}

/**
 * Staging/dev no deben pisar el token de produccion en el mismo dominio
 * (una pagina de prueba en hybrix.mx contra buq.com.mx no puede desloguear
 * al socio de la home).
 */
export function configureTokenStorage(apiBaseUrl?: string): void {
  const host = apiBaseUrl ? hostOf(apiBaseUrl) : null;
  const production = isProductionHost(host);
  activeStorageKey = production || !host ? STORAGE_KEY : `${STORAGE_KEY}::${host}`;
  syncLegacy = production;
}

// The legacy widget checks whether the stored string is truthy.
const LOGGED_OUT = "";
const OLD_LOGOUT = "gafa-sdk:removed:v1";
const REVISION_SUFFIX = "::revision";

type Session = { raw: string | null; token: string | null; revision: number; pending: boolean };
const sessions = new Map<string, Session>();

function readAuthValue(storage: Storage, key: string): string | null {
  return storage.getItem(key) ?? storage.getItem(key);
}

function revisionNumber(value: string): number {
  const revision = Number(value);
  return Number.isSafeInteger(revision) && revision > 0 ? revision : 0;
}

function revisionEntry(storage: Storage | null, key: string): string {
  return storage?.getItem(key + REVISION_SUFFIX) ?? "";
}

function storedRevision(storage: Storage, key: string, raw: string): number {
  // The legacy key keeps its ciphertext or an empty logout marker. The fingerprint binds the
  // revision to that exact write without keeping a second copy of the token.
  const [revision, fingerprint] = revisionEntry(storage, key).split(":");
  return fingerprint === CryptoJS.SHA256(raw).toString() ? revisionNumber(revision) : 0;
}

function synchronize(key: string, event?: StorageEvent): Session | undefined {
  const current = sessions.get(key);
  try {
    const storage = window.localStorage;
    if (!storage || (event && event.storageArea !== storage)) return current;
    const raw = readAuthValue(storage, key);
    if (raw === null) {
      // A missing read alone is ambiguous. A matching deletion event or clear()
      // confirms it, including deletions from older SDK versions.
      if (event?.newValue === null && !current?.pending &&
          (event.key === null || (current && event.oldValue === current.raw))) {
        const cleared = { raw: null, token: null, revision: current?.revision ?? 0, pending: false };
        sessions.set(key, cleared);
        return cleared;
      }
      return current;
    }
    if (current?.raw === raw) return current;

    const revision = storedRevision(storage, key, raw);
    if (current && ((revision > 0 && revision <= current.revision) ||
        (current.pending && revision <= current.revision))) return current;

    let token: string | null = null;
    if (raw !== LOGGED_OUT && raw !== OLD_LOGOUT) {
      token = CryptoJS.AES.decrypt(raw, ENCRYPTION_KEY).toString(CryptoJS.enc.Utf8) || null;
      if (!token) return current;
    }
    const next = { raw, token, revision: Math.max(revision, current?.revision ?? 0), pending: false };
    sessions.set(key, next);
    return next;
  } catch {
    return current;
  }
}

export function readStoredToken(): string | null {
  return typeof window === "undefined" ? null : synchronize(activeStorageKey)?.token ?? null;
}

function updateSession(token: string | null, expectedToken?: string): boolean | Promise<boolean> {
  if (typeof window === "undefined") return false;
  const key = activeStorageKey;
  const legacy = syncLegacy;

  function commit(): boolean {
    const previous = synchronize(key);
    if (expectedToken !== undefined && previous?.token !== expectedToken) return true;
    let lastRevision = previous?.revision ?? 0;
    try {
      const [stored] = revisionEntry(window.localStorage, key).split(":");
      lastRevision = Math.max(lastRevision, revisionNumber(stored));
    } catch {
      // Storage may be unavailable even when a session is cached.
    }
    const revision = Math.max(Date.now(), lastRevision + 1);
    const raw = token === null ? LOGGED_OUT : CryptoJS.AES.encrypt(token, ENCRYPTION_KEY).toString();
    // The legacy methods can write or remove this key. Do that first so the
    // verified SDK state is always the final write under the auth lock.
    if (legacy) syncLegacySdkToken(token);
    let persisted = false;
    try {
      const storage = window.localStorage;
      storage.setItem(key, raw);
      persisted = readAuthValue(storage, key) === raw;
      if (persisted) {
        storage.setItem(key + REVISION_SUFFIX, revision + ":" + CryptoJS.SHA256(raw).toString());
      }
    } catch {
      // Blocked storage leaves the new state in this document only.
    }
    sessions.set(key, { raw, token, revision, pending: !persisted });
    notifyAuthChanged();
    return persisted;
  }

  const locks = window.navigator.locks;
  if (!locks) return commit();
  // Auth mutations share one exclusive lock per origin and token namespace.
  // If the browser denies Web Locks, the single-key state write still works.
  let started = false;
  return locks.request(key, () => {
    started = true;
    return commit();
  }).catch((error: unknown) => {
    if (started) throw error;
    return commit();
  });
}

export function writeStoredToken(token: string): boolean | Promise<boolean> {
  return updateSession(token);
}

export function clearStoredToken(expectedToken?: string): boolean | Promise<boolean> {
  return updateSession(null, expectedToken);
}

/**
 * El SDK legacy (window.GafaFitSDK) lee el token de localStorage UNA sola vez al
 * cargar y lo cachea en memoria: si el login pasa despues (nuestro caso), su
 * isAuthentified() sigue en false y el checkout dice "necesitas iniciar sesion".
 * setAutorization()/logout() actualizan ese cache interno.
 */
function syncLegacySdkToken(token: string | null): void {
  if (typeof window === "undefined") return;
  const legacy = window.GafaFitSDK as
    | { setAutorization?: (token: string) => void; logout?: () => void }
    | undefined;
  if (!legacy) return;

  try {
    if (token) legacy.setAutorization?.(token);
    else legacy.logout?.();
  } catch {
    // El fallo del SDK legacy no debe romper el flujo propio.
  }
}

// Cada widget se monta en su propio React root, asi que no comparten estado por contexto:
// el login del AuthWidget se avisa al ProfileWidget por un evento de ventana.
const AUTH_CHANGED_EVENT = "gafa-sdk:auth-changed";

function notifyAuthChanged(): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new Event(AUTH_CHANGED_EVENT));
}

export function subscribeToAuthChanges(listener: () => void): () => void {
  if (typeof window === "undefined") return () => undefined;

  window.addEventListener(AUTH_CHANGED_EVENT, listener);
  function onStorage(event: StorageEvent) {
    if (event.key !== null && event.key !== activeStorageKey &&
        event.key !== activeStorageKey + REVISION_SUFFIX) return;
    synchronize(activeStorageKey, event);
    listener();
  }
  window.addEventListener("storage", onStorage);

  return () => {
    window.removeEventListener(AUTH_CHANGED_EVENT, listener);
    window.removeEventListener("storage", onStorage);
  };
}
