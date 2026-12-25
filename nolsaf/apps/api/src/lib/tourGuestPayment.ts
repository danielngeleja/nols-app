// Operator money can only come out of money the traveller paid. One rule, asked
// at every step of a tour payout: verify, approve, request and send.

type TourPaymentState = { status?: string | null; paymentStatus?: string | null; paidAt?: Date | string | null };

const upper = (value: unknown) => String(value ?? "").toUpperCase();

/** Same "paid" test as the operator's own dashboard, claims and tier. */
export const guestPaid = (booking: TourPaymentState) => upper(booking.paymentStatus) === "PAID" || Boolean(booking.paidAt);

/** Why this booking's payout must wait, or null when the traveller's money is in. */
export function guestPaymentProblem(booking: TourPaymentState): string | null {
  if (["CANCELED", "CANCELLED"].includes(upper(booking.status))) return "this booking was cancelled";
  if (upper(booking.status) === "REFUNDED" || upper(booking.paymentStatus) === "REFUNDED") return "this booking was refunded";
  return guestPaid(booking) ? null : "no guest payment on record for this booking";
}
