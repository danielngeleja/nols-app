import { describe, expect, it, vi, beforeEach } from "vitest";
import express from "express";
import request from "supertest";

const db = vi.hoisted(() => ({
  booking: { count: vi.fn(), findMany: vi.fn(), groupBy: vi.fn() },
  property: { findMany: vi.fn() },
  payoutWithdrawalAllocation: { findMany: vi.fn() },
  disbursement: { findMany: vi.fn() },
  auditLog: { findMany: vi.fn(async () => []) },
  reservation: { findMany: vi.fn(async () => []) },
  bookingRelocation: { findMany: vi.fn(async (): Promise<any[]> => []) },
  systemSetting: { findUnique: vi.fn(async () => ({ commissionPercent: 10 })), findFirst: vi.fn(async () => null) },
}));
vi.mock("@nolsaf/prisma", () => ({ prisma: db }));
vi.mock("../middleware/auth.js", () => ({
  requireAuth: (req: any, _res: any, next: any) => { req.user = { id: 5, role: "OWNER" }; next(); },
  requireRole: () => (_req: any, _res: any, next: any) => next(),
  blockImpersonated: (_req: any, _res: any, next: any) => next(),
}));
process.env.PUBLIC_LINK_SECRET ||= "test-only-secret-that-is-long-enough-000";
process.env.JWT_SECRET ||= "test-only-secret-that-is-long-enough-000";

import { bookingSegments, pageOver, payoutStep } from "../lib/ownerBookingList";
import { eatDayBounds, router } from "../routes/owner.booking";

const today = eatDayBounds(new Date("2026-12-26T09:00:00Z"));

describe("order and pages", () => {
  it("puts every shown booking in exactly one part", () => {
    const holds = (w: any, b: any): boolean => {
      const status = typeof w.status === "string" ? w.status === b.status : w.status.in.includes(b.status);
      const at = (c: any, d: Date) => !c || ((!c.gte || d >= c.gte) && (!c.lt || d < c.lt));
      return status && at(w.checkIn, b.checkIn) && at(w.checkOut, b.checkOut);
    };
    const day = (n: number, h = 14) => new Date(today.start.getTime() + (n * 24 + h) * 3600_000);
    for (const status of ["CONFIRMED", "CHECKED_IN", "CHECKED_OUT", "CANCELED", "CANCELLED"]) {
      for (let from = -4; from <= 3; from++) for (let nights = 0; nights <= 4; nights++) {
        const b = { status, checkIn: day(from), checkOut: day(from + nights, 10) };
        expect(bookingSegments(today).filter((s) => holds(s.where, b)), JSON.stringify(b)).toHaveLength(1);
      }
    }
  });

  it("reads a page across parts without repeating or skipping a row", () => {
    const counts = [2, 0, 5, 1, 9];
    const seen: string[] = [];
    for (let page = 0; page < 5; page++) for (const p of pageOver(counts, page * 4, 4)) for (let i = 0; i < p.take; i++) seen.push(`${p.index}:${p.skip + i}`);
    expect(seen).toHaveLength(17);
    expect(new Set(seen).size).toBe(17);
    expect(pageOver(counts, 100, 4)).toEqual([]);
  });
});

describe("the owner's money", () => {
  const release = { status: "AVAILABLE", lane: null, holdReason: null, releaseAt: new Date("2026-12-27T09:00:00Z"), handoffStatus: null };
  const claim = { status: "REQUESTED", netPayable: 100, paidAt: null };
  it("only says paid when it was", () => {
    expect(payoutStep({ claim: null, release: null, portions: [] }).state).toBe("none");
    expect(payoutStep({ claim, release, portions: [] }).state).toBe("ready");
    expect(payoutStep({ claim, release: { ...release, status: "LOCKED" }, portions: [] })).toEqual({ state: "opens", at: release.releaseAt });
    expect(payoutStep({ claim, release: { ...release, status: "HELD" }, portions: [] }).state).toBe("hold");
    expect(payoutStep({ claim, release, portions: [{ grossAmount: 100, transferStatus: "PROCESSING", transferPaidAt: null }] }).state).toBe("moving");
    expect(payoutStep({ claim, release, portions: [{ grossAmount: 40, transferStatus: "PAID", transferPaidAt: new Date() }] }).state).toBe("ready");
    expect(payoutStep({ claim, release, portions: [{ grossAmount: 100, transferStatus: "PAID", transferPaidAt: new Date(5) }] })).toEqual({ state: "paid", at: new Date(5) });
    expect(payoutStep({ claim: { ...claim, status: "PAID" }, release: null, portions: [] }).state).toBe("paid");
  });
});

describe("GET /list", () => {
  const app = express().use(router);
  beforeEach(() => {
    vi.clearAllMocks();
    db.booking.count.mockResolvedValue(0);
    db.booking.groupBy.mockResolvedValue([]);
    db.property.findMany.mockResolvedValue([]);
  });
  const wheres = () => [...db.booking.count.mock.calls, ...db.booking.findMany.mock.calls, ...db.booking.groupBy.mock.calls].map(([a]: any) => a.where);

  it("reads only this owner's shown bookings, whatever is asked", async () => {
    db.booking.count.mockResolvedValue(1);
    db.booking.findMany.mockResolvedValue([]);
    const res = await request(app).get("/list").query({ q: "asha", home: "Someone else's", stage: "nonsense", size: 9999, page: -4 });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ size: 12, page: 1, total: 8 });
    expect(wheres().length).toBeGreaterThan(8);
    for (const w of wheres()) {
      expect(w.AND[0].property).toEqual({ ownerId: 5 });
      expect(w.AND[0].status.in).not.toContain("NEW");
    }
  });

  it("gives no row number, phone or code", async () => {
    db.booking.count.mockImplementation(async ({ where }: any) => (where.AND.at(-1).status === "CHECKED_OUT" ? 1 : 0));
    db.booking.findMany.mockResolvedValue([{
      id: 77, guestName: "Asha", checkIn: new Date(), checkOut: new Date(), createdAt: new Date(), roomCode: null, roomsQty: 1,
      totalAmount: 110000, transportFare: 0, property: { title: "A", services: { commissionPercent: 10 } }, user: null, code: { usedAt: new Date() }, invoices: [], payoutReleases: [],
    }]);
    const res = await request(app).get("/list").query({ stage: "checked-out" });
    expect(res.status).toBe(200);
    expect(res.body.items).toHaveLength(1);
    expect(res.body.items[0]).toMatchObject({ group: "left", share: 100000, paid: true, payout: { state: "none" } });
    expect(Object.keys(res.body.items[0])).not.toEqual(expect.arrayContaining(["id"]));
    expect(JSON.stringify(res.body)).not.toMatch(/"id"|phone|codeVisible/i);
  });
});
