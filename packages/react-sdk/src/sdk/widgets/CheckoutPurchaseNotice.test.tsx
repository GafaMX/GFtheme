import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { storeCreditCopy } from "../cart/storeCredit";
import { CheckoutPurchaseNotice } from "./CheckoutPurchaseNotice";

const reference = "12345678-1234-1234-1234-123456789abc:enrollment";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("checkout purchase notice", () => {
  it.each([
    ["es", "No vuelvas a pagar; ya recibimos tu cobro.", "Copiar", "Referencia copiada."],
    ["en", "Please don’t pay again. We’ve received your payment.", "Copy", "Reference copied."],
    ["fr", "Ne payez pas à nouveau. Nous avons reçu votre paiement.", "Copier", "Référence copiée."],
  ])("shows a short reference and copies the full reference in %s", async (language, warning, copyLabel, copied) => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal("navigator", { clipboard: { writeText } });

    render(<CheckoutPurchaseNotice reference={reference} charged copy={storeCreditCopy(language)} />);

    expect(screen.getByText(warning).tagName).toBe("STRONG");
    expect(screen.getByText("12345678")).toBeTruthy();
    expect(document.body.textContent).not.toContain(reference);
    fireEvent.click(screen.getByRole("button", { name: copyLabel }));
    expect(await screen.findByText(copied)).toBeTruthy();
    expect(writeText).toHaveBeenCalledExactlyOnceWith(reference);
  });
});
