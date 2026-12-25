// apps/api/src/lib/bookingDoor.ts
//
// What happened at the door of a stay: the guest paid and got a code, the owner
// tried it, and the guest came in or did not. Successful check-ins were always
// saved; wrong and refused tries are saved from here on, in the audit log and
// never with the code that was typed.

import type { Request } from "express";
import { prisma } from "@nolsaf/prisma";
import { audit } from "./audit.js";
import { classifyBookingAttempt } from "./bookingAttemptState.js";
import { getBookingValidationWindowStatus } from "./bookingValidationWindow.js";

export const CODE_TRY = "BOOKING_CODE_TRY";
/** READY: the right code was shown, and check-in was not confirmed yet. */
export type CodeTry = "WRONG" | "LOCKED" | "EARLY" | "LATE" | "USED" | "CLOSED" | "NO_ROOM" | "READY";
export type OwnerKind = CodeTry | "IN" | "OUT";
export type GuestKind = "PAID" | "CODE" | "SENT_AGAIN" | "WITH_NOLSAF" | "CANCELLED" | "UNPAID" | "PAYING" | "CHECK_PAYMENT";
export type DoorNeed = "LOCKED" | "NO_TRY" | "NOT_IN" | "NEVER_IN" | "OVERSTAY" | "CODE" | "PAYMENT";
export type Door = {
  guest: Array<{ kind: GuestKind; at: Date | null }>;
  owner: Array<{ kind: OwnerKind; at: Date | null; by?: "NOLSAF" }>;
  /** Only when every try was saved can we say that the first one worked. */
  watched: boolean;
  need: DoorNeed | null;
};

const HOUR = 3_600_000, DAY = 24 * HOUR, SAME_TRY = 2 * 60_000;
const REFUSED = new Set<string>(["WRONG", "LOCKED", "EARLY", "LATE", "USED", "CLOSED", "NO_ROOM"]);
const COMING = ["CONFIRMED", "PENDING_CHECKIN"];
const DOOR_ACTIONS = [CODE_TRY, "OWNER_REQUESTED_GUEST_CHECKIN_CODE", "BOOKING_CHECKOUT_CONFIRMED"];
const dayOf = (at: Date | string) => new Date(new Date(at).getTime() + 3 * HOUR).toISOString().slice(0, 10);
/** Midnight in East Africa that starts today. */
export const startOfToday = (now: Date) => new Date(Date.parse(`${dayOf(now)}T00:00:00Z`) - 3 * HOUR);

/** Never throws and never holds up the desk. The typed code is not a parameter on purpose. */
export function saveCodeTry(req: Request, result: CodeTry, bookingId?: number | null): void {
  void (async () => {
    // Looking at the same pass twice is one try; every wrong code counts.
    if (bookingId && result !== "WRONG" && result !== "LOCKED") {
      const last = await prisma.auditLog.findFirst({ where: { entity: "BOOKING", entityId: bookingId, action: CODE_TRY, createdAt: { gte: new Date(Date.now() - SAME_TRY) } }, orderBy: { id: "desc" }, select: { afterJson: true } });
      if ((last?.afterJson as any)?.result === result) return;
    }
    await audit(req, CODE_TRY, "BOOKING", null, { result }, bookingId ?? null);
  })().catch(() => {});
}

type Try = { at: Date; ownerId: number; result: CodeTry; bookingId: number | null };
type Stay = { id: number; ownerId: number; checkIn: Date; checkOut: Date; usedAt: Date | null };

/**
 * A wrong code does not say whose it was. It belongs to the guest the owner
 * brought in within the hour, or to the only guest due that day. Otherwise it
 * stays with the owner and is never put on a guest.
 */
export function placeTry(one: Try, stays: Stay[], tries: Try[]): number | null {
  if (one.bookingId) return one.bookingId;
  const at = one.at.getTime(), mine = stays.filter((s) => s.ownerId === one.ownerId);
  const next = [
    ...mine.filter((s) => s.usedAt).map((s) => ({ id: s.id, at: s.usedAt!.getTime() })),
    ...tries.filter((t) => t.ownerId === one.ownerId && t.bookingId && t.result === "READY").map((t) => ({ id: t.bookingId!, at: t.at.getTime() })),
  ].filter((n) => n.at >= at && n.at - at <= HOUR).sort((a, b) => a.at - b.at)[0];
  if (next) return next.id;
  const day = dayOf(one.at), due = mine.filter((s) => dayOf(s.checkIn) <= day && day <= dayOf(s.checkOut) && (!s.usedAt || s.usedAt.getTime() > at));
  return due.length === 1 ? due[0].id : null;
}

async function readTries(db: any, bookings: any[]): Promise<Try[]> {
  const ids = bookings.map((b) => b.id), owners = [...new Set(bookings.map((b) => b.property?.ownerId ?? b.property?.owner?.id).filter(Boolean))];
  const from = new Date(Math.min(...bookings.map((b) => +new Date(b.checkIn))) - DAY), to = new Date(Math.max(...bookings.map((b) => +new Date(b.checkOut))) + 2 * DAY);
  const select = { actorId: true, entityId: true, afterJson: true, createdAt: true }, latest = { orderBy: { id: "desc" as const }, take: 1000 };
  const [known, loose] = await Promise.all([
    db.auditLog.findMany({ where: { entity: "BOOKING", entityId: { in: ids }, action: CODE_TRY }, select, ...latest }),
    owners.length ? db.auditLog.findMany({ where: { action: CODE_TRY, entityId: null, actorId: { in: owners }, createdAt: { gte: from, lte: to } }, select, ...latest }) : [],
  ]);
  return [...known, ...loose].map((row: any) => ({ at: new Date(row.createdAt), ownerId: row.actorId, result: row.afterJson?.result as CodeTry, bookingId: row.entityId ?? null }));
}

/** Tries that name no booking are placed among everything their owner had at the time. */
async function placed(db: any, tries: Try[]): Promise<Try[]> {
  const loose = tries.filter((t) => !t.bookingId);
  if (!loose.length) return tries;
  const times = loose.map((t) => t.at.getTime()), owners = [...new Set(loose.map((t) => t.ownerId))];
  const [rows, ready] = await Promise.all([
    db.booking.findMany({
      where: { property: { ownerId: { in: owners } }, status: { in: [...COMING, "CHECKED_IN", "CHECKED_OUT"] }, checkIn: { lte: new Date(Math.max(...times) + DAY) }, checkOut: { gte: new Date(Math.min(...times) - DAY) } },
      select: { id: true, checkIn: true, checkOut: true, property: { select: { ownerId: true } }, code: { select: { usedAt: true } } }, take: 2000,
    }),
    db.auditLog.findMany({ where: { action: CODE_TRY, entityId: { not: null }, actorId: { in: owners }, createdAt: { gte: new Date(Math.min(...times)), lte: new Date(Math.max(...times) + HOUR) } }, select: { actorId: true, entityId: true, afterJson: true, createdAt: true }, take: 2000 }),
  ]);
  const stays: Stay[] = rows.map((s: any) => ({ id: s.id, ownerId: s.property.ownerId, checkIn: s.checkIn, checkOut: s.checkOut, usedAt: s.code?.usedAt ? new Date(s.code.usedAt) : null }));
  const named: Try[] = ready.map((row: any) => ({ at: new Date(row.createdAt), ownerId: row.actorId, result: row.afterJson?.result, bookingId: row.entityId }));
  return tries.map((t) => ({ ...t, bookingId: placeTry(t, stays, named) }));
}

export function doorOf(b: any, tries: Try[], events: Array<{ action: string; at: Date; outcome?: string }>, waitingCode: boolean, now: Date): Door {
  const status = String(b.status).toUpperCase(), invoices: any[] = b.invoices ?? [], attempt = classifyBookingAttempt(b, now), code = b.code;
  const guest: Door["guest"] = [];
  const paid = invoices.map((inv) => inv.paidAt).filter(Boolean).map((at) => new Date(at)).sort((x, y) => +x - +y)[0] ?? null;
  if (attempt) guest.push({ kind: attempt.needsReview ? "CHECK_PAYMENT" : ["AWAITING_PAYMENT", "PAYMENT_PROCESSING"].includes(attempt.state) ? "PAYING" : "UNPAID", at: new Date(b.createdAt) });
  else if (paid || code) guest.push({ kind: "PAID", at: paid });
  if (code) guest.push({ kind: "CODE", at: code.generatedAt ? new Date(code.generatedAt) : null });
  for (const e of events) if (e.action === "OWNER_REQUESTED_GUEST_CHECKIN_CODE") guest.push({ kind: e.outcome === "SENT" ? "SENT_AGAIN" : "WITH_NOLSAF", at: e.at });
  if (["CANCELED", "CANCELLED"].includes(status)) guest.push({ kind: "CANCELLED", at: b.canceledAt ? new Date(b.canceledAt) : null });

  const came = status === "CHECKED_IN" || status === "CHECKED_OUT", inAt = code?.usedAt ? new Date(code.usedAt) : null;
  const before = tries.filter((t) => !(came && t.result === "USED") && !(inAt && t.at > inAt)).sort((x, y) => +x.at - +y.at);
  // A right code that was then used is the check-in itself.
  const owner: Door["owner"] = before.filter((t, i) => t.result !== "READY" || (!came && before[i + 1]?.result !== "READY")).map((t) => ({ kind: t.result, at: t.at }));
  if (came) {
    owner.push({ kind: "IN", at: inAt, ...(inAt && code?.usedByOwner ? {} : { by: "NOLSAF" as const }) });
    if (!inAt) delete owner[owner.length - 1].by;
  }
  if (status === "CHECKED_OUT") owner.push({ kind: "OUT", at: events.find((e) => e.action === "BOOKING_CHECKOUT_CONFIRMED")?.at ?? null });

  const today = dayOf(now), refused = owner.filter((e) => REFUSED.has(e.kind));
  let need: DoorNeed | null = null;
  if (attempt?.needsReview) need = "PAYMENT";
  else if (status === "CHECKED_IN" && today > dayOf(b.checkOut)) need = "OVERSTAY";
  else if (COMING.includes(status)) {
    const last = owner[owner.length - 1];
    if (waitingCode) need = "CODE";
    else if (today > dayOf(b.checkOut)) need = "NEVER_IN";
    else if (last?.kind === "LOCKED" && now.getTime() - last.at!.getTime() < DAY) need = "LOCKED";
    else if (today > dayOf(b.checkIn)) need = refused.length || last ? "NOT_IN" : "NO_TRY";
  }
  return { guest, owner, watched: before.length > 0, need };
}

/** One read for a page of bookings. Each needs status, dates, code, invoices, createdAt and its owner. */
export async function doorsFor(db: any, bookings: any[], now = new Date()): Promise<Map<number, Door>> {
  if (!bookings.length) return new Map();
  const ids = bookings.map((b) => b.id);
  const [tries, rows, asked] = await Promise.all([
    readTries(db, bookings).then((all) => placed(db, all)),
    db.auditLog.findMany({ where: { entity: "BOOKING", entityId: { in: ids }, action: { in: DOOR_ACTIONS.slice(1) } }, select: { entityId: true, action: true, afterJson: true, createdAt: true }, orderBy: { id: "asc" }, take: 1000 }),
    openCodeRequests(db, ids),
  ]);
  return new Map(bookings.map((b) => [b.id, doorOf(b, tries.filter((t) => t.bookingId === b.id), rows.filter((r: any) => r.entityId === b.id).map((r: any) => ({ action: r.action, at: new Date(r.createdAt), outcome: r.afterJson?.outcome })), asked.has(b.id), now)]));
}

async function openCodeRequests(db: any, ids?: number[]): Promise<Set<number>> {
  // Before that table exists there is nothing waiting.
  const rows = await db.guestCodeRequest.findMany({ where: { status: { in: ["NEEDS_REVIEW", "UNREACHABLE"] }, ...(ids ? { bookingId: { in: ids } } : {}) }, select: { bookingId: true }, take: 500 }).catch(() => []);
  return new Set(rows.map((r: any) => r.bookingId));
}

/** Every booking an admin should look at now, by the same rules as `need` above. */
export async function bookingsInNeed(db: any, now = new Date()): Promise<number[]> {
  const today = startOfToday(now), id = { select: { id: true }, take: 500 };
  const [late, over, unpaid, asked, locks] = await Promise.all([
    db.booking.findMany({ where: { status: { in: COMING }, checkIn: { lt: today } }, orderBy: { checkIn: "desc" }, ...id }),
    db.booking.findMany({ where: { status: "CHECKED_IN", checkOut: { lt: today } }, orderBy: { checkOut: "desc" }, ...id }),
    db.booking.findMany({ where: { status: "NEW", invoices: { some: { OR: [{ status: { in: ["PAID", "CUSTOMER_PAID", "PROCESSING"] } }, { paymentEvents: { some: { status: "SUCCESS" } } }] } } }, orderBy: { id: "desc" }, take: 500, select: { id: true, status: true, createdAt: true, invoices: { select: { status: true, receiptNumber: true, paymentEvents: { where: { status: "SUCCESS" }, select: { status: true } } } } } }),
    openCodeRequests(db),
    db.auditLog.findMany({ where: { action: CODE_TRY, createdAt: { gte: new Date(now.getTime() - DAY) } }, select: { actorId: true, entityId: true, afterJson: true, createdAt: true }, orderBy: { id: "desc" }, take: 1000 }),
  ]);
  const locked: Try[] = locks.filter((r: any) => r.afterJson?.result === "LOCKED").map((r: any) => ({ at: new Date(r.createdAt), ownerId: r.actorId, result: "LOCKED", bookingId: r.entityId ?? null }));
  const maybe = [...new Set([...asked, ...(await placed(db, locked)).map((t) => t.bookingId).filter((one): one is number => one != null)])];
  // A lock or a request that the guest has since got past is over.
  const still = maybe.length ? await db.booking.findMany({ where: { id: { in: maybe }, status: { in: COMING } }, ...id }) : [];
  return [...new Set<number>([...late, ...over, ...unpaid.filter((b: any) => classifyBookingAttempt(b, now)?.needsReview), ...still].map((b: any) => b.id))];
}

/** How an owner did with codes lately: right ones and refused wrong ones. */
export async function ownerCodeHabit(db: any, ownerId: number, now = new Date()): Promise<{ days: number; right: number; wrong: number }> {
  const createdAt = { gte: new Date(now.getTime() - 30 * DAY) };
  const [right, rows] = await Promise.all([
    db.auditLog.count({ where: { actorId: ownerId, action: "BOOKING_CHECKIN_CONFIRMED", createdAt } }),
    db.auditLog.findMany({ where: { actorId: ownerId, action: CODE_TRY, createdAt }, select: { afterJson: true }, take: 2000 }),
  ]);
  return { days: 30, right, wrong: rows.filter((r: any) => ["WRONG", "LOCKED"].includes(r.afterJson?.result)).length };
}

/** Which refusal the date window means. */
export const windowTry = (checkIn: Date, checkOut: Date): CodeTry | null => ({ BEFORE_CHECKIN: "EARLY", AFTER_CHECKOUT: "LATE", INVALID_DATES: null, IN_WINDOW: null } as const)[getBookingValidationWindowStatus(new Date(checkIn), new Date(checkOut), new Date()).status];
