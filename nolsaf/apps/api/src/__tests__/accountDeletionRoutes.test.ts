import express from "express";
import request from "supertest";
import { beforeEach, expect, it, vi } from "vitest";
const h = vi.hoisted(() => ({ db: {} as any, transaction: vi.fn(), audit: vi.fn() }));
vi.mock("@nolsaf/prisma", () => ({ prisma: new Proxy({}, { get: (_target, key) => key === "$transaction" ? h.transaction : h.db[key] }) }));
vi.mock("../middleware/auth.js", () => ({ requireAuth: (req: any, _res: any, next: any) => { req.user = { id: 7, role: "OWNER" }; next(); }, blockImpersonated: (_req: any, _res: any, next: any) => next() }));
vi.mock("../lib/redisRateLimitStore.js", () => ({ rateLimitWithRedis: () => (_q: any, _s: any, next: any) => next() }));
vi.mock("../lib/redis.js", () => ({ getRedis: () => null }));
vi.mock("../lib/audit.js", () => ({ audit: h.audit }));
import { router } from "../routes/account";
function app() { const a = express(); a.use(express.json()); a.use("/api/account", router); return a; }
beforeEach(() => {
  vi.clearAllMocks(); h.db = {};
  for (const model of ["booking", "tenancy", "tenancyClaim", "transportBooking", "tourBooking", "tourCase", "nrmsHousekeepingTask", "nrmsServiceCase", "nrmsGuestInquiry", "adminWorkItem", "disbursement", "eventHireTransfer", "reservation", "propertyAvailabilityBlock", "eventHireBooking", "invoice", "ownerPayoutRecovery", "payoutRelease", "payoutWithdrawalJob", "planRequest", "referralWithdrawal", "transportPayout"]) h.db[model] = { count: vi.fn().mockResolvedValue(0) };
  h.db.user = { findUnique: vi.fn().mockResolvedValue({ id: 7, role: "OWNER", fullName: "Saved Owner" }), update: vi.fn().mockResolvedValue({ id: 7 }) };
  h.db.notification = { create: vi.fn().mockImplementation(async ({ data }: any) => ({ id: 91, createdAt: new Date(), ...data })) };
  for (const model of ["property", "agent", "tourPackage", "session"]) h.db[model] = { updateMany: vi.fn().mockResolvedValue({ count: 1 }) };
  h.transaction.mockImplementation(async (callback: any) => callback(h.db)); h.audit.mockResolvedValue(undefined);
});
it("returns real counts and prevents deletion even if a caller bypasses the UI", async () => {
  h.db.booking.count.mockResolvedValue(2); h.db.payoutRelease.count.mockResolvedValue(1);
  const review = await request(app()).get("/api/account/deletion-review"); expect(review.status).toBe(200); expect(review.body.review.eligible).toBe(false);
  const closed = await request(app()).delete("/api/account").send({ confirmationName: "Saved Owner" });
  expect(closed.status).toBe(409); expect(closed.body.code).toBe("ACCOUNT_DELETION_BLOCKED");
  expect(closed.body.review.blockers.map((b: any) => b.code)).toEqual(["BOOKINGS", "PAYOUT_BALANCE"]); expect(h.db.user.update).not.toHaveBeenCalled();
  expect(h.db.notification.create).not.toHaveBeenCalled();
});
it("rechecks obligations created after an eligible preview", async () => {
  expect((await request(app()).get("/api/account/deletion-review")).body.review.eligible).toBe(true);
  h.db.tenancy.count.mockResolvedValue(1);
  expect((await request(app()).delete("/api/account").send({ confirmationName: "Saved Owner" })).status).toBe(409);
  expect(h.db.session.updateMany).not.toHaveBeenCalled();
});
it("requires server-side confirmation and uses a serializable transaction for final closure", async () => {
  expect((await request(app()).delete("/api/account")).status).toBe(400);
  expect((await request(app()).delete("/api/account").send({ confirmationName: "Wrong Name" })).status).toBe(400);
  expect(h.db.user.update).not.toHaveBeenCalled();
  const result = await request(app()).delete("/api/account").send({ confirmationName: "Saved Owner" }); expect(result.status).toBe(200); expect(result.body.ok).toBe(true);
  expect(h.transaction).toHaveBeenLastCalledWith(expect.any(Function), { isolationLevel: "Serializable" });
  expect(h.db.user.update).toHaveBeenCalledTimes(1);
  expect(h.db.notification.create).toHaveBeenCalledWith({ data: expect.objectContaining({
    userId: null, ownerId: null, type: "system", unread: true, requiresAction: false,
    meta: expect.objectContaining({ notificationKind: "account_self_closed", accountId: 7, accountRole: "OWNER", href: "/admin/users/7" }),
  }) });
});
it("does not allow deletion when a source cannot be checked", async () => {
  h.db.invoice.count.mockRejectedValue(new Error("Unavailable"));
  expect((await request(app()).get("/api/account/deletion-review")).status).toBe(503);
  expect((await request(app()).delete("/api/account").send({ confirmationName: "Saved Owner" })).status).toBe(503);
  expect(h.db.user.update).not.toHaveBeenCalled(); expect(h.db.session.updateMany).not.toHaveBeenCalled();
});
it("does not report a successful closure when the admin inbox write fails", async () => {
  h.db.notification.create.mockRejectedValue(new Error("Inbox unavailable"));
  const response = await request(app()).delete("/api/account").send({ confirmationName: "Saved Owner" });
  expect(response.status).toBe(503);
  expect(h.transaction).toHaveBeenCalledWith(expect.any(Function), { isolationLevel: "Serializable" });
});
