import { describe, it, expect } from "vitest";
import { applyStayCapacity } from "./stayCapacity.js";

describe("shared stay inventory", () => {
  function remaining(rows: any[], blocks: any[] = []) {
    const Studio: any = { totalRooms: 2, totalBeds: 4 };
    applyStayCapacity({ Studio }, rows, blocks, new Date("2027-02-01"), new Date("2027-02-03"), code => code.startsWith("Studio") ? ["Studio"] : []);
    return Studio.availableRooms;
  }
  const first = { roomCode: "Studio", checkIn: "2027-02-01", checkOut: "2027-02-02" };
  const next = { ...first, checkIn: first.checkOut, checkOut: "2027-02-03" };
  it("uses simultaneous demand, including quantities and lease holds", () => {
    expect(remaining([first, next])).toBe(1);
    expect(remaining([{ ...first, roomsQty: 2 }])).toBe(0);
    expect(remaining([first], [{ startDate: first.checkIn, endDate: first.checkOut, roomCode: "Studio", source: "LONG_STAY" }])).toBe(0);
    expect(remaining([first], [{ startDate: next.checkIn, endDate: next.checkOut, roomCode: "Studio", source: "LONG_STAY" }])).toBe(1);
  });
  it("reserves the entire home when a lease has no room selection", () => {
    expect(remaining([], [{ startDate: first.checkIn, endDate: first.checkOut, source: "LONG_STAY", bedsBlocked: 1 }])).toBe(0);
  });
  it("counts NRMS room numbers against their type and keeps the same unit throughout", () => {
    const hold = { roomCode: "101", roomUnitCode: "101", roomTypeName: "Studio", source: "NRMS",
      startDate: first.checkIn, endDate: first.checkOut };
    expect(remaining([], [hold])).toBe(1);
    expect(remaining([], [hold, { ...hold, roomCode: "102", roomUnitCode: "102",
      startDate: next.checkIn, endDate: next.checkOut }])).toBe(0);
  });
  it("does not require a guest to move between assigned rooms", () => {
    expect(remaining([{ ...first, roomCode: "Studio-1" }, { ...next, roomCode: "Studio-2" }])).toBe(0);
    expect(remaining([{ ...first, roomCode: "Studio-1" }, { ...next, roomCode: "Studio-1" }])).toBe(1);
  });
});
