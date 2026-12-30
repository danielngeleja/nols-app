/**
 * What keeps a move from being used to take money out of NoLSAF: the first owner is asked,
 * yes needs a code from the phone of the one who says it, two people touch the money, it goes
 * back only the way it came, and the same names coming up again raise an alert.
 *
 * What the first owner said and who checked it live in the audit log, which nobody can edit.
 */
import type { Prisma } from "@prisma/client";
import { prisma } from "@nolsaf/prisma";
import { notifyAdmins } from "./notifications.js";

export class MoveConflict extends Error {}
type Db = Prisma.TransactionClient;

/** "Cannot reach them", for one booking, whatever number of moves was started. */
export const MOST_SKIPS = 2;
/** A price that went up this lately is not used for a move. */
export const RISE_DAYS = 7;
/** The same guest, owner or admin in this many moves within PATTERN_DAYS raises an alert. */
export const PATTERN = 3;
export const PATTERN_DAYS = 30;
/** CancellationRequest.policyRule of a full refund after a move that did not work out. */
export const MOVE_FAILED = "MOVE_FAILED";
const DAY = 86_400_000;

/**
 * Stops an admin who already had a hand in this from finishing it. Only when nobody else is there
 * to ask does it let them through, and says so: the caller keeps `alone` on record.
 */
export async function secondPerson(db: Pick<Db, "user">, actor: number, involved: Array<number | null | undefined>, message: string): Promise<{ alone: boolean }> {
  const names = [...new Set(involved.filter((one): one is number => one != null))];
  if (!names.includes(actor)) return { alone: false };
  const other = await db.user.findFirst({
    where: { role: "ADMIN", id: { notIn: names }, deletedAt: null, suspendedAt: null, OR: [{ isDisabled: false }, { isDisabled: null }] },
    select: { id: true },
  });
  if (other) throw new MoveConflict(message);
  return { alone: true };
}

export type OwnerWord = { said: "CANNOT_HOST" | "CAN_HOST" | null; at: Date | null; checkedAt: Date | null; checkedBy: number | null };
export const OWNER_SAYS = "RELOCATION_OWNER_SAYS", VOUCHED = "RELOCATION_VOUCH";

/** What the first owner answered about each move of a booking, and whether somebody checked it since. */
export async function ownerWords(db: Pick<Db, "auditLog">, bookingId: number): Promise<Map<number, OwnerWord>> {
  const rows = await db.auditLog.findMany({
    where: { entity: "BOOKING", entityId: bookingId, action: { in: [OWNER_SAYS, VOUCHED] } },
    orderBy: { id: "asc" },
    select: { action: true, actorId: true, afterJson: true, createdAt: true },
  });
  const words = new Map<number, OwnerWord>();
  for (const row of rows) {
    const said = row.afterJson as { caseId?: number; canHost?: boolean } | null;
    if (!said?.caseId) continue;
    const word = words.get(said.caseId) ?? { said: null, at: null, checkedAt: null, checkedBy: null };
    // An answer that comes after the check has to be looked at again.
    words.set(said.caseId, row.action === OWNER_SAYS
      ? { said: said.canHost ? "CAN_HOST" : "CANNOT_HOST", at: row.createdAt, checkedAt: null, checkedBy: null }
      : { ...word, checkedAt: row.createdAt, checkedBy: row.actorId });
  }
  return words;
}

/** How long the first owner has to answer: 15 minutes when the guest arrives within a day, else two hours. */
export const answerBy = (openedAt: Date, checkIn: Date) => new Date(+openedAt + (+checkIn - +openedAt < DAY ? 15 : 120) * 60_000);

/** Who started a move. Guests and owners can do it from their own account. */
export const startedBy = (openedBy: number, guestId: number | null | undefined, ownerId: number): "GUEST" | "OWNER" | "NOLSAF" =>
  openedBy === guestId ? "GUEST" : openedBy === ownerId ? "OWNER" : "NOLSAF";

/**
 * Why the stay may not leave the first owner yet, or null. When the guest started the move, silence
 * proves nothing: the owner has to say so, or an admin has to check with them.
 */
export function ownerHolds(word: OwnerWord | undefined, openedAt: Date, checkIn: Date, now = new Date(), byGuest = false): string | null {
  if (word?.checkedAt || word?.said === "CANNOT_HOST") return null;
  if (word?.said === "CAN_HOST") return "The first owner says they can host this guest. Keep the guest there, or have another admin check with both of them.";
  if (byGuest) return "The guest started this move and the owner has not answered. Check with the owner before the guest is moved.";
  return now < answerBy(openedAt, checkIn) ? "The first owner has not answered yet. Wait for them, or have another admin check with them." : null;
}

/** Places whose price went up, or whose discount went down, in the last days. */
export async function raisedLately(db: Pick<Db, "propertyPriceChange">, propertyIds: number[], now = new Date()): Promise<Set<number>> {
  if (!propertyIds.length) return new Set();
  const rows = await db.propertyPriceChange.findMany({
    where: { propertyId: { in: propertyIds }, createdAt: { gte: new Date(+now - RISE_DAYS * DAY) } },
    select: { propertyId: true, priceBefore: true, priceAfter: true, discountBefore: true, discountAfter: true },
  });
  const pays = (price: unknown, off: unknown) => Number(price) * (1 - Number(off ?? 0) / 100);
  return new Set(rows.filter((r) => r.priceBefore != null && pays(r.priceAfter, r.discountAfter) > pays(r.priceBefore, r.discountBefore)).map((r) => r.propertyId));
}

/** What is written on a settlement, so the reference can be found again. */
export const refundMark = (reference: string) => `Refund ${reference} to `;

/** Whether this reference already closed a refund anywhere: stays, moves or tours. */
export async function referenceUsed(db: Pick<Db, "cancellationRequest" | "relocationSettlement" | "tourFinancialTransaction">, reference: string): Promise<boolean> {
  const same = (one: unknown) => String(one ?? "").trim().toUpperCase() === reference.trim().toUpperCase();
  const [stay, tour, moves] = await Promise.all([
    db.cancellationRequest.findFirst({ where: { refundReference: reference }, select: { id: true } }),
    db.tourFinancialTransaction.findFirst({ where: { kind: "REFUND", reference }, select: { id: true } }),
    db.relocationSettlement.findMany({ where: { reconciliationNote: { startsWith: refundMark(reference) } }, select: { reconciliationNote: true } }),
  ]);
  return Boolean(stay || tour) || moves.some((one) => same(one.reconciliationNote?.slice(7, 7 + reference.length)));
}
export const USED_REFERENCE = "This payment reference already closed another refund. Check it at the provider.";

export type RefundTo = { method: string; number: string | null; reference: string | null; paidAt: Date | null };
/** Where the guest's money came from. A refund goes nowhere else. */
export async function refundTo(db: Pick<Db, "invoice" | "paymentEvent">, bookingId: number): Promise<RefundTo | null> {
  const bill = { bookingId, invoiceNumber: { startsWith: "INV-" } };
  const [event, invoice] = await Promise.all([
    db.paymentEvent.findFirst({
      where: { invoice: bill, status: { in: ["SUCCESS", "COMPLETED", "PAID"] } }, orderBy: { createdAt: "desc" },
      select: { provider: true, paymentChannel: true, phone: true, eventId: true, createdAt: true },
    }),
    db.invoice.findFirst({ where: { ...bill, status: { in: ["PAID", "CUSTOMER_PAID"] } }, orderBy: { id: "desc" }, select: { paymentMethod: true, paymentRef: true, paidAt: true } }),
  ]);
  if (!event && !invoice) return null;
  const channel = String(event?.paymentChannel ?? "").toUpperCase(), card = channel === "CARD" || /CORAL|CARD|VISA/i.test(`${event?.provider} ${invoice?.paymentMethod}`);
  return {
    method: card ? "The card that paid" : event?.phone ? "The mobile money number that paid" : channel === "BANK" ? "The bank account that paid" : invoice?.paymentMethod || event?.provider || "The way they paid",
    number: card ? null : event?.phone ?? null, reference: invoice?.paymentRef ?? event?.eventId ?? null, paidAt: invoice?.paidAt ?? event?.createdAt ?? null,
  };
}
/** Short enough for a note, and never the whole number. */
export const destinationOf = (to: RefundTo | null) => (to?.number ? `${to.method.toLowerCase()}, ending ${to.number.slice(-3)}` : to?.method.toLowerCase() ?? "the way they paid");

/** After a move is started or done. Best effort: it never stops the move. */
export async function watchMoves(bookingId: number, adminId: number): Promise<void> {
  try {
    const row = await prisma.bookingRelocation.findFirst({
      where: { bookingId }, orderBy: { id: "desc" },
      select: { status: true, fromOwnerId: true, originalOwner: { select: { name: true } }, booking: { select: { userId: true, guestName: true, user: { select: { name: true } } } }, offers: { where: { status: "CONFIRMED" }, select: { ownerId: true, owner: { select: { name: true } } } } },
    });
    if (!row) return;
    const since = { gte: new Date(Date.now() - PATTERN_DAYS * DAY) }, started = !row.offers.length;
    const admin = started && startedBy(adminId, row.booking.userId, row.fromOwnerId) === "NOLSAF" ? await prisma.user.findUnique({ where: { id: adminId }, select: { name: true } }) : null;
    const checks: Array<{ who: string; name: string | null | undefined; count: Promise<number> }> = started
      ? [
          ...(admin ? [{ who: "Admin", name: admin.name, count: prisma.bookingRelocation.count({ where: { openedBy: adminId, createdAt: since } }) }] : []),
          { who: "Owner losing guests", name: row.originalOwner.name, count: prisma.bookingRelocation.count({ where: { fromOwnerId: row.fromOwnerId, createdAt: since } }) },
          ...(row.booking.userId ? [{ who: "Guest", name: row.booking.guestName || row.booking.user?.name, count: prisma.bookingRelocation.count({ where: { booking: { userId: row.booking.userId }, createdAt: since } }) }] : []),
        ]
      : [{ who: "Owner receiving guests", name: row.offers[0].owner.name, count: prisma.bookingRelocationOffer.count({ where: { ownerId: row.offers[0].ownerId, status: "CONFIRMED", createdAt: since } }) }];
    for (const one of checks) {
      const count = await one.count;
      // At 3, 6, 9: enough to be seen again, not at every move.
      if (count >= PATTERN && count % PATTERN === 0) await notifyAdmins("stay_moves_pattern", { who: one.who, name: one.name || "name not saved", count, days: PATTERN_DAYS });
    }
  } catch (error: any) {
    console.warn("[relocation] The pattern check did not run", error?.message || error);
  }
}
