import { describe, expect, it } from "vitest";
import { partnerNextSteps } from "../lib/salesEventPartner.js";

const city = (slug: string, ready: number, wanted = 20, coming = 0) => ({ slug, region: slug, venue: null, wanted, ready, coming });
const place = (free: number | null) => ({ title: "Meru View", region: "arusha", city: "arusha", km: 2, approximate: false, free, rooms: 8 });
const base = { ended: false, bookable: true, opened: 5, viewed: 0, booked: 0, cities: [city("arusha", 20)], mine: [] };
const kinds = (more: object) => partnerNextSteps({ ...base, ...more }).map((s) => s.kind);

describe("what a partner should do next", () => {
  it("shares first, and says nothing when all is well or over", () => {
    expect(kinds({ opened: 0 })).toEqual(["SHARE"]); expect(kinds({})).toEqual([]); expect(kinds({ opened: 0, ended: true })).toEqual([]);
  });
  it("asks for rooms only when guests could book them", () => {
    expect(kinds({ mine: [place(0), place(3)] })).toEqual(["ROOMS"]); expect(kinds({ mine: [place(null)] })).toEqual([]); expect(kinds({ mine: [place(0)], bookable: false })).toEqual([]);
  });
  it("sends the partner to the city furthest from its goal, counting places on their way", () => {
    expect(partnerNextSteps({ ...base, cities: [city("dar", 10), city("arusha", 2, 20, 4), city("moshi", 0, 5, 5)] })).toEqual([{ kind: "OWNERS", count: 14, city: "arusha", region: "arusha" }]);
  });
  it("reminds only guests who looked and never booked, and never lists more than three", () => {
    expect(kinds({ viewed: 4 })).toEqual(["REMIND"]); expect(kinds({ viewed: 4, booked: 1 })).toEqual([]);
    expect(kinds({ opened: 0, viewed: 4, mine: [place(0)], cities: [city("arusha", 1)] })).toHaveLength(3);
  });
});
