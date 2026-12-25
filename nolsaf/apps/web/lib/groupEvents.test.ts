import { describe, expect, it } from "vitest";
import { groupEventOptions, nightsFit, optionOfHref } from "./groupEvents";

const place = (slug: string, more = {}) => ({ slug, country: "TZ", countryName: "Tanzania", region: slug, venue: "Stadium", open: true, days: [], radiusKm: 15, ...more });
const event = (slug: string, startsOn: string | null, endsOn: string | null, places = [place("moshi")]) => ({ slug, name: slug, story: null, officialUrl: null, startsOn, endsOn, expected: null, places });
const today = "2026-12-24";

describe("events a group can choose", () => {
  it("has one choice for each open city, and none that is over, undated or too far ahead", () => {
    const options = groupEventOptions([
      event("run", "2027-02-07", "2027-02-07"), event("cup", "2027-06-19", "2027-07-17", [place("arusha", { days: [{ on: "2027-06-22", label: "Match" }] }), place("nairobi", { open: false }), place("zanzibar")]),
      event("over", "2026-12-01", "2026-12-02"), event("someday", null, null), event("later", "2029-09-08", "2029-09-16"),
    ], today);
    expect(options.map((o) => o.key)).toEqual(["run/moshi", "cup/arusha", "cup/zanzibar"]);
    expect(options.map((o) => o.nights)).toEqual([{ checkIn: "2027-02-06", checkOut: "2027-02-08" }, { checkIn: "2027-06-21", checkOut: "2027-06-23" }, { checkIn: "2027-06-18", checkOut: "2027-06-20" }]);
  });
  it("never offers a night that has passed", () => {
    expect(groupEventOptions([event("now", today, today)], today)[0].nights).toEqual({ checkIn: today, checkOut: "2026-12-25" });
  });
  it("finds the event a guest came from", () => {
    const options = groupEventOptions([event("run", "2027-02-07", "2027-02-07", [place("moshi"), place("arusha")])], today);
    expect(optionOfHref(options, "/public/events/run?city=arusha&by=x")?.city).toBe("arusha");
    expect(optionOfHref(options, "/public/events/run")?.city).toBe("moshi");
    expect(optionOfHref(options, "/public/events/other?city=moshi")).toBeNull();
    expect(optionOfHref(options, null)).toBeNull();
  });
  it("keeps nights that touch the event", () => {
    const [run] = groupEventOptions([event("run", "2027-02-07", "2027-02-07")], today);
    expect(nightsFit({ checkIn: "2027-02-04", checkOut: "2027-02-08" }, run)).toBe(true);
    expect(nightsFit({ checkIn: "2027-03-04", checkOut: "2027-03-08" }, run)).toBe(false);
    expect(nightsFit({ checkIn: "", checkOut: "" }, run)).toBe(false);
  });
});
