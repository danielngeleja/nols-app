import { prisma } from "@nolsaf/prisma";

export type CheckoutRecord = { at: Date; rating: number | null; note: string | null };

const HOUR = 3_600_000;
const EAT = 3 * HOUR;

/**
 * Who belongs on Departures: everyone due before the end of today in Tanzania,
 * and, late in the evening, everyone due in the next 7 hours.
 */
export function departuresUntil(now = Date.now()): Date {
  const endOfToday = (Math.floor((now + EAT) / (24 * HOUR)) + 1) * 24 * HOUR - EAT;
  return new Date(Math.max(now + 7 * HOUR, endOfToday - 1));
}

/**
 * When each stay was really checked out, and what the owner said about the
 * guest. Read from the check-out itself (or the front desk's own record), never
 * from the booking's last change: a later refund or edit is not a late guest.
 * A stay with no such record is left out.
 */
export async function checkoutRecords(bookingIds: number[]): Promise<Map<number, CheckoutRecord>> {
  const found = new Map<number, CheckoutRecord>();
  if (!bookingIds.length) return found;
  const [events, desk] = await Promise.all([
    prisma.auditLog.findMany({
      where: { entity: "BOOKING", entityId: { in: bookingIds }, action: "BOOKING_CHECKOUT_CONFIRMED" },
      select: { entityId: true, createdAt: true, afterJson: true }, orderBy: { id: "asc" },
    }),
    prisma.reservation.findMany({
      where: { bookingId: { in: bookingIds }, checkedOutAt: { not: null } },
      select: { bookingId: true, checkedOutAt: true },
    }),
  ]);
  for (const event of events) {
    if (event.entityId == null || found.has(event.entityId)) continue;
    const after = (event.afterJson && typeof event.afterJson === "object" ? event.afterJson : {}) as { rating?: unknown; feedback?: unknown };
    const rating = Number(after.rating);
    found.set(event.entityId, {
      at: event.createdAt,
      rating: rating >= 1 && rating <= 5 ? Math.round(rating) : null,
      note: typeof after.feedback === "string" && after.feedback.trim() ? after.feedback.trim() : null,
    });
  }
  for (const row of desk) {
    if (row.bookingId != null && row.checkedOutAt && !found.has(row.bookingId)) found.set(row.bookingId, { at: row.checkedOutAt, rating: null, note: null });
  }
  return found;
}

const MONTH = /^20\d{2}-(0[1-9]|1[0-2])$/;

/** The first moment of a "2026-12" month and of the next one, in Tanzania. */
export function monthBounds(month: string): { start: Date; end: Date } | null {
  if (!MONTH.test(month)) return null;
  const [year, number] = month.split("-").map(Number);
  return { start: new Date(Date.UTC(year, number - 1, 1) - EAT), end: new Date(Date.UTC(year, number, 1) - EAT) };
}

/** "2026-12" for a moment, in Tanzania. */
export const monthOf = (at: Date | number) => new Date(new Date(at).getTime() + EAT).toISOString().slice(0, 7);

/** This month and the ones before it, oldest first. */
export function lastMonths(count: number, now = Date.now()): string[] {
  const here = new Date(now + EAT);
  return Array.from({ length: count }, (_, i) => new Date(Date.UTC(here.getUTCFullYear(), here.getUTCMonth() - (count - 1 - i), 1)).toISOString().slice(0, 7));
}
