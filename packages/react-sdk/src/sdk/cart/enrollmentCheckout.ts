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
  const membershipResult = await input.reservate({
    lines: membershipLines,
    paymentData: input.membershipPayment.message,
    recurring: Boolean(input.membershipPayment.recurringPayment),
    subscriptionId: input.membershipPayment.subscriptionId ?? null,
    discountCode: input.discountCode ?? null,
    ...(membershipCredit > 0 ? { usedStoreCredit: membershipCredit } : {}),
    subscribe: input.autoRenew ?? true,
    setPayment: input.saveCard ?? true,
  });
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

  const covered = enrollmentCredit >= enrollmentLine.price * enrollmentLine.amount;
  let enrollmentPayment: GafaPaySuccess | undefined;
  let failure: unknown;
  try {
    enrollmentPayment = covered ? undefined : await input.chargeEnrollment();
    const result = await input.reservate({
      lines: [enrollmentLine],
      paymentData: enrollmentPayment?.message,
      recurring: false,
      subscriptionId: null,
      discountCode: null,
      ...(enrollmentCredit > 0 ? { usedStoreCredit: enrollmentCredit } : {}),
      subscribe: false,
      setPayment: false,
    });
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
    // A failed gateway call or registration may already have completed on the server.
    failure = error;
  }

  const notice = buildEnrollmentChargeFailedNotice({
    ...input.logContext,
    membershipName: input.logContext?.membershipName ?? membershipLines[0]?.name,
    membershipId: input.logContext?.membershipId ?? membershipLines[0]?.id,
    comboId: input.config.comboId,
    enrollmentAmount: enrollmentLine.price * enrollmentLine.amount,
    enrollmentAmountLabel: enrollmentLine.priceLabel,
    error: failure,
    label: enrollmentLabel(input.config, input.language),
  });
  return {
    membershipOk: true,
    enrollmentOk: false,
    enrollmentAttempted: true,
    membershipPayment: input.membershipPayment,
    enrollmentPayment,
    membershipTotal,
    warning: notice.message,
    log: notice.log,
    notice,
  };
}
