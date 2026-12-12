import { expect, it, vi } from "vitest";
vi.mock("@nolsaf/native-ui", () => ({ apiRequest: vi.fn() }));
import { documentReviewEvents, filterDocumentQueue, queueStatus, type QueueRecord } from "./operatorDocumentQueue";
const person = (): QueueRecord => ({ kind: "traveller", value: { id: "person-1", fullName: "Guest One", nationality: "Tanzanian", documents: [], permitStatus: "NOT_STARTED", permitHistory: [], documentConcerns: [] } });
it("separates correction requests, resubmissions and ready records using real saved state", () => {
  const request = person(); if (request.kind !== "traveller") return;
  request.value.documentConcerns = [{ id: "c1", concernType: "UNREADABLE", message: "Upload a clearer scan", createdAt: "2026-12-12T08:00:00Z", status: "REQUESTED" }];
  expect(queueStatus(request).group).toBe("attention");
  request.value.documentConcerns[0].status = "RESUBMITTED"; expect(queueStatus(request).group).toBe("resubmitted");
  request.value.documentConcerns[0].status = "RESOLVED"; request.value.permitStatus = "PROCESSING"; expect(queueStatus(request).label).toBe("Processing");
  request.value.permitStatus = "APPROVED"; expect(queueStatus(request).group).toBe("ready");
});
it("does not count an accepted attachment as an approved traveller permit", () => {
  const doc: QueueRecord = { kind: "attachment", value: { id: "doc-1", label: "Passport copy", reviewStatus: "ACCEPTED" } };
  expect(queueStatus(doc).label).toBe("Accepted");
  expect(filterDocumentQueue([person(), doc], "ready", "")).toEqual([doc]);
  expect(filterDocumentQueue([person(), doc], "all", "passport")).toEqual([doc]);
});
it("shows correction milestones only when their timestamps were actually recorded", () => {
  const record = person(); if (record.kind !== "traveller") return;
  record.value.documentConcerns = [{ id: "c1", concernType: "UNREADABLE", message: "Replace scan", createdAt: "2026-12-12T08:00:00Z", status: "RESUBMITTED", resubmittedAt: "2026-12-12T09:00:00Z" }];
  record.value.permitHistory = [{ id: "h1", status: "REJECTED", note: "Replace scan", at: "2026-12-12T08:00:00Z" }];
  const events = documentReviewEvents(record);
  expect(events.map(event => event.title)).toEqual(["Updated details submitted", "Correction requested"]);
  expect(events.some(event => event.title === "Correction reviewed")).toBe(false);
});
it("preserves submission and review chronology without making up missing dates", () => {
  const record: QueueRecord = { kind: "attachment", value: { id: "doc-1", uploadedAt: "2026-12-12T09:00:00Z", reviewHistory: [{ id: "a", status: "NEEDS_CORRECTION", note: "Replace file", at: "2026-12-12T08:00:00Z" }, { id: "bad", status: "ACCEPTED", at: "unknown" }] } };
  expect(documentReviewEvents(record).map(event => event.title)).toEqual(["File uploaded", "Correction requested"]);
});
