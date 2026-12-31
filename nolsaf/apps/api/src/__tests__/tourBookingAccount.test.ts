import express from "express";
import jwt from "jsonwebtoken";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({ tourBooking: { findUnique: vi.fn(), updateMany: vi.fn(async () => ({ count: 1 })) } }));
vi.mock("@nolsaf/prisma", () => ({ prisma: db }));
vi.mock("../lib/serviceAvailability.js", () => ({ getPaymentMethodAvailability: vi.fn(async () => ({ enabled: true, reason: null })) }));
vi.mock("../lib/publicLinkSecrets.js", () => ({ publicLinkSigningSecret: () => "test-link-key", verifyWithAnyPublicLinkSecret: (token: string, options: jwt.VerifyOptions) => { try { return jwt.verify(token, "test-link-key", options); } catch { return null; } } }));
vi.mock("../middleware/rateLimit.js", async (load) => ({ ...(await load<object>()), limitPublicTourBookingCreate: (_q: unknown, _s: unknown, next: () => void) => next() }));
vi.mock("../lib/redisRateLimitStore.js", async (load) => ({ ...(await load<object>()), rateLimitWithRedis: () => (_q: unknown, _s: unknown, next: () => void) => next() }));

import router, { signTourBookingAccessToken } from "../routes/public.tourBookings.js";

const app = (userId?: number) => {
  const server = express();
  server.use(express.json(), (req, _res, next) => { if (userId) (req as any).user = { id: userId }; next(); }, router);
  return server;
};
// Old enough that paying is refused right after the owner is settled, so no provider is ever called.
const booking = { id: 7, status: "PENDING_PAYMENT", paymentStatus: "UNPAID", currency: "TZS", grossAmount: 600000, unitPrice: 300000, commissionPercent: 0, commissionAmount: 0, createdAt: new Date(0), paidAt: null, customerId: null };
const token = () => signTourBookingAccessToken(7);
const pay = (userId?: number, accessToken = token()) => request(app(userId)).post("/7/initiate-payment").send({ phoneNumber: "0712345678", provider: "Mpesa", accessToken });

describe("who a tour belongs to", () => {
  beforeEach(() => { vi.clearAllMocks(); db.tourBooking.findUnique.mockResolvedValue(booking); });
  it("goes to the signed-in payer only while it has no owner and is unpaid", async () => {
    expect((await pay(31)).status).toBe(410);
    expect(db.tourBooking.updateMany).toHaveBeenCalledWith({ where: { id: 7, customerId: null, paidAt: null, paymentStatus: { not: "PAID" } }, data: { customerId: 31 } });
  });
  it("is left alone for a signed-out payer or a wrong link", async () => {
    await pay();
    expect((await pay(31, jwt.sign({ tourBookingId: 7 }, "another-key"))).status).toBe(403);
    expect(db.tourBooking.updateMany).not.toHaveBeenCalled();
  });
  it("tells the page when the account is still needed", async () => {
    for (const [customerId, needsAccount] of [[null, true], [31, false]] as const) {
      db.tourBooking.findUnique.mockResolvedValue({ ...booking, createdAt: new Date(), customerId });
      const res = await request(app()).get("/7/payment-status").query({ accessToken: token() });
      expect(res.body.booking.needsAccount).toBe(needsAccount);
      expect(res.body.booking).not.toHaveProperty("customerId");
    }
  });
  it("shows the tour's photo and the operator's name, never how to reach the operator before paying", async () => {
    db.tourBooking.findUnique.mockResolvedValue({ ...booking, createdAt: new Date(), packageSnapshot: { images: ["javascript:x", "https://cdn.test/a.jpg"] }, operatorSnapshot: { companyName: "Sample Tours", contactPhone: "0712000000", contactEmail: "a@b.test" } });
    const { booking: shown } = (await request(app()).get("/7/payment-status").query({ accessToken: token() })).body;
    expect(shown.photo).toBe("https://cdn.test/a.jpg");
    expect(shown.operatorSnapshot).toEqual({ companyName: "Sample Tours" });
    expect(shown).not.toHaveProperty("packageSnapshot");
  });
});
