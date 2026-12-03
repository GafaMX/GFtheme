import { useState, type MouseEvent } from "react";
import type { storeCreditCopy } from "../cart/storeCredit";

export function CheckoutPurchaseNotice({
  reference,
  charged,
  copy,
}: {
  reference: string;
  charged: boolean;
  copy: ReturnType<typeof storeCreditCopy>;
}) {
  const [copyStatus, setCopyStatus] = useState<"copied" | "failed">();

  async function copyReference(event: MouseEvent<HTMLButtonElement>) {
    const button = event.currentTarget;
    try {
      await navigator.clipboard.writeText(reference);
      setCopyStatus("copied");
      return;
    } catch {
      // Older browsers and embedded checkouts may restrict the Clipboard API.
    }

    const field = document.createElement("textarea");
    field.value = reference;
    field.style.position = "fixed";
    field.style.opacity = "0";
    field.readOnly = true;
    field.tabIndex = -1;
    button.parentElement?.append(field);
    try {
      field.select();
      setCopyStatus(document.execCommand?.("copy") ? "copied" : "failed");
    } catch {
      setCopyStatus("failed");
    } finally {
      field.remove();
      button.focus();
    }
  }

  return (
    <div className="gafa-sdk-state gafa-sdk-state--error gafa-checkout-purchase-notice">
      <div role="status">
        {charged ? <strong>{copy.alreadyCharged}</strong> : null}
        <p>{charged ? copy.chargedNotRegistered : copy.pendingPurchase}</p>
      </div>
      <div className="gafa-checkout-purchase-notice__reference">
        <span>{copy.reference} <strong>{reference.slice(0, 8)}</strong></span>
        <button
          type="button"
          className="gafa-checkout-promo__link gafa-checkout-purchase-notice__copy"
          onClick={copyReference}
        >
          {copy.copyReference}
        </button>
      </div>
      {copyStatus ? (
        <p role="status">{copyStatus === "copied" ? copy.referenceCopied : copy.referenceCopyFailed}</p>
      ) : null}
    </div>
  );
}
