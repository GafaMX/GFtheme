import { afterEach, describe, expect, it, vi } from "vitest";
import {
  armChargeAttempt,
  chargeStatusUrl,
  disarmChargeAttempt,
  fetchChargeStatus,
  GAFAPAY_CHARGE_STATUS,
  pollChargeStatus,
  resetChargeAttemptState,
  tagChargeRequest,
} from "./gafaPayChargeStatus";

const API = "https://gafapay-api.azurewebsites.net";
const post = (body: unknown) => ({ method: "POST", headers: { Authorization: "Bearer t" }, body: JSON.stringify(body) });
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });

afterEach(() => resetChargeAttemptState());

describe("gafaPayChargeStatus", () => {
  it.each(GAFAPAY_CHARGE_STATUS.chargeRoutes)("agrega attempt_id al cobro %s y guarda base + Authorization", (route) => {
    const attempt = armChargeAttempt({ brand: "fitspin", amount: 1000 });
    const init = tagChargeRequest(API + "/api/" + route, post({ stripeToken: "tok" }));
    expect(JSON.parse(String(init?.body))).toEqual({ stripeToken: "tok", attempt_id: attempt.id });
    expect(attempt).toMatchObject({ sent: true, apiBase: API, authorization: "Bearer t" });
  });

  it("no toca otras rutas, GET, ni nada sin intento armado", () => {
    const init = post({ a: 1 });
    expect(tagChargeRequest(API + "/api/stripe.process.recurringpayment", init)).toBe(init);
    expect(tagChargeRequest(API + "/api/stripe.processpayment", init)).toBe(init);
    const attempt = armChargeAttempt({ brand: "fitspin", amount: 10 });
    expect(tagChargeRequest(API + "/api/stripe.processpayment", { method: "GET" })).toEqual({ method: "GET" });
    disarmChargeAttempt(attempt);
    expect(tagChargeRequest(API + "/api/stripe.processpayment", init)).toBe(init);
  });

  it("reenvío del mismo cobro conserva el id solo con el mismo monto", () => {
    const first = armChargeAttempt({ brand: "fitspin", amount: 1000 });
    expect(armChargeAttempt({ brand: "fitspin", amount: 1000, resend: first }).id).toBe(first.id);
    expect(armChargeAttempt({ brand: "fitspin", amount: 900, resend: first }).id).not.toBe(first.id);
    expect(armChargeAttempt({ brand: "fitspin", amount: 1000 }).id).not.toBe(first.id);
  });

  it("URL de estado: misma base que el cobro, brand y attempt_id", () => {
    const attempt = { id: "abc", brand: "fitspin", amount: 1, sent: true, apiBase: "https://x.test" };
    expect(chargeStatusUrl(attempt)).toBe("https://x.test/api/stripe.chargestatus?brand=fitspin&attempt_id=abc");
  });

  const sent = () => ({ id: "a-1", brand: "fitspin", amount: 1, sent: true, apiBase: API, authorization: "Bearer t" });
  const fast = { intervalMs: 1, attempts: 4 };

  it("charged / not_charged", async () => {
    const charged = vi.fn(async () => json(200, { status: "charged", charge_id: "ch_1", order_registered: true }));
    expect(await pollChargeStatus(sent(), { fetcher: charged as typeof fetch, poll: fast }))
      .toEqual({ kind: "charged", chargeId: "ch_1", orderRegistered: true });
    const notCharged = vi.fn(async () => json(200, { status: "not_charged", charge_id: null, order_registered: false }));
    expect(await pollChargeStatus(sent(), { fetcher: notCharged as typeof fetch, poll: fast })).toEqual({ kind: "not_charged" });
    expect(charged.mock.calls[0][1]).toMatchObject({ method: "GET", headers: { Authorization: "Bearer t" } });
  });

  it("processing → charged", async () => {
    const fetcher = vi.fn()
      .mockResolvedValueOnce(json(200, { status: "processing", charge_id: null, order_registered: false }))
      .mockResolvedValueOnce(json(200, { status: "charged", charge_id: "ch_2", order_registered: false }));
    expect(await pollChargeStatus(sent(), { fetcher, poll: fast })).toEqual({ kind: "charged", chargeId: "ch_2", orderRegistered: false });
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it("404 / 501 / respuesta sin forma → unsupported, sin reintentar", async () => {
    for (const res of [json(404, {}), json(501, {}), json(200, { ok: true })]) {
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

  it("cobro que nunca salió → not-sent sin consultar", async () => {
    const fetcher = vi.fn();
    expect(await pollChargeStatus({ ...sent(), sent: false }, { fetcher, poll: fast })).toEqual({ kind: "unknown", reason: "not-sent" });
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("acepta la respuesta envuelta en data", async () => {
    const fetcher = vi.fn(async () => json(200, { data: { status: "charged", charge_id: "ch_9", order_registered: true } }));
    expect(await fetchChargeStatus(sent(), fetcher as typeof fetch)).toEqual({ status: "charged", chargeId: "ch_9", orderRegistered: true });
  });
});
