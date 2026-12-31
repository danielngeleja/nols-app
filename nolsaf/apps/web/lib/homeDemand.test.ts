import { expect, it } from "vitest";
import { handlerWords, placesWords, supplyOf, waitedFor } from "./homeDemand";

it("says how demand meets what we have", () => {
  expect([[4, 0], [4, 2], [2, 2], [1, null]].map(([people, places]) => supplyOf({ people: people!, places }))).toEqual(["none", "few", "enough", "unknown"]);
  expect([0, 1, 3].map((places) => placesWords({ places }))).toEqual(["No place there", "1 place there", "3 places there"]);
});
it("says who has it and for how long they waited", () => {
  const partner = { name: "Neema Mushi", at: "", places: 2 };
  expect(handlerWords({ stage: "TELL", team: null, partner: { ...partner, stage: "FOUND" } })).toEqual({ name: "Neema Mushi", says: "Found 2 places" });
  expect(handlerWords({ stage: "NEW", team: "Asha", partner: null }).says).toBe("No partner yet");
  expect(handlerWords({ stage: "NEW", team: null, partner: null }).name).toBe("Nobody yet");
  const now = Date.parse("2026-12-31T12:00:00Z");
  expect(["2026-12-31T11:30:00Z", "2026-12-31T11:00:00Z", "2026-12-28T10:00:00Z"].map((at) => waitedFor(at, now))).toEqual(["Just now", "1 hour", "3 days"]);
});
