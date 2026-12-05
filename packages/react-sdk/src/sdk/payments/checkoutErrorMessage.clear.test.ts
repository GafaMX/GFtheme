import { describe, expect, it } from "vitest";
import { isClearPreChargeDecline } from "./checkoutErrorMessage";

const stripe = (rest: string) => `Ocurrió un error al completar el pago con Stripe. ${rest}`;

describe("isClearPreChargeDecline", () => {
  it.each([
    stripe("ERROR-05: Your card was declined."),
    stripe("ERROR-05: No se pudo crear la tarjeta. Your card's security code is invalid."),
    stripe("ERROR-04: No se pudo crear el cliente. x"),
    stripe("ERROR-06: Your card has insufficient funds."),
    stripe("ERROR-07: Your card was declined."),
    stripe("ERROR-08: No se han recibido items"),
    stripe("ERROR-09: No se ha recibido una tarjeta válida. Contacta con un administrador"),
    "La tarjeta es inválida. Prueba con una distinta.",
    "Your card number is incomplete.",
    "Your card's expiration date is in the past.",
    "No pudimos abrir PayPal. Intenta de nuevo.",
  ])("clear: %s", (message) => {
    expect(isClearPreChargeDecline(message)).toBe(true);
  });

  it.each([
    stripe("ERROR-07: SQLSTATE[HY000] [2002] Connection refused"),
    stripe("ERROR-07: Could not connect to Stripe (https://api.stripe.com/v1/charges)."),
    stripe("ERROR-07: An error occurred while processing your card. Try again in a little bit."),
    "Failed to fetch",
    "Load failed",
    "Unexpected token '<', \"<html><h\"... is not valid JSON",
    "Error al cobrar",
    "",
    undefined,
  ])("not clear: %s", (message) => {
    expect(isClearPreChargeDecline(message as string | undefined)).toBe(false);
  });
});
