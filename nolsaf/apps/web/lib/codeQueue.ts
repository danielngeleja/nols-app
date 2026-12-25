// Guests waiting for their check-in code, in words: what is wrong and the one thing to do next.

export type Stop = 0 | 1 | 2 | 3 | 4;
export type Why = "PROOF" | "PAYMENT" | "CANCELLED" | "ROOM" | "REFUND" | "STAY_ENDED" | "NOT_MADE" | "READY" | "WORKING" | "STUCK" | "SENT" | "NOT_PAID" | "SAME_CONTACT" | "UNREACHABLE" | "OVER" | "CLOSED";
export type Waiting = {
  kind: "CASE" | "ASK"; key: string; stop: Stop; why: Why; at: string; doneAt: string | null; by: string | null; bookingRef: string;
  guest: string | null; place: string; amount: number; checkIn: string; checkOut: string; phone: string | null;
  owner?: string | null; reason?: string | null; note?: string | null; channel?: string | null; sentTo?: string | null;
};
/** SEND opens the form that sends an owner's request, CLOSE the one that closes it. */
export type Act = "check-payment" | "repair" | "resend" | "recover" | "SEND" | "CLOSE";

export const STOPS = ["Money", "Room", "Code", "Guest"] as const;

const MIN = 60_000;
export function waited(from: string, to: number = Date.now()): string {
  const minutes = Math.max(0, Math.round((to - new Date(from).getTime()) / MIN));
  if (minutes < 60) return `${Math.max(1, minutes)} min`;
  const hours = Math.round(minutes / 60);
  return hours < 48 ? `${hours} h` : `${Math.round(hours / 24)} days`;
}
export const isLate = (from: string, now = Date.now()) => now - new Date(from).getTime() >= 24 * 60 * MIN;

const CASE_WORDS: Partial<Record<Why, string>> = {
  PROOF: "The guest says they paid, but no payment attempt was saved. Ask for the receipt and check with the provider.",
  PAYMENT: "The guest says they paid. The payment provider has not confirmed it.",
  CANCELLED: "This booking was cancelled. Find out if money arrived before you close it.",
  ROOM: "Money arrived, but the room is no longer free. The guest needs another stay or a refund.",
  REFUND: "Money arrived and a refund is being reviewed. No code can be sent for this stay.",
  STAY_ENDED: "The dates of this stay have passed. The guest needs another stay or a refund, not a code.",
  NOT_MADE: "Money arrived, but the booking was never finished. The code can be made now.",
  READY: "Everything is ready. The code was made, but the guest does not have it.",
  WORKING: "Someone is working on this now.",
  STUCK: "An earlier try stopped halfway. Open it again, then retry.",
  NOT_PAID: "No money arrived. The guest was told.",
};
export function whyInWords(one: Pick<Waiting, "kind" | "why" | "channel" | "sentTo" | "note" | "owner">): string {
  if (one.why === "SENT") return one.sentTo ? `Sent to the guest ${one.channel === "SMS" ? "by SMS" : "in the NoLSAF inbox"}, ${one.sentTo}.` : one.channel && one.channel !== "SMS" ? "Sent to the guest in the NoLSAF inbox." : "The guest has the code.";
  const owner = one.owner ?? "The owner";
  switch (one.why) {
    case "SAME_CONTACT": return `${owner} asked for the code to be sent again. The guest's phone or email is the same as the owner's, so check who the guest is first.`;
    case "UNREACHABLE": return `${owner} asked for the code to be sent again, but the guest could not be reached.`;
    case "OVER": return `${owner} asked for the code, but this stay no longer waits for a check-in. Close the request.`;
    case "CLOSED": return one.note ? `Closed without sending: ${one.note}` : "Closed without sending.";
    default: return CASE_WORDS[one.why] ?? "Open the record to see what happened.";
  }
}

/** The buttons of a row, the best one first. Whatever needs a written reason is done on the record. */
export function actsOf(why: Why): Array<{ act: Act; label: string }> {
  switch (why) {
    case "PROOF": case "PAYMENT": case "CANCELLED": return [{ act: "check-payment", label: "Check the payment" }];
    case "NOT_MADE": return [{ act: "repair", label: "Make and send the code" }];
    case "READY": return [{ act: "resend", label: "Send the code" }];
    case "STUCK": return [{ act: "recover", label: "Open it again" }];
    case "SAME_CONTACT": case "UNREACHABLE": return [{ act: "SEND", label: "Send the code" }, { act: "CLOSE", label: "Close the request" }];
    case "OVER": return [{ act: "CLOSE", label: "Close the request" }];
    default: return [];
  }
}
export const recordOf = (one: Pick<Waiting, "kind" | "key" | "bookingRef">) => (one.kind === "CASE" ? `/admin/payment-cases/${encodeURIComponent(one.key)}` : `/admin/bookings/${encodeURIComponent(one.bookingRef)}`);

export function doneInWords(act: Act, data: any): string {
  const via = Array.isArray(data?.deliveredVia) && data.deliveredVia.length ? ` by ${data.deliveredVia.join(" and ")}` : "";
  switch (act) {
    case "check-payment": return data?.matched ? "The provider confirmed the money. The code can be made now." : "The provider has not confirmed any money yet. Ask them, or close the case from its record.";
    case "SEND": return `The code was sent to the guest${data?.destinationMasked ? `, ${data.destinationMasked}` : ""}. The owner was told.`;
    case "CLOSE": return "The request is closed. The owner sees your note.";
    case "recover": return "Open again. Check if a code already went out before you retry.";
    default: return via ? `The code was sent${via}.` : "The code is ready, but it did not reach the guest. Check their phone.";
  }
}
export const problemOf = (cause: any): string => (cause?.response?.data?.require2fa ? "This needs your finance code. Unlock finance in the top bar, then try again." : cause?.response?.data?.error || "That did not work. Try again.");
