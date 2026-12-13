import type { Meeting } from "../client/types";
import type { DateRange } from "./calendarRange";

/**
 * El calendario pide los horarios de TODAS las sedes de la ventana publicada
 * (`calendar_days`) para saber que sedes y dias tienen clases ("horizonte"), y
 * ademas pedia la ventana visible y la siguiente por separado: tres requests a
 * `/meetings` por carga, dos de ellos con datos que el primero ya trajo.
 *
 * Si la ventana ya esta contenida en lo que trajo el horizonte, se reutiliza.
 */

/** Ventana (en los mismos parametros `start`/`end` del API) que se pidio por sede. */
export type HorizonWindows = Record<number, DateRange>;

/**
 * Solo se reutiliza un horizonte "recien llegado". Pasado este tiempo (o si ya
 * hubo una carga/invalidacion) se vuelve a pedir al API: los cupos cambian.
 */
export const HORIZON_SEED_MAX_AGE_MS = 60_000;

/**
 * Devuelve las clases de `locationIds` dentro de `fetchRange` tomadas del
 * horizonte, o `null` si no se puede garantizar que el horizonte las cubre
 * (hay que pedirlas al API como siempre).
 *
 * El filtro por dia es inclusivo en ambos extremos: nunca descarta una clase que
 * el API habria devuelto para esa ventana, a lo sumo deja pasar un dia de margen
 * (la ventana del calendario ya trae un dia extra por la zona horaria).
 */
export function meetingsFromHorizon({
  horizonMeetings,
  windows,
  locationIds,
  fetchRange,
  dayOf,
}: {
  horizonMeetings: Meeting[];
  windows: HorizonWindows | undefined;
  locationIds: Array<string | number>;
  fetchRange: DateRange;
  dayOf: (meeting: Meeting) => string | null;
}): Meeting[] | null {
  if (!windows || locationIds.length === 0) return null;

  const wanted = new Set<number>();
  for (const raw of locationIds) {
    const id = Number(raw);
    const window = windows[id];
    if (!Number.isFinite(id) || !window) return null;
    if (window.from > fetchRange.from || window.to < fetchRange.to) return null;
    wanted.add(id);
  }

  return horizonMeetings.filter((meeting) => {
    const locationId = meeting.location?.id;
    if (locationId == null || !wanted.has(Number(locationId))) return false;
    const day = dayOf(meeting);
    return day != null && day >= fetchRange.from && day <= fetchRange.to;
  });
}
