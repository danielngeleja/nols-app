import express from "express";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  resolve: vi.fn(), audit: vi.fn(),
  db: { booking: { findUnique: vi.fn(), findMany: vi.fn() }, property: { count: vi.fn(async () => 3), findMany: vi.fn(async () => []) } },
}));
vi.mock("@nolsaf/prisma", () => ({ prisma: h.db }));
vi.mock("../middleware/auth.js", () => ({ requireAuth: (_q: any, _s: any, next: any) => next(), requireRole: () => (_q: any, _s: any, next: any) => next() }));
vi.mock("../lib/performance.js", () => ({ withCache: vi.fn(), cacheKeys: {}, cacheTags: {}, measureTime: vi.fn() }));
vi.mock("../lib/adminRecordReference.js", () => ({ adminRecordReferenceOrNull: () => "ref", resolveAdminRecordReference: vi.fn() }));
vi.mock("../lib/adminBookingReference.js", () => ({ adminBookingReference: (id: number) => `bk_${id}`, resolveAdminBookingReference: h.resolve }));
vi.mock("../lib/audit.js", () => ({ auditOrThrow: h.audit }));

import { router } from "../routes/admin.performance.highlights.js";
const app = express().use(express.json()).use("/p", router);
const PHONE = "0700000001", EMAIL = "guest@example.com";

beforeEach(() => {
  vi.clearAllMocks();
  h.resolve.mockResolvedValue(7); h.audit.mockResolvedValue(undefined);
  h.db.booking.findUnique.mockResolvedValue({ id: 7, guestPhone: PHONE, user: { phone: null, email: EMAIL } });
});

describe("booking insights: who tried", () => {
  it("names the guests in the main read, but never sends a phone, an email or a row id", async () => {
    const row = { id: 7, propertyId: 2, userId: 5, guestPhone: PHONE, status: "NEW", createdAt: new Date(Date.now() - 40 * 3_600_000), checkIn: new Date(), checkOut: new Date(Date.now() + 86_400_000), totalAmount: 90_000, invoices: [] };
    h.db.booking.findMany.mockImplementation(async (q: any) => (q.where.id ? [{ id: 7, guestName: "Asha Test", nationality: "Kenya", user: null, property: { title: "Lodge A" } }] : q.where.status ? [] : [row]));
    const res = await request(app).get("/p/booking-insights?type=LODGE&days=30");
    expect(res.status).toBe(200);
    expect(res.body.tries).toEqual([expect.objectContaining({ ref: "bk_7", name: "Asha Test", country: "Kenya", stay: "Lodge A", spot: 0, end: "LEFT" })]);
    expect(res.body.tries[0]).not.toHaveProperty("bookingId");
    expect(JSON.stringify(res.body)).not.toContain(PHONE);
  });

  it("opens one contact and records it", async () => {
    const res = await request(app).post("/p/booking-insights/contact").send({ ref: "bk_7" });
    expect(res.body).toEqual({ phone: PHONE, email: EMAIL });
    expect(h.audit).toHaveBeenCalledWith(expect.anything(), expect.anything(), "BOOKING_GUEST_CONTACT_OPENED", "BOOKING", null, expect.anything(), 7);
    expect(JSON.stringify(h.audit.mock.calls[0].slice(2))).not.toContain(PHONE);
  });

  it("gives nothing when the record could not be saved, or the booking is unknown", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    h.audit.mockRejectedValueOnce(new Error("down"));
    const failed = await request(app).post("/p/booking-insights/contact").send({ ref: "bk_7" });
    expect(failed.status).toBe(500);
    expect(JSON.stringify(failed.body)).not.toContain(PHONE);
    h.resolve.mockResolvedValueOnce(null);
    expect((await request(app).post("/p/booking-insights/contact").send({ ref: 7 })).status).toBe(404);
  });
});
