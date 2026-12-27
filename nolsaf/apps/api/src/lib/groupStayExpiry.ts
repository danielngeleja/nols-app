const EAT_OFFSET_MS = 3 * 60 * 60 * 1000;
export const GROUP_STAY_PAYMENT_GRACE_MS = 2 * 60 * 60 * 1000;
export const UNPAID_GROUP_STAY_STATUSES = ["PENDING", "AWAITING_DEPOSIT"];

export function startOfEatDay(now: Date): Date {
  const shifted = new Date(now.getTime() + EAT_OFFSET_MS);
  shifted.setUTCHours(0, 0, 0, 0);
  return new Date(shifted.getTime() - EAT_OFFSET_MS);
}

export function groupStayCustomerStatus(stay: {
  status: string;
  depositPaid: boolean;
  depositDueAt?: Date | null;
  checkIn?: Date | null;
}, now = new Date()): string {
  if (stay.depositPaid) return stay.status;
  if (stay.status === "AWAITING_DEPOSIT" && stay.depositDueAt && stay.depositDueAt <= now) return "EXPIRED";
  if (UNPAID_GROUP_STAY_STATUSES.includes(stay.status) && stay.checkIn && stay.checkIn < startOfEatDay(now)) return "CANCELED";
  return stay.status;
}

export function recentGroupStayPayment(stay: {
  paymentRef: string | null;
  checkoutSessionId: string | null;
  updatedAt: Date;
}, now: Date): boolean {
  return Boolean(stay.paymentRef || stay.checkoutSessionId)
    && now.getTime() - stay.updatedAt.getTime() < GROUP_STAY_PAYMENT_GRACE_MS;
}
