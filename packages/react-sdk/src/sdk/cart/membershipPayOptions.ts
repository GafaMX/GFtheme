export type MembershipPayToggles = {
  saveCard: boolean;
  autoRenew: boolean;
};

const TRUTHY = new Set(["1", "true", "yes", "on"]);
const FALSY = new Set(["0", "false", "off", "no"]);

/** true/false si el valor se entiende; si no, undefined. */
export function coerceFlag(value: unknown): boolean | undefined {
  if (value === true || value === 1) return true;
  if (value === false || value === 0) return false;
  if (typeof value === "string") {
    const normalized = value.trim().toLowerCase();
    if (normalized === "") return true;
    if (TRUTHY.has(normalized)) return true;
    if (FALSY.has(normalized)) return false;
  }
  return undefined;
}

/**
 * Las opciones de membresía (link + checks) van ocultas. Se muestran si el
 * socio lo pide en el embed, en el shortcode o por CSS.
 *
 * - `data-gf-options`: `{ "SHOW_MEMBERSHIP_OPTIONS": true }`
 * - atributo: `show-membership-options` / `data-gafa-membership-options`
 * - CSS: `.gafa-checkout-membership { display: grid !important; }`
 */
export function readShowMembershipOptions(
  root?: ParentNode | null,
  explicit?: boolean,
): boolean {
  if (explicit === true) return true;
  if (explicit === false) return false;
  const scope = root ?? (typeof document === "undefined" ? null : document);
  if (!scope) return false;

  const hosts = scope.querySelectorAll<HTMLElement>(
    "[data-gafa-membership-options], [show-membership-options]",
  );
  for (const host of hosts) {
    const raw =
      host.getAttribute("data-gafa-membership-options") ?? host.getAttribute("show-membership-options");
    if (coerceFlag(raw) === true) return true;
  }

  const script =
    scope.querySelector("[data-gafa-options]") ?? scope.querySelector("[data-gf-options]");
  const json = script?.textContent?.trim();
  if (!json) return false;
  try {
    const parsed = JSON.parse(json) as Record<string, unknown>;
    return (
      coerceFlag(parsed.SHOW_MEMBERSHIP_OPTIONS ?? parsed.showMembershipOptions) === true
    );
  } catch {
    return false;
  }
}

type MembershipFlagSource = {
  type?: string;
  subscribable?: unknown;
  raw?: Record<string, unknown>;
};

/**
 * Pago recurrente solo si `subscribable` es claramente sí: `1`, `"1"`, `true`
 * (también `"true"` / `"yes"` / `"on"`). `0`, `"0"`, `false`, `null`,
 * `undefined` y el resto son cobro único — p. ej. pases Buen Fin.
 */
export function isSubscribableFlag(value: unknown): boolean {
  if (value === true || value === 1) return true;
  if (typeof value === "string") return TRUTHY.has(value.trim().toLowerCase());
  return false;
}

/** El JSON de Buq Partners manda el flag en el item y otra vez en `raw`. */
export function isMembershipSubscribable(item: MembershipFlagSource): boolean {
  if (item.type !== "membership") return false;
  return isSubscribableFlag(item.raw?.subscribable ?? item.subscribable);
}

/** Hay una membresía suscribible: GafaPay activa renovación / guardar tarjeta. */
export function cartHasMembership(lines: MembershipFlagSource[]): boolean {
  return lines.some(isMembershipSubscribable);
}

function isPaypalMethod(slug: string | undefined): boolean {
  return (slug ?? "").trim().toLowerCase() === "paypal";
}

/** PayPal no cobra membresías recurrentes: se oculta si hay una suscribible. */
export function paymentMethodsForCart<T extends { slug: string }>(
  methods: T[],
  hasMembership: boolean,
): T[] {
  if (!hasMembership) return methods;
  return methods.filter((method) => !isPaypalMethod(method.slug));
}

const SAVE_SELECTORS = '#saveCard, [name="saveCard"], [name="save_card"]';
const RENEW_SELECTORS =
  '#recurringPayment, [name="recurringPayment"], [name="subscribe"], stripe-payment-element input[type="checkbox"]';

/**
 * Clicks reach GafaPayFront's React onChange handler; assigning checked does not.
 * Stripe's new-card form has no "saveCard" checkbox (GafaPayFront saves the card
 * whenever "Pago Recurrente" is on), so a missing save input is not a failure.
 * The renew input is required only when auto-renew is wanted.
 */
export async function syncGafaPayMembershipToggles(
  root: ParentNode,
  toggles: MembershipPayToggles,
): Promise<boolean> {
  const desired = [
    [SAVE_SELECTORS, toggles.saveCard, false],
    [RENEW_SELECTORS, toggles.autoRenew, toggles.autoRenew],
  ] as const;
  const ok = () => desired.every(([selector, checked, required]) => {
    const input = root.querySelector<HTMLInputElement>(selector);
    return input ? input.checked === checked : !required;
  });
  for (let attempt = 0; attempt < 3; attempt++) {
    for (const [selector, checked] of desired) {
      const input = root.querySelector<HTMLInputElement>(selector);
      if (input && input.checked !== checked) input.click();
    }
    await new Promise((resolve) => setTimeout(resolve, 40));
    if (ok()) return true;
  }
  console.warn("[gafa-sdk] No se pudieron verificar las opciones recurrentes de GafaPay.");
  return false;
}

/**
 * GAFAPay solo crea la suscripción si recibe `paymentFrequency` (días). Igual
 * que gafa.fit v1: una sola membresía suscribible (cantidad 1) con
 * `expiration_days` > 0 y nada más con costo en el carrito; si no, null
 * (cobro único). `subscribable` 0/false/ausente nunca manda frecuencia.
 */
function isEnrollmentFeeLine(line: {
  type: string;
  role?: string;
  raw?: Record<string, unknown>;
}): boolean {
  return line.role === "enrollment" || line.raw?.enrollment_fee === true;
}

export function membershipPaymentFrequency(
  lines: Array<{
    type: string;
    amount: number;
    price: number;
    role?: string;
    subscribable?: unknown;
    raw?: Record<string, unknown>;
  }>,
): string | null {
  const billable = lines.filter((line) => !isEnrollmentFeeLine(line));
  const memberships = billable.filter((line) => line.type === "membership");
  if (memberships.length !== 1) return null;
  const [membership] = memberships;
  if (!isMembershipSubscribable(membership)) return null;
  if (membership.amount !== 1) return null;
  if (billable.some((line) => line !== membership && line.price * line.amount > 0)) return null;
  const days = Number(membership.raw?.expiration_days);
  return Number.isFinite(days) && days > 0 ? String(Math.trunc(days)) : null;
}
