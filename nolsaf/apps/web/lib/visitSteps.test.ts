import assert from "node:assert/strict";
import test from "node:test";
import { analyticsAllowed, stepOf } from "./visitSteps";

test("names the pages on the way to a booking", () => {
  assert.deepEqual(stepOf("/public/properties", new URLSearchParams("region=Dar-es-Salaam&q=my+secret")), { step: "SEARCH", subject: "Dar es Salaam" });
  assert.deepEqual(stepOf("/public/properties/sea-view-house-24-abcdefghij0123456789"), { step: "HOUSE", subject: "sea view house" });
  assert.deepEqual(stepOf("/public/booking/payment"), { step: "PAY", subject: "Stay" });
  assert.deepEqual(stepOf("/admin/management/users"), { step: "WORK", subject: "Admin management" });
});
test("names the tools and the other roads", () => {
  assert.deepEqual(stepOf("/public/nolscope"), { step: "COST" });
  assert.deepEqual(stepOf("/public/group-stays"), { step: "GROUP_STAYS" });
  assert.deepEqual(stepOf("/public/event-venues/blue-hall"), { step: "EVENTS" });
  assert.deepEqual(stepOf("/public/tour-packages/operators/a-company"), { step: "TOURS" });
  assert.deepEqual(stepOf("/public/request-a-visit"), { step: "OTHER", subject: "ask for a visit" });
  assert.equal(stepOf("/public/toString"), null);
});
test("never carries a token, a code or a number", () => {
  const token = "a1b2c3d4e5f6a7b8c9d0e1f2";
  for (const path of [`/public/booking/view/${token}`, `/email/verify`, `/event-confirm/${token}`, `/public/entries/${token}`, `/r/${token}`, `/stop/abcdefghij`]) assert.equal(stepOf(path), null, path);
  for (const path of [`/nrms/guest/payment/${token}`, `/account/rides/12345`, `/owner/${token}`, `/public/booking/confirm/99`]) assert.doesNotMatch(JSON.stringify(stepOf(path)), /\d/, path);
});
test("needs a clear yes to analytics", () => {
  assert.equal(analyticsAllowed(null), false);
  assert.equal(analyticsAllowed("accepted"), false);
  assert.equal(analyticsAllowed(JSON.stringify({ consent: "accepted", analytics: false, marketing: true })), false);
  assert.equal(analyticsAllowed(JSON.stringify({ consent: "accepted", analytics: true })), false, "a yes to the older wording");
  assert.equal(analyticsAllowed(JSON.stringify({ consent: "accepted", analytics: true, v: 2 })), true);
});
