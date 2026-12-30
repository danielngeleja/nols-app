// What a moved stay is worth. The guest's payment never changes on the booking, so
// anything that pays or shows money for a moved stay asks here first.
import { prisma } from "@nolsaf/prisma";
import { roundMoney } from "./accommodationPayout.js";

export type AgreedStay = {
  /** The new owner's payout, as agreed when the guest was moved. */
  ownerNet: number;
  /** What the guest pays for the stay in the end. */
  worth: number;
  /** What goes back to the guest because the new place is cheaper. */
  refund: number;
  /** When finance recorded that refund as sent. */
  refundedAt: Date | null;
};
type Db = Pick<typeof prisma, "bookingRelocation">;

/** Only moved stays are in the answer; every other booking keeps its own sums. */
export async function agreedStays(bookingIds: number[], db: Db = prisma): Promise<Map<number, AgreedStay>> {
  const found = new Map<number, AgreedStay>();
  if (!bookingIds.length) return found;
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
export const agreedStay = async (bookingId: number, db?: Db) => (await agreedStays([bookingId], db)).get(bookingId) ?? null;
