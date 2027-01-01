import { describe, expect, it } from "vitest";
import { buildPlaces, litName, matchPlaces, placeNote } from "./places";

const places = buildPlaces(
  [{ city: "Arusha", count: 3, sample: null }, { city: "Dar es Salaam", count: 12, sample: null }, { city: "Lindi", count: 0, sample: null }, { city: "Kilimanjaro", count: 2, sample: null }],
  [{ slug: "s", name: "Serengeti National Park", country: "Tanzania", stays: 4, image: "s.jpg" }, { slug: "k", name: "Kilimanjaro National Park", country: "Tanzania", stays: 1, image: null }],
  [{ stops: [{ name: "Serengeti" }, { name: "Ngorongoro" }], cardPhotos: ["g.jpg"] }, { stops: [{ name: "Serengeti" }, { name: "Kilimanjaro" }], cardPhotos: ["h.jpg"] }]
);

describe("places to browse", () => {
  it("joins stays and tours of one place, fullest first, and leaves out empty ones", () => {
    expect(places.map((p) => [p.name, p.stays, p.guides])).toEqual([["Dar es Salaam", 12, 0], ["Serengeti National Park", 4, 2], ["Arusha", 3, 0], ["Kilimanjaro", 2, 0], ["Kilimanjaro National Park", 1, 1], ["Ngorongoro", 0, 1]]);
    expect(places[1].image).toBe("s.jpg");
    expect(places[4].image).toBe("h.jpg");
  });
  it("finds a place from its first letters or from a later word", () => {
    expect(matchPlaces(places, "ser").map((p) => p.name)).toEqual(["Serengeti National Park"]);
    expect(matchPlaces(places, "sal").map((p) => p.name)).toEqual(["Dar es Salaam"]);
    expect(matchPlaces(places, " ")).toEqual([]);
  });
  it("says what is there and marks the letters typed", () => {
    expect(placeNote({ stays: 1, guides: 2 })).toBe("1 stay · 2 tour operators");
    expect(litName("Arusha", "aru")).toEqual(["", "Aru", "sha"]);
    expect(litName("Arusha", "x")).toEqual(["Arusha", "", ""]);
  });
});
