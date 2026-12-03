import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { storeCreditCopy } from "../cart/storeCredit";
import { CheckoutRegistrationNotice } from "./CheckoutRegistrationNotice";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it.each([
  ["es", "No vuelvas a pagar.", "Copiar", "Registrar compra"],
  ["en", "Do not pay again.", "Copy", "Register purchase"],
  ["fr", "Ne payez pas une deuxième fois.", "Copier", "Enregistrer l’achat"],
])("mantiene el aviso en %s y copia la referencia completa", async (locale, warning, copyLabel, registerLabel) => {
  vi.useFakeTimers();
  const writeText = vi.fn(async (_reference: string) => undefined);
  vi.stubGlobal("navigator", { clipboard: { writeText } });
  const reference = "2b346e42-f878-4b57-beaf-bc90dff33125";
  const copy = storeCreditCopy(locale);
  const onRegister = vi.fn();
  render(<CheckoutRegistrationNotice
    reference={reference}
    charged
    historyUnverified={false}
    copy={copy}
    action={copy.registerPurchase}
    context={copy.registerCreditContext}
    busy={false}
    onRegister={onRegister}
  />);

  act(() => vi.advanceTimersByTime(15_000));
  const notice = screen.getByRole("alert");
  expect(notice.textContent).toContain(warning);
  expect(notice.textContent).toContain("2b346e42…3125");
  expect(notice.textContent).not.toContain(reference);
  await act(async () => fireEvent.click(screen.getByRole("button", { name: copyLabel })));
  expect(writeText).toHaveBeenCalledWith(reference);
  expect(screen.getByRole("status").textContent).toBe(copy.copiedReference);
  const register = screen.getByRole("button", { name: registerLabel, description: copy.registerCreditContext });
  fireEvent.click(register);
  expect(onRegister).toHaveBeenCalledOnce();
});
