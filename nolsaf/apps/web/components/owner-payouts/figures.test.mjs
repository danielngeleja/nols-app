import test from "node:test";
import assert from "node:assert/strict";
import { claimStop, eatMonth, moneyFigures, paidMonths, payoutDays, staysAt } from "./figures.ts";

const now = Date.parse("2026-12-31T22:30:00Z"); // 1 January, 01:30 in Tanzania
const stay = (stage, amount, over = {}) => ({ stage, amount, inProgressAmount: 0, paidAmount: 0, paidAt: null, ...over });

test("the month turns at midnight in Tanzania", () => {
  assert.equal(eatMonth("2026-12-31T20:59:00Z"), "2026-12");
  assert.equal(eatMonth("2026-12-31T21:00:00Z"), "2027-01");
});

test("every shilling stands at its own stop", () => {
  const figures = moneyFigures([
    stay("UNLOCKING", 10), stay("WAITING", "20"), stay("ON_HOLD", 30), stay("READY", 40),
    stay("SENDING", 50), stay("CANCELLED", 999), stay("SETTLED", 999),
    stay("PAID", 60, { paidAmount: 60, paidAt: "2027-01-01T08:00:00Z" }),
    stay("PAID", 70, { paidAmount: 70, paidAt: "2026-12-30T08:00:00Z" }),
  ], now);
  assert.deepEqual(figures, {
    checking: { amount: 30, count: 2 }, held: { amount: 30, count: 1 }, ready: { amount: 40, count: 1 },
    moving: { amount: 50, count: 1 }, paid: { amount: 60, count: 1 },
  });
});

test("a part withdrawn stay is counted once per part, never twice", () => {
  const part = stay("READY", 40, { inProgressAmount: 25, paidAmount: 35, paidAt: "2027-01-01T08:00:00Z" });
  const figures = moneyFigures([part, stay("UNDER_REVIEW", 25, { inProgressAmount: 25 })], now);
  assert.equal(figures.ready.amount, 40);
  assert.equal(figures.moving.amount, 50);
  assert.equal(figures.paid.amount, 35);
  assert.equal(staysAt("moving", [part], now).length, 1);
});

test("only a claim that was never sent waits for the owner", () => {
  assert.deepEqual(["DRAFT", "REQUESTED", "VERIFIED", "APPROVED", "PROCESSING"].map(claimStop), ["send", "verify", "approve", "pay", "pay"]);
});

test("finished payouts stand under their day in Tanzania, and only paid money is added", () => {
  const rows = [
    { stage: "PAID", amount: 100, date: "2026-02-27T21:30:00Z" },
    { stage: "PAID", amount: 50, date: "2026-02-27T09:00:00Z" },
    { stage: "CANCELLED", amount: 999, date: "2026-02-27T08:00:00Z" },
    { stage: "PAID", amount: 7, date: "2025-11-02T08:00:00Z" },
  ];
  assert.deepEqual(payoutDays(rows).map((d) => [d.day, d.paid, d.count, d.rows.length]), [["2026-02-28", 100, 1, 1], ["2026-02-27", 50, 1, 2], ["2025-11-02", 7, 1, 1]]);
  assert.deepEqual(paidMonths(rows), [{ month: "2025-11", count: 1, amount: 7 }, { month: "2026-02", count: 2, amount: 150 }]);
  assert.equal(paidMonths(rows, 1)[0].month, "2026-02");
});
