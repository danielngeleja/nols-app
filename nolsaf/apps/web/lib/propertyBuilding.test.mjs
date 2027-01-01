import assert from "node:assert/strict";
import test from "node:test";
import { buildingOf } from "./propertyBuilding.ts";

const flat2 = { roomType: "2-bedroom apartment", bookingMode: "ENTIRE_UNIT", roomsCount: 4, floorDistribution: { 1: 2, 2: 2 } };

test("floors run from the top down, with empty floors folded together", () => {
  const { rows, total, units } = buildingOf({ type: "multi_storey", totalFloors: 6, rooms: [flat2], floorUses: { 0: ["shops"] } });
  assert.equal(total, 6);
  assert.equal(units, 4);
  assert.deepEqual(rows.map((row) => (row.kind === "empty" ? [row.from, row.to] : row.floor)), [[3, 5], 2, 1, 0]);
  assert.deepEqual(rows.at(-1).uses, ["shops"]);
});

test("homes without a floor are reported, never spread over the building", () => {
  const { homes, rows } = buildingOf({ type: "multi_storey", totalFloors: 2, rooms: [{ roomType: "Studio", roomsCount: 3 }, { ...flat2, roomsCount: 5, floorDistribution: '{"1":2}' }], floorUses: {} });
  assert.deepEqual(homes.map((home) => home.unplaced), [3, 3]);
  assert.deepEqual(rows.map((row) => row.kind), ["floor", "empty"]);
});

test("a single storey puts every home on the ground, and separate units have no floors", () => {
  const one = buildingOf({ type: "single_storey", totalFloors: 1, rooms: [flat2], floorUses: {} });
  assert.deepEqual([one.total, one.homes[0].floors, one.homes[0].unplaced], [1, [{ floor: 0, count: 4 }], 0]);
  const apart = buildingOf({ type: "separate_units", totalFloors: null, rooms: [flat2], floorUses: {} });
  assert.deepEqual([apart.rows, apart.homes[0].unplaced], [[], 0]);
});

test("a home above the stated height still shows, and the building grows to it", () => {
  assert.equal(buildingOf({ type: "multi_storey", totalFloors: 2, rooms: [flat2], floorUses: {} }).total, 3);
});

test("one home that fills the building stands on each of its floors", () => {
  const { homes, rows, units } = buildingOf({ type: "multi_storey", totalFloors: 2, rooms: [{ roomType: "Villa", bookingMode: "ENTIRE_UNIT", roomsCount: 1, floors: [0, 1] }], floorUses: {} });
  assert.deepEqual([homes[0].unplaced, units, rows.map((row) => row.kind)], [0, 1, ["floor", "floor"]]);
});
