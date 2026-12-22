import test from "node:test";
import assert from "node:assert/strict";
import { leaseProgress, payoutNeed, prepaidUntil } from "./ownerBooking.ts";

test("the lease timeline follows today", () => {
  const at = (status, today) => leaseProgress(status, "2026-12-10", "2027-06-10", today);
  assert.equal(at("RESERVED", "2026-12-09").text, "Move-in in 1 day");
  assert.equal(at("ACTIVE", "2026-12-22").text, "170 days left");
  assert.ok(at("ACTIVE", "2026-12-22").percent > 6 && at("ACTIVE", "2026-12-22").percent < 7);
  assert.equal(at("ACTIVE", "2027-06-10").text, "Ends today");
  assert.deepEqual(at("OVERDUE", "2027-06-14"), { percent: 100, text: "Ended 4 days ago" });
  assert.equal(at("CANCELLED", "2026-12-22").text, "Closed");
  assert.equal(at("OFFERED", "2026-12-22").text, "Not started");
  assert.equal(leaseProgress("ACTIVE", "2026-12-10", null, "2026-12-22"), null);
});

test("prepaid rent ends on a real date", () => {
  assert.equal(prepaidUntil("2026-12-10", 6), "2027-06-10");
  assert.equal(prepaidUntil("2027-01-31", 1), "2027-02-28");
});

test("the payout only asks the owner when it is their turn", () => {
  const account = { availableAt: null };
  assert.match(payoutNeed({ canAsk: true, changed: false, account: null }, false), /payout account, bank or mobile money/);
  assert.match(payoutNeed({ canAsk: true, changed: false, account }, false), /^Request/);
  assert.match(payoutNeed({ canAsk: true, changed: true, account }, false), /Renew/);
  assert.match(payoutNeed({ canAsk: false, changed: false, account }, true), /arrived/);
  assert.equal(payoutNeed({ canAsk: true, changed: false, account: { availableAt: "2026-12-25" } }, false), null);
  assert.equal(payoutNeed({ canAsk: false, changed: false, account: null }, false), null);
  assert.equal(payoutNeed(null, false), null);
});
