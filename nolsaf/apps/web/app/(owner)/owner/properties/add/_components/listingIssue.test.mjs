import assert from "node:assert/strict";
import test from "node:test";
import { addUploadFailure, firstOfNextMonth, issueFrom, STEP, stepBlocker, todayEat, yearAfter } from "./listingIssue.ts";

const kind = (status, data, extra) => issueFrom({ status, data, ...extra });
test("a passed or far move-in date is fixed in place", () => {
  assert.deepEqual(kind(400, { error: "Available from cannot be in the past." }, { availableFrom: "2026-11-01" }), { kind: "date", date: "2026-11-01", late: false });
  assert.equal(kind(400, { error: "Available from must be within the next 12 months." }).late, true);
});
test("a missing sales line carries what the partner has", () => {
  assert.deepEqual(kind(403, { code: "SALES_LINE", line: "STAYS", lines: { held: ["TOURS"], requested: [] } }), { kind: "line", line: "STAYS", held: ["TOURS"], requested: [] });
});
test("other refusals go to the step that fixes them", () => {
  assert.equal(kind(400, { code: "PHOTO_AREAS", error: "x" }).step, STEP.photos);
  assert.equal(kind(400, { code: "LONG_STAY", error: "The monthly terms are incomplete." }).step, STEP.rooms);
  assert.equal(kind(400, { code: "LONG_STAY", error: "Long stays are not switched on for your account. Ask NoLSAF to switch them on." }).kind, "owner_switch");
  assert.equal(kind(400, { code: "LONG_STAY", error: "Long stays are paused for your account: late. Contact NoLSAF." }).kind, "stop");
  assert.equal(kind(undefined, undefined).kind, "retry");
  assert.equal(kind(500, { error: "Internal Server Error" }).kind, "retry");
  assert.equal(kind(400, { error: { issues: [] } }).text, "Check your details and try again.");
});
test("dates follow Dar es Salaam", () => {
  assert.equal(todayEat(new Date("2026-12-21T21:30:00Z")), "2026-12-22");
  assert.equal(firstOfNextMonth("2026-12-22"), "2027-01-01");
  assert.equal(yearAfter("2026-12-22"), "2027-12-22");
});

test("a step names exactly what is unfinished", () => {
  const ok = { furnishingMissing: false, roomError: null, servicesDone: true, parkingPriceMissing: false, bathroomsMissing: false, guestsMissing: false, photoCount: 3, photosWithoutRoom: 0 };
  for (const from of [1, 2, 3, 4, 5]) assert.equal(stepBlocker(from, from + 1, ok), null);
  assert.equal(stepBlocker(1, 2, { ...ok, roomError: "Add a room" }), null, "rooms can be opened while unfinished");
  assert.equal(stepBlocker(1, 2, { ...ok, furnishingMissing: true }).title, "Choose a furnishing level");
  assert.equal(stepBlocker(2, 3, { ...ok, furnishingMissing: true }).step, STEP.setup);
  assert.equal(stepBlocker(2, 3, { ...ok, roomError: "Add a room" }).kind, "stop");
  assert.equal(stepBlocker(4, 5, { ...ok, roomError: "Add a room" }).step, STEP.rooms);
  assert.match(stepBlocker(3, 4, { ...ok, servicesDone: false, parkingPriceMissing: true }).title, /parking price/);
  assert.deepEqual(stepBlocker(4, 5, { ...ok, bathroomsMissing: true, guestsMissing: true }).items, ["Total bathrooms", "Maximum guests"]);
  assert.equal(stepBlocker(5, 6, { ...ok, photoCount: 2 }).title, "Add 1 more photo");
  const roomless = stepBlocker(5, 7, { ...ok, photosWithoutRoom: 2 });
  assert.equal(roomless.title, "2 photos have no room yet");
  assert.equal(roomless.step, STEP.photos);
  assert.equal(stepBlocker(0, 7, { ...ok, photosWithoutRoom: 1 }).title, "1 photo has no room yet", "jumping over the photos step does not skip the rule");
  assert.equal(stepBlocker(4, 5, { ...ok, photosWithoutRoom: 2 }), null, "the photos step itself stays open");
});
test("failed photos become one message", () => {
  const first = addUploadFailure({ kind: "reload" }, false);
  assert.deepEqual(addUploadFailure(first, true), { kind: "upload", count: 2, signedOut: true });
});
