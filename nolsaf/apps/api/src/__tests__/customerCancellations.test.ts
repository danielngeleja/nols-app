import express from "express";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

const HOUR = 3_600_000;
const { db, who, out, state } = vi.hoisted(() => {
  const state: any = {};
  const db: any = {
    booking: { findMany: vi.fn(), findUnique: vi.fn() }, checkinCode: { findFirst: vi.fn(), updateMany: vi.fn(async () => ({ count: 1 })) },
    cancellationRequest: { findMany: vi.fn(), findFirst: vi.fn(), findUnique: vi.fn(), create: vi.fn(), updateMany: vi.fn(async () => ({ count: 1 })), findUniqueOrThrow: vi.fn(async () => ({ id: 4, userId: 88, status: "APPROVED" })) },
    cancellationMessage: { create: vi.fn(async ({ data }: any) => ({ id: 1, ...data, createdAt: new Date() })) },
    invoice: { findMany: vi.fn() }, paymentEvent: { findFirst: vi.fn(async () => null) }, bookingRelocation: { findFirst: vi.fn(async () => null), findMany: vi.fn(async () => []) },
    auditLog: { create: vi.fn() }, $queryRaw: vi.fn(async () => []),
  };
  db.$transaction = vi.fn(async (run: any) => run(db));
  return { db, state, who: { id: 88, imp: false, role: "CUSTOMER" }, out: { admins: vi.fn(), owner: vi.fn(), user: vi.fn(), close: vi.fn() } };
});
vi.mock("@nolsaf/prisma", () => ({ prisma: db }));
vi.mock("../middleware/auth.js", () => ({
  requireAuth: (req: any, _res: any, next: any) => { req.user = { ...who }; next(); }, requireRole: () => (_q: any, _s: any, next: any) => next(),
  blockImpersonated: (req: any, res: any, next: any) => (req.user?.imp ? res.status(403).json({ code: "IMPERSONATION_FORBIDDEN" }) : next()),
}));
vi.mock("../middleware/financeGrant.js", () => ({ requireAdminFinanceGrant: (_q: any, _s: any, next: any) => next() }));
vi.mock("../middleware/rateLimit.js", async (real) => ({
  ...(await real<any>()), ...Object.fromEntries(["limitCancellationLookup", "limitCancellationSubmit", "limitCancellationMessages"].map((name) => [name, (_q: any, _s: any, next: any) => next()])),
}));
vi.mock("../lib/notifications.js", () => ({ notifyAdmins: out.admins, notifyOwner: out.owner, notifyUser: out.user }));
vi.mock("../lib/revenueRecognition.js", () => ({ reverseAccommodationRefund: vi.fn(), reverseTourRefund: vi.fn() }));
vi.mock("../services/payouts/recovery.js", () => ({ recordRefundRecovery: vi.fn() }));
vi.mock("../lib/nolsafMarketplaceNrms.js", async (real) => ({ ...(await real<any>()), updateNoLsafBookingStatus: out.close }));

process.env.PUBLIC_LINK_SECRET ||= "test-only-secret-that-is-long-enough-000";
process.env.JWT_SECRET ||= "test-only-secret-that-is-long-enough-000";
import { router as customer } from "../routes/customer.cancellations.js";
import { router as admin } from "../routes/admin.cancellations.js";
import { customerBookingReference, customerRecordReference } from "../lib/customerBookingReference.js";
import { closeRequestsOfUsedStay } from "../services/stayCancellation.js";
import { refundDeadlines } from "../lib/refundWindowPolicy.js";

const app = express();
app.use(express.json());
app.use("/c", customer);
app.use("/a", admin);
const stay = (change = {}) => ({
  id: 77, userId: 88, status: "CONFIRMED", createdAt: new Date(Date.now() - 48 * HOUR), checkIn: new Date(Date.now() + 200 * HOUR), checkOut: new Date(Date.now() + 248 * HOUR), totalAmount: 500000,
  code: { code: "ABCD9F3A", status: "ACTIVE" }, property: { id: 5, title: "Sample Hotel", type: "HOTEL", regionName: "Arusha", district: "Meru", city: null }, ...change,
});
const mine = customerBookingReference(77), cx = customerRecordReference("cancellation", 4);
const ask = (body = {}) => request(app).post("/c/request").send({ reference: mine, confirmPolicy: true, ...body });
const has = (change = {}) => { const row = { id: 4, status: "SUBMITTED", bookingId: 77, bookingCode: "ABCD9F3A", policyRule: "PARTIAL_50_96H", policyRefundPercent: 50, refundAmount: null, refundChargesJson: null, booking: { createdAt: new Date(), property: { ownerId: 11, title: "Sample Hotel" } }, messages: [], ...change }; db.cancellationRequest.findFirst.mockResolvedValue(row); };

beforeEach(() => {
  vi.clearAllMocks();
  Object.assign(who, { id: 88, imp: false }); Object.assign(state, { stay: stay() });
  db.booking.findMany.mockImplementation(async ({ where }: any) => (where.userId === 88 ? [state.stay] : [])); db.booking.findUnique.mockImplementation(async () => state.stay);
  db.checkinCode.findFirst.mockImplementation(async () => ({ booking: state.stay }));
  db.cancellationRequest.findFirst.mockResolvedValue(null); db.cancellationRequest.findMany.mockImplementation(async ({ where }: any) => (where.userId === 88 ? [{ id: 4 }] : []));
  db.cancellationRequest.create.mockImplementation(async ({ data }: any) => ({ id: 4, createdAt: new Date(), ...data }));
  db.cancellationRequest.updateMany.mockResolvedValue({ count: 1 }); db.checkinCode.updateMany.mockResolvedValue({ count: 1 });
  db.invoice.findMany.mockResolvedValue([{ total: 540000, status: "PAID", paymentMethod: "Airtel", paymentRef: "P-1" }]);
  db.bookingRelocation.findFirst.mockResolvedValue(null);
});

describe("what a guest sees before deciding", () => {
  it("counts from the money paid, with the charges taken off", async () => {
    const { body, headers } = await request(app).get("/c/stays");
    expect(body.items[0]).toMatchObject({ reference: mine, paid: 540000, percent: 50, refund: 270000, admin: 25000, card: 0, back: 245000, transferFee: true, eligible: true, open: null });
    expect(headers["cache-control"]).toContain("no-store");
    expect(JSON.stringify(body)).not.toContain("ABCD9F3A");
  });
  it("takes nothing off inside the free window", async () => {
    state.stay = stay({ createdAt: new Date(Date.now() - HOUR) });
    expect((await request(app).get("/c/stays")).body.items[0]).toMatchObject({ percent: 100, back: 540000, admin: 0, transferFee: false });
  });
  it("says until when each refund holds", () => {
    const at = (h: number) => new Date(h * HOUR);
    expect(refundDeadlines(at(0), at(200))).toEqual({ full: at(24), half: at(104) });
    expect(refundDeadlines(at(0), at(80))).toEqual({ full: at(8), half: null });
    expect(refundDeadlines(at(0), at(48))).toEqual({ full: null, half: null });
  });
  it("answers another guest's code like a code that does not exist", async () => {
    state.stay = stay({ userId: 99 });
    expect((await request(app).get("/c/lookup?code=ABCD9F3A")).status).toBe(404);
  });
});

describe("asking to cancel", () => {
  it("holds the booking while it writes, and keeps who asked", async () => {
    const res = await ask({ percent: 50, reason: "Plans changed" });
    expect([res.status, res.body.request.reference]).toEqual([201, cx]);
    expect(db.$queryRaw.mock.calls[0][0].join("")).toContain("FOR UPDATE");
    expect(db.cancellationRequest.create.mock.calls[0][0].data).toMatchObject({ bookingId: 77, userId: 88, policyRefundPercent: 50 });
    expect(db.auditLog.create.mock.calls[0][0].data.action).toBe("CANCELLATION_ASKED");
  });
  it("opens one request when two taps arrive together", async () => {
    db.cancellationRequest.findFirst.mockResolvedValueOnce(null).mockResolvedValueOnce({ id: 9 });
    expect((await ask()).status).toBe(409); expect(db.cancellationRequest.create).not.toHaveBeenCalled();
  });
  it("stops when the refund is no longer what the guest agreed to", async () => {
    expect((await ask({ percent: 100 })).body.code).toBe("REFUND_CHANGED"); expect(db.cancellationRequest.create).not.toHaveBeenCalled();
  });
  it.each([
    ["a used code", { code: { code: "A", status: "USED" } }], ["a guest inside", { status: "CHECKED_IN" }], ["too late", { checkIn: new Date(Date.now() + 90 * HOUR) }],
  ])("refuses %s", async (_name, change) => { state.stay = stay(change); expect((await ask()).status).toBe(400); expect(db.cancellationRequest.create).not.toHaveBeenCalled(); });
  it("refuses a stay with no proved payment, or one NoLSAF is moving", async () => {
    db.invoice.findMany.mockResolvedValueOnce([{ total: 540000, status: "PENDING", paymentRef: null }]);
    expect((await ask()).status).toBe(400);
    db.bookingRelocation.findFirst.mockResolvedValue({ id: 1 });
    expect((await ask()).body.error).toMatch(/moving this stay/);
  });
  it("needs a real yes, the guest's own stay, and never a support session", async () => {
    expect((await ask({ confirmPolicy: "false" })).status).toBe(400);
    who.id = 99; expect((await ask()).status).toBe(404);
    Object.assign(who, { id: 88, imp: true }); expect((await ask()).status).toBe(403);
  });
});

describe("the request afterwards", () => {
  it("opens only for its guest, and never names the member of staff", async () => {
    has({ messages: [{ id: 1, senderId: 55, senderRole: "ADMIN", body: "Hi" }, { id: 2, senderId: 88, senderRole: "USER", body: "Hello" }] });
    const { item } = (await request(app).get(`/c/${cx}`)).body;
    expect(item.messages.map((m: any) => m.senderId)).toEqual([0, 88]); expect(item.money).toMatchObject({ refund: 270000, back: 245000 }); expect(item.canWithdraw).toBe(true);
    expect((await request(app).get("/c/4")).status).toBe(200); expect((await request(app).get("/c/5")).status).toBe(404); expect((await request(app).get("/c/abc")).status).toBe(404);
    who.id = 99; expect((await request(app).get(`/c/${cx}`)).status).toBe(404);
  });
  it("can be taken back before a decision, and tells an owner who already heard", async () => {
    has({ status: "REVIEWING" });
    expect((await request(app).post(`/c/${cx}/withdraw`)).body.status).toBe("WITHDRAWN");
    expect(db.cancellationRequest.updateMany.mock.calls[0][0].where.status.in).toEqual(["SUBMITTED", "REVIEWING", "NEED_INFO"]);
    expect(out.owner).toHaveBeenCalledWith(11, "cancellation_withdrawn", expect.anything());
  });
  it.each([["APPROVED", "FREE_24H_72H"], ["REFUNDED", null], ["SUBMITTED", "MOVE_FAILED"]])("cannot be taken back at %s %s", async (status, policyRule) => {
    has({ status, policyRule }); expect((await request(app).post(`/c/${cx}/withdraw`)).status).toBe(409); expect(db.cancellationRequest.updateMany).not.toHaveBeenCalled();
  });
  it("loses to an approval at the same moment", async () => { has(); db.cancellationRequest.updateMany.mockResolvedValue({ count: 0 }); expect((await request(app).post(`/c/${cx}/withdraw`)).status).toBe(409); });
  it("takes no more messages once it was taken back", async () => { has({ status: "WITHDRAWN" }); expect((await request(app).post(`/c/${cx}/messages`).send({ body: "x" })).status).toBe(409); });
});

describe("a refund for a stay that was used", () => {
  const row = (booking: any, status = "REVIEWING") => db.cancellationRequest.findUnique.mockResolvedValue({ status, bookingId: 77, userId: 88, bookingCode: "A", policyEligible: true, policyRefundPercent: 100, policyRule: "FREE_24H_72H", refundAmount: 540000, booking: { id: 77, status: "CONFIRMED", createdAt: new Date(), property: null, code: { id: 3, status: "ACTIVE" }, ...booking } });
  const approve = (status = "APPROVED") => request(app).patch("/a/4").send({ status, decisionNote: "ok", refundReference: "ABX-1" });
  it.each([["CHECKED_IN", "USED"], ["CHECKED_OUT", "USED"], ["CONFIRMED", "USED"]])("is refused at %s", async (status, code) => {
    row({ status, code: { id: 3, status: code } });
    expect((await approve()).body.error).toMatch(/already checked in/); expect(db.cancellationRequest.updateMany).not.toHaveBeenCalled();
  });
  it("is not paid out either", async () => { row({ status: "CHECKED_IN" }, "REFUND_PENDING"); expect((await approve("REFUNDED")).status).toBe(409); });
  it("is undone when the guest checks in at that very moment", async () => { row({}); db.checkinCode.updateMany.mockResolvedValue({ count: 0 }); expect((await approve()).status).toBe(409); expect(out.close).not.toHaveBeenCalled(); });
  it("still goes through for a stay nobody used", async () => { row({}); expect((await approve()).status).toBe(200); expect(out.close).toHaveBeenCalledWith(db, 77, "CANCELED"); });
  it("closes the open request at check-in, but never one from a failed move", async () => {
    await closeRequestsOfUsedStay(db, 77);
    const { where, data } = db.cancellationRequest.updateMany.mock.calls[0][0];
    expect(where.OR).toEqual([{ policyRule: null }, { policyRule: { not: "MOVE_FAILED" } }]); expect(data.status).toBe("WITHDRAWN");
  });
});
