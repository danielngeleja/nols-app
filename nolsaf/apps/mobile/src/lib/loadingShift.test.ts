import { describe, expect, it } from "vitest";

import { loadingShift } from "./loadingShift";

describe("the loading logo", () => {
  it("ends in the middle of the screen from any page", () => {
    for (const logo of [150, 260, 400, 445]) expect(logo + loadingShift({ screen: 800, logo, above: 200 })).toBe(400);
  });
  it("stays under a tall top instead of covering it", () => {
    expect(loadingShift({ screen: 640, logo: 480, above: 60 })).toBe(-52);
    expect(loadingShift({ screen: 640, logo: 480, above: 0 })).toBe(0);
  });
});
