import { expect, it } from "vitest";

import { holdLeft } from "./holdLeft";

it("says how long a booking is kept, and warns in the last hour", () => {
  const now = Date.parse("2027-01-01T00:00:00Z"), at = (minutes: number) => new Date(now + minutes * 60_000).toISOString();
  expect(holdLeft(at(25), now)).toEqual({ text: "25 min", soon: true });
  expect(holdLeft(at(135), now)).toEqual({ text: "2 h 15 min", soon: false });
  expect(holdLeft(at(3 * 1440), now)?.text).toBe("3 days");
  expect(holdLeft(at(-1), now)).toBeNull();
  expect(holdLeft(null, now)).toBeNull();
});
