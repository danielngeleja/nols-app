import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({ booking: vi.fn(), groupBooking: vi.fn(), tourBooking: vi.fn(), transportBooking: vi.fn(), tenancy: vi.fn(), eventHireRequest: vi.fn() }));
vi.mock("@nolsaf/prisma", () => ({ prisma: Object.fromEntries(Object.entries(db).map(([name, findMany]) => [name, { findMany }])) }));
vi.mock("../lib/adminRecordReference.js", () => ({ adminRecordReferenceOrNull: (kind: string) => `${kind}_ref` }));
import { checkBookings, healthPage } from "./bookingHealth.js";

const at = new Date("2026-12-20T09:00:00Z"), later = new Date(Date.now() + 5 * 86_400_000);
const stay = (id: number, more = {}) => ({
  id, status: "CONFIRMED", checkIn: later, checkOut: later, guestName: "Asha", createdAt: at, updatedAt: at, property: { title: "Blue Hotel" }, user: { name: null, email: "asha@example.com" },
  code: { codeVisible: `C${id}`, status: "ACTIVE" }, invoices: [{ invoiceNumber: `INV-${id}`, status: "PAID", receiptNumber: "R", paidAt: at, updatedAt: at }], payoutReleases: [], cancellationRequests: [], ...more,
});

beforeEach(() => { for (const find of Object.values(db)) find.mockReset().mockResolvedValue([]); });

describe("booking health check", () => {
  it("reads the guest's invoice, not the owner's newer payout claim", async () => {
    db.booking.mockResolvedValue([stay(1, { invoices: [{ invoiceNumber: "OINV-1", status: "REQUESTED", receiptNumber: null, paidAt: null, updatedAt: at }, { invoiceNumber: "INV-1", status: "PAID", receiptNumber: "R", paidAt: at, updatedAt: at }] })]);
    const { bookings } = await checkBookings(true);
    expect(bookings[0].problems).toEqual([]);
    expect(bookings[0].steps.paid.state).toBe("done");
  });

  it("sees a trip left behind by its paid stay", async () => {
    db.booking.mockResolvedValue([stay(7)]);
    db.transportBooking.mockResolvedValue([{ id: 3, tripCode: "T3", status: "PAYMENT_PENDING", paymentStatus: "PENDING", paymentRef: "BOOKING:7", driverId: null, scheduledDate: later, pickupTime: null, fromRegion: "Dar", createdAt: at, updatedAt: at, user: null, property: null, payout: null }]);
    const page = healthPage(await checkBookings(true), { kind: "transport", size: 10 });
    expect(page.items[0].problems[0].code).toBe("STAY_PAID_TRIP_NOT");
    expect(page.kinds.stays).toEqual({ total: 1, problems: 0 });
  });

  it("counts every booking, lists problems first, and never sends an id or an email", async () => {
    db.booking.mockResolvedValue([...Array.from({ length: 12 }, (_, i) => stay(i + 1)), stay(99, { status: "NEW", createdAt: new Date("2026-01-01") })]);
    db.eventHireRequest.mockRejectedValue({ code: "P2021" });
    const check = await checkBookings(true), page = healthPage(check, { size: 10 });
    expect([page.total, page.problems, page.found, page.items.length]).toEqual([13, 1, 13, 10]);
    expect(page.items[0].code).toBe("C99");
    expect(page.steps.booked.problems).toBe(1);
    expect(JSON.stringify(page)).not.toMatch(/"id"|example\.com/);
    expect(healthPage(check, { only: "problems", size: 10 }).found).toBe(1);
    expect(healthPage(check, { q: "ASHA@example", page: 2, size: 10 }).items).toHaveLength(3);
  });

  it("shares one check between askers, until a fresh one is asked for", async () => {
    await checkBookings(true); await checkBookings();
    expect(db.booking).toHaveBeenCalledTimes(1);
    await checkBookings(true);
    expect(db.booking).toHaveBeenCalledTimes(2);
  });
});
