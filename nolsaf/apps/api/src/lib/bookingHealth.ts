/**
 * Does a booking tell one story? Every kind of booking goes through the same
 * five steps, read from its own records: booked, paid, given to somebody,
 * served and paid out. A problem is only raised when two records cannot both be
 * true ("wrong"), or when a step has passed its day with nothing done ("late").
 * Pure rules: nothing here reads or changes a record.
 */
export const HEALTH_KINDS = ["stays", "groupStays", "tours", "transport", "longStays", "eventHire"] as const;
export type HealthKind = (typeof HEALTH_KINDS)[number];
export const HEALTH_STEPS = ["booked", "paid", "assigned", "served", "paidOut"] as const;
export type HealthStep = (typeof HEALTH_STEPS)[number];
/** done, happening now, still to come, stopped, or not part of this booking. */
export type StepState = "done" | "now" | "next" | "ended" | "none";
export type HealthProblem = { code: string; step: HealthStep; level: "wrong" | "late"; says: string; since: Date | null };
export type Health = { steps: Record<HealthStep, { state: StepState; says: string }>; problems: HealthProblem[]; next: string };

type Said = [StepState, string];
type When = Date | null | undefined;
const DAY = 86_400_000;
const up = (value: unknown) => String(value ?? "").trim().toUpperCase();
const past = (at: When, now: Date, days: number) => Boolean(at && now.getTime() - at.getTime() > days * DAY);
const NONE: Said = ["none", "Not needed"];
const CANCELLED = new Set(["CANCELED", "CANCELLED", "WITHDRAWN", "REFUNDED"]);
const STOPPED = new Set([...CANCELLED, "EXPIRED", "REJECTED", "DECLINED"]);
const OPEN_CASE = new Set(["OPEN", "SUBMITTED", "ELIGIBLE", "ACKNOWLEDGED", "ESCALATED", "UNDER_REVIEW", "REVIEWING", "NEED_INFO", "APPROVED", "REFUND_PENDING"]);

function tell(booked: Said, paid: Said, assigned: Said, served: Said, paidOut: Said, problems: Array<HealthProblem | false>, next: string): Health {
  const step = ([state, says]: Said) => ({ state, says });
  const found = problems.filter((problem): problem is HealthProblem => Boolean(problem));
  return { steps: { booked: step(booked), paid: step(paid), assigned: step(assigned), served: step(served), paidOut: step(paidOut) }, problems: found, next: found.length ? "Put the records right" : next };
}
const wrong = (code: string, step: HealthStep, says: string, since: When = null): HealthProblem => ({ code, step, level: "wrong", says, since: since ?? null });
const late = (code: string, step: HealthStep, says: string, since: When = null): HealthProblem => ({ code, step, level: "late", says, since: since ?? null });
const stoppedWord = (status: string) => (status === "EXPIRED" ? "Expired" : status === "REJECTED" || status === "DECLINED" ? "Declined" : "Cancelled");
/** Payment on a stopped booking: refunded, still held, or never made. */
const stoppedMoney = (paid: boolean, refunded: boolean, refunding: boolean): Said => (refunded ? ["done", "Refunded"] : refunding ? ["now", "Refund open"] : paid ? ["done", "Paid"] : NONE);

export type StayFacts = {
  status: string; checkIn: When; checkOut: When; updatedAt: Date;
  /** The guest's own invoice, never the owner's payout claim. */
  invoice: { status: string; receiptNumber: string | null; paidAt: When; updatedAt: Date } | null;
  codeStatus: string | null; caseStatus: string | null;
  /** The owner's payout claim and its release, when they exist. */
  claimStatus: string | null; releaseStatus: string | null; releaseLane: string | null;
};
export function stayHealth(row: StayFacts, now: Date): Health {
  const status = up(row.status), bill = up(row.invoice?.status), code = up(row.codeStatus), kase = up(row.caseStatus), claim = up(row.claimStatus);
  const paid = bill === "PAID" || bill === "CUSTOMER_PAID", since = row.invoice?.paidAt ?? row.updatedAt;
  const inside = status === "CHECKED_IN", left = status === "CHECKED_OUT" || status === "COMPLETED", live = inside || left || status === "CONFIRMED" || status === "PENDING_CHECKIN";
  const sent = claim === "PAID" || (up(row.releaseStatus) === "RELEASED" && up(row.releaseLane) === "OFFSET");
  const receipt = Boolean(row.invoice?.receiptNumber) && !paid && bill !== "REFUNDED" && wrong("RECEIPT_WITHOUT_PAYMENT", "paid", "A receipt was issued, but the payment is not recorded.", row.updatedAt);
  if (STOPPED.has(status)) {
    const refunded = kase === "REFUNDED" || bill === "REFUNDED";
    return tell(["ended", stoppedWord(status)], stoppedMoney(paid, refunded, OPEN_CASE.has(kase)), NONE, code === "ACTIVE" ? ["now", "Code still open"] : NONE, NONE, [
      receipt,
      code === "ACTIVE" && wrong("CODE_STILL_OPEN", "served", "Cancelled, but its check-in code still works.", row.updatedAt),
      kase === "REJECTED" && wrong("REJECTED_BUT_CANCELLED", "booked", "The cancellation was refused, but the booking is cancelled.", row.updatedAt),
      paid && !kase && wrong("PAID_CANCELLED_NO_CASE", "paid", "Cancelled after the guest paid, with no refund decision.", row.updatedAt),
    ], OPEN_CASE.has(kase) ? "Finish the refund" : "Nothing to do");
  }
  const stuck = bill === "PROCESSING" && past(row.invoice?.updatedAt, now, 1);
  return tell(
    ["done", "Booked"],
    paid ? ["done", "Paid"] : bill === "PROCESSING" ? ["now", "Paying"] : ["now", "Not paid yet"],
    live || paid ? ["done", "Owner"] : ["next", "Owner"],
    left ? ["done", "Checked out"] : inside ? ["now", "Staying"] : paid ? ["now", "To arrive"] : ["next", "Arrival"],
    sent ? ["done", "Owner paid"] : up(row.releaseStatus) === "HELD" ? ["now", "On hold"] : claim && claim !== "REJECTED" && (inside || left) ? ["now", "Owner waiting"] : ["next", "Owner"],
    [
      receipt,
      live && !paid && wrong("GOING_WITHOUT_PAYMENT", "paid", status === "CONFIRMED" ? "Confirmed, but no payment from the guest is recorded." : "The guest checked in, but no payment is recorded.", row.updatedAt),
      paid && status === "NEW" && wrong("PAID_NOT_CONFIRMED", "booked", "The guest paid, but the booking was never confirmed.", since),
      sent && !inside && !left && wrong("PAID_OUT_BEFORE_ARRIVAL", "paidOut", "The owner was paid before the guest arrived.", row.updatedAt),
      paid && !inside && !left && past(row.checkOut, now, 1) && late("STAY_OVER_NO_ARRIVAL", "served", "The stay is over, but nobody was checked in.", row.checkOut),
      inside && past(row.checkOut, now, 2) && late("STAY_OVER_NOT_LEFT", "served", "The stay is over, but the guest was never checked out.", row.checkOut),
      stuck && late("PAYMENT_NEVER_ANSWERED", "paid", "The payment has been waiting for an answer for over a day.", row.invoice?.updatedAt),
    ],
    OPEN_CASE.has(kase) ? "Decide the cancellation" : !paid ? "Guest has to pay" : inside ? "Wait for check-out" : left ? (sent ? "Nothing to do" : "Pay the owner") : "Wait for arrival",
  );
}

export type GroupFacts = { status: string; mode: string; deposit: number; paid: boolean; paidAt: When; dueAt: When; hasProperty: boolean; checkOut: When; arrivedAt: When; refundStatus: string; refundDecided: boolean; payoutStatus: string; updatedAt: Date };
export function groupHealth(row: GroupFacts, now: Date): Health {
  const status = up(row.status), done = status === "COMPLETED", going = done || status === "CONFIRMED", arrived = Boolean(row.arrivedAt) || done;
  const undated = row.paid && !row.paidAt && wrong("PAID_WITHOUT_DATE", "paid", "The deposit is marked paid, but no payment date was kept.", row.updatedAt);
  if (STOPPED.has(status)) {
    const refund = up(row.refundStatus);
    return tell(["ended", stoppedWord(status)], stoppedMoney(row.paid, refund === "REFUNDED", refund === "DUE"), NONE, NONE, NONE, [
      undated, row.paid && !row.refundDecided && wrong("PAID_CANCELLED_NO_CASE", "paid", "Cancelled after the group paid, with no refund decision.", row.updatedAt),
    ], refund === "DUE" ? "Send the refund" : "Nothing to do");
  }
  const full = up(row.mode) === "FULL", waiting = status === "AWAITING_DEPOSIT", sent = up(row.payoutStatus) === "PAID";
  return tell(
    ["done", "Asked"],
    row.paid ? ["done", full ? "Paid in full" : "Deposit paid"] : waiting ? ["now", "Deposit due"] : ["next", "Deposit"],
    row.hasProperty ? ["done", "Hotel set"] : ["now", "Finding hotel"],
    arrived ? ["done", "Arrived"] : row.paid ? ["now", "To arrive"] : ["next", "Arrival"],
    !full ? ["none", "Group pays hotel"] : sent ? ["done", "Owner paid"] : arrived ? ["now", "Owner waiting"] : ["next", "Owner"],
    [
      undated,
      going && !row.paid && wrong("GOING_WITHOUT_PAYMENT", "paid", "Confirmed, but no deposit is recorded.", row.updatedAt),
      waiting && !row.paid && row.deposit <= 0 && wrong("DEPOSIT_HAS_NO_AMOUNT", "paid", "Waiting for a deposit, but no amount was set.", row.updatedAt),
      (going || row.paid) && !row.hasProperty && wrong("GOING_WITHOUT_HOTEL", "assigned", "Paid or confirmed, but no hotel is set.", row.updatedAt),
      waiting && !row.paid && past(row.dueAt, now, 1) && late("DEPOSIT_OVERDUE", "paid", "The deposit date has passed, but the request is still open.", row.dueAt),
      row.paid && !arrived && past(row.checkOut, now, 1) && late("STAY_OVER_NO_ARRIVAL", "served", "The stay is over, but the group was never checked in.", row.checkOut),
      full && sent && !arrived && wrong("PAID_OUT_BEFORE_ARRIVAL", "paidOut", "The owner was paid before the group arrived.", row.updatedAt),
    ],
    waiting ? "Group has to pay the deposit" : !row.hasProperty ? "Find the hotel" : !row.paid ? "Send the offer" : !arrived ? "Wait for arrival" : full && !sent ? "Pay the owner" : "Nothing to do",
  );
}

export type TourFacts = { status: string; payment: string; paidAt: When; endDate: When; payoutStatus: string; caseStatus: string | null; updatedAt: Date };
export function tourHealth(row: TourFacts, now: Date): Health {
  const status = up(row.status), money = up(row.payment), payout = up(row.payoutStatus), kase = up(row.caseStatus);
  const paid = money === "PAID" || (Boolean(row.paidAt) && money !== "REFUNDED"), done = status === "COMPLETED", waiting = status === "OPERATOR_COMPLETED";
  const split = Boolean(row.paidAt) && !["PAID", "REFUNDED", "REFUND_PENDING", ""].includes(money) && wrong("PAID_DATE_NO_PAYMENT", "paid", "A payment date was kept, but the payment is not marked paid.", row.paidAt);
  if (STOPPED.has(status)) {
    return tell(["ended", stoppedWord(status)], stoppedMoney(paid, money === "REFUNDED" || status === "REFUNDED" || kase === "REFUNDED", OPEN_CASE.has(kase) || money === "REFUND_PENDING"), NONE, NONE, NONE, [
      split,
      kase === "REJECTED" && wrong("REJECTED_BUT_CANCELLED", "booked", "The cancellation was refused, but the tour is cancelled.", row.updatedAt),
      money === "PAID" && !kase && status !== "REFUNDED" && wrong("PAID_CANCELLED_NO_CASE", "paid", "Cancelled after the traveller paid, with no refund decision.", row.updatedAt),
    ], OPEN_CASE.has(kase) ? "Finish the refund" : "Nothing to do");
  }
  const sent = payout === "DISBURSED", going = done || waiting || ["CONFIRMED", "PAID", "IN_PROGRESS", "ONGOING", "ACTIVE"].includes(status);
  return tell(
    ["done", "Booked"],
    paid ? ["done", "Paid"] : money === "PENDING" ? ["now", "Paying"] : ["now", "Not paid yet"],
    paid ? ["done", "Operator"] : ["next", "Operator"],
    done ? ["done", "Completed"] : waiting ? ["now", "Traveller to confirm"] : paid ? ["now", "To travel"] : ["next", "Trip"],
    sent ? ["done", "Operator paid"] : payout === "HELD" ? ["now", "On hold"] : ["CLAIMED", "VERIFIED", "APPROVED"].includes(payout) || (done && payout === "AVAILABLE") ? ["now", "Operator waiting"] : ["next", "Operator"],
    [
      split,
      going && !paid && wrong("GOING_WITHOUT_PAYMENT", "paid", "Confirmed, but no payment from the traveller is recorded.", row.updatedAt),
      money === "PAID" && status === "PENDING_PAYMENT" && wrong("PAID_NOT_CONFIRMED", "booked", "The traveller paid, but the tour was never confirmed.", row.paidAt ?? row.updatedAt),
      sent && !done && !waiting && wrong("PAID_OUT_BEFORE_ARRIVAL", "paidOut", "The operator got the full payout before the trip was finished.", row.updatedAt),
      paid && !done && !waiting && past(row.endDate, now, 2) && late("TRIP_OVER_NOT_FINISHED", "served", "The trip is over, but the operator has not marked it finished.", row.endDate),
    ],
    OPEN_CASE.has(kase) ? "Decide the cancellation" : !paid ? "Traveller has to pay" : done ? (sent ? "Nothing to do" : "Pay the operator") : waiting ? "Traveller confirms the trip" : "Wait for the trip",
  );
}

export type TripFacts = { status: string; payment: string; stayPaid: boolean; hasDriver: boolean; at: When; payoutStatus: string | null; updatedAt: Date };
export function tripHealth(row: TripFacts, now: Date): Health {
  const status = up(row.status), paid = up(row.payment) === "PAID", done = status === "COMPLETED", riding = status === "IN_PROGRESS", payout = up(row.payoutStatus);
  if (STOPPED.has(status)) return tell(["ended", stoppedWord(status)], stoppedMoney(paid, up(row.payment) === "REFUNDED", false), NONE, NONE, NONE, [], "Nothing to do");
  const soon = Boolean(row.at && row.at.getTime() - now.getTime() < DAY);
  return tell(
    ["done", "Booked"],
    paid ? ["done", "Paid"] : ["now", "Not paid yet"],
    row.hasDriver ? ["done", "Driver set"] : paid ? ["now", "Finding driver"] : ["next", "Driver"],
    done ? ["done", "Completed"] : riding ? ["now", "On the way"] : ["next", "Trip"],
    payout === "PAID" ? ["done", "Driver paid"] : done && payout ? ["now", "Driver waiting"] : ["next", "Driver"],
    [
      row.stayPaid && !paid && wrong("STAY_PAID_TRIP_NOT", "paid", "The stay that includes this trip is paid, but the trip was never switched on.", row.updatedAt),
      (done || riding) && !paid && !row.stayPaid && wrong("GOING_WITHOUT_PAYMENT", "paid", "The trip started, but no payment is recorded.", row.updatedAt),
      (done || riding) && !row.hasDriver && wrong("TRIP_WITHOUT_DRIVER", "assigned", "The trip started, but no driver is set.", row.updatedAt),
      done && paid && row.hasDriver && !payout && wrong("DRIVER_NOT_OWED", "paidOut", "The trip is finished, but no payout was made for the driver.", row.updatedAt),
      paid && !done && !riding && !row.hasDriver && soon && !past(row.at, now, 1) && late("NO_DRIVER_YET", "assigned", "Pick-up is within a day, and there is no driver yet.", row.updatedAt),
      paid && !done && past(row.at, now, 1) && late("TRIP_OVER_NOT_FINISHED", "served", "The pick-up day has passed, but the trip is not finished.", row.at),
    ],
    !paid ? "Customer has to pay" : !row.hasDriver ? "Set a driver" : !done ? "Wait for the trip" : payout === "PAID" ? "Nothing to do" : "Pay the driver",
  );
}

export type TenancyFacts = { status: string; paidAt: When; moveIn: When; movedInAt: When; mismatch: boolean; payoutStatus: string; cancelledAt: When; refundSplit: boolean; disputedAt: When; updatedAt: Date };
export function tenancyHealth(row: TenancyFacts, now: Date): Health {
  const status = up(row.status), payout = up(row.payoutStatus), paid = Boolean(row.paidAt), living = ["ACTIVE", "ENDING", "ENDED", "OVERDUE"].includes(status), sent = payout === "RELEASED";
  if (STOPPED.has(status)) {
    return tell(["ended", stoppedWord(status)], stoppedMoney(paid, payout === "REFUNDED", payout === "REFUND_DUE"), NONE, NONE, NONE, [
      paid && !row.refundSplit && !["REFUND_DUE", "REFUNDED"].includes(payout) && wrong("PAID_CANCELLED_NO_CASE", "paid", "Cancelled after the tenant paid, with no refund decision.", row.cancelledAt ?? row.updatedAt),
    ], payout === "REFUND_DUE" ? "Send the refund" : "Nothing to do");
  }
  const reserved = ["RESERVED", "MOVE_IN"].includes(status), agreed = living || reserved || ["ACCEPTED", "AWAITING_PAYMENT", "DISPUTED"].includes(status);
  return tell(
    ["done", "Reserved"],
    paid ? ["done", "Paid"] : status === "AWAITING_PAYMENT" ? ["now", "Tenant to pay"] : ["next", "First month"],
    agreed ? ["done", "Landlord agreed"] : ["now", "Landlord to answer"],
    status === "DISPUTED" ? ["now", "In dispute"] : row.movedInAt || living ? ["done", status === "ENDED" ? "Ended" : "Living there"] : paid ? ["now", "To move in"] : ["next", "Move-in"],
    sent ? ["done", "Landlord paid"] : ["REVIEW", "APPROVED"].includes(payout) ? ["now", "Landlord waiting"] : ["next", "Landlord"],
    [
      (living || reserved) && !paid && wrong("GOING_WITHOUT_PAYMENT", "paid", "The home is taken, but no payment from the tenant is recorded.", row.updatedAt),
      living && !row.movedInAt && wrong("LIVING_WITHOUT_MOVE_IN", "served", "The tenant lives there, but the move-in was never confirmed.", row.updatedAt),
      row.mismatch && !sent && wrong("RENT_AMOUNTS_DIFFER", "served", "The tenant and the landlord wrote different rent amounts.", row.movedInAt ?? row.updatedAt),
      sent && !row.movedInAt && wrong("PAID_OUT_BEFORE_ARRIVAL", "paidOut", "The landlord was paid before the move-in was confirmed.", row.updatedAt),
      paid && !row.movedInAt && reserved && past(row.moveIn, now, 3) && late("MOVE_IN_OVERDUE", "served", "The move-in day has passed, but nobody confirmed it.", row.moveIn),
    ],
    status === "DISPUTED" ? "Settle the dispute" : !agreed ? "Landlord has to answer" : !paid ? "Tenant has to pay" : !row.movedInAt ? "Wait for move-in" : sent ? "Nothing to do" : "Pay the landlord",
  );
}

export type EventFacts = { status: string; paidAt: When; endsAt: When; payoutStatus: string | null; depositStatus: string | null; settledAt: When; updatedAt: Date };
export function eventHealth(row: EventFacts, now: Date): Health {
  const status = up(row.status), payout = up(row.payoutStatus), deposit = up(row.depositStatus), paid = Boolean(row.paidAt), done = status === "COMPLETED", going = done || status === "CONFIRMED";
  if (STOPPED.has(status)) {
    return tell(["ended", stoppedWord(status)], stoppedMoney(paid, deposit === "REFUNDED" || deposit === "SETTLED", deposit === "REFUND_REVIEW"), NONE, NONE, NONE, [], deposit === "REFUND_REVIEW" ? "Finish the refund" : "Nothing to do");
  }
  const agreed = going || paid || ["OWNER_CONFIRMED", "PAYMENT_PENDING", "AWAITING_PAYMENT", "PAYMENT_REVIEW"].includes(status), sent = payout === "SETTLED";
  return tell(
    ["done", "Asked"],
    paid ? ["done", "Paid"] : status === "PAYMENT_REVIEW" ? ["now", "Checking payment"] : agreed ? ["now", "Not paid yet"] : ["next", "Payment"],
    agreed ? ["done", "Owner agreed"] : ["now", "Owner to answer"],
    done ? ["done", "Event done"] : paid ? ["now", "Event to come"] : ["next", "Event"],
    sent ? ["done", "Owner paid"] : payout === "ON_HOLD" ? ["now", "On hold"] : done ? ["now", "Owner waiting"] : ["next", "Owner"],
    [
      going && !paid && wrong("GOING_WITHOUT_PAYMENT", "paid", "Confirmed, but no payment from the client is recorded.", row.updatedAt),
      sent && !done && wrong("PAID_OUT_BEFORE_ARRIVAL", "paidOut", "The owner was paid before the event was completed.", row.updatedAt),
      paid && !done && status === "CONFIRMED" && past(row.endsAt, now, 2) && late("EVENT_OVER_NOT_FINISHED", "served", "The event is over, but nobody marked it completed.", row.endsAt),
    ],
    !agreed ? "Owner has to answer" : !paid ? "Client has to pay" : !done ? "Wait for the event" : sent ? "Nothing to do" : "Pay the owner",
  );
}
