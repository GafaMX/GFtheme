import { z } from "zod";
import { parseSdkLang } from "./widgets/bookedMeeting";
import type { GafaBrandTheme } from "./theme/theme";
import { withBuqEnvironment, type BuqEnvironmentId } from "./config/buqEnvironments";
import { coerceFlag } from "./cart/membershipPayOptions";

/**
 * Par de llaves reCAPTCHA v3 COMPARTIDO de Buq/gafa.fit. El backend valida el
 * captcha con la secret key que el cliente le manda (App\Rules\Captcha), y todo
 * el ecosistema legacy usa este mismo par. Se ponen como default para que el
 * captcha "funcione solo" en cualquier integracion: nadie tiene que configurarlo
 * salvo que un socio quiera su propio par.
 */
export const DEFAULT_CAPTCHA_PUBLIC_KEY = "6LcGcsEUAAAAAJWbE6HqaOHQAwzAhjbifExQx3e8";
export const DEFAULT_CAPTCHA_SECRET_KEY = "6LcGcsEUAAAAAOQCOt68hLjGsYHuELQZFheZtgbn";

/**
 * Miniaturas de las imagenes que suben las marcas. Por default se piden a la
 * misma zona de Cloudflare donde vive la API (ver `images/imageProxy.ts`); si la
 * zona no tiene Transformations activado, el SDK lo detecta solo y sigue
 * funcionando sin miniaturas.
 */
const imagesSchema = z
  .object({
    provider: z.enum(["cloudflare", "none"]).optional(),
    transformBaseUrl: z.string().optional(),
    allowUnoptimizedOriginals: z.boolean().optional(),
  })
  .optional();

function trimConfigString(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

/**
 * gafa.fit valida el token con el secret que manda el browser. El par tiene
 * que coincidir: una llave pública del Hub sin secret en la página (el Hub
 * no guarda secretos) o un `""` que pisa el default deja el registro en 422.
 * Las dos o ninguna: si falta una, se usa el par compartido de Buq.
 */
export function resolveCaptchaKeys(input?: {
  captchaPublicKey?: unknown;
  captchaSecretKey?: unknown;
  CAPTCHA_PUBLIC_KEY?: unknown;
  CAPTCHA_SECRET_KEY?: unknown;
} | null): { captchaPublicKey: string; captchaSecretKey: string } {
  const captchaPublicKey = trimConfigString(input?.captchaPublicKey ?? input?.CAPTCHA_PUBLIC_KEY);
  const captchaSecretKey = trimConfigString(input?.captchaSecretKey ?? input?.CAPTCHA_SECRET_KEY);
  if (captchaPublicKey && captchaSecretKey) {
    return { captchaPublicKey, captchaSecretKey };
  }
  return {
    captchaPublicKey: DEFAULT_CAPTCHA_PUBLIC_KEY,
    captchaSecretKey: DEFAULT_CAPTCHA_SECRET_KEY,
  };
}

const legacyThemeSchema = z
  .object({
    preset: z.string().optional(),
    logoUrl: z.string().optional(),
    logoUrlDark: z.string().optional(),
    logoMaxWidth: z.union([z.number(), z.string()]).optional(),
    logoMaxHeight: z.union([z.number(), z.string()]).optional(),
    colorScheme: z.enum(["light", "dark", "system", "host"]).optional(),
    allowUserColorScheme: z.boolean().optional(),
    colors: z.record(z.string(), z.string()).optional(),
    typography: z
      .object({
        fontFamily: z.string().optional(),
        headingFontFamily: z.string().optional(),
      })
      .optional(),
    headerControls: z
      .object({
        fontFamily: z.string().optional(),
        fontSize: z.string().optional(),
        fontWeight: z.union([z.number(), z.string()]).optional(),
        letterSpacing: z.string().optional(),
        textTransform: z.enum(["none", "uppercase", "lowercase", "capitalize"]).optional(),
        lineHeight: z.string().optional(),
        height: z.union([z.number(), z.string()]).optional(),
        padding: z.string().optional(),
        background: z.string().optional(),
        color: z.string().optional(),
        border: z.string().optional(),
        borderRadius: z.string().optional(),
      })
      .optional(),
    radius: z.record(z.string(), z.string()).optional(),
    assets: z.record(z.string(), z.string()).optional(),
  })
  .passthrough()
  .optional();

const minimumCardChargeOption = z.unknown().optional().transform((value) => {
  if (value === undefined) return undefined;
  const amount = typeof value === "string" && value.trim() ? Number(value) : value;
  if (typeof amount === "number" && Number.isFinite(amount) && amount >= 0) return amount;
  console.warn("[gafa-sdk] Ignoring an invalid MINIMUM_CARD_CHARGE. Enter a non-negative number.");
  return undefined;
});

export const sdkConfigSchema = z
  .object({
    apiBaseUrl: z.string().optional(),
    companyId: z.union([z.string(), z.number()]).transform(Number),
    publicClientId: z.union([z.string(), z.number()]).optional(),
    // OAuth2 password-grant client secret. Se envia desde el navegador porque asi lo exige
    // hoy la API de gafa.fit (mismo patron ya usado por el theme legacy) -- no es un cambio
    // de postura de seguridad de este SDK, es el contrato existente.
    clientSecret: z.string().optional(),
    brandId: z.union([z.string(), z.number()]).transform(Number).optional(),
    tokenMovil: z.string().nullable().optional(),
    /** Opt out in native app WebViews that do not advertise TOKENMOVIL. */
    disableOpenInBrowserBanner: z.boolean().optional(),
    captchaProvider: z.enum(["recaptcha-v3", "turnstile"]).default("recaptcha-v3"),
    // Vacío / ausente / solo una de las dos: parseGafaSdkConfig pone el par
    // compartido. Un socio pisa con las DOS llaves juntas, no con una suelta.
    captchaPublicKey: z.string().optional(),
    captchaSecretKey: z.string().optional(),
    language: z.string().optional().transform(parseSdkLang).pipe(z.enum(["es", "en", "fr"])),
    /**
     * Backend de Buq. Default production. `staging` = buq.com.mx (Stripe nuevo),
     * `development` = buq.technology. Tambien se puede poner solo `GAFA_FIT_URL`.
     */
    environment: z.string().optional(),
    /** Script de GafaPayFront (Stripe/PayPal). Default: el del entorno. */
    gafaPayFrontUrl: z.string().optional(),
    minimumCardCharge: minimumCardChargeOption,
    /**
     * SDK Hub (ingest + admin). Default del entorno: hub.buq.partners.
     * Nunca es GAFA_FIT_URL. Local: http://127.0.0.1:8787
     */
    hubUrl: z.string().optional(),
    /** Apaga heartbeats y eventos de uso. Default on. */
    analyticsEnabled: z.boolean().optional(),
    /**
     * Muestra el link “Opciones de la membresía”. Default oculto: guardar
     * tarjeta + renovar siguen ON, el socio no los ve.
     */
    showMembershipOptions: z.boolean().optional(),
    /**
     * Vista semanal: nota extra de la clase como texto bajo el nombre, sin la
     * `i`. Default off. Casa Onze (compañía 146) lo prende el runtime.
     */
    showWeekMeetingNotes: z.boolean().optional(),
    /**
     * Calificar clase y/o coach tras una reserva pasada. Default off.
     * `{ enabled, rateClass, rateCoach, promptAfterClass }`.
     */
    classRatings: z.union([z.boolean(), z.record(z.string(), z.unknown())]).optional(),
    /**
     * Oferta en el footer del carrito (pay) y en thank you.
     * Títulos libres: donaciones, proteína, etc.
     */
    crossSell: z.union([z.boolean(), z.record(z.string(), z.unknown())]).optional(),
    /**
     * Inscripción opt-in. Sin este bloque el SDK no cambia nada.
     * `{ comboId, label, membershipIds, firstTimeScope, mode }`.
     */
    membershipEnrollment: z.union([z.boolean(), z.record(z.string(), z.unknown())]).optional(),
    /**
     * `false` hace que el catálogo ignore `MEMBERSHIP_ENROLLMENT` del bloque
     * `[data-gafa-options]` del DOM. Lo fija Buq Next; V2 lo deja sin definir.
     */
    legacyMembershipEnrollment: z.boolean().optional(),
    /**
     * Checkout de prueba: no carga GafaPay ni cobra tarjetas reales.
     * Solo para preview/demo. No va al Hub.
     */
    mockPay: z.boolean().optional(),
    /**
     * Preview de matrícula: allowlist HTTP (login + lecturas). No va al Hub.
     */
    safeTestMode: z.boolean().optional(),
    images: imagesSchema,
    theme: legacyThemeSchema,
    /**
     * `true` | `{}` | partial | objeto completo. El widget lo resuelve con
     * `createLiveConciergeConfig`. Encenderlo alcanza: sin nodo HTML el
     * bootstrap cuelga la barra del `body`.
     */
    concierge: z.union([z.boolean(), z.record(z.string(), z.unknown())]).optional(),
  })
  .passthrough();

export type GafaSdkConfig = z.infer<typeof sdkConfigSchema> & {
  theme?: GafaBrandTheme;
  environment: BuqEnvironmentId;
  apiBaseUrl: string;
  gafaPayFrontUrl: string;
  hubUrl: string;
  analyticsEnabled: boolean;
  captchaPublicKey: string;
  captchaSecretKey: string;
  concierge?: boolean | Record<string, unknown>;
  crossSell?: boolean | Record<string, unknown>;
  membershipEnrollment?: boolean | Record<string, unknown>;
  legacyMembershipEnrollment?: boolean;
  classRatings?: boolean | Record<string, unknown>;
  mockPay?: boolean;
  safeTestMode?: boolean;
};

const legacyOptionsSchema = z
  .object({
    GAFA_FIT_URL: z.string().optional(),
    language: z.string().optional(),
    COMPANY_ID: z.union([z.string(), z.number()]),
    API_CLIENT: z.union([z.string(), z.number()]).optional(),
    API_SECRET: z.string().optional(),
    BRAND_ID: z.union([z.string(), z.number()]).optional(),
    TOKENMOVIL: z.string().nullable().optional(),
    disableOpenInBrowserBanner: z.boolean().optional(),
    CAPTCHA_PUBLIC_KEY: z.string().optional(),
    CAPTCHA_SECRET_KEY: z.string().optional(),
    BUQ_ENV: z.string().optional(),
    GAFAPAY_FRONT_URL: z.string().optional(),
    MINIMUM_CARD_CHARGE: minimumCardChargeOption,
    HUB_URL: z.string().optional(),
    ANALYTICS: z.union([z.boolean(), z.string()]).optional(),
    SHOW_MEMBERSHIP_OPTIONS: z.union([z.boolean(), z.string(), z.number()]).optional(),
    SHOW_WEEK_MEETING_NOTES: z.union([z.boolean(), z.string(), z.number()]).optional(),
    CLASS_RATINGS: z.union([z.boolean(), z.record(z.string(), z.unknown())]).optional(),
    IMAGES: imagesSchema,
    THEME: legacyThemeSchema,
    CONCIERGE: z.union([z.boolean(), z.record(z.string(), z.unknown())]).optional(),
    concierge: z.union([z.boolean(), z.record(z.string(), z.unknown())]).optional(),
    CROSS_SELL: z.union([z.boolean(), z.record(z.string(), z.unknown())]).optional(),
    MEMBERSHIP_ENROLLMENT: z.union([z.boolean(), z.record(z.string(), z.unknown())]).optional(),
    MOCK_PAY: z.union([z.boolean(), z.string()]).optional(),
    SAFE_TEST_MODE: z.union([z.boolean(), z.string()]).optional(),
  })
  .passthrough();

export type GafaSdkConfigInput = z.input<typeof sdkConfigSchema>;
export type LegacyGfOptions = z.input<typeof legacyOptionsSchema>;

export function parseGafaSdkConfig(input: unknown): GafaSdkConfig {
  const parsed = sdkConfigSchema.parse(input);
  const resolved = withBuqEnvironment(parsed);
  const captcha = resolveCaptchaKeys(parsed);
  return {
    ...parsed,
    ...captcha,
    environment: resolved.environment,
    apiBaseUrl: resolved.apiBaseUrl,
    gafaPayFrontUrl: resolved.gafaPayFrontUrl,
    hubUrl: resolved.hubUrl,
    analyticsEnabled: parsed.analyticsEnabled !== false,
  };
}

export const parseSdkConfig = parseGafaSdkConfig;

export function legacyOptionsToConfig(input: unknown): GafaSdkConfig {
  const legacyOptions = legacyOptionsSchema.parse(input);
  const raw = input && typeof input === "object" && !Array.isArray(input) ? (input as Record<string, unknown>) : {};

  return parseGafaSdkConfig({
    apiBaseUrl: legacyOptions.GAFA_FIT_URL,
    language: legacyOptions.language,
    companyId: legacyOptions.COMPANY_ID,
    publicClientId: legacyOptions.API_CLIENT,
    clientSecret: legacyOptions.API_SECRET,
    brandId: legacyOptions.BRAND_ID,
    tokenMovil: legacyOptions.TOKENMOVIL,
    disableOpenInBrowserBanner: legacyOptions.disableOpenInBrowserBanner,
    captchaPublicKey: legacyOptions.CAPTCHA_PUBLIC_KEY ?? raw.captchaPublicKey,
    captchaSecretKey: legacyOptions.CAPTCHA_SECRET_KEY ?? raw.captchaSecretKey,
    environment: legacyOptions.BUQ_ENV,
    gafaPayFrontUrl: legacyOptions.GAFAPAY_FRONT_URL,
    minimumCardCharge: legacyOptions.MINIMUM_CARD_CHARGE,
    hubUrl: legacyOptions.HUB_URL,
    analyticsEnabled: parseAnalyticsFlag(legacyOptions.ANALYTICS),
    showMembershipOptions: coerceFlag(legacyOptions.SHOW_MEMBERSHIP_OPTIONS),
    showWeekMeetingNotes: coerceFlag(legacyOptions.SHOW_WEEK_MEETING_NOTES),
    classRatings: legacyOptions.CLASS_RATINGS,
    images: legacyOptions.IMAGES,
    theme: legacyOptions.THEME,
    concierge: legacyOptions.CONCIERGE ?? legacyOptions.concierge,
    crossSell: legacyOptions.CROSS_SELL,
    membershipEnrollment: legacyOptions.MEMBERSHIP_ENROLLMENT,
    mockPay: coerceFlag(legacyOptions.MOCK_PAY),
    safeTestMode: coerceFlag(legacyOptions.SAFE_TEST_MODE),
  });
}

export function readLegacyOptionsFromDom(documentRef: Document = document): GafaSdkConfig {
  const optionsElement =
    documentRef.querySelector("[data-gafa-options]") ?? documentRef.querySelector("[data-gf-options]");

  if (!optionsElement) {
    throw new Error("GFTheme options were not found. Expected a [data-gf-options] JSON script.");
  }

  const json = optionsElement.textContent?.trim();

  if (!json) {
    throw new Error("GFTheme options are empty.");
  }

  const raw = JSON.parse(json) as Record<string, unknown>;
  const queryEnv =
    typeof window !== "undefined"
      ? new URLSearchParams(window.location.search).get("buq-env") ??
        new URLSearchParams(window.location.search).get("gafa-env")
      : null;
  if (queryEnv) raw.BUQ_ENV = queryEnv;

  const queryHub =
    typeof window !== "undefined" ? new URLSearchParams(window.location.search).get("hub-url") : null;
  if (queryHub) raw.HUB_URL = queryHub;

  return legacyOptionsToConfig(raw);
}

function parseAnalyticsFlag(value: unknown): boolean | undefined {
  if (typeof value === "boolean") return value;
  if (typeof value === "string") {
    const normalized = value.trim().toLowerCase();
    if (normalized === "false" || normalized === "0" || normalized === "off") return false;
    if (normalized === "true" || normalized === "1" || normalized === "on") return true;
  }
  return undefined;
}

export const parseLegacyOptions = legacyOptionsToConfig;
