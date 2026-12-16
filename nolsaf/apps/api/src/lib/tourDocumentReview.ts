import { createHash } from "node:crypto";
export function travellerRevision(member: Record<string, any>) {
  return createHash("sha256").update(JSON.stringify([member.id, member.fullName, member.nationality, member.dateOfBirth, member.documentType, member.documentNumber, member.documentExpiry, member.documentUrl, member.documents, member.updatedAt || member.createdAt])).digest("hex");
}
export function tripDocumentRevision(doc: Record<string, any>) {
  return createHash("sha256").update(JSON.stringify([doc.id, doc.url, doc.uploadedAt, doc.revision || 1])).digest("hex");
}
export function resubmitCorrections(member: Record<string, any>, at: string) {
  return (Array.isArray(member.documentConcerns) ? member.documentConcerns : []).map((concern: any) => ["REQUESTED", undefined, null].includes(concern.status) ? { ...concern, status: "RESUBMITTED", resubmittedAt: at } : concern);
}
export function reviewCorrections(member: Record<string, any>, at: string, agentId: number) {
  return (Array.isArray(member.documentConcerns) ? member.documentConcerns : []).map((concern: any) => ["REQUESTED", "RESUBMITTED", undefined, null].includes(concern.status) ? { ...concern, status: "RESOLVED", resolvedAt: at, resolvedByAgentId: agentId } : concern);
}
export function tripSubmission(old: Record<string, any> | undefined, input: Record<string, any>, at: string, id: string) {
  const resubmitted = old?.reviewStatus === "NEEDS_CORRECTION" || ["REQUESTED", "RESUBMITTED"].includes(old?.correctionStatus);
  const revision = old ? (Number.isSafeInteger(old.revision) ? old.revision : 1) + 1 : 1;
  return { ...input, id: old?.id || id, uploadedAt: at, revision, reviewStatus: "PENDING_REVIEW", reviewNote: null, correctionStatus: resubmitted ? "RESUBMITTED" : null, correctionRequestedAt: old?.correctionRequestedAt || null, resubmittedAt: resubmitted ? at : null, reviewHistory: [...(Array.isArray(old?.reviewHistory) ? old!.reviewHistory : []), { id, status: old ? "RESUBMITTED" : "SUBMITTED", at, revision }].slice(-100) };
}
