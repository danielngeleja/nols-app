import { describe, expect, it, vi } from "vitest";
import { Prisma } from "@prisma/client";
import {
  caseAction,
  changeCase,
  distanceKm,
  moveRequest,
  nearby,
  registerRelocation,
  relocate,
  verifiedInvoice,
} from "./bookingRelocation.js";
import { computeDraftBookingAvailability } from "./draftBookingAvailability.js";
import { syncNoLsafBookingToNrms } from "./nolsafMarketplaceNrms.js";
import { auditOrThrow } from "./audit.js";

vi.mock("@nolsaf/prisma", () => ({ prisma: {} }));
vi.mock("./cache.js", () => ({ invalidateOwnerReports: vi.fn() }));
vi.mock("./bookingCodeService.js", () => ({ sendBookingCodeNotification: vi.fn() }));
vi.mock("./audit.js", () => ({ auditOrThrow: vi.fn() }));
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
const origin = { latitude: -6.8, longitude: 39.2, currency: "TZS", ownerId: 11, title: "Old" };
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
  listTotal: 120000,
  ownerNet: 100000,
});
const req = { user: { id: 55 } } as any;
function fixture() {
  const target = {
    ...origin,
    id: 3,
    title: "New",
    ownerId: 22,
    longitude: 39.21,
    services: { commissionPercent: 0 },
    basePrice: 120000,
  };
  return {
    $queryRaw: vi.fn(),
    booking: { findUnique: vi.fn(async () => booking), findUniqueOrThrow: vi.fn(async () => booking), update: vi.fn() },
    property: { findFirst: vi.fn(async () => target) },
    roomType: { findFirst: vi.fn(async () => ({ id: 4 })) },
    invoice: { updateMany: vi.fn() },
    notification: { create: vi.fn(async ({ data }: any) => ({ id: 1, ...data })) },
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
      db.bookingRelocation = {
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
    db.bookingRelocation = {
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
    await changeCase(db, req, 1, { action: "REFUND", caseId: 1, revision: 2, note: "No suitable stay" });
    expect(db.bookingRelocationOffer.update).toHaveBeenCalledWith({ where: { id: 9 }, data: { status: "WITHDRAWN" } });
    expect(db.bookingRelocation.update.mock.calls[0][0].data.status).toBe("REFUND_REQUIRED");
    expect(db.booking.update).not.toHaveBeenCalled();
    expect(db.invoice.updateMany).not.toHaveBeenCalled();
  });
  it("does not allow a second reconciliation on a completed settlement", async () => {
    const db = fixture();
    db.bookingRelocation = {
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
        compensation: 0,
        recovery: 0,
        note: "Already done",
      }),
    ).rejects.toThrow(/changed/);
  });
  it("filters out distant properties, excludes the original owner and ranks rooms by distance", async () => {
    const db = fixture();
    const p = await db.property.findFirst();
    const rows = [{ ...p, id: 7, longitude: 39.23 }, { ...p, id: 8, longitude: 40 }, p];
    db.property.findMany = vi.fn(async () => rows);
    const result = await nearby(db, 1, input);
    expect(result.options.map((o) => o.propertyId)).toEqual([3, 7]);
    expect(db.property.findMany.mock.calls[0][0].where).toMatchObject({
      status: "APPROVED",
      ownerId: { notIn: [11, 88] },
    });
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
    expect(db.invoice.updateMany.mock.calls[0][0].data).toEqual({ ownerId: 22 });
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
    ["CLOSE", "OWNER_ACCEPTED", ["booking_move_off", "booking_move_closed"]],
    ["CLOSE", "PENDING", ["booking_move_off"]],
    ["REFUND", "PENDING", ["booking_move_off", "booking_move_refund"]],
    ["WITHDRAW", "ACCEPTED", ["booking_move_off", "booking_move_withdrawn"]],
  ])("%s on a %s offer tells exactly the people who knew", async (action, status, kinds) => {
    const db = fixture(),
      told: any[] = [];
    db.bookingRelocation = {
      updateMany: vi.fn(async () => ({ count: 1 })),
      update: vi.fn(),
      findUniqueOrThrow: vi.fn(async () => ({
        id: 1,
        active: true,
        status: "READY",
        fromTitle: "Old",
        offers: [{ id: 9, status, ownerId: 22, title: "New" }],
      })),
    };
    db.bookingRelocationOffer = { update: vi.fn() };
    const extra = action === "WITHDRAW" ? { offerId: 9 } : { note: "No longer needed" };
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
