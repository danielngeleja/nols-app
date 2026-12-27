import { describe, expect, it } from "vitest";
import { leaseEnd } from "./longStayDates";
import { partAt, partState, ringMonths, touchMonth } from "./monthRing";

describe("month ring", () => {
  it("starts from the month they move in", () => {
    expect(ringMonths("2027-11-05").slice(0, 3)).toEqual(["Nov", "Dec", "Jan"]);
  });

  it("follows the touch and never leaves what the owner accepts", () => {
    expect(touchMonth(8, 6, 6, 12)).toBe(9);
    expect(touchMonth(2, 6, 6, 12)).toBe(6);
    expect(touchMonth(8, 6, 3, 8)).toBe(8);
    // Every lease an owner can set, every touch.
    const outside: number[][] = [];
    for (let min = 1; min <= 24; min++) for (let max = min; max <= 36; max++) for (let now = min; now <= max; now++) for (let part = 0; part < 12; part++) {
      const next = touchMonth(part, now, min, max);
      if (!(next >= min && next <= max)) outside.push([part, now, min, max, next]);
    }
    expect(outside).toEqual([]);
  });

  it("goes round again on a second touch, then comes back", () => {
    expect(touchMonth(5, 6, 6, 24)).toBe(18);
    expect(touchMonth(5, 18, 6, 24)).toBe(6);
    expect(touchMonth(11, 12, 6, 24)).toBe(24);
    expect(touchMonth(11, 12, 6, 12)).toBe(12);
  });

  it("colours the months, the second round and the last one", () => {
    expect([0, 5, 6].map((i) => partState(i, 6, 12))).toEqual(["on", "end", "free"]);
    expect([0, 5, 6].map((i) => partState(i, 18, 24))).toEqual(["twice", "end", "on"]);
    expect(partState(9, 6, 8)).toBe("closed");
  });

  it("finds the touched part, not the middle", () => {
    expect(partAt(125, 10, 240, 26)).toBe(0);
    expect(partAt(115, 10, 240, 26)).toBe(11);
    expect(partAt(120, 120, 240, 26)).toBeNull();
    expect(partAt(2, 2, 240, 26)).toBeNull();
  });

  it("ends the lease on the day the API does", () => {
    expect(leaseEnd("2027-01-05", 6)).toBe("2027-07-05");
    expect(leaseEnd("2027-01-31", 1)).toBe("2027-02-28");
    expect(leaseEnd("2027-08-31", 18)).toBe("2029-02-28");
  });
});
