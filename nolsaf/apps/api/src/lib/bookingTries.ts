// apps/api/src/lib/bookingTries.ts
//
// The people behind a booking funnel: where each one stopped and how it ended.
// Contacts are never part of a try; an admin opens them one guest at a time and
// that opening is recorded (routes/admin.performance.highlights.ts).

import type { BookingOutcome, InsightBooking, classifyInsightBooking } from "./bookingInsights.js";
import { channelOf } from "./gatewayFees.js";

/** Where the guest stands on the way: started, at payment, paid, arrived. */
export type TrySpot = 0 | 1 | 2 | 3;
export type TryEnd = "LEFT" | "FAILED" | "UNPAID" | "PAYING" | "CHECK" | "CANCELLED" | "COMING" | "LATE" | "INSIDE" | "STAYED";
export type Classified = ReturnType<typeof classifyInsightBooking> & { booking: InsightBooking };

const PAID_INVOICE = new Set(["APPROVED", "PAID"]);
const DAY_MS = 86_400_000;

export function trySpot({ booking, outcome }: Pick<Classified, "booking" | "outcome">): TrySpot {
  if (outcome === "RECEIVED") return String(booking.status).toUpperCase() === "CONFIRMED" ? 2 : 3;
  const invoices = booking.invoices ?? [];
  // Cancelled after paying: the guest did get that far.
  if (outcome === "CANCELLED" && invoices.some((inv) => PAID_INVOICE.has(String(inv.status).toUpperCase()))) return 2;
  return invoices.length ? 1 : 0;
}

export function tryEnd(row: Classified, now: Date): TryEnd {
  const status = String(row.booking.status).toUpperCase();
  const ended: Record<BookingOutcome, () => TryEnd> = {
    CANCELLED: () => "CANCELLED",
    PAYING: () => (row.needsReview ? "CHECK" : "PAYING"),
    NOT_PAID: () => (row.paymentFailed ? "FAILED" : row.booking.invoices?.length ? "UNPAID" : "LEFT"),
    RECEIVED: () => (status === "CHECKED_OUT" ? "STAYED" : status === "CHECKED_IN" ? "INSIDE" : now.getTime() - new Date(row.booking.checkIn).getTime() > DAY_MS ? "LATE" : "COMING"),
  };
  return ended[row.outcome]();
}

/** The same guest, by account or by phone when there is no account. */
const guestKey = (b: InsightBooking) => (b.userId ? `u${b.userId}` : b.guestPhone ? `p${b.guestPhone.replace(/\D/g, "").slice(-9)}` : null);

/** `rows` newest first. `line` counts how many got at least as far as each point. */
export function bookingTries(rows: Classified[], now: Date, limit: number) {
  const line = [0, 0, 0, 0];
  const seen = new Map<string, { times: number; paid: boolean }>();
  const all = rows.map((row) => {
    const spot = trySpot(row), key = guestKey(row.booking), later = key ? seen.get(key) : undefined;
    for (let i = 0; i <= spot; i += 1) line[i] += 1;
    // Rows come newest first, so what is already seen happened after this try.
    const paidLater = Boolean(later?.paid) && row.outcome !== "RECEIVED";
    if (key) seen.set(key, { times: (later?.times ?? 0) + 1, paid: Boolean(later?.paid) || row.outcome === "RECEIVED" });
    return { row, spot, key, paidLater };
  });
  return {
    line,
    lost: Math.round(rows.reduce((sum, row) => sum + (row.outcome === "NOT_PAID" ? Number(row.booking.totalAmount ?? 0) || 0 : 0), 0)),
    tries: all.slice(0, limit).map(({ row, spot, key, paidLater }) => {
      const b = row.booking, invoice = (b.invoices ?? []).find((inv) => inv.paymentMethod);
      const used = invoice?.paymentMethod ? channelOf(invoice.paymentMethod) : (b.invoices ?? []).flatMap((inv) => inv.paymentEvents ?? []).find((event) => event.paymentChannel)?.paymentChannel ?? null;
      return {
        bookingId: b.id, propertyId: b.propertyId, spot, end: tryEnd(row, now), outcome: row.outcome, method: used, paidLater,
        times: key ? seen.get(key)!.times : 1, createdAt: b.createdAt, checkIn: b.checkIn,
        nights: Math.max(1, Math.round((new Date(b.checkOut).getTime() - new Date(b.checkIn).getTime()) / DAY_MS)), amount: Math.round(Number(b.totalAmount ?? 0) || 0),
      };
    }),
  };
}
