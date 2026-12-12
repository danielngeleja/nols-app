import { beforeEach, expect, it, vi } from "vitest";
vi.mock("@nolsaf/native-ui", () => ({ apiRequest: vi.fn() }));
import { apiRequest } from "@nolsaf/native-ui";
import { fetchDocumentPreview, fetchTravellerRoster, parseTravellerRoster, safeTravellerDocumentUrl, reviewTripDocument, saveTravellerPermit, sendTravellerConcern } from "./operatorTravellerPermits";
import { noticeDestination } from "./partnerNotifications";
const request = vi.mocked(apiRequest), ref = "tr_abcdefghijklmnopqrstuv";
const roster = () => ({ ok: true, bookingId: 9, bookingRef: ref, bookingCode: "TOURABC123", status: "IN_PROGRESS", travelerCount: 1, members: [{ id: "member-1", fullName: "Traveller", documents: [], permitStatus: "NOT_STARTED", permitNote: null as string | null, permitHistory: [], documentConcerns: [] as any[] }] });
beforeEach(() => request.mockReset());
it("rejects a roster from another booking and duplicate traveller IDs", () => {
  expect(() => parseTravellerRoster({ ...roster(), bookingRef: "tr_other" }, ref)).toThrow(/matched/);
  expect(() => parseTravellerRoster({ ...roster(), members: [roster().members[0], roster().members[0]] }, ref)).toThrow(/incomplete/);
});
it("opens operator document notifications in the exact native booking tab", () => {
  const destination = noticeDestination("agent", { notificationKind: "agent_traveller_roster_updated", tourBookingRef: ref, memberId: "member-1" });
  expect(destination?.nativeBooking).toEqual({ reference: ref, section: "travellers", memberId: "member-1" });
});
it("sends the web permit body under both booking reference and member ID, then reads back", async () => {
  const after = roster(); after.members[0].permitStatus = "PROCESSING"; after.members[0].permitNote = "Submitted for processing";
  request.mockResolvedValueOnce(roster()).mockResolvedValueOnce({ ok: true }).mockResolvedValueOnce(after);
  expect((await saveTravellerPermit("token", ref, "member-1", "PROCESSING", " Submitted for processing ")).members[0].permitStatus).toBe("PROCESSING");
  expect(request).toHaveBeenNthCalledWith(2, `/api/agent/tour-bookings/${ref}/travellers/member-1/permit-status`, { token: "token", method: "PATCH", body: { permitStatus: "PROCESSING", permitNote: "Submitted for processing" } });
});
it("blocks a missing traveller and closed bookings without writing", async () => {
  request.mockResolvedValueOnce(roster()); await expect(saveTravellerPermit("token", ref, "another-member", "APPROVED", "")).rejects.toThrow(/no longer/); expect(request).toHaveBeenCalledTimes(1);
  request.mockReset(); request.mockResolvedValueOnce({ ...roster(), status: "COMPLETED" }); await expect(saveTravellerPermit("token", ref, "member-1", "APPROVED", "")).rejects.toThrow(/closed/); expect(request).toHaveBeenCalledTimes(1);
});
it("requires clear correction notes and never retries ambiguous saves", async () => {
  await expect(saveTravellerPermit("token", ref, "member-1", "REJECTED", " ")).rejects.toThrow(/correct/); expect(request).not.toHaveBeenCalled();
  request.mockResolvedValueOnce(roster()).mockRejectedValueOnce(new Error("Connection lost"));
  await expect(saveTravellerPermit("token", ref, "member-1", "PROCESSING", "Received")).rejects.toThrow("Connection lost"); expect(request).toHaveBeenCalledTimes(2);
});
it("requires authoritative saved feedback before reporting success", async () => {
  request.mockResolvedValueOnce(roster()).mockResolvedValueOnce({ ok: true }).mockResolvedValueOnce(roster());
  await expect(saveTravellerPermit("token", ref, "member-1", "APPROVED", "")).rejects.toThrow(/readback/);
});
it("persists document concerns to the booking-specific traveller and confirms readback", async () => {
  const after = roster(); after.members[0].documentConcerns = [{ id: "concern-1", concernType: "UNREADABLE", message: "Upload a clearer scan", createdAt: "2026-12-12T09:00:00Z" }];
  request.mockResolvedValueOnce(roster()).mockResolvedValueOnce({ ok: true }).mockResolvedValueOnce(after);
  await sendTravellerConcern("token", ref, "member-1", "UNREADABLE", "Upload a clearer scan");
  expect(request).toHaveBeenNthCalledWith(2, `/api/agent/tour-bookings/${ref}/travellers/member-1/document-concern`, { token: "token", method: "POST", body: { concernType: "UNREADABLE", message: "Upload a clearer scan" } });
});
it("accepts only secure explicit document links and valid booking references", async () => {
  for (const bad of ["javascript:alert(1)", "file:///private/passport", "http://example.com/doc", "https://user:pass@example.com/doc"]) expect(safeTravellerDocumentUrl(bad)).toBeNull();
  expect(safeTravellerDocumentUrl("https://res.cloudinary.com/demo/file.pdf")).toBe("https://res.cloudinary.com/demo/file.pdf");
  await expect(fetchTravellerRoster("token", "9")).rejects.toThrow(/valid booking/); expect(request).not.toHaveBeenCalled();
});

it("reviews trip attachments by document ID without assigning them to an invented traveller", async () => {
  const before = { ...roster(), bookingDocuments: [{ id: "doc-1", reviewStatus: "PENDING_REVIEW" }] };
  const after = { ...roster(), bookingDocuments: [{ id: "doc-1", reviewStatus: "NEEDS_CORRECTION", reviewNote: "Send a clearer scan" }] };
  request.mockResolvedValueOnce(before).mockResolvedValueOnce({ ok: true }).mockResolvedValueOnce(after);
  expect((await reviewTripDocument("token", ref, "doc-1", "NEEDS_CORRECTION", "Send a clearer scan")).bookingDocuments![0].reviewStatus).toBe("NEEDS_CORRECTION");
  expect(request).toHaveBeenNthCalledWith(2, `/api/agent/tour-bookings/${ref}/documents/doc-1/review`, { token: "token", method: "POST", body: { reviewStatus: "NEEDS_CORRECTION", reviewNote: "Send a clearer scan" } });
});

it("blocks review of a replacement file that arrived after the editor opened", async () => {
  request.mockResolvedValueOnce({ ...roster(), bookingDocuments: [{ id: "doc-1", revisionToken: "new-token", reviewStatus: "PENDING_REVIEW" }] });
  await expect(reviewTripDocument("token", ref, "doc-1", "ACCEPTED", "", "old-token")).rejects.toThrow(/replacement file/);
  expect(request).toHaveBeenCalledTimes(1);
});
it("uses the booking preview endpoint and never sends a raw file URL for signing", async () => {
  request.mockResolvedValueOnce({ ok: true, originalUrl: "https://example.test/original.pdf", previewUrl: "https://example.test/page2.jpg", page: 2, pageCount: 3, format: "pdf", fileName: "passport.pdf", revisionToken: "version" });
  const target = { scope: "booking" as const, documentId: "doc-1", expectedRevision: "version", label: "Passport" };
  expect((await fetchDocumentPreview("token", ref, target, 2)).pageCount).toBe(3);
  expect(request).toHaveBeenCalledWith(`/api/agent/tour-bookings/${ref}/documents/preview`, { token: "token", method: "POST", body: { scope: "booking", documentId: "doc-1", expectedRevision: "version", page: 2 } });
});
it("rejects a preview for a different file revision or an impossible PDF page", async () => {
  request.mockResolvedValueOnce({ ok: true, originalUrl: "https://example.test/file.pdf", previewUrl: "https://example.test/page.jpg", page: 2, pageCount: 1, revisionToken: "new" });
  await expect(fetchDocumentPreview("token", ref, { scope: "booking", documentId: "doc-1", label: "Passport", expectedRevision: "old" }, 2)).rejects.toThrow(/verified/);
});

it("does not send a second notification when a prior ambiguous save is already recorded", async () => {
  const saved = roster(); saved.members[0].documentConcerns = [{ id: "already-saved", concernType: "UNREADABLE", message: "Send a clearer scan", createdAt: "2026-12-12T09:00:00Z", status: "REQUESTED" }];
  request.mockResolvedValueOnce(saved);
  await sendTravellerConcern("token", ref, "member-1", "UNREADABLE", "Send a clearer scan");
  expect(request).toHaveBeenCalledTimes(1);
});
