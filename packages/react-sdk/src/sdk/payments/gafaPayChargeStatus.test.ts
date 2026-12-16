import { afterEach, describe, expect, it, vi } from "vitest";
import {
  armChargeAttempt,
  chargeNeedsStatusCheck,
  CHARGE_STATUS_POLL,
  chargeStatusUrl,
  disarmChargeAttempt,
  fetchChargeStatus,
  GAFAPAY_CHARGE_STATUS,
  installChargeAttemptFetch,
  isChargeUnresolved,
  markChargeUnresolved,
  pollChargeStatus,
  resetChargeAttemptState,
  resolveChargeAttempt,
  tagChargeRequest,
} from "./gafaPayChargeStatus";

const API = "https://gafapay-api.azurewebsites.net";
const post = (body: unknown) => ({ method: "POST", headers: { Authorization: "Bearer t" }, body: JSON.stringify(body) });
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });

afterEach(() => resetChargeAttemptState());

describe("gafaPayChargeStatus", () => {
  it.each(GAFAPAY_CHARGE_STATUS.chargeRoutes)("agrega attempt_id al cobro %s y guarda base + Authorization", (route) => {
    const attempt = armChargeAttempt({ amount: 1000 });
    const init = tagChargeRequest(API + "/api/" + route, post({ stripeToken: "tok" }));
    expect(JSON.parse(String(init?.body))).toEqual({ stripeToken: "tok", attempt_id: attempt.id });
    expect(attempt).toMatchObject({ sent: true, apiBase: API, authorization: "Bearer t" });
  });

  it("no toca otras rutas, GET, ni nada sin intento armado", () => {
    const init = post({ a: 1 });
    expect(tagChargeRequest(API + "/api/stripe.process.recurringpayment", init)).toBe(init);
    expect(tagChargeRequest(API + "/api/stripe.processpayment", init)).toBe(init);
    const attempt = armChargeAttempt({ amount: 10 });
    expect(tagChargeRequest(API + "/api/stripe.processpayment", { method: "GET" })).toEqual({ method: "GET" });
    disarmChargeAttempt(attempt);
    expect(tagChargeRequest(API + "/api/stripe.processpayment", init)).toBe(init);
  });

  it("reenvío del mismo cobro conserva el id solo con el mismo monto", () => {
    const first = armChargeAttempt({ amount: 1000 });
    expect(armChargeAttempt({ amount: 1000, resend: first }).id).toBe(first.id);
    expect(armChargeAttempt({ amount: 900, resend: first }).id).not.toBe(first.id);
    expect(armChargeAttempt({ amount: 1000 }).id).not.toBe(first.id);
  });

  it("URL de estado: misma base que el cobro y solo attempt_id (nunca brand)", () => {
    const attempt = { id: "abc", amount: 1, sent: true, apiBase: "https://x.test" };
    expect(chargeStatusUrl(attempt)).toBe("https://x.test/api/stripe.chargestatus?attempt_id=abc");
  });

  const sent = () => ({ id: "a-1", amount: 1, sent: true, apiBase: API, authorization: "Bearer t" });
  const fast = { intervalMs: 1, attempts: 4 };

  it("charged / not_charged", async () => {
    const charged = vi.fn(async () => json(200, { status: "charged", charge_id: "ch_1", order_registered: true, order_token: "otok_1" }));
    expect(await pollChargeStatus(sent(), { fetcher: charged as typeof fetch, poll: fast }))
      .toEqual({ kind: "charged", chargeId: "ch_1", orderRegistered: true, orderToken: "otok_1" });
    const notCharged = vi.fn(async () => json(200, { status: "not_charged", charge_id: null, order_registered: false }));
    expect(await pollChargeStatus(sent(), { fetcher: notCharged as typeof fetch, poll: fast })).toEqual({ kind: "not_charged" });
    expect(charged.mock.calls[0][1]).toMatchObject({ method: "GET", headers: { Authorization: "Bearer t" }, credentials: "omit" });
  });

  it("charged sin order_token: vuelve a preguntar dentro del mismo tiempo y usa el token cuando llega", async () => {
    const fetcher = vi.fn()
      .mockResolvedValueOnce(json(200, { status: "charged", charge_id: "ch_5", order_registered: false, order_token: null }))
      .mockResolvedValueOnce(json(200, { status: "charged", charge_id: "ch_5", order_registered: true, order_token: "otok_5" }));
    expect(await pollChargeStatus(sent(), { fetcher, poll: fast }))
      .toEqual({ kind: "charged", chargeId: "ch_5", orderRegistered: true, orderToken: "otok_5" });
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it("charged sin order_token en todas las consultas: charged con orderToken null (sin pasar del límite)", async () => {
    const fetcher = vi.fn(async () => json(200, { status: "charged", charge_id: "ch_6", order_registered: false, order_token: null }));
    expect(await pollChargeStatus(sent(), { fetcher: fetcher as typeof fetch, poll: fast }))
      .toEqual({ kind: "charged", chargeId: "ch_6", orderRegistered: false, orderToken: null });
    expect(fetcher).toHaveBeenCalledTimes(fast.attempts);
  });

  it("processing → charged", async () => {
    const fetcher = vi.fn()
      .mockResolvedValueOnce(json(200, { status: "processing", charge_id: null, order_registered: false }))
      .mockResolvedValueOnce(json(200, { status: "charged", charge_id: "ch_2", order_registered: true, order_token: "otok_2" }));
    expect(await pollChargeStatus(sent(), { fetcher, poll: fast })).toEqual({ kind: "charged", chargeId: "ch_2", orderRegistered: true, orderToken: "otok_2" });
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it("ERROR-01 405 / ERROR-02 404 / ERROR-10 422 / ERROR-12 403 / 501 / respuesta sin forma → unsupported, sin reintentar", async () => {
    for (const res of [json(405, {}), json(404, {}), json(422, {}), json(403, {}), json(501, {}), json(200, { ok: true })]) {
      const fetcher = vi.fn(async () => res);
      expect(await pollChargeStatus(sent(), { fetcher: fetcher as typeof fetch, poll: fast })).toEqual({ kind: "unknown", reason: "unsupported" });
      expect(fetcher).toHaveBeenCalledTimes(1);
    }
  });

  it("red caída o 5xx: reintenta; agotado → exhausted", async () => {
    const recovering = vi.fn()
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockResolvedValueOnce(json(503, {}))
      .mockResolvedValueOnce(json(200, { status: "not_charged", charge_id: null, order_registered: false }));
    expect(await pollChargeStatus(sent(), { fetcher: recovering, poll: fast })).toEqual({ kind: "not_charged" });
    const down = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
    expect(await pollChargeStatus(sent(), { fetcher: down, poll: fast })).toEqual({ kind: "unknown", reason: "exhausted" });
    expect(down).toHaveBeenCalledTimes(4);
  });

  it("429: espera más (duplica el intervalo o respeta Retry-After) y vuelve a preguntar", async () => {
    vi.useFakeTimers();
    try {
      const fetcher = vi.fn()
        .mockResolvedValueOnce(new Response("{}", { status: 429, headers: { "Retry-After": "7" } }))
        .mockResolvedValueOnce(json(200, { status: "not_charged", charge_id: null, order_registered: false }));
      const done = pollChargeStatus(sent(), { fetcher, poll: { intervalMs: 3000, attempts: 10 } });
      await vi.advanceTimersByTimeAsync(0);
      expect(fetcher).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(6900);
      expect(fetcher).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(200);
      expect(await done).toEqual({ kind: "not_charged" });
      expect(fetcher).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it("ritmo: 30 s de consulta quedan muy por debajo de 60/min y el tiempo total no pasa de ~30 s", async () => {
    vi.useFakeTimers();
    try {
      const fetcher = vi.fn(async () => json(200, { status: "processing", charge_id: null, order_registered: false }));
      const done = pollChargeStatus(sent(), { fetcher });
      await vi.advanceTimersByTimeAsync(40_000);
      expect(await done).toEqual({ kind: "unknown", reason: "exhausted" });
      expect(fetcher.mock.calls.length).toBeLessThanOrEqual(10);
      expect(60_000 / CHARGE_STATUS_POLL.intervalMs).toBeLessThanOrEqual(20);
      const limited = vi.fn(async () => new Response("{}", { status: 429 }));
      const slow = pollChargeStatus(sent(), { fetcher: limited });
      await vi.advanceTimersByTimeAsync(40_000);
      await slow;
      expect(limited.mock.calls.length).toBeLessThanOrEqual(6);
    } finally {
      vi.useRealTimers();
    }
  });

  it("cobro que nunca salió → not-sent sin consultar", async () => {
    const fetcher = vi.fn();
    expect(await pollChargeStatus({ ...sent(), sent: false }, { fetcher, poll: fast })).toEqual({ kind: "unknown", reason: "not-sent" });
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("respuesta en la raíz (contrato final)", async () => {
    const fetcher = vi.fn(async () => json(200, { status: "not_charged", charge_id: null, order_registered: false }));
    expect(await fetchChargeStatus(sent(), fetcher as typeof fetch)).toEqual({ status: "not_charged", chargeId: null, orderRegistered: false, orderToken: null });
  });

  it("acepta la respuesta envuelta en data", async () => {
    const fetcher = vi.fn(async () => json(200, { data: { status: "charged", charge_id: "ch_9", order_registered: true, order_token: "otok_9" } }));
    expect(await fetchChargeStatus(sent(), fetcher as typeof fetch)).toEqual({ status: "charged", chargeId: "ch_9", orderRegistered: true, orderToken: "otok_9" });
  });

  it("ERROR-13 / 409: el mensaje de GafaPayFront o el status del cobro piden consultar el estado", () => {
    expect(chargeNeedsStatusCheck("Ocurrió un error al completar el pago con Stripe. ERROR-13: Consulta stripe.chargestatus con el mismo attempt_id (no reintentes con otro)")).toBe(true);
    expect(chargeNeedsStatusCheck("Request failed with status 409")).toBe(true);
    expect(chargeNeedsStatusCheck("Ocurrió un error al completar el pago con Stripe. ", { id: "a", amount: 1, sent: true, conflict: true })).toBe(true);
    expect(chargeNeedsStatusCheck("Ocurrió un error al completar el pago con Stripe. ERROR-07: SQLSTATE")).toBe(false);
    expect(chargeNeedsStatusCheck("ERROR-130 algo")).toBe(false);
    expect(chargeNeedsStatusCheck(undefined)).toBe(false);
  });

  it("el envoltorio de fetch anota el 409 del cobro en el intento (y no en otras rutas)", async () => {
    const original = window.fetch;
    window.fetch = vi.fn(async (input: RequestInfo | URL) =>
      json(String(input).includes("processpayment") || String(input).includes("other") ? 409 : 200, { error: "ERROR-13: x", code: 409 })) as typeof fetch;
    try {
      installChargeAttemptFetch();
      const attempt = armChargeAttempt({ amount: 100 });
      await window.fetch(API + "/api/other", post({ a: 1 }));
      expect(attempt.conflict).toBeUndefined();
      const response = await window.fetch(API + "/api/stripe.processpayment", post({ stripeToken: "tok" }));
      expect(response.status).toBe(409);
      expect(attempt.conflict).toBe(true);
    } finally {
      window.fetch = original;
    }
  });

  it("intento sin resolver: un clic nuevo con el mismo monto reusa su id hasta la respuesta final", () => {
    const first = armChargeAttempt({ amount: 1000 });
    markChargeUnresolved(first);
    expect(isChargeUnresolved(first)).toBe(false);
    first.sent = true;
    markChargeUnresolved(first);
    expect(isChargeUnresolved(first)).toBe(true);
    disarmChargeAttempt(first);
    expect(armChargeAttempt({ amount: 1000 }).id).toBe(first.id);
    expect(armChargeAttempt({ amount: 900 }).id).not.toBe(first.id);
    resolveChargeAttempt(first);
    expect(armChargeAttempt({ amount: 1000 }).id).not.toBe(first.id);
  });
});
