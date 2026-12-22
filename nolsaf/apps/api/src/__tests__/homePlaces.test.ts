import { describe, expect, it } from "vitest";
import { homePlaces } from "../lib/homePlaces.js";

const group = (regionName: string | null, count: number) => ({ regionName, _count: { _all: count } });
const price = (regionName: string | null, basePrice: unknown) => ({ regionName, _min: { basePrice } });

describe("home places", () => {
  it("joins the spellings of one region, biggest first, with the lowest price", () => {
    const places = homePlaces(
      [group("PWANI", 1), group("Dar es Salaam", 4), group("DODOMA", 9), group("DAR-ES-SALAAM", 30)],
      [price("DAR-ES-SALAAM", "40000"), price("Dar es Salaam", 25000), price("DODOMA", 50000)],
    );
    expect(places.map(({ name, region, stays, from }) => [name, region, stays, from])).toEqual([
      ["Dar es Salaam", "dar-es-salaam", 34, 25000],
      ["Dodoma", "dodoma", 9, 50000],
      ["Pwani", "pwani", 1, null],
    ]);
    expect(places[0].rows).toEqual(["Dar es Salaam", "DAR-ES-SALAAM"]);
  });

  it("leaves out stays without a region and never shows a zero price", () => {
    expect(homePlaces([group(null, 3), group("  ", 2), group("ARUSHA", 1)], [price("ARUSHA", 0), price("MWANZA", 10)]))
      .toEqual([{ name: "Arusha", region: "arusha", stays: 1, from: null, rows: ["ARUSHA"] }]);
  });
});
