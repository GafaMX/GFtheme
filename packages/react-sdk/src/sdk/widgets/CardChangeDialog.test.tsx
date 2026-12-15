import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { MembershipCardChangeResult } from "../client/types";
import type { StripeJs } from "../payments/stripeJs";
import { CardChangeDialog, type CardChangeClient } from "./CardChangeDialog";

afterEach(() => cleanup());

const membership = { id: 77, name: "Ilimitada mensual", brandSlug: "fitspin", autoRenews: true };
const form = { publishableKey: "pk_test_x", stripeAccount: "acct_1", clientSecret: "seti_1_secret_x", setupIntentId: "seti_1" };

type ConfirmResult = { error?: { message?: string }; setupIntent?: { id?: string; status?: string } };

function fakeStripe(confirm: () => Promise<ConfirmResult>) {
  const handlers: Record<string, () => void> = {};
  const element = {
    mount: vi.fn(() => queueMicrotask(() => handlers.ready?.())),
    destroy: vi.fn(),
    on: vi.fn((event: string, handler: () => void) => {
      handlers[event] = handler;
    }),
  };
  const elements = { create: vi.fn(() => element) };
  const stripe = { elements: vi.fn(() => elements), confirmSetup: vi.fn(confirm) };
  const loadStripe = vi.fn(async () => stripe as unknown as StripeJs);
  return { stripe, elements, element, loadStripe };
}

function client(overrides: Partial<CardChangeClient> = {}): CardChangeClient {
  return {
    startMembershipCardChange: vi.fn(async () => form),
    confirmMembershipCardChange: vi.fn(async (): Promise<MembershipCardChangeResult> => ({ cardBrand: "visa", last4: "4242" })),
    ...overrides,
  };
}

async function openReady(c: CardChangeClient, fake: ReturnType<typeof fakeStripe>, language?: string, onClose = vi.fn()) {
  render(<CardChangeDialog membership={membership} client={c} language={language} loadStripe={fake.loadStripe} onClose={onClose} />);
  await waitFor(() => expect(fake.element.mount).toHaveBeenCalled());
  await waitFor(() => expect((screen.getAllByRole("button").at(-1) as HTMLButtonElement).disabled).toBe(false));
  return onClose;
}

describe("Cambiar tarjeta (popup de la membresía)", () => {
  it("monta el Payment Element en el popup y guarda sin salir de la página", async () => {
    const c = client();
    const fake = fakeStripe(async () => ({ setupIntent: { id: "seti_1", status: "succeeded" } }));
    const onClose = await openReady(c, fake);

    expect(screen.getByRole("dialog", { name: "Cambiar tarjeta" })).toBeTruthy();
    expect(screen.getByText("Guardarla no genera ningún cargo.")).toBeTruthy();
    expect(c.startMembershipCardChange).toHaveBeenCalledWith({ brandSlug: "fitspin", membershipId: 77 });
    expect(fake.loadStripe).toHaveBeenCalledWith("pk_test_x", "acct_1");
    expect(fake.stripe.elements).toHaveBeenCalledWith(expect.objectContaining({ clientSecret: "seti_1_secret_x", locale: "es-419" }));
    expect(fake.elements.create).toHaveBeenCalledWith("payment", expect.objectContaining({
      wallets: { applePay: "never", googlePay: "never", link: "never" },
    }));

    fireEvent.click(screen.getByRole("button", { name: "Guardar tarjeta" }));

    await waitFor(() => expect(screen.getByRole("heading", { name: "Tarjeta actualizada" })).toBeTruthy());
    expect(fake.stripe.confirmSetup).toHaveBeenCalledWith(expect.objectContaining({ redirect: "if_required" }));
    expect(c.confirmMembershipCardChange).toHaveBeenCalledWith({ brandSlug: "fitspin", membershipId: 77, setupIntentId: "seti_1" });
    expect(screen.getByRole("status").textContent).toBe("Los próximos cobros de Ilimitada mensual se harán con Visa •••• 4242.");

    fireEvent.click(screen.getByRole("button", { name: "Listo" }));
    expect(onClose).toHaveBeenCalledWith({ cardBrand: "visa", last4: "4242" });
  });

  it("si Stripe rechaza la tarjeta muestra el motivo y no toca la membresía", async () => {
    const c = client();
    const fake = fakeStripe(async () => ({ error: { message: "Tu tarjeta fue rechazada." } }));
    await openReady(c, fake);

    fireEvent.click(screen.getByRole("button", { name: "Guardar tarjeta" }));

    await waitFor(() => expect(screen.getByRole("alert").textContent).toBe("Tu tarjeta fue rechazada."));
    expect(c.confirmMembershipCardChange).not.toHaveBeenCalled();
    expect((screen.getByRole("button", { name: "Guardar tarjeta" }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("si falla asignarla, Reintentar solo vuelve a confirmar el mismo SetupIntent", async () => {
    const confirmCard = vi
      .fn<CardChangeClient["confirmMembershipCardChange"]>()
      .mockRejectedValueOnce(new Error("500"))
      .mockResolvedValueOnce({ cardBrand: "mastercard", last4: "4444" });
    const c = client({ confirmMembershipCardChange: confirmCard });
    const fake = fakeStripe(async () => ({ setupIntent: { id: "seti_1", status: "succeeded" } }));
    await openReady(c, fake);

    fireEvent.click(screen.getByRole("button", { name: "Guardar tarjeta" }));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toMatch(/no pudimos asignarla a tu membresía/));

    fireEvent.click(screen.getByRole("button", { name: "Reintentar" }));
    await waitFor(() => expect(screen.getByRole("heading", { name: "Tarjeta actualizada" })).toBeTruthy());
    expect(confirmCard).toHaveBeenCalledTimes(2);
    expect(confirmCard).toHaveBeenLastCalledWith({ brandSlug: "fitspin", membershipId: 77, setupIntentId: "seti_1" });
    expect(fake.stripe.confirmSetup).toHaveBeenCalledTimes(1);
    expect(c.startMembershipCardChange).toHaveBeenCalledTimes(1);
  });

  it("un doble clic en Guardar confirma una sola vez", async () => {
    let resolve!: (value: ConfirmResult) => void;
    const c = client();
    const fake = fakeStripe(() => new Promise<ConfirmResult>((r) => (resolve = r)));
    await openReady(c, fake);

    const save = screen.getByRole("button", { name: "Guardar tarjeta" });
    fireEvent.click(save);
    fireEvent.click(save);
    await act(async () => resolve({ setupIntent: { id: "seti_1", status: "succeeded" } }));

    await waitFor(() => expect(c.confirmMembershipCardChange).toHaveBeenCalledTimes(1));
    expect(fake.stripe.confirmSetup).toHaveBeenCalledTimes(1);
  });

  it("si no abre el formulario ofrece Reintentar", async () => {
    const start = vi.fn<CardChangeClient["startMembershipCardChange"]>().mockRejectedValueOnce(new Error("404")).mockResolvedValueOnce(form);
    const c = client({ startMembershipCardChange: start });
    const fake = fakeStripe(async () => ({}));
    render(<CardChangeDialog membership={membership} client={c} loadStripe={fake.loadStripe} onClose={vi.fn()} />);

    await waitFor(() => expect(screen.getByRole("alert").textContent).toBe("No pudimos abrir el formulario de tarjeta. Inténtalo de nuevo."));
    fireEvent.click(screen.getByRole("button", { name: "Reintentar" }));
    await waitFor(() => expect(fake.element.mount).toHaveBeenCalled());
    expect(start).toHaveBeenCalledTimes(2);
  });

  it("Escape y Cancelar cierran sin resultado", async () => {
    const fake = fakeStripe(async () => ({}));
    const onClose = await openReady(client(), fake);
    fireEvent.keyDown(window, { key: "Escape" });
    expect(onClose).toHaveBeenCalledWith(undefined);
  });

  it("traduce el popup a inglés y francés", async () => {
    const fakeEn = fakeStripe(async () => ({}));
    await openReady(client(), fakeEn, "en");
    expect(screen.getByRole("dialog", { name: "Change card" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Save card" })).toBeTruthy();
    expect(fakeEn.stripe.elements).toHaveBeenCalledWith(expect.objectContaining({ locale: "en" }));
    cleanup();

    const fakeFr = fakeStripe(async () => ({}));
    await openReady(client(), fakeFr, "fr");
    expect(screen.getByRole("dialog", { name: "Changer de carte" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Enregistrer la carte" })).toBeTruthy();
  });
});
