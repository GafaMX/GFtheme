import { afterEach, describe, expect, it, vi } from "vitest";
import {
  BUQ_ENVIRONMENTS,
  parseBuqEnvironmentId,
  readBuqEnvironmentFromLocation,
  resolveBuqEnvironment,
  withBuqEnvironment,
} from "./buqEnvironments";
import {
  DEFAULT_CAPTCHA_PUBLIC_KEY,
  DEFAULT_CAPTCHA_SECRET_KEY,
  legacyOptionsToConfig,
  parseGafaSdkConfig,
} from "../config";

describe("buq environments", () => {
  afterEach(() => {
    window.history.pushState("", document.title, "/");
  });

  it("reconoce aliases de staging/dev/prod", () => {
    expect(parseBuqEnvironmentId("staging")).toBe("staging");
    expect(parseBuqEnvironmentId("com.mx")).toBe("staging");
    expect(parseBuqEnvironmentId("technology")).toBe("development");
    expect(parseBuqEnvironmentId("partners")).toBe("production");
  });

  it("deduce el entorno de GAFA_FIT_URL", () => {
    expect(resolveBuqEnvironment({ apiBaseUrl: "https://buq.com.mx/" }).id).toBe("staging");
    expect(resolveBuqEnvironment({ apiBaseUrl: "https://buq.technology/" }).id).toBe("development");
    expect(resolveBuqEnvironment({ apiBaseUrl: "https://buq.partners/" }).id).toBe("production");
  });

  it("?buq-env=staging gana sobre el JSON", () => {
    expect(
      resolveBuqEnvironment({
        environment: "production",
        apiBaseUrl: "https://buq.partners/",
        search: "?buq-env=staging",
      }).id,
    ).toBe("staging");
  });

  it("rellena API y GafaPayFront si solo pones BUQ_ENV", () => {
    const resolved = withBuqEnvironment({ environment: "staging" });
    expect(resolved.apiBaseUrl).toBe(BUQ_ENVIRONMENTS.staging.apiBaseUrl);
    expect(resolved.gafaPayFrontUrl).toBe(BUQ_ENVIRONMENTS.staging.gafaPayFrontUrl);
  });

  it("GAFAPAY_FRONT_URL pisa el default del entorno", () => {
    const config = legacyOptionsToConfig({
      GAFA_FIT_URL: "https://buq.com.mx/",
      COMPANY_ID: 1,
      GAFAPAY_FRONT_URL: "https://example.test/gafapay.js",
    });
    expect(config.environment).toBe("staging");
    expect(config.apiBaseUrl).toBe("https://buq.com.mx/");
    expect(config.gafaPayFrontUrl).toBe("https://example.test/gafapay.js");
  });

  it("BUQ_ENV solo (sin GAFA_FIT_URL) rellena staging", () => {
    const config = legacyOptionsToConfig({
      BUQ_ENV: "staging",
      COMPANY_ID: 1,
    });
    expect(config.environment).toBe("staging");
    expect(config.apiBaseUrl).toBe("https://buq.com.mx/");
  });

  it("parseSdkConfig default sigue en production", () => {
    const config = parseGafaSdkConfig({
      apiBaseUrl: "https://buq.partners/",
      companyId: 1,
    });
    expect(config.environment).toBe("production");
    expect(config.gafaPayFrontUrl).toBe(BUQ_ENVIRONMENTS.production.gafaPayFrontUrl);
    expect(config.hubUrl).toBe("https://hub.buq.partners");
    expect(config.analyticsEnabled).toBe(true);
  });

  it("usa captcha default cuando la integracion manda llaves vacias", () => {
    const config = legacyOptionsToConfig({
      COMPANY_ID: 1,
      CAPTCHA_PUBLIC_KEY: "",
      CAPTCHA_SECRET_KEY: "   ",
    });

    expect(config.captchaPublicKey).toBe(DEFAULT_CAPTCHA_PUBLIC_KEY);
    expect(config.captchaSecretKey).toBe(DEFAULT_CAPTCHA_SECRET_KEY);
  });

  it("usa el par default si el Hub manda solo la llave publica", () => {
    const config = legacyOptionsToConfig({
      COMPANY_ID: 1,
      CAPTCHA_PUBLIC_KEY: "hub-only-public-key",
    });

    expect(config.captchaPublicKey).toBe(DEFAULT_CAPTCHA_PUBLIC_KEY);
    expect(config.captchaSecretKey).toBe(DEFAULT_CAPTCHA_SECRET_KEY);
  });

  it("usa el par default si camelCase trae publica sin secret", () => {
    const config = legacyOptionsToConfig({
      COMPANY_ID: 1,
      captchaPublicKey: "from-js-config",
    });

    expect(config.captchaPublicKey).toBe(DEFAULT_CAPTCHA_PUBLIC_KEY);
    expect(config.captchaSecretKey).toBe(DEFAULT_CAPTCHA_SECRET_KEY);
  });

  it("recorta llaves de captcha configuradas explicitamente", () => {
    const config = parseGafaSdkConfig({
      companyId: 1,
      captchaPublicKey: "  public-test-key  ",
      captchaSecretKey: "  secret-test-key  ",
    });

    expect(config.captchaPublicKey).toBe("public-test-key");
    expect(config.captchaSecretKey).toBe("secret-test-key");
  });

  it("HUB_URL pisa el default y ANALYTICS=false apaga el tracker", () => {
    const config = legacyOptionsToConfig({
      COMPANY_ID: 80,
      HUB_URL: "http://127.0.0.1:8787",
      ANALYTICS: "false",
    });
    expect(config.hubUrl).toBe("http://127.0.0.1:8787");
    expect(config.analyticsEnabled).toBe(false);
  });

  it("lee ?buq-env de la URL", () => {
    expect(readBuqEnvironmentFromLocation("?foo=1&buq-env=dev")).toBe("development");
  });

  it("SHOW_MEMBERSHIP_OPTIONS del embed llega al config", () => {
    const on = legacyOptionsToConfig({
      COMPANY_ID: 1,
      SHOW_MEMBERSHIP_OPTIONS: "true",
    });
    expect(on.showMembershipOptions).toBe(true);
    const off = legacyOptionsToConfig({ COMPANY_ID: 1 });
    expect(off.showMembershipOptions).toBeUndefined();
  });

  it("SHOW_WEEK_MEETING_NOTES del embed llega al config", () => {
    const on = legacyOptionsToConfig({
      COMPANY_ID: 80,
      SHOW_WEEK_MEETING_NOTES: "true",
    });
    expect(on.showWeekMeetingNotes).toBe(true);
    const off = legacyOptionsToConfig({ COMPANY_ID: 146 });
    expect(off.showWeekMeetingNotes).toBeUndefined();
  });

  it("CONCIERGE true llega al config del SDK (para el merge del Hub)", () => {
    const config = legacyOptionsToConfig({ COMPANY_ID: 190, CONCIERGE: true });
    expect(config.concierge).toBe(true);
  });

  it("CROSS_SELL del embed llega al config del SDK", () => {
    const config = legacyOptionsToConfig({
      COMPANY_ID: 80,
      CROSS_SELL: { enabled: true, itemType: "combo", itemId: 971, payTitle: "¿Donación?" },
    });
    expect(config.crossSell).toEqual({
      enabled: true,
      itemType: "combo",
      itemId: 971,
      payTitle: "¿Donación?",
    });
  });

  it("CLASS_RATINGS del embed llega al config y ausente queda off", () => {
    const on = legacyOptionsToConfig({
      COMPANY_ID: 80,
      CLASS_RATINGS: { enabled: true, rateClass: true, rateCoach: false },
    });
    expect(on.classRatings).toEqual({ enabled: true, rateClass: true, rateCoach: false });
    expect(legacyOptionsToConfig({ COMPANY_ID: 80 }).classRatings).toBeUndefined();
  });

  it.each([
    [10, 10],
    ["10", 10],
    ["10.5", 10.5],
    ["abc", undefined],
    [undefined, undefined],
    ["", undefined],
    [-1, undefined],
    [null, undefined],
  ])("ignora o convierte el mínimo de tarjeta %j sin bloquear el SDK", (value, expected) => {
    const warning = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    try {
      const opts = value === undefined ? {} : { MINIMUM_CARD_CHARGE: value };
      expect(legacyOptionsToConfig({ COMPANY_ID: 1, ...opts }).minimumCardCharge).toBe(expected);
      expect(parseGafaSdkConfig({ companyId: 1, minimumCardCharge: value }).minimumCardCharge).toBe(expected);
      expect(warning).toHaveBeenCalledTimes(value !== undefined && expected === undefined ? 2 : 0);
    } finally {
      warning.mockRestore();
    }
  });

  it("MEMBERSHIP_ENROLLMENT del embed llega al config", () => {
    const config = legacyOptionsToConfig({
      COMPANY_ID: 204,
      MEMBERSHIP_ENROLLMENT: {
        comboId: 3491,
        label: "Inscripción",
        membershipIds: [1272, 1271, 1204],
        firstTimeScope: "any_membership",
        mode: "first_purchase",
      },
    });
    expect(config.membershipEnrollment).toEqual({
      comboId: 3491,
      label: "Inscripción",
      membershipIds: [1272, 1271, 1204],
      firstTimeScope: "any_membership",
      mode: "first_purchase",
    });
  });
});
