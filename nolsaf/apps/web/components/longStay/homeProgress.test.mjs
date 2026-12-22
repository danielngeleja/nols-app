import assert from "node:assert/strict";
import test from "node:test";
import { homeProgress } from "./homeProgress.ts";

const unit = { label: "Room", code: "A", total: 2, let: 0, monthlyRent: 1, freeFrom: null, firstMonth: null };
const home = (over = {}, inspection = {}) => ({ id: 1, key: "k", title: "H", photo: null, district: null, regionName: null, kind: "ADDON", listingStatus: "APPROVED", addonStatus: "APPROVED",
  note: null, currency: "TZS", minTermMonths: 3, stage: "INSPECTION", inspection: { state: "REQUESTED", ref: null, validUntil: null, dueBy: null, corrected: false, ...inspection }, units: [unit], ...over });

test("a home waiting for its visit says who is on it", () => {
  assert.deepEqual([homeProgress(home()).at, homeProgress(home()).who], [1, "NoLSAF"]);
  assert.match(homeProgress(home({}, { state: "ASSIGNED", dueBy: "2026-12-26" })).title, /26 Dec 2026/);
});
test("a failed visit is the owner's turn until fixes are sent, also before approval", () => {
  assert.equal(homeProgress(home({}, { state: "FAILED" })).who, "You");
  assert.equal(homeProgress(home({}, { state: "FAILED", corrected: true })).who, "NoLSAF");
  assert.equal(homeProgress(home({ stage: "REVIEW", listingStatus: "PENDING" }, { state: "FAILED" })).action.kind, "inspection");
});
test("draft terms and dollar prices ask the owner to act", () => {
  assert.equal(homeProgress(home({ stage: "REVIEW", addonStatus: "DRAFT" })).action.kind, "manage");
  assert.equal(homeProgress(home({ stage: "TERMS" })).who, "You");
});
test("closed, open and full never promise more than is true", () => {
  assert.match(homeProgress(home({ stage: "CLOSED" })).text, /soon/);
  assert.match(homeProgress(home({ stage: "CLOSED" }), "PAUSED").title, /paused/);
  assert.equal(homeProgress(home({ stage: "OPEN", units: [{ ...unit, let: 1 }] })).title, "1 of 2 let");
  assert.equal(homeProgress(home({ stage: "FULL", units: [{ ...unit, let: 2 }] })).at, 4);
});
