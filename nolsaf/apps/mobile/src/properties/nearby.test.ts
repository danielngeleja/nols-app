import { describe, expect, it } from "vitest";

import { nearbyStops, reachWords } from "./nearby";
import { parsePropertyServices } from "./propertyServices";

const all = ["Public Transport", "Car/Taxi", "Boda", "Walking"];

describe("nearby places", () => {
  it("says how to get there, and never sends anyone on a long walk", () => {
    expect(reachWords(all, 2)).toBe("Walk, boda, bus or taxi");
    expect(reachWords(all, 19.2)).toBe("Boda, bus or taxi");
    expect(reachWords(["Car/Taxi"], 327.8)).toBe("Taxi");
    expect(reachWords(["Walking"], undefined)).toBe("");
    expect(reachWords(undefined, 1)).toBe("");
  });
  it("goes from the nearest on, with unknown distances last", () => {
    const stops = nearbyStops([{ name: "JNIA", type: "Airport", distanceKm: 327.8 }, { name: "Shop", type: "shop" }, { name: "Temeke Hospital", type: "Hospital", ownership: "Public/Government", distanceKm: 3.9 }, { name: "Main road", type: "Main road", distanceKm: 0.3 }]);
    expect(stops.map(({ name, km, kind }) => [name, km, kind])).toEqual([["Main road", "300 m", ""], ["Temeke Hospital", "3.9 km", "Public hospital"], ["JNIA", "327.8 km", "Airport"], ["Shop", "", ""]]);
    expect(stops.map((stop) => stop.far)).toEqual([false, false, true, false]);
    expect(Math.max(...stops.map((stop) => stop.road))).toBeLessThanOrEqual(30);
  });
  it("reads the ways the owner ticked", () => {
    const [place] = parsePropertyServices({ nearbyFacilities: [{ name: "Clinic", distanceKm: "1.6", reachableBy: all }, { name: "Bank", distanceKm: "" }] }).nearbyFacilities;
    expect(place).toMatchObject({ distanceKm: 1.6, reachableBy: all });
    expect(nearbyStops([{ name: "Bank", distanceKm: 0 }])[0].km).toBe("");
  });
});
