import assert from "node:assert/strict";
import { test } from "node:test";
import { MONTH, nrmsMonth, nrmsYear } from "./nrmsCost.ts";

const price = { roomNight: 500, billAt: 50_000 };

test("only slept nights from elsewhere are charged", () => {
  const month = nrmsMonth({ rooms: 20, full: 60, ours: 40 }, price);
  assert.deepEqual([month.sold, month.ours, month.paid, month.empty, month.cost], [360, 144, 216, 240, 108_000]);
});

test("the days always add up to the month, and no day sells more rooms than there are", () => {
  for (const rooms of [1, 3, 20, 137, 500]) for (const full of [0, 1, 37, 60, 93, 100]) for (const ours of [0, 33, 100]) {
    const month = nrmsMonth({ rooms, full, ours }, price), sum = (key) => month.days.reduce((a, day) => a + day[key], 0);
    assert.equal(month.days.length, MONTH);
    assert.deepEqual([sum("ours"), sum("paid"), sum("empty"), sum("cost")], [month.ours, month.paid, month.empty, month.cost]);
    assert.ok(month.days.every((day) => day.ours >= 0 && day.paid >= 0 && day.empty >= 0 && day.ours + day.paid + day.empty === rooms));
  }
});

test("an empty hotel, and one filled by NoLSAF, pay nothing", () => {
  assert.equal(nrmsMonth({ rooms: 20, full: 0, ours: 0 }, price).cost, 0);
  const ours = nrmsMonth({ rooms: 20, full: 100, ours: 100 }, price);
  assert.deepEqual([ours.cost, ours.bills], [0, 0]);
});

test("a bill opens each time the balance reaches the limit", () => {
  assert.equal(nrmsMonth({ rooms: 10, full: 100, ours: 0 }, price).bills, 3);
  assert.equal(nrmsMonth({ rooms: 2, full: 50, ours: 0 }, price).bills, 0);
});

test("the first year starts with the free days", () => {
  assert.equal(nrmsYear(108_000), 1_314_000);
  assert.equal(nrmsYear(108_000, 45), 1_152_000);
});
