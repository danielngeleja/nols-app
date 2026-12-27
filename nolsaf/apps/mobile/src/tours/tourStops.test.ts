import { describe, expect, it } from "vitest";
import { roadTurn, stopName, stopWords, tourStops } from "./tourStops";

describe("the places on a tour's line", () => {
  it("reads like a place, not like a form", () => {
    expect(stopName("SERENGETI NATIONAL PARK / MARA")).toBe("Serengeti");
    expect(stopName("Ngorongoro Conservation Area and Manyara")).toBe("Ngorongoro");
    expect(stopName("Dar es Salaam")).toBe("Dar es Salaam");
    expect(stopName("Mto wa Mbu, Arusha")).toBe("Mto wa Mbu");
    expect(stopName("DAR ES SALAAM CITY")).toBe("Dar es Salaam");
    expect(stopName(" ")).toBe("");
  });

  it("bends the road down without a jump", () => {
    const { full, inputRange, x, y } = roadTurn(200, 14, 20);
    expect(inputRange.every((at, i) => i === 0 || at > inputRange[i - 1])).toBe(true);
    expect([x[1], y[1]]).toEqual([200, 0]);
    expect([x.at(-1), y.at(-1)]).toEqual([214, 34]);
    expect(inputRange.at(-1)).toBe(full);
  });

  it("shows each place once with its cheapest tour", () => {
    const tour = (destination: string, price: number | null, days: number | null = 3) => ({ destination, price, days, currency: "USD" });
    const stops = tourStops([tour("Tarangire", null), tour("Serengeti National Park", 900), tour("SERENGETI", 450, 2), tour("", 10), tour("Ngorongoro", 600), tour("Ruaha", 700)]);
    expect(stops.map((stop) => [stop.name, stop.price])).toEqual([["Serengeti", 450], ["Ngorongoro", 600], ["Ruaha", 700]]);
    expect(stopWords(stops[0])).toEqual({ days: "2 days", price: "USD 450" });
    expect(stopWords({ name: "Ruaha", days: 1, price: null, currency: "USD" })).toEqual({ days: "1 day", price: "" });
    expect(tourStops([tour("Tarangire", null), tour("Ruaha", null)])).toHaveLength(2);
  });
});
