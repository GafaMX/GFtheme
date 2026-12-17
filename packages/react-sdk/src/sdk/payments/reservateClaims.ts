/**
 * gafa.fit /reservate NO es idempotente con el mismo payment_data: cada llamada
 * puede dar créditos otra vez. Un intento de cobro (attempt_id) solo puede
 * registrarse UNA vez, sin importar qué camino lo pida (callback de éxito de
 * GafaPay o recuperación tras "charged"), ni si el checkout se vuelve a montar o
 * la pestaña se recarga. Memoria del módulo + sessionStorage por marca.
 */

const STORAGE_PREFIX = "gafa-sdk:reservate-claims:";
const MAX_STORED = 50;
const memory = new Set<string>();

function storageKey(brandSlug: string): string {
  return STORAGE_PREFIX + brandSlug;
}

function readStored(brandSlug: string): string[] {
  try {
    const raw = window.sessionStorage.getItem(storageKey(brandSlug));
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === "string") : [];
  } catch {
    return [];
  }
}

function claimId(brandSlug: string, attemptId: string, part: string): string {
  return brandSlug + "|" + attemptId + "|" + part;
}

export function isReservateClaimed(brandSlug: string, attemptId: string, part = "purchase"): boolean {
  const id = attemptId + "|" + part;
  return memory.has(claimId(brandSlug, attemptId, part)) || readStored(brandSlug).includes(id);
}

/** true si este llamado se quedó con el registro; false si ya lo había reclamado alguien. */
export function claimReservate(brandSlug: string, attemptId: string, part = "purchase"): boolean {
  if (isReservateClaimed(brandSlug, attemptId, part)) return false;
  memory.add(claimId(brandSlug, attemptId, part));
  try {
    const stored = readStored(brandSlug);
    stored.push(attemptId + "|" + part);
    window.sessionStorage.setItem(storageKey(brandSlug), JSON.stringify(stored.slice(-MAX_STORED)));
  } catch {
    // Sin sessionStorage (modo privado, iframe bloqueado): queda la memoria del módulo.
  }
  return true;
}

/** Solo tests: olvida la memoria del módulo (simula una recarga de la pestaña). */
export function forgetReservateClaimsInMemory(): void {
  memory.clear();
}
