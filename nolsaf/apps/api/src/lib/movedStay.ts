// A stay that NoLSAF moved to another property: what the guest may read about it,
// and how the code that was closed by the move answers at a desk.
import { prisma } from "@nolsaf/prisma";

type Db = Pick<typeof prisma, "bookingRelocation" | "auditLog">;
const DAY = 86_400_000;

/** Where each of these stays was before, and what goes back to the guest. Nothing about why or who. */
export async function movedFrom(bookingIds: number[], db: Pick<Db, "bookingRelocation"> = prisma): Promise<Map<number, { title: string; at: Date | null; back: number; backSent: boolean }>> {
  if (!bookingIds.length) return new Map();
  const rows = await db.bookingRelocation.findMany({
    where: { bookingId: { in: bookingIds }, status: "RELOCATED" },
    select: { bookingId: true, fromTitle: true, closedAt: true, settlement: { select: { paid: true, agreedTotal: true, reconciledAt: true } } },
    orderBy: { id: "asc" },
  });
  return new Map(rows.map((row) => {
    const s = row.settlement, back = s ? Math.max(0, Number(s.paid) - Number(s.agreedTotal)) : 0;
    return [row.bookingId, { title: row.fromTitle, at: row.closedAt, back, backSent: back > 0 && !!s?.reconciledAt }];
  }));
}

/**
 * The move deletes the old code, so it can never open a door again. Its fingerprint stays in the
 * audit log, and only the two owners of the move are told what the code was.
 */
export async function movedCode(codeHash: string, ownerId: number, db: Db = prisma, now = new Date()): Promise<{ bookingId: number; error: string } | null> {
  const moves = await db.bookingRelocation.findMany({
    where: { status: "RELOCATED", closedAt: { gte: new Date(now.getTime() - 120 * DAY) }, OR: [{ fromOwnerId: ownerId }, { offers: { some: { ownerId, status: "CONFIRMED" } } }] },
    select: { bookingId: true, fromOwnerId: true },
    orderBy: { id: "desc" },
    take: 200,
  });
  if (!moves.length) return null;
  const logs = await db.auditLog.findMany({
    where: { action: "BOOKING_RELOCATED", entity: "BOOKING", entityId: { in: [...new Set(moves.map((move) => move.bookingId))] } },
    select: { entityId: true, beforeJson: true },
  });
  const log = logs.find((row) => {
    const before = row.beforeJson as { oldCodeHash?: unknown; ownerId?: unknown } | null;
    return before?.oldCodeHash === codeHash;
  });
  if (!log?.entityId) return null;
  const left = Number((log.beforeJson as { ownerId?: unknown }).ownerId) === ownerId;
  return {
    bookingId: log.entityId,
    error: left
      ? "NoLSAF moved this guest to another place, so this code no longer works here. Do not check them in. Ask them to open My Bookings for their new place."
      : "This is the guest's old code. NoLSAF moved the stay to you and gave them a new one. Ask them to open My Bookings, or ask NoLSAF to send it again.",
  };
}
