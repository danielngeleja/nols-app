/** How admin alerts are grouped, ordered and worded in the panel under the bell. */
export type AdminAlert = {
  id: number;
  type?: string | null;
  title: string;
  body?: string | null;
  createdAt: string;
  unread: boolean;
  priority?: "normal" | "urgent";
  meta?: Record<string, unknown> | null;
  /** From the server registry (lib/adminNotificationKinds.ts), never guessed from the title. */
  kind?: string | null;
  category?: string | null;
  severity?: "critical" | "attention" | "info";
  requiresAction?: boolean;
  state?: "unread" | "open" | "resolved";
  readBy?: string | null;
  resolvedBy?: string | null;
  resolvedAt?: string | null;
  clearsAt?: string | null;
  /** Closed by the system because the matter was decided elsewhere. */
  autoResolved?: string | null;
};
export type AlertGroup = { latest: AdminAlert; oldest: AdminAlert; members: AdminAlert[] };

const DAY = 86_400_000;
const at = (value: string) => new Date(value).getTime();

export const isCritical = (item: AdminAlert) => item.severity === "critical" || item.priority === "urgent";
export const isPartnerSupport = (item: AdminAlert) => item.meta?.category === "partner_support";
/** Unread news, or work nobody has finished yet. */
const isOpen = (item: AdminAlert) => item.unread || (item.state ? item.state === "open" : Boolean(item.requiresAction && !item.resolvedAt));

/** The same alert raised again and again (a repeating server error) is one matter, not ten rows. */
function groupKey(item: AdminAlert) {
  if (isPartnerSupport(item)) return `operator-support:${item.meta?.supportConversationId ?? item.id}`;
  if (String(item.meta?.notificationKind ?? "").startsWith("long_stay_")) return `long-stay:${item.id}`;
  return [item.title, item.severity ?? "", item.requiresAction ? 1 : 0, item.type ?? "", item.meta?.accountOwnerId ?? ""].join("|");
}

function group(items: AdminAlert[]): AlertGroup[] {
  const groups = new Map<string, AdminAlert[]>();
  for (const item of items) groups.set(groupKey(item), [...(groups.get(groupKey(item)) ?? []), item]);
  return [...groups.values()].map((list) => {
    const members = [...list].sort((a, b) => at(b.createdAt) - at(a.createdAt));
    return { latest: members[0], oldest: members[members.length - 1], members };
  });
}

/** What needs an admin (critical first), older matters that may fold away, news, and what is finished. */
export function sortAlerts(items: AdminAlert[], now = Date.now()) {
  const newest = (a: AlertGroup, b: AlertGroup) => at(b.latest.createdAt) - at(a.latest.createdAt);
  const work = group(items.filter((item) => item.requiresAction && isOpen(item))).sort((a, b) => Number(isCritical(b.latest)) - Number(isCritical(a.latest)) || newest(a, b));
  // A critical matter never folds away, however old it is.
  const old = (g: AlertGroup) => !isCritical(g.latest) && now - at(g.latest.createdAt) > 7 * DAY;
  return {
    needs: work.filter((g) => !old(g)),
    older: work.filter(old),
    news: group(items.filter((item) => !item.requiresAction && item.unread)).sort(newest),
    finished: group(items.filter((item) => !isOpen(item))).sort((a, b) => at(b.latest.resolvedAt ?? b.latest.createdAt) - at(a.latest.resolvedAt ?? a.latest.createdAt)),
  };
}

/** "9 h", "2 days": how long since a moment. */
export function since(value: string, now = Date.now()): string {
  const minutes = Math.max(0, Math.floor((now - at(value)) / 60_000));
  if (minutes < 1) return "now";
  if (minutes < 60) return `${minutes} min`;
  if (minutes < 1440) return `${Math.floor(minutes / 60)} h`;
  const days = Math.floor(minutes / 1440);
  return `${days} day${days === 1 ? "" : "s"}`;
}
export const ago = (value: string, now = Date.now()) => { const text = since(value, now); return text === "now" ? "just now" : `${text} ago`; };

const kindOf = (item: AdminAlert) => String(item.kind ?? item.meta?.notificationKind ?? "");
const TITLES: Record<string, string> = {
  observability_repeated_5xx: "Server errors keep coming back",
  sales_visit_request_new: "An owner asked for a visit",
  property_approved: "A property was approved",
  property_rejected: "A property was rejected",
};
export const alertTitle = (item: AdminAlert) => TITLES[kindOf(item)] ?? item.title;

const STEPS: Record<string, string> = {
  observability_repeated_5xx: "See the errors",
  money_job_stopped: "See the job",
  sales_visit_request_new: "See the request",
  sales_event_suggested: "Check the event",
  property_submitted: "Review the property",
  property_approved: "Open the property",
};
/** The one next step. A named step only when the alert really leads to its own page. */
export function alertStep(item: AdminAlert, ownPage: boolean): string {
  if (isPartnerSupport(item) || String(item.type) === "chatbot") return "Open the chat";
  if (!ownPage) return "Open messages";
  return kindOf(item).startsWith("owner_account_") ? "See owner activity" : STEPS[kindOf(item)] ?? "Open it";
}

/** Who finished it, and when it leaves the list. */
export function finishedBy(item: AdminAlert, now = Date.now()): string {
  const who = item.autoResolved
    ? `Closed by itself: ${item.autoResolved.replace(/\.$/, "")}`
    : item.requiresAction && item.resolvedBy ? `Done by ${item.resolvedBy}` : item.readBy ? `Read by ${item.readBy}` : "Finished";
  if (!item.clearsAt) return `${who}.`;
  const days = Math.max(0, Math.ceil((at(item.clearsAt) - now) / DAY));
  return `${who}. Leaves ${days === 0 ? "today" : `in ${days} day${days === 1 ? "" : "s"}`}.`;
}
