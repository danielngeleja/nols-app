export type ActionSeverity = "CRITICAL" | "HIGH" | "MEDIUM" | "LOW";

/** Guest checkout invoices and owner claims share status names. An owner payout
 * action is real only for an OINV claim backed by provider-confirmed TZS funds. */
export function isActionableOwnerPayout(
  invoice: { invoiceNumber: string | null; status: string; netPayable: unknown },
  payment: { confirmedTzs: number; hasOtherCurrency: boolean } | undefined,
): boolean {
  if (!invoice.invoiceNumber?.startsWith("OINV-")) return false;
  if (invoice.status !== "APPROVED" && invoice.status !== "PROCESSING") return false;
  const payable = Number(invoice.netPayable);
  return Number.isFinite(payable) && payable > 0 && !payment?.hasOtherCurrency &&
    Number.isFinite(payment?.confirmedTzs) && Number(payment?.confirmedTzs) + 0.01 >= payable;
}

export type ActionWorkflow = {
  id: number;
  status: "OPEN" | "ACKNOWLEDGED" | "RESOLVED";
  assignedTo: { id: number; name: string | null } | null;
  resolvedAt: string | null;
  resolutionNote: string | null;
};

/** Work that a written note may close. Everything else is finished on its own record. */
export const CLOSED_BY_NOTE = new Set(["BOOKING_HEALTH"]);

/** What each booking problem is called on the work list. */
export const HEALTH_NAMES: Record<string, string> = {
  RECEIPT_WITHOUT_PAYMENT: "Receipt without a payment", CODE_STILL_OPEN: "Cancelled, but the code works", REJECTED_BUT_CANCELLED: "Refused, but cancelled", PAID_CANCELLED_NO_CASE: "Paid and cancelled, no refund decision",
  GOING_WITHOUT_PAYMENT: "Going ahead without payment", PAID_NOT_CONFIRMED: "Paid, never confirmed", PAID_OUT_BEFORE_ARRIVAL: "Paid out too early", STAY_OVER_NO_ARRIVAL: "Stay over, nobody arrived", STAY_OVER_NOT_LEFT: "Stay over, not checked out",
  PAYMENT_NEVER_ANSWERED: "Payment never answered", PAID_WITHOUT_DATE: "Paid, but no date kept", PAID_DATE_NO_PAYMENT: "Payment date, but not paid", DEPOSIT_HAS_NO_AMOUNT: "Deposit without an amount", DEPOSIT_OVERDUE: "Deposit is late", GOING_WITHOUT_HOTEL: "Paid, but no hotel set",
  TRIP_OVER_NOT_FINISHED: "Trip over, not finished", STAY_PAID_TRIP_NOT: "Stay paid, trip left off", TRIP_WITHOUT_DRIVER: "Trip without a driver", DRIVER_NOT_OWED: "Driver payout missing", NO_DRIVER_YET: "No driver yet",
  LIVING_WITHOUT_MOVE_IN: "Living there, move-in not confirmed", RENT_AMOUNTS_DIFFER: "Rent amounts differ", MOVE_IN_OVERDUE: "Move-in is late", EVENT_OVER_NOT_FINISHED: "Event over, not finished",
};

export type ActionCenterItem = {
  id: string;
  category: string;
  severity: ActionSeverity;
  title: string;
  summary: string;
  subject: string;
  sourceType: string;
  sourceId: string;
  createdAt: string;
  dueAt: string | null;
  detailHref: string;
  actionLabel: string;
  exposure: { amount: number; currency: string } | null;
  metadata?: Record<string, unknown>;
  workflow?: ActionWorkflow;
};

const severityWeight: Record<ActionSeverity, number> = {
  CRITICAL: 4,
  HIGH: 3,
  MEDIUM: 2,
  LOW: 1,
};

const slaPolicyBySeverity: Record<ActionSeverity, { responseMinutes: number; resolutionMinutes: number }> = {
  CRITICAL: { responseMinutes: 15, resolutionMinutes: 60 },
  HIGH: { responseMinutes: 60, resolutionMinutes: 240 },
  MEDIUM: { responseMinutes: 240, resolutionMinutes: 1440 },
  LOW: { responseMinutes: 1440, resolutionMinutes: 4320 },
};

export function slaTargetFor(severity: ActionSeverity) {
  return slaPolicyBySeverity[severity];
}

export function deadlineFrom(value: Date, hours: number): Date {
  return new Date(value.getTime() + hours * 60 * 60 * 1000);
}

export function isActionOverdue(item: Pick<ActionCenterItem, "dueAt">, now = new Date()): boolean {
  return Boolean(item.dueAt && new Date(item.dueAt).getTime() < now.getTime());
}

const dueTime = (item: ActionCenterItem) => (item.dueAt ? new Date(item.dueAt).getTime() : Number.POSITIVE_INFINITY);
export function sortActionItems(items: ActionCenterItem[], now = new Date()): ActionCenterItem[] {
  return [...items].sort((left, right) => severityWeight[right.severity] - severityWeight[left.severity] || Number(isActionOverdue(right, now)) - Number(isActionOverdue(left, now)) || dueTime(left) - dueTime(right) || left.createdAt.localeCompare(right.createdAt));
}

const isClosed = (item: ActionCenterItem) => item.workflow?.status === "RESOLVED";
export type ActionAsk = { view: string; kind: string; q: string; page: number; size: number; me: number };
/** The counts are for all open work; the list is what was asked for. */
export function actionPage(items: ActionCenterItem[], ask: ActionAsk, now = new Date()) {
  const open = items.filter((item) => !isClosed(item)), isMine = (item: ActionCenterItem) => item.workflow?.assignedTo?.id === ask.me;
  const kinds = new Map<string, { title: string; category: string; count: number; late: number; weight: number }>(), money: Record<string, number> = {};
  for (const item of open) {
    const kind = kinds.get(item.title) ?? { title: item.title, category: item.category, count: 0, late: 0, weight: 0 };
    kind.count += 1;
    if (isActionOverdue(item, now)) kind.late += 1;
    kind.weight = Math.max(kind.weight, severityWeight[item.severity]);
    kinds.set(item.title, kind);
    if (item.exposure && item.exposure.amount > 0) money[item.exposure.currency] = (money[item.exposure.currency] ?? 0) + item.exposure.amount;
  }
  const closed = items.filter(isClosed).sort((a, b) => String(b.workflow?.resolvedAt).localeCompare(String(a.workflow?.resolvedAt)));
  const q = ask.q.slice(0, 120).toLowerCase(), view = ask.view === "closed" ? closed : sortActionItems(ask.view === "mine" ? open.filter(isMine) : open, now);
  const found = view.filter((item) => (!ask.kind || item.title === ask.kind) && (!q || [item.title, item.subject, item.summary].join(" ").toLowerCase().includes(q)));
  const pages = Math.max(1, Math.ceil(found.length / ask.size)), page = Math.min(Math.max(1, Math.floor(ask.page) || 1), pages);
  return {
    checkedAt: now.toISOString(), open: open.length, late: open.filter((item) => isActionOverdue(item, now)).length, mine: open.filter(isMine).length, money,
    kinds: [...kinds.values()].sort((a, b) => b.weight - a.weight || b.count - a.count).map(({ weight: _weight, ...kind }) => kind),
    found: found.length, page,
    items: found.slice((page - 1) * ask.size, page * ask.size).map((item) => ({
      id: item.workflow?.id ?? null, title: item.title, category: item.category, subject: item.subject, says: item.summary, money: item.exposure, since: item.createdAt, dueAt: item.dueAt, late: !isClosed(item) && isActionOverdue(item, now),
      href: item.detailHref, action: item.actionLabel, byNote: CLOSED_BY_NOTE.has(item.sourceType), mine: isMine(item), owner: item.workflow?.assignedTo ? item.workflow.assignedTo.name || "Administrator" : null, closedAt: item.workflow?.resolvedAt ?? null, note: item.workflow?.resolutionNote ?? null,
    })),
  };
}

export function normalizeSeverity(value: unknown, fallback: ActionSeverity = "MEDIUM"): ActionSeverity {
  const severity = String(value || "").trim().toUpperCase();
  if (severity === "CRITICAL" || severity === "ERROR") return "CRITICAL";
  if (severity === "HIGH") return "HIGH";
  if (severity === "MEDIUM" || severity === "WARNING" || severity === "WARN") return "MEDIUM";
  if (severity === "LOW" || severity === "INFO") return "LOW";
  return fallback;
}
