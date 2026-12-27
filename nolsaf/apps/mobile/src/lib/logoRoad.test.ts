import { describe, expect, it } from "vitest";

import { LIGHT_WIDTH, MARK_RATIO, roadPieces } from "./logoRoad";

describe("the light's road along the logo", () => {
  const road = roadPieces(56);
  it("stays inside the mark", () => {
    for (const piece of road) {
      expect(piece.x).toBeGreaterThan(LIGHT_WIDTH);
      expect(piece.x).toBeLessThan(1 - LIGHT_WIDTH);
      expect(piece.y).toBeGreaterThan(LIGHT_WIDTH);
      expect(piece.y).toBeLessThan(MARK_RATIO - LIGHT_WIDTH);
      expect(Number.isFinite(piece.angle)).toBe(true);
    }
  });
  it("is one unbroken line of even pieces, in order", () => {
    const whole = road.reduce((sum, piece) => sum + piece.length, 0) / road.length;
    road.slice(1).forEach((piece, i) => {
      expect(piece.at).toBeGreaterThan(road[i].at);
      expect(Math.hypot(piece.x - road[i].x, piece.y - road[i].y)).toBeLessThan(whole * 1.2);
    });
  });
});
