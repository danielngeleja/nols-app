/** What a cancellation says to the guest. Same states and words as the website (apps/web/app/account/cancellations/model.ts). */
export type CancelStatus = "SUBMITTED" | "REVIEWING" | "NEED_INFO" | "APPROVED" | "REFUND_PENDING" | "REFUNDED" | "REJECTED" | "WITHDRAWN";
export type RefundMoney = { paid: number; percent: number; refund: number; card: number; admin: number; bank?: number; back: number; transferFee: boolean };
export type Until = { full: string | null; half: string | null };
export type StayToCancel = RefundMoney & {
  reference: string; title: string; place: string; checkIn: string; checkOut: string;
  eligible: boolean; reason: string | null; moving: boolean; until: Until;
  /** Event entries bought with this stay, and whether they go back with it. */
  entries?: { count: number; amount: number; back: boolean } | null; calledOff?: boolean;
  open: { reference: string; status: string } | null;
};
type Place = { title?: string | null; regionName?: string | null; city?: string | null; district?: string | null };
export type CancelLookup = {
  booking: { checkIn: string; checkOut: string; property: Place };
  eligibility: { eligible: boolean; reason?: string; rule?: string };
  money?: RefundMoney;
  existingRequest: { id: number; reference?: string; status: string } | null;
};
/** What the cancel page shows. A stay found by its code has no dates for the refund. */
export type CancelQuote = Omit<StayToCancel, "until"> & { until: Until | null };
export type CancelRow = {
  id: number; reference?: string; status: string; policyRule?: string | null; refundAmount?: string | number | null; createdAt: string; updatedAt: string;
  booking?: { checkIn: string; checkOut: string; property?: Place | null } | null;
};
export type CancelClaim = CancelRow & {
  canWithdraw?: boolean; money?: RefundMoney; reason: string | null; decisionNote: string | null; approvedAt?: string | null; refundInitiatedAt?: string | null; refundedAt?: string | null;
  refundProvider?: string | null; refundReference?: string | null; messages: Array<{ id: number; senderRole: string; body: string; createdAt: string }>;
};

export const CANCELLATION_EMAIL = "cancellation@nolsaf.com";
export const REASONS = ["My plans changed", "I found another place", "Illness or emergency", "Wrong dates or place", "Problem with the place"];

const WORD: Record<CancelStatus, string> = {
  SUBMITTED: "Sent to NoLSAF", REVIEWING: "Being checked", NEED_INFO: "Your answer is needed", APPROVED: "Approved", REFUND_PENDING: "Refund on its way", REFUNDED: "Refunded", REJECTED: "Not approved", WITHDRAWN: "Taken back"
};
/** PROCESSING is an older name for a refund on its way. A state this app does not know yet is never called something it is not. */
export function cancelStatus(status: unknown): CancelStatus | null {
  const key = String(status || "").toUpperCase();
  return key === "PROCESSING" ? "REFUND_PENDING" : key in WORD ? (key as CancelStatus) : null;
}
export const cancelWord = (status: unknown) => { const known = cancelStatus(status); return known ? WORD[known] : "With NoLSAF"; };
export const isOver = (status: unknown) => ["REFUNDED", "REJECTED", "WITHDRAWN"].includes(String(status).toUpperCase());

/** How far it is, of the five steps: asked, checked, approved, sent, refunded. */
export const cancelStage = (status: unknown) => ({ SUBMITTED: 0, REVIEWING: 1, NEED_INFO: 1, APPROVED: 2, REFUND_PENDING: 3, REFUNDED: 4, REJECTED: 1, WITHDRAWN: 0 })[cancelStatus(status) ?? "SUBMITTED"];

const EAT = "Africa/Dar_es_Salaam";
export const tzs = (amount: number) => `TZS ${Math.round(amount || 0).toLocaleString("en-US")}`;
export const cancelDay = (at?: string | null) => { const day = new Date(at ?? NaN); return Number.isNaN(day.getTime()) ? "" : day.toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: EAT }); };
export const cancelMoment = (at: string) => { const day = new Date(at); return Number.isNaN(day.getTime()) ? "" : `${cancelDay(at)}, ${day.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: EAT })} EAT`; };
export const cancelDates = (stay?: { checkIn: string; checkOut: string } | null) => (stay ? `${cancelDay(stay.checkIn)} to ${cancelDay(stay.checkOut)}` : "");
/** "SHERATON HOTEL" reads as "Sheraton Hotel"; mixed-case names stay as written. */
export const tidyTitle = (value?: string | null) => { const text = String(value || "").trim(); return !text ? "Your stay" : text !== text.toUpperCase() ? text : text.toLowerCase().replace(/\b([a-z])/g, (c) => c.toUpperCase()); };

/** What the state means for the guest, in one sentence. */
export function cancelSays({ status, decisionNote, money, refundProvider, refundReference }: Pick<CancelClaim, "status" | "decisionNote" | "money" | "refundProvider" | "refundReference">): string {
  const back = money ? tzs(money.back) : "Your refund", by = refundProvider ? ` by ${refundProvider}` : "";
  switch (cancelStatus(status)) {
    case "SUBMITTED": return "NoLSAF will check it. Your booking still stands until then.";
    case "REVIEWING": return "NoLSAF is checking your booking and payment.";
    case "NEED_INFO": return "NoLSAF asked you something. Answer below.";
    case "APPROVED": return `Your booking is closed. ${back} is next.`;
    case "REFUND_PENDING": return `${back} is going back${by || " the way you paid"}, in 5 to 10 business days.`;
    case "REFUNDED": return `${back} went back${by}${refundReference ? `, reference ${refundReference}` : ""}.`;
    case "REJECTED": return "Your booking stays as it was.";
    case "WITHDRAWN": return decisionNote ? "You checked in, so your stay went ahead." : "Your booking stands and your code still works.";
    default: return "NoLSAF is working on it.";
  }
}

export type RefundPart = { key: "full" | "half" | "none"; percent: number; until: string; now: boolean; past: boolean };
/** The refund shrinks as check-in comes closer: each part, until when, and the one the guest stands in. */
export function refundParts(until: Until, checkIn: string, now = Date.now()): RefundPart[] {
  const full = until.full ? Date.parse(until.full) : 0, half = until.half ? Date.parse(until.half) : 0;
  const parts = [
    ...(full ? [{ key: "full" as const, percent: 100, until: until.full! }] : []),
    ...(half > full ? [{ key: "half" as const, percent: 50, until: until.half! }] : []),
    { key: "none" as const, percent: 0, until: checkIn }
  ];
  const here = parts.findIndex((part) => now <= Date.parse(part.until));
  return parts.map((part, i) => ({ ...part, now: i === here, past: here < 0 || i < here }));
}

/** A stay found by its code, in the shape of the list. Null when the server did not say the money: the page never guesses it. */
export function quoteOf({ booking, eligibility, money, existingRequest }: CancelLookup): CancelQuote | null {
  if (!money) return null;
  return {
    ...money, reference: "", title: booking.property.title ?? "", place: "", checkIn: booking.checkIn, checkOut: booking.checkOut, eligible: eligibility.eligible, reason: eligibility.reason ?? null,
    moving: false, until: null, calledOff: eligibility.rule === "EVENT_CALLED_OFF", open: existingRequest ? { reference: existingRequest.reference ?? String(existingRequest.id), status: existingRequest.status } : null
  };
}
