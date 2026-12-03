import { captureHostSentryError } from "../client/apiError";

export class CheckoutRegistrationIssue extends Error {
  constructor(
    readonly reference: string,
    readonly charged: boolean,
  ) {
    super("Purchase registration unresolved");
  }
}

export function reportChargedNotRegistered(detail: {
  reference: string;
  brandSlug: string;
  locationSlug: string;
  stage: string;
}) {
  const error = new Error("Card charged but store credit purchase was not registered");
  error.name = "GafaCheckoutChargedNotRegistered";
  if (captureHostSentryError(error, detail)) return;
  console.error("[gafa-sdk] Checkout charged but not registered", detail);
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent("gafa:checkout-charged-not-registered", { detail }));
  }
}
