import type { GafaPaySuccess } from "../payments/gafaPay";
import type { CartLine } from "./cartStore";
import {
  buildEnrollmentChargeFailedNotice,
  enrollmentLabel,
  isEnrollmentLine,
  membershipChargeLines,
  type EnrollmentChargeFailedNotice,
  type MembershipEnrollmentConfig,
} from "./membershipEnrollment";
import { retryReservate } from "./reservateRetry";

export const ENROLLMENT_CHARGE_ATTEMPTS = 2;

export type EnrollmentReservatePayload = {
  lines: CartLine[];
  paymentData: unknown;
  recurring: boolean;
  subscriptionId: string | number | null;
  discountCode: string | null;
  usedStoreCredit?: number;
  subscribe: boolean;
  setPayment: boolean;
};

export type SplitEnrollmentResult = {
  membershipOk: boolean;
  enrollmentOk: boolean;
  enrollmentAttempted: boolean;
  membershipPayment: GafaPaySuccess;
  enrollmentPayment?: GafaPaySuccess;
  enrollmentCreditFailed?: true;
  membershipTotal?: number;
  enrollmentTotal?: number;
  warning?: string;
  log?: string;
  notice?: EnrollmentChargeFailedNotice;
};

export async function runSplitEnrollmentCheckout(input: {
  config: MembershipEnrollmentConfig;
  lines: CartLine[];
  membershipPayment: GafaPaySuccess;
  reservate: (payload: EnrollmentReservatePayload) => Promise<unknown>;
  chargeEnrollment: () => Promise<GafaPaySuccess>;
  discountCode?: string | null;
  membershipStoreCredit?: number;
  enrollmentStoreCredit?: number;
  saveCard?: boolean;
  autoRenew?: boolean;
  language?: string;
  wait?: (ms: number) => Promise<void>;
  logContext?: {
    companyId?: number;
    userId?: number;
    customerName?: string;
    customerEmail?: string;
    membershipId?: number;
    membershipName?: string;
  };
}): Promise<SplitEnrollmentResult> {
  const membershipLines = membershipChargeLines(input.lines, input.config);
  const enrollmentLines = input.lines.filter((line) => isEnrollmentLine(line, input.config));
  const enrollmentLine = enrollmentLines[0];

  const membershipCredit = input.membershipStoreCredit ?? 0;
  const enrollmentCredit = input.enrollmentStoreCredit ?? 0;
  const registerMembership = (attempt: number) =>
    input.reservate({
      lines: membershipLines,
      paymentData: input.membershipPayment.message,
      recurring: Boolean(input.membershipPayment.recurringPayment),
      subscriptionId: input.membershipPayment.subscriptionId ?? null,
      discountCode: attempt === 0 ? input.discountCode ?? null : null,
      ...(membershipCredit > 0 ? { usedStoreCredit: membershipCredit } : {}),
      subscribe: input.autoRenew ?? true,
      setPayment: input.saveCard ?? true,
    });
  const membershipResult = membershipCredit > 0
    ? await registerMembership(0)
    : await retryReservate(registerMembership);
  const membershipTotal = typeof membershipResult === "number" ? membershipResult : undefined;

  if (!enrollmentLine || enrollmentLine.price * enrollmentLine.amount <= 0) {
    return {
      membershipOk: true,
      enrollmentOk: true,
      enrollmentAttempted: false,
      membershipPayment: input.membershipPayment,
      membershipTotal,
    };
  }

  const wait = input.wait ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  let lastError: unknown;
  const covered = enrollmentCredit >= enrollmentLine.price * enrollmentLine.amount;
  for (let attempt = 0; attempt < ENROLLMENT_CHARGE_ATTEMPTS; attempt += 1) {
    let enrollmentPayment: GafaPaySuccess | undefined;
    try {
      enrollmentPayment = covered ? undefined : await input.chargeEnrollment();
      const registerEnrollment = () =>
        input.reservate({
          lines: [enrollmentLine],
          paymentData: enrollmentPayment?.message,
          recurring: false,
          subscriptionId: null,
          discountCode: null,
          ...(enrollmentCredit > 0 ? { usedStoreCredit: enrollmentCredit } : {}),
          subscribe: false,
          setPayment: false,
        });
      const result = enrollmentCredit > 0 ? await registerEnrollment() : await retryReservate(registerEnrollment);
      return {
        membershipOk: true,
        enrollmentOk: true,
        enrollmentAttempted: true,
        membershipPayment: input.membershipPayment,
        enrollmentPayment,
        membershipTotal,
        enrollmentTotal: typeof result === "number" ? result : undefined,
      };
    } catch (error) {
      lastError = error;
      if (enrollmentCredit > 0) {
        // A failed gateway response may still represent a charge. Leave both failures for history lookup.
        return {
          membershipOk: true,
          enrollmentOk: false,
          enrollmentAttempted: true,
          membershipPayment: input.membershipPayment,
          enrollmentPayment,
          membershipTotal,
          enrollmentCreditFailed: true,
        };
      }
      if (attempt + 1 < ENROLLMENT_CHARGE_ATTEMPTS) await wait(400);
    }
  }

  const notice = buildEnrollmentChargeFailedNotice({
    ...input.logContext,
    membershipName: input.logContext?.membershipName ?? membershipLines[0]?.name,
    membershipId: input.logContext?.membershipId ?? membershipLines[0]?.id,
    comboId: input.config.comboId,
    enrollmentAmount: enrollmentLine.price * enrollmentLine.amount,
    enrollmentAmountLabel: enrollmentLine.priceLabel,
    error: lastError,
    label: enrollmentLabel(input.config, input.language),
  });
  return {
    membershipOk: true,
    enrollmentOk: false,
    enrollmentAttempted: true,
    membershipPayment: input.membershipPayment,
    membershipTotal,
    warning: notice.message,
    log: notice.log,
    notice,
  };
}
