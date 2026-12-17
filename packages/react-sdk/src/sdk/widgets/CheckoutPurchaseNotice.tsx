import { useId, useState, type MouseEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import type { GafaClient } from "../client/types";
import { PurchasesPanel } from "./ProfileWidget";
import type { storeCreditCopy } from "../cart/storeCredit";

export function CheckoutPurchaseNotice({
  reference,
  charged,
  error,
  copy,
  client,
  brandSlug,
  accountId,
}: {
  reference: string;
  charged: boolean;
  /** Error claro de lo que pasó (el que ve el cliente cuando no se cobró). */
  error?: string;
  copy: ReturnType<typeof storeCreditCopy>;
  client?: GafaClient;
  brandSlug?: string;
  accountId?: number;
}) {
  const [copyStatus, setCopyStatus] = useState<"copied" | "failed">();

  const [historyOpen, setHistoryOpen] = useState(false);
  const historyId = useId();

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
        {charged ? (
          <p>{copy.chargedNotRegistered}</p>
        ) : (
          <p>{error}</p>
        )}
      </div>
      <div className="gafa-checkout-purchase-notice__reference">
        <span>{copy.reference} <strong>{reference.slice(0, 8)}</strong></span>
        <button
          type="button"
          className="gafa-checkout-promo__link gafa-checkout-purchase-notice__action"
          onClick={copyReference}
        >
          {copy.copyReference}
        </button>
      </div>
      {client && brandSlug ? (
        <>
          <button
            type="button"
            className="gafa-checkout-promo__link gafa-checkout-purchase-notice__action"
            aria-expanded={historyOpen}
            aria-controls={historyId}
            onClick={() => setHistoryOpen(!historyOpen)}
          >
            {historyOpen ? copy.hidePurchaseHistory : copy.purchaseHistory}
          </button>
          <div id={historyId} hidden={!historyOpen}>
            {historyOpen ? <CheckoutPurchaseHistory client={client} brandSlug={brandSlug} accountId={accountId} /> : null}
          </div>
        </>
      ) : null}
      {copyStatus ? (
        <p role="status">{copyStatus === "copied" ? copy.referenceCopied : copy.referenceCopyFailed}</p>
      ) : null}
    </div>
  );
}

function CheckoutPurchaseHistory({
  client,
  brandSlug,
  accountId,
}: { client: GafaClient; brandSlug: string; accountId?: number }) {
  const purchases = useQuery({
    queryKey: ["checkout", "purchase-history", brandSlug, accountId],
    queryFn: () => client.listUserPurchases(brandSlug),
    retry: false,
  });
  return (
    <PurchasesPanel
      purchases={purchases.data ?? []}
      loading={purchases.isLoading}
      error={purchases.isError}
    />
  );
}
