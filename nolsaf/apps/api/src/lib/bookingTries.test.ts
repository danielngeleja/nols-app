import { describe, expect, it } from "vitest";
import { summarizeBookingInsights, type InsightBooking } from "./bookingInsights.js";
import { bookingTries } from "./bookingTries.js";

const NOW = new Date("2026-12-25T09:00:00Z");
let id = 100;
const make = (hours: number, over: Partial<InsightBooking> = {}): InsightBooking => ({
  id: id--, propertyId: 1, userId: null, guestPhone: null, status: "NEW", createdAt: new Date(NOW.getTime() - hours * 3_600_000),
  checkIn: new Date("2026-12-30T12:00:00Z"), checkOut: new Date("2027-01-01T08:00:00Z"), totalAmount: 180_000, invoices: [], ...over,
});
const read = (rows: InsightBooking[], limit = 200) => bookingTries(summarizeBookingInsights(rows, { now: NOW, days: 30 }).classified, NOW, limit);
const failed = { status: "REQUESTED", paymentEvents: [{ status: "FAILED", paymentChannel: "MNO" }] };

describe("bookingTries", () => {
  it("puts every guest where they stopped and says how it ended", () => {
    const got = read([
      make(1, { invoices: [{ status: "PROCESSING" }] }),
      make(40), make(41, { invoices: [failed] }), make(42, { invoices: [{ status: "REQUESTED" }] }),
      make(43, { status: "CONFIRMED", invoices: [{ status: "PAID", paymentMethod: "MPESA" }] }),
      make(300, { status: "CONFIRMED", checkIn: new Date("2026-12-20T12:00:00Z"), checkOut: new Date("2026-12-22T08:00:00Z") }),
      make(301, { status: "CHECKED_IN" }), make(302, { status: "CHECKED_OUT" }),
      make(303, { status: "CANCELED", invoices: [{ status: "PAID" }] }), make(304, { status: "CANCELED" }),
    ]);
    expect(got.tries.map((t) => [t.spot, t.end])).toEqual([[1, "PAYING"], [0, "LEFT"], [1, "FAILED"], [1, "UNPAID"], [2, "COMING"], [2, "LATE"], [3, "INSIDE"], [3, "STAYED"], [2, "CANCELLED"], [0, "CANCELLED"]]);
    expect(got.line).toEqual([10, 8, 5, 2]);
    expect(got.lost).toBe(540_000);
    expect(got.tries[2]).toMatchObject({ method: "MNO", nights: 2, amount: 180_000 });
  });

  it("knows a guest who tried again, by account or by the end of the phone, and paid on a later try", () => {
    const { tries } = read([
      make(2, { userId: 9, status: "CONFIRMED" }), make(40, { userId: 9, invoices: [failed] }),
      make(41, { guestPhone: "+255 712 345 678" }), make(42, { guestPhone: "0712345678" }), make(43),
    ]);
    expect(tries.map((t) => [t.times, t.paidLater])).toEqual([[2, false], [2, true], [2, false], [2, false], [1, false]]);
  });

  it("counts everyone but sends only the latest", () => {
    const got = read([make(40), make(41), make(42)], 2);
    expect(got.tries).toHaveLength(2);
    expect(got.line[0]).toBe(3);
  });
});
