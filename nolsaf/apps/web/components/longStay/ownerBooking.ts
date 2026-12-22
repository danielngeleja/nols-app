/** Small, tested rules behind the owner's booking page: where the lease is today, and what the payout needs from the owner. */
const DAY = 86_400_000;
const at = (iso: string) => Date.parse(`${iso.slice(0, 10)}T00:00:00Z`);
const days = (n: number) => `${n} ${n === 1 ? "day" : "days"}`;

/** Position of today between move-in and lease end, 0 to 100, and the words for it. */
export function leaseProgress(status: string, start?: string | null, end?: string | null, today = ""): { percent: number; text: string } | null {
  if (!start || !end || !today || at(end) <= at(start)) return null;
  const toStart = Math.round((at(start) - at(today)) / DAY);
  const left = Math.round((at(end) - at(today)) / DAY);
  if (["OFFERED", "ACCEPTED", "AWAITING_PAYMENT"].includes(status)) return { percent: 0, text: "Not started" };
  if (status === "CANCELLED") return { percent: 0, text: "Closed" };
  if (status === "ENDED") return { percent: 100, text: "Ended" };
  if (toStart > 0) return { percent: 0, text: `Move-in in ${days(toStart)}` };
  const percent = Math.min(100, Math.max(0, ((at(today) - at(start)) / (at(end) - at(start))) * 100));
  if (left < 0) return { percent: 100, text: `Ended ${days(-left)} ago` };
  return { percent, text: left === 0 ? "Ends today" : `${days(left)} left` };
}

/** First day not covered by the rent paid up front (31 Jan + 1 month = 28 or 29 Feb). */
export function prepaidUntil(start: string, months: number): string {
  const [y, m, d] = start.slice(0, 10).split("-").map(Number);
  const last = new Date(Date.UTC(y, m + months, 0)).getUTCDate();
  return new Date(Date.UTC(y, m - 1 + months, Math.min(d, last))).toISOString().slice(0, 10);
}

type Tracking = { canAsk: boolean; changed: boolean; account: { availableAt: string | null } | null };

/** The one thing the payout waits for from the owner, or null when it is not their turn. */
export function payoutNeed(tracking: Tracking | null | undefined, receiptDue: boolean): string | null {
  if (!tracking) return null;
  if (receiptDue) return "Confirm that your payout arrived";
  if (!tracking.canAsk) return null;
  if (!tracking.account) return "Add a payout account, bank or mobile money, to receive your first-month payout";
  if (tracking.account.availableAt) return null;
  return tracking.changed ? "Your payout account changed. Renew your payout request" : "Request your first-month payout";
}
