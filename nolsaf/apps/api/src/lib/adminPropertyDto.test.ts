import { describe, expect, it } from "vitest";
import { toAdminPropertyDTO } from "./adminPropertyDto.js";

describe("toAdminPropertyDTO", () => {
  it("passes on how the home is let and which room each photo shows", () => {
    const photoAreas = { "https://x.test/a.jpg": "KITCHEN" };
    expect(toAdminPropertyDTO({ rentalMode: "LONG_STAY", photos: Object.keys(photoAreas), photoAreas })).toMatchObject({ rentalMode: "LONG_STAY", photoAreas });
  });
  it("says null, not nothing, when the owner named no rooms", () => {
    expect(toAdminPropertyDTO({ photos: ["https://x.test/a.jpg"], photoAreas: null }).photoAreas).toBeNull();
  });
});
