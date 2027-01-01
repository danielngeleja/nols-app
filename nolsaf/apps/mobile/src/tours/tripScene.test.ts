import { describe, expect, it } from "vitest";
import { tripScene } from "./tripScene";

describe("the scene of a trip", () => {
  it("follows where it goes, then its name and kind", () => {
    expect(tripScene({ destination: "Serengeti, Arusha City", title: "x" })).toBe("savannah");
    expect(tripScene({ destination: "Moshi", title: "Kilimanjaro climb" })).toBe("mountain");
    expect(tripScene({ destination: "Dar es Salaam", title: "Classic Move" })).toBe("city");
    expect(tripScene({ destination: "Zanzibar" })).toBe("sea");
    expect(tripScene({ title: "Approved tour package" })).toBe("hills");
  });
});
