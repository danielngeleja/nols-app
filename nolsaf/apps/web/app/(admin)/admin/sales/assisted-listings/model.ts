export type Status = "DRAFTING" | "SUBMITTED" | "RETURNED" | "APPROVED" | "PAUSED_OBJECTION" | "CANCELLED";
export type Action = "RESUME" | "CANCEL" | "WITHDRAW";
export type Row = {
  id: number;
  status: Status;
  ownerAccount: "CREATED" | "ATTACHED_EXISTING";
  ownerName: string | null;
  ownerPhone: string;
  ownerEngaged: boolean;
  property: { title: string; status: string; regionName: string | null; district: string | null } | null;
  partner: { id: number; code: string; name: string | null };
  visit: { capturedAt: string; distanceMeters: number | null; status: string } | null;
  noticeSentAt: string | null;
  liveNoticeSentAt: string | null;
  objectedAt: string | null;
  objectionNote: string | null;
  statusBeforeObjection: string | null;
  submittedAt: string | null;
  approvedAt: string | null;
  cancelReason: string | null;
  updatedAt: string;
};
export type Tab = "OPEN" | "REVIEW" | "LIVE" | "QUERIES" | "CLOSED";

/** A listing sent back to the partner is still being listed, so it stands with the drafts. */
export const TAB_STATUS: Record<Tab, Status[]> = { OPEN: ["RETURNED", "DRAFTING"], REVIEW: ["SUBMITTED"], LIVE: ["APPROVED"], QUERIES: ["PAUSED_OBJECTION"], CLOSED: ["CANCELLED"] };
export const STATUS_TEXT: Record<Status, string> = { DRAFTING: "Partner listing", SUBMITTED: "In property review", RETURNED: "Returned to partner", APPROVED: "Live", PAUSED_OBJECTION: "Owner query", CANCELLED: "Cancelled" };

export const eat = (value: string | null) => (value ? `${new Date(value).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Africa/Dar_es_Salaam" })} EAT` : "");
export const where = (row: Row) => [row.property?.district, row.property?.regionName].filter(Boolean).join(", ") || "Location not set";
