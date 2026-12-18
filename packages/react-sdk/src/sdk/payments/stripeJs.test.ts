import { afterEach, expect, it, vi } from "vitest";
import { STRIPE_JS_URL, loadStripeJs } from "./stripeJs";

afterEach(() => {
  document.head.querySelectorAll('script[src^="' + STRIPE_JS_URL + '"]').forEach((el) => el.remove());
  delete (window as unknown as { Stripe?: unknown }).Stripe;
  vi.restoreAllMocks();
});

it("remueve el <script> fallido en error y permite reintentar la carga de Stripe.js", async () => {
  const firstAttempt = loadStripeJs("pk_test_123", "acct_1");
  const firstScript = document.head.querySelector<HTMLScriptElement>('script[src^="' + STRIPE_JS_URL + '"]');
  expect(firstScript).not.toBeNull();

  firstScript!.dispatchEvent(new Event("error"));
  await expect(firstAttempt).rejects.toThrow("No se pudo cargar Stripe.js");
  expect(document.head.querySelector('script[src^="' + STRIPE_JS_URL + '"]')).toBeNull();

  const fakeStripe = {
    elements: vi.fn(),
    confirmSetup: vi.fn(),
  };
  const stripeFactory = vi.fn(() => fakeStripe);

  const secondAttempt = loadStripeJs("pk_test_123", "acct_1");
  const secondScript = document.head.querySelector<HTMLScriptElement>('script[src^="' + STRIPE_JS_URL + '"]');
  expect(secondScript).not.toBeNull();
  expect(secondScript).not.toBe(firstScript);

  (window as unknown as { Stripe?: unknown }).Stripe = stripeFactory;
  secondScript!.dispatchEvent(new Event("load"));

  const stripe = await secondAttempt;
  expect(stripe).toBe(fakeStripe);
  expect(stripeFactory).toHaveBeenCalledWith("pk_test_123", { stripeAccount: "acct_1" });
});
