import type { OwnerPayout, OwnerWithdrawal } from "./shared";

/**
 * Where an owner's money is, as the five stops of one line. Pure figures, so
 * the page, the list under each stop and the tests all read the same rule.
 */
export type StopKey = "checking" | "held" | "ready" | "moving" | "paid";
export type StopFigure = { amount: number; count: number };

const MOVING = ["PROCESSING", "SENDING", "UNDER_REVIEW"];
const money = (value: unknown) => Math.max(0, Number(value) || 0);

/** "2026-12" for the month in Tanzania, whatever the device's own clock says. */
export function eatMonth(at: string | number | Date): string {
  return new Date(new Date(at).getTime() + 3 * 3_600_000).toISOString().slice(0, 7);
}

export const isMoving = (w: OwnerWithdrawal) => w.state === "PREPARING" || w.state === "CHECKING" || w.state === "SENDING";

/** Money of this stay that has been withdrawn but not delivered yet. */
export function movingAmount(p: OwnerPayout): number {
  return money(p.inProgressAmount) || (MOVING.includes(p.stage) ? money(p.amount) : 0);
}

const paidThisMonth = (p: OwnerPayout, now: number) => money(p.paidAmount) > 0 && !!p.paidAt && eatMonth(p.paidAt) === eatMonth(now);

/** The stays standing at one stop. A part-paid stay can stand at more than one. */
export function staysAt(stop: StopKey, payouts: OwnerPayout[], now: number): OwnerPayout[] {
  switch (stop) {
    case "checking": return payouts.filter((p) => p.stage === "UNLOCKING" || p.stage === "WAITING");
    case "held": return payouts.filter((p) => p.stage === "ON_HOLD");
    case "ready": return payouts.filter((p) => p.stage === "READY");
    case "moving": return payouts.filter((p) => movingAmount(p) > 0);
    case "paid": return payouts.filter((p) => paidThisMonth(p, now));
  }
}

const amountAt = (stop: StopKey, p: OwnerPayout) =>
  stop === "moving" ? movingAmount(p) : stop === "paid" ? money(p.paidAmount) : money(p.amount);

export function moneyFigures(payouts: OwnerPayout[], now: number): Record<StopKey, StopFigure> {
  const at = (stop: StopKey) => {
    const list = staysAt(stop, payouts, now);
    return { amount: list.reduce((total, p) => total + amountAt(stop, p), 0), count: list.length };
  };
  return { checking: at("checking"), held: at("held"), ready: at("ready"), moving: at("moving"), paid: at("paid") };
}

/** The four waits of an invoice claim. Only the first one needs the owner. */
export type ClaimStop = "send" | "verify" | "approve" | "pay";
export function claimStop(status: string): ClaimStop {
  switch (status.toUpperCase()) {
    case "DRAFT": return "send";
    case "REQUESTED": return "verify";
    case "VERIFIED": return "approve";
    default: return "pay";
  }
}

/** One finished payout, whichever way it was paid. */
export type FinishedRow = { stage: string; amount: number; date: string };

/** The day in Tanzania, as "2026-12-26". */
export const eatDay = (at: string) => new Date(new Date(at).getTime() + 3 * 3_600_000).toISOString().slice(0, 10);

/** The last months that brought money, oldest first. Quiet months are left out. */
export function paidMonths(rows: FinishedRow[], most = 6): Array<{ month: string; count: number; amount: number }> {
  const months = new Map<string, { month: string; count: number; amount: number }>();
  for (const row of rows) {
    if (row.stage !== "PAID") continue;
    const month = eatMonth(row.date);
    const entry = months.get(month) ?? { month, count: 0, amount: 0 };
    entry.count += 1;
    entry.amount += money(row.amount);
    months.set(month, entry);
  }
  return [...months.values()].sort((a, b) => a.month.localeCompare(b.month)).slice(-most);
}

/** Finished payouts under the day they ended, newest day first. Only paid money counts in a day's total. */
export function payoutDays<T extends FinishedRow>(rows: T[]): Array<{ day: string; paid: number; count: number; rows: T[] }> {
  const days = new Map<string, { day: string; paid: number; count: number; rows: T[] }>();
  for (const row of rows) {
    const day = eatDay(row.date);
    const entry = days.get(day) ?? { day, paid: 0, count: 0, rows: [] };
    entry.rows.push(row);
    if (row.stage === "PAID") { entry.paid += money(row.amount); entry.count += 1; }
    days.set(day, entry);
  }
  return [...days.values()].sort((a, b) => b.day.localeCompare(a.day));
}
