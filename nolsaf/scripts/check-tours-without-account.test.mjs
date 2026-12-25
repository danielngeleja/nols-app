import assert from "node:assert/strict";
import fs from "node:fs";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { check, matchOf, phoneForms } from "./check-tours-without-account.mjs";

test("lists only paid tours with no account, says who they match, and shows no contact", async () => {
  const db = new DatabaseSync(":memory:");
  db.exec("CREATE TABLE `user` (id INTEGER, email TEXT, phone TEXT, emailVerifiedAt TEXT, phoneVerifiedAt TEXT); CREATE TABLE tour_bookings (id INTEGER, bookingCode TEXT, customerId INTEGER, status TEXT, paymentStatus TEXT, startDate TEXT, paidAt TEXT, guestEmail TEXT, guestPhone TEXT)");
  const user = db.prepare("INSERT INTO `user` VALUES (?,?,?,?,?)"), tour = db.prepare("INSERT INTO tour_bookings VALUES (?,?,?,?,?,?,?,?,?)");
  user.run(1, "One@sample.test", "255700000001", "2026-01-01", null);
  user.run(2, "two@sample.test", "+255700000002", null, "2026-01-01");
  user.run(3, "three@sample.test", null, null, null);
  const add = (id, over) => { const t = { customerId: null, status: "CONFIRMED", paymentStatus: "PAID", startDate: "2027-02-10T00:00:00Z", email: null, phone: null, ...over }; tour.run(id, `T${id}`, t.customerId, t.status, t.paymentStatus, t.startDate, "2026-12-01T00:00:00Z", t.email, t.phone); };
  add(1, { email: "one@sample.test" });
  add(2, { phone: "0700000002" });
  add(3, { email: "one@sample.test", phone: "+255700000002" });
  add(4, { email: "three@sample.test", startDate: "2026-11-01T00:00:00Z" });
  add(5, { email: "new@sample.test", paymentStatus: "REFUNDED", status: "REFUNDED" });
  add(6, { customerId: 1 });
  tour.run(7, "T7", null, "PENDING_PAYMENT", "UNPAID", null, null, null, null);
  const result = await check(async (sql, values) => db.prepare(sql).all(...values), new Date("2026-12-23T12:00:00Z"));
  assert.deepEqual([result.paid, result.ownerless], [6, 5]);
  assert.deepEqual(Object.fromEntries(result.list.map((r) => [r.tour, `${r.when} ${r.account}`])), { T1: "COMING ONE_ACCOUNT", T2: "COMING ONE_ACCOUNT", T3: "COMING TWO_ACCOUNTS", T4: "PAST NOT_PROVED", T5: "CANCELLED NO_ACCOUNT" });
  assert.doesNotMatch(JSON.stringify(result), /@|7000000/);
});

test("knows one number in all its forms", () => {
  for (const form of ["+255 700 000 001", "0700000001", "255700000001"]) assert.deepEqual(phoneForms(form), ["+255700000001", "255700000001", "0700000001"]);
  assert.deepEqual(phoneForms("12"), []);
  assert.equal(matchOf([], []), "NO_ACCOUNT");
});

test("never writes", () => {
  const code = fs.readFileSync(new URL("./check-tours-without-account.mjs", import.meta.url), "utf8");
  assert.doesNotMatch(code, /\b(INSERT INTO|UPDATE\s+[`a-z_]+\s+SET|DELETE FROM|ALTER TABLE|DROP|TRUNCATE|REPLACE INTO)\b/);
  assert.match(code, /START TRANSACTION READ ONLY/);
});
