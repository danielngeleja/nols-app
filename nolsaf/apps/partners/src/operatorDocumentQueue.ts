import { attachmentCorrectionStage, travellerCorrectionStage, type BookingTripDocument, type TravellerPermit, type TravellerRoster } from "./operatorTravellerPermits";
export type QueueRecord = { kind: "traveller"; value: TravellerPermit } | { kind: "attachment"; value: BookingTripDocument };
export type QueueFilter = "all" | "attention" | "resubmitted" | "ready";
export type ReviewEvent = { id: string; title: string; note?: string | null; at: string; revision?: number };
export const queueKey = (record: QueueRecord) => `${record.kind}:${record.value.id}`;
export function queueStatus(record: QueueRecord) {
  const stage = record.kind === "traveller" ? travellerCorrectionStage(record.value) : attachmentCorrectionStage(record.value);
  if (stage === "requested") return { label: "Awaiting correction", tone: "amber", group: "attention" } as const;
  if (stage === "resubmitted") return { label: "Resubmitted", tone: "blue", group: "resubmitted" } as const;
  if (record.kind === "attachment") return record.value.reviewStatus === "ACCEPTED" ? { label: "Accepted", tone: "green", group: "ready" } as const : { label: "Needs review", tone: "slate", group: "attention" } as const;
  return record.value.permitStatus === "APPROVED" ? { label: "Permit approved", tone: "green", group: "ready" } as const : record.value.permitStatus === "PROCESSING" ? { label: "Processing", tone: "teal", group: "all" } as const : { label: record.value.permitStatus === "NOT_STARTED" ? "Needs review" : record.value.permitStatus.replace(/_/g, " "), tone: "slate", group: "attention" } as const;
}
export function queueRecords(roster: TravellerRoster): QueueRecord[] {
  return [...roster.members.map(value => ({ kind: "traveller", value } as const)), ...(roster.bookingDocuments || []).map(value => ({ kind: "attachment", value } as const))];
}
export function filterDocumentQueue(records: QueueRecord[], filter: QueueFilter, query: string) {
  const term = query.trim().toLowerCase();
  return records.filter(record => (filter === "all" || queueStatus(record).group === filter) && (!term || [record.kind === "traveller" ? record.value.fullName : record.value.label, record.value.id, record.kind === "traveller" ? record.value.nationality : record.value.fileName].some(value => value?.toLowerCase().includes(term))));
}
const statusLabel = (status: string) => ({ NOT_STARTED: "Review required", PROCESSING: "Permit processing", APPROVED: "Permit approved", REJECTED: "Correction requested", SUBMITTED: "File submitted", RESUBMITTED: "Replacement submitted", NEEDS_CORRECTION: "Correction requested", ACCEPTED: "Document accepted", PENDING_REVIEW: "Review pending" } as Record<string, string>)[status] || status.replace(/_/g, " ");
export function documentReviewEvents(record: QueueRecord): ReviewEvent[] {
  let events: ReviewEvent[];
  if (record.kind === "attachment") {
    events = (record.value.reviewHistory || []).map((event, index) => ({ ...event, id: `review-${event.id}-${index}`, title: statusLabel(event.status) }));
    if (record.value.uploadedAt && !events.some(event => event.at === record.value.uploadedAt)) events.push({ id: "upload", at: record.value.uploadedAt, title: "File uploaded", revision: record.value.revision });
  } else {
    const concerns = record.value.documentConcerns;
    events = record.value.permitHistory.filter(event => !concerns.some(concern => concern.createdAt === event.at && concern.message === event.note)).map((event, index) => ({ ...event, id: `permit-${event.id}-${index}`, title: statusLabel(event.status) }));
    concerns.forEach((concern, index) => {
      events.push({ id: `request-${concern.id}-${index}`, title: "Correction requested", at: concern.requestedAt || concern.createdAt, note: concern.message });
      if (concern.resubmittedAt) events.push({ id: `resubmit-${concern.id}-${index}`, title: "Updated details submitted", at: concern.resubmittedAt });
      if (concern.resolvedAt) events.push({ id: `resolved-${concern.id}-${index}`, title: "Correction reviewed", at: concern.resolvedAt });
    });
  }
  return events.filter(event => Number.isFinite(Date.parse(event.at))).sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
}
