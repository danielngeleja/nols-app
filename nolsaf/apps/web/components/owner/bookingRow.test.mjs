import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const { buildSync } = createRequire(import.meta.url)("esbuild");
const built = buildSync({ entryPoints: [fileURLToPath(new URL("./bookingRow.ts", import.meta.url))], bundle: true, write: false, format: "esm" });
const { dueStop, dueWords, groupOf, leaveStop, leftWords, nextJob, pageList, progress, standing, steps } = await import(`data:text/javascript;base64,${Buffer.from(built.outputFiles[0].contents).toString("base64")}`);

const now = Date.parse("2026-12-26T12:00:00Z");
const make = (group, checkIn, checkOut, over = {}) => ({
  bookingReference: "bk_x", group, guestName: "Asha", home: "Sea House", room: null, rooms: 1, checkIn, checkOut, share: 1,
  bookedAt: "2026-12-20T08:00:00Z", paid: true, paidAt: null, codeAt: null, payout: { state: "none", at: null }, ...over,
});

test("the line follows the nights in Tanzania days", () => {
  assert.deepEqual(progress(make("staying", "2026-12-24T11:00:00Z", "2026-12-28T07:00:00Z"), now), { part: 0.5, words: "Night 3 of 4" });
  assert.equal(progress(make("leaving", "2026-12-23T11:00:00Z", "2026-12-26T07:00:00Z"), now).words, "Checks out today");
  assert.equal(progress(make("leaving", "2026-12-20T11:00:00Z", "2026-12-24T07:00:00Z"), now).words, "Check-out is 2 days late");
  assert.equal(progress(make("missed", "2026-12-25T11:00:00Z", "2026-12-27T07:00:00Z"), now).words, "Expected yesterday, no code yet");
  // 23:30 in Tanzania on the 26th is still the 26th.
  assert.equal(progress(make("arriving", "2026-12-26T11:00:00Z", "2026-12-27T07:00:00Z"), Date.parse("2026-12-26T20:30:00Z")).words, "Arrives today, 1 night");
  assert.equal(progress(make("coming", "2027-01-05T11:00:00Z", "2027-01-08T07:00:00Z"), now).words, "In 10 days, 3 nights");
});

test("a step is done only when it is on record", () => {
  const done = (b) => steps(b, now).filter((s) => s.done).map((s) => s.key);
  assert.deepEqual(done(make("coming", "2027-01-05T11:00:00Z", "2027-01-08T07:00:00Z")), ["booked", "paid"]);
  const left = make("left", "2026-12-20T11:00:00Z", "2026-12-22T07:00:00Z", { payout: { state: "moving", at: null } });
  assert.deepEqual(done(left), ["booked", "paid", "code", "left"]);
  assert.equal(steps(left, now).at(-1).label, "On its way");
  assert.deepEqual(done(make("cancelled", "2026-12-20T11:00:00Z", "2026-12-22T07:00:00Z", { paid: false })), ["booked", "cancelled"]);
});

test("only today's jobs stand out, and pages stay short", () => {
  assert.deepEqual(["leaving", "arriving", "missed", "coming", "left"].map((g) => nextJob(make(g, "", "")).now), [true, true, false, false, false]);
  assert.deepEqual(pageList(5, 12), [1, 0, 4, 5, 6, 0, 12]);
  assert.deepEqual(pageList(1, 2), [1, 2]);
});

test("a single stay stands where the list puts it", () => {
  const at = (n) => new Date(now + n * 86_400_000).toISOString();
  assert.equal(groupOf("CONFIRMED", at(0), at(2), now), "arriving");
  assert.equal(groupOf("CONFIRMED", at(-1), at(0), now), "missed");
  assert.equal(groupOf("CONFIRMED", at(-3), at(-1), now), "passed");
  assert.equal(groupOf("CONFIRMED", at(3), at(4), now), "coming");
  assert.equal(groupOf("CHECKED_IN", at(-3), at(0), now), "leaving");
  assert.equal(groupOf("CHECKED_IN", at(-3), at(1), now), "staying");
  assert.equal(groupOf("NEW", at(0), at(1), now), null);
});

test("the leaving line uses Tanzania days", () => {
  assert.equal(leaveStop("2026-12-26T21:30:00Z", now), 1); // 00:30 EAT on the 27th
  assert.equal(leaveStop("2026-12-26T07:00:00Z", now), 0); // this morning is still today
  assert.equal(leaveStop("2026-12-25T07:00:00Z", now), "late");
  assert.equal(leaveStop("2026-12-30T07:00:00Z", now), 4);
  assert.equal(leaveStop("2026-12-31T07:00:00Z", now), "later");
});

test("money is only called paid when it was", () => {
  const left = (state) => standing(make("left", "2026-02-05T11:00:00Z", "2026-04-24T07:00:00Z", { payout: { state, at: null } }), now);
  assert.equal(left("none"), "Stayed 78 nights and left. The payout has not started yet.");
  assert.match(left("paid"), /was paid to you/);
  for (const state of ["none", "opens", "ready", "hold", "moving"]) assert.doesNotMatch(left(state), /was paid/);
});

test("a departure says its time in Tanzania", () => {
  const at = Date.parse("2026-12-26T06:00:00Z"); // 09:00 EAT
  assert.equal(dueWords("2026-12-26T07:00:00Z", at), "Leaves at 10:00, in 1 h");
  assert.equal(dueWords("2026-12-26T09:15:00Z", at), "Leaves at 12:15, in 3 h 15 min");
  assert.equal(dueWords("2026-12-26T05:20:00Z", at), "Was due 08:20, 40 min ago");
  assert.equal(dueWords("2026-12-23T07:00:00Z", at), "Was due Wed 23 Dec, 3 days ago");
  assert.equal(dueWords("2026-12-26T22:00:00Z", Date.parse("2026-12-26T20:00:00Z")), "Leaves at 01:00 tomorrow, in 2 h");
  assert.equal(dueStop("2026-12-26T05:59:00Z", at), "late");
  assert.equal(dueStop("2026-12-26T07:00:00Z", at), "soon");
  assert.equal(dueStop("2026-12-26T07:01:00Z", at), "today");
});

test("a finished stay never guesses when the guest left", () => {
  const stay = (left) => make("left", "2026-12-20T11:00:00Z", "2026-12-22T07:00:00Z", { left });
  const words = (at) => leftWords(stay({ at, rating: null, note: null }), now);
  assert.equal(leftWords(stay(null), now), "Left, 2 nights");
  assert.equal(words("2026-12-22T09:30:00Z"), "Checked out on the day, 12:30");
  assert.equal(words("2026-12-24T09:30:00Z"), "Checked out Thu 24 Dec, 12:30, 2 days late");
  assert.equal(words("2026-12-21T09:30:00Z"), "Checked out Mon 21 Dec, 12:30, 1 day early");
});
