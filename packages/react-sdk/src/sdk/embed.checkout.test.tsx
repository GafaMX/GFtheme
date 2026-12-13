import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { useCartStore } from "./cart/cartStore";
import { createMockGafaClient } from "./client/gafaClient";
import { clearStoredToken, writeStoredToken } from "./client/tokenStorage";
import type { GafaClient, InitialPurchaseStatus } from "./client/types";
import { parseGafaSdkConfig } from "./config";
import { bootGafaSdk, type EmbedHostWindow } from "./embed";

vi.mock("./payments/gafaPay", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./payments/gafaPay")>();
  return {
    ...actual,
    loadGafaPay: vi.fn(async () => ({})),
    waitForWidgetContent: vi.fn(async () => undefined),
    mountGafaPayWidget: vi.fn<typeof actual.mountGafaPayWidget>((_runtime, container, _slug, props) => {
      const wrapper = document.createElement("div");
      wrapper.className = "gafapay-recurrente";
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = "Pago con tarjeta";
      button.onclick = () => {
        window.open("about:blank");
        props.onStartPayAction();
        props.onCheckoutOpenAction?.({ checkout_token: "checkout-test" });
      };
      wrapper.appendChild(button);
      container.appendChild(wrapper);
      return { update: () => undefined, unmount: () => wrapper.remove() };
    }),
  };
});

const host: EmbedHostWindow = { GAFA_SDK_AUTOSCAN: false };

afterEach(() => {
  act(() => host.GafaThemeSDK?.unmountAll());
  delete host.GafaThemeSDK;
  delete host.GafaSdk;
  delete host.GafaSdkReady;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  useCartStore.getState().resetAfterPurchase();
  clearStoredToken();
  document.body.replaceChildren();
  window.history.replaceState(null, "", "/");
});

it.each([false, true])("preserves an in-flight checkout across re-boot (deep link: %s)", async (withDeepLink) => {
  vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("Network disabled in checkout test"); }));
  const popup = vi.spyOn(window, "open").mockReturnValue({ closed: false } as Window);
  const mock = createMockGafaClient();
  let releaseFirstStatus!: (value: InitialPurchaseStatus) => void;
  const poll = vi.fn<NonNullable<GafaClient["pollInitialPurchaseStatus"]>>()
    .mockImplementationOnce(() => new Promise<InitialPurchaseStatus>((resolve) => { releaseFirstStatus = resolve; }))
    .mockResolvedValueOnce({ code: 1 });
  const initialPurchase = vi.fn(async () => ({ purchaseId: 88, checkoutToken: "checkout-test" }));
  const reservatePurchase = vi.fn(mock.reservatePurchase!);
  const client: GafaClient = {
    ...mock,
    async getCheckoutConfig(payload) {
      return {
        ...(await mock.getCheckoutConfig!(payload)),
        paymentMethods: [{ id: 9, name: "Recurrente", slug: "recurrente" }],
        termsConditionsLink: undefined,
        gafapayClientId: "fake-id",
        gafapayClientSecret: "fake-secret",
      };
    },
    initialPurchase,
    pollInitialPurchaseStatus: poll,
    reservatePurchase,
  };

  const calendar = document.body.appendChild(document.createElement("div"));
  const config = parseGafaSdkConfig({ companyId: 1, analyticsEnabled: false, language: "es" });
  const runtime = { client };
  const completed = vi.fn();
  const sdk = await act(async () => {
    const instance = bootGafaSdk({ ...config, disableOpenInBrowserBanner: false }, document, host, runtime);
    writeStoredToken("signed-in-test");
    useCartStore.getState().addItem({
      id: 1,
      type: "combo",
      name: "1 clase",
      price: 330,
      priceLabel: "$330",
      brandSlug: "demo-studio",
      locationSlug: "roma-norte",
    });
    instance.mountCalendar(calendar);
    instance.openCheckout({
      brandSlug: "demo-studio",
      locationSlug: "roma-norte",
      skipCatalog: true,
      onCompleted: completed,
    });
    return instance;
  });

  const checkout = await screen.findByRole("dialog", {}, { timeout: 3_000 });
  const pay = await waitFor(() => {
    const button = within(checkout).getAllByRole<HTMLButtonElement>("button", { name: /pagar/i })[0];
    expect(button.disabled).toBe(false);
    return button;
  }, { timeout: 3_000 });
  fireEvent.click(pay);
  await waitFor(() => expect(poll).toHaveBeenCalledOnce(), { timeout: 3_000 });
  const roots = [...document.querySelectorAll('[data-gafa-sdk-root="1"]')];
  const calendarContent = calendar.firstElementChild;
  expect(calendarContent).not.toBeNull();

  const openings = vi.fn();
  const cartBeforeReboot = useCartStore.getState().lines;
  sdk.on("buq:checkout:opening", openings);
  if (withDeepLink) window.history.replaceState(null, "", "/?paquete=1");
  const rebooted = await act(async () =>
    bootGafaSdk({ ...config, disableOpenInBrowserBanner: true }, document, host, runtime),
  );
  expect(calendar.firstElementChild).toBe(calendarContent);
  expect(rebooted).toBe(sdk);
  const rootsAfterReboot = document.querySelectorAll('[data-gafa-sdk-root="1"]');
  expect(rootsAfterReboot).toHaveLength(roots.length);
  roots.forEach((root, index) => expect(rootsAfterReboot[index]).toBe(root));
  expect(screen.getByRole("dialog")).toBe(checkout);
  expect(poll).toHaveBeenCalledOnce();
  expect(openings).not.toHaveBeenCalled();
  expect(useCartStore.getState().lines).toBe(cartBeforeReboot);

  await act(async () => releaseFirstStatus({ code: 0 }));
  await waitFor(() => expect(completed).toHaveBeenCalledWith(expect.objectContaining({ purchaseId: 88 })), {
    timeout: 5_000,
  });
  if (withDeepLink) {
    await waitFor(() => expect(openings).toHaveBeenCalledOnce());
    expect(window.location.search).toBe("");
  } else {
    await screen.findByText(/gracias por tu compra/i, {}, { timeout: 5_000 });
  }
  expect(poll).toHaveBeenCalledTimes(2);
  expect(poll.mock.calls[0]).toEqual(poll.mock.calls[1]);
  expect(poll).toHaveBeenLastCalledWith(expect.objectContaining({ pendingPurchaseId: 88, checkoutToken: "checkout-test" }));
  expect(initialPurchase).toHaveBeenCalledOnce();
  expect(popup).toHaveBeenCalledOnce();
  expect(reservatePurchase).not.toHaveBeenCalled();
}, 15_000);
