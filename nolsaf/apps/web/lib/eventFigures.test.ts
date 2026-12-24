import { describe, expect, it } from "vitest";
import { axisTop, dayLabel, ribbon, sourceName } from "../app/(admin)/admin/sales/events/figures";

describe("event graphs", () => {
  it("gives the axis a round top that halves evenly and is never too low", () => {
    for (const most of [0, 1, 2, 3, 7, 9, 11, 19, 21, 99, 101, 640, 1234]) { const top = axisTop(most); expect(top).toBeGreaterThanOrEqual(most); expect(top % 2).toBe(0); expect(top).toBeLessThanOrEqual(Math.max(2, most * 2)); }
  });
  it("draws a closed band as thick as its share, and nothing for nobody", () => {
    const path = ribbon([1, 0.5, 0, 0]);
    expect(path).toMatch(/^M0 0L.*Z$/); expect(path).toContain(" 25"); expect(path).not.toMatch(/NaN|undefined/);
    expect(ribbon([0, 0, 0, 0])).not.toMatch(/ (49|51)/);
  });
  it("says dates and links in words", () => { expect(dayLabel("2026-12-24")).toBe("24 Dec"); expect(sourceName("qr")).toBe("QR code"); expect(sourceName("x")).toBe("Another place"); });
});
