import assert from "node:assert/strict";
import test from "node:test";
import { homeFeatures } from "./homeFeatures.ts";

const base = { fixed: ["Kitchenette", "CCTV", "Near shops", "Water heater", "Running water"], bathroom: ["Shower"] };
const flat = (list) => list.flatMap(({ items }) => items).sort();

test("what every home has is said once, and nothing is lost", () => {
  const { shared, own } = homeFeatures([base, { fixed: [...base.fixed, "Balcony"], bathroom: ["Shower", "Bathtub"] }]);
  assert.deepEqual(flat(shared), ["CCTV", "Kitchenette", "Near shops", "Running water", "Shower", "Water heater"]);
  assert.deepEqual(own, [[], [{ group: "Rooms and spaces", items: ["Balcony"] }, { group: "Bathroom", items: ["Bathtub"] }]]);
});

test("one home keeps its whole list, sorted by purpose, with unknown items under Other", () => {
  const { shared, own } = homeFeatures([{ fixed: [...base.fixed, "Hand-carved mask", "Gas cooker"], bathroom: ["Sink"] }]);
  assert.deepEqual(shared, []);
  assert.deepEqual(own[0].map(({ group }) => group), ["Kitchen", "Fittings", "Bathroom", "Water, power and internet", "Security", "Outside and around", "Other"]);
  assert.equal(flat(own[0]).length, 8);
});
