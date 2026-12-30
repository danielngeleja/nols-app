import { describe, expect, it, vi } from "vitest";
import { Prisma } from "@prisma/client";
import {
  caseAction,
  changeCase,
  distanceKm,
  moveRequest,
  pickPlace,
  registerRelocation,
  relocate,
  verifiedInvoice,
} from "./bookingRelocation.js";
import { computeDraftBookingAvailability } from "./draftBookingAvailability.js";
import { syncNoLsafBookingToNrms } from "./nolsafMarketplaceNrms.js";
import { auditOrThrow } from "./audit.js";

vi.mock("@nolsaf/prisma", () => ({ prisma: {} }));
vi.mock("./revenueRecognition.js", () => ({ recognizeInvoiceRevenue: vi.fn() }));
vi.mock("./cache.js", () => ({ invalidateOwnerReports: vi.fn() }));
vi.mock("./bookingCodeService.js", () => ({ sendBookingCodeNotification: vi.fn() }));
vi.mock("./audit.js", () => ({ auditOrThrow: vi.fn() }));
vi.mock("./notifications.js", () => ({ notifyAdmins: vi.fn(), publishUserNotification: vi.fn() }));
vi.mock("./nrmsAvailability.js", () => ({
  lockPropertyInventory: vi.fn(),
  getRoomTypeAvailability: vi.fn(async () => ({ available: 2 })),
}));
vi.mock("./nolsafMarketplaceNrms.js", () => ({
  resolveMarketplaceRoomType: vi.fn(async () => 4),
  syncNoLsafBookingToNrms: vi.fn(async () => null),
}));
vi.mock("./draftBookingAvailability.js", () => ({
  computeDraftBookingAvailability: vi.fn(async () => ({ available: true, availableRooms: 2 })),
}));

const total = new Prisma.Decimal(100000);
const updatedAt = new Date("2026-10-05T00:00:00Z");
const origin = { latitude: -6.8, longitude: 39.2, currency: "TZS", ownerId: 11, title: "Old", type: "HOTEL", hotelStar: null, regionName: "DAR-ES-SALAAM" };
const event = { amount: total, currency: "TZS", status: "SUCCESS" };
const invoice = { id: 9, invoiceNumber: "INV-9", ownerId: 11, total, status: "PAID", paymentEvents: [event] };
const booking = {
  id: 1,
  propertyId: 2,
  property: origin,
  status: "CONFIRMED",
  totalAmount: total,
  updatedAt,
  checkIn: new Date("2099-01-01"),
  checkOut: new Date("2099-01-02"),
  roomsQty: 1,
  code: { id: 5, status: "ACTIVE", codeHash: "old-hash" },
  payoutReleases: [],
  cancellationRequests: [],
  invoices: [invoice],
  userId: 88,
};
const input = moveRequest.parse({
  fromId: 2,
  propertyId: 3,
  ownerId: 22,
  invoiceId: 9,
  version: updatedAt.toISOString(),
  guests: 1,
  radius: 10,
  reason: "Owner refused",
  guestAccepted: true,
  ownerAccepted: true,
  roomCode: null,
  paid: 100000,
  listTotal: 110000,
  ownerNet: 95454.54,
});
const req = { user: { id: 55 } } as any;
function fixture() {
  const target = {
    ...origin,
    id: 3,
    title: "New",
    ownerId: 22,
    longitude: 39.21,
    services: { commissionPercent: 10 },
    basePrice: 100000,
  };
  return {
    $queryRaw: vi.fn(),
    booking: { findUnique: vi.fn(async () => booking), findUniqueOrThrow: vi.fn(async () => booking), update: vi.fn() },
    property: { findFirst: vi.fn(async () => target) },
    systemSetting: { findUnique: vi.fn(async () => ({ commissionPercent: 10 })) },
    roomType: { findFirst: vi.fn(async () => ({ id: 4 })) },
    invoice: { updateMany: vi.fn() },
    notification: { create: vi.fn(async ({ data }: any) => ({ id: 1, ...data })) },
    propertyPriceChange: { findMany: vi.fn(async () => []) },
    // The first owner already said they cannot host.
    auditLog: { findMany: vi.fn(async () => [1, 6].map((caseId) => ({ action: "RELOCATION_OWNER_SAYS", actorId: 11, createdAt: updatedAt, afterJson: { caseId, canHost: false } }))) },
    user: { findFirst: vi.fn(async () => ({ id: 56 })) },
    cancellationRequest: { create: vi.fn(), findFirst: vi.fn(async () => null), updateMany: vi.fn(async () => ({ count: 1 })) },
    tourFinancialTransaction: { findFirst: vi.fn(async () => null) },
    paymentEvent: { findFirst: vi.fn(async () => ({ provider: "AZAMPAY", paymentChannel: "MNO", phone: "+255712345678", eventId: "EV-1", createdAt: updatedAt })) },
    transportBooking: { updateMany: vi.fn(), findMany: vi.fn(async () => []) },
    guestCodeRequest: { updateMany: vi.fn() },
    checkinCode: { deleteMany: vi.fn(async () => ({ count: 1 })), create: vi.fn() },
    reservation: { update: vi.fn() },
    reservationRoomAllocation: { updateMany: vi.fn(), count: vi.fn(async () => 1) },
  } as any;
}
describe("Paid stay relocation", () => {
  it("rejects the old single-step move and client-supplied prices at confirmation", () => {
    expect(caseAction.safeParse(input).success).toBe(false);
    expect(caseAction.safeParse({ action: "CONFIRM", caseId: 1, revision: 2, offerId: 3, paid: 1 }).success).toBe(
      false,
    );
  });
  it.each(["AWAITING_OWNER", "AWAITING_GUEST", "REFUND_REQUIRED", "CLOSED"])(
    "prevents confirmation in %s",
    async (status) => {
      const db = fixture();
      db.bookingRelocation = { findMany: vi.fn(async () => []),
        updateMany: vi.fn(async () => ({ count: 1 })),
        findUniqueOrThrow: vi.fn(async () => ({
          active: status !== "CLOSED",
          status,
          offers: [{ id: 9, status: "PENDING" }],
        })),
      };
      await expect(changeCase(db, req, 1, { action: "CONFIRM", caseId: 1, revision: 2, offerId: 9 })).rejects.toThrow(
        /changed/,
      );
      expect(db.booking.update).not.toHaveBeenCalled();
    },
  );
  it("withdraws a pending offer when flagging a refund without moving the stay or issuing funds", async () => {
    const db = fixture();
    db.bookingRelocation = { findMany: vi.fn(async () => []),
      updateMany: vi.fn(async () => ({ count: 1 })),
      update: vi.fn(),
      findUniqueOrThrow: vi.fn(async () => ({
        id: 1,
        active: true,
        status: "AWAITING_GUEST",
        offers: [{ id: 9, status: "OWNER_ACCEPTED" }],
      })),
    };
    db.bookingRelocationOffer = { update: vi.fn() };
    db.bookingRelocation.findMany.mockResolvedValue([{ status: "AWAITING_GUEST", offers: ["WITHDRAWN", "WITHDRAWN", "OWNER_ACCEPTED"].map((status, n) => ({ propertyId: n, status })) }]);
    await changeCase(db, req, 1, { action: "REFUND", caseId: 1, revision: 2, note: "No suitable stay", guests: 1, children: 0 });
    expect(db.cancellationRequest.create.mock.calls[0][0].data).toMatchObject({ userId: 88, policyRefundPercent: 100, policyRule: "MOVE_FAILED", status: "SUBMITTED" });
    expect(db.bookingRelocationOffer.update).toHaveBeenCalledWith({ where: { id: 9 }, data: { status: "WITHDRAWN" } });
    expect(db.bookingRelocation.update.mock.calls[0][0].data.status).toBe("REFUND_REQUIRED");
    expect(db.booking.update).not.toHaveBeenCalled();
    expect(db.invoice.updateMany).not.toHaveBeenCalled();
  });
  it("does not allow a second reconciliation on a completed settlement", async () => {
    const db = fixture();
    db.bookingRelocation = { findMany: vi.fn(async () => []),
      updateMany: vi.fn(async () => ({ count: 1 })),
      findUniqueOrThrow: vi.fn(async () => ({
        active: null,
        status: "RELOCATED",
        settlement: { reconciledAt: new Date() },
        offers: [],
      })),
    };
    await expect(
      changeCase(db, req, 1, {
        action: "RECONCILE",
        caseId: 1,
        revision: 2,
        reference: "",
        note: "Already done",
      }),
    ).rejects.toThrow(/changed/);
  });
  describe("the system picks", () => {
    const pick = async (places: any[], seen: number[] = [], from = {}) => {
      const db = fixture(), p = await db.property.findFirst();
      db.booking.findUnique.mockResolvedValue({ ...booking, property: { ...origin, ...from } });
      db.property.findMany = vi.fn(async () => places.map((one) => ({ ...p, ...one })));
      return { got: await pickPlace(db, 1, { guests: 1, children: 0 }, seen), db };
    };
    // 0.009 of a degree of latitude is one km. Base 90,000 lists at 99,000 with 10% commission.
    const at = (km: number) => origin.latitude + km * 0.009;
    const cheap = { basePrice: 90000 };
    it("takes a cheaper place before a dearer one that is closer", async () =>
      expect((await pick([{ id: 7, latitude: at(1) }, { id: 8, latitude: at(2.5), ...cheap }])).got).toMatchObject({ propertyId: 8, listTotal: 99000, refund: 1000, gives: 0, radius: 3 }));
    it("takes the closest when both cost no more", async () =>
      expect((await pick([{ id: 7, latitude: at(2), ...cheap }, { id: 8, latitude: at(1), ...cheap }])).got?.propertyId).toBe(8));
    it("does not look further once something near fits", async () =>
      expect((await pick([{ id: 7, latitude: at(4), ...cheap }, { id: 8, latitude: at(2) }])).got).toMatchObject({ propertyId: 8, radius: 3 }));
    it("goes on to the next place when the first is full", async () => {
      vi.mocked(computeDraftBookingAvailability).mockResolvedValueOnce({ available: false } as any);
      expect((await pick([{ id: 7, latitude: at(1), ...cheap }, { id: 8, latitude: at(9), ...cheap }])).got).toMatchObject({ propertyId: 8, radius: 10 });
    });
    it.each([
      ["12 km away in town", { latitude: at(12) }],
      ["far too cheap", { basePrice: 20000 }],
      ["far too dear", { basePrice: 200000 }],
      ["without a price", { basePrice: null }],
      ["of another kind", { type: "APARTMENT" }],
      ["in another region", { regionName: "PWANI" }],
      ["not on the map", { latitude: null }],
    ])("finds nothing in a place %s", async (_name, change) => expect((await pick([{ id: 7, ...cheap, ...change }])).got).toBeNull());
    it("goes to 25 km outside a town", async () =>
      expect((await pick([{ id: 7, latitude: -2.33 + 0.18, longitude: 34.83, regionName: "MARA", ...cheap }], [], { latitude: -2.33, longitude: 34.83, regionName: "MARA" })).got).toMatchObject({ propertyId: 7, radius: 25 }));
    it("never offers the first owner, the guest's own place or one already seen", async () => {
      const where = (await pick([], [3, 9])).db.property.findMany.mock.calls[0][0].where.AND;
      expect(where[0]).toMatchObject({ status: "APPROVED", ownerId: { notIn: [11, 88] } });
      expect(where[1].id).toEqual({ notIn: [3, 9] });
    });
  });
  describe("the money of a whole move", () => {
    const move = async (basePrice: number) => {
      const db = fixture(), told: any[] = [], place = { ...(await db.property.findFirst()), basePrice };
      db.property.findFirst.mockResolvedValue(place);
      const list = Math.round(basePrice * 1.1), offered: any[] = [];
      const c: any = { id: 6, active: true, status: "SEARCHING", fromTitle: "Old", fromPropertyId: 2, fromOwnerId: 11, invoiceId: 9, bookingVersion: updatedAt, paid: total, reason: "Owner refused", offers: [] };
      db.bookingRelocation = { findMany: vi.fn(async () => []), updateMany: vi.fn(async () => ({ count: 1 })), findUniqueOrThrow: vi.fn(async () => c), update: vi.fn(({ data }: any) => Object.assign(c, data)) };
      db.bookingRelocationOffer = { create: vi.fn(({ data }: any) => offered.push(data)), update: vi.fn() };
      db.relocationSettlement = { create: vi.fn() };
      db.guestCodeRequest.create = vi.fn(async () => ({ id: 1 }));
      const entry = { id: 70, gross: 100000, commission: 9090.91, partnerNet: 90909.09, fxTzsPerUnit: 1, stream: "ACCOMMODATION", currency: "TZS" };
      db.revenueEntry = { findUnique: vi.fn(async ({ where }: any) => (where.sourceKey.includes("STAY_MOVE") ? null : entry)), findMany: vi.fn(async () => []), create: vi.fn() };
      const ownerNet = list > 100000 ? 95454.54 : basePrice;
      await changeCase(db, req, 1, { action: "OFFER", caseId: 6, revision: 0, propertyId: 3, ownerId: 22, roomCode: null, guests: 1, children: 0, radius: 3, listTotal: list, ownerNet } as any, told);
      const asked = { status: c.status, kinds: told.map((n) => n.meta.kind) };
      Object.assign(c, { status: "READY", offers: [{ ...offered[0], id: 9, status: "ACCEPTED", listTotal: new Prisma.Decimal(list), ownerRespondedAt: updatedAt, guestRespondedAt: updatedAt }] });
      db.booking.findUniqueOrThrow.mockResolvedValue({ ...booking, code: { id: 77 } });
      await changeCase(db, req, 1, { action: "CONFIRM", caseId: 6, revision: 1, offerId: 9 }, told);
      return { db, asked, told, bill: db.invoice.updateMany.mock.calls[0][0].data, deal: db.relocationSettlement.create.mock.calls[0][0].data, book: db.revenueEntry.create.mock.calls[0][0].data };
    };
    it("sends the difference back when the new place is cheaper, and asks no owner", async () => {
      const { asked, told, bill, deal, book } = await move(80000);
      expect(asked).toEqual({ status: "AWAITING_GUEST", kinds: ["booking_move_proposed"] });
      expect(bill).toEqual({ ownerId: 22, netPayable: 80000, commissionAmount: 8000, commissionPercent: 10 });
      expect([Number(deal.paid), Number(deal.agreedTotal), Number(deal.estimatedOwnerNet)]).toEqual([100000, 88000, 80000]);
      expect([book.gross, book.commission, book.partnerNet].map(Number)).toEqual([-12000, -1090.91, -10909.09]);
      expect(told[0].body).toContain("TZS 12,000 goes back to you");
    });
    it("shares the gap when the new place is dearer, and asks that owner first", async () => {
      const { asked, told, bill, deal, book } = await move(100000);
      expect(asked).toEqual({ status: "AWAITING_OWNER", kinds: ["booking_move_asked"] });
      expect(told[0].body).toContain("NoLSAF covers the same amount");
      expect(bill).toEqual({ ownerId: 22, netPayable: 95454.54, commissionAmount: 4545.46, commissionPercent: 10 });
      expect(Number(deal.agreedTotal)).toBe(100000);
      expect([book.gross, book.commission, book.partnerNet].map(Number)).toEqual([0, -4545.45, 4545.45]);
      expect(told.map((n) => n.body).join()).not.toContain("goes back to you");
    });
  });
  describe("closing the accounts", () => {
    const close = async (settlement: any, finding: string | null, reference = "") => {
      const db = fixture(), told: any[] = [];
      db.bookingRelocation = { findMany: vi.fn(async () => []), updateMany: vi.fn(async () => ({ count: 1 })), findUniqueOrThrow: vi.fn(async () => ({ id: 1, active: null, status: "RELOCATED", invoiceId: 9, fromTitle: "Old", offers: [], refusal: finding && { finding }, settlement })) };
      db.relocationSettlement = { update: vi.fn(), findMany: vi.fn(async () => []) };
      db.invoice.findFirst = vi.fn(async () => ({ paymentMethod: "Airtel", paymentRef: "P-1", paidAt: updatedAt }));
      db.invoice.findUnique = vi.fn(async () => ({ commissionPercent: 10 }));
      await changeCase(db, req, 1, { action: "RECONCILE", caseId: 1, revision: 2, reference, note: "Checked and sent" }, told);
      return { data: db.relocationSettlement.update.mock.calls[0][0].data, told };
    };
    const cheap = { paid: 1000000, agreedTotal: 800000, listTotal: 800000, estimatedOwnerNet: 727272.73 }, dear = { paid: 1000000, agreedTotal: 1000000, listTotal: 1100000, estimatedOwnerNet: 954545.45 };
    it("wants the refund's reference, then tells the guest", async () => {
      await expect(close(cheap, null)).rejects.toThrow(/reference of the refund/);
      const { data, told } = await close(cheap, null, "ABX-1234");
      expect(data).toMatchObject({ compensation: 0, recovery: 0, reconciliationNote: "Refund ABX-1234 to the mobile money number that paid, ending 678. Checked and sent" });
      expect(told[0]).toMatchObject({ userId: 88, meta: { kind: "booking_move_refunded" } });
      expect(told[0].body).toContain("TZS 200,000");
    });
    it.each([
      ["UNJUSTIFIED", 90909.09],
      ["JUSTIFIED", 0],
    ])("works out who carries the gap: %s", async (finding, recovery) =>
      expect((await close(dear, finding)).data).toMatchObject({ compensation: 45454.54, recovery }));
    it("waits for the refusal to be judged", async () => expect(close(dear, "REPORTED")).rejects.toThrow(/Judge the refusal/));
  });
  it("distinguishes unknown distance from a nearby pin", () => {
    expect(distanceKm(origin, { ...origin, latitude: null })).toBeNull();
    expect(distanceKm(origin, { ...origin, latitude: -6.81 })).toBeCloseTo(1.112, 2);
  });
  it.each(["guestAccepted", "ownerAccepted"])("requires %s", (key) => {
    expect(moveRequest.safeParse({ ...input, [key]: false }).success).toBe(false);
  });
  it.each([
    { status: "CHECKED_IN" },
    { status: "CANCELED" },
    { code: { status: "USED" } },
    { payoutReleases: [{}] },
    { includeTransport: true },
    { cancellationRequests: [{}] },
    { invoices: [invoice, invoice] },
    { invoices: [{ ...invoice, invoiceNumber: "OINV-9" }] },
    { invoices: [{ ...invoice, paymentEvents: [] }] },
    { invoices: [{ ...invoice, paymentEvents: [{ ...event, currency: "USD" }] }] },
    { invoices: [{ ...invoice, paymentEvents: [{ ...event, amount: total.minus(1) }] }] },
  ])("blocks ineligible bookings %#", (change) => {
    expect(() => verifiedInvoice({ ...booking, ...change } as any)).toThrow();
  });
  it("moves the same stay and payment, rotates the code and notifies all three parties", async () => {
    const db = fixture();
    const told: any[] = [];
    await relocate(db, req, 1, input, told);
    expect(db.booking.update).toHaveBeenCalledWith({
      where: { id: 1 },
      data: { propertyId: 3, roomCode: null, status: "CONFIRMED" },
    });
    expect(db.invoice.updateMany.mock.calls[0][0].data).toEqual({ ownerId: 22, netPayable: 95454.54, commissionAmount: 4545.46, commissionPercent: 10 });
    expect(db.checkinCode.deleteMany).toHaveBeenCalledBefore(db.checkinCode.create);
    expect(db.checkinCode.create.mock.calls[0][0].data.code).toHaveLength(8);
    expect(told.map((n) => [n.ownerId ?? n.userId, n.meta.kind])).toEqual([
      [11, "booking_moved_away"],
      [22, "booking_moved_here"],
      [88, "booking_relocated"],
    ]);
    expect(JSON.stringify(told)).not.toMatch(/Booking #|"code"/);
    expect(told[0].body).not.toContain("New");
    expect(told[0].meta).toEqual({ kind: "booking_moved_away" });
    expect(vi.mocked(auditOrThrow).mock.calls.at(-1)?.[4]).toMatchObject({ oldCodeHash: "old-hash" });
  });
  it("closes an unpaid ride to the old address, and only that one", async () => {
    const db = fixture();
    await relocate(db, req, 1, input);
    expect(db.transportBooking.updateMany).toHaveBeenCalledWith({
      where: { userId: 88, paymentRef: "ADDRIDE:1", status: "PAYMENT_PENDING" },
      data: { status: "CANCELED" },
    });
  });
  it.each([
    ["CLOSE", "OWNER_ACCEPTED", 55, ["booking_move_off", "booking_move_closed"]],
    ["CLOSE", "OWNER_ACCEPTED", null, ["booking_move_closed"]],
    ["CLOSE", "PENDING", null, ["booking_move_off"]],
    ["REFUND", "PENDING", null, ["booking_move_off", "booking_move_refund"]],
    ["WITHDRAW", "ACCEPTED", 55, ["booking_move_off", "booking_move_withdrawn"]],
  ])("%s on a %s offer answered by %s tells exactly the people who knew", async (action, status, ownerRecordedBy, kinds) => {
    const db = fixture(),
      told: any[] = [];
    db.bookingRelocation = { findMany: vi.fn(async () => []),
      updateMany: vi.fn(async () => ({ count: 1 })),
      update: vi.fn(),
      findUniqueOrThrow: vi.fn(async () => ({
        id: 1,
        active: true,
        status: "READY",
        fromTitle: "Old",
        offers: [{ id: 9, status, ownerId: 22, title: "New", ownerRecordedBy }],
      })),
    };
    db.bookingRelocationOffer = { update: vi.fn() };
    if (action === "REFUND") db.bookingRelocation.findMany.mockResolvedValue([{ status: "READY", offers: ["GUEST_DECLINED", "GUEST_DECLINED", "GUEST_DECLINED"].map((s, n) => ({ propertyId: n, status: s })) }]);
    const extra = { note: "No longer needed", ...(action === "REFUND" ? { guests: 1, children: 0 } : {}), ...(action === "WITHDRAW" ? { offerId: 9 } : {}) };
    await changeCase(db, req, 1, { action, caseId: 1, revision: 2, ...extra } as any, told);
    expect(told.map((n) => n.meta.kind)).toEqual(kinds);
  });
  it("retires the old operational reservation and allocates the new one", async () => {
    const db = fixture();
    db.booking.findUnique.mockResolvedValue({
      ...booking,
      nrmsReservation: { id: 10, status: "CONFIRMED", adults: 1, children: 0, source: "NOLSAF", _count: {} },
    });
    db.property.findFirst.mockResolvedValue({ ...(await db.property.findFirst()), nrmsActivatedAt: new Date() });
    vi.mocked(syncNoLsafBookingToNrms).mockResolvedValueOnce({ id: 20 });
    await relocate(db, req, 1, input);
    expect(db.reservationRoomAllocation.updateMany).toHaveBeenCalledWith({
      where: { reservationId: 10, status: "ACTIVE" },
      data: { status: "RELEASED" },
    });
    expect(db.reservation.update.mock.calls[0][0].data).toMatchObject({ bookingId: null, status: "CANCELLED" });
    expect(db.reservation.update.mock.calls[1][0].where.id).toBe(20);
  });
  it("rejects stale or repriced selections before making changes", async () => {
    const db = fixture();
    await expect(relocate(db, req, 1, { ...input, version: new Date().toISOString() })).rejects.toThrow(/changed/);
    await expect(relocate(db, req, 1, { ...input, ownerNet: 1 })).rejects.toThrow(/changed/);
    expect(db.checkinCode.deleteMany).not.toHaveBeenCalled();
  });
  it("rechecks inventory before touching the original booking", async () => {
    const db = fixture();
    vi.mocked(computeDraftBookingAvailability).mockResolvedValueOnce({ available: false } as any);
    await expect(relocate(db, req, 1, input)).rejects.toThrow(/changed/);
    expect(db.booking.update).not.toHaveBeenCalled();
  });
});
describe("who may finish a move", () => {
  it.each([
    ["CONFIRM", true],
    ["RECONCILE", true],
    ["VOUCH", false],
    ["OFFER", false],
    ["CLOSE", false],
  ])("%s asks for the finance code: %s", (action, asked) => {
    const router = { get: vi.fn(), post: vi.fn() } as any,
      finance = vi.fn(),
      next = vi.fn();
    registerRelocation(router, vi.fn(), finance);
    router.post.mock.calls[0][2]({ body: { action } }, {}, next);
    expect(finance).toHaveBeenCalledTimes(asked ? 1 : 0);
    expect(next).toHaveBeenCalledTimes(asked ? 0 : 1);
  });
});

it("does not let an admin send a place of their own", async () => {
  const router = { get: vi.fn(), post: vi.fn() } as any,
    res = { status: vi.fn(() => res), json: vi.fn() } as any;
  registerRelocation(router, vi.fn(), vi.fn());
  const body = { action: "OFFER", caseId: 1, revision: 0, propertyId: 3, ownerId: 22, roomCode: null, guests: 1, children: 0, radius: 3, listTotal: 1, ownerNet: 1 };
  expect(caseAction.safeParse(body).success).toBe(true);
  await router.post.mock.calls[0][3]({ params: { id: "1" }, body }, res, vi.fn());
  expect(res.status).toHaveBeenCalledWith(400);
});

describe("tricks", () => {
  const admin = (id: number) => ({ user: { id } }) as any;
  /** One case, opened by 55, with `offers` used up before it. */
  const scene = (change: any = {}, before: string[] = [], word?: { canHost?: boolean; checked?: boolean }) => {
    const db = fixture();
    const c: any = { id: 1, active: true, status: "READY", openedBy: 55, closedBy: null, createdAt: new Date("2026-10-05T00:00:00Z"), fromTitle: "Old", fromPropertyId: 2, fromOwnerId: 11, invoiceId: 9, bookingVersion: updatedAt, paid: total, reason: "Owner refused", offers: [], ...change };
    db.bookingRelocation = {
      updateMany: vi.fn(async () => ({ count: 1 })), findUniqueOrThrow: vi.fn(async () => c), update: vi.fn(({ data }: any) => Object.assign(c, data)),
      findMany: vi.fn(async () => [{ status: c.status, offers: before.map((status, n) => ({ propertyId: 100 + n, status })) }]),
    };
    db.bookingRelocationOffer = { update: vi.fn(), create: vi.fn() };
    db.relocationSettlement = { update: vi.fn(), create: vi.fn(), findMany: vi.fn(async () => []) };
    db.invoice.findUnique = vi.fn(async () => ({ commissionPercent: 10 }));
    db.invoice.findFirst = vi.fn(async () => ({ paymentMethod: "Airtel", paymentRef: "P-1", paidAt: updatedAt }));
    const at = new Date("2026-10-05T01:00:00Z");
    db.auditLog.findMany.mockResolvedValue([
      ...(word?.canHost == null ? [] : [{ action: "RELOCATION_OWNER_SAYS", actorId: 11, createdAt: at, afterJson: { caseId: 1, canHost: word.canHost } }]),
      ...(word?.checked ? [{ action: "RELOCATION_VOUCH", actorId: 56, createdAt: at, afterJson: { caseId: 1 } }] : []),
    ]);
    return { db, c, go: (input: any, who = 55, proof = {}) => changeCase(db, admin(who), 1, { caseId: 1, revision: 1, ...input }, [], proof) };
  };
  const offer = (status: string) => ({ id: 9, status, ownerId: 22, propertyId: 3, title: "New", roomCode: null, guests: 1, children: 0, radius: 3, listTotal: new Prisma.Decimal(110000), ownerNet: new Prisma.Decimal(95454.54), ownerRespondedAt: updatedAt, guestRespondedAt: updatedAt });
  const refund = { action: "REFUND", note: "Nothing suits them", guests: 1, children: 0 };
  const settled = { status: "RELOCATED", active: null, closedBy: 57, settlement: { paid: 100000, agreedTotal: 88000, listTotal: 88000, estimatedOwnerNet: 80000 } };
  const close = { action: "RECONCILE", reference: "ABX-1", note: "Checked and sent" };

  it.each([["OWNER", "AWAITING_OWNER", "PENDING"], ["GUEST", "AWAITING_GUEST", "OWNER_ACCEPTED"]])("an admin cannot invent the yes of the %s, only write down a no", async (party, status, state) => {
    const yes = { action: "RESPOND", offerId: 9, party, accepted: true, note: "They agreed, trust me" };
    const lie = scene({ status, offers: [offer(state)] });
    await expect(lie.go(yes)).rejects.toThrow(/needs the code/);
    expect(lie.db.bookingRelocationOffer.update).not.toHaveBeenCalled();
    await scene({ status, offers: [offer(state)] }).go({ ...yes, code: "123456" }, 55, { code: true });
    expect(JSON.stringify(vi.mocked(auditOrThrow).mock.calls.at(-1))).not.toContain("123456");
    expect(vi.mocked(auditOrThrow).mock.calls.at(-1)?.[5]).toMatchObject({ provedByCode: true });
    await scene({ status, offers: [offer(state)] }).go({ ...yes, accepted: false });
  });
  it("does not move the guest while the first owner says they can host, unless somebody checked", async () => {
    const run = (word: any) => scene({ offers: [offer("ACCEPTED")] }, [], word);
    const said = run({ canHost: true });
    await expect(said.go({ action: "CONFIRM", offerId: 9 })).rejects.toThrow(/say.? they can host/);
    expect(said.db.booking.update).not.toHaveBeenCalled();
    // Past the owner's own hold, it goes on to the move itself.
    const checked = run({ canHost: true, checked: true });
    await checked.go({ action: "CONFIRM", offerId: 9 }).catch(() => null);
    expect(checked.db.booking.update).toHaveBeenCalled();
  });
  it("waits for a silent first owner, but not for ever", async () => {
    const fresh = scene({ offers: [offer("ACCEPTED")], createdAt: new Date() }), old = scene({ offers: [offer("ACCEPTED")], createdAt: new Date(Date.now() - 3 * 3600_000) });
    await expect(fresh.go({ action: "CONFIRM", offerId: 9 })).rejects.toThrow(/not answered yet/);
    await old.go({ action: "CONFIRM", offerId: 9 }).catch(() => null);
    expect(old.db.booking.update).toHaveBeenCalled();
  });
  it("does not let whoever started the move vouch for it", async () => {
    await expect(scene().go({ action: "VOUCH", note: "I called them" })).rejects.toThrow(/another admin/);
    await scene().go({ action: "VOUCH", note: "I called them" }, 56);
  });
  it.each([55, 57])("does not let admin %i, who had a hand in the move, close its refund", async (who) => {
    const { db, go } = scene(settled);
    await expect(go(close, who)).rejects.toThrow(/another admin/);
    expect(db.relocationSettlement.update).not.toHaveBeenCalled();
  });
  it("lets the only admin finish, and writes that they were alone", async () => {
    const { db, go } = scene(settled);
    db.user.findFirst.mockResolvedValue(null);
    await go(close);
    expect(vi.mocked(auditOrThrow).mock.calls.at(-1)?.[5]).toMatchObject({ alone: true });
  });
  it("takes a payment reference once, whatever kind of refund used it before", async () => {
    const stay = scene(settled), move = scene(settled), tour = scene(settled), near = scene(settled);
    stay.db.cancellationRequest.findFirst.mockResolvedValue({ id: 3 });
    tour.db.tourFinancialTransaction.findFirst.mockResolvedValue({ id: 3 });
    move.db.relocationSettlement.findMany.mockResolvedValue([{ reconciliationNote: "Refund abx-1 to the card that paid. Fine" }]);
    near.db.relocationSettlement.findMany.mockResolvedValue([{ reconciliationNote: "Refund ABX_1 to the card that paid. Fine" }]);
    for (const one of [stay, move, tour]) await expect(one.go(close, 56)).rejects.toThrow(/already closed another refund/);
    await near.go(close, 56);
  });
  it("gives no full refund while a place still fits or is on offer", async () => {
    const word = { canHost: false };
    await expect(scene({ status: "SEARCHING" }, [], word).go(refund)).rejects.toThrow(/still has a place/);
    await expect(scene({ status: "AWAITING_GUEST", offers: [offer("OWNER_ACCEPTED")] }, [], word).go(refund, 55, { nothingFits: true })).rejects.toThrow(/on offer/);
    await expect(scene({ status: "SEARCHING" }, [], { canHost: true }).go(refund, 55, { nothingFits: true })).rejects.toThrow(/can host/);
    const { db, go } = scene({ status: "SEARCHING" }, [], word);
    await go(refund, 55, { nothingFits: true });
    expect(db.cancellationRequest.create).toHaveBeenCalledTimes(1);
  });
  it("lets a place be skipped twice, over every move of the booking", async () => {
    const skip = { action: "WITHDRAW", offerId: 9, note: "No answer" }, on = { status: "AWAITING_OWNER", offers: [offer("PENDING")] };
    await scene(on, ["WITHDRAWN"]).go(skip);
    await expect(scene(on, ["WITHDRAWN", "WITHDRAWN"]).go(skip)).rejects.toThrow(/already skipped/);
  });
  it("moves a guest once", async () => {
    const { db, go } = scene({ offers: [offer("ACCEPTED")] }, [], { canHost: false });
    db.bookingRelocation.findMany.mockResolvedValue([{ status: "RELOCATED", offers: [] }, { status: "READY", offers: [] }]);
    await expect(go({ action: "CONFIRM", offerId: 9 })).rejects.toThrow(/already moved once/);
  });
  it("drops the refund when the guest stays after all, but not once it is approved", async () => {
    const on = { status: "REFUND_REQUIRED" }, keep = { action: "CLOSE", note: "The owner found a room" };
    const early = scene(on), late = scene(on);
    early.db.cancellationRequest.findFirst.mockResolvedValue({ id: 4, status: "REVIEWING" });
    late.db.cancellationRequest.findFirst.mockResolvedValue({ id: 4, status: "APPROVED" });
    await early.go(keep);
    expect(early.db.cancellationRequest.updateMany.mock.calls[0][0]).toMatchObject({ where: { id: 4, status: "REVIEWING" }, data: { status: "REJECTED" } });
    await expect(late.go(keep)).rejects.toThrow(/already approved/);
  });
  it("leaves out a place whose price just went up, and not one that went down", async () => {
    const pick = async (before: number, after: number) => {
      const db = fixture(), p = await db.property.findFirst();
      db.property.findMany = vi.fn(async () => [{ ...p, id: 7, basePrice: 90000 }]);
      db.propertyPriceChange.findMany.mockResolvedValue([{ propertyId: 7, priceBefore: before, priceAfter: after, discountBefore: null, discountAfter: null }]);
      return pickPlace(db, 1, { guests: 1, children: 0 });
    };
    expect(await pick(80000, 90000)).toBeNull();
    expect((await pick(99000, 90000))?.propertyId).toBe(7);
  });
  it("does not let a made-up number of guests empty the search", async () => {
    const db = fixture();
    db.booking.findUnique.mockResolvedValue({ ...booking, property: { ...origin, maxGuests: 4 } });
    await expect(pickPlace(db, 1, { guests: 40, children: 0 })).rejects.toThrow(/more guests than/);
  });
});
