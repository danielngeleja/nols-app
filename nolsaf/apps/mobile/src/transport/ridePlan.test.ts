import { describe, expect, it } from "vitest";

import { calculateFarePreview } from "./fare";
import { arrivalDays, arrivalTimes, eatDay, eatMoment, meetSpots, openTimeAt, outOfReach, placesInReach, RIDE_STOPS, stopAt } from "./ridePlan";
import { PICKUP_POINTS } from "./tanzaniaLocations";

const dar = { latitude: -6.7924, longitude: 39.2083 };
const at = (iso: string) => Date.parse(iso);

describe("the ride slide", () => {
  it("finds the stop under the finger and stays on the line", () => {
    expect([-20, 0, 59, 60, 359, 900].map((x) => stopAt(x, 360))).toEqual([0, 0, 0, 1, 5, 5]);
    expect(stopAt(40, 0)).toBe(0);
    expect(RIDE_STOPS[0].type).toBeNull();
  });
});

describe("the time in Tanzania", () => {
  it("does not follow the phone's own time", () => {
    expect(eatDay(at("2026-12-27T21:30:00Z"))).toBe("2026-12-28");
    expect(eatMoment("2026-12-28", "14:30")?.toISOString()).toBe("2026-12-28T11:30:00.000Z");
    expect(eatMoment("2026-12-28", "")).toBeNull();
    expect(eatMoment("", "14:30")).toBeNull();
  });

  it("offers no day or time that is gone", () => {
    expect(arrivalDays("2026-12-20", "", "2026-12-27", 3)).toEqual(["2026-12-27", "2026-12-28", "2026-12-29"]);
    expect(arrivalDays("2027-01-04", "2027-01-20", "2026-12-27", 2)).toEqual(["2027-01-04", "2027-01-05", "2027-01-20"]);
    const today = arrivalTimes("2026-12-27", at("2026-12-27T11:10:00Z"));
    expect(today[0]).toBe("15:00");
    expect(arrivalTimes("2026-12-28", at("2026-12-27T11:10:00Z"))).toHaveLength(48);
    expect(arrivalTimes("2026-12-27", at("2026-12-27T20:45:00Z"))).toEqual([]);
    expect(today[openTimeAt(today, "18:00")]).toBe("18:00");
    expect(openTimeAt([], "")).toBe(0);
  });

  it("charges the busy hour by Tanzania's clock, as the server does", () => {
    const from = { latitude: -6.87, longitude: 39.2 };
    // Monday 08:00 EAT, then Monday 12:00 EAT.
    expect(calculateFarePreview(from, dar, "CAR", "TZS", new Date("2026-12-28T05:00:00Z")).surgeMultiplier).toBe(1.2);
    expect(calculateFarePreview(from, dar, "CAR", "TZS", new Date("2026-12-28T09:00:00Z")).surgeMultiplier).toBe(1);
  });
});

describe("where a ride starts", () => {
  it("offers only places a ride can reach, nearest first", () => {
    const near = placesInReach(PICKUP_POINTS, dar);
    expect(near.some((point) => point.id === "JRO")).toBe(false);
    expect(near.some((point) => point.iataCode === "DAR")).toBe(true);
    expect(near.map((point) => point.distanceKm)).toEqual([...near.map((point) => point.distanceKm)].sort((a, b) => a - b));
    expect(placesInReach(PICKUP_POINTS, null)).toHaveLength(PICKUP_POINTS.length);
    expect(outOfReach({ latitude: -3.4, longitude: 37 }, dar)).toBe(true);
    expect(outOfReach(null, dar)).toBe(false);
  });

  it("offers no car across the sea", () => {
    const stoneTown = { latitude: -6.1639, longitude: 39.1899 };
    const names = placesInReach(PICKUP_POINTS, stoneTown).map((point) => point.id);
    expect(names).toContain("ZNZ");
    expect(names).toContain("FERRY_STONETOWN");
    expect(names).not.toContain("JNIA");
    expect(names).not.toContain("PMA");
    expect(placesInReach(PICKUP_POINTS, dar).map((point) => point.id)).not.toContain("ZNZ");
  });

  it("names a terminal only at the airport that has them", () => {
    expect(meetSpots({ category: "airport", iataCode: "DAR" })[0]).toBe("Terminal 3 exit");
    expect(meetSpots({ category: "airport", iataCode: "MWZ" }).join()).not.toMatch(/Terminal/);
    expect(meetSpots({ category: "bus_terminal" })[0]).toBe("Main gate");
  });
});
