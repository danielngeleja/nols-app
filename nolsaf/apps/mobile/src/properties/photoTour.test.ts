import { describe, expect, it } from "vitest";
import { buildLongStayPhotoTourSections, buildPhotoTourSections } from "./photoTour";

describe("buildPhotoTourSections", () => {
  it("keeps an unclassified listing as one photo tour section", () => {
    expect(buildPhotoTourSections(["cover", "lobby"], [])).toEqual([
      { title: "Photos", imageIndexes: [0, 1] }
    ]);
  });

  it("groups known room photos without requiring labels for every image", () => {
    expect(buildPhotoTourSections(["cover", "lobby", "suite-1", "suite-2", "twin"], [
      { roomType: "Suite", roomImages: ["suite-1", "suite-2"] },
      { roomType: "Twin", roomImages: ["twin"] }
    ])).toEqual([
      { title: "Property photos", imageIndexes: [0, 1] },
      { title: "Suite", imageIndexes: [2, 3] },
      { title: "Twin", imageIndexes: [4] }
    ]);
  });

  it("shows duplicate and unlabeled room references only once", () => {
    expect(buildPhotoTourSections(["cover", "room-a", "room-b"], [
      { roomImages: ["room-a", "room-a", "missing"] },
      { roomImages: ["room-b", "room-a"] }
    ])).toEqual([
      { title: "Property photos", imageIndexes: [0] },
      { title: "Rooms", imageIndexes: [1, 2] }
    ]);
  });
});

describe("buildLongStayPhotoTourSections", () => {
  it("uses owner areas in home tour order and preserves the order within each area", () => {
    expect(buildLongStayPhotoTourSections(
      ["bath", "kitchen-b", "outside", "kitchen-a", "bed", "unlabelled"],
      [{ roomType: "Entire apartment", roomImages: ["bed", "bath"] }],
      { bath: "BATHROOM", "kitchen-b": "KITCHEN", outside: "OUTSIDE", "kitchen-a": "KITCHEN", bed: "BEDROOM" }
    )).toEqual([
      { title: "Kitchen", imageIndexes: [1, 3] },
      { title: "Bedrooms", imageIndexes: [4] },
      { title: "Bathrooms", imageIndexes: [0] },
      { title: "Outside", imageIndexes: [2] },
      { title: "Home overview", imageIndexes: [5] }
    ]);
  });

  it("groups explicitly named legacy bedrooms without guessing the area of other photos", () => {
    expect(buildLongStayPhotoTourSections(
      ["cover", "room"],
      [{ roomType: "Bedroom 1", roomImages: ["room"] }],
      { cover: "UNKNOWN", deleted: "BATHROOM" }
    )).toEqual([
      { title: "Bedrooms", imageIndexes: [1] },
      { title: "Home overview", imageIndexes: [0] }
    ]);
  });

  it("replaces legacy apartment tabs with meaningful general categories", () => {
    expect(buildLongStayPhotoTourSections(
      ["cover", "room"],
      [{ bookingMode: "ENTIRE_UNIT", roomType: "Apartment", roomImages: ["room"] }],
      null
    )).toEqual([
      { title: "Home overview", imageIndexes: [0] },
      { title: "Inside the home", imageIndexes: [1] }
    ]);
  });

  it("uses named kitchen photos and prefers a conflicting owner area label", () => {
    expect(buildLongStayPhotoTourSections(
      ["cover", "stove", "living"],
      [{ name: "Kitchenette", roomImages: ["stove", "living"] }],
      { living: "LIVING" }
    )).toEqual([
      { title: "Kitchen", imageIndexes: [1] },
      { title: "Living room", imageIndexes: [2] },
      { title: "Home overview", imageIndexes: [0] }
    ]);
  });
});
