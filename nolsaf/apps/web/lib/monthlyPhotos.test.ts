import { describe, expect, it } from "vitest";
import { missingAreas, offered, tenantGallery } from "./monthlyPhotos";

describe("photos of a monthly home", () => {
  const album = [{ url: "bed", area: "BEDROOM" as const }, { url: "new", area: "KITCHEN" as const }];
  it("says what a tenant cannot see yet", () => {
    expect(missingAreas(album)).toEqual(["BATHROOM"]);
    expect(missingAreas([])).toHaveLength(3);
  });
  it("offers listing photos once, named ones first", () => {
    expect(offered([{ url: "bed", area: "BEDROOM" }, { url: "x", area: null }, { url: "x", area: null }, { url: "bath", area: "BATHROOM" }], album).map((p) => p.url)).toEqual(["bath", "x"]);
  });
  it("opens on this home and hides the other homes", () => {
    const gallery = tenantGallery(["front", "bed", "studio", "theirs"], [{ roomCode: "A", photos: album }, { roomCode: "B", photos: [{ url: "studio", area: "BEDROOM" }] }], "A", ["theirs"]);
    expect(gallery.images).toEqual(["bed", "new", "front"]);
    expect(gallery.areas).toEqual({ bed: "BEDROOM", new: "KITCHEN" });
  });
  it("keeps the listing's gallery when a home has no photos of its own", () => {
    expect(tenantGallery(["front"], null, "A")).toEqual({ images: ["front"], areas: null });
  });
});
