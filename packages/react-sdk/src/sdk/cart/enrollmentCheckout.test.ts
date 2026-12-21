import { describe, expect, it, vi } from "vitest";
import type { CartLine } from "./cartStore";
import { ENROLLMENT_CHARGE_FAILED_MESSAGE, parseMembershipEnrollment } from "./membershipEnrollment";
import { runSplitEnrollmentCheckout, type EnrollmentReservatePayload } from "./enrollmentCheckout";

const config = parseMembershipEnrollment({
  comboId: 3491,
  membershipIds: [1271],
})!;

const silver: CartLine = {
  key: "the-base:membership:1271",
  id: 1271,
  type: "membership",
  name: "Silver",
  price: 85,
  priceLabel: "85€",
  amount: 1,
  brandSlug: "the-base",
};

const fee: CartLine = {
  key: "the-base:combo:3491",
  id: 3491,
  type: "combo",
  name: "Inscripción · solo primer pago",
  price: 30,
  priceLabel: "30€",
  amount: 1,
  brandSlug: "the-base",
  role: "enrollment",
  locked: true,
};

describe("runSplitEnrollmentCheckout", () => {
  it("registra la membresía con suscripción y la matrícula como cobro único", async () => {
    const reservate = vi.fn(async () => ({ purchaseId: 1 }));
    const chargeEnrollment = vi.fn(async () => ({ message: { token: "enroll" } }));
    const result = await runSplitEnrollmentCheckout({
      config,
      lines: [silver, fee],
      membershipPayment: { message: { token: "mem" }, subscriptionId: "sub_1", recurringPayment: true },
      reservate,
      chargeEnrollment,
      discountCode: "Familia10",
    });
    expect(result.enrollmentOk).toBe(true);
    expect(reservate).toHaveBeenCalledTimes(2);
    expect(reservate.mock.calls[0][0].lines).toEqual([silver]);
    expect(reservate.mock.calls[0][0].subscribe).toBe(true);
    expect(reservate.mock.calls[0][0].discountCode).toBe("Familia10");
    expect(reservate.mock.calls[1][0].lines).toEqual([fee]);
    expect(reservate.mock.calls[1][0].subscribe).toBe(false);
    expect(reservate.mock.calls[1][0].discountCode).toBeNull();
    expect(chargeEnrollment).toHaveBeenCalledTimes(1);
  });

  it("registra la matrícula cubierta por crédito sin cargar la tarjeta guardada", async () => {
    const reservate = vi.fn(async () => 0);
    const chargeEnrollment = vi.fn(async () => ({ message: { token: "enroll" } }));
    const result = await runSplitEnrollmentCheckout({
      config,
      lines: [silver, fee],
      membershipPayment: { message: { token: "mem" }, subscriptionId: "sub_1", recurringPayment: true },
      membershipStoreCredit: 5,
      enrollmentStoreCredit: 30,
      reservate,
      chargeEnrollment,
    });
    expect(result.enrollmentOk).toBe(true);
    expect(result.enrollmentTotal).toBe(0);
    expect(reservate).toHaveBeenNthCalledWith(1, expect.objectContaining({
      lines: [silver],
      usedStoreCredit: 5,
    }));
    expect(reservate).toHaveBeenNthCalledWith(2, expect.objectContaining({
      lines: [fee],
      paymentData: undefined,
      usedStoreCredit: 30,
    }));
    expect(chargeEnrollment).not.toHaveBeenCalled();
  });

  it("no repite la membresía tras un timeout aunque solo la matrícula use crédito", async () => {
    const reservate = vi.fn(async (_payload: EnrollmentReservatePayload) => 0)
      .mockRejectedValueOnce(new Error("Timeout"));
    const chargeEnrollment = vi.fn(async () => ({ message: { token: "enroll" } }));
    await expect(runSplitEnrollmentCheckout({
      config,
      lines: [silver, fee],
      membershipPayment: { message: { token: "mem" } },
      enrollmentStoreCredit: fee.price,
      reservate,
      chargeEnrollment,
    })).rejects.toThrow("Timeout");

    expect(reservate).toHaveBeenCalledOnce();
    expect(reservate.mock.calls[0][0]).toMatchObject({ lines: [silver], paymentData: { token: "mem" } });
    expect(reservate.mock.calls[0][0].usedStoreCredit).toBeUndefined();
    expect(chargeEnrollment).not.toHaveBeenCalled();
  });

  it("si se rechaza la matrícula, avisa sin repetir el cobro", async () => {
    const reservate = vi.fn(async () => ({ purchaseId: 1 }));
    const chargeEnrollment = vi.fn(async () => {
      throw new Error("card declined");
    });
    const result = await runSplitEnrollmentCheckout({
      config,
      lines: [silver, fee],
      membershipPayment: { message: { token: "mem" }, subscriptionId: "sub_1", recurringPayment: true },
      reservate,
      chargeEnrollment,
      logContext: {
        companyId: 204,
        userId: 4412,
        customerName: "Gabriel Test",
        customerEmail: "gabriel@buq.mx",
        membershipId: 1271,
        membershipName: "Silver",
      },
    });
    expect(result.membershipOk).toBe(true);
    expect(result.enrollmentOk).toBe(false);
    expect(chargeEnrollment).toHaveBeenCalledOnce();
    expect(result.warning).toBe(ENROLLMENT_CHARGE_FAILED_MESSAGE);
    expect(result.log).toMatch(/Inscripción no cobrada/);
    expect(result.notice?.customerEmail).toBe("gabriel@buq.mx");
    expect(result.notice?.membershipName).toBe("Silver");
    expect(result.notice?.enrollmentAmount).toBe(30);
    expect(result.notice?.error).toMatch(/card declined/);
  });

  it("no repite un cobro de matrícula tras un timeout", async () => {
    const reservate = vi.fn(async () => ({ purchaseId: 1 }));
    const chargeEnrollment = vi.fn(async () => { throw new Error("timeout"); });
    await expect(runSplitEnrollmentCheckout({
      config,
      lines: [silver, fee],
      membershipPayment: { message: { token: "mem" } },
      reservate,
      chargeEnrollment,
    })).rejects.toThrow("timeout");
    expect(chargeEnrollment).toHaveBeenCalledOnce();
    expect(reservate).toHaveBeenCalledOnce();
  });
});
