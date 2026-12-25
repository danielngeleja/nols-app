import { cancelStep } from "./cancellationDesk.js";
import { calculateRefundChannelCharges, inferRefundChannel, REFUND_CHANNEL_POLICY_VERSION } from "../lib/refundChannelCharges.js";
import { offsetAppliedOf, outstandingOf } from "../lib/tourRecoveryOffset.js";

const upper = (value: unknown) => String(value ?? "").trim().toUpperCase();
/** Policy 10.2: the terms accepted when booking govern; older bookings pay no channel charges. */
export const chargesAcceptedAtBooking = (metadata: unknown): boolean => String((metadata as any)?.tourCancellationPolicy?.version || "") >= REFUND_CHANNEL_POLICY_VERSION;

/** One tour cancellation as the record page reads it: what was paid, what goes back, and who has answered. */
export function tourCaseView(item: any, now = new Date()) {
  const { booking } = item, events: any[] = item.events ?? [], first = (...types: string[]) => events.find((one) => types.includes(one.type)), last = (...types: string[]) => [...events].reverse().find((one) => types.includes(one.type));
  // The newest calculation, the same one the decision itself uses.
  const policy = (last("ELIGIBILITY_CALCULATED")?.data ?? {}) as any, moves: any[] = booking.financialTransactions ?? [], refundRow = moves.find((one) => one.kind === "REFUND"), debt = moves.find((one) => one.kind === "PAYOUT_RECOVERY");
  const approved = last("APPROVE_CANCELLATION"), told = first("OPERATOR_NOTIFIED"), answered = first("OPERATOR_RECEIVED", "ACKNOWLEDGE", "ESCALATE", "OPERATOR_COST_EVIDENCE"), dueAt = policy.operatorResponseDueAt ? new Date(String(policy.operatorResponseDueAt)) : null;
  const paid = Number(booking.grossAmount), percent = Number((approved?.data as any)?.refundPercent ?? policy.refundPercent ?? 0), refund = item.resolutionAmount == null ? Math.round(paid * percent) / 100 : Number(item.resolutionAmount);
  const saved = (refundRow?.metadata as any)?.channelCharges, operatorCaused = Boolean((approved?.data as any)?.operatorCaused);
  return {
    id: item.id, status: item.status, step: cancelStep(item.status, item.resolutionAmount), says: item.description, decision: item.resolution, askedAt: item.createdAt, movedAt: item.updatedAt,
    decidedAt: approved?.createdAt ?? last("REJECT")?.createdAt ?? null, refundedAt: last("RECORD_REFUND")?.createdAt ?? null, reviewedAt: first("OPERATOR_NOTIFIED", "REQUEST_EVIDENCE", "ACKNOWLEDGE", "ESCALATE")?.createdAt ?? null,
    booking: { code: booking.bookingCode, title: booking.title, place: booking.destination, startDate: booking.startDate, status: booking.status, currency: booking.currency, travellers: booking.travelerCount, guest: booking.customer?.name || booking.guestName, email: booking.customer?.email || booking.guestEmail, phone: booking.customer?.phone || booking.guestPhone },
    // A refund changes the payment status, but the guest had paid.
    payment: { paid, proved: ["PAID", "REFUNDED"].includes(upper(booking.paymentStatus)), reference: booking.customerPaymentRef || booking.paymentRef || null, method: booking.paymentProvider || null, paidAt: booking.paidAt },
    policy: { rule: policy.eligibilityCode ?? null, percent: Number(policy.refundPercent ?? 0), says: policy.reason ?? null },
    percent, refund, refundReference: refundRow?.status === "REFUNDED" ? refundRow.reference : null,
    charges: saved ?? calculateRefundChannelCharges({ grossRefundAmount: refund, channel: inferRefundChannel(booking.paymentProvider, booking.payerPhone), eligibilityCode: policy.eligibilityCode, operatorCaused, chargesAcceptedAtBooking: chargesAcceptedAtBooking(booking.metadata) }),
    operator: { needed: Boolean(policy.operatorParticipationRequired ?? policy.operatorResponseDueAt), toldAt: told?.createdAt ?? null, answeredAt: answered?.createdAt ?? null, dueAt, waiting: Boolean(told && !answered && dueAt && dueAt > now), paidOut: ["DISBURSED", "PAID", "ADVANCE_PAID"].includes(upper(booking.payoutStatus)) },
    costs: (last("OPERATOR_COST_EVIDENCE")?.data as any)?.items ?? [],
    asked: last("REQUEST_EVIDENCE")?.message ?? null,
    files: events.filter((one) => one.type === "TRAVELER_EVIDENCE_SUBMITTED").flatMap((one) => (Array.isArray(one.data?.documents) ? one.data.documents : []).map((file: any) => ({ url: file.url, name: file.label || file.fileName || "Paper", at: one.createdAt }))),
    recovery: debt ? { amount: Number(debt.amount), left: debt.status === "PENDING" ? outstandingOf({ amount: Number(debt.amount), offsetApplied: offsetAppliedOf(debt.metadata) }) : 0, open: debt.status === "PENDING", reference: debt.reference } : null,
    story: events.map((one) => ({ type: one.type, message: one.message, at: one.createdAt })),
  };
}
