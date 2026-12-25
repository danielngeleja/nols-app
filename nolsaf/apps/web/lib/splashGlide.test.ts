import { describe, expect, it } from "vitest";
import { SPLASH_GLIDE, SPLASH_ID } from "./splashGlide";

describe("splash glide", () => {
  it("is a script that parses, and cannot close its own tag", () => {
    expect(() => new Function(SPLASH_GLIDE)).not.toThrow();
    expect(SPLASH_GLIDE).not.toMatch(/<\/|<!--/);
    expect(SPLASH_GLIDE).toContain(`"${SPLASH_ID}"`);
  });
});
