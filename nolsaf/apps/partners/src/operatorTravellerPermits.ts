import { apiRequest } from "@nolsaf/native-ui";
export const permitOptions = [{ value: "NOT_STARTED", label: "Not started" }, { value: "PROCESSING", label: "Processing" }, { value: "APPROVED", label: "Approved" }, { value: "REJECTED", label: "Needs correction" }] as const;
export type PermitStatus = typeof permitOptions[number]["value"];
export const concernOptions = [{ value: "MISSING_DOCUMENT", label: "Missing document" }, { value: "MISMATCH", label: "Details do not match" }, { value: "EXPIRED", label: "Expired document" }, { value: "UNREADABLE", label: "Unreadable scan" }, { value: "OTHER", label: "Other" }] as const;
export type TravellerDocument = { id?: string | null; type?: string | null; label?: string | null; number?: string | null; url?: string | null; fileName?: string | null; uploadedAt?: string | null };
export type TravellerPermit = { id: string; revisionToken?: string; fullName: string; nationality?: string | null; dateOfBirth?: string | null; documentNumber?: string | null; documentType?: string | null; documentExpiry?: string | null; phone?: string | null; email?: string | null; notes?: string | null; documents: TravellerDocument[]; permitStatus: string; permitNote?: string | null; permitUpdatedAt?: string | null; updatedAt?: string | null; permitHistory: { id: string; status: string; note?: string | null; at: string }[]; documentConcerns: { id: string; concernType: string; message: string; createdAt: string; status?: "REQUESTED" | "RESUBMITTED" | "RESOLVED"; requestedAt?: string; resubmittedAt?: string; resolvedAt?: string }[] };
export type BookingTripDocument = TravellerDocument & { id: string; revisionToken?: string; revision?: number; correctionStatus?: string | null; correctionRequestedAt?: string | null; resubmittedAt?: string | null; correctionResolvedAt?: string | null; reviewStatus?: string; reviewNote?: string | null; reviewedAt?: string | null; reviewHistory?: { id: string; status: string; note?: string | null; at: string }[] };
export type TravellerRoster = { bookingId: number; bookingRef: string; bookingCode: string; travelerCount: number | null; status: string; members: TravellerPermit[]; bookingDocuments?: BookingTripDocument[] };
function endpoint(ref: string, memberId?: string) { if (!/^tr_[A-Za-z0-9_-]{22}$/.test(ref)) throw new Error("Open travellers from a valid booking."); if (memberId != null && (!memberId || memberId.length > 120)) throw new Error("This traveller has no valid booking-specific ID."); return `/api/agent/tour-bookings/${ref}/travellers${memberId == null ? "" : `/${encodeURIComponent(memberId)}`}`; }
export function parseTravellerRoster(raw: unknown, reference: string): TravellerRoster {
  const data = raw as TravellerRoster & { ok?: boolean };
  if (data?.ok !== true || data.bookingRef !== reference || !Number.isSafeInteger(data.bookingId) || !Array.isArray(data.members) || typeof data.status !== "string") throw new Error("The traveller list could not be matched to this booking. Reload to retry.");
  if (data.bookingDocuments != null && (!Array.isArray(data.bookingDocuments) || data.bookingDocuments.some(doc => !doc || typeof doc.id !== "string" || !doc.id) || new Set(data.bookingDocuments.map(doc => doc.id)).size !== data.bookingDocuments.length)) throw new Error("The trip attachments could not be verified. Reload this booking.");
  const ids = new Set<string>();
  for (const member of data.members) {
    if (!member || typeof member.id !== "string" || !member.id || ids.has(member.id) || !Array.isArray(member.documents) || typeof member.permitStatus !== "string") throw new Error("The booking returned an incomplete traveller record. Reload before processing.");
    ids.add(member.id);
  }
  return { ...data, members: data.members.map(member => ({ ...member, permitHistory: Array.isArray(member.permitHistory) ? member.permitHistory : [], documentConcerns: Array.isArray(member.documentConcerns) ? member.documentConcerns : [] })) };
}
export async function fetchTravellerRoster(token: string, reference: string) { return parseTravellerRoster(await apiRequest(endpoint(reference), { token }), reference); }
export function permitsReadOnly(status: string) { return ["OPERATOR_COMPLETED", "COMPLETED", "CHECKED_OUT", "DONE", "FINISHED", "CANCELED", "CANCELLED", "REFUNDED", "REJECTED", "EXPIRED"].includes(status.toUpperCase()); }
export async function saveTravellerPermit(token: string, reference: string, memberId: string, permitStatus: PermitStatus, permitNote: string, expectedRevision?: string) {
  if (!permitOptions.some(option => option.value === permitStatus) || permitNote.length > 500 || (permitStatus === "REJECTED" && !permitNote.trim())) throw new Error("Explain what the traveller needs to correct (up to 500 characters).");
  const before = await fetchTravellerRoster(token, reference);
  if (permitsReadOnly(before.status) || !before.members.some(member => member.id === memberId)) throw new Error("This booking is closed or this traveller is no longer in the group. Reload to review.");
  if (expectedRevision && before.members.find(member => member.id === memberId)?.revisionToken !== expectedRevision) throw new Error("New traveller details arrived. Reload and review them before saving.");
  const existing = before.members.find(member => member.id === memberId)!;
  if (existing.permitStatus === permitStatus && (existing.permitNote || "") === permitNote.trim()) return before;
  const result = await apiRequest<{ ok: boolean }>(`${endpoint(reference, memberId)}/permit-status`, { token, method: "PATCH", body: { permitStatus, permitNote: permitNote.trim(), ...(expectedRevision ? { expectedRevision } : {}) } });
  if (result?.ok !== true) throw new Error("Permit update was not confirmed. Reload before trying again.");
  const after = await fetchTravellerRoster(token, reference), saved = after.members.find(member => member.id === memberId);
  if (saved?.permitStatus !== permitStatus || (saved.permitNote || "") !== permitNote.trim()) throw new Error("The permit readback did not match. Reload before trying again.");
  return after;
}
export async function sendTravellerConcern(token: string, reference: string, memberId: string, concernType: string, message: string, expectedRevision?: string) {
  if (!concernOptions.some(option => option.value === concernType) || message.trim().length < 5 || message.trim().length > 500) throw new Error("Explain the document concern in 5–500 characters.");
  const before = await fetchTravellerRoster(token, reference);
  if (permitsReadOnly(before.status) || !before.members.some(member => member.id === memberId)) throw new Error("This traveller’s document review is closed. Reload to review.");
  if (expectedRevision && before.members.find(member => member.id === memberId)?.revisionToken !== expectedRevision) throw new Error("New traveller details arrived. Reload before requesting a correction.");
  if (before.members.find(member => member.id === memberId)?.documentConcerns.some(concern => (!concern.status || concern.status === "REQUESTED") && concern.concernType === concernType && concern.message === message.trim())) return before;
  const result = await apiRequest<{ ok: boolean }>(`${endpoint(reference, memberId)}/document-concern`, { token, method: "POST", body: { concernType, message: message.trim(), ...(expectedRevision ? { expectedRevision } : {}) } });
  if (result?.ok !== true) throw new Error("Feedback was not confirmed. Reload before sending again.");
  const after = await fetchTravellerRoster(token, reference);
  if (!after.members.find(member => member.id === memberId)?.documentConcerns.some(concern => concern.concernType === concernType && concern.message === message.trim())) throw new Error("Feedback could not be read back. Reload before sending again.");
  return after;
}
export function safeTravellerDocumentUrl(value: unknown) { if (typeof value !== "string") return null; try { const url = new URL(value); return url.protocol === "https:" && !url.username && !url.password ? url.toString() : null; } catch { return null; } }

export async function reviewTripDocument(token: string, reference: string, documentId: string, reviewStatus: string, reviewNote: string, expectedRevision?: string) {
  if (!["PENDING_REVIEW", "ACCEPTED", "NEEDS_CORRECTION"].includes(reviewStatus) || reviewNote.length > 500 || reviewStatus === "NEEDS_CORRECTION" && reviewNote.trim().length < 5) throw new Error("Explain the document correction in at least five characters.");
  const before = await fetchTravellerRoster(token, reference);
  if (permitsReadOnly(before.status) || !before.bookingDocuments?.some(doc => doc.id === documentId)) throw new Error("This document is no longer available for review. Reload this booking.");
  if (expectedRevision && before.bookingDocuments?.find(doc => doc.id === documentId)?.revisionToken !== expectedRevision) throw new Error("A replacement file arrived. Reload and view it before saving your review.");
  const existing = before.bookingDocuments!.find(doc => doc.id === documentId)!;
  if (existing.reviewStatus === reviewStatus && (existing.reviewNote || "") === reviewNote.trim()) return before;
  const r = await apiRequest<{ ok: boolean }>(`/api/agent/tour-bookings/${reference}/documents/${encodeURIComponent(documentId)}/review`, { token, method: "POST", body: { reviewStatus, reviewNote: reviewNote.trim(), ...(expectedRevision ? { expectedRevision } : {}) } });
  if (r?.ok !== true) throw new Error("Document review could not be confirmed. Reload before trying again.");
  const after = await fetchTravellerRoster(token, reference), saved = after.bookingDocuments?.find(doc => doc.id === documentId);
  if (saved?.reviewStatus !== reviewStatus || (saved.reviewNote || "") !== reviewNote.trim()) throw new Error("Saved document feedback did not match. Reload to confirm the review.");
  return after;
}

export type DocumentPreviewTarget = { scope: "booking" | "traveller" | "case"; caseId?: number; eventId?: number; documentId?: string; memberId?: string; documentIndex?: number; expectedRevision?: string; label: string };
export type DocumentPreview = { originalUrl: string; previewUrl: string | null; page: number; pageCount: number | null; format: string; fileName: string; revisionToken: string };
export async function fetchDocumentPreview(token: string, reference: string, target: DocumentPreviewTarget, page = 1, signal?: AbortSignal): Promise<DocumentPreview> {
  endpoint(reference);
  const { label: _label, ...body } = target;
  const route = target.scope === "case" ? `/api/agent/tour-bookings/${reference}/cases/${target.caseId}/evidence/preview` : `/api/agent/tour-bookings/${reference}/documents/preview`;
  const result = await apiRequest<DocumentPreview & { ok: boolean }>(route, { token, ...(signal ? { signal } : {}), method: "POST", body: target.scope === "case" ? { eventId: target.eventId, documentIndex: target.documentIndex, page } : { ...body, page } });
  if (result?.ok !== true || !safeTravellerDocumentUrl(result.originalUrl) || result.previewUrl != null && !safeTravellerDocumentUrl(result.previewUrl) || result.page !== page || result.pageCount != null && (!Number.isSafeInteger(result.pageCount) || result.pageCount < page) || target.expectedRevision && target.expectedRevision !== result.revisionToken) throw new Error("The document preview could not be verified. Reload this record.");
  return result;
}
export type CorrectionStage = "requested" | "resubmitted" | "reviewed" | null;
export function travellerCorrectionStage(member: TravellerPermit): CorrectionStage {
  if (member.documentConcerns.some(concern => concern.status === "REQUESTED" || !concern.status)) return "requested";
  if (member.documentConcerns.some(concern => concern.status === "RESUBMITTED")) return "resubmitted";
  if (member.documentConcerns.some(concern => concern.status === "RESOLVED")) return "reviewed";
  return member.permitStatus === "REJECTED" ? "requested" : null;
}
export function attachmentCorrectionStage(doc: BookingTripDocument): CorrectionStage {
  return doc.correctionStatus === "REQUESTED" || doc.reviewStatus === "NEEDS_CORRECTION" ? "requested" : doc.correctionStatus === "RESUBMITTED" ? "resubmitted" : doc.correctionStatus === "RESOLVED" ? "reviewed" : null;
}
