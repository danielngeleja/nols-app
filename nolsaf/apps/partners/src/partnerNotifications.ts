import { operatorNoticeDestination, type OperatorNoticeDestination } from "./operatorNotificationLinks";
import { operatorClaimNoticeTarget, type OperatorClaimTarget } from "./operatorClaimLink";
import { apiRequest } from "@nolsaf/native-ui";

export type InboxRole = "owner" | "agent";
export type InboxTab = "unread" | "viewed";
export type Notice = { id: string; title: string; body: string; createdAt: string; unread: boolean; meta: Record<string, unknown> };
export type InboxPage = { items: Notice[]; total: number; totalUnread: number };
export const INBOX_PAGE_SIZE = 30;
export const topics = ["Bookings", "Long stays", "Hired events", "Properties", "Payments", "NRMS", "Updates"] as const;
export const operatorTopics = ["Tour bookings", "Traveller documents", "Guest cases", "Payout claims", "Packages", "Company", "Security", "Updates"] as const;
export type Topic = typeof topics[number] | typeof operatorTopics[number];
export const topicsForRole = (role: InboxRole): readonly Topic[] => role === "agent" ? operatorTopics : topics;
const count = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
export function parseInbox(raw: unknown): InboxPage {
  const data = raw as Record<string, unknown> | null;
  if (!data || data.error || !Array.isArray(data.items) || !count(data.total) || !count(data.totalUnread)) throw new Error("Your inbox is unavailable. Try refreshing.");
  const items = data.items.map((item: any): Notice => {
    if (!item || !/^[1-9]\d*$/.test(String(item.id)) || typeof item.title !== "string" || typeof item.body !== "string" || typeof item.unread !== "boolean" || typeof item.createdAt !== "string" || !Number.isFinite(Date.parse(item.createdAt))) throw new Error("The inbox returned an incomplete update. Try refreshing.");
    return { id: String(item.id), title: item.title, body: item.body, createdAt: item.createdAt, unread: item.unread,
      meta: item.meta && typeof item.meta === "object" && !Array.isArray(item.meta) ? item.meta : {} };
  });
  return { items, total: data.total, totalUnread: data.totalUnread };
}
export async function fetchInbox(token: string, role: InboxRole, tab: InboxTab, page = 1, pageSize = INBOX_PAGE_SIZE): Promise<InboxPage> {
  return parseInbox(await apiRequest(`/api/${role}/notifications?tab=${tab}&page=${page}&pageSize=${pageSize}`, { token }));
}
export async function changeInbox(token: string, role: InboxRole, action: "read" | "read-all" | "delete", id?: string) {
  if (action !== "read-all" && !/^[1-9]\d*$/.test(id ?? "")) throw new Error("This update has no valid identifier.");
  const path = action === "read-all" ? "mark-all-read" : `${id}${action === "read" ? "/mark-read" : ""}`;
  const result = await apiRequest<{ok?: boolean}>(`/api/${role}/notifications/${path}`, { token, method: action === "delete" ? "DELETE" : "POST" });
  if (result?.ok !== true) throw new Error("The change was not saved. Please try again.");
}
export function topicOf(note: Notice, role: InboxRole = "owner"): Topic {
  const kind = String(note.meta.notificationKind || note.meta.kind || "").toLowerCase();
  const text = kind + " " + note.title.toLowerCase();
  if (role === "agent") {
    if (note.meta.caseId != null || /cancellation|tour_case/.test(kind)) return "Guest cases";
    if (/payout|advance|balance|recovery/.test(kind)) return "Payout claims";
    if (/traveller|permit|roster/.test(kind) || note.meta.documentId != null && note.meta.tourBookingId != null) return "Traveller documents";
    if (/new_sign_in|security|session|password|passkey|two_factor/.test(kind)) return "Security";
    if (/package/.test(kind)) return "Packages";
    if (/profile|contract|account|agent_document/.test(kind)) return "Company";
    if (/tour_booking/.test(kind) || note.meta.tourBookingId != null) return "Tour bookings";
    return "Updates";
  }
  if (kind.startsWith("event_hire_") || /\bevent hire\b/.test(text)) return "Hired events";
  if (kind.startsWith("long_stay_") || /\blong[ -]stay\b/.test(text)) return "Long stays";
  if (/^nrms_|partnership|merchant_application/.test(kind) || text.includes("nrms")) return "NRMS";
  if (/payout|payment|invoice|recovery|advance|balance/.test(text)) return "Payments";
  if (/booking|cancellation|guest_code|long_stay|tenancy|traveller_roster/.test(text)) return "Bookings";
  if (/property|listing/.test(text)) return "Properties";
  return "Updates";
}
export function mergeInbox(previous: Notice[], next: Notice[]) {
  const map = new Map(previous.map(item => [item.id, item]));
  next.forEach(item => map.set(item.id, item));
  return [...map.values()];
}
export function noticeDate(value: string) {
  return new Date(value).toLocaleString("en-GB", { timeZone: "Africa/Dar_es_Salaam", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
}
export function noticeDay(value: string) {
  return new Date(value).toLocaleDateString("en-GB", { timeZone: "Africa/Dar_es_Salaam", day: "numeric", month: "long", year: "numeric" });
}
/** Mirrors the web's record-specific allowlist. Never open arbitrary metadata URLs. */
export function noticeDestination(role: InboxRole, meta: Record<string, unknown>): OperatorNoticeDestination | null {
  const kind = String(meta.notificationKind || meta.kind || "").toLowerCase();
  const id = (value: unknown) => (typeof value === "number" || typeof value === "string" && /^[1-9]\d*$/.test(value)) && Number.isSafeInteger(Number(value)) && Number(value) > 0 ? Number(value) : null;
  if (role === "agent") return operatorNoticeDestination(meta);
  const application = id(meta.applicationId), relatedProperty = id(meta.relatedPropertyId);
  if (/^merchant_application_(return|reject|approve)$/.test(kind) && application && relatedProperty) return { href:`/owner/nrms/payments?property=${relatedProperty}&application=${application}#application-status`,label:"View payment application"};
  const reference = typeof meta.bookingReference === "string" ? meta.bookingReference : "";
  if (kind === "event_hire_request" || kind === "event_hire_booking") {
    const ref = typeof meta.reference === "string" ? meta.reference : "";
    if (kind === "event_hire_request") return /^er_[A-Za-z0-9_-]{32}$/.test(ref)
      ? {href:`/owner/properties/events?tab=requests&ref=${ref}`,label:"Review date request"}
      : {href:"/owner/properties/events?tab=requests",label:"View date requests"};
    return /^ebk_[A-Za-z0-9_-]{32}$/.test(ref)
      ? {href:`/owner/properties/events?tab=bookings&eventBooking=${ref}`,label:"View event booking"}
      : {href:"/owner/properties/events?tab=bookings",label:"View event bookings"};
  }
  if (kind.startsWith("long_stay_")) {
    const ref = typeof meta.tenancyRef === "string" ? meta.tenancyRef : "";
    return /^tn_[A-Za-z0-9_-]{22}$/.test(ref)
      ? {href:`/owner/long-stays/${ref}`,label:kind === "long_stay_reservation_received" ? "Review reservation":"View reservation"}
      : {href:"/owner/long-stays",label:"Open long stays"};
  }
  if (/^bk_[A-Za-z0-9_-]{22}$/.test(reference) && ["booking_created","invoice_paid","cancellation_reviewing","cancellation_processing","cancellation_refunded","cancellation_rejected","booking_cancelled_by_guest"].includes(kind)) return {href:`/owner/bookings/checked-in/${reference}`,label:"View booking"};
  const property = id(meta.propertyId);
  if (property && ["property_submitted","property_approved","property_rejected","property_suspended","property_unsuspended"].includes(kind)) return {href:`/owner/properties/${property}`,label:"View property"};
  if (property && ["event_hire_approved","event_hire_returned"].includes(kind)) return {href:`/owner/properties/${property}/events`,label:kind==="event_hire_returned"?"Fix event hire":"View event hire"};
  if (kind === "property_review_received") return {href:"/owner/reviews",label:"Read and reply"};
  if (["sales_owner_confirmation_requested","sales_owner_confirmation_reminder"].includes(kind)) return {href:"/owner/partner-confirmations",label:"Answer now"};
  if (typeof meta.actionUrl === "string" && /^\/owner\/revenue\/receipts\/[1-9]\d*$/.test(meta.actionUrl.trim())) return {href:meta.actionUrl.trim(),label:"View receipt"};
  return null;
}
