import express from "express";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  booking: { findMany: vi.fn(), findUnique: vi.fn() },
  bookingPaymentCase: { findUnique: vi.fn(), create: vi.fn() },
}));
vi.mock("@nolsaf/prisma", () => ({ prisma: db }));
vi.mock("../middleware/auth.js", () => ({
  requireAuth: (req: any, _res: unknown, next: () => void) => { req.user = { id: 5 }; next(); },
  blockImpersonated: (_req: unknown, _res: unknown, next: () => void) => next(),
}));
vi.mock("../lib/customerBookingReference.js", () => ({ isCustomerBookingReference: () => true, matchesCustomerBookingReference: () => true }));
vi.mock("../lib/bookingPaymentCaseReference.js", () => ({ bookingPaymentCaseReference: () => "PC-SAMPLE" }));
vi.mock("../lib/bookingPaymentCaseEligibility.js", () => ({ paymentReportEligibility: () => ({ state: "UNVERIFIED", availableAt: null }) }));
vi.mock("../lib/notifications.js", () => ({ notifyAdmins: vi.fn(async () => undefined) }));

import router from "../routes/customer.bookingPaymentCases.js";

const app = express().use(express.json(), router);
const report = (extra: object) => request(app).post("/").send({ bookingReference: "bk_sample", approximatePaidAt: new Date(Date.now() - 3_600_000).toISOString(), ...extra });

describe("reporting a payment with no attempt on record", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    db.booking.findMany.mockResolvedValue([{ id: 9 }]);
    db.booking.findUnique.mockResolvedValue({ id: 9, status: "NEW", code: null, invoices: [] });
    db.bookingPaymentCase.findUnique.mockResolvedValue(null);
    db.bookingPaymentCase.create.mockResolvedValue({ id: 1, status: "UNVERIFIED_REPORT" });
  });
  it("needs the payer phone digits for mobile money", async () => {
    const res = await report({ paymentMethod: "MOBILE_MONEY" });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/last 4 digits/);
    expect(db.bookingPaymentCase.create).not.toHaveBeenCalled();
  });
  it("accepts mobile money with the digits, and other methods without them", async () => {
    expect((await report({ paymentMethod: "MOBILE_MONEY", payerPhoneLast4: "1234" })).status).toBeLessThan(300);
    expect((await report({ paymentMethod: "CARD" })).status).toBeLessThan(300);
    expect(db.bookingPaymentCase.create).toHaveBeenCalledTimes(2);
  });
});
