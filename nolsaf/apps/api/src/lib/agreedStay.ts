// What a stay is worth when its price was agreed apart from the usual sums: a guest who
// was moved, or a stay booked for a sponsored event. What a moved stay is worth. The guest's payment never changes on the booking, so
// anything that pays or shows money for a moved stay asks here first.
import { prisma } from "@nolsaf/prisma";
import { roundMoney } from "./accommodationPayout.js";
import { eventTablesMissing } from "./salesEventCredit.js";

export type AgreedStay = {
  /** The owner's payout: as agreed when the guest was moved, or after the owner's part for the event. */
  ownerNet: number;
  /** What the guest pays for the stay in the end. Null when that is simply the booking's own total. */
  worth: number | null;
  /** What goes back to the guest because the new place is cheaper. */
  refund: number;
  /** When finance recorded that refund as sent. */
  refundedAt: Date | null;
};
type Db = Pick<typeof prisma, "bookingRelocation"> & { eventOrder?: any };

/** Only such stays are in the answer; every other booking keeps its own sums. */
export async function agreedStays(bookingIds: number[], db: Db = prisma): Promise<Map<number, AgreedStay>> {
  const found = new Map<number, AgreedStay>();
  if (!bookingIds.length) return found;
  if (db.eventOrder) {
    try {
      const orders: any[] = await db.eventOrder.findMany({ where: { bookingId: { in: bookingIds } }, select: { bookingId: true, ownerNet: true } });
      for (const order of orders) found.set(order.bookingId, { ownerNet: Number(order.ownerNet), worth: null, refund: 0, refundedAt: null });
    } catch (error) { if (!eventTablesMissing(error)) throw error; }
  }
  // A move comes after the booking, so what was agreed then wins.
  const rows = await db.bookingRelocation.findMany({
    where: { bookingId: { in: bookingIds }, status: "RELOCATED", settlement: { isNot: null } },
    select: { bookingId: true, settlement: { select: { paid: true, agreedTotal: true, estimatedOwnerNet: true, reconciledAt: true } } },
    orderBy: { id: "asc" },
  });
  for (const { bookingId, settlement: s } of rows) {
    if (!s) continue;
    const before = found.get(bookingId), back = roundMoney(Number(s.paid) - Number(s.agreedTotal));
    found.set(bookingId, {
      ownerNet: Number(s.estimatedOwnerNet), worth: Number(s.agreedTotal),
      refund: roundMoney((before?.refund ?? 0) + back), refundedAt: back > 0 ? s.reconciledAt : before?.refundedAt ?? null,
    });
  }
  return found;
}
/** The owner's bookings made for a sponsored event, for totals that are added up home by home. */
export async function eventBookingIds(ownerId: number, db: any = prisma): Promise<number[]> {
  if (!db.eventOrder) return [];
  try {
    const homes = await db.property.findMany({ where: { ownerId }, select: { id: true } });
    return homes.length ? (await db.eventOrder.findMany({ where: { propertyId: { in: homes.map((h: any) => h.id) }, contribution: { gt: 0 } }, select: { bookingId: true } })).map((o: any) => o.bookingId) : [];
  } catch (error) { if (eventTablesMissing(error)) return []; throw error; }
}
/** What an owner gives on one stay booked for a sponsored event, or null when it gives nothing. */
export async function eventShareOf(bookingId: number, db: any = prisma): Promise<{ title: string; price: number; percent: number; gives: number; receives: number } | null> {
  if (!db.eventOrder) return null;
  try {
    const order = await db.eventOrder.findUnique({ where: { bookingId } });
    if (!order || !(Number(order.contribution) > 0)) return null;
    const programme = await db.eventProgramme.findUnique({ where: { id: order.programmeId }, select: { title: true } });
    return { title: programme?.title ?? "the event", price: Number(order.stayNet), percent: Number(order.percent), gives: Number(order.contribution), receives: Number(order.ownerNet) };
  } catch (error) { if (eventTablesMissing(error)) return null; throw error; }
}
export const agreedStay = async (bookingId: number, db?: Db) => (await agreedStays([bookingId], db)).get(bookingId) ?? null;
