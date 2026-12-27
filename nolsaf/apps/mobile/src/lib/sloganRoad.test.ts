import { describe, expect, it } from "vitest";

import { ROAD_DOWN, sloganBend } from "./sloganRoad";

describe("the road of the light that writes the slogan", () => {
  it("runs from under the logo to the start of the words without a gap", () => {
    const { pieces, length } = sloganBend(220);
    const first = pieces[0], last = pieces[pieces.length - 1];
    expect(pieces).toHaveLength(30);
    expect(Math.abs(first.x - 110)).toBeLessThan(10);
    expect(Math.abs(last.x)).toBeLessThan(5);
    expect(Math.abs(last.y - ROAD_DOWN)).toBeLessThan(2);
    pieces.slice(1).forEach((piece, i) => expect(piece.at).toBeCloseTo(pieces[i].at + pieces[i].length, 5));
    expect(last.at + last.length).toBeCloseTo(length, 5);
  });
});
