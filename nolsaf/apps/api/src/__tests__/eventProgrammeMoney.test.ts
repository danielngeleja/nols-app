import { describe, expect, it } from "vitest";
import { eventNightsIn, eventStayMoney, promisedPrice, splitStayRefund } from "../lib/eventProgrammeMoney.js";
import { eventRooms, hostRank, rankJoined } from "../lib/eventProgrammeSell.js";

const base = { room: null, roomsQty: 1, guestCount: 1, commissionPercent: 10, entryFee: 35_000 };

describe("the money of an event stay", () => {
  it("is the example in the guide: 80,000 a night, two nights, 5%, one runner", () => {
    const m = eventStayMoney({ ...base, price: 80_000, promised: 80_000, nights: 2, eventNights: 2, percent: 5, entries: 1 });
    expect(m).toEqual({ stayNet: 160_000, contribution: 8_000, ownerNet: 152_000, commission: 16_000, accommodation: 176_000, entryAmount: 35_000 });
  });

  it("adds up to the shilling for every percent, with rooms, extra guests and odd prices", () => {
    for (const percent of [5, 7, 10]) for (const price of [33_333, 80_000, 127_450.5]) for (const roomsQty of [1, 3]) for (const [nights, eventNights] of [[1, 1], [3, 2], [6, 2]]) for (const commissionPercent of [0, 8, 12.5]) {
      const m = eventStayMoney({ ...base, commissionPercent, room: { includedGuests: 1, extraGuestFee: 7_777 }, guestCount: 5, roomsQty, price, promised: price - 1_000, nights, eventNights, percent, entries: 4 });
      const cents = (n: number) => Math.round(n * 100);
      expect(cents(m.ownerNet) + cents(m.contribution) + cents(m.commission)).toBe(cents(m.accommodation));
      expect(m.contribution).toBeGreaterThan(0);
      expect(m.ownerNet).toBeLessThan(m.stayNet);
      expect(m.entryAmount).toBe(140_000);
    }
  });

  it("asks nothing of the owner for nights outside the event, and never more than was promised", () => {
    const m = eventStayMoney({ ...base, price: 100_000, promised: 80_000, nights: 3, eventNights: 1, percent: 10, entries: 0 });
    expect(m).toMatchObject({ stayNet: 280_000, contribution: 8_000, entryAmount: 0 });
    expect(eventStayMoney({ ...base, price: 60_000, promised: 80_000, nights: 1, eventNights: 1, percent: 10, entries: 0 }).stayNet).toBe(60_000);
  });

  it("counts event nights, and finds the promised price by the room's own name", () => {
    const event = { first: "2027-05-01", last: "2027-05-02" };
    expect(eventNightsIn({ checkIn: "2027-04-29", checkOut: "2027-05-05" }, event)).toBe(2);
    expect(eventNightsIn({ checkIn: "2027-05-03", checkOut: "2027-05-05" }, event)).toBe(0);
    expect(promisedPrice(JSON.stringify([{ room: "Double", price: 70_000 }]), { roomType: "Double" })).toBe(70_000);
    expect(promisedPrice([{ room: "Double", price: 70_000 }], { roomType: "Single" })).toBeNull();
  });

  it("divides a refund in the same proportion, and all of it when all goes back", () => {
    expect(splitStayRefund(88_000, 176_000, 8_000)).toEqual({ stay: 84_000, contribution: 4_000 });
    expect(splitStayRefund(176_000, 176_000, 8_000)).toEqual({ stay: 168_000, contribution: 8_000 });
    expect(splitStayRefund(50, 100, 0)).toEqual({ stay: 50, contribution: 0 });
  });
});

describe("the order of joined places", () => {
  const row = (id: number, km: number) => ({ property: { id }, km });
  it("puts the highest percent first, a middle one before a lower one near it, and never a badly rated one on top", () => {
    const rows = [row(1, 0.5), row(2, 1), row(3, 9), row(4, 2), row(5, 1.5), row(6, 0.1)];
    const joined = [[1, 5], [2, 7], [3, 10], [4, 10], [5, 5]].map(([propertyId, percent]) => ({ propertyId, percent }));
    const ranked = rankJoined(rows, joined, [5, 7, 10], new Set([4]));
    expect(ranked.map((r) => r.row.property.id)).toEqual([3, 4, 2, 1, 5]);
    expect(ranked.filter((r) => r.rank === "LEAD").map((r) => r.row.property.id)).toEqual([3]);
    expect(ranked.find((r) => r.row.property.id === 4)!.rank).toBe("HOST");
  });

  it("names a place by what its owner gives, and one percent makes no ranks", () => {
    expect([5, 7, 10, 0].map((p) => hostRank(p, [5, 7, 10]))).toEqual(["HOST", "KEY", "LEAD", "HOST"]);
    expect([5, 10].map((p) => hostRank(p, [5, 10]))).toEqual(["HOST", "LEAD"]);
    expect(hostRank(5, [5])).toBe("HOST");
  });

  it("never says more event rooms than are kept or free", () => {
    expect(eventRooms(12, 4, 30)).toEqual({ left: 8, of: 12 });
    expect(eventRooms(12, 4, 3)).toEqual({ left: 3, of: 12 });
    expect(eventRooms(12, 12, 5)).toEqual({ left: 5, of: null });
  });
});

describe("the stay offered with the event", () => {
  it("covers every night still to come and leaves the morning after", async () => {
    const { eventStayDays } = await import("../lib/eventProgrammeMoney.js");
    expect(eventStayDays({ first: "2027-02-06", last: "2027-02-07" }, "2027-01-01")).toEqual({ checkIn: "2027-02-06", checkOut: "2027-02-08" });
    expect(eventStayDays({ first: "2027-02-05", last: "2027-02-07" }, "2027-02-06")).toEqual({ checkIn: "2027-02-06", checkOut: "2027-02-08" });
  });
});
