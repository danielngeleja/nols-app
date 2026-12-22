import { describe, expect, it } from "vitest";
import { fleetSeats, seatGroup } from "./seatGroup";

const fleet = [{ count: 2, seats: 6 }, { count: 3, seats: 8 }];

describe("seatGroup", () => {
  it("puts a small group in the smallest vehicle that takes them all", () => {
    expect(seatGroup(fleet, 2)).toEqual([[2], []]);
    expect(seatGroup(fleet, 6)).toEqual([[6], []]);
    expect(seatGroup(fleet, 7)).toEqual([[], [7]]);
  });
  it("uses as few vehicles as possible for a bigger group, and shares it out", () => {
    expect(seatGroup(fleet, 9)).toEqual([[4], [5]]);
    expect(seatGroup(fleet, 16)).toEqual([[], [8, 8]]);
  });
  it("seats everybody up to the last seat, and never uses a vehicle they do not have", () => {
    for (let people = 1; people <= fleetSeats(fleet); people += 1) {
      const plan = seatGroup(fleet, people);
      expect(plan.flat().reduce((sum, n) => sum + n, 0)).toBe(people);
      plan.forEach((line, n) => { expect(line.length).toBeLessThanOrEqual(fleet[n].count); line.forEach((seated) => expect(seated).toBeLessThanOrEqual(fleet[n].seats)); });
    }
  });
  it("stops when the seats run out or none were given", () => {
    expect(seatGroup(fleet, 99).flat()).toHaveLength(5);
    expect(seatGroup([{ count: 4, seats: 0 }], 3)).toEqual([[]]);
    expect(seatGroup([], 3)).toEqual([]);
  });
});
