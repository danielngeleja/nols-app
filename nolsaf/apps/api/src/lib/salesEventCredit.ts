/**
 * Event stays: which event a booking came from (docs/SALES_DISTRIBUTION.md,
 * Event stays). Small on purpose: it is called while a guest books, so it must
 * answer "no event" when the event tables are not there yet.
 */

/** Most of NoLSAF's commission a sharer may ever get on a stay another partner signed. */
export const MAX_SHARER_RATE = 15;

/**
 * "Nobody's link": a guest who reached the event through NoLSAF itself. Kept in
 * the partner column of the event tables, where no partner has this number, so
 * such a visit can be counted but can never earn anybody anything.
 */
export const NOLSAF_ITSELF = 0;

/**
 * An owner looking at an event's page for owners. Kept in the same column below
 * zero, so it is never counted among guests: -1 when nobody sent them, else
 * the partner who did (-1 minus their number).
 */
export const ownersPageOf = (partnerId = NOLSAF_ITSELF) => -1 - partnerId;
export const isOwnersPage = (partnerId: number) => partnerId < NOLSAF_ITSELF;

/**
 * Audit note for an owner an event's owner page brought: { visitRequestId, place }
 * when they asked for a visit, { propertyId, ownerId } when they listed by
 * themselves, and partnerId when a partner's link sent them.
 */
export const OWNER_ACTION = "SALES_EVENT_OWNER";

/** The event tables or their client are not deployed yet. */
export function eventTablesMissing(error: any): boolean {
  return error?.code === "P2021" || error?.code === "P2022";
}

/** The last event page, and the city on it, from which this visit opened this stay. */
export async function eventOfStay(db: any, visitId: number, propertyId: number): Promise<{ eventId: number; placeId: number | null } | null> {
  if (!db.salesEventOpen) return null;
  try {
    const row = await db.salesEventOpen.findFirst({ where: { visitId, propertyId }, orderBy: { openedAt: "desc" }, select: { eventId: true, placeId: true } });
    return row ? { eventId: row.eventId, placeId: row.placeId ?? null } : null;
  } catch (error) {
    if (!eventTablesMissing(error)) console.warn("[sales-events] visit unavailable:", (error as any)?.message);
    return null;
  }
}

/** Note the event on a booking already credited to the partner, with the event's share as it stands now. */
export async function recordEventBooking(db: any, input: { bookingId: number; eventId: number; placeId: number | null; visitId: number; partnerId: number; propertyId: number }): Promise<void> {
  try {
    const event = await db.salesEvent.findUnique({ where: { id: input.eventId }, select: { sharerRatePercent: true } });
    await db.salesEventBooking.create({ data: { ...input, sharerRatePercent: event?.sharerRatePercent ?? null } });
  } catch (error: any) {
    if (error?.code !== "P2002") console.warn("[sales-events] booking report unavailable:", error?.message || String(error));
  }
}

/** Reporting only: a booking by a guest who came to the event without a partner's link. Call it after the partner's credit, which wins. */
export async function recordOwnEventBooking(db: any, token: unknown, bookingId: number, now = Date.now()): Promise<boolean> {
  if (typeof token !== "string" || !/^[a-f0-9]{32}$/.test(token) || !db.salesEventBooking) return false;
  try {
    const visit = await db.salesPortfolioVisit.findUnique({ where: { token } });
    if (!visit || visit.partnerId !== NOLSAF_ITSELF || now - new Date(visit.firstOpenedAt).getTime() > 30 * 86_400_000) return false;
    const [booking, credited] = await Promise.all([
      db.booking.findUnique({ where: { id: bookingId }, select: { propertyId: true } }),
      db.salesEventBooking.findUnique({ where: { bookingId }, select: { partnerId: true } }),
    ]);
    const event = booking && !credited ? await eventOfStay(db, visit.id, booking.propertyId) : null;
    if (!event) return false;
    await recordEventBooking(db, { bookingId, ...event, visitId: visit.id, partnerId: NOLSAF_ITSELF, propertyId: booking.propertyId });
    return true;
  } catch (error) {
    if (!eventTablesMissing(error)) console.warn("[sales-events] own booking report unavailable:", (error as any)?.message);
    return false;
  }
}

/**
 * Percent of NoLSAF's commission this partner earns for sharing a stay another
 * partner signed, or 0. A read that fails for any other reason throws, so the
 * earning is tried again instead of being refused for good.
 */
export async function eventSharerRate(tx: any, bookingId: number, partnerId: number): Promise<number> {
  if (!tx.salesEventBooking) return 0;
  try {
    const row = await tx.salesEventBooking.findUnique({ where: { bookingId }, select: { partnerId: true, sharerRatePercent: true } });
    const rate = row?.partnerId === partnerId ? Number(row.sharerRatePercent ?? 0) : 0;
    return Number.isFinite(rate) && rate > 0 ? Math.min(rate, MAX_SHARER_RATE) : 0;
  } catch (error) {
    if (eventTablesMissing(error)) return 0;
    throw error;
  }
}
