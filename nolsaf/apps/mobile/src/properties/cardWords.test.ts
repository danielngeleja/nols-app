import { describe, expect, it } from "vitest";
import { cardKind, cardPlace, stayNote } from "./cardWords";

describe("stay card words", () => {
  it("says ward, district and region on one line, once each", () => {
    const place = (parts: Partial<Parameters<typeof cardPlace>[0]>) => cardPlace({ ward: null, district: null, city: null, regionName: null, location: "", country: "Tanzania", ...parts });
    expect(place({ ward: "MABIBO", district: "UBUNGO", city: "DAR ES SALAAM", regionName: "DAR-ES-SALAAM" })).toBe("Mabibo, Ubungo, Dar es Salaam");
    expect(place({ district: "DODOMA", regionName: "Dodoma" })).toBe("Dodoma");
    expect(place({ location: "MAKUTOPORA, Dodoma" })).toBe("Makutopora, Dodoma");
    expect(place({})).toBe("Tanzania");
  });

  it("says the bedrooms, or what the place is", () => {
    expect(cardKind({ type: "APARTMENT", bedroomSizes: [2, 3] })).toBe("2 and 3 bedrooms");
    expect(cardKind({ type: "HOTEL", bedroomSizes: null, matchedBedrooms: 3 })).toBe("3 bedrooms");
    expect(cardKind({ type: "HOTEL", bedroomSizes: [1] })).toBe("Hotel rooms");
    expect(cardKind({ type: "Guest House", bedroomSizes: null })).toBe("Guest house rooms");
    expect(cardKind({ type: "VILLA", bedroomSizes: null })).toBe("Villa");
    expect(cardKind({ type: "OTHER", bedroomSizes: null })).toBe("Rooms");
  });

  it("counts what is free, and stays silent when it does not know", () => {
    expect(stayNote(null, 4, 3)).toBeNull();
    expect(stayNote(0, 4, 3)).toEqual({ words: "Full on your dates", free: false });
    expect(stayNote(1, 4, 3)?.words).toBe("Last one, 3 nights");
    expect(stayNote(1, 1, 1)?.words).toBe("Free for 1 night");
    expect(stayNote(2, 4, 3)?.words).toBe("2 free, 3 nights");
  });
});
