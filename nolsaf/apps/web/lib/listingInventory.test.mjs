import assert from "node:assert/strict";
import test from "node:test";
import { aggregateBedroomBeds, bedsRequired, countPropertyBedrooms, declaredGuestCapacity, firstIncompleteBedroomIndex, furnishingGap, hasCompleteBedrooms, leaseListingCapacity, leaseUnitCapacity, isLongStaySuppliedFurnishing, monthlyRoomInventory, sleepingCapacity, suppliedItemsOf } from "./listingInventory.ts";

test("one villa is one bookable unit with three bedrooms", () => {
  const bedrooms = [
    { name: "Bedroom 1", beds: { twin: 0, full: 0, queen: 0, king: 1 }, sleeps: 1 },
    { name: "Bedroom 2", beds: { twin: 0, full: 0, queen: 1, king: 0 }, sleeps: 2 },
    { name: "Bedroom 3", beds: { twin: 2, full: 0, queen: 0, king: 0 }, sleeps: 2 },
  ];
  const beds = aggregateBedroomBeds(bedrooms);
  assert.equal(countPropertyBedrooms([{ bookingMode: "ENTIRE_UNIT", roomsCount: 1, bedrooms }]), 3);
  assert.equal(beds.twin + beds.queen + beds.king, 4);
  assert.equal(sleepingCapacity(beds), 6);
  assert.equal(declaredGuestCapacity(bedrooms), 5);
});

test("monthly homes without supplied beds still declare bedroom capacity", () => {
  const bedrooms = [{ name: "Bedroom 1", beds: { twin: 0, full: 0, queen: 0, king: 0 }, sleeps: 2 }];
  assert.equal(bedsRequired("FURNISHED"), true);
  assert.equal(bedsRequired("SEMI"), false);
  assert.equal(bedsRequired("UNFURNISHED"), false);
  assert.equal(hasCompleteBedrooms(bedrooms), false);
  assert.equal(hasCompleteBedrooms(bedrooms, false), true);
  assert.equal(isLongStaySuppliedFurnishing("Freestanding wardrobe"), true);
  assert.equal(isLongStaySuppliedFurnishing("Built-in wardrobes"), false);
  bedrooms[0].sleeps = 0;
  assert.equal(hasCompleteBedrooms(bedrooms, false), false);
});

test("monthly occupancy follows declared space per layout", () => {
  const apartment = { bookingMode: "ENTIRE_UNIT", roomsCount: 5, bedrooms: [{ sleeps: 2 }, { sleeps: 2 }] };
  const room = { bookingMode: "ROOM", maxGuestsPerUnit: 2 };
  const olderLayout = { bookingMode: "ENTIRE_UNIT", bedrooms: [{ sleeps: 2 }, {}] };
  assert.equal(leaseUnitCapacity(apartment), 4);
  assert.equal(leaseUnitCapacity(room), 2);
  assert.equal(leaseListingCapacity([apartment, room]), 4);
  assert.equal(leaseUnitCapacity(olderLayout), null);
  assert.equal(leaseListingCapacity([apartment, olderLayout]), null);
});

test("unfurnished inventory retains layout and fixed features while omitting supplied items", () => {
  const beds = { twin: 0, full: 0, queen: 1, king: 0 };
  const room = {
    beds,
    bedrooms: [{ name: "Main bedroom", beds, sleeps: 2, wardrobe: true, tenantBrings: ["BED"] }],
    tenantBrings: ["SEATING"],
    otherAmenities: ["Beds and mattresses", "Dining area", "Dining table", "Curtains", "Curtain rails", "Microwave", "Sink and worktop"],
    amenities: ["Built-in wardrobes", "TV", "Own LUKU meter"],
  };

  // What the server receives: semi-furnished answers do not follow a home that becomes unfurnished.
  const unfurnished = JSON.parse(JSON.stringify(monthlyRoomInventory(room, true)));
  assert.equal("tenantBrings" in unfurnished, false);
  assert.deepEqual(unfurnished.beds, { twin: 0, full: 0, queen: 0, king: 0 });
  assert.deepEqual(unfurnished.bedrooms, [{ name: "Main bedroom", beds: unfurnished.beds, sleeps: 2 }]);
  assert.deepEqual(unfurnished.otherAmenities, ["Dining area", "Curtain rails", "Sink and worktop"]);
  assert.deepEqual(unfurnished.amenities, ["Built-in wardrobes", "Own LUKU meter"]);

  const furnished = monthlyRoomInventory(room, false);
  assert.deepEqual(furnished.beds, beds);
  assert.deepEqual(furnished.otherAmenities, room.otherAmenities.slice(1));
  assert.equal(room.bedrooms[0].beds.queen, 1);
});

test("long-stay bathrooms keep fixtures and move legacy water heaters to fixed fittings", () => {
  const room = {
    beds: { twin: 0, full: 0, queen: 0, king: 0 },
    bathItems: ["Shower", "Bathtub", "Toilet", "Sink", "Mirror", "Water Heater", "Towel", "Bath Mat", "Free toiletries", "Bathrobe"],
    otherAmenities: ["Air conditioning", "Water Heater", "Water heater"],
    amenities: ["Water heater", "Burglar bars"],
    towelColor: "White",
  };
  const fixtures = ["Shower", "Bathtub", "Toilet", "Sink", "Fitted mirror"];
  const unfurnished = monthlyRoomInventory(room, true);
  assert.deepEqual(unfurnished.bathItems, fixtures);
  assert.deepEqual(unfurnished.otherAmenities, ["Air conditioning", "Water heater"]);
  assert.deepEqual(unfurnished.amenities, ["Burglar bars"]);
  assert.equal(unfurnished.towelColor, "");
  assert.deepEqual(monthlyRoomInventory(room, false).bathItems, [...fixtures, "Towel", "Bath Mat"]);

  const legacy = monthlyRoomInventory({ beds: room.beds, bathItems: ["Water Heater"] }, true);
  assert.deepEqual(legacy.bathItems, []);
  assert.deepEqual(legacy.otherAmenities, ["Water heater"]);
  assert.ok(room.bathItems.includes("Water Heater"));
});

test("hotel room inventory still counts each room as a bedroom", () => {
  assert.equal(countPropertyBedrooms([{ bookingMode: "ROOM", roomsCount: 5 }]), 5);
});

test("whole-unit bedrooms need a name, bed, and declared guest capacity", () => {
  const bedrooms = [
    { name: "Bedroom 1", beds: { twin: 0, full: 0, queen: 1, king: 0 }, sleeps: 1 },
    { name: "Bedroom 2", beds: { twin: 0, full: 0, queen: 0, king: 0 }, sleeps: 0 },
  ];
  assert.equal(firstIncompleteBedroomIndex(bedrooms), 1);
  assert.equal(hasCompleteBedrooms(bedrooms), false);
  bedrooms[1].beds.twin = 2;
  assert.equal(hasCompleteBedrooms(bedrooms), false);
  bedrooms[1].sleeps = 1;
  assert.equal(hasCompleteBedrooms(bedrooms), true);
  bedrooms[1].name = "";
  assert.equal(hasCompleteBedrooms(bedrooms), false);
  assert.equal(hasCompleteBedrooms([]), false);
});

test("the furnishing label asks for the same items as the API, and the lease list names them", () => {
  const home = (...otherAmenities) => ({ bookingMode: "ENTIRE_UNIT", bedrooms: [{ beds: { queen: 1 } }, { beds: { twin: 2 } }], otherAmenities });
  assert.match(furnishingGap(home(), "FURNISHED").needs, /sofa set or chairs/);
  assert.equal(furnishingGap(home("Sofa set", "Private kitchen"), "FURNISHED").needs, "a stove or oven");
  assert.equal(furnishingGap(home("3 seater sofa", "Kitchenette", "Gas cooker"), "FURNISHED"), null);
  assert.equal(furnishingGap({ bookingMode: "ROOM", beds: { queen: 1 } }, "FURNISHED"), null);
  assert.ok(furnishingGap({ bookingMode: "ROOM", beds: {} }, "SEMI"));
  assert.equal(furnishingGap(home(), "UNFURNISHED"), null);
  assert.deepEqual(suppliedItemsOf(home("Sofa set", "Balcony", "Stove")), ["1 queen bed", "2 twin beds", "Sofa set", "Stove"]);
});
