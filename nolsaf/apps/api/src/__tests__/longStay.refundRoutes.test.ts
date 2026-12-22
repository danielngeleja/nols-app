// Admin decisions and refunds on long stays: money already sent blocks a
// refund, and a refund needs the finance check.
import express from "express";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => {
  const db: any = {
    $queryRaw: vi.fn(async () => []),
    tenancy: { findFirst: vi.fn(), findUnique: vi.fn(), updateMany: vi.fn() },
    tenancyEvent: { create: vi.fn(), findFirst: vi.fn(), findMany: vi.fn() },
    tenancyClaim: { findMany: vi.fn(async () => []), update: vi.fn() },
    disbursement: { findFirst: vi.fn(), updateMany: vi.fn() },
    disbursementEvent: { create: vi.fn() },
    propertyAvailabilityBlock: { deleteMany: vi.fn(), findMany: vi.fn(async () => []), create: vi.fn(), updateMany: vi.fn() },
    property: { findUnique: vi.fn(async () => ({ title: "Home" })) },
    auditLog: { create: vi.fn() },
  };
  db.$transaction = vi.fn(async (work: any) => work(db));
  return { db, grant: true };
});
vi.mock("@nolsaf/prisma", () => ({ prisma: h.db }));
vi.mock("../lib/notifications.js", () => ({ notifyOwner: vi.fn(async () => undefined), notifyUser: vi.fn(async () => undefined), notifyAdmins: vi.fn(async () => undefined) }));
vi.mock("../lib/revenueRecognition.js", () => ({ syncLongStayRevenue: vi.fn(async () => undefined) }));
vi.mock("../middleware/financeGrant.js", async (original) => ({
  ...(await original<any>()),
  requireFinanceGrant: (_req: any, res: any, next: any) => (h.grant ? next() : res.status(403).json({ require2fa: true })),
}));
vi.mock("../middleware/auth.js", () => ({
  requireAuth: (req: any, _res: any, next: any) => { req.user = { id: 1, role: "ADMIN" }; next(); },
  requireRole: () => (_req: any, _res: any, next: any) => next(),
  blockImpersonated: (_req: any, _res: any, next: any) => next(),
}));
import adminRouter from "../routes/admin.longStay.js";
import { notifyOwner, notifyUser } from "../lib/notifications.js";

const app = express();
app.use(express.json());
app.use("/api/admin/long-stay", adminRouter);
app.use((error: any, _req: any, res: any, _next: any) => res.status(500).json({ error: error?.message }));

const REF = "tn_abcdefghijklmnopqrstuv";
const row = { id: 7, publicRef: REF, propertyId: 9, landlordId: 3, tenantId: 20, version: 4, currency: "TZS", status: "DISPUTED", payoutStatus: "APPROVED", paidAt: new Date(), paidAmount: 500_000, bookingAmount: 500_000, moveInConfirmedAt: new Date(), termsSnapshot: {} };
const decide = (payout: string, to = "CANCELLED") => request(app).post(`/api/admin/long-stay/tenancies/${REF}/resolve`).send({ to, payout, note: "Checked with both sides" });
const load = (over: any = {}) => { h.db.tenancy.findFirst.mockResolvedValue({ ...row, ...over }); h.db.tenancy.findUnique.mockResolvedValue({ ...row, ...over }); };
const written = () => h.db.tenancy.updateMany.mock.calls.map(([q]: any) => q.data.payoutStatus).filter(Boolean);

beforeEach(() => {
  vi.clearAllMocks();
  h.grant = true;
  load();
  h.db.tenancy.updateMany.mockResolvedValue({ count: 1 });
  h.db.tenancyEvent.findFirst.mockResolvedValue(null);
  h.db.tenancyEvent.findMany.mockResolvedValue([]);
  h.db.disbursement.updateMany.mockResolvedValue({ count: 1 });
  h.db.disbursement.findFirst.mockResolvedValue(null);
});

describe("deciding a problem with a transfer in the pipeline", () => {
  it("stops an unsent transfer, then owes the refund", async () => {
    h.db.disbursement.findFirst.mockResolvedValue({ id: 77, status: "SECURITY_REVIEW", pgReferenceId: null, submittedAt: null, batch: null });
    await decide("REFUND_DUE").expect(200);
    expect(h.db.disbursement.updateMany.mock.calls[0][0].data).toMatchObject({ status: "FAILED", activeSourceKey: null });
    expect(written()).toEqual(["REFUND_DUE"]);
    expect(notifyOwner).toHaveBeenCalledWith(3, "long_stay_decision_owner", expect.objectContaining({ tenancyRef: REF, to: "CANCELLED", money: "REFUND_DUE" }));
    expect(notifyUser).toHaveBeenCalledWith(20, "long_stay_decision", expect.objectContaining({ tenancyRef: REF, to: "CANCELLED", money: "REFUND_DUE" }));
  });
  it("does not decide against a landlord who still has time to answer", async () => {
    h.db.tenancyEvent.findMany.mockResolvedValue([{ tenancyId: 7, type: "STATUS_DISPUTED", actorRole: "TENANT", createdAt: new Date(), data: { code: "KEYS_NOT_GIVEN", side: "TENANT" } }]);
    await decide("REFUND_DUE").expect(409);
    expect(written()).toEqual([]);
    expect(notifyOwner).not.toHaveBeenCalled();
    await request(app).post(`/api/admin/long-stay/tenancies/${REF}/resolve`).send({ to: "CANCELLED", payout: "REFUND_DUE", note: "Checked with both sides", heard: true }).expect(200);
    expect(written()).toEqual(["REFUND_DUE"]);
  });
  it("refuses a refund once AzamPay has the money, and keeps APPROVED when the stay continues", async () => {
    h.db.disbursement.findFirst.mockResolvedValue({ id: 77, status: "PROCESSING", pgReferenceId: "PG", submittedAt: new Date(), batch: null });
    await decide("REFUND_DUE").expect(409);
    expect(written()).toEqual([]);
    await decide("READY", "ACTIVE").expect(200);
    expect(written()).toEqual(["APPROVED"]);
    // Told once, for the decision that took effect, and not that sent money is still held.
    expect(notifyOwner).toHaveBeenCalledTimes(1);
    expect(notifyOwner).toHaveBeenCalledWith(3, "long_stay_decision_owner", expect.objectContaining({ to: "ACTIVE", money: "UNCHANGED" }));
  });
  it("refuses a refund after the landlord was paid", async () => {
    load({ payoutStatus: "RELEASED" });
    await decide("REFUND_DUE").expect(409);
  });
});

describe("recording a refund", () => {
  const send = (body: any) => request(app).post(`/api/admin/long-stay/tenancies/${REF}/refund/complete`).send(body);
  it("closes it with the exact amount and an audit record", async () => {
    load({ status: "CANCELLED", payoutStatus: "REFUND_DUE" });
    await send({ amount: 500_000, reference: "rf-1001" }).expect(200);
    expect(written()).toEqual(["REFUNDED"]);
    expect(h.db.auditLog.create).toHaveBeenCalledTimes(1);
  });
  it("needs the finance check, a reference and the right amount", async () => {
    load({ status: "CANCELLED", payoutStatus: "REFUND_DUE" });
    await send({ amount: 500_000, reference: "x" }).expect(400);
    await send({ amount: 400_000, reference: "RF-1001" }).expect(409);
    h.grant = false;
    await send({ amount: 500_000, reference: "RF-1001" }).expect(403);
    expect(written()).toEqual([]);
  });
});
