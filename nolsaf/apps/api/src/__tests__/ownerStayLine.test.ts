import { describe, expect, it, vi } from "vitest";
import { Prisma } from "@prisma/client";

vi.mock("@nolsaf/prisma", () => ({ prisma: {} }));

import { buildStayLine, LINE_BACK, LINE_BLOCK_SELECT, LINE_BOOKING_SELECT, LINE_DAYS, lineWindow } from "../lib/ownerStayLine";

// 26 December in Tanzania begins at 21:00 UTC on the 25th.
const todayStart = new Date("2026-12-25T21:00:00Z");
const eat = (day: string, time = "14:00") => new Date(`${day}T${time}:00+03:00`);
const booking = (over: Record<string, unknown> = {}) => ({
  id: 7, propertyId: 1, status: "CONFIRMED", checkIn: eat("2027-01-05"), checkOut: eat("2027-01-08", "10:00"),
  guestName: "Asha", roomCode: null, totalAmount: 110000, transportFare: 0, user: null, property: { services: null }, ...over,
});
const build = (over: Partial<Parameters<typeof buildStayLine>[0]> = {}) =>
  buildStayLine({ todayStart, properties: [{ id: 1, title: "A" }, { id: 2, title: "B" }], bookings: [], blocks: [], defaultCommissionPercent: 10, ...over });

describe("owner calendar line", () => {
  it("only selects fields that exist", () => {
    const has = (names: object, key: string) => Object.keys(names).includes(key);
    for (const key of Object.keys(LINE_BOOKING_SELECT)) {
      expect(has(Prisma.BookingScalarFieldEnum, key) || ["user", "property"].includes(key), key).toBe(true);
    }
    for (const key of Object.keys(LINE_BLOCK_SELECT)) expect(has(Prisma.PropertyAvailabilityBlockScalarFieldEnum, key), key).toBe(true);
  });

  it("counts days in Tanzania time, also just after midnight", () => {
    const line = build({ bookings: [booking(), booking({ id: 8, checkIn: eat("2026-12-26", "00:10"), checkOut: eat("2026-12-27") })] });
    expect(line.firstDay).toBe("2026-12-13");
    const stays = line.properties[0].stays;
    expect(stays.map((s) => [s.from, s.to])).toEqual([[LINE_BACK, LINE_BACK + 1], [LINE_BACK + 10, LINE_BACK + 13]]);
    expect(line.comingCount).toBe(1);
  });

  it("puts the owner's share on the day the stay began, never the guest's full price or a future stay", () => {
    const past = booking({ status: "CHECKED_OUT", checkIn: eat("2026-12-23"), checkOut: eat("2026-12-24"), totalAmount: 120000, transportFare: 10000 });
    const line = build({ bookings: [past, booking({ id: 9 })] });
    expect(line.earned).toHaveLength(LINE_BACK + 1);
    expect(line.earned[10]).toBe(100000);
    expect(line.earned.reduce((a, b) => a + b, 0)).toBe(100000);
  });

  it("shows blocked dates without anybody's name and leaves out cancelled bookings", () => {
    const line = build({
      bookings: [booking({ status: "CANCELED" })],
      blocks: [{ propertyId: 2, startDate: eat("2026-12-28"), endDate: eat("2026-12-30"), roomCode: "R1" }],
    });
    expect(line.properties[0]).toMatchObject({ title: "B", stays: [{ kind: "blocked", guestName: null, bookingReference: null, from: 15, to: 17 }] });
    expect(line.properties[1].stays).toEqual([]);
  });

  it("covers 28 days", () => {
    const { start, end } = lineWindow(todayStart);
    expect((end.getTime() - start.getTime()) / 86400000).toBe(LINE_DAYS);
  });
});
