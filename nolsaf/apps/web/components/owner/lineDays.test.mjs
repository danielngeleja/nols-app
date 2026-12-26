import test from "node:test";
import assert from "node:assert/strict";
import { dayWords, easyName, guestsOn, homeToday, intoLanes, stayNote, stayWords, toneOf } from "./lineDays.ts";

const stay = (from, to, kind = "coming", over = {}) => ({ kind, from, to, bookingReference: null, guestName: "Asha", room: null, ...over });

test("a guest can arrive the day another leaves, but shared nights take a second lane", () => {
  assert.equal(intoLanes([stay(3, 5), stay(5, 8)]).length, 1);
  assert.equal(intoLanes([stay(3, 6), stay(5, 8)]).length, 2);
  assert.equal(intoLanes([stay(3, 3), stay(3, 3)]).length, 2);
});

test("a night is counted until the morning the guest leaves, and blocked dates are not guests", () => {
  const all = [stay(3, 5), stay(4, 6), stay(3, 9, "blocked")];
  assert.deepEqual([3, 4, 5, 6].map((d) => guestsOn(all, d)), [1, 2, 1, 0]);
});

test("each stay says where it stands today", () => {
  assert.equal(toneOf(stay(13, 15), 13), "arriving");
  assert.equal(toneOf(stay(12, 15), 13), "missed");
  assert.equal(toneOf(stay(14, 15), 13), "coming");
  assert.equal(toneOf(stay(10, 13, "staying"), 13), "leaving");
  assert.equal(toneOf(stay(10, 14, "staying"), 13), "staying");
});

test("days and names read plainly, across the new year", () => {
  assert.equal(dayWords("2026-12-13", 23, 13), "Tue 5 Jan");
  assert.equal(dayWords("2026-12-13", 14, 13), "tomorrow");
  assert.equal(easyName("SAUM JUMANNE"), "Saum Jumanne");
  assert.equal(easyName("  "), "Guest");
  assert.match(stayWords(stay(23, 26), "Sea House", { firstDay: "2026-12-13", today: 13 }), /^Asha arrives Tue 5 Jan at Sea House, 3 nights\.$/);
});

test("a home says how it stands today", () => {
  const at = (kind, from, to, room = null) => ({ kind, from, to, room, guestName: null, bookingReference: null });
  assert.deepEqual(homeToday([], 13), { tone: "free", words: "Free today" });
  assert.deepEqual(homeToday([at("coming", 20, 22), at("left", 1, 3), at("blocked", 10, 13)], 13), { tone: "free", words: "Free today" });
  assert.deepEqual(homeToday([at("staying", 10, 15), at("coming", 13, 15), at("staying", 9, 13)], 13), { tone: "needs", words: "1 to check out, 1 arriving" });
  assert.deepEqual(homeToday([at("staying", 10, 15), at("staying", 11, 16)], 13), { tone: "staying", words: "2 staying" });
  assert.deepEqual(homeToday([at("blocked", 13, 14, "Single, room 2")], 13), { tone: "held", words: "1 room held" });
  assert.deepEqual(homeToday([at("blocked", 12, 14)], 13), { tone: "held", words: "Closed today" });
});

test("the message bar says what is happening, then where", () => {
  const line = { firstDay: "2026-12-13", today: 13 };
  const note = (s) => stayNote(s, "Sea House", line);
  assert.deepEqual(note(stay(13, 22, "blocked", { room: "Suite, room 1" })), { title: "Blocked until Mon 4 Jan", place: "Sea House, Suite, room 1" });
  assert.equal(note(stay(18, 22, "blocked")).title, "Blocked from Thu 31 Dec");
  assert.equal(note(stay(10, 13, "staying")).title, "Asha checks out today");
  assert.equal(note(stay(12, 15)).title, "Asha was expected yesterday");
});
