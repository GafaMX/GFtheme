import React, { useEffect, useId, useState } from "react";
import { ambiguousStoreCreditInput, formatStoreCreditMoney, parseStoreCredit, storeCreditCopy } from "../cart/storeCredit";
import type { MoneyCurrency } from "../cart/money";

export function CheckoutStoreCredit({
  balance,
  max,
  requested,
  amount,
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
  requested: number;
  amount: number;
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
  const active = requested > 0 || draft !== null;
  const displayDraft = draft !== null && !(minimumNotice && parseStoreCredit(draft, formatter) > amount);
  const money = (value: number) => formatStoreCreditMoney(value, currency, formatter);
  const available = `${copy.available}: ${money(balance)}`;
  const allUsed = requested === max;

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
        {active ? <strong aria-hidden="true">−{money(amount)}</strong> : null}
      </label>
      {active ? (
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
              aria-describedby={showMax ? `${hintId} ${maxId}` : hintId}
              value={displayDraft ? draft : formatter.format(amount)}
              onChange={(event) => {
                const value = event.target.value;
                const numericDraft = /^[\d.,\s]*$/.test(value) ? value : "";
                const next = parseStoreCredit(numericDraft, formatter);
                setDraft(next > max || ambiguousStoreCreditInput.test(numericDraft.replace(/\s/g, "")) ? null : numericDraft);
                setShowMax(next > max);
                onChange(Math.min(next, max));
              }}
              onBlur={() => setDraft(null)}
            />
            <span aria-hidden="true">{currency.suffix || currency.code}</span>
          </div>
          <p id={hintId}>{available} · {total > 0 ? copy.payWithCard(money(total)) : copy.coversOrder}</p>
          {showMax ? <p id={maxId} role="status">{copy.max(money(max))}</p> : null}
          {minimumNotice ? <p role="status">{minimumNotice}</p> : null}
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
