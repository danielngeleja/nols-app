import express from "express";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { db, who, out } = vi.hoisted(() => {
  const db: any = {
    cancellationRequest: { findUnique: vi.fn(), findFirst: vi.fn(async () => null), updateMany: vi.fn(async () => ({ count: 1 })), findUniqueOrThrow: vi.fn(async () => ({ id: 4, userId: 88, status: "REFUNDED" })) },
    cancellationMessage: { create: vi.fn() },
    bookingRelocation: { findMany: vi.fn(async () => []), findFirst: vi.fn(async () => null), findUnique: vi.fn(), updateMany: vi.fn(), count: vi.fn(async () => 0) },
    bookingRelocationOffer: { findMany: vi.fn(async () => []) },
    relocationSettlement: { findMany: vi.fn(async () => []) }, tourFinancialTransaction: { findFirst: vi.fn(async () => null) },
    invoice: { findMany: vi.fn(async () => [{ total: 100000, status: "PAID", paymentMethod: "Airtel", paymentRef: "P-1" }]), findFirst: vi.fn(async () => ({ paymentMethod: "Airtel", paymentRef: "P-1", paidAt: null })) },
    paymentEvent: { findFirst: vi.fn(async () => ({ provider: "AZAMPAY", paymentChannel: "MNO", phone: "+255712345678", eventId: "EV-1", createdAt: new Date() })) },
    user: { findFirst: vi.fn(async () => ({ id: 56 })), findUnique: vi.fn(async () => ({ name: "Asha" })) },
    auditLog: { findMany: vi.fn(async () => []), create: vi.fn() }, $queryRaw: vi.fn(async () => []),
  };
  db.$transaction = vi.fn(async (run: any) => run(db));
  return { db, who: { id: 55, finance: true, imp: false, role: "ADMIN" }, out: { sms: vi.fn(async (..._a: any[]) => ({ success: true, provider: "africastalking" })), mail: vi.fn(async () => ({ success: true, provider: "resend" })), admins: vi.fn() } };
});
vi.mock("@nolsaf/prisma", () => ({ prisma: db }));
vi.mock("../middleware/auth.js", async () => ({
  requireAuth: (req: any, _res: any, next: any) => { req.user = { ...who }; next(); }, requireRole: () => (_q: any, _s: any, next: any) => next(),
  blockImpersonated: (req: any, res: any, next: any) => (req.user?.imp ? res.status(403).json({ code: "IMPERSONATION_FORBIDDEN" }) : next()),
}));
vi.mock("../lib/financeGrantStore.js", () => ({ hasFinanceGrant: vi.fn(async () => who.finance) }));
vi.mock("../lib/sms.js", () => ({ sendSms: out.sms }));
vi.mock("../lib/mailer.js", () => ({ sendMail: out.mail }));
vi.mock("../lib/redis.js", () => ({ getRedis: () => null }));
vi.mock("../lib/notifications.js", () => ({ notifyAdmins: out.admins, notifyUser: vi.fn(), notifyOwner: vi.fn(), publishUserNotification: vi.fn() }));
vi.mock("../lib/revenueRecognition.js", () => ({ reverseAccommodationRefund: vi.fn(), reverseTourRefund: vi.fn(), recognizeInvoiceRevenue: vi.fn() }));
vi.mock("../services/payouts/recovery.js", () => ({ recordRefundRecovery: vi.fn() }));
vi.mock("../lib/nolsafMarketplaceNrms.js", async (real) => ({ ...(await real<any>()), updateNoLsafBookingStatus: vi.fn() }));
vi.mock("../middleware/rateLimit.js", async (real) => ({ ...(await real<any>()), limitCancellationMessages: (_q: any, _s: any, next: any) => next() }));

process.env.PUBLIC_LINK_SECRET ||= "test-only-secret-that-is-long-enough-000";
process.env.JWT_SECRET ||= "test-only-secret-that-is-long-enough-000";
import { router as cancellations } from "../routes/admin.cancellations.js";
import { router as customer } from "../routes/customer.bookings.js";
import { router as owner } from "../routes/owner.booking.js";
import { registerRelocation } from "../lib/bookingRelocation.js";
import { requireAdminFinanceGrant } from "../middleware/financeGrant.js";
import { customerBookingReference } from "../lib/customerBookingReference.js";

const app = express();
app.use(express.json());
app.use("/cancellations", cancellations);
app.use("/owner", owner);
app.use("/customer", customer);
const moves = express.Router();
moves.use((req: any, _res, next) => { req.user = { ...who }; next(); });
registerRelocation(moves, (req: any, res, next) => (req.user.imp ? void res.status(403).end() : next()), requireAdminFinanceGrant as any);
app.use("/bookings", moves);

beforeEach(() => { vi.clearAllMocks(); Object.assign(who, { id: 55, finance: true, imp: false }); });

describe("money leaves only with a finance code, and by two people", () => {
  const row = (change = {}) => db.cancellationRequest.findUnique.mockResolvedValue({ status: "REFUND_PENDING", bookingId: 1, userId: 88, bookingCode: "ABC", policyEligible: true, policyRefundPercent: 100, policyRule: "FREE_24H_72H", refundAmount: 100000, booking: null, ...change });
  const pay = (body = {}) => request(app).patch("/cancellations/4").send({ status: "REFUNDED", refundReference: "ABX-1", ...body });
  it.each(["APPROVED", "REFUND_PENDING", "REFUNDED", "refunded", " Refunded "])("asks for the code before %s", async (status) => {
    who.finance = false; row();
    const res = await pay({ status });
    expect([res.status, res.body.require2fa]).toEqual([403, true]);
    expect(db.cancellationRequest.updateMany).not.toHaveBeenCalled();
  });
  it("lets a review start without it", async () => {
    who.finance = false; row({ status: "SUBMITTED" });
    expect((await request(app).patch("/cancellations/4").send({ status: "REVIEWING" })).status).toBe(200);
  });
  it("refuses a support session", async () => { who.imp = true; row(); expect((await pay()).status).toBe(403); });
  it("refuses a reference that paid another refund", async () => {
    row(); db.cancellationRequest.findFirst.mockResolvedValueOnce({ id: 9 });
    expect((await pay()).status).toBe(409);
    expect(db.cancellationRequest.updateMany).not.toHaveBeenCalled();
  });
  it("keeps the admin who ran the move away from its full refund, and lets another one close both", async () => {
    row({ policyRule: "MOVE_FAILED" }); db.bookingRelocation.findFirst.mockResolvedValue({ openedBy: 55 });
    expect((await pay()).body.error).toMatch(/another admin/);
    expect(db.cancellationRequest.updateMany).not.toHaveBeenCalled();
    who.id = 56;
    expect((await pay()).status).toBe(200);
    expect(db.bookingRelocation.updateMany.mock.calls[0][0].data).toMatchObject({ status: "CLOSED", active: null, closedBy: 56 });
    db.bookingRelocation.findFirst.mockResolvedValue(null);
  });
  it("sends money back the way it came, whatever was typed", async () => {
    row({ status: "APPROVED" });
    await request(app).patch("/cancellations/4").send({ status: "REFUND_PENDING", refundProvider: "My cousin 0700000000" });
    expect(db.cancellationRequest.updateMany.mock.calls[0][0].data.refundProvider).toBe("Airtel");
  });
  it.each(["/cancellations/4/refund-to", "/bookings/1/relocation/refund-to"])("shows the whole number at %s only with the code, and keeps who looked", async (path) => {
    row(); who.finance = false;
    const no = await request(app).get(path);
    expect(no.status).toBe(403); expect(JSON.stringify(no.body)).not.toContain("712345678");
    who.finance = true;
    expect((await request(app).get(path)).body.number).toBe("+255712345678");
    const kept = db.auditLog.create.mock.calls[0][0].data;
    expect(kept.action).toBe("REFUND_DESTINATION_VIEW"); expect(JSON.stringify(kept)).not.toContain("712345678");
  });
});

describe("a move from their own account", () => {
  const mine = customerBookingReference(77), other = customerBookingReference(78), start = { action: "START", why: "CLOSED", note: "" };
  beforeEach(() => { who.id = 88; db.booking = { findMany: vi.fn(async ({ where }: any) => (where.userId === 88 || where.property?.ownerId === 11 ? [{ id: 77 }] : [])) }; });
  it("opens only the guest's own booking", async () => {
    for (const ref of [other, "77", "bk_x"]) {
      expect((await request(app).get(`/customer/${ref}/move`)).status).toBe(404);
      expect((await request(app).post(`/customer/${ref}/move`).send(start)).status).toBe(404);
    }
    who.id = 89;
    expect((await request(app).post(`/customer/${mine}/move`).send(start)).status).toBe(404);
  });
  it("is never started by our own support session", async () => {
    who.imp = true;
    expect((await request(app).post(`/customer/${mine}/move`).send(start)).status).toBe(403);
    expect((await request(app).post(`/owner/cannot-host/${mine}`).send({ why: "REPAIRS" })).status).toBe(403);
  });
  it("takes no price, place or id from the guest", async () => {
    for (const body of [{ action: "OFFER" }, { action: "CONFIRM", offerId: 1 }, { ...start, propertyId: 3 }, { action: "CHOOSE", key: "a".repeat(22), guests: 1, children: 0, listTotal: 1 }])
      expect((await request(app).post(`/customer/${mine}/move`).send(body)).status).toBe(400);
  });
  it("lets an owner give up only a guest of their own, with a reason", async () => {
    who.id = 12;
    expect((await request(app).post(`/owner/cannot-host/${mine}`).send({ why: "REPAIRS" })).status).toBe(404);
    who.id = 11;
    expect((await request(app).post(`/owner/cannot-host/${mine}`).send({ why: "OTHER" })).status).toBe(400);
  });
});

describe("the code that proves a yes", () => {
  const on = { status: "AWAITING_GUEST", paid: 100000, booking: { checkIn: new Date("2099-01-01"), checkOut: new Date("2099-01-02"), guestPhone: "+255799999999", user: { phone: "+255711111111", email: null } }, offers: [{ title: "New", listTotal: 90000, ownerNet: 80000, guests: 1, owner: { phone: "+255722222222", email: null } }] };
  const send = (offerId: number) => request(app).post("/bookings/1/relocation").send({ action: "SEND_CODE", caseId: 1, revision: 1, offerId });
  it("goes to the guest's own account, not to the phone an admin can change, and is never shown to the admin", async () => {
    db.bookingRelocation.findFirst.mockResolvedValue(on);
    const res = await send(9), [phone, text] = out.sms.mock.calls[0], code = /\d{6}/.exec(text)![0];
    expect(phone).toBe("+255711111111"); expect(text).toContain("TZS 10,000 comes back to you");
    expect(res.status).toBe(200); expect(JSON.stringify(res.body)).not.toContain(code);
    expect(JSON.stringify(db.auditLog.create.mock.calls)).not.toContain(code);
    const yes = { action: "RESPOND", caseId: 1, revision: 1, offerId: 9, party: "GUEST", accepted: true, note: "Agreed" };
    const answer = async (body: any) => (await request(app).post("/bookings/1/relocation").send({ ...yes, ...body })).body.error;
    expect(await answer({})).toMatch(/Enter the code/);
    expect(await answer({ code: code === "000000" ? "000001" : "000000" })).toMatch(/not right/);
    expect(await answer({ code, offerId: 10 })).toMatch(/has ended/);
    expect(await answer({ code, party: "OWNER" })).toMatch(/has ended/);
    db.bookingRelocation.updateMany.mockResolvedValue({ count: 0 });
    expect(await answer({ code })).toMatch(/This case changed/);
    expect(await answer({ code })).toMatch(/has ended/);
  });
  it("stops sending after five", async () => {
    db.bookingRelocation.findFirst.mockResolvedValue(on);
    for (let n = 0; n < 5; n++) expect((await send(20)).status).toBe(200);
    expect((await send(20)).body.error).toMatch(/Too many codes/);
  });
});

describe("the first owner's word", () => {
  const ref = customerBookingReference(77), url = `/owner/move-check/${ref}`;
  const mine = (change = {}) => db.bookingRelocation.findMany.mockImplementation(async ({ where }: any) => (where.fromOwnerId === 11 ? [{ id: 1, bookingId: 77, fromTitle: "Old", createdAt: new Date(), active: true, refusal: null, booking: { guestName: "Juma", checkIn: new Date("2099-01-01"), checkOut: new Date("2099-01-02"), roomsQty: 1 }, ...change }] : []));
  beforeEach(() => { db.auditLog.findMany.mockResolvedValue([]); db.bookingRelocation.findUnique.mockResolvedValue({ active: true, refusal: null }); });
  it("is asked of that owner only, without ids or phones", async () => {
    mine(); who.id = 12;
    expect((await request(app).get(url)).status).toBe(404);
    expect((await request(app).post(url).send({ canHost: false })).status).toBe(404);
    who.id = 11;
    const res = await request(app).get(url);
    expect(res.body).toMatchObject({ place: "Old", open: true, said: null });
    expect(JSON.stringify(res.body)).not.toMatch(/"id"|bookingId|phone/i);
  });
  it("is kept, alerts the admins when they can host, and is given once", async () => {
    mine(); who.id = 11;
    expect((await request(app).post(url).send({ canHost: true })).status).toBe(200);
    expect(db.auditLog.create.mock.calls[0][0].data).toMatchObject({ action: "RELOCATION_OWNER_SAYS", actorId: 11, entityId: 77, afterJson: { caseId: 1, canHost: true } });
    await vi.waitFor(() => expect(out.admins).toHaveBeenCalledWith("stay_move_disputed", expect.anything()));
    db.auditLog.findMany.mockResolvedValue([{ action: "RELOCATION_OWNER_SAYS", actorId: 11, createdAt: new Date(), afterJson: { caseId: 1, canHost: true } }]);
    expect((await request(app).post(url).send({ canHost: false })).status).toBe(409);
  });
  it("is not given by our own support session", async () => { mine(); Object.assign(who, { id: 11, imp: true }); expect((await request(app).post(url).send({ canHost: false })).status).toBe(403); });
});
