import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const { buildSync } = createRequire(import.meta.url)("esbuild");
const built = buildSync({ entryPoints: [fileURLToPath(new URL("./boardDays.ts", import.meta.url))], bundle: true, write: false, format: "esm" });
const { dayName, floorsOf, groupsOf, nightsBetween, roomWords, sourceWords, stayLabel, touch, typedMoney } = await import(`data:text/javascript;base64,${Buffer.from(built.outputFiles[0].contents).toString("base64")}`);

const room = (name, stays = [], more = {}) => ({ name, planName: name, type: name.split(" ")[0], floor: 0, holdCode: name, stays, ...more });
const busy = { kind: "booked", from: 4, to: 6, roomSet: true, show: { by: "nolsaf", who: "Asha" } };

test("first night, last night, then a new start", () => {
  const r = room("Single 1", [busy]);
  const one = touch(null, r, 1);
  assert.deepEqual(one, { room: "Single 1", first: 1, last: null });
  assert.equal(touch(one, r, 3).last, 3);
  assert.equal(touch(one, r, 1).last, 1);
  assert.deepEqual(touch(touch(one, r, 3), r, 2), { room: "Single 1", first: 2, last: null });
  assert.equal(touch(one, room("Single 2"), 3).room, "Single 2");
});
test("a choice never crosses someone's stay", () => {
  assert.deepEqual(touch({ room: "Single 1", first: 1, last: null }, room("Single 1", [busy]), 8), { room: "Single 1", first: 8, last: null });
});
test("big homes open floor by floor, or by kind on one floor", () => {
  const many = (n, floor, type = "Single") => Array.from({ length: n }, (_, i) => room(`${type} ${i}`, [], { floor }));
  assert.equal(groupsOf(many(12, 0)).length, 1);
  assert.deepEqual(groupsOf([...many(8, 1), ...many(8, 0)]).map((g) => g.label), ["Ground", "Floor 1"]);
  assert.deepEqual(groupsOf([...many(8, 0), ...many(8, 0, "Family")]).map((g) => g.label), ["Single", "Family"]);
});
test("words and money", () => {
  assert.equal(stayLabel({ show: { by: "you", who: "Tom", source: "AIRBNB" } }), "Airbnb, Tom");
  assert.equal(stayLabel({ show: { by: "group", who: null } }), "NoLSAF group");
  assert.equal(sourceWords("TRIP_COM"), "Trip com");
  assert.equal(typedMoney(""), null);
  assert.equal(typedMoney("120,000"), 120000);
  assert.equal(typedMoney("12k"), undefined);
  assert.equal(nightsBetween("2026-12-30", "2027-01-02"), 3);
  assert.equal(dayName("2027-01-02", "2026-12-26"), "Sat 2 Jan 2027");
});
test("the building keeps empty floors and puts the top first", () => {
  const f = floorsOf([room("Suite 1"), room("Family 1", [], { floor: 1 }), room("Suite 2", [], { floor: 1 })], 3);
  assert.deepEqual(f.map((x) => [x.label, x.rooms.length]), [["Floor 2", 0], ["Floor 1", 2], ["Ground", 1]]);
  assert.deepEqual(f[1].kinds.map((k) => k.type), ["Family", "Suite"]);
});
test("a room says who has it or how long it is free", () => {
  assert.equal(roomWords(room("A 1", [{ ...busy, from: -1, to: 2 }]), "2026-12-26", 14), "Asha until Mon 28 Dec");
  assert.equal(roomWords(room("A 1", [busy]), "2026-12-26", 14), "Free until Wed 30 Dec, then Asha");
  assert.equal(roomWords(room("A 1"), "2026-12-26", 14), "Free for the next 14 nights");
});
