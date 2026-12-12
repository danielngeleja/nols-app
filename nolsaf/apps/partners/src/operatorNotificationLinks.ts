import { operatorClaimNoticeTarget, type OperatorClaimTarget } from "./operatorClaimLink";
export type OperatorBookingSection = "tasks" | "travellers" | "cases" | "tracking" | "review" | "guest";
export type OperatorBookingTarget = { reference?: string; bookingId?: number; section: OperatorBookingSection; memberId?: string; documentId?: string; caseId?: number };
export type OperatorWorkspaceTarget = { section: "packages" | "company" | "documents" | "agreement" | "security" | "revenue" | "support"; supportRequestId?: number; packageKey?: string; claimTarget?: OperatorClaimTarget; securityMode?: "logins" | "sessions" | "password" | "2fa" | "passkeys"; companyDocumentId?: number };
export type OperatorNoticeDestination = { href: string; label: string; needsAction?: boolean; nativeClaim?: OperatorClaimTarget; nativeBooking?: OperatorBookingTarget; nativeWorkspace?: OperatorWorkspaceTarget };
const id = (value: unknown) => (typeof value === "number" || typeof value === "string" && /^[1-9]\d*$/.test(value)) && Number.isSafeInteger(Number(value)) && Number(value) > 0 ? Number(value) : undefined;
const text = (value: unknown) => typeof value === "string" && value.length > 0 && value.length <= 150 && !/[\x00-\x1F\x7F]/.test(value) ? value : undefined;
const reference = (value: unknown) => typeof value === "string" && /^tr_[A-Za-z0-9_-]{22}$/.test(value) ? value : undefined;
const section = (value: unknown): OperatorBookingSection => ["tasks", "travellers", "cases", "tracking", "review", "guest"].includes(String(value)) ? value as OperatorBookingSection : "tasks";
function safeWebPath(value: unknown) { if (typeof value !== "string" || !value.startsWith("/account/agent/") || /[\\\x00-\x1F]/.test(value)) return null; try { const url = new URL(value, "https://operator.invalid"); return url.origin === "https://operator.invalid" && url.pathname.startsWith("/account/agent/") && !url.pathname.includes("/assignments") ? url.pathname + url.search + url.hash : null; } catch { return null; } }
function fromShortcut(raw: unknown): OperatorNoticeDestination | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const target = raw as Record<string, unknown>, label = text(target.label) || "Open update", needsAction = target.needsAction === true;
  if (target.kind === "booking") {
    const ref = reference(target.reference); if (!ref) return null;
    return { href: `/account/agent/tour-bookings/${ref}`, label, needsAction, nativeBooking: { reference: ref, section: section(target.section), ...(text(target.memberId) ? { memberId: text(target.memberId) } : {}), ...(text(target.documentId) ? { documentId: text(target.documentId) } : {}), ...(id(target.caseId) ? { caseId: id(target.caseId) } : {}) } };
  }
  if (target.kind === "claim") {
    const tourBookingId = id(target.tourBookingId), bookingCode = text(target.bookingCode);
    if (!tourBookingId && !bookingCode || !["balance", "advance"].includes(String(target.claimKind))) return null;
    return { href: "/account/agent/revenues", label, needsAction, nativeClaim: { kind: target.claimKind as "balance" | "advance", ...(tourBookingId ? { tourBookingId } : {}), ...(bookingCode ? { bookingCode } : {}), ...(id(target.advanceId) ? { advanceId: id(target.advanceId) } : {}) } };
  }
  if (target.kind === "workspace" && target.section === "support" && id(target.supportRequestId)) return { href: "/account/agent", label, needsAction, nativeWorkspace: { section: "support", supportRequestId: id(target.supportRequestId) } };
  if (target.kind === "workspace" && ["packages", "company", "documents", "agreement", "security", "revenue"].includes(String(target.section))) return { href: "/account/agent", label, needsAction, nativeWorkspace: { section: target.section as OperatorWorkspaceTarget["section"], ...(text(target.packageKey) ? { packageKey: text(target.packageKey) } : {}), ...(["logins", "sessions", "password", "2fa", "passkeys"].includes(String(target.securityMode)) ? { securityMode: target.securityMode as OperatorWorkspaceTarget["securityMode"] } : {}), ...(id(target.companyDocumentId) ? { companyDocumentId: id(target.companyDocumentId) } : {}) } };
  const href = target.kind === "web" ? safeWebPath(target.href) : null;
  return href ? { href, label, needsAction } : null;
}
export function operatorNoticeDestination(meta: Record<string, unknown>): OperatorNoticeDestination | null {
  // An explicit server null means this update has no supported shortcut.
  if (Object.prototype.hasOwnProperty.call(meta, "operatorShortcut")) return fromShortcut(meta.operatorShortcut);
  const kind = String(meta.notificationKind || meta.kind || "").toLowerCase();
  if (/^(property_|owner_|long_stay_|event_hire_|nrms_|agent_assignment)/.test(kind)) return null;
  const claim = operatorClaimNoticeTarget(meta);
  if (claim) return claim.tourBookingId || claim.bookingCode ? { href: "/account/agent/revenues", label: claim.kind === "advance" ? "View advance claim" : "View payout claim", nativeClaim: claim } : { href: "/account/agent/revenues", label: "Open revenue & claims", nativeWorkspace: { section: "revenue" } };
  const linked = typeof meta.link === "string" ? meta.link.match(/^\/account\/agent\/tour-bookings\/(tr_[A-Za-z0-9_-]{22}|[1-9]\d*)$/) : null;
  const ref = reference(meta.tourBookingRef) || reference(linked?.[1]), bookingId = id(meta.tourBookingId) || id(linked?.[1]);
  if ((ref || bookingId) && (kind.startsWith("agent_") || id(meta.caseId) || linked)) {
    const targetSection: OperatorBookingSection = id(meta.caseId) ? "cases" : /traveller|document|permit/.test(kind) ? "travellers" : /complet|rating/.test(kind) ? "review" : "tasks";
    return { href: `/account/agent/tour-bookings/${ref || bookingId}`, label: targetSection === "travellers" ? "Review travellers & permits" : targetSection === "cases" ? "Open guest case" : "View tour booking", nativeBooking: { ...(ref ? { reference: ref } : { bookingId }), section: targetSection, ...(text(meta.memberId) ? { memberId: text(meta.memberId) } : {}), ...(text(meta.documentId) ? { documentId: text(meta.documentId) } : {}), ...(id(meta.caseId) ? { caseId: id(meta.caseId) } : {}) } };
  }
  if (kind === "account_document_request" || kind === "agent_document_rejected") return { href: "/account/agent/documents", label: "Respond to document request" };
  if (/new_sign_in|security|session|password/.test(kind)) return { href: "/account/agent/security", label: "Review account security", nativeWorkspace: { section: "security" } };
  if (/agent_contract/.test(kind)) return { href: "/account/agent/contract", label: "Open agreement", nativeWorkspace: { section: "agreement" } };
  if (/agent_profile_changes_requested/.test(kind)) return { href: "/account/agent/profile", label: "Update company profile" };
  if (/agent_profile|agent_account/.test(kind)) return { href: "/account/agent/profile/preview", label: "Open company details", nativeWorkspace: { section: "company" } };
  if (/agent_package/.test(kind)) return { href: "/account/agent/profile", label: "Open package", nativeWorkspace: { section: "packages", ...(text(meta.packageKey || meta.packageId) ? { packageKey: text(meta.packageKey || meta.packageId) } : {}) } };
  return null;
}
