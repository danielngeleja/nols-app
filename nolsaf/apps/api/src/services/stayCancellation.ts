// A guest cancelling their own stay: what they would get back right now, asking for it,
// and taking the request back. Admins decide in admin.cancellations.ts.
import { customerBookingReference, customerRecordReference, matchesCustomerBookingReference, matchesCustomerRecordReference } from "../lib/customerBookingReference.js";
import { entriesOnCancel } from "../lib/eventEntries.js";
import { MOVE_FAILED } from "../lib/moveGuards.js";
import { evaluateRefundWindow, refundDeadlines } from "../lib/refundWindowPolicy.js";
import { EVENT_CALLED_OFF, guestPayment, refundCharges, refundFor } from "./cancellationDesk.js";

/** Still waiting for an answer or for money. Only one of these can exist for a stay. */
export const OPEN_REQUEST = ["SUBMITTED", "REVIEWING", "NEED_INFO", "APPROVED", "REFUND_PENDING"];
/** NoLSAF has not decided yet, so the guest may still change their mind. */
export const UNDECIDED = ["SUBMITTED", "REVIEWING", "NEED_INFO"];
export const FINAL_REQUEST = ["REFUNDED", "REJECTED", "WITHDRAWN"];
const NOT_BEGUN = ["NEW", "CONFIRMED", "PENDING_CHECKIN"], USED = ["CHECKED_IN", "CHECKED_OUT", "COMPLETED"];
export const canWithdraw = (request: { status: string; policyRule: string | null }) => UNDECIDED.includes(request.status) && request.policyRule !== MOVE_FAILED;
/** A guest who slept there cannot also have the money back. */
export const stayWasUsed = (booking: { status: string; code?: { status: string } | null } | null | undefined) => !!booking && (USED.includes(String(booking.status).toUpperCase()) || booking.code?.status === "USED");

export class CancelRefused extends Error {
  constructor(message: string, readonly status = 409) { super(message); }
}

export const STAY_SELECT = {
  id: true, userId: true, status: true, createdAt: true, checkIn: true, checkOut: true, totalAmount: true,
  code: { select: { code: true, status: true } },
  property: { select: { id: true, title: true, type: true, regionName: true, district: true, city: true, country: true } },
} as const;
export type Stay = {
  id: number; userId: number | null; status: string; createdAt: Date; checkIn: Date; checkOut: Date; totalAmount: unknown;
  code: { code: string; status: string } | null; property: { id: number; title: string; type: string | null; regionName: string | null; district: string | null; city: string | null; country?: string | null };
};
export type Eligibility = { eligible: boolean; reason?: string; refundPercent?: number; rule?: "FREE_24H_72H" | "PARTIAL_50_96H" | "AFTER_CHECKIN" | "NOT_ELIGIBLE" | "EVENT_CALLED_OFF"; nextStep?: "PLATFORM" | "EMAIL" };

export function cancelEligibility(stay: Pick<Stay, "status" | "createdAt" | "checkIn"> & { codeStatus: string | null }, now: Date): Eligibility {
  if (["CANCELED", "CANCELLED"].includes(stay.status)) return { eligible: false, reason: "This booking is already canceled." };
  if (!stay.codeStatus) return { eligible: false, reason: "Booking code is missing." };
  if (USED.includes(stay.status) || stay.codeStatus === "USED") return { eligible: false, rule: "AFTER_CHECKIN", nextStep: "EMAIL", reason: "You already checked in, so this stay can no longer be cancelled here." };
  if (!NOT_BEGUN.includes(stay.status) || stay.codeStatus !== "ACTIVE") return { eligible: false, reason: "This booking code is not active." };
  if (now >= stay.checkIn)
    return { eligible: false, rule: "AFTER_CHECKIN", nextStep: "EMAIL", reason: "Cancellations after check-in are generally not eligible for refunds. For exceptional circumstances, please contact cancellation@nolsaf.com." };
  const { tier, refundPercent } = evaluateRefundWindow({ bookedAt: stay.createdAt, startsAt: stay.checkIn, requestedAt: now });
  if (tier === "NONE") return { eligible: false, refundPercent: 0, rule: "NOT_ELIGIBLE", nextStep: "EMAIL", reason: "This booking does not qualify for platform cancellation under our policy." };
  return { eligible: true, refundPercent, rule: tier === "FULL_100" ? "FREE_24H_72H" : "PARTIAL_50_96H", nextStep: "PLATFORM" };
}

/** Everything a guest should see before deciding, from what they really paid and with the charges already taken off. */
export async function cancelQuote(db: any, stay: Stay, now = new Date()) {
  const [payment, moving, open] = await Promise.all([
    guestPayment(db, stay.id),
    db.bookingRelocation.findFirst({ where: { bookingId: stay.id, active: true }, select: { id: true } }),
    db.cancellationRequest.findFirst({ where: { bookingId: stay.id, status: { in: OPEN_REQUEST } }, orderBy: { id: "desc" }, select: { id: true, status: true, createdAt: true, userId: true } }),
  ]);
  let eligibility = cancelEligibility({ ...stay, codeStatus: stay.code?.status ?? null }, now);
  if (eligibility.eligible && moving) eligibility = { eligible: false, reason: "NoLSAF is moving this stay to another place. Answer that first: cancelling now could cost you money you should not lose." };
  else if (eligibility.eligible && !(payment.proved && payment.paid > 0))
    eligibility = { eligible: false, nextStep: "EMAIL", reason: "We cannot see a confirmed payment for this booking. Please contact cancellation@nolsaf.com." };
  // The event this stay was booked for was called off: the whole stay goes back, whenever it is asked before check-in.
  const entries = await entriesOnCancel(db, stay.id, now);
  if (entries?.calledOff && !moving && payment.proved && payment.paid > 0 && NOT_BEGUN.includes(stay.status) && stay.code?.status === "ACTIVE" && now < stay.checkIn) eligibility = { eligible: true, refundPercent: 100, rule: EVENT_CALLED_OFF, nextStep: "PLATFORM" };
  const refund = eligibility.eligible ? refundFor(payment.paid, eligibility.refundPercent ?? 0) : 0;
  const charges = refundCharges({ refund, provider: payment.method, rule: eligibility.rule ?? null, bookedAt: stay.createdAt });
  return {
    eligibility, payment, moving: Boolean(moving), open: open as { id: number; status: string; createdAt: Date; userId: number } | null,
    money: {
      paid: payment.paid, percent: eligibility.refundPercent ?? 0, refund, card: charges.cardSurcharge, admin: charges.adminCharge, back: charges.netRefundAmount,
      // What a bank or wallet takes for the transfer is only known when it is sent.
      transferFee: refund > 0 && !charges.exempt && charges.channel !== "CARD",
    },
    entries: entries?.count ? { count: entries.count, amount: entries.amount, back: entries.back } : null,
    until: refundDeadlines(stay.createdAt, stay.checkIn),
  };
}

/** The guest's own stays that have not begun. No code to type, so nobody can try codes here. */
export async function staysToCancel(db: any, userId: number, now = new Date()) {
  const stays: Stay[] = await db.booking.findMany({
    where: { userId, status: { in: NOT_BEGUN }, checkIn: { gt: now }, code: { is: { status: "ACTIVE" } } }, orderBy: { checkIn: "asc" }, take: 10, select: STAY_SELECT,
  });
  return Promise.all(stays.map(async (stay) => {
    const { eligibility, moving, open, money, until, entries } = await cancelQuote(db, stay, now);
    return {
      reference: customerBookingReference(stay.id), title: stay.property.title, place: [stay.property.district ?? stay.property.city, stay.property.regionName].filter(Boolean).join(", "),
      bookedAt: stay.createdAt, checkIn: stay.checkIn, checkOut: stay.checkOut, eligible: eligibility.eligible, reason: eligibility.reason ?? null, moving, ...money, until, entries, calledOff: eligibility.rule === EVENT_CALLED_OFF,
      open: open ? { reference: customerRecordReference("cancellation", open.id), status: open.status } : null,
    };
  }));
}

/** The guest's own stay, by its page address. Another guest's address finds nothing. */
export async function ownStay(db: any, userId: number, reference: string): Promise<Stay | null> {
  const mine: Array<{ id: number }> = await db.booking.findMany({ where: { userId }, orderBy: { id: "desc" }, take: 500, select: { id: true } });
  const id = mine.find((one) => matchesCustomerBookingReference(reference, one.id))?.id;
  return id ? db.booking.findUnique({ where: { id }, select: STAY_SELECT }) : null;
}
/** The guest's own request, by its page address or, for older app versions, its number. */
export async function ownRequestId(db: any, userId: number, key: string): Promise<number | null> {
  const mine: Array<{ id: number }> = await db.cancellationRequest.findMany({ where: { userId }, orderBy: { id: "desc" }, take: 500, select: { id: true } });
  return mine.find(({ id }) => (/^\d+$/.test(key) ? Number(key) === id : matchesCustomerRecordReference(key, "cancellation", id)))?.id ?? null;
}

/** Two taps, or two phones, must not open two refunds: the booking row is held while we look and write. */
export async function askToCancel(db: any, ask: { userId: number; stay: Stay; reason: string | null; percent: number; rule: string | null }, record: (tx: any, id: number) => Promise<void>) {
  return db.$transaction(async (tx: any) => {
    await tx.$queryRaw`SELECT id FROM booking WHERE id = ${ask.stay.id} FOR UPDATE`;
    const now = await tx.booking.findUnique({ where: { id: ask.stay.id }, select: { status: true, code: { select: { code: true, status: true } } } });
    if (!now || !NOT_BEGUN.includes(now.status) || now.code?.status !== "ACTIVE") throw new CancelRefused("This booking just changed. Open it again to see where it stands.");
    if (await tx.cancellationRequest.findFirst({ where: { bookingId: ask.stay.id, status: { in: OPEN_REQUEST } }, select: { id: true } }))
      throw new CancelRefused("A cancellation request is already pending for this booking.");
    const created = await tx.cancellationRequest.create({
      data: { bookingId: ask.stay.id, userId: ask.userId, bookingCode: now.code.code, status: "SUBMITTED", reason: ask.reason, policyEligible: true, policyRefundPercent: ask.percent, policyRule: ask.rule },
      select: { id: true, status: true, createdAt: true, policyEligible: true, policyRefundPercent: true, policyRule: true },
    });
    await record(tx, created.id);
    return created;
  }, { maxWait: 5_000, timeout: 15_000 });
}

export const USED_NOTE = "The guest checked in, so the stay went ahead and this request was closed.";
/** Giving the code at the desk is choosing to stay. An open request would only hold back the owner's money. */
export async function closeRequestsOfUsedStay(db: any, bookingId: number): Promise<number> {
  const closed = await db.cancellationRequest.updateMany({
    where: { bookingId, status: { in: UNDECIDED }, OR: [{ policyRule: null }, { policyRule: { not: MOVE_FAILED } }] }, data: { status: "WITHDRAWN", decisionNote: USED_NOTE },
  });
  return closed.count;
}
