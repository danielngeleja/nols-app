/** One queue in the admin brief. `count` is null while it is not known. */
export type BriefQueue = { key: string; count: number | null; href: string; why: string };

const WORDS: Record<string, { one: string; many: string; name: string }> = {
  listings: { one: "listing waits for your review", many: "listings wait for your review", name: "listings" },
  payouts: { one: "owner payout is ready to send", many: "owner payouts are ready to send", name: "payouts" },
  exceptions: { one: "payment has no booking", many: "payments have no booking", name: "payments" },
  trips: { one: "driver trip is not paid", many: "driver trips are not paid", name: "driver trips" },
  longStayRequests: { one: "long stay request waits", many: "long stay requests wait", name: "long stay requests" },
};

/** What to say about a queue that holds something. A queue without words still speaks. */
export function sayQueue(key: string, count: number) {
  const words = WORDS[key];
  return `${count} ${words ? (count === 1 ? words.one : words.many) : count === 1 ? "item waits" : "items wait"}`;
}

/**
 * The line shown when no queue holds anything. It says "All clear" only when every
 * queue was really read, never because a count failed to load.
 */
export function sayNothingWaiting(queues: BriefQueue[], gaveUp: boolean) {
  const unread = queues.filter((queue) => queue.count == null);
  if (!unread.length) return { state: "clear" as const, text: "All clear. Nothing waits for you" };
  if (!gaveUp) return { state: "checking" as const, text: "Checking what waits for you" };
  const only = unread.length === 1 ? WORDS[unread[0].key]?.name : null;
  return { state: "unread" as const, text: only ? `Could not check ${only}` : `Could not check ${unread.length} lists` };
}
