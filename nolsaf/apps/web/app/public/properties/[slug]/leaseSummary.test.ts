import test from "node:test";
import assert from "node:assert/strict";
// @ts-expect-error Node's native TypeScript runner needs an explicit extension.
import { leaseSummary, minimumDiscount, monthlySavingsPercent } from "./leaseSummary.ts";

test("monthly savings compare the displayed rent with 30 nightly rates", () => {
  assert.equal(monthlySavingsPercent(110000, 920000, "TZS"), 72);
  assert.equal(monthlySavingsPercent(110000, 1000000, "TZS"), 69);
  assert.equal(monthlySavingsPercent(100000, 3000000, "TZS"), 0);
  assert.equal(monthlySavingsPercent(100000, 3100000, "TZS"), 0);
  assert.equal(monthlySavingsPercent(null, 920000, "TZS"), 0);
  assert.equal(monthlySavingsPercent(110000, 0, "TZS"), 0);
  assert.equal(monthlySavingsPercent(110000, 500, "USD"), 0);
});

const six = { monthlyRent: 920000, upfrontMonths: 6, bookingAmount: 1140800, balanceDue: 4600000, tenantFee: 220800 };
test("a six-month discount is applied only once", () => {
  assert.deepEqual(leaseSummary(six, "TZS", 1000000, 6, 0), {
    termRent: 5520000, saved: 480000, deposit: 0, atMoveIn: 4600000, throughMoveIn: 5740800, laterRent: 0,
  });
});
test("one month upfront keeps later rent separate and counts a deposit once", () => {
  const price = { monthlyRent: 1148.13, upfrontMonths: 1, bookingAmount: 1200.12, tenantFee: 51.99, balanceDue: 0 };
  assert.deepEqual(leaseSummary(price, "USD", 1234.55, 6, 2), {
    termRent: 6888.78, saved: 518.52, deposit: 2296.26, atMoveIn: 2296.26, throughMoveIn: 3496.38, laterRent: 5740.65,
  });
  assert.equal(leaseSummary(price, "USD", 1234.55, 6, 0).atMoveIn, 0);
});

test("half-month and fixed TZS deposits appear in the move-in total", () => {
  assert.equal(leaseSummary(six, "TZS", 1000000, 6, 0.5).deposit, 460000);
  assert.equal(leaseSummary(six, "TZS", 1000000, 6, 0, 350000).atMoveIn, 4950000);
  assert.equal(leaseSummary({ ...six, monthlyRent: 800001 }, "TZS", 800001, 6, 0.5).deposit, 400001);
});
test("only label an applied discount for the quoted term", () => {
  const listing = { monthlyRent: 1000000, discounts: { m6: 8, m12: null }, minimumLeasePrice: six, minTermMonths: 6 };
  assert.equal(minimumDiscount(listing), 8);
  assert.equal(minimumDiscount({ ...listing, minTermMonths: 12 }), 8);
  assert.equal(minimumDiscount({ ...listing, minTermMonths: 3 }), 0);
  assert.equal(minimumDiscount({ ...listing, minimumLeasePrice: null }), 0);
});
