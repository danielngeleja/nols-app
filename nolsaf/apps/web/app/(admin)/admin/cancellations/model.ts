import { Ban, BadgeCheck, Hourglass, MessageCircleQuestion, ReceiptText, ScanSearch, Send, type LucideIcon } from "lucide-react";

export type Step = "asked" | "review" | "guest" | "refund" | "refunded" | "refused" | "closed";
/** The road every request walks. The last two are where it stops without a refund. */
export const ROAD: Array<{ key: Step; label: string; Icon: LucideIcon }> = [
  { key: "asked", label: "New request", Icon: Send }, { key: "review", label: "In review", Icon: ScanSearch }, { key: "guest", label: "Guest to answer", Icon: MessageCircleQuestion }, { key: "refund", label: "Refund to send", Icon: Hourglass }, { key: "refunded", label: "Refunded", Icon: BadgeCheck },
];
export const ENDS: Array<{ key: Step; label: string; Icon: LucideIcon }> = [{ key: "refused", label: "Refused", Icon: Ban }, { key: "closed", label: "Closed", Icon: ReceiptText }];
export const nameOf = (step: Step) => [...ROAD, ...ENDS].find((one) => one.key === step)?.label ?? "Closed";

export type Service = "all" | "stays" | "tours";
export type Row = { service: "stays" | "tours"; step: Step; code: string; title: string; who: string | null; askedAt: string; movedAt: string; percent: number | null; money: number | null; currency: string; href: string };
export type Desk = { services: { stays: number; tours: number }; steps: Record<Step, number>; owed: Record<string, number>; found: number; page: number; items: Row[] };

export type Charges = { exempt?: boolean; cardSurcharge?: number; bankCharges?: number; adminCharge?: number; totalCharges?: number; netRefundAmount?: number };
export type Payment = { paid: number; proved: boolean; receipt?: string | null; reference: string | null; method: string | null; paidAt: string | null };

export const cash = (amount: number | null | undefined, currency = "TZS") => `${currency === "TZS" ? "TSh" : currency} ${Math.round(Number(amount ?? 0)).toLocaleString("en-GB")}`;
const EAT = { timeZone: "Africa/Dar_es_Salaam" } as const;
export const day = (value: string | null | undefined) => (value ? new Date(value).toLocaleDateString("en-GB", { ...EAT, day: "numeric", month: "short", year: "numeric" }) : "Not kept");
export const time = (value: string | null | undefined) => (value ? `${new Date(value).toLocaleString("en-GB", { ...EAT, day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })} EAT` : "Not kept");
export function since(value: string, now = Date.now()) {
  const minutes = Math.max(1, Math.floor((now - new Date(value).getTime()) / 60_000));
  if (minutes < 60) return `${minutes} min`;
  if (minutes < 1440) return `${Math.floor(minutes / 60)} h`;
  const days = Math.floor(minutes / 1440);
  return days === 1 ? "1 day" : `${days} days`;
}
const DAY = 86_400_000;
/** Longer than our own promise: a day to decide, six hours to send money back. */
export const isLate = (step: Step, movedAt: string, now = Date.now()) => (step === "refund" ? DAY / 4 : step === "asked" || step === "review" ? DAY : Infinity) < now - new Date(movedAt).getTime();
const CODES = /^[A-Z0-9_]+$/;
/** "PARTIAL_50_96H" is our own code; people read words. */
export const plain = (rule: string | null) => !rule ? null : CODES.test(rule) ? ({ FREE_24H_72H: "Free cancellation", FULL_GRACE: "Free cancellation", PARTIAL_50_96H: "Half back", PARTIAL_50: "Half back", NON_REFUNDABLE: "Not refundable", AFTER_CHECKIN: "Already checked in", NOT_ELIGIBLE: "Outside the policy", LATE_EXCEPTION_ONLY: "Too late, unless there is a good reason", STARTED_EXCEPTION_ONLY: "Tour already started", MANUAL_REVIEW: "Needs your judgement", MOVE_FAILED: "NoLSAF could not find another place", EVENT_CALLED_OFF: "The event was called off" } as Record<string, string>)[rule] ?? rule.replace(/_/g, " ").toLowerCase() : rule;
export const reason = (error: unknown) => (error as { response?: { data?: { error?: string } } })?.response?.data?.error ?? "That did not work. Try again.";
