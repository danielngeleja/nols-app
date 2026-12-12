import { customerRecordReference } from "./customerBookingReference.js";
import { agentNotificationAction } from "./agentNotificationAction.js";
export type OperatorNotificationShortcut = {
  kind: "booking" | "claim" | "workspace" | "web";
  label: string; needsAction: boolean;
  reference?: string; section?: string; memberId?: string; documentId?: string; caseId?: number;
  bookingCode?: string; tourBookingId?: number; advanceId?: number; claimKind?: "balance" | "advance";
  supportRequestId?: number; packageKey?: string; href?: string; securityMode?: string; companyDocumentId?: number;
};
const id = (value: unknown) => (typeof value === "number" || typeof value === "string" && /^[1-9]\d*$/.test(value)) && Number.isSafeInteger(Number(value)) && Number(value) > 0 ? Number(value) : undefined;
const text = (value: unknown) => typeof value === "string" && value.trim().length > 0 && value.length <= 150 && !/[\x00-\x1F\x7F]/.test(value) ? value.trim() : undefined;
export function operatorNotificationShortcut(raw: unknown, type?: string | null): OperatorNotificationShortcut | null {
  const meta = raw && typeof raw === "object" && !Array.isArray(raw) ? raw as Record<string, unknown> : {};
  const kind = String(meta.notificationKind || meta.kind || "").toLowerCase();
  if (/^(property_|owner_|long_stay_|event_hire_|nrms_|agent_assignment)/.test(kind)) return null;
  const action = agentNotificationAction(meta, type);
  let bookingId = id(meta.tourBookingId);
  const oldLink = typeof meta.link === "string" ? meta.link.match(/^\/account\/agent\/tour-bookings\/([1-9]\d*)$/) : null;
  if (!bookingId && oldLink) bookingId = id(oldLink[1]);
  const storedRef = typeof meta.tourBookingRef === "string" && /^tr_[A-Za-z0-9_-]{22}$/.test(meta.tourBookingRef) ? meta.tourBookingRef : undefined;
  const canonicalRef = bookingId ? customerRecordReference("tour", bookingId) : undefined;
  if (storedRef && canonicalRef && storedRef !== canonicalRef) return null;
  const linkedRef = action.href?.match(/^\/account\/agent\/tour-bookings\/(tr_[A-Za-z0-9_-]{22})$/)?.[1];
  const reference = canonicalRef || storedRef || linkedRef;
  const claimKinds = ["agent_payout_verified", "agent_payout_approved", "agent_payout_rejected", "agent_payout_disbursed", "agent_advance_approved", "agent_advance_rejected", "agent_balance_claimable"];
  if (claimKinds.includes(kind)) {
    const bookingCode = text(meta.bookingCode);
    if (!bookingId && !bookingCode) return { kind: "workspace", section: "revenue", label: "Open revenue & claims", needsAction: action.needsAction };
    return { kind: "claim", label: kind === "agent_balance_claimable" ? "Claim this balance" : "Open payout claim", needsAction: action.needsAction, tourBookingId: bookingId, bookingCode, advanceId: id(meta.advanceId), claimKind: kind.startsWith("agent_advance_") || meta.tranche === "ADVANCE" ? "advance" : "balance" };
  }
  if (reference) {
    const section = meta.caseId || type === "cancellation" || /^tour_case|^cancellation/.test(kind) ? "cases" : /traveller|document|permit/.test(kind) ? "travellers" : /complet|rating|review/.test(kind) ? "review" : "tasks";
    return { kind: "booking", reference, section, label: section === "cases" ? "Open guest case" : section === "travellers" ? "Review traveller submission" : section === "review" ? "Open delivery review" : "Open tour booking", needsAction: section === "cases" || section === "travellers" || action.needsAction, memberId: text(meta.memberId), documentId: text(meta.documentId), caseId: id(meta.caseId) };
  }
  if (/^agent_support_/.test(kind) && id(meta.supportRequestId)) return { kind:"workspace", section:"support", supportRequestId:id(meta.supportRequestId), label:"Open support reply", needsAction:false };
  if (/new_sign_in|security|session|password|two_factor|passkey/.test(kind)) return { kind: "workspace", section: "security", label: "Open account security", needsAction: action.needsAction, securityMode: /new_sign_in/.test(kind) ? "logins" : /session/.test(kind) ? "sessions" : /password/.test(kind) ? "password" : /two_factor/.test(kind) ? "2fa" : /passkey/.test(kind) ? "passkeys" : undefined };
  if (/contract/.test(kind)) return { kind: "workspace", section: "agreement", label: "Open partnership agreement", needsAction: action.needsAction };
  if (/package/.test(kind)) return { kind: "workspace", section: "packages", packageKey: text(meta.packageKey || meta.packageId), label: "Open tour package", needsAction: action.needsAction };
  if (/agent_profile_changes_requested/.test(kind)) return { kind: "web", href: "/account/agent/profile", label: "Update company profile", needsAction: true };
  if (/agent_document_rejected|account_document_request/.test(kind)) return { kind: "workspace", section: "documents", companyDocumentId: id(meta.documentId), label: "Review document request", needsAction: true };
  if (/agent_document/.test(kind)) return { kind: "workspace", section: "documents", companyDocumentId: id(meta.documentId), label: "Open verification documents", needsAction: action.needsAction };
  if (/agent_profile|agent_account/.test(kind)) return { kind: "workspace", section: "company", label: "Open company details", needsAction: action.needsAction };
  if (action.href?.startsWith("/account/agent/") && !action.href.startsWith("/account/agent/assignments")) return { kind: "web", href: action.href, label: action.label || "Open update", needsAction: action.needsAction };
  return null;
}
