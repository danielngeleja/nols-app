import { describe, expect, it } from "vitest";
import { guestPaymentProblem } from "./tourGuestPayment";

const paidAt = new Date("2026-12-01T00:00:00Z");
describe("the traveller's money behind a tour payout", () => {
  it("lets a paid, live booking through, by status or by payment date", () => {
    expect(guestPaymentProblem({ status: "COMPLETED", paymentStatus: "PAID", paidAt: null })).toBeNull();
    // Old rows kept the payout step in paymentStatus; the payment date still proves it.
    expect(guestPaymentProblem({ status: "COMPLETED", paymentStatus: "APPROVED", paidAt })).toBeNull();
  });
  it.each(["UNPAID", "PENDING", "FAILED", "APPROVED", "", null])("holds a booking whose payment is %s", (paymentStatus) => {
    expect(guestPaymentProblem({ status: "COMPLETED", paymentStatus, paidAt: null })).toMatch(/no guest payment/);
  });
  it("holds a cancelled or refunded booking even though it was paid", () => {
    expect(guestPaymentProblem({ status: "CANCELED", paymentStatus: "PAID", paidAt })).toMatch(/cancelled/);
    expect(guestPaymentProblem({ status: "REFUNDED", paymentStatus: "REFUNDED", paidAt })).toMatch(/refunded/);
    expect(guestPaymentProblem({ status: "COMPLETED", paymentStatus: "REFUNDED", paidAt })).toMatch(/refunded/);
  });
});
