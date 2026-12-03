import React, { useEffect, useId, useState } from "react";
import { formatStoreCreditMoney, parseStoreCredit, storeCreditCopy } from "../cart/storeCredit";
import type { MoneyCurrency } from "../cart/money";

export function CheckoutStoreCredit({
  balance,
  max,
  amount,
  requested,
  total,
  minimumNotice,
  currency,
  formatter,
  copy,
  locked,
  onChange,
}: {
  balance: number;
  max: number;
  amount: number;
  requested: number;
  total: number;
  minimumNotice?: string;
  currency: MoneyCurrency;
  formatter: Intl.NumberFormat;
  copy: ReturnType<typeof storeCreditCopy>;
  locked: boolean;
  onChange: (amount: number) => void;
}) {
  const fieldId = useId();
  const hintId = `${fieldId}-hint`;
  const maxId = `${fieldId}-max`;
  const [draft, setDraft] = useState<string | null>(null);
  const [showMax, setShowMax] = useState(false);
  const active = requested > 0;
  const showField = active || draft !== null;
  const money = (value: number) => formatStoreCreditMoney(value, currency, formatter);
  const available = `${copy.available}: ${money(balance)}`;
  const allUsed = requested === max;
  const minimumId = `${fieldId}-minimum`;

  useEffect(() => {
    setDraft(null);
    setShowMax(false);
  }, [max]);

  return (
    <div className="gafa-checkout-credit" data-active={active} data-disabled={max <= 0}>
      <label className="gafa-check-row gafa-checkout-credit__toggle">
        <input
          className="gafa-check-input"
          type="checkbox"
          checked={active}
          disabled={max <= 0 || locked}
          onChange={(event) => {
            setDraft(null);
            setShowMax(false);
            onChange(event.target.checked ? max : 0);
          }}
        />
        <span className="gafa-check-box" aria-hidden="true" />
        <span className="gafa-check-row__text">{copy.title}</span>
        {amount > 0 ? <strong aria-hidden="true">−{money(amount)}</strong> : null}
      </label>
      {showField ? (
        <div className="gafa-checkout-credit__body">
          <div className="gafa-checkout-credit__label">
            <label htmlFor={fieldId}>{copy.amount}</label>
            <button
              className="gafa-checkout-promo__link gafa-checkout-credit__all"
              type="button"
              aria-disabled={allUsed || locked}
              disabled={locked}
              onPointerDown={(event) => event.preventDefault()}
              onClick={() => {
                if (allUsed || locked) return;
                setDraft(null);
                setShowMax(false);
                onChange(max);
              }}
            >
              {copy.useAll}
            </button>
          </div>
          <div className="gafa-checkout-credit__field">
            <span aria-hidden="true">{currency.prefix}</span>
            <input
              id={fieldId}
              type="text"
              inputMode="decimal"
              autoComplete="off"
              disabled={locked}
              aria-describedby={[hintId, showMax && maxId, minimumNotice && minimumId].filter(Boolean).join(" ")}
              value={requested === amount && draft !== null ? draft : formatter.format(amount)}
              onChange={(event) => {
                const value = event.target.value;
                const parsed = parseStoreCredit(value, formatter);
                const next = /^[.,]$/.test(value) ? 0 : parsed?.amount;
                const aboveMax = next !== undefined && next > max;
                // Keep an empty/zero draft editable, and remove invalid text immediately.
                setDraft(aboveMax || (next === undefined && value !== "") ? null : parsed?.display ?? value);
                setShowMax(aboveMax);
                onChange(aboveMax ? max : next ?? 0);
              }}
              onBlur={() => setDraft(null)}
            />
            <span aria-hidden="true">{currency.suffix || currency.code}</span>
          </div>
          <p id={hintId}>{available} · {total > 0 ? copy.payWithCard(money(total)) : copy.coversOrder}</p>
          {showMax ? <p id={maxId} role="status">{copy.max(money(max))}</p> : null}
          {minimumNotice ? <p id={minimumId} role="status">{minimumNotice}</p> : null}
        </div>
      ) : (
        <div className="gafa-checkout-credit__body">
          <p>{available}</p>
          {balance <= 0 ? <p>{copy.empty}</p> : null}
        </div>
      )}
    </div>
  );
}
