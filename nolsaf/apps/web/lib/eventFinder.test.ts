import { expect, it } from "vitest";
import { findEvents, findingHref, monthCounts, readFinding, typesIn, yearsIn } from "./eventFinder";
import type { EventBasics } from "./eventStays";

const event = (name: string, startsOn: string | null, endsOn: string | null, ...cities: string[]): EventBasics => ({
  slug: name, name, story: null, officialUrl: null, startsOn, endsOn, expected: null,
  places: cities.map((region) => ({ slug: region, country: "TZ", countryName: "Tanzania", region, venue: "Main stadium", open: true, days: [] })),
});
const all = [event("City marathon", "2027-02-07", "2027-02-07", "Moshi"), event("AFCON 2027", "2027-06-19", "2027-07-17", "Dar es Salaam", "Arusha"), event("New year concert", "2027-12-30", "2028-01-02", "São Hill"), event("Village day", null, null, "Arusha")];
const nothing = { q: "", type: null, when: null };
const names = (finding: object) => findEvents(all, { ...nothing, ...finding }).map((e) => e.name);

it("finds by words, type and month together", () => {
  expect(names({})).toHaveLength(4);
  expect(names({ q: "  arusha TANZANIA " })).toEqual(["AFCON 2027", "Village day"]);
  expect(names({ q: "sao" })).toEqual(["New year concert"]);
  expect(names({ type: "runs" })).toEqual(["City marathon"]);
  expect(names({ when: "2027-07" })).toEqual(["AFCON 2027"]);
  expect(names({ when: "2027-07", type: "runs" })).toEqual([]);
});

it("counts an event in every month it touches, also over new year", () => {
  expect(monthCounts(all, 2027, { ...nothing, when: "2027-02" })).toEqual([0, 1, 0, 0, 0, 1, 1, 0, 0, 0, 0, 1]);
  expect(monthCounts(all, 2028, nothing)[0]).toBe(1);
  expect(monthCounts(all, 2027, { ...nothing, type: "sport" }).reduce((a, b) => a + b)).toBe(2);
  expect(yearsIn(all)).toEqual([2027, 2028]);
  expect(typesIn(all)).toEqual(["runs", "sport", "festivals"]);
});

it("reads and writes the address, and ignores anything odd in it", () => {
  const chosen = { q: "dar", type: "sport" as const, when: "2027-06" };
  expect(findingHref(chosen)).toBe("/public/events?q=dar&type=sport&when=2027-06");
  expect(readFinding({ q: "dar", type: "sport", when: ["2027-06", "x"] })).toEqual(chosen);
  expect(readFinding({ type: "constructor", when: "2027-13" })).toEqual(nothing);
  expect(findingHref(nothing)).toBe("/public/events");
});
