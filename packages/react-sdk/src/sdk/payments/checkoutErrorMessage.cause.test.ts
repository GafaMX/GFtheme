import { describe, expect, it } from "vitest";
import { paymentErrorText } from "./checkoutErrorMessage";
import { storeCreditCopy } from "../cart/storeCredit";

const stripe = (rest: string) => "Ocurrió un error al completar el pago con Stripe. " + rest;

describe("paymentErrorText", () => {
  it.each([
    [stripe("ERROR-05: Your card was declined."), "La tarjeta fue rechazada (ERROR-05)."],
    [stripe("ERROR-06: Your card has insufficient funds."), "La tarjeta no tiene fondos suficientes (ERROR-06)."],
    [stripe("ERROR-07: SQLSTATE[HY000] [2002] Connection refused"), "El procesador de pago tuvo un error interno al guardar el cobro (ERROR-07)."],
    [stripe("Falla inesperada. Intente luego. App\\Libraries\\Payments\\Stripe\\StripeHelper::createCustomer(): Argument #3 ($error) must be of type string, null given, called in /home/site/wwwroot/app/Http/Controllers/Stripe/StripeController.php on line 244"), "El procesador de pago tuvo un error interno."],
    ["Failed to fetch", "Se cortó la conexión con el procesador de pago antes de recibir su respuesta."],
    ["Load failed", "Se cortó la conexión con el procesador de pago antes de recibir su respuesta."],
    ["Request timed out", "El procesador de pago tardó demasiado en responder."],
    ["Unexpected token '<', \"<html><h\"... is not valid JSON", "El procesador de pago respondió con una página de error en lugar del resultado del cobro."],
    ["Ocurrió un error durante el pago.", "Ocurrió un error durante el pago."],
    ["Error al cobrar", "Error al cobrar."],
    ["El pago sigue pendiente. Revisa tus compras antes de intentar de nuevo.", "El pago sigue pendiente."],
    ["Tuvimos un problema con el servidor. Inténtalo de nuevo en unos minutos.", "Tuvimos un problema con el servidor."],
    [stripe("ERROR-09: Algo muy específico del cobro con un texto largo que no conocemos todavía"), "Algo muy específico del cobro con un texto largo que no conocemos todavía (ERROR-09)."],
  ])("%s → %s", (raw, expected) => {
    expect(paymentErrorText(raw)).toBe(expected);
  });

  it("sin mensaje usa el hecho del camino, no una frase de causa desconocida", () => {
    expect(paymentErrorText("", "Se cerró la ventana de pago antes de recibir la confirmación del cobro."))
      .toBe("Se cerró la ventana de pago antes de recibir la confirmación del cobro.");
    expect(paymentErrorText(undefined, "No se pudo registrar la compra.")).toBe("No se pudo registrar la compra.");
  });

  it("recorta un mensaje desconocido muy largo sin inventar nada", () => {
    const out = paymentErrorText("x".repeat(400));
    expect(out.length).toBeLessThanOrEqual(182);
    expect(out.startsWith("xxxx")).toBe(true);
  });

  it("nunca invita a volver a intentar ni dice que se ignora la causa", () => {
    for (const raw of ["Your card was declined.", "card_declined", "Ocurrió un error", "No pudimos completar el pago. Inténtalo de nuevo.", "La tarjeta fue rechazada. Prueba con otra."]) {
      expect(paymentErrorText(raw)).not.toMatch(/int[eé]ntalo de nuevo|intenta de nuevo|prueba con otra|sin decir la causa/i);
    }
  });

  it("500 genérico de GafaPay: el error interno sigue el idioma del checkout (ES/EN/FR)", () => {
    const raw = stripe("Falla inesperada. Intente luego. App\\Libraries\\Payments\\Stripe\\StripeHelper::createCustomer(): Argument #3 ($error) must be of type string, null given");
    expect(paymentErrorText(raw, undefined, storeCreditCopy("es-MX"))).toBe("El procesador de pago tuvo un error interno.");
    expect(paymentErrorText(raw, undefined, storeCreditCopy("en"))).toBe("The payment processor had an internal error.");
    expect(paymentErrorText(raw, undefined, storeCreditCopy("fr-CA"))).toBe("Le processeur de paiement a rencontré une erreur interne.");
    expect(paymentErrorText(stripe("ERROR-07: Falla inesperada"), undefined, storeCreditCopy("en"))).toBe("The payment processor had an internal error (ERROR-07).");
  });
});
