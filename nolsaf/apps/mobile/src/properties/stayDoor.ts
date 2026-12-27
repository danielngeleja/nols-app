import { StaySummary, TenantStay } from "./longStayApi";
import { formatStayDay, formatStayDeadline } from "./longStayDates";

export type StayDoor = {
  /** 0 asked, 1 sign, 2 pay, 3 keys, 4 home. Null when the booking left this path. */
  step: 0 | 1 | 2 | 3 | 4 | null;
  mood: "going" | "home" | "over" | "problem";
  title: string;
  words: string;
  /** What this person has to do now, in two or three words. Null while someone else decides. */
  yours: string | null;
};

export type StayState = Pick<TenantStay, "status" | "offer" | "confirmBy" | "paymentDueAt" | "cancelReason"> & {
  lease: { tenantAcceptedAt: string | null } | null;
  moveIn: { tenantConfirmedAt: string | null };
  answer?: boolean;
};

/** A line of the list, read the same way as the booking itself. */
export function summaryState(item: StaySummary): StayState {
  return {
    status: item.status,
    offer: item.moveInDate ? { moveInDate: item.moveInDate, termMonths: item.termMonths ?? 0, endDate: item.endDate ?? null } : null,
    confirmBy: item.confirmBy ?? null,
    paymentDueAt: item.paymentDueAt ?? null,
    cancelReason: null,
    lease: item.leaseSigned ? { tenantAcceptedAt: item.leaseSigned.tenant ? "signed" : null } : null,
    moveIn: { tenantConfirmedAt: item.status === "MOVE_IN" && item.needsHandover === false ? "confirmed" : null },
    answer: Boolean(item.replyBy)
  };
}

/** What the door shows: one sentence for where the booking stands today. */
export function stayDoor(stay: StayState, today: string): StayDoor {
  const moveIn = stay.offer?.moveInDate ?? null;
  const end = stay.offer?.endDate ? formatStayDay(stay.offer.endDate) : null;
  const going = (step: 0 | 1 | 2 | 3, title: string, words: string, yours: string | null = null): StayDoor => ({ step, mood: "going", title, words, yours });
  switch (stay.status) {
    case "OFFERED":
      return going(0, "The landlord is reading it", stay.confirmBy ? `They answer by ${formatStayDeadline(stay.confirmBy)}. You pay nothing yet.` : "You pay nothing yet.");
    case "ACCEPTED":
      return stay.lease?.tenantAcceptedAt
        ? going(1, "You signed", "Now the landlord signs. We tell you when it is time to pay.")
        : going(1, "The landlord said yes", "Read the lease, then sign it.", "Read and sign");
    case "AWAITING_PAYMENT":
      return going(2, "You both signed", stay.paymentDueAt ? `Pay by ${formatStayDeadline(stay.paymentDueAt)} to hold the home.` : "Pay to hold the home.", "Pay by card");
    case "RESERVED":
    case "MOVE_IN":
      if (stay.moveIn.tenantConfirmedAt) return going(3, "You have your keys", "We are waiting for the landlord to confirm too.");
      return stay.status === "MOVE_IN" || (moveIn != null && moveIn <= today)
        ? going(3, "Time to get your keys", "Walk through the home first, then pay the landlord.", "Get my keys")
        : going(3, "The home is held for you", moveIn ? `You get the keys on ${formatStayDay(moveIn)}.` : "We tell you the day you get the keys.");
    case "ACTIVE":
      return { step: 4, mood: "home", title: "Karibu nyumbani", words: end ? `Your lease runs until ${end}.` : "Your lease has started.", yours: null };
    case "ENDING":
      return { step: 4, mood: "home", title: "Your lease is ending", words: end ? `The last day is ${end}.` : "Talk to the landlord about the last day.", yours: null };
    case "OVERDUE":
      return { step: null, mood: "problem", title: "The move-out day has passed", words: end ? `Your lease ended on ${end}. Talk to the landlord or to us.` : "Talk to the landlord or to us.", yours: null };
    case "DISPUTED":
      return { step: null, mood: "problem", title: "We are looking into it", words: "NoLSAF is reviewing the problem and will decide what happens next.", yours: stay.answer ? "Give your answer" : null };
    case "ENDED":
      return { step: null, mood: "over", title: "This lease is finished", words: end ? `It ran until ${end}.` : "Thank you for staying with NoLSAF.", yours: null };
    case "CANCELLED":
      return { step: null, mood: "over", title: "This booking was cancelled", words: stay.cancelReason || "You can choose another home any time.", yours: null };
    default:
      return { step: null, mood: "over", title: "Your booking", words: "Refresh to see where it stands.", yours: null };
  }
}
