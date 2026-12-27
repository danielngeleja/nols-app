import type { TenantStay } from "./longStayApi";
import { darDay, leaseEnd } from "./longStayDates";

/** The same rule as the API: a renewal opens in the last 60 days. */
export const RENEW_WINDOW_DAYS = 60;

export type LeaseTime = {
  /** One part for each month, 0 to 1 lived. */
  months: number[];
  daysLeft: number;
  /** The first day a renewal can be asked for. */
  renewFrom: string;
  canRenew: boolean;
  noticeDays: number;
  /** The first day this person may leave, or null when the lease ends before a notice could. */
  leaveFrom: string | null;
};

const at = (day: string) => Date.parse(`${day}T00:00:00Z`);
const move = (day: string, days: number) => new Date(at(day) + days * 86_400_000).toISOString().slice(0, 10);

/** Where a running lease stands today. Null before it starts and after it is over. */
export function leaseTime(stay: Pick<TenantStay, "status" | "offer" | "home">, now = new Date()): LeaseTime | null {
  const start = stay.offer?.moveInDate;
  const end = stay.offer?.endDate;
  if (!start || !end || end <= start || (stay.status !== "ACTIVE" && stay.status !== "ENDING")) return null;
  const today = darDay(now);
  const months: number[] = [];
  for (let from = start, i = 1; from < end && i <= 120; i += 1) {
    const next = leaseEnd(start, i);
    const to = next > end ? end : next;
    months.push(Math.min(1, Math.max(0, (at(today) - at(from)) / (at(to) - at(from)))));
    from = to;
  }
  const daysLeft = Math.max(0, Math.round((at(end) - at(today)) / 86_400_000));
  const asked = Number(stay.home?.terms?.noticePeriodDays);
  const noticeDays = Number.isInteger(asked) && asked > 0 ? asked : 30;
  const earliest = move(today, noticeDays);
  const active = stay.status === "ACTIVE";
  return {
    months, daysLeft, noticeDays,
    renewFrom: move(end, -RENEW_WINDOW_DAYS),
    canRenew: active && Math.round((at(end) - at(today)) / 86_400_000) <= RENEW_WINDOW_DAYS,
    leaveFrom: active && earliest <= end ? earliest : null
  };
}

/** The lengths a renewal may have, always with the length of the current lease when the home still allows it. */
export function renewTerms(stay: Pick<TenantStay, "offer" | "home">): number[] {
  const min = stay.home?.terms?.minTermMonths ?? 1;
  const max = stay.home?.terms?.maxTermMonths ?? 24;
  return [...new Set([3, 6, 12, min, stay.offer?.termMonths ?? min])].filter((months) => months >= min && months <= max).sort((a, b) => a - b);
}
