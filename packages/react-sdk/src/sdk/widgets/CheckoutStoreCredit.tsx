import React, { useEffect, useId, useState } from "react";
import { formatStoreCreditMoney, parseStoreCredit, storeCreditCopy } from "../cart/storeCredit";
import type { MoneyCurrency } from "../cart/money";

export function CheckoutStoreCredit({
  balance,
  max,
  requested,
  amount,
  minimumNotice,
  unavailableNotice,
  currency,
  formatter,
  copy,
  locked,
  onChange,
  invalid,
  onInvalidChange,
}: {
  balance: number;
  max: number;
  requested: number;
  amount: number;
  minimumNotice?: string;
  unavailableNotice?: string;
  currency: MoneyCurrency;
  formatter: Intl.NumberFormat;
  copy: ReturnType<typeof storeCreditCopy>;
  locked: boolean;
  onChange: (amount: number) => void;
  invalid: boolean;
  onInvalidChange: (invalid: boolean) => void;
}) {
  const fieldId = useId();
  const hintId = `${fieldId}-hint`;
  const maxId = `${fieldId}-max`;
  const errorId = `${fieldId}-error`;
  const minimumId = `${fieldId}-minimum`;
  const [draft, setDraft] = useState<string | null>(null);
  const [showMax, setShowMax] = useState(false);
  const active = requested > 0 || draft !== null;
  const displayDraft = draft !== null && (invalid || !minimumNotice || requested === amount);
  const money = (value: number) => formatStoreCreditMoney(value, currency, formatter);
  const available = <>{copy.available}: <strong>{money(balance)}</strong></>;
  const allUsed = requested === max;

  useEffect(() => {
    setDraft(null);
    setShowMax(false);
    onInvalidChange(false);
  }, [max, onInvalidChange]);

  return (
    <div className="gafa-checkout-credit" data-active={active} data-disabled={max <= 0}>
      <label className="gafa-check-row gafa-checkout-credit__toggle">
        <input
          className="gafa-check-input"
          type="checkbox"
          checked={active}
          disabled={max <= 0 || locked}
          aria-describedby={unavailableNotice ? minimumId : undefined}
          onChange={(event) => {
            setDraft(null);
            setShowMax(false);
            onInvalidChange(false);
            onChange(event.target.checked ? max : 0);
          }}
        />
        <span className="gafa-check-box" aria-hidden="true" />
        <span className="gafa-check-row__text">{copy.title}</span>
        {amount > 0 ? <strong aria-hidden="true">−{money(amount)}</strong> : null}
      </label>
      {active ? (
        <div className="gafa-checkout-credit__body">
          <div className="gafa-checkout-credit__label">
            <label htmlFor={fieldId}>{copy.amount}</label>
            <button
              className="gafa-checkout-promo__link gafa-checkout-credit__all"
              type="button"
              aria-disabled={(allUsed && !invalid) || locked}
              disabled={locked}
              onPointerDown={(event) => event.preventDefault()}
              onClick={() => {
                if ((allUsed && !invalid) || locked) return;
                setDraft(null);
                setShowMax(false);
                onInvalidChange(false);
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
              aria-describedby={[hintId, showMax && maxId, minimumNotice && minimumId, invalid && errorId].filter(Boolean).join(" ")}
              aria-invalid={invalid || undefined}
              value={displayDraft ? draft : formatter.format(amount)}
              onChange={(event) => {
                const value = event.target.value;
                const parsed = /^(?:[.,])?$/.test(value.trim()) ? { amount: 0 } : parseStoreCredit(value, formatter);
                onInvalidChange(!parsed);
                setShowMax(Boolean(parsed && parsed.amount > max));
                setDraft(parsed && parsed.amount > max ? null : parsed?.display ?? value);
                if (parsed) onChange(Math.min(parsed.amount, max));
              }}
              onBlur={() => {
                if (!invalid) setDraft(null);
              }}
            />
            <span aria-hidden="true">{currency.suffix || currency.code}</span>
          </div>
          <p id={hintId}>{available}</p>
          {showMax ? <p id={maxId} role="status">{copy.max(money(max))}</p> : null}
          {minimumNotice ? <p id={minimumId} role="status">{minimumNotice}</p> : null}
          {invalid ? <p id={errorId} className="gafa-checkout-credit__error" role="alert">{copy.invalidAmount}</p> : null}
        </div>
      ) : (
        <div className="gafa-checkout-credit__body">
          <p>{available}</p>
          {unavailableNotice ? <p id={minimumId} role="status">{unavailableNotice}</p> : null}
          {balance <= 0 ? <p>{copy.empty}</p> : null}
        </div>
      )}
    </div>
  );
}
