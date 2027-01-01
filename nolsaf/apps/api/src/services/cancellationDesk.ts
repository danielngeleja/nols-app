import { agreedStay } from "../lib/agreedStay.js";
import { adminRecordReferenceOrNull as recordRef } from "../lib/adminRecordReference.js";
import { MOVE_FAILED } from "../lib/moveGuards.js";
import { calculateRefundChannelCharges, inferRefundChannel, REFUND_CHANNEL_POLICY_VERSION } from "../lib/refundChannelCharges.js";

/** Stays and tours keep their own rules; this is the one road both walk, so one list can show them. */
export const CANCEL_STEPS = ["asked", "review", "guest", "refund", "refunded", "refused", "closed"] as const;
export type CancelStep = (typeof CANCEL_STEPS)[number];
const STEP: Record<string, CancelStep> = {
  SUBMITTED: "asked", ELIGIBLE: "asked", OPEN: "asked", REVIEWING: "review", UNDER_REVIEW: "review", ACKNOWLEDGED: "review", ESCALATED: "review", NEED_INFO: "guest",
  APPROVED: "refund", REFUND_PENDING: "refund", REFUNDED: "refunded", RESOLVED: "refunded", REJECTED: "refused",
};
/** An approval with nothing to send back is finished, not waiting for a refund. */
export const cancelStep = (status: string, refund?: unknown): CancelStep => (String(status).toUpperCase() === "APPROVED" && refund != null && Number(refund) <= 0 ? "closed" : STEP[String(status).toUpperCase()] ?? "closed");

const PAID = new Set(["PAID", "CUSTOMER_PAID"]), PAID_EVENT = ["SUCCESS", "COMPLETED", "PAID"];
/** An owner's payout claim (OINV) repeats the guest's bill at the owner's share. A refund never reads it. */
export const GUEST_BILL = { OR: [{ invoiceNumber: null }, { NOT: { invoiceNumber: { startsWith: "OINV-" } } }] };

export type GuestPayment = { paid: number; proved: boolean; receipt: string | null; reference: string | null; method: string | null; paidAt: Date | null };
/** What the guest really paid for a stay, and whether a provider proves it. */
export async function guestPayment(db: any, bookingId: number): Promise<GuestPayment> {
  const [bills, event, moved] = await Promise.all([
    db.invoice.findMany({ where: { bookingId, ...GUEST_BILL }, orderBy: { createdAt: "desc" }, select: { total: true, status: true, paymentMethod: true, paymentRef: true, receiptNumber: true, paidAt: true } }),
    db.paymentEvent.findFirst({ where: { invoice: { bookingId, ...GUEST_BILL }, eventId: { not: "" }, status: { in: PAID_EVENT } }, orderBy: { createdAt: "desc" }, select: { eventId: true, provider: true, createdAt: true } }),
    agreedStay(bookingId, db),
  ]);
  const settled = (bill: any) => PAID.has(String(bill?.status ?? "").toUpperCase()), bill = bills.find(settled) ?? bills[0] ?? null;
  return {
    // A moved guest is already owed the difference on its own. Only what is left can be refunded here.
    paid: Math.max(0, Number(bill?.total ?? 0) - (moved?.refund ?? 0)), proved: Boolean((settled(bill) && bill.paymentRef) || event?.eventId), receipt: bill?.receiptNumber ?? null,
    reference: bill?.paymentRef ?? event?.eventId ?? null, method: bill?.paymentMethod ?? event?.provider ?? null, paidAt: bill?.paidAt ?? event?.createdAt ?? null,
  };
}
export const refundFor = (paid: number, percent: number | null) => Math.round(paid * Math.max(0, Math.min(100, Number(percent ?? 0)))) / 100;

/** The event a stay was booked for will not happen: the whole stay goes back. */
export const EVENT_CALLED_OFF = "EVENT_CALLED_OFF";
/** What will be taken off the refund for the way the money goes back. */
export function refundCharges(input: { refund: number; provider: string | null; rule: string | null; bookedAt: Date | null; bankCharges?: number }) {
  return calculateRefundChannelCharges({
    grossRefundAmount: input.refund, channel: inferRefundChannel(input.provider), eligibilityCode: input.rule, actualBankCharges: input.bankCharges ?? 0,
    // The guest did nothing wrong, so nothing is taken off.
    operatorCaused: input.rule === MOVE_FAILED || input.rule === EVENT_CALLED_OFF,
    chargesAcceptedAtBooking: input.bookedAt ? input.bookedAt.toISOString().slice(0, 10) >= REFUND_CHANNEL_POLICY_VERSION : false,
  });
}

type Row = { service: "stays" | "tours"; step: CancelStep; code: string; title: string; who: string | null; askedAt: Date; movedAt: Date; percent: number | null; money: number | null; currency: string; href: string };
export type DeskAsk = { service?: string; step?: string; q?: string; page?: number; size: number };
const LIMIT = 5000, OPEN: CancelStep[] = ["asked", "review", "guest", "refund"];

/** Counts are for every request of the chosen service; the list is what was asked for, open work first. */
export async function cancellationDesk(db: any, ask: DeskAsk) {
  const newest = { orderBy: { createdAt: "desc" }, take: LIMIT };
  const [stays, tours] = await Promise.all([
    db.cancellationRequest.findMany({ ...newest, select: { id: true, status: true, bookingCode: true, policyRefundPercent: true, refundAmount: true, createdAt: true, updatedAt: true, user: { select: { name: true, email: true } }, booking: { select: { guestName: true, property: { select: { title: true } } } } } }),
    db.tourCase.findMany({ ...newest, where: { type: "CANCELLATION" }, select: { id: true, status: true, resolutionAmount: true, createdAt: true, updatedAt: true, booking: { select: { bookingCode: true, title: true, guestName: true, guestEmail: true, currency: true, customer: { select: { name: true, email: true } } } }, events: { where: { type: "ELIGIBILITY_CALCULATED" }, orderBy: { createdAt: "desc" }, take: 1, select: { data: true } } } }),
  ]);
  const all: Array<Row & { find: string }> = [];
  const add = (row: Row, email?: string | null) => all.push({ ...row, find: [row.code, row.title, row.who, email].filter(Boolean).join(" ").toLowerCase() });
  for (const one of stays) add({
    service: "stays", step: cancelStep(one.status), code: one.bookingCode, title: one.booking?.property?.title ?? "Stay", who: one.user?.name || one.booking?.guestName || null, askedAt: one.createdAt, movedAt: one.updatedAt,
    percent: one.policyRefundPercent, money: one.refundAmount == null ? null : Number(one.refundAmount), currency: "TZS", href: `/admin/cancellations/${recordRef("cancellation", one.id) ?? one.id}`,
  }, one.user?.email);
  for (const one of tours) {
    const policy = (one.events[0]?.data ?? {}) as { refundPercent?: number };
    add({
      service: "tours", step: cancelStep(one.status, one.resolutionAmount), code: one.booking?.bookingCode ?? "", title: one.booking?.title || "Tour", who: one.booking?.customer?.name || one.booking?.guestName || null, askedAt: one.createdAt, movedAt: one.updatedAt,
      percent: policy.refundPercent ?? null, money: one.resolutionAmount == null ? null : Number(one.resolutionAmount), currency: one.booking?.currency || "TZS", href: `/admin/cancellations/tours/${recordRef("tour-case", one.id) ?? one.id}`,
    }, one.booking?.customer?.email ?? one.booking?.guestEmail);
  }
  const services = { stays: stays.length, tours: tours.length }, steps = Object.fromEntries(CANCEL_STEPS.map((step) => [step, 0])) as Record<CancelStep, number>, owed: Record<string, number> = {};
  const here = all.filter((row) => ask.service !== "stays" && ask.service !== "tours" ? true : row.service === ask.service);
  for (const row of here) { steps[row.step] += 1; if (row.step === "refund" && row.money) owed[row.currency] = (owed[row.currency] ?? 0) + row.money; }
  const q = String(ask.q ?? "").trim().toLowerCase().slice(0, 120);
  const found = here.filter((row) => (!ask.step || row.step === ask.step) && (!q || row.find.includes(q)));
  // Open work first, the one that waited longest on top; then finished work, newest first.
  const open = (row: Row) => OPEN.includes(row.step);
  found.sort((a, b) => Number(open(b)) - Number(open(a)) || (open(a) ? a.movedAt.getTime() - b.movedAt.getTime() : b.movedAt.getTime() - a.movedAt.getTime()));
  const pages = Math.max(1, Math.ceil(found.length / ask.size)), page = Math.min(Math.max(1, ask.page || 1), pages);
  return { services, steps, owed, found: found.length, page, items: found.slice((page - 1) * ask.size, page * ask.size).map(({ find: _find, ...row }) => row) };
}
