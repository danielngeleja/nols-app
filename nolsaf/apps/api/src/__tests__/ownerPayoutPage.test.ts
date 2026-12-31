import express from "express";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  releases: vi.fn(), invoices: vi.fn(), invoice: vi.fn(), disbursements: vi.fn(), allowance: vi.fn(),
  challenges: vi.fn(), allocations: vi.fn(), enabled: vi.fn(),
}));

vi.mock("@nolsaf/prisma", () => ({
  prisma: {
    payoutRelease: { findMany: m.releases },
    payoutAccount: { findMany: vi.fn(async () => []) },
    invoice: { findMany: m.invoices, findFirst: m.invoice },
    disbursement: { findMany: m.disbursements },
    ownerPayoutRecoveryApplication: { groupBy: vi.fn(async () => []) },
    payoutWithdrawalAllocation: { findMany: m.allocations },
    payoutWithdrawalChallenge: { findMany: m.challenges },
  },
}));
vi.mock("../middleware/auth.js", () => ({
  requireAuth: (req: any, _res: any, next: any) => { req.user = { id: 7, role: "OWNER" }; next(); },
  requireRole: () => (_req: any, _res: any, next: any) => next(),
  blockImpersonated: (_req: any, _res: any, next: any) => next(),
}));
vi.mock("../middleware/rateLimit.js", async (original) => ({
  ...(await original<any>()), limitOwnerPayoutRead: (_req: any, _res: any, next: any) => next(),
}));
vi.mock("../services/payouts/release.js", async (original) => ({ ...(await original<any>()), payoutReleaseEnabled: m.enabled }));
vi.mock("../services/payouts/recovery.js", () => ({ openRecoveryTotal: vi.fn(async () => 0) }));
vi.mock("../services/payouts/ownerWithdrawalLimit.js", async (original) => ({
  ...(await original<any>()), ownerWithdrawalAllowance: m.allowance,
}));
vi.mock("../lib/accommodationPayout.js", async (original) => ({
  ...(await original<any>()), getEffectiveCommissionPercent: vi.fn(async () => 10),
}));

import { router as payouts } from "../routes/owner.payouts.js";
import { router as revenue } from "../routes/owner.revenue.js";
import { OwnerWithdrawalLimitError } from "../services/payouts/ownerWithdrawalLimit.js";
import { recentOwnerWithdrawals } from "../services/payouts/ownerWithdrawalView.js";
import { ownerInvoiceReference } from "../lib/customerBookingReference.js";

const app = express();
app.use("/payouts", payouts);
app.use("/revenue", revenue);

const release = (id: number, status: string, day: string) => ({
  id, sourceId: id + 100, bookingId: id + 500, ownerId: 7, status, rule: "CHECKIN_CONFIRMED", lane: null, holdReason: null,
  releaseAt: new Date(day), availableAt: null, releasedAt: null,
  booking: { checkIn: new Date(day), checkOut: new Date(day), guestName: "Asha", property: { title: "Sea House" } }, withdrawalJobs: [],
});

beforeEach(() => {
  vi.clearAllMocks();
  process.env.JWT_SECRET ||= "test-secret-for-owner-payout-page";
  m.enabled.mockReturnValue(true);
  m.allowance.mockResolvedValue({ limit: 1_000_000, used: 0, remaining: 1_000_000, end: new Date("2026-12-26T21:00:00Z") });
  m.invoices.mockResolvedValue([{ id: 101, netPayable: 50_000, status: "DRAFT", paidAt: null }]);
  m.disbursements.mockResolvedValue([]);
  m.challenges.mockResolvedValue([]);
  m.allocations.mockResolvedValue([]);
  m.releases.mockImplementation(async ({ where }: any) => where.status.in
    ? [release(1, "AVAILABLE", "2025-01-05")] : [release(2, "CANCELLED", "2026-12-01")]);
});

describe("GET /owner/payouts/releases", () => {
  it("always loads unfinished money, however old it is", async () => {
    const res = await request(app).get("/payouts/releases");
    expect(res.status).toBe(200);
    const open = m.releases.mock.calls.map(([q]) => q).find((q) => q.where.status.in);
    expect(open.where).toMatchObject({ ownerId: 7, status: { in: ["LOCKED", "HELD", "AVAILABLE", "WITHDRAWING"] } });
    expect(open.take).toBeGreaterThan(200);
    expect(res.body.releases.map((r: any) => r.stage)).toEqual(["CANCELLED", "READY"]);
    expect(res.body.withdrawalsPaused).toBeNull();
  });

  it("still shows the balance when the daily limit is missing, with nothing withdrawable", async () => {
    m.allowance.mockRejectedValue(new OwnerWithdrawalLimitError("LIMIT_UNAVAILABLE", "Withdrawals are paused while the daily limit is being configured."));
    const res = await request(app).get("/payouts/releases");
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ dailyRemaining: 0, withdrawalsPaused: expect.stringMatching(/paused/) });
    expect(res.body.releases.find((r: any) => r.stage === "READY").readyAmount).toBe(50_000);
  });
});

describe("what an owner may see of a transfer", () => {
  it("never selects risk, security or raw provider fields", async () => {
    await request(app).get("/payouts/");
    const { where, select } = m.disbursements.mock.calls[0][0];
    expect(where).toEqual({ payoutAccount: { userId: 7 } });
    for (const hidden of ["riskFlags", "riskLevel", "securityReviewReason", "rawRequest", "rawResponse", "providerMessage", "approvalFingerprint"]) {
      expect(select).not.toHaveProperty(hidden);
    }
  });

  it("keeps an older withdrawal that is still moving in the list", async () => {
    const row = (id: number) => ({ id, reference: `wd_${id}`, totalAmount: 1000, currency: "TZS", destinationMasked: "vodacom ***846", usedAt: new Date(), handoffStatus: "DONE" });
    m.challenges.mockResolvedValueOnce([row(9), row(8)]).mockResolvedValueOnce([row(1)]);
    m.disbursements.mockResolvedValueOnce([{ sourceId: 1 }]).mockResolvedValueOnce([{ sourceId: 1, status: "SUBMITTED" }]);
    const list = await recentOwnerWithdrawals(7, 2);
    expect(list.map((w) => [w.reference, w.state])).toContainEqual(["wd_1", "SENDING"]);
    expect(m.challenges.mock.calls[1][0].where).toMatchObject({ userId: 7, id: { notIn: [9, 8] } });
  });
});

describe("GET /owner/revenue/invoices/:id", () => {
  it("asks only for the guest's name and phone, and opens by reference", async () => {
    m.invoice.mockResolvedValue({ id: 101, invoiceNumber: "OINV-1", total: 1, netPayable: 1, booking: { user: { name: "Asha" } } });
    const res = await request(app).get(`/revenue/invoices/${ownerInvoiceReference(101)}`);
    expect(res.status).toBe(200);
    const query = m.invoice.mock.calls[0][0];
    expect(query.where).toMatchObject({ id: 101, ownerId: 7 });
    expect(query.include.booking.include.user).toEqual({ select: { id: true, name: true, fullName: true, phone: true } });
  });

  it("answers not found for a reference that is not this owner's", async () => {
    expect((await request(app).get(`/revenue/invoices/${ownerInvoiceReference(999)}`)).status).toBe(404);
    expect((await request(app).get("/revenue/invoices/anything")).status).toBe(404);
    expect(m.invoice).not.toHaveBeenCalled();
  });
});
