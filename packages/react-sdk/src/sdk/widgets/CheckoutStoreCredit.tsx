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
  invalid,
  onChange,
  onInvalidChange,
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
  invalid: boolean;
  onChange: (amount: number) => void;
  onInvalidChange: (invalid: boolean) => void;
}) {
  const fieldId = useId();
  const hintId = `${fieldId}-hint`;
  const invalidId = `${fieldId}-invalid`;
  const maxId = `${fieldId}-max`;
  const [draft, setDraft] = useState<string | null>(null);
  const [showMax, setShowMax] = useState(false);
  const active = requested > 0;
  const showField = active || draft !== null;
  const money = (value: number) => formatStoreCreditMoney(value, currency, formatter);
  const available = `${copy.available}: ${money(balance)}`;
  const allUsed = requested === max && !invalid;
  const minimumId = `${fieldId}-minimum`;

  useEffect(() => {
    setDraft((current) => max > 0 && current !== null && !parseStoreCredit(current, formatter) ? current : null);
    setShowMax(false);
  }, [max, formatter]);

  function clearDraft() {
    setDraft(null);
    setShowMax(false);
    onInvalidChange(false);
  }

  return (
    <div className="gafa-checkout-credit" data-active={active} data-disabled={max <= 0}>
      <label className="gafa-check-row gafa-checkout-credit__toggle">
        <input
          className="gafa-check-input"
          type="checkbox"
          checked={active}
          disabled={max <= 0 || locked}
          onChange={(event) => {
            clearDraft();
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
                clearDraft();
                onChange(max);
              }}
            >
              {copy.useAll}
            </button>
          </div>
          <div className="gafa-checkout-credit__field" data-invalid={invalid || undefined}>
            <span aria-hidden="true">{currency.prefix}</span>
            <input
              id={fieldId}
              type="text"
              inputMode="decimal"
              autoComplete="off"
              disabled={locked || max <= 0}
              aria-invalid={invalid || undefined}
              aria-describedby={[hintId, invalid && invalidId, showMax && maxId, minimumNotice && minimumId].filter(Boolean).join(" ")}
              value={draft !== null && (invalid || requested === amount) ? draft : formatter.format(amount)}
              onChange={(event) => {
                const value = event.target.value;
                const parsed = parseStoreCredit(value, formatter);
                onInvalidChange(!parsed);
                if (!parsed) {
                  setDraft(value);
                  setShowMax(false);
                  return;
                }
                const aboveMax = parsed.amount > max;
                setDraft(aboveMax || parsed.amount === 0 ? null : parsed.display ?? value);
                setShowMax(aboveMax);
                onChange(aboveMax ? max : parsed.amount);
              }}
              onBlur={() => { if (!invalid) setDraft(null); }}
            />
            <span aria-hidden="true">{currency.suffix || currency.code}</span>
          </div>
          <p id={hintId}>{available} · {total > 0 ? copy.payWithCard(money(total)) : copy.coversOrder}</p>
          {invalid ? <p id={invalidId} className="gafa-checkout-credit__error" role="alert">{copy.invalidAmount(formatter.format(1234.5))}</p> : null}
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
