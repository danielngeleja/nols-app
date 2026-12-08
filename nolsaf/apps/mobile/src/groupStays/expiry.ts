const EAT_OFFSET_MS = 3 * 60 * 60 * 1000;

export function groupStayStatus(booking: {
  status: string;
  depositPaid?: boolean | null;
  depositDueAt?: string | null;
  checkIn?: string | null;
}, now: number): string {
  const status = booking.status.toUpperCase();
  if (booking.depositPaid || (status !== "PENDING" && status !== "AWAITING_DEPOSIT")) return status;
  if (status === "AWAITING_DEPOSIT" && booking.depositDueAt && Date.parse(booking.depositDueAt) <= now) return "EXPIRED";
  if (booking.checkIn) {
    const eatToday = new Date(now + EAT_OFFSET_MS);
    eatToday.setUTCHours(0, 0, 0, 0);
    if (Date.parse(booking.checkIn) < eatToday.getTime() - EAT_OFFSET_MS) return "CANCELED";
  }
  return status;
}
