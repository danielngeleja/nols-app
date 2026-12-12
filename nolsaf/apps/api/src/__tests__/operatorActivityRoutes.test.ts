import express from "express";
import request from "supertest";
import { beforeEach, expect, it, vi } from "vitest";
const h = vi.hoisted(() => ({ agent: { findUnique: vi.fn() }, tourBooking: { findFirst: vi.fn(), updateMany: vi.fn(), update: vi.fn() }, $transaction: vi.fn(), createNotice: vi.fn(), publishNotice: vi.fn() }));
vi.mock("@nolsaf/prisma", () => ({ prisma: h }));
vi.mock("../middleware/auth.js", () => ({ requireRole: () => (req: any, _res: any, next: any) => { req.user = { id: 7, role: "AGENT" }; next(); }, blockImpersonated: (_req: any, _res: any, next: any) => next() }));
vi.mock("../middleware/rateLimit.js", () => ({ limitAgentPortalRead: (_q: any, _s: any, next: any) => next(), limitAgentNotifyAdmin: (_q: any, _s: any, next: any) => next(), limitAgentProfileWrite: (_q: any, _s: any, next: any) => next(), limitAgentRevenueClaim: (_q: any, _s: any, next: any) => next() }));
vi.mock("../lib/notifications.js", () => ({ notifyAdmins: vi.fn(), notifyUser: vi.fn(), createUserNotification: h.createNotice, publishUserNotification: h.publishNotice }));
import router from "../routes/agent.assignments.js";
function app() { const a = express(); a.use(express.json()); a.use("/api/agent", router); return a; }
const plan = { itinerary: [{ day: 1, timeline: [{ label: "Pickup" }, { label: "Game drive" }] }] };
const row = () => ({ id: 9, status: "IN_PROGRESS", bookingCode: "TOURABC123", metadata: {}, packageSnapshot: plan, endDate: new Date("2026-12-15T18:00:00Z"), updatedAt: new Date("2026-12-12T09:00:00Z") });
beforeEach(() => { vi.clearAllMocks(); h.agent.findUnique.mockResolvedValue({ id: 3, status: "ACTIVE" }); h.tourBooking.findFirst.mockResolvedValue(row()); h.tourBooking.updateMany.mockResolvedValue({ count: 1 }); h.$transaction.mockImplementation((work: any) => work(h)); h.createNotice.mockResolvedValue({ id: 1 }); });
it("scopes real activity writes to the operator and rejects arbitrary task IDs", async () => {
  const response = await request(app()).post("/api/agent/tour-bookings/9/activity-checks").send({ activityId: "invented", checked: true, totalActivities: 1 });
  expect(response.status).toBe(409); expect(h.tourBooking.updateMany).not.toHaveBeenCalled();
  expect(h.tourBooking.findFirst.mock.calls[0][0].where).toMatchObject({ id: 9, operatorAgentId: 3 });
});
it("uses the actual plan count rather than a phone's claim of one task", async () => {
  const response = await request(app()).post("/api/agent/tour-bookings/9/activity-checks").send({ activityId: "d1-1-pickup", checked: true, totalActivities: 1 });
  expect(response.status).toBe(200); expect(response.body.locked).toBe(false);
  expect(response.body.activityChecks["d1-1-pickup"]).toBeTruthy();
  expect(h.tourBooking.updateMany.mock.calls[0][0].data.status).toBeUndefined();
});
it("preserves legacy web ticks and locks only when every booked task is delivered", async () => {
  h.tourBooking.findFirst.mockResolvedValue({ ...row(), metadata: { activityChecks: { "d1-1-pickup": "2026-12-12T09:00:00Z", unrelated: "2026-12-12T09:00:00Z" } } });
  const response = await request(app()).post("/api/agent/tour-bookings/9/activity-checks").send({ activityId: "d1-2-game-drive", checked: true, totalActivities: 1 });
  expect(response.status).toBe(200); expect(response.body.locked).toBe(true); expect(response.body.status).toBe("OPERATOR_COMPLETED");
  expect(response.body.activityChecks["d1-1-pickup"]).toBe("2026-12-12T09:00:00Z");
  const update = h.tourBooking.updateMany.mock.calls[0][0]; expect(update.where).toMatchObject({ id: 9, operatorAgentId: 3, updatedAt: row().updatedAt });
  expect(update.data.status).toBe("OPERATOR_COMPLETED"); expect(update.data.disputeWindowEndsAt).toBeInstanceOf(Date);
});
it("does not count unrelated saved IDs as delivered activities", async () => {
  h.tourBooking.findFirst.mockResolvedValue({ ...row(), metadata: { activityProgress: { checks: { bogus: { checkedAt: "2026-12-12T09:00:00Z" } } } } });
  const response = await request(app()).post("/api/agent/tour-bookings/9/activity-checks").send({ activityId: "d1-1-pickup", checked: true });
  expect(response.status).toBe(200); expect(response.body.locked).toBe(false);
});
it("refuses updates for refunded and operator-completed trips", async () => {
  for (const status of ["REFUNDED", "CANCELLED", "OPERATOR_COMPLETED", "COMPLETED"]) {
    h.tourBooking.findFirst.mockResolvedValue({ ...row(), status });
    expect((await request(app()).post("/api/agent/tour-bookings/9/activity-checks").send({ activityId: "d1-1-pickup", checked: true })).status).toBe(400);
  }
  expect(h.tourBooking.updateMany).not.toHaveBeenCalled();
});
it("returns a conflict rather than overwriting simultaneous edits", async () => {
  h.tourBooking.updateMany.mockResolvedValue({ count: 0 });
  const response = await request(app()).post("/api/agent/tour-bookings/9/activity-checks").send({ activityId: "d1-1-pickup", checked: true });
  expect(response.status).toBe(409); expect(response.body.ok).toBe(false);
});
it("does not validate pickup on a closed trip even with a matching guest code", async () => {
  h.tourBooking.findFirst.mockResolvedValue({ ...row(), status: "REFUNDED" });
  expect((await request(app()).post("/api/agent/tour-bookings/9/validate-pickup").send({ codeSuffix: "ABC123" })).status).toBe(409);
  expect(h.tourBooking.updateMany).not.toHaveBeenCalled();
});
it("persists a real pickup and returns an existing validation without changing its time", async () => {
  const response = await request(app()).post("/api/agent/tour-bookings/9/validate-pickup").send({ codeSuffix: "ABC123" });
  expect(response.status).toBe(200); expect(response.body.pickupValidation.validated).toBe(true); expect(h.tourBooking.updateMany).toHaveBeenCalledTimes(1);
  h.tourBooking.findFirst.mockResolvedValue({ ...row(), metadata: { pickupValidation: { validated: true, validatedAt: "2026-12-12T09:00:00Z" } } });
  const again = await request(app()).post("/api/agent/tour-bookings/9/validate-pickup").send({ codeSuffix: "ABC123" });
  expect(again.status).toBe(200); expect(again.body.pickupValidation.validatedAt).toBe("2026-12-12T09:00:00Z"); expect(h.tourBooking.updateMany).toHaveBeenCalledTimes(1);
});

const travellerRow = () => ({ ...row(), customerId: 4, metadata: { groupMembers: [{ id: "member-1", fullName: "Guest", documentNumber: "SECRET-PASSPORT", documentUrl: "https://example.test/passport.png" }] } });
it("accepts the memberId route parameter and saves permit feedback with a linked notification", async () => {
  h.tourBooking.findFirst.mockResolvedValue(travellerRow());
  const response = await request(app()).patch("/api/agent/tour-bookings/9/travellers/member-1/permit-status").send({ permitStatus: "PROCESSING", permitNote: "Documents received" });
  expect(response.status).toBe(200); expect(response.body.member.id).toBe("member-1");
  const saved = h.tourBooking.updateMany.mock.calls[0][0]; expect(saved.where).toMatchObject({ id: 9, operatorAgentId: 3, updatedAt: row().updatedAt });
  expect(saved.data.metadata.groupMembers[0].permitHistory[0].status).toBe("PROCESSING");
  expect(h.createNotice).toHaveBeenCalledWith(h, 4, "tour_permit_status", expect.objectContaining({ tourBookingId: 9, memberId: "member-1", action: expect.objectContaining({ screen: "TravellerGroups" }) }));
  expect(JSON.stringify(h.createNotice.mock.calls[0][3])).not.toContain("SECRET-PASSPORT"); expect(h.publishNotice).toHaveBeenCalledTimes(1);
});
it("stores document feedback against the same traveller instead of only sending a transient alert", async () => {
  h.tourBooking.findFirst.mockResolvedValue(travellerRow());
  const response = await request(app()).post("/api/agent/tour-bookings/9/travellers/member-1/document-concern").send({ concernType: "UNREADABLE", message: "Please upload a clearer scan" });
  expect(response.status).toBe(200); expect(h.tourBooking.updateMany.mock.calls[0][0].data.metadata.groupMembers[0].documentConcerns[0]).toMatchObject({ concernType: "UNREADABLE", message: "Please upload a clearer scan" });
  expect(h.createNotice).toHaveBeenCalledWith(h, 4, "document_concern", expect.objectContaining({ memberId: "member-1", tourBookingId: 9 }));
});
it("rejects another traveller ID, missing correction notes and closed bookings", async () => {
  h.tourBooking.findFirst.mockResolvedValue(travellerRow());
  expect((await request(app()).patch("/api/agent/tour-bookings/9/travellers/other/permit-status").send({ permitStatus: "APPROVED" })).status).toBe(404);
  expect((await request(app()).patch("/api/agent/tour-bookings/9/travellers/member-1/permit-status").send({ permitStatus: "REJECTED", permitNote: "" })).status).toBe(400);
  h.tourBooking.findFirst.mockResolvedValue({ ...travellerRow(), status: "REFUNDED" });
  expect((await request(app()).patch("/api/agent/tour-bookings/9/travellers/member-1/permit-status").send({ permitStatus: "APPROVED" })).status).toBe(409);
  expect(h.tourBooking.updateMany).not.toHaveBeenCalled(); expect(h.createNotice).not.toHaveBeenCalled();
});
it("does not send permit notifications if a traveller changed during review", async () => {
  h.tourBooking.findFirst.mockResolvedValue(travellerRow()); h.tourBooking.updateMany.mockResolvedValue({ count: 0 });
  expect((await request(app()).patch("/api/agent/tour-bookings/9/travellers/member-1/permit-status").send({ permitStatus: "APPROVED" })).status).toBe(409);
  expect(h.createNotice).not.toHaveBeenCalled(); expect(h.publishNotice).not.toHaveBeenCalled();
});
it("reviews a trip attachment using its own document ID and not a traveller ID", async () => {
  h.tourBooking.findFirst.mockResolvedValue({ ...travellerRow(), metadata: { travellerDocuments: [{ id: "doc-1", label: "Passport copy", url: "https://example.test/id.pdf" }] } });
  const response = await request(app()).post("/api/agent/tour-bookings/9/documents/doc-1/review").send({ reviewStatus: "NEEDS_CORRECTION", reviewNote: "Please replace the unreadable scan" });
  expect(response.status).toBe(200); expect(response.body.document.reviewStatus).toBe("NEEDS_CORRECTION");
  expect(h.tourBooking.updateMany.mock.calls[0][0].data.metadata.travellerDocuments[0].reviewHistory[0].status).toBe("NEEDS_CORRECTION");
  expect(h.createNotice.mock.calls[0][3]).toMatchObject({ documentId: "doc-1", tourBookingId: 9 }); expect(h.createNotice.mock.calls[0][3].memberId).toBeUndefined();
});
it("refuses decisions on a document or traveller revision that changed after it was opened", async () => {
  h.tourBooking.findFirst.mockResolvedValue({ ...travellerRow(), metadata: { groupMembers: travellerRow().metadata.groupMembers, travellerDocuments: [{ id: "doc-1", url: "new-file", uploadedAt: "2026-12-12T10:00:00Z" }] } });
  const expectedRevision = "a".repeat(64);
  expect((await request(app()).post("/api/agent/tour-bookings/9/documents/doc-1/review").send({ reviewStatus: "ACCEPTED", expectedRevision })).status).toBe(409);
  expect((await request(app()).patch("/api/agent/tour-bookings/9/travellers/member-1/permit-status").send({ permitStatus: "APPROVED", expectedRevision })).status).toBe(409);
  expect(h.tourBooking.updateMany).not.toHaveBeenCalled(); expect(h.createNotice).not.toHaveBeenCalled();
});
it("closes saved corrections when the operator records a reviewed processing outcome", async () => {
  h.tourBooking.findFirst.mockResolvedValue({ ...travellerRow(), metadata: { groupMembers: [{ id: "member-1", fullName: "Guest", documentConcerns: [{ id: "c1", status: "RESUBMITTED", message: "Clearer scan", resubmittedAt: "2026-12-12T09:00:00Z" }] }] } });
  expect((await request(app()).patch("/api/agent/tour-bookings/9/travellers/member-1/permit-status").send({ permitStatus: "PROCESSING", permitNote: "Replacement checked" })).status).toBe(200);
  expect(h.tourBooking.updateMany.mock.calls[0][0].data.metadata.groupMembers[0].documentConcerns[0]).toMatchObject({ status: "RESOLVED", resolvedByAgentId: 3 });
});
