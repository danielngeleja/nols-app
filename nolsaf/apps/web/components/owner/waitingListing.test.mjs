import test from "node:test";
import assert from "node:assert/strict";
import { draftParts, listingPlace, listingRate, reasonsOf, sentOn } from "./waitingListing.ts";

const base = { id: 1, status: "DRAFT" };
test("a place is written once", () => assert.equal(listingPlace({ ...base, ward: "MAKUBURI", city: "DAR-ES-SALAAM", regionName: "Dar es Salaam" }), "Makuburi, Dar es Salaam"));
test("the lowest nightly rate, or the monthly rent", () => {
  assert.deepEqual(listingRate({ ...base, roomsSpec: [{ pricePerNight: 90000 }, { pricePerNight: "60000" }] }), { amount: "TZS 60,000", per: "a night", from: true });
  assert.deepEqual(listingRate({ ...base, rentalMode: "LONG_STAY", basePrice: 5, longStay: { monthlyRent: 800000, currency: "TZS" } }), { amount: "TZS 800,000", per: "a month", from: false });
  assert.equal(listingRate(base), null);
});
test("a part counts only when the wizard would accept it", () => {
  const done = (p) => draftParts({ ...base, ...p }).map((x) => x.done);
  assert.deepEqual(done({}), [false, false, false, false]);
  assert.deepEqual(done({ title: "Flat", district: "Ilala", latitude: null, longitude: null }), [false, false, false, false]);
  assert.deepEqual(done({ title: "Flat", district: "Ilala", latitude: "-6.8", longitude: "39.2", roomsSpec: [{}], services: { tags: ["Pool"] }, photos: ["a", "b", "c"] }), [true, true, true, true]);
  assert.equal(done({ photos: ["a", "b"] })[3], false);
});
test("reasons come as a list, a text list or nothing", () => {
  assert.deepEqual(reasonsOf({ ...base, rejectionReasons: ["Blurry", "Blurry", ""] }), ["Blurry"]);
  assert.deepEqual(reasonsOf({ ...base, rejectionReasons: '["Pin"]' }), ["Pin"]);
  assert.deepEqual(reasonsOf(base), []);
});
test("the sent time is Tanzania's", () => { assert.equal(sentOn("2026-12-30T11:05:00Z"), "30 Dec, 14:05 EAT"); assert.equal(sentOn(null), null); });
