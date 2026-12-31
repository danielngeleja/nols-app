import { describe, expect, it } from "vitest";
import { howFar } from "./programmes";

describe("howFar", () => {
  it("is in a city, beside a building, and some km from either", () => {
    expect(howFar({ km: 0, venue: "Dar es salaam", region: "Dar es Salaam" })).toBe("In Dar es salaam");
    expect(howFar({ km: 0.2, venue: null, region: "Dodoma" })).toBe("In Dodoma");
    expect(howFar({ km: 0.2, venue: "Jamhuri Stadium", region: "Dodoma" })).toBe("Beside Jamhuri Stadium");
    expect(howFar({ km: 1.8, venue: "Jamhuri Stadium", region: "Dodoma" })).toBe("1.8 km from Jamhuri Stadium");
  });
});
