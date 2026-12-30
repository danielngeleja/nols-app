import { describe, expect, it } from "vitest";
import { floorAnswer, floorsAnswered, floorWords } from "./unitFloors";

describe("unit floors", () => {
  it("reads what the owner saved and nothing the building does not have", () => {
    expect(floorAnswer({ floorDistribution: { 2: 3, 1: 1, 5: 1, 0: 0 } }, 4)).toEqual({ floors: [1, 2], whole: false });
    expect(floorAnswer({ floorDistribution: '{"1":2}' }, 3)).toEqual({ floors: [1], whole: false });
    expect(floorAnswer({ floors: [0, 1, 2] }, 3)).toEqual({ floors: [0, 1, 2], whole: true });
    for (const room of [null, {}, { floorDistribution: "{" }, { floorDistribution: [1] }, { floors: [2] }]) expect(floorAnswer(room, 3).floors).toEqual([]);
  });
  it("says it in words", () => {
    expect([[], [0], [2], [11], [0, 1], [1, 2, 23]].map(floorWords)).toEqual(["", "Ground floor", "2nd floor", "11th floor", "Ground and 1st floors", "1st, 2nd and 23rd floors"]);
  });
  it("needs every unit placed, and one answer for a single home", () => {
    const ask = (o: object) => floorsAnswered({ units: true, count: 4, total: 3, floors: [], spread: {}, ...o });
    expect(ask({})).toBe(false);
    expect(ask({ total: 1 })).toBe(true);
    expect(ask({ floors: [1], spread: { 1: 3 } })).toBe(false);
    expect(ask({ floors: [1, 2], spread: { 1: 3, 2: 1 } })).toBe(true);
    expect(ask({ floors: [1, 3], spread: { 1: 3, 3: 1 } })).toBe(false);
    expect(ask({ units: false, floors: [2], spread: { 2: 1 } })).toBe(true);
    expect(ask({ units: false, floors: [0, 1, 2] })).toBe(true);
    expect(ask({ units: false, floors: [0, 1] })).toBe(false);
  });
});
