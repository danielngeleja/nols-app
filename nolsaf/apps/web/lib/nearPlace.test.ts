import { describe, expect, it } from "vitest";
import { bedrooms, driveNearUrl, nearUrl, sizeWords, stayNearHref, type NearAsk } from "./nearPlace";

const ask: NearAsk = { place: { name: "Mbagala", area: "Dar es Salaam", kind: "area", at: [39.26412, -6.90138] }, per: "month", size: "2" };
const trip = { checkIn: "2027-02-01", checkOut: "2027-02-03", guests: 0 };

describe("stays near a place", () => {
  it("asks for a point, the way of paying and the size", () => {
    expect(nearUrl(ask, trip)).toBe("/api/public/near/stays?lat=-6.9014&lng=39.2641&stay=month&bedrooms=2");
    expect(nearUrl({ ...ask, per: "night", size: "" }, trip)).toContain("stay=night&checkIn=2027-02-01&checkOut=2027-02-03");
    expect(driveNearUrl("home-1", ask.place)).toBe("/api/public/near/stays/home-1/drive?lat=-6.9014&lng=39.2641");
  });
  it("opens a home on its monthly page when it was asked for by the month", () => {
    expect(stayNearHref("home-1", "month")).toBe("/public/properties/home-1?rental=long-stay");
    expect(stayNearHref("home-1", "night")).toBe("/public/properties/home-1");
  });
  it("says the bedrooms and the way of paying in words", () => {
    expect(["1", "2", "3"].map(bedrooms)).toEqual(["1 bedroom", "2 bedrooms", "3 or more bedrooms"]);
    expect(sizeWords({ ...ask, size: "" })).toBe("By the month");
  });
});
