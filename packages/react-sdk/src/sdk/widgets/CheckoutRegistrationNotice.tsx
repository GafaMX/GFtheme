import { useId, useState } from "react";
import type { storeCreditCopy } from "../cart/storeCredit";

export function CheckoutRegistrationNotice({
  reference, charged, historyUnverified, copy, action, context, busy, onRegister,
}: {
  reference: string;
  charged: boolean;
  historyUnverified: boolean;
  copy: ReturnType<typeof storeCreditCopy>;
  action: string;
  context?: string;
  busy: boolean;
  onRegister: () => void;
}) {
  const contextId = useId();
  const [copyStatus, setCopyStatus] = useState<"copied" | "failed">();
  const shortReference = reference.length > 18 ? `${reference.slice(0, 8)}…${reference.slice(-4)}` : reference;

  async function copyReference() {
    try {
      await navigator.clipboard.writeText(reference);
      setCopyStatus("copied");
    } catch {
      setCopyStatus("failed");
    }
  }

  return (
    <div className="gafa-checkout-pay-retry gafa-checkout-registration">
      <div className="gafa-checkout-registration__notice" role="alert">
        {charged ? (
          <>
            <p><strong>{copy.doNotPayAgain}</strong></p>
            <p>{copy.chargedNotRegistered}</p>
          </>
        ) : null}
        {!charged || historyUnverified ? <p>{copy.purchaseUnconfirmed}</p> : null}
        <p className="gafa-checkout-registration__reference">
          {copy.purchaseReference(copyStatus === "failed" ? reference : shortReference)}
        </p>
      </div>
      <button type="button" className="gafa-sdk-button gafa-sdk-button--secondary" onClick={() => void copyReference()}>
        {copy.copyReference}
      </button>
      {copyStatus ? <p role="status">{copyStatus === "copied" ? copy.copiedReference : copy.copyReferenceFailed}</p> : null}
      {context ? <p id={contextId}>{context}</p> : null}
      <button
        type="button"
        className="gafa-sdk-button"
        aria-describedby={context ? contextId : undefined}
        disabled={busy || historyUnverified}
        onClick={onRegister}
      >
        {busy ? copy.registeringPurchase : action}
      </button>
    </div>
  );
}
