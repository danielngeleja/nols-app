import { NO_MONEY, totalOf, type Amounts } from "./reportMoney";

/** The admin home income line: every month or hour of the window in EAT, with the quiet ones kept. */
export type IncomeRow = { label: string; income: Amounts };
export type IncomePoint = IncomeRow & { short: string; long: string; total: number };
export type IncomeRange = "months" | "hours";

const EAT = 3 * 3_600_000;
const HOUR = 3_600_000;
const inEat = (at: Date, options: Intl.DateTimeFormatOptions) => at.toLocaleString("en-GB", { ...options, timeZone: "Africa/Dar_es_Salaam" });

/** The first moment of each month or hour in the window, oldest first; the last one is still running. */
export function incomeStarts(range: IncomeRange, count: number, now = new Date()): Date[] {
  const local = new Date(now.getTime() + EAT);
  return Array.from({ length: count }, (_, i) => {
    const back = count - 1 - i;
    return range === "months"
      ? new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth() - back, 1) - EAT)
      : new Date(Math.floor(now.getTime() / HOUR) * HOUR - back * HOUR);
  });
}

/** The API sends only what earned. Every step without a row is a real zero, not a gap. */
export function incomePoints(range: IncomeRange, starts: Date[], rows: IncomeRow[]): IncomePoint[] {
  const byLabel = new Map(rows.map((row) => [row.label, row]));
  return starts.map((start) => {
    const iso = new Date(start.getTime() + EAT).toISOString();
    const label = range === "months" ? iso.slice(0, 7) : `${iso.slice(0, 10)} ${iso.slice(11, 13)}:00`;
    const income = byLabel.get(label)?.income ?? NO_MONEY.income;
    return {
      label, income, total: totalOf(income),
      short: range === "months" ? inEat(start, { month: "short" }) : iso.slice(11, 16),
      long: range === "months" ? inEat(start, { month: "long", year: "numeric" }) : `${inEat(start, { weekday: "short", day: "numeric", month: "short" })}, ${iso.slice(11, 16)} EAT`,
    };
  });
}

/** One short line on how a step stands against the one before it. */
export function incomeNote(range: IncomeRange, points: IncomePoint[], at: number): string {
  const unit = range === "months" ? "month" : "hour";
  const now = points[at], before = points[at - 1], running = at === points.length - 1;
  if (!now) return "";
  if (!now.total) return running ? `Nothing yet this ${unit}` : "No income";
  const rest = points.filter((_, i) => i !== at);
  const best = now.total > Math.max(0, ...rest.map((p) => p.total)) && rest.some((p) => p.total) ? `Best ${unit}` : "";
  if (!before) return best || "This view starts here";
  if (!before.total) return best || (points.slice(0, at).some((p) => p.total) ? `After a quiet ${unit}` : "First income in this view");
  // A step still running is never called a fall: it is only part of the way.
  if (running && now.total < before.total) return `${Math.max(1, Math.round((now.total / before.total) * 100))}% of ${before.short} so far`;
  const change = Math.round((now.total / before.total - 1) * 100);
  const move = change > 0 ? `up ${change}% from ${before.short}` : change < 0 ? `down ${-change}% from ${before.short}` : `same as ${before.short}`;
  return best ? `${best}, ${move}` : move.charAt(0).toUpperCase() + move.slice(1);
}

export const shortMoney = (value: number) => (value >= 1e9 ? `${(value / 1e9).toFixed(1)}B` : value >= 999_500 ? `${(value / 1e6).toFixed(1)}M` : value >= 1000 ? `${Math.round(value / 1000)}k` : String(Math.round(value)));
