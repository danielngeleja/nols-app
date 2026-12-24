import { describe, expect, it } from "vitest";
import { activityHours, durationText, fillDays, placeColours } from "./nolscopeActivityDays";

describe("nolscope activity days", () => {
  it("reads every way a duration is saved", () => {
    expect(["3 hr", "Full Day", "half-day", "7 Days", "120 hr", "12 hr", undefined].map((one) => activityHours(one))).toEqual([3, 10, 5, 70, 50, 10, 3]);
    expect(["3 hr", "1 hr", "120 hr", "Full Day", undefined].map((one) => durationText(one))).toEqual(["3 hours", "1 hour", "5 days", "Full Day", undefined]);
  });
  it("uses the emptiest day first and says what does not fit", () => {
    const { filled, unplaced } = fillDays([{ days: 2, codes: ["a", "b", "c", "d"] }], [{ code: "a", hours: 3 }, { code: "b", hours: 10 }, { code: "c", hours: 5 }, { code: "d", hours: 10 }]);
    expect(filled[0]).toEqual([{ hours: 8, codes: ["a", "c"] }, { hours: 10, codes: ["b"] }]);
    expect(unplaced).toEqual(["d"]);
  });
  it("gives a climb days in a row, only when they are free", () => {
    expect(fillDays([{ days: 6, codes: ["climb"] }], [{ code: "climb", hours: 50 }]).filled[0].map((day) => day.hours)).toEqual([10, 10, 10, 10, 10, 0]);
    expect(fillDays([{ days: 3, codes: ["climb"] }], [{ code: "climb", hours: 50 }]).unplaced).toEqual(["climb"]);
  });
  it("counts an activity offered in two places once", () => {
    const { filled } = fillDays([{ days: 1, codes: ["a"] }, { days: 1, codes: ["a"] }], [{ code: "a", hours: 4 }]);
    expect(filled.flat().map((day) => day.hours)).toEqual([4, 0]);
  });
  it("never gives two neighbours one colour", () => {
    const colours = placeColours(["city", "island", "island", "park", "park", "park", "park", "park"]);
    expect(colours[1]).toBe("#0b72a3");
    colours.slice(1).forEach((one, i) => expect(one).not.toBe(colours[i]));
  });
});
