import { expect, it } from "vitest";
import { approvedPackageCatalog, matchingPackages, packagePrice } from "./operatorPackageCatalog";
it("uses only the explicit approved catalogue and preserves the server keys", () => {
  expect(approvedPackageCatalog({ packageItems: [{ name: "Draft" }] })).toBeNull();
  expect(approvedPackageCatalog(undefined)).toBeNull();
  const approved = [{ key: "approved-package", item: { name: "Approved safari", itinerary: [{ day: 1, description: "Full itinerary" }] } }];
  expect(approvedPackageCatalog(approved)).toEqual(approved); expect(approvedPackageCatalog([])).toEqual([]);
});
it("does not turn incomplete or ambiguous API data into an empty or duplicate catalogue", () => { expect(approvedPackageCatalog([{}])).toBeNull(); expect(approvedPackageCatalog([{ key: "same", item: {} }, { key: "same", item: {} }])).toBeNull(); });
it("formats real amounts and currencies without inventing a price or default currency", () => { expect(packagePrice({ currency: "USD", pricePerPerson: "4500" })).toBe("USD 4,500"); expect(packagePrice({ currency: "TZS", pricePerPerson: 0 })).toBe("TZS 0"); for (const item of [{ pricePerPerson: 4500 }, { currency: "USD" }, { currency: "USD", pricePerPerson: "NaN" }]) expect(packagePrice(item)).toBe("Price unavailable"); });
it("searches the real package fields and combines search with category selection", () => { const rows = [{ key: "a", item: { name: "Serengeti Essential", destination: "Serengeti", category: "Wildlife" } }, { key: "b", item: { name: "Coast", destination: "Zanzibar", category: "Beach" } }]; expect(matchingPackages(rows, "SERENGETI", null)).toEqual([rows[0]]); expect(matchingPackages(rows, "", "Beach")).toEqual([rows[1]]); expect(matchingPackages(rows, "Serengeti", "Beach")).toEqual([]); });
