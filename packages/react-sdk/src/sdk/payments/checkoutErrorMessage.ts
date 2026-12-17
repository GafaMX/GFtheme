/**
 * GafaPay/Stripe mandan códigos (ERROR-05), inglés y el nombre del proveedor.
 * El cliente final solo necesita la causa.
 */
export function humanizeCheckoutError(raw?: string | null): string {
  const text = String(raw ?? "").replace(/\s+/g, " ").trim();
  if (!text) return "No pudimos completar el pago. Inténtalo de nuevo.";

  if (/ya fue cobrada/i.test(text)) return text;

  if (
    /runtime de pago|no se pudo preparar|gafapay carg[oó] pero|unpkg|reactdom|react 16/i.test(text)
  ) {
    return "No se pudo cargar el formulario de pago. Inténtalo de nuevo.";
  }

  if (/formulario de pago no carg|no se pudo conectar con gafapay|procesador de pago aún no está listo/i.test(text)) {
    return /procesador de pago aún no está listo/i.test(text)
      ? text
      : "No se pudo cargar el formulario de pago. Inténtalo de nuevo.";
  }

  if (/security code|incorrect_cvc|invalid cvc|\bcvc\b|\bcvv\b|c[oó]digo de seguridad/i.test(text)) {
    return "Código de seguridad inválido.";
  }
  if (/card number|invalid number|n[uú]mero de tarjeta|incorrect_number/i.test(text)) {
    return "El número de tarjeta no es válido.";
  }
  if (/expir|invalid_expiry|fecha de (la )?tarjeta/i.test(text)) {
    return "La fecha de la tarjeta no es válida.";
  }
  if (/insufficient|fondos suficientes|insufficient_funds/i.test(text)) {
    return "La tarjeta no tiene fondos suficientes.";
  }
  if (/declined|rechazad|card_declined/i.test(text)) {
    return "La tarjeta fue rechazada. Prueba con otra.";
  }
  if (/zip|postal/i.test(text) && /invalid/i.test(text)) {
    return "El código postal no es válido.";
  }

  if (/no pudimos abrir paypal/i.test(text)) return "No pudimos abrir PayPal. Intenta de nuevo.";
  if (/no pudimos abrir el pago/i.test(text)) return text;
  if (/el formulario de pago todavía no está listo/i.test(text)) return text;
  if (/acepta los t[eé]rminos|agrega un paquete/i.test(text)) return text;

  const stripped = text
    .replace(/^ocurri[oó] un error al completar el pago( con \w+)?\.?\s*/i, "")
    .replace(/ERROR-\d+:\s*/gi, "")
    .replace(/no se pudo crear la tarjeta\.?\s*/i, "")
    .replace(/\b(stripe|conekta|gafapay|paypal)\b:?\s*/gi, "")
    .trim();

  if (stripped && stripped !== text) return humanizeCheckoutError(stripped);

  if (text.length <= 90 && !/ERROR-\d+|unpkg|TypeError|undefined/i.test(text)) return text;
  return "No pudimos completar el pago. Inténtalo de nuevo.";
}

const GENERIC_PAYMENT_ERROR = "No pudimos completar el pago. Inténtalo de nuevo.";
const RETRY_INVITE = /\b(int[eé]ntalo|intenta|intentar|prueba con|reint[eé]nta|vuelve a intentar|recarga|revisa (tu|tus) (historial|compras))\b/i;

/** Quita las frases que invitan a reintentar o a revisar el historial: el checkout lo lee por su cuenta. */
function dropRetryInvites(text: string): string {
  const sentences = text.match(/[^.!?]+[.!?]*/g)?.map((part) => part.trim()).filter(Boolean) ?? [];
  const kept = sentences.filter((sentence) => !RETRY_INVITE.test(sentence));
  return kept.length ? kept.join(" ") : text;
}

/**
 * Texto de un error de pago para el aviso del checkout (sin reintento).
 * - Causa conocida (conexión, tiempo de espera, página de error, error interno,
 *   rechazo, ERROR-xx con texto): la dice en español claro.
 * - Cualquier otro mensaje que llegó de la pasarela: lo muestra tal cual.
 * - Sin mensaje: usa fallback, el hecho concreto del camino que falló.
 * Nunca inventa una causa que el error no trae.
 */
/** Textos del aviso que siguen el idioma del checkout (storeCreditCopy). Sin copy: español. */
export type PaymentErrorCopy = { processorInternalError?: string };

export function paymentErrorText(raw?: string | null, fallback = "El pago no se completó.", copy?: PaymentErrorCopy): string {
  const text = String(raw ?? "")
    .replace(/\s+/g, " ")
    .replace(/^ocurri[oó] un error al completar el pago( con \w+)?\.?\s*/i, "")
    .trim();
  if (!text) return fallback;
  const code = /\b(ERROR-\d+)\b/i.exec(text)?.[1]?.toUpperCase();
  const withCode = (sentence: string) => (code && !sentence.includes(code) ? sentence.replace(/\.$/, "") + " (" + code + ")." : sentence);

  if (/failed to fetch|networkerror|network error|load failed|err_internet|err_network|sin conexi[oó]n/i.test(text)) {
    return "Se cortó la conexión con el procesador de pago antes de recibir su respuesta.";
  }
  if (/time ?out|timed out|tiempo de espera|gateway time/i.test(text)) {
    return "El procesador de pago tardó demasiado en responder.";
  }
  if (/unexpected token|not valid json|<html|<!doctype|bad gateway|service unavailable|internal server error/i.test(text)) {
    return "El procesador de pago respondió con una página de error en lugar del resultado del cobro.";
  }
  if (/sqlstate|connection refused|database|base de datos/i.test(text)) {
    return withCode("El procesador de pago tuvo un error interno al guardar el cobro.");
  }
  // 500 genérico de GafaPay ("Falla inesperada. Intente luego. <excepción PHP>"): nunca se muestra el detalle técnico.
  if (/falla inesperada|must be of type|stack trace|\.php\b/i.test(text)) {
    return withCode(copy?.processorInternalError ?? "El procesador de pago tuvo un error interno.");
  }

  const human = humanizeCheckoutError(text);
  if (human !== GENERIC_PAYMENT_ERROR) {
    const sentence = dropRetryInvites(human);
    return withCode(/[.!?]$/.test(sentence) ? sentence : sentence + ".");
  }
  // Mensaje sin traducción conocida: se muestra el que llegó (sin el prefijo ERROR-xx).
  const message = dropRetryInvites(text.replace(/\bERROR-\d+:\s*/gi, "").trim());
  const clipped = message.length > 180 ? message.slice(0, 177).trimEnd() + "…" : message;
  return withCode(/[.!?…]$/.test(clipped) ? clipped : clipped + ".");
}

/**
 * True only when the gateway error proves nothing was charged:
 * - GafaPay ERROR-01..06/08/09 are raised before the charge or on an unpaid charge.
 * - ERROR-07 is a catch-all that also covers database failures after a paid charge,
 *   so it only counts when it carries a Stripe card sentence ("Your card was declined.").
 * - Stripe.js validation errors and PayPal failing to open never reach a charge.
 * Network failures, non-2xx/HTML responses, parse errors and anything unknown are NOT clear.
 */
export function isClearPreChargeDecline(raw?: string | null): boolean {
  const text = String(raw ?? "")
    .replace(/\s+/g, " ")
    .replace(/^ocurri[oó] un error al completar el pago( con \w+)?\.?\s*/i, "")
    .trim();
  if (!text) return false;
  const stripeCardSentence = /^your (card|postal code|zip)\b/i;
  const coded = /^ERROR-(\d+):\s*(.*)$/i.exec(text);
  if (coded) {
    const code = Number(coded[1]);
    if (code === 7) return stripeCardSentence.test(coded[2].replace(/^no se pudo crear la tarjeta\.?\s*/i, ""));
    return [1, 2, 3, 4, 5, 6, 8, 9].includes(code);
  }
  return /^(la tarjeta es inv[aá]lida\. prueba con una distinta|no pudimos abrir paypal\. intenta de nuevo)\.?$/i.test(text) ||
    stripeCardSentence.test(text);
}
