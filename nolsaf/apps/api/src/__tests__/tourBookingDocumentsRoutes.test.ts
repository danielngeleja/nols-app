import express from "express";
import request from "supertest";
import { beforeEach, expect, it, vi } from "vitest";
const h = vi.hoisted(() => ({ tourBooking: { findFirst: vi.fn(), updateMany: vi.fn() }, agent: { findUnique: vi.fn() }, $transaction: vi.fn(), notice: vi.fn(), publish: vi.fn() }));
vi.mock("@nolsaf/prisma", () => ({ prisma: h }));
vi.mock("../middleware/auth.js", () => ({ requireAuth: (req: any, _res: any, next: any) => { req.user = { id: 4, role: "CUSTOMER" }; next(); } }));
vi.mock("../lib/notifications.js", () => ({ notifyAdmins: vi.fn(), createUserNotification: h.notice, publishUserNotification: h.publish }));
import router from "../routes/customer.tourBookings.js";
function app() { const a = express(); a.use(express.json()); a.use("/api/customer/tour-bookings", router); return a; }
const row = () => ({ id: 9, customerId: 4, bookingCode: "TOURABC123", operatorAgentId: 3, status: "CONFIRMED", paymentStatus: "PAID", paidAt: new Date(), updatedAt: new Date("2026-12-12T09:00:00Z"), metadata: { groupMembers: [{ id: "person-1" }], travellerDocuments: [] as any[] } });
beforeEach(() => { vi.clearAllMocks(); h.tourBooking.findFirst.mockResolvedValue(row()); h.tourBooking.updateMany.mockResolvedValue({ count: 1 }); h.agent.findUnique.mockResolvedValue({ userId: 7 }); h.$transaction.mockImplementation((work: any) => work(h)); h.notice.mockResolvedValue({ id: 2 }); });
const upload = { type: "TRAVEL_PASSPORT", label: "Passport", url: "https://res.cloudinary.com/demo/passport.pdf", fileName: "passport.pdf" };
it("saves trip uploads on the owned booking and sends a document-scoped operator update", async () => {
  const response = await request(app()).put("/api/customer/tour-bookings/9/documents").send(upload);
  expect(response.status).toBe(200); expect(response.body.document).toMatchObject({ ...upload, reviewStatus: "PENDING_REVIEW" }); expect(response.body.document.id).toBeTruthy();
  expect(h.tourBooking.findFirst.mock.calls[0][0].where).toEqual({ id: 9, customerId: 4 });
  const update = h.tourBooking.updateMany.mock.calls[0][0]; expect(update.where).toEqual({ id: 9, customerId: 4, updatedAt: row().updatedAt }); expect(update.data.metadata.groupMembers[0].id).toBe("person-1");
  expect(h.notice.mock.calls[0][3]).toMatchObject({ tourBookingId: 9, documentId: response.body.document.id }); expect(h.notice.mock.calls[0][3].memberId).toBeUndefined(); expect(JSON.stringify(h.notice.mock.calls[0][3])).not.toContain(upload.url);
});
it("keeps a stable booking document ID while resetting review for a replacement upload", async () => {
  const booking = row(); booking.metadata.travellerDocuments = [{ ...upload, id: "doc-1", reviewStatus: "ACCEPTED", reviewHistory: [{ id: "old-review" }] }]; h.tourBooking.findFirst.mockResolvedValue(booking);
  const response = await request(app()).put("/api/customer/tour-bookings/9/documents").send({ ...upload, url: "https://res.cloudinary.com/demo/replaced.pdf" });
  expect(response.status).toBe(200); expect(response.body.document.id).toBe("doc-1"); expect(response.body.document.reviewStatus).toBe("PENDING_REVIEW"); expect(response.body.document.reviewHistory).toHaveLength(2); expect(response.body.document.revision).toBe(2);
  expect(h.tourBooking.updateMany.mock.calls[0][0].data.metadata.travellerDocuments).toHaveLength(1);
});
it("rejects another booking, closed submissions and insecure URLs", async () => {
  h.tourBooking.findFirst.mockResolvedValue(null); expect((await request(app()).put("/api/customer/tour-bookings/9/documents").send(upload)).status).toBe(404);
  h.tourBooking.findFirst.mockResolvedValue({ ...row(), status: "COMPLETED" }); expect((await request(app()).put("/api/customer/tour-bookings/9/documents").send(upload)).status).toBe(409);
  expect((await request(app()).put("/api/customer/tour-bookings/9/documents").send({ ...upload, url: "file:///private/id" })).status).toBe(400);
  expect(h.tourBooking.updateMany).not.toHaveBeenCalled(); expect(h.notice).not.toHaveBeenCalled();
});
it("does not overwrite operator feedback or send alerts after a simultaneous edit", async () => {
  h.tourBooking.updateMany.mockResolvedValue({ count: 0 });
  expect((await request(app()).put("/api/customer/tour-bookings/9/documents").send(upload)).status).toBe(409); expect(h.notice).not.toHaveBeenCalled(); expect(h.publish).not.toHaveBeenCalled();
});
