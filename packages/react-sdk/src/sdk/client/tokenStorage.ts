import CryptoJS from "crypto-js";

const STORAGE_KEY = "gafafitSDKAutorization";
// Misma key hardcodeada que usa el SDK legacy (gafa.fit/resources/assets/js/sdk/GafaFitRequests.js).
// No es proteccion real (la key vive en el bundle publico) -- se replica solo para que el
// token sea legible por widgets legacy y por el WebView de buq-app en la misma pagina/sesion.
const ENCRYPTION_KEY = "z9kFLKUk@5SF8FD*J*Lz";

let activeStorageKey = STORAGE_KEY;
let syncLegacy = true;
const memory = new Map<string, string>();
const memoryOnly = new Set<string>();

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

export function readStoredToken(): string | null {
  if (typeof window === "undefined") return null;
  const key = activeStorageKey;
  if (memoryOnly.has(key)) return memory.get(key) ?? null;
  let encrypted: string | null;
  try {
    const storage = window.localStorage;
    if (!storage) return memory.get(key) ?? null;
    encrypted = storage.getItem(key) ?? storage.getItem(key);
  } catch {
    return memory.get(key) ?? null;
  }

  memory.delete(key);
  if (!encrypted || encrypted === "gafa-sdk:removed:v1") return null;
  try {
    const token = CryptoJS.AES.decrypt(encrypted, ENCRYPTION_KEY).toString(CryptoJS.enc.Utf8);
    if (token) memory.set(key, token);
    return token || null;
  } catch {
    return null;
  }
}

export function writeStoredToken(token: string): void {
  if (typeof window === "undefined") return;
  const key = activeStorageKey;
  memory.set(key, token);
  memoryOnly.add(key);
  try {
    const encrypted = CryptoJS.AES.encrypt(token, ENCRYPTION_KEY).toString();
    const storage = window.localStorage;
    storage?.setItem(key, encrypted);
    if (storage?.getItem(key) === encrypted) memoryOnly.delete(key);
  } catch {
    // Keep using the new token in this page until a write persists.
  }
  if (syncLegacy) syncLegacySdkToken(token);
  notifyAuthChanged();
}

export function clearStoredToken(): void {
  if (typeof window === "undefined") return;
  memory.delete(activeStorageKey);
  if (syncLegacy) syncLegacySdkToken(null);
  try {
    const storage = window.localStorage;
    if (storage) {
      try {
        storage.removeItem(activeStorageKey);
      } catch {
        // The WebView may still allow overwriting the key.
      }
      const remaining = storage.getItem(activeStorageKey) ?? storage.getItem(activeStorageKey);
      if (remaining) storage.setItem(activeStorageKey, "");
    }
  } catch {
    // The session can only be cleared in memory while storage is unavailable.
  }
  notifyAuthChanged();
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

  return () => {
    window.removeEventListener(AUTH_CHANGED_EVENT, listener);
  };
}
