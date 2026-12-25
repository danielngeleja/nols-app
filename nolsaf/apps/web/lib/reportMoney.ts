/** Everything NoLSAF earns from, in the order it is always shown. The API names them the same way. */
export const SOURCES = [
  { key: "stays", label: "Stays" },
  { key: "tours", label: "Tours" },
  { key: "transport", label: "Transport" },
  { key: "groupStays", label: "Group stays" },
  { key: "longStays", label: "Long stays" },
  { key: "eventHire", label: "Event hire" },
  { key: "plans", label: "NRMS plans" },
] as const;
export type SourceKey = (typeof SOURCES)[number]["key"];
export type Amounts = Record<SourceKey, number>;
/** `paid` is what customers paid NoLSAF, `income` the part NoLSAF keeps. Both in TSh. */
export type Money = { paid: Amounts; income: Amounts };
export type MoneyDay = Money & { day: string };
/** Tours paid in another currency, in their own money. */
export type Abroad = { currency: string; paid: number; income: number };

const amounts = (of: (key: SourceKey) => number) => Object.fromEntries(SOURCES.map(({ key }) => [key, of(key)])) as Amounts;
export const totalOf = (values: Amounts) => SOURCES.reduce((sum, { key }) => sum + values[key], 0);
export const NO_MONEY: Money = { paid: amounts(() => 0), income: amounts(() => 0) };
export const paidBy = (money: Money) => totalOf(money.paid);
export const incomeOf = (money: Money) => totalOf(money.income);
export const fullMoney = (value: number) => Math.round(value).toLocaleString("en-US");
export const sumMoney = (days: Money[]): Money => ({ paid: amounts((key) => days.reduce((sum, day) => sum + day.paid[key], 0)), income: amounts((key) => days.reduce((sum, day) => sum + day.income[key], 0)) });
export const abroadSays = (abroad: Abroad[]) => (abroad.length ? `Tours include ${abroad.map((sum) => `${sum.currency} ${sum.paid.toLocaleString("en-US", { maximumFractionDigits: 2 })}`).join(" and ")}, counted here in TSh.` : "");

/** Today in Dar es Salaam, or some days before it. */
export const eatDay = (back = 0, now = new Date()) => new Date(now.getTime() + 3 * 3_600_000 - back * 86_400_000).toISOString().slice(0, 10);
/** Days are calendar days, so they are read as UTC and never shift. */
export const dayName = (day: string, options: Intl.DateTimeFormatOptions = { day: "numeric", month: "short" }) => new Date(`${day}T00:00:00Z`).toLocaleDateString("en-GB", { ...options, timeZone: "UTC" });

/** How NoLSAF's income stands against the same number of days before. */
export function againstBefore(now: number, before: number, days: number): string {
  if (!before) return now ? `Nothing in the ${days} days before` : "";
  const change = Math.round((now / before - 1) * 100);
  return change === 0 ? `Same as the ${days} days before` : `${change > 0 ? "Up" : "Down"} ${Math.abs(change)}% on the ${days} days before`;
}

export type Step = { key: string; label: string; count: number; off: boolean };

/**
 * A booking kind as steps from new to finished. A status the list does not know
 * still gets its own step, so the steps always add up to the total.
 */
export function bookingSteps(order: ReadonlyArray<{ key: string; label: string }>, byStatus: Record<string, number | null>): Step[] {
  const known = new Set(order.map((item) => item.key));
  const words = (key: string) => key.charAt(0) + key.slice(1).toLowerCase().replaceAll("_", " ");
  const extra = Object.keys(byStatus).filter((key) => !known.has(key) && byStatus[key]).map((key) => ({ key, label: key.startsWith("CANCEL") ? "Cancelled" : words(key) }));
  const off = (key: string) => /^(CANCEL|REJECT|EXPIRED|REFUND|NO_SHOW|FAILED|DECLINED)/.test(key);
  return [...order, ...extra].map(({ key, label }) => ({ key, label, count: byStatus[key] ?? 0, off: off(key) })).sort((a, b) => Number(a.off) - Number(b.off));
}
