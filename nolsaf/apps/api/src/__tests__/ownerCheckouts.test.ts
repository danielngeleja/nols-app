import { beforeEach, describe, expect, it, vi } from "vitest";
import express from "express";
import request from "supertest";

const db = vi.hoisted(() => {
  const all: any = {
    booking: { count: vi.fn(), findMany: vi.fn(), findFirst: vi.fn(), findUnique: vi.fn(), update: vi.fn(), updateMany: vi.fn(), groupBy: vi.fn(async () => []) },
    property: { findMany: vi.fn(async () => []) },
    auditLog: { findMany: vi.fn(async () => []), create: vi.fn() },
    reservation: { findMany: vi.fn(async () => []) },
    bookingRelocation: { findMany: vi.fn(async (): Promise<any[]> => []) },
    payoutWithdrawalAllocation: { findMany: vi.fn(async () => []) },
    disbursement: { findMany: vi.fn(async () => []) },
    systemSetting: { findUnique: vi.fn(async () => ({ commissionPercent: 10 })), findFirst: vi.fn(async () => null) },
  };
  all.$transaction = vi.fn(async (run: any) => run(all));
  return all;
});
const outside = vi.hoisted(() => ({ review: vi.fn(async () => {}), sync: vi.fn() }));
vi.mock("@nolsaf/prisma", () => ({ prisma: db }));
vi.mock("../middleware/auth.js", () => ({
  requireAuth: (req: any, _res: any, next: any) => { req.user = { id: 5, role: "OWNER" }; next(); },
  requireRole: () => (_req: any, _res: any, next: any) => next(),
  blockImpersonated: (_req: any, _res: any, next: any) => next(),
}));
vi.mock("../lib/cache.js", async (real) => ({ ...(await real<any>()), invalidateOwnerReports: vi.fn(async () => {}) }));
vi.mock("../lib/stayReviews.js", () => ({ askGuestToReview: outside.review }));
vi.mock("../lib/nolsafMarketplaceNrms.js", async (real) => ({
  ...(await real<any>()),
  updateNoLsafBookingStatus: vi.fn(async (_tx: any, id: number, status: string) => { outside.sync(id, status); return { id, status }; }),
}));
process.env.PUBLIC_LINK_SECRET ||= "test-only-secret-that-is-long-enough-000";
process.env.JWT_SECRET ||= "test-only-secret-that-is-long-enough-000";

import { checkoutRecords, departuresUntil, lastMonths, monthBounds, monthOf } from "../lib/ownerCheckouts";
import { customerBookingReference } from "../lib/customerBookingReference";
import { router } from "../routes/owner.booking";

const app = express().use(express.json()).use(router);
const stay = { id: 77, status: "CHECKED_IN", checkOut: new Date("2026-12-26T07:00:00Z"), property: { id: 1, nrmsActivatedAt: null } };

beforeEach(() => {
  vi.clearAllMocks();
  db.booking.findFirst.mockResolvedValue(stay);
  db.booking.updateMany.mockResolvedValue({ count: 1 });
  db.auditLog.create.mockResolvedValue({});
  db.auditLog.findMany.mockResolvedValue([]);
  db.reservation.findMany.mockResolvedValue([]);
});

describe("days and months in Tanzania", () => {
  it("shows everyone leaving today, and late at night the next 7 hours", () => {
    // 01:00 in Tanzania: a 10:00 check-out is 9 hours away and still belongs to today.
    expect(departuresUntil(Date.parse("2026-12-25T22:00:00Z")).toISOString()).toBe("2026-12-26T20:59:59.999Z");
    expect(departuresUntil(Date.parse("2026-12-26T19:00:00Z")).toISOString()).toBe("2026-12-27T02:00:00.000Z");
  });
  it("cuts months at Tanzania midnight", () => {
    expect(monthBounds("2026-12")).toEqual({ start: new Date("2026-11-30T21:00:00Z"), end: new Date("2026-12-31T21:00:00Z") });
    for (const bad of ["", "2026-13", "2026-00", "26-1", "2026-1x"]) expect(monthBounds(bad)).toBeNull();
    expect(monthOf(Date.parse("2026-12-31T21:00:00Z"))).toBe("2027-01");
    expect(lastMonths(6, Date.parse("2027-02-10T00:00:00Z"))).toEqual(["2026-09", "2026-10", "2026-11", "2026-12", "2027-01", "2027-02"]);
  });
});

describe("when a stay was checked out", () => {
  it("reads the check-out, then the front desk, and otherwise says nothing", async () => {
    const at = new Date("2026-12-20T08:00:00Z"), desk = new Date("2026-12-21T08:00:00Z");
    db.auditLog.findMany.mockResolvedValue([
      { entityId: 1, createdAt: at, afterJson: { rating: 4, feedback: " Kind " } },
      { entityId: 1, createdAt: desk, afterJson: { rating: 1 } },
      { entityId: 2, createdAt: at, afterJson: { rating: 99 } },
    ]);
    db.reservation.findMany.mockResolvedValue([{ bookingId: 1, checkedOutAt: desk }, { bookingId: 3, checkedOutAt: desk }]);
    const found = await checkoutRecords([1, 2, 3, 4]);
    expect(found.get(1)).toEqual({ at, rating: 4, note: "Kind" });
    expect(found.get(2)).toEqual({ at, rating: null, note: null });
    expect(found.get(3)?.at).toBe(desk);
    expect(found.has(4)).toBe(false);
  });

  it("never calls a stay late because the booking was edited later", async () => {
    db.booking.findMany.mockResolvedValue([{ ...stay, status: "CHECKED_OUT", updatedAt: new Date("2027-03-01T00:00:00Z"), totalAmount: 1000, code: null, user: null }]);
    const res = await request(app).get("/checked-out");
    expect(res.status).toBe(200);
    expect(res.body[0]).toMatchObject({ checkoutConfirmedAt: null, overdueHours: null, checkoutTiming: "UNKNOWN" });
  });
});

describe("confirming a check-out", () => {
  const send = (body: any = { rating: 5 }, id: string | number = 77) => request(app).post(`/${id}/confirm-checkout`).send(body);

  it("saves the check-out and the rating together", async () => {
    const res = await send({ rating: 4, feedback: "x".repeat(900) });
    expect(res.body).toMatchObject({ ok: true, status: "CHECKED_OUT" });
    expect(db.booking.updateMany).toHaveBeenCalledWith({ where: { id: 77, status: "CHECKED_IN" }, data: { status: "CHECKED_OUT" } });
    const saved = db.auditLog.create.mock.calls[0][0].data;
    expect(saved).toMatchObject({ actorId: 5, entityId: 77, afterJson: { rating: 4 } });
    expect(saved.afterJson.feedback).toHaveLength(500);
    expect(outside.review).toHaveBeenCalledWith(77);
  });
  it("does not report success when the record could not be saved", async () => {
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
    db.auditLog.create.mockRejectedValue(new Error("full"));
    const res = await send();
    expect(res.status).toBe(500);
    expect(outside.review).not.toHaveBeenCalled();
    quiet.mockRestore();
  });
  it("takes the booking reference, only for this owner's stays", async () => {
    db.booking.findMany.mockResolvedValue([{ id: 12 }, { id: 77 }]);
    expect((await send({ rating: 5 }, customerBookingReference(77))).status).toBe(200);
    expect(db.booking.findMany.mock.calls[0][0].where).toEqual({ property: { ownerId: 5 } });
    expect(db.booking.findFirst.mock.calls[0][0].where).toEqual({ id: 77, property: { ownerId: 5 } });
    expect((await send({ rating: 5 }, customerBookingReference(99))).status).toBe(400);
  });
  it("refuses a rating that is missing, out of range or half a star", async () => {
    for (const rating of [undefined, 0, 6, 4.5, "good"]) expect((await send({ rating })).status).toBe(400);
    expect(db.$transaction).not.toHaveBeenCalled();
  });
  it("changes nothing on a second press or after a cancellation", async () => {
    db.booking.updateMany.mockResolvedValue({ count: 0 });
    db.booking.findUnique.mockResolvedValueOnce({ status: "CHECKED_OUT" });
    expect((await send()).body).toMatchObject({ ok: true, alreadyConfirmed: true });
    db.booking.findUnique.mockResolvedValueOnce({ status: "CANCELED" });
    expect((await send()).status).toBe(409);
    expect(outside.sync).not.toHaveBeenCalled();
    expect(db.auditLog.create).not.toHaveBeenCalled();
    expect(outside.review).not.toHaveBeenCalled();
  });
  it("leaves front desk homes to the front desk", async () => {
    db.booking.findFirst.mockResolvedValue({ ...stay, property: { id: 1, nrmsActivatedAt: new Date() } });
    expect((await send()).body.code).toBe("NRMS_CHECKOUT_MANAGED");
    expect(db.$transaction).not.toHaveBeenCalled();
  });
});

describe("finished stays by month", () => {
  it("adds up only this owner's finished stays, with each home's own commission", async () => {
    vi.useFakeTimers({ now: Date.parse("2026-12-26T12:00:00Z"), toFake: ["Date"] });
    db.booking.count.mockResolvedValue(9);
    db.property.findMany.mockResolvedValue([{ id: 1, services: { commissionPercent: 10 } }, { id: 2, services: { commissionPercent: 0 } }]);
    db.booking.findMany.mockResolvedValue([
      { propertyId: 1, checkOut: new Date("2026-12-10T07:00:00Z"), totalAmount: 120000, transportFare: 10000 },
      { propertyId: 2, checkOut: new Date("2026-12-11T07:00:00Z"), totalAmount: 50000, transportFare: null },
      { propertyId: 2, checkOut: new Date("2026-10-31T21:30:00Z"), totalAmount: 7000, transportFare: 0 },
    ]);
    const res = await request(app).get("/months");
    vi.useRealTimers();
    expect(res.body.total).toBe(9);
    expect(res.body.months.map((m: any) => m.month)).toEqual(["2026-07", "2026-08", "2026-09", "2026-10", "2026-11", "2026-12"]);
    expect(res.body.months[5]).toEqual({ month: "2026-12", stays: 2, share: 150000 });
    expect(res.body.months[4]).toEqual({ month: "2026-11", stays: 1, share: 7000 });
    for (const [a] of [...db.booking.findMany.mock.calls, ...db.booking.count.mock.calls]) expect(a.where).toMatchObject({ property: { ownerId: 5 }, status: "CHECKED_OUT" });
  });
  it("filters the list by the month a stay ended and ignores nonsense", async () => {
    db.booking.count.mockResolvedValue(0);
    db.booking.findMany.mockResolvedValue([]);
    await request(app).get("/list").query({ stage: "checked-out", month: "2026-12" });
    expect(JSON.stringify(db.booking.count.mock.calls[0][0].where.AND[1])).toContain("2026-11-30T21:00:00.000Z");
    db.booking.count.mockClear();
    await request(app).get("/list").query({ month: "2026-12' OR 1" });
    expect(db.booking.count.mock.calls[0][0].where.AND).toHaveLength(2);
  });
});
