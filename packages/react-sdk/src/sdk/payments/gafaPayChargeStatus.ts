/**
 * Saber si un intento de cobro con tarjeta (Stripe vía GafaPay) se cobró.
 *
 * GafaPayFront arma y manda el cobro él mismo (no hay prop para campos extra).
 * Su fetch es `isomorphic-unfetch`, que guarda `window.fetch` al evaluarse el
 * bundle; por eso el envoltorio se instala ANTES de cargar frontpay. Mientras
 * hay un intento armado, agrega `attempt_id` al cuerpo JSON de las rutas de
 * cobro y guarda la URL base y el Authorization de esa petición: la consulta
 * de estado usa el mismo prefijo y la misma autenticación de marca.
 *
 * Contrato con GafaPay (GAFApay PR #180, 16 dic 2026): nombres en GAFAPAY_CHARGE_STATUS.
 * - GET /api/stripe.chargestatus?attempt_id=<uuid> con el Bearer del cobro. 200 con el
 *   objeto en la raíz. NUNCA se manda brand: GafaPay toma la marca del token (un brand
 *   que no coincide, p. ej. el slug, da ERROR-12 403).
 * - La consulta no usa credentials (GafaPay no manda Access-Control-Allow-Credentials).
 * - ERROR-10 (422), ERROR-12 (403), ERROR-01 (405) y ERROR-02 (404) = sin endpoint
 *   utilizable: se vuelve al camino del historial. 429 = esperar y volver a preguntar.
 * - ERROR-13 (409) en un COBRO: GafaPay no pudo seguir con ese attempt_id y no halló orden
 *   que recuperar. Hay que consultar chargestatus con el MISMO attempt_id y nunca reintentar
 *   con otro (el attempt_id es la Idempotency-Key de Stripe). Mientras el intento no tenga
 *   respuesta final queda "sin resolver" y un clic nuevo en Pagar reusa su id.
 */

export const GAFAPAY_CHARGE_STATUS = {
  /** Rutas de cobro (POST {base}/api/<ruta>) que reciben el id del intento. */
  chargeRoutes: [
    "stripe.processpayment",
    "stripe.processpaymentwithshipping",
    "stripe.process.clientpaymentbycard",
    "stripe.process.clientpaymentwithshippingbycard",
  ],
  /** Campo del cuerpo del cobro y parámetro de la consulta. */
  attemptField: "attempt_id",
  /** GET {base}/api/<statusRoute>?attempt_id=<uuid> (sin brand: sale del token). */
  statusRoute: "stripe.chargestatus",
  /** Mismo valor que GAFA_PAY_API_URL dentro de GafaPayFront; se usa si no se capturó la base del cobro. */
  defaultApiUrl: "https://gafapay-api.azurewebsites.net",
} as const;

/**
 * ~30 s de consulta mientras GafaPay responde "processing", 429 o falla la red. Mutable para tests.
 * El límite de GafaPay es 60 req/min por grupo; a 3 s son 20/min (10 consultas en 27 s) y tras un
 * 429 la espera se duplica (o respeta Retry-After) sin pasar de intervalMs × attempts en total.
 */
export const CHARGE_STATUS_POLL = { intervalMs: 3_000, attempts: 10 };
const RATE_LIMIT_MAX_WAIT_MS = 15_000;

export type ChargeAttempt = {
  id: string;
  amount: number;
  /** El cobro salió con este id (lo vio el envoltorio de fetch). */
  sent: boolean;
  apiBase?: string;
  authorization?: string;
  /** GafaPay respondió 409 (ERROR-13) al cobro: solo chargestatus decide. */
  conflict?: boolean;
};

export type ChargeStatus = {
  status: "charged" | "not_charged" | "processing";
  chargeId: string | null;
  orderRegistered: boolean;
  /** $order->generateToken(): el mismo valor que el message del éxito de GafaPay (payment_data de /reservate). */
  orderToken: string | null;
};

export type ChargeStatusOutcome =
  /** orderToken null = cobrado pero GafaPay no dio el token dentro del tiempo de consulta. */
  | { kind: "charged"; chargeId: string | null; orderRegistered: boolean; orderToken: string | null }
  | { kind: "not_charged" }
  /** Sin endpoint (404/405/501), sin datos para preguntar o sin respuesta final: se usa el camino del historial. */
  | { kind: "unknown"; reason: "unsupported" | "not-sent" | "exhausted" };

export function newAttemptId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  return hex.slice(0, 8) + "-" + hex.slice(8, 12) + "-" + hex.slice(12, 16) + "-" + hex.slice(16, 20) + "-" + hex.slice(20);
}

let armed: ChargeAttempt | null = null;
/** Intento con error ambiguo y sin respuesta final de GafaPay: no se acuña otro id para el mismo cobro. */
let unresolved: ChargeAttempt | null = null;

/**
 * Un clic en Pagar = un intento nuevo. Un reenvío automático del MISMO cobro
 * (mismo monto) conserva el id: Stripe lo usa como Idempotency-Key y rechaza
 * una llave repetida con otro monto, así que con otro monto el id es nuevo.
 */
export function armChargeAttempt(input: { amount: number; resend?: ChargeAttempt | null }): ChargeAttempt {
  // Un intento sin resolver del mismo monto se reusa: GafaPay devuelve su orden si se cobró,
  // o ERROR-13 (consultar estado); nunca un segundo cargo.
  const previous = input.resend ?? unresolved;
  const attempt: ChargeAttempt =
    previous && Math.abs(previous.amount - input.amount) < 0.005
      ? previous
      : { id: newAttemptId(), amount: input.amount, sent: false };
  armed = attempt;
  return attempt;
}

export function disarmChargeAttempt(attempt?: ChargeAttempt | null): void {
  if (!attempt || armed === attempt) armed = null;
}

export function armedChargeAttempt(): ChargeAttempt | null {
  return armed;
}

/** Error ambiguo después de mandar el cobro: hasta tener respuesta final, Pagar reusa este id. */
export function markChargeUnresolved(attempt: ChargeAttempt): void {
  if (attempt.sent) unresolved = attempt;
}

/** Respuesta final (cobrado, no cobrado o compra confirmada). Sin argumento limpia cualquiera. */
export function resolveChargeAttempt(attempt?: ChargeAttempt | null): void {
  if (!attempt || unresolved === attempt) unresolved = null;
}

export function isChargeUnresolved(attempt?: ChargeAttempt | null): boolean {
  return Boolean(attempt) && unresolved === attempt;
}

/**
 * GafaPay pidió consultar el estado del intento (ERROR-13 / HTTP 409), sin importar cómo lo
 * entregue GafaPayFront: el status que vio el envoltorio de fetch o el código en el mensaje.
 */
export function chargeNeedsStatusCheck(message?: string | null, attempt?: ChargeAttempt | null): boolean {
  if (attempt?.conflict) return true;
  const text = String(message ?? "");
  return /\bERROR-13\b/i.test(text) || /\b(?:HTTP|status|c[oó]digo|code)\s*:?\s*409\b/i.test(text);
}

const CHARGE_URL = new RegExp(
  "^(.*)/api/(" + GAFAPAY_CHARGE_STATUS.chargeRoutes.map((route) => route.replace(/\./g, "\\.")).join("|") + ")/?(?:[?#].*)?$",
  "i",
);

function headerValue(headers: unknown, name: string): string | undefined {
  if (!headers) return undefined;
  if (typeof Headers !== "undefined" && headers instanceof Headers) return headers.get(name) ?? undefined;
  if (Array.isArray(headers)) {
    const hit = headers.find((pair) => String(pair?.[0]).toLowerCase() === name.toLowerCase());
    return hit ? String(hit[1]) : undefined;
  }
  if (typeof headers === "object") {
    for (const [key, value] of Object.entries(headers as Record<string, unknown>)) {
      if (key.toLowerCase() === name.toLowerCase() && value != null) return String(value);
    }
  }
  return undefined;
}

/** Devuelve el init con attempt_id agregado si la petición es un cobro y hay intento armado. */
export function tagChargeRequest(url: string, init?: RequestInit): RequestInit | undefined {
  return tagChargeRequestFor(url, init).init;
}

function tagChargeRequestFor(url: string, init?: RequestInit): { init: RequestInit | undefined; attempt?: ChargeAttempt } {
  const attempt = armed;
  if (!attempt) return { init };
  const match = CHARGE_URL.exec(url);
  if (!match) return { init };
  if (String(init?.method ?? "GET").toUpperCase() !== "POST" || typeof init?.body !== "string") return { init };
  let body: unknown;
  try {
    body = JSON.parse(init.body);
  } catch {
    return { init };
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) return { init };
  attempt.sent = true;
  attempt.apiBase = match[1];
  attempt.authorization = headerValue(init.headers, "Authorization") ?? attempt.authorization;
  return {
    init: { ...init, body: JSON.stringify({ ...(body as Record<string, unknown>), [GAFAPAY_CHARGE_STATUS.attemptField]: attempt.id }) },
    attempt,
  };
}

let installed = false;

/** Envuelve window.fetch una sola vez. Llamar antes de cargar GafaPayFront. */
export function installChargeAttemptFetch(): void {
  if (installed || typeof window === "undefined" || typeof window.fetch !== "function") return;
  installed = true;
  const original = window.fetch.bind(window);
  window.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
    let tagged: ReturnType<typeof tagChargeRequestFor>;
    try {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      tagged = tagChargeRequestFor(url, init);
    } catch {
      return original(input, init);
    }
    const request = original(input, tagged.init);
    const attempt = tagged.attempt;
    if (!attempt) return request;
    // ERROR-13 llega como 409; GafaPayFront solo pasa el texto, así que el status se anota aquí.
    return request.then((response) => {
      if (response?.status === 409) attempt.conflict = true;
      return response;
    });
  }) as typeof window.fetch;
}

/** Solo tests. */
export function resetChargeAttemptState(): void {
  armed = null;
  unresolved = null;
  installed = false;
}

export function chargeStatusUrl(attempt: ChargeAttempt): string {
  const base = (attempt.apiBase || GAFAPAY_CHARGE_STATUS.defaultApiUrl).replace(/\/+$/, "");
  const params = new URLSearchParams({ [GAFAPAY_CHARGE_STATUS.attemptField]: attempt.id });
  return base + "/api/" + GAFAPAY_CHARGE_STATUS.statusRoute + "?" + params.toString();
}

class UnsupportedStatus extends Error {}
class RateLimited extends Error {
  constructor(readonly retryAfterMs: number) {
    super("charge-status 429");
  }
}

/** Una consulta. Lanza UnsupportedStatus si no hay endpoint; cualquier otro throw es transitorio. */
export async function fetchChargeStatus(attempt: ChargeAttempt, fetcher: typeof fetch = fetch): Promise<ChargeStatus> {
  const headers: Record<string, string> = { Accept: "application/json" };
  if (attempt.authorization) headers.Authorization = attempt.authorization;
  // Sin credentials: la respuesta CORS de GafaPay no trae Allow-Credentials.
  const response = await fetcher(chargeStatusUrl(attempt), { method: "GET", headers, credentials: "omit" });
  if (response.status === 429) {
    const seconds = Number(response.headers?.get?.("Retry-After"));
    throw new RateLimited(Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : 0);
  }
  // 400/401/403/404/405/422/501: ERROR-01/02/10/12 o sin endpoint. Lo decide el historial.
  if ([400, 401, 403, 404, 405, 422, 501].includes(response.status)) throw new UnsupportedStatus(String(response.status));
  if (!response.ok) throw new Error("charge-status " + response.status);
  let data: unknown;
  try {
    data = await response.json();
  } catch {
    throw new UnsupportedStatus("not-json");
  }
  // Raíz (contrato final); también se acepta envuelto en { data } por si GafaPay lo cambia.
  const raw = (data && typeof data === "object" && "data" in (data as object) && !("status" in (data as object))
    ? (data as { data: unknown }).data
    : data) as Record<string, unknown> | null;
  const status = raw?.status;
  if (status !== "charged" && status !== "not_charged" && status !== "processing") throw new UnsupportedStatus("shape");
  return {
    status,
    chargeId: typeof raw?.charge_id === "string" && raw.charge_id ? raw.charge_id : null,
    orderRegistered: raw?.order_registered === true,
    orderToken: typeof raw?.order_token === "string" && raw.order_token ? raw.order_token : null,
  };
}

/**
 * Consulta hasta tener respuesta final ("processing", 429 o red caída = esperar y volver a
 * preguntar). "charged" sin order_token también se vuelve a preguntar dentro del mismo tiempo;
 * si no llega, se devuelve "charged" con orderToken null.
 */
export async function pollChargeStatus(
  attempt: ChargeAttempt,
  options: { fetcher?: typeof fetch; poll?: { intervalMs: number; attempts: number } } = {},
): Promise<ChargeStatusOutcome> {
  if (!attempt.sent) return { kind: "unknown", reason: "not-sent" };
  const poll = options.poll ?? CHARGE_STATUS_POLL;
  const fetcher = options.fetcher ?? ((input: RequestInfo | URL, init?: RequestInit) => window.fetch(input, init));
  const budgetMs = poll.attempts * poll.intervalMs;
  let waitedMs = 0;
  let delayMs = poll.intervalMs;
  let chargedWithoutToken: Extract<ChargeStatusOutcome, { kind: "charged" }> | null = null;
  for (let round = 0; round < poll.attempts; round += 1) {
    if (round > 0) {
      waitedMs += delayMs;
      if (waitedMs > budgetMs) break;
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
    delayMs = poll.intervalMs;
    try {
      const result = await fetchChargeStatus(attempt, fetcher);
      if (result.status === "charged") {
        const outcome = {
          kind: "charged" as const,
          chargeId: result.chargeId,
          orderRegistered: result.orderRegistered,
          orderToken: result.orderToken,
        };
        if (outcome.orderToken) return outcome;
        chargedWithoutToken = outcome;
        continue;
      }
      if (result.status === "not_charged") return { kind: "not_charged" };
    } catch (error) {
      if (error instanceof UnsupportedStatus) return chargedWithoutToken ?? { kind: "unknown", reason: "unsupported" };
      if (error instanceof RateLimited) {
        delayMs = Math.min(Math.max(poll.intervalMs * 2, error.retryAfterMs), Math.max(poll.intervalMs * 2, RATE_LIMIT_MAX_WAIT_MS));
      }
    }
  }
  return chargedWithoutToken ?? { kind: "unknown", reason: "exhausted" };
}
