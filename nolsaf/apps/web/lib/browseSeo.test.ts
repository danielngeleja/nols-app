import { describe, expect, it } from "vitest";
import { browsePath, browseSeo, regionName } from "./browseSeo";

describe("browse page titles", () => {
  it("gives stays, monthly homes and venues their own words and address", () => {
    const views = [browseSeo({}), browseSeo({ rental: "long-stay" }), browseSeo({ rental: "events" })];
    expect(views.map((view) => view.title)).toEqual([
      "NoLSAF | Places to Stay in Tanzania",
      "NoLSAF | Homes for Rent by the Month",
      "NoLSAF | Wedding & Event Venues in Tanzania",
    ]);
    expect(views.map((view) => view.path)).toEqual(["/public/properties", "/public/properties?rental=long-stay", "/public/properties?rental=events"]);
    expect(new Set(views.map((view) => view.description)).size).toBe(3);
  });

  it("names the region and the kind of stay", () => {
    expect(browseSeo({ region: "dar-es-salaam", types: "APARTMENT" })).toMatchObject({
      title: "NoLSAF | Apartments in Dar es Salaam",
      heading: "Apartments in Dar es Salaam",
      path: "/public/properties?region=dar-es-salaam&types=APARTMENT",
    });
    expect(regionName("DAR-ES-SALAAM")).toBe("Dar es Salaam");
    expect(regionName("PEMBA KUSINI")).toBe("Pemba Kusini");
  });

  it("gives furnished, semi-furnished and unfurnished homes their own address, for long stays only", () => {
    expect(browseSeo({ rental: "long-stay", types: "APARTMENT", furnishing: "SEMI", region: "arusha" })).toMatchObject({
      title: "NoLSAF | Semi-furnished Apartments for Rent by the Month, Arusha",
      heading: "Semi-furnished apartments to rent by the month in Arusha",
      path: "/public/properties?rental=long-stay&region=arusha&types=APARTMENT&furnishing=SEMI",
    });
    expect(browseSeo({ furnishing: "FURNISHED" }).path).toBe("/public/properties");
    expect(browseSeo({ rental: "long-stay", furnishing: "HALF" }).path).toBe("/public/properties?rental=long-stay");
  });

  it("points every other filter back to one address", () => {
    expect(browseSeo({ region: "arusha", minPrice: "50000", page: "3", sort: "price_asc", types: "HOTEL,LODGE" }).path).toBe("/public/properties?region=arusha");
  });

  it("never repeats what a visitor typed in the title, and keeps searches out of Google", () => {
    const seo = browseSeo({ q: "<script>cheap", region: "nowhere", types: "CASTLE" });
    expect(seo).toMatchObject({ title: "NoLSAF | Places to Stay in Tanzania", path: "/public/properties", search: true });
  });

  it("says how many there are only when it is worth saying", () => {
    expect(browseSeo({ region: "dar-es-salaam" }, 34).description).toMatch(/^Choose from 34 places to stay in Dar es Salaam\./);
    expect(browseSeo({ region: "arusha" }, 2).description).toMatch(/^Find places to stay in Arusha\./);
  });

  it("keeps titles short, with the brand once, and out of the word everyone else uses", () => {
    for (const kind of [undefined, "long-stay", "events"]) for (const region of [undefined, "arusha", "dar-es-salaam"]) for (const types of [undefined, "GUEST_HOUSE"]) {
      const { title, description } = browseSeo({ rental: kind, region, types }, 120);
      expect(title.length, title).toBeLessThanOrEqual(60);
      expect(description.length, description).toBeLessThanOrEqual(160);
      expect(title).toMatch(/^NoLSAF \| (?!.*NoLSAF)/);
      expect(`${title}${description}`).not.toMatch(/verif|—/i);
    }
    expect(browsePath({ kind: "events", region: "Arusha" })).toBe("/public/properties?rental=events");
  });
});
