import test from "node:test";
import assert from "node:assert/strict";
// @ts-expect-error Node's native TypeScript runner needs an explicit extension.
import { availableNightlyChoice, comparisonRate, exactMonthlyCode } from "./stayComparison.ts";
// @ts-expect-error Node's native TypeScript runner needs an explicit extension.
import { monthlySavingsPercent } from "./leaseSummary.ts";

const a = { roomCode: "flat-1", pricePerNight: 110000, hasOwnNightlyRate: true, bookingMode: "ENTIRE_UNIT", unitStyle: "UNIT", roomsCount: 2 };
const b = { ...a, roomCode: "flat-2", pricePerNight: 160000 };
const options = [a, b].map(row => ({ room: { code: row.roomCode } }));
const first = { ...options[0]!, options, wholePlace: false };
const second = { ...options[1]!, options, wholePlace: false };

test("switching between variants uses each unit's guest rate and quoted rent", () => {
  assert.equal(exactMonthlyCode(options, "flat-2"), "flat-2");
  assert.equal(monthlySavingsPercent(comparisonRate([b,a], first, null, "TZS"), 920000, "TZS"), 72);
  assert.equal(monthlySavingsPercent(comparisonRate([a,b], second, "flat-2", "TZS"), 1200000, "TZS"), 75);
  assert.equal(comparisonRate([a,b], first, "flat-1", "TZS"), 110000);
});

test("no savings for stale, ambiguous, missing or fallback prices", () => {
  assert.equal(comparisonRate([a,b], second, "flat-1", "TZS"), null);
  assert.equal(comparisonRate([a], second, null, "TZS"), null);
  assert.equal(comparisonRate([a,a], first, null, "TZS"), null);
  assert.equal(comparisonRate([{ ...a, hasOwnNightlyRate: false }], first, null, "TZS"), null);
  assert.equal(comparisonRate([a], first, null, "USD"), null);
  assert.equal(exactMonthlyCode(options, "flat"), null);
  assert.equal(exactMonthlyCode([...options,...options], "flat-1"), null);
});

test("a whole home requires a single equivalent nightly home", () => {
  const home = { room: null, wholePlace: true };
  const entire = { ...a, roomsCount: 1, unitStyle: null };
  assert.equal(comparisonRate([entire], home, null, "TZS"), 110000);
  assert.equal(comparisonRate([a], home, null, "TZS"), null);
  assert.equal(comparisonRate([entire,b], home, null, "TZS"), null);
});

test("monthly picks cannot select sold-out, missing or unchecked nightly inventory", () => {
  const rooms = [{ code: "flat-1", free: 0 }, { code: "flat-2", free: 2 }];
  assert.equal(availableNightlyChoice("flat-1", true, rooms), null);
  assert.equal(availableNightlyChoice("flat-2", false, rooms), null);
  assert.equal(availableNightlyChoice("flat-3", true, rooms), null);
  assert.equal(availableNightlyChoice("flat-2", true, rooms), "flat-2");
});
