import { expect, it } from "vitest";
import { fitWords, inWords, priceWords, wasShared, withLinks, withPlace, type HomePlace } from "./homeSearch";

const place = (title: string, slug: string): HomePlace => ({ title, slug, km: 1.2, area: "Ilala", image: null, at: null, price: 750000, currency: "TZS", misses: [] });
const one = place("Sea View", "sea-view-a"), two = place("Sea View Two (new)", "sea-view-two-b");

it("a found place goes into the reply once, and opens its stay for the visitor", () => {
  const reply = withPlace(withPlace("", one, false), one, false);
  expect(reply).toBe("We found a place for you: @Sea View");
  const both = withPlace("Hello Asha,", two, false);
  expect(withLinks(`${both} and @Sea View.`, [one, two])).toBe("Hello Asha,\n@[Sea View Two new](property:sea-view-two-b) and @[Sea View](property:sea-view-a).");
  expect(withLinks("No places here", [one])).toBe("No places here");
  expect(withPlace("", one, true)).toMatch(/^Tumekupatia/);
});
it("the team is called only when there is something to do", () => {
  expect(inWords({ stage: "GIVEN", places: [] }).tone).toBe("wait");
  expect(inWords({ stage: "LOOKING", places: [] }).tone).toBe("wait");
  expect(inWords({ stage: "FOUND", places: [one, two] })).toEqual({ text: "Found 2 places. Tell the visitor", tone: "now" });
  expect(inWords({ stage: "NONE", places: [] }).tone).toBe("now");
});
it("says how well a place fits, what it costs, and that it was shared", () => {
  expect(fitWords([])).toBe("Fits what they asked");
  expect(fitWords(["size", "budget"])).toBe("Other size, over the budget");
  expect(priceWords(one, true)).toBe("TSh 750,000 a month");
  expect(priceWords({ price: null, currency: "USD" }, false)).toBe("");
  const reply = { role: "agent", content: withLinks("See @Sea View", [one]), timestamp: "2026-12-31T09:00:00Z" };
  expect(wasShared(one, [reply], "2026-12-31T08:00:00Z")).toBe(true);
  expect(wasShared(two, [reply], "2026-12-31T08:00:00Z")).toBe(false);
  expect(wasShared(one, [reply], "2026-12-31T10:00:00Z")).toBe(false);
});
