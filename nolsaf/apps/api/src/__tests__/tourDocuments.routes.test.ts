import express from "express";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

const findBooking = vi.hoisted(() => vi.fn());
vi.mock("@nolsaf/prisma", () => ({ prisma: { tourBooking: { findFirst: findBooking } } }));
vi.mock("../middleware/auth.js", () => ({
  requireAuth: (req: { user?: { id: number } }, _res: unknown, next: () => void) => {
    req.user = { id: 42 };
    next();
  },
}));
vi.mock("../lib/notifications.js", () => ({ notifyAdmins: vi.fn() }));
vi.mock("../lib/tourCaseNotifications.js", () => ({ notifyTourOperatorCase: vi.fn() }));

import tourRouter from "../routes/customer.tourBookings.js";

const app = express();
app.use("/tours", tourRouter);

const booking = {
  id: 7,
  bookingCode: "TOUR-SAFARI",
  title: "Serengeti",
  startDate: new Date("2090-06-10T00:00:00Z"),
  endDate: new Date("2090-06-12T00:00:00Z"),
  travelerCount: 2,
  status: "CONFIRMED",
  paymentStatus: "PAID",
  grossAmount: 450,
  currency: "USD",
  paidAt: new Date("2090-05-01T00:00:00Z"),
  paymentRef: "PAY-21",
  createdAt: new Date("2090-05-01T00:00:00Z"),
  updatedAt: new Date("2090-06-10T00:00:00Z"),
};

beforeEach(() => findBooking.mockReset().mockResolvedValue(booking));

describe("tour documents in the app", () => {
  it("returns a scannable voucher only when the booking is valid and belongs to the customer", async () => {
    const response = await request(app).get("/tours/7/voucher?includeQr=1").expect(200).expect("Cache-Control", "private, no-store");
    expect(response.body.voucherStatus).toBe("VALID");
    expect(response.body.qrDataUrl).toMatch(/^data:image\/png;base64,/);
    expect(findBooking).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 7, customerId: 42 } }));

    findBooking.mockResolvedValueOnce({ ...booking, status: "COMPLETED" });
    const used = await request(app).get("/tours/7/voucher?includeQr=1").expect(200);
    expect(used.body.voucherStatus).toBe("USED");
    expect(used.body.qrDataUrl).toBeUndefined();

    findBooking.mockResolvedValueOnce(null);
    await request(app).get("/tours/7/voucher?includeQr=1").expect(404);
  });

  it("returns a receipt summary and printable HTML for a paid booking", async () => {
    const receipt = await request(app).get("/tours/7/receipt").expect(200).expect("Cache-Control", "private, no-store");
    expect(receipt.body).toMatchObject({ bookingCode: booking.bookingCode, amount: 450, currency: "USD" });
    const print = await request(app).get("/tours/7/receipt.html").expect(200).expect("Content-Type", /text\/html/);
    expect(print.text).toContain("TOUR RECEIPT");
    expect(print.text).toContain("TPR-SAFARI");
  });

  it("withholds both receipt formats before payment", async () => {
    findBooking.mockResolvedValue({ ...booking, paymentStatus: "PENDING" });
    await request(app).get("/tours/7/receipt").expect(409);
    await request(app).get("/tours/7/receipt.html").expect(409);
  });
});

describe("completed tour recommendations", () => {
  it("keeps a live booking active even after all of its stops have been rated", async () => {
    findBooking.mockResolvedValue({
      ...booking,
      status: "IN_PROGRESS",
      packageSnapshot: { itinerary: [{ day: 1, events: [{ activity: "Game drive" }] }] },
      metadata: { pickupValidation: { validated: true }, timelineEventRatings: { "1-0": { ratings: { 42: { rating: 5 } } } } },
    });
    const response = await request(app).get("/tours/7").expect(200);
    expect(response.body).toMatchObject({
      dashboardBucket: "ACTIVE_TIMELINE",
      timelineCompletion: { isComplete: true },
      recommendationPath: null,
    });
  });

  it("shares only the public operator and tour identifiers after completion", async () => {
    findBooking.mockResolvedValue({
      ...booking,
      status: "COMPLETED",
      operator: { publicKey: "abcdefghijklmnopqrst", status: "ACTIVE" },
      packageId: "safari & lake",
    });
    const response = await request(app).get("/tours/7").expect(200);
    expect(response.body).toMatchObject({
      dashboardBucket: "COMPLETED",
      recommendationPath: "/public/tour-packages/operators/abcdefghijklmnopqrst/tour-operator?tour=safari%20%26%20lake",
    });
  });

  it("uses the public catalogue if the operator is inactive", async () => {
    findBooking.mockResolvedValue({
      ...booking,
      status: "COMPLETED",
      operator: { publicKey: "abcdefghijklmnopqrst", status: "SUSPENDED" },
      packageId: "safari",
    });
    const response = await request(app).get("/tours/7").expect(200);
    expect(response.body.recommendationPath).toBe("/public/tour-packages");
  });
});
