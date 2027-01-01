import type { RefundMoney } from "@/components/account/RefundFlow";

export type CancelStatus = "SUBMITTED" | "REVIEWING" | "NEED_INFO" | "APPROVED" | "REFUND_PENDING" | "REFUNDED" | "REJECTED" | "WITHDRAWN";
export type StayToCancel = RefundMoney & {
  reference: string; title: string; place: string; bookedAt: string; checkIn: string; checkOut: string;
  eligible: boolean; reason: string | null; moving: boolean; until: { full: string | null; half: string | null };
  /** Event entries bought with this stay, and whether they go back with it. */
  entries?: { count: number; amount: number; back: boolean } | null; calledOff?: boolean;
  open: { reference: string; status: CancelStatus } | null;
};
export type CancelRow = {
  id: number; reference: string; status: CancelStatus; bookingCode: string; policyRefundPercent: number | null; refundAmount: string | number | null; createdAt: string; updatedAt: string;
  booking: { checkIn: string; checkOut: string; property: { title: string } };
};
export const HELP_EMAIL = "cancellation@nolsaf.com";
/** One word for each state, the same on the list and on the page. */
export const WORD: Record<CancelStatus, string> = {
  SUBMITTED: "Sent to NoLSAF", REVIEWING: "Being checked", NEED_INFO: "Your answer is needed", APPROVED: "Approved", REFUND_PENDING: "Refund on its way", REFUNDED: "Refunded", REJECTED: "Not approved", WITHDRAWN: "Taken back",
};
export const isOver = (status: CancelStatus) => ["REFUNDED", "REJECTED", "WITHDRAWN"].includes(status);
export const reasonOf = (error: unknown, or: string) => (error as { response?: { data?: { error?: string } } })?.response?.data?.error ?? or;
/** "SHERATON HOTEL" reads as "Sheraton Hotel"; mixed-case names stay as written. */
export const tidy = (value?: string | null) => { const text = String(value || "").trim(); return !text || text !== text.toUpperCase() ? text : text.toLowerCase().replace(/\b([a-z])/g, (c) => c.toUpperCase()); };
