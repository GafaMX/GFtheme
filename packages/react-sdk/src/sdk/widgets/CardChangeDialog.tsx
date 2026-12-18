import { useEffect, useId, useRef, useState } from "react";
import type { GafaClient, MembershipCardChangeForm, MembershipCardChangeResult, UserMembership } from "../client/types";
import { loadStripeJs, type StripeJs, type StripeJsElements } from "../payments/stripeJs";
import { mergeStripeAppearance } from "../payments/stripeCardStyle";
import { useGafaThemeOptional } from "../theme/theme";
import { parseSdkLang } from "./bookedMeeting";
import { cardChangeCopy, formatCardLabel } from "./cardChangeCopy";
import { firstFocusable, trapTabKey } from "./focusTrap";
import { CloseIcon } from "./sdkIcons";

export type CardChangeClient = Required<Pick<GafaClient, "startMembershipCardChange" | "confirmMembershipCardChange">>;

export type CardChangeDialogProps = {
  membership: UserMembership & { brandSlug: string };
  client: CardChangeClient;
  language?: string;
  /** `result` solo llega cuando la tarjeta quedó asignada a la membresía. */
  onClose(result?: MembershipCardChangeResult): void;
  /** Tests: sustituye la carga de Stripe.js. */
  loadStripe?: (publishableKey: string, stripeAccount?: string) => Promise<StripeJs>;
};

type Phase = "loading" | "load-error" | "ready" | "saving" | "finish-error" | "done";

/** El tipo que regresa confirmSetup sin depender de @stripe/stripe-js. */
type ConfirmSetupResult = {
  error?: { message?: string };
  setupIntent?: { id?: string; status?: string };
};

/** Lo que el diálogo necesita de Stripe Elements: confirmar y liberar. */
type MountedPayment = {
  confirm(): Promise<ConfirmSetupResult>;
  destroy(): void;
};

/**
 * Popup de «Cambiar tarjeta». El socio no sale de la página: el Payment Element
 * de Stripe se monta aquí y el SetupIntent se confirma con
 * `redirect: "if_required"` (solo 3DS abre la ventana del banco encima).
 * Guardar no cobra. Al terminar, gafa.fit deja esa tarjeta para la renovación.
 */
export function CardChangeDialog({ membership, client, language, onClose, loadStripe = loadStripeJs }: CardChangeDialogProps) {
  const lang = parseSdkLang(language);
  const t = cardChangeCopy[lang];
  const scheme = useGafaThemeOptional()?.scheme ?? "light";
  const titleId = useId();
  const textId = useId();
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const hostRef = useRef<HTMLDivElement | null>(null);
  const paymentRef = useRef<MountedPayment | null>(null);
  const setupIdRef = useRef<string | null>(null);
  // El estado llega tarde en React: un doble clic pasaría dos veces sin este candado.
  const busyRef = useRef(false);
  const [phase, setPhase] = useState<Phase>("loading");
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<MembershipCardChangeResult | null>(null);
  const [attempt, setAttempt] = useState(0);
  const interaction = useRef({ onClose, result, phase });
  interaction.current = { onClose, result, phase };

  const { brandSlug, id: membershipId } = membership;

  useEffect(() => {
    let cancelled = false;
    let payment: MountedPayment | null = null;
    setPhase("loading");
    setReady(false);
    setError(null);

    const fail = () => {
      if (cancelled) return;
      setError(t.loadError);
      setPhase("load-error");
    };

    (async () => {
      const form: MembershipCardChangeForm = await client.startMembershipCardChange({ brandSlug, membershipId });
      if (cancelled) return;
      setupIdRef.current = form.setupIntentId;
      const stripe = await loadStripe(form.publishableKey, form.stripeAccount);
      if (cancelled || !hostRef.current) return;
      const elements: StripeJsElements = stripe.elements({
        clientSecret: form.clientSecret,
        appearance: mergeStripeAppearance({}, scheme),
        // es-419: «Vencimiento», no el «Fecha de caducidad» de España.
        locale: lang === "es" ? "es-419" : lang,
      });
      // Solo los campos de tarjeta, como en el diseño: sin Link ni wallets. El
      // texto de arriba ya dice que la tarjeta queda para los cobros de la membresía.
      const element = elements.create("payment", {
        layout: "tabs",
        wallets: { applePay: "never", googlePay: "never", link: "never" },
        terms: { card: "never" },
      });
      element.on("loaderror", fail);
      element.on("ready", () => {
        if (cancelled) return;
        setReady(true);
      });
      payment = {
        confirm: () =>
          stripe.confirmSetup({
            elements,
            redirect: "if_required",
            confirmParams: { return_url: window.location.href },
          }) as Promise<ConfirmSetupResult>,
        destroy: () => element.destroy(),
      };
      paymentRef.current = payment;
      element.mount(hostRef.current);
      setPhase("ready");
    })().catch(fail);

    return () => {
      cancelled = true;
      paymentRef.current = null;
      payment?.destroy();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attempt, brandSlug, membershipId]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    (firstFocusable(dialog) ?? dialog).focus({ preventScroll: true });
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopImmediatePropagation();
        if (!busyRef.current) interaction.current.onClose(interaction.current.result ?? undefined);
      } else if (event.key === "Tab") {
        trapTabKey(dialog, event);
        event.stopImmediatePropagation();
      }
    };
    // Va encima de Mi cuenta, que tiene su propio manejo de teclado.
    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      window.removeEventListener("keydown", onKeyDown, true);
      previous?.focus({ preventScroll: true });
    };
  }, []);

  const finish = async (setupIntentId: string) => {
    setPhase("saving");
    setError(null);
    try {
      const done = await client.confirmMembershipCardChange({ brandSlug, membershipId, setupIntentId });
      setResult(done);
      setPhase("done");
    } catch {
      setError(t.finishError);
      setPhase("finish-error");
    } finally {
      busyRef.current = false;
    }
  };

  const save = async () => {
    if (busyRef.current) return;
    const payment = paymentRef.current;
    if (!payment || !ready) return;
    busyRef.current = true;
    setPhase("saving");
    setError(null);
    let outcome: ConfirmSetupResult;
    try {
      outcome = await payment.confirm();
    } catch {
      outcome = {};
    }
    const setupIntentId = outcome.setupIntent?.id ?? setupIdRef.current;
    if (outcome.error || outcome.setupIntent?.status !== "succeeded" || !setupIntentId) {
      // Stripe ya traduce el motivo (tarjeta rechazada, datos incompletos…).
      setError(outcome.error?.message || t.saveError);
      setPhase("ready");
      busyRef.current = false;
      return;
    }
    setupIdRef.current = setupIntentId;
    await finish(setupIntentId);
  };

  const retryFinish = () => {
    if (busyRef.current || !setupIdRef.current) return;
    busyRef.current = true;
    void finish(setupIdRef.current);
  };

  const busy = phase === "saving";
  const done = phase === "done";
  const cardLabel = result ? formatCardLabel(result.cardBrand, result.last4) : null;
  const close = () => {
    if (!busyRef.current) onClose(result ?? undefined);
  };

  return (
    <div
      className="gafa-confirm-overlay gafa-card-change-overlay"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) close();
      }}
    >
      <div
        className="gafa-card-change"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={textId}
        aria-busy={busy || undefined}
        data-phase={phase}
        tabIndex={-1}
        ref={dialogRef}
      >
        <button
          className="gafa-account-modal__close gafa-card-change__close"
          type="button"
          aria-label={t.closeAria}
          disabled={busy}
          onClick={close}
        >
          <CloseIcon />
        </button>
        <h3 id={titleId} className="gafa-card-change__title">
          {done ? t.doneTitle : t.title}
        </h3>

        {done ? (
          <p id={textId} className="gafa-card-change__text" role="status">
            {t.doneBefore}
            <strong>{membership.name}</strong>
            {cardLabel ? (
              <>
                {t.doneWithCard}
                <strong>{cardLabel}</strong>.
              </>
            ) : (
              t.doneNoCard
            )}
          </p>
        ) : (
          <p id={textId} className="gafa-card-change__text">
            {t.introBefore}
            <strong>{membership.name}</strong>
            {t.introAfter}
          </p>
        )}

        {!done ? (
          <div
            className="gafa-card-change__pay"
            data-ready={ready ? "true" : undefined}
            hidden={phase === "finish-error"}
          >
            {!ready && phase !== "load-error" ? (
              <div className="gafa-card-change__skel" role="status">
                <span className="gafa-sr-only">{t.loading}</span>
                <span className="gafa-skeleton gafa-card-change__skel-field" aria-hidden="true" />
                <span className="gafa-card-change__skel-row" aria-hidden="true">
                  <span className="gafa-skeleton gafa-card-change__skel-field" />
                  <span className="gafa-skeleton gafa-card-change__skel-field" />
                </span>
              </div>
            ) : null}
            <div ref={hostRef} className="gafa-card-change__element" data-testid="gafa-card-change-element" />
          </div>
        ) : null}

        {error ? (
          <p className="gafa-sdk-state gafa-sdk-state--error" role="alert">
            {error}
          </p>
        ) : null}

        {!done ? (
          <p className="gafa-card-change__note">
            <LockIcon />
            {t.noCharge}
          </p>
        ) : null}

        <div className="gafa-confirm__actions gafa-card-change__actions" data-single={done ? "true" : undefined}>
          {done ? (
            <button className="gafa-sdk-button" type="button" onClick={close}>
              {t.close}
            </button>
          ) : (
            <>
              <button className="gafa-sdk-button gafa-sdk-button--secondary" type="button" disabled={busy} onClick={close}>
                {t.cancel}
              </button>
              {phase === "load-error" ? (
                <button className="gafa-sdk-button" type="button" onClick={() => setAttempt((value) => value + 1)}>
                  {t.retry}
                </button>
              ) : phase === "finish-error" ? (
                <button className="gafa-sdk-button" type="button" onClick={retryFinish}>
                  {t.retry}
                </button>
              ) : (
                <button className="gafa-sdk-button" type="button" disabled={busy || !ready} onClick={() => void save()}>
                  {busy ? t.saving : t.save}
                </button>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

export function CardIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <rect x="3" y="5.5" width="18" height="13" rx="2.5" stroke="currentColor" strokeWidth="1.8" />
      <path d="M3 10h18M7 15h3" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  );
}

function LockIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <rect x="5" y="11" width="14" height="9" rx="2" stroke="currentColor" strokeWidth="1.8" />
      <path d="M8 11V8a4 4 0 0 1 8 0v3" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  );
}
