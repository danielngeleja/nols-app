// What the payout desk knows about a payout, in the words an admin reads.

export type PayoutEvent = {
  id: number; eventType: string; status: string | null; message: string | null;
  pgReferenceId: string | null; fspReferenceId: string | null; operator: string | null; createdAt: string;
};
export type Payout = {
  id: number; externalReferenceId: string; pgReferenceId: string | null; sourceType: string; sourceId: number;
  amount: number; currency: string; status: string; providerMessage: string | null; remarks: string | null;
  createdAt: string; approvedAt: string | null; submittedAt: string | null; paidAt: string | null; failedAt: string | null;
  batchId: number | null; securityReviewReason: string | null;
  /** AUTO when the system approved it under the automatic caps; null or MANUAL when a person did. */
  releaseLane?: "AUTO" | "MANUAL" | null;
  /** Why a payout on its way is not being sent: a pause, or automatic payouts switched off. */
  stoppedBecause?: string | null;
  payoutAccount: { id?: number; provider: string; accountNumber: string; accountName: string };
  riskLevel?: string | null; riskFlags?: string[] | null;
  approvedBy?: { name: string | null; email: string | null } | null;
  events?: PayoutEvent[];
};
export type Totals = { count: number; amount: number };
export type Stats = {
  stuck: number; failed: number; autoWaiting: number; adminToApprove: number;
  pipeline: Record<string, Totals>; paidToday: Totals; batchesAwaitingRelease: number;
};
export type Controls = {
  sending: boolean;
  automatic: { on: boolean; dailyCapTzs: number | null; usedTodayTzs: number };
  limits: { onePayoutTzs: number | null; oneBatchTzs: number | null; ownerDailyTzs: number | null; payeeDailyTzs: number | null; reviewFromTzs: number | null };
  twoPeople: boolean;
};

export const SOURCES: Record<string, string> = {
  OWNER_INVOICE: "Owner invoice", OWNER_WITHDRAWAL: "Owner withdrawal", TOUR_BOOKING: "Tour balance", TOUR_ADVANCE: "Tour advance",
  DRIVER_TRIP: "Driver trip", SALES_PAYOUT: "Sales earnings", TENANCY: "Long-stay first month", EVENT_HIRE: "Event hire",
};
export const sourceName = (type: string) => SOURCES[type] ?? type;

/** The order money moves in. FAILED and SECURITY_REVIEW are off this road. */
export const ROAD = ["REQUESTED", "APPROVED", "BATCHED", "AUTHORIZED", "SUBMITTED", "PROCESSING", "PAID"] as const;
export const STATUS_NAME: Record<string, string> = {
  REQUESTED: "Requested", APPROVED: "Approved", BATCHED: "In a batch", AUTHORIZED: "Released", SUBMITTED: "Sent", PROCESSING: "Processing",
  PAID: "Paid", FAILED: "Failed", SECURITY_REVIEW: "Held for review",
};
export const statusName = (status: string) => STATUS_NAME[status] ?? status.charAt(0) + status.slice(1).toLowerCase().replace(/_/g, " ");

export const STALE_MINUTES = 30;
export const isStale = (p: Payout) =>
  ["SUBMITTED", "PROCESSING"].includes(p.status) && Boolean(p.submittedAt) && Date.now() - new Date(p.submittedAt!).getTime() > STALE_MINUTES * 60_000;

const EAT = "Africa/Dar_es_Salaam";
export const eatDate = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: EAT });
export const eatTime = (iso: string) => `${new Date(iso).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: EAT })} EAT`;
export const waited = (iso: string) => {
  const minutes = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 60_000));
  return minutes < 120 ? `${minutes} min` : minutes < 2880 ? `${Math.floor(minutes / 60)} hours` : `${Math.floor(minutes / 1440)} days`;
};

/** Account names arrive in capitals from the wallet; show them as names. */
export const tidyName = (name: string) => name.toLowerCase().replace(/\b([a-z])/g, (letter) => letter.toUpperCase());
export const initials = (name: string) => tidyName(name).split(/\s+/).filter(Boolean).slice(0, 2).map((word) => word[0]).join("") || "?";
const PROVIDERS: Record<string, string> = {
  vodacom: "M-Pesa", mpesa: "M-Pesa", tigo: "Mixx by Yas", yas: "Mixx by Yas", airtel: "Airtel Money", halotel: "HaloPesa", halopesa: "HaloPesa", azampesa: "AzamPesa",
};
export const providerName = (provider: string) => PROVIDERS[provider.toLowerCase()] ?? provider;

export const money = (value: number, currency = "TZS") => `${currency === "TZS" ? "TSh" : currency} ${Number(value).toLocaleString("en-US", { maximumFractionDigits: 2 })}`;
export const shortMoney = (value: number) => {
  const n = Number(value) || 0;
  if (n >= 1_000_000) return `TSh ${(n / 1_000_000).toFixed(n >= 10_000_000 ? 0 : 1).replace(/\.0$/, "")}M`;
  return n >= 10_000 ? `TSh ${Math.round(n / 1000)}K` : `TSh ${n.toLocaleString("en-US")}`;
};
export const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

const RETRY: Record<string, string> = {
  AUTH_RETRY: "It is safe to try again.", FRESHNESS: "It is safe to try again.",
  VALIDATION: "Correct the details first.", RECONCILE_FIRST: "Do not send it again. Check its status first.",
};
export function whatWentWrong(cause: any, fallback: string): string {
  const data = cause?.response?.data;
  if (data?.require2fa) return "Enter the finance code, then press the button again.";
  const said = typeof data?.error === "string" ? data.error : fallback;
  return data?.retryClass ? `${said} ${RETRY[data.retryClass] ?? "Check its status before trying again."}` : said;
}

const FLAGS: Record<string, string> = {
  RECENT_ACCOUNT_CHANGE: "The payout account just changed", RECENT_SIGN_IN_RESET: "Staff just reset this person's two-step sign-in", PAYEE_HAS_PRIOR_PAYOUT_ELSEWHERE: "Was paid on a different account before", AGREED_EVENT_ACCOUNT: "The owner agreed to this account for an event",
  FIRST_PAYOUT_TO_BENEFICIARY: "First payout to this account", AMOUNT_ABOVE_NORMAL_RANGE: "Far above this payee's usual amount", ACCOUNT_SHARED_ACROSS_PARTNERS: "Another partner uses the same account",
  AFTER_HOURS_APPROVAL: "Approved after hours", REPEATED_RECENT_FAILURES: "Recent payouts to this account failed", AMOUNT_AT_REVIEW_THRESHOLD: "At or above the review amount", PAYEE_DAILY_CAP_EXCEEDED: "Over the payee's daily limit",
};
/** Why the risk check looked twice, in plain words. */
export const flagsOf = (item: { riskFlags?: string[] | null }) => Array.isArray(item.riskFlags) ? item.riskFlags.map((flag) => FLAGS[flag] ?? flag.replace(/_/g, " ").toLowerCase()) : [];
export const severe = (item: { riskLevel?: string | null }) => ["HIGH", "CRITICAL"].includes(item.riskLevel ?? "");

type Tone = "good" | "bad" | "moving" | "held" | "plain";
const EVENTS: Record<string, string> = {
  SUBMIT_RESPONSE: "Sent to AzamPay", STATUS_POLL: "Status checked", CALLBACK: "AzamPay answered", AMOUNT_MISMATCH: "Amount did not match", PROVIDER_CORRELATION_MISMATCH: "Reference did not match",
};
/** One provider or safety event in plain words, and how it went. */
export function eventWords(event: PayoutEvent): { title: string; outcome: string | null; tone: Tone } {
  const status = String(event.status ?? "").toLowerCase();
  if (event.eventType === "SECURITY_REVIEW") return status === "cleared" ? { title: "Security hold cleared", outcome: null, tone: "good" } : { title: "Held by a safety check", outcome: null, tone: "held" };
  const title = EVENTS[event.eventType] ?? statusName(event.eventType);
  if (["AMOUNT_MISMATCH", "PROVIDER_CORRELATION_MISMATCH"].includes(event.eventType)) return { title, outcome: "held for review", tone: "held" };
  if (["success", "paid", "completed"].includes(status)) return { title, outcome: "paid", tone: "good" };
  if (["failure", "failed", "rejected"].includes(status)) return { title, outcome: "failed", tone: "bad" };
  if (["processing", "pending", "submitted", "accepted"].includes(status)) return { title, outcome: "in progress", tone: "moving" };
  return { title, outcome: status || null, tone: "plain" };
}
