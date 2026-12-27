import { expect, it } from "vitest";
import { resubmitCorrections, reviewCorrections, travellerRevision, tripDocumentRevision, tripSubmission } from "./tourDocumentReview.js";
it("tracks correction request, replacement and accepted review without deleting earlier decisions", () => {
  const original = { id: "doc-1", url: "old", reviewStatus: "NEEDS_CORRECTION", correctionStatus: "REQUESTED", correctionRequestedAt: "2026-12-12T08:00:00Z", reviewHistory: [{ id: "request", status: "NEEDS_CORRECTION" }] };
  const next = tripSubmission(original, { url: "new" }, "2026-12-12T09:00:00Z", "submission-2");
  expect(next.id).toBe("doc-1"); expect(next.revision).toBe(2); expect(next.correctionStatus).toBe("RESUBMITTED"); expect(next.reviewStatus).toBe("PENDING_REVIEW"); expect(next.reviewHistory).toHaveLength(2); expect(next.reviewHistory[1]).toMatchObject({ status: "RESUBMITTED", revision: 2 });
  expect(tripDocumentRevision(original)).not.toBe(tripDocumentRevision(next));
});
it("distinguishes first submissions from corrections and preserves immutable traveller content tokens", () => {
  const first = tripSubmission(undefined, { url: "file" }, "2026-12-12T09:00:00Z", "doc-1");
  expect(first.revision).toBe(1); expect(first.correctionStatus).toBeNull(); expect(first.reviewHistory[0].status).toBe("SUBMITTED");
  expect(travellerRevision({ id: "person", documentNumber: "A" })).not.toBe(travellerRevision({ id: "person", documentNumber: "B" }));
});
it("marks only open corrections resubmitted and only replacements reviewed", () => {
  const member = { documentConcerns: [{ id: "open", status: "REQUESTED" }, { id: "closed", status: "RESOLVED" }] };
  const submitted = resubmitCorrections(member, "2026-12-12T09:00:00Z"); expect(submitted[0]).toMatchObject({ status: "RESUBMITTED", resubmittedAt: "2026-12-12T09:00:00Z" }); expect(submitted[1].status).toBe("RESOLVED");
  const reviewed = reviewCorrections({ documentConcerns: submitted }, "2026-12-12T10:00:00Z", 3); expect(reviewed[0]).toMatchObject({ status: "RESOLVED", resolvedByAgentId: 3 });
});
