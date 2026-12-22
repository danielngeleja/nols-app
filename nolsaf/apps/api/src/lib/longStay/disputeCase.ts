/**
 * A frozen tenancy as a case with two sides (docs/LONG_STAY_RENTALS.md 3.3).
 *
 *  - the other side may answer once, and has REPLY_HOURS before NoLSAF may
 *    decide against them;
 *  - NoLSAF decides within DECISION_WORKING_DAYS; a late case alerts admins;
 *  - reports of danger, harassment or money stay private: the other side is
 *    not asked and is not told what was reported.
 *
 * Everything is read from the append-only tenancy events; nothing here is a
 * new table or column.
 */
import { z } from "zod";
import { mayAskOtherSide, problemLabel } from "./problemReasons.js";

export const REPLY_HOURS = 48;
export const DECISION_WORKING_DAYS = 5;
export const REPLY_EVENT = "DISPUTE_REPLY";
export const LATE_EVENT = "DISPUTE_LATE_ALERT";
const HOUR = 3_600_000;

export const replySchema = z.object({ text: z.string().trim().min(10).max(1000) }).strict();

type Side = "TENANT" | "LANDLORD";
type CaseEvent = { type: string; actorRole: string; createdAt: Date; data?: any };
export type DisputeCase = {
  label: string | null;
  /** Who reported it, also when an admin froze their report. */
  reporter: Side | null;
  /** Who is asked to answer; null when the report is private or has no known reason. */
  respondent: Side | null;
  openedAt: Date;
  replyBy: Date | null;
  reply: { text: string; at: Date } | null;
  decideBy: Date;
  lateAlerted: boolean;
};

/** The same time of day, that many Monday-to-Friday days later, in Tanzania. */
export function addWorkingDays(from: Date, days: number): Date {
  const date = new Date(from);
  let left = days;
  while (left > 0) {
    date.setTime(date.getTime() + 24 * HOUR);
    const weekday = new Date(date.getTime() + 3 * HOUR).getUTCDay();
    if (weekday !== 0 && weekday !== 6) left -= 1;
  }
  return date;
}

/** The current freeze, from events in the order they happened. */
export function disputeCaseOf(events: CaseEvent[]): DisputeCase | null {
  let start = -1;
  events.forEach((event, index) => { if (event.type === "STATUS_DISPUTED") start = index; });
  if (start < 0) return null;
  const opened = events[start];
  const after = events.slice(start + 1);
  const code = typeof opened.data?.code === "string" ? opened.data.code : null;
  const side = opened.data?.side ?? opened.actorRole;
  const reporter: Side | null = side === "TENANT" || side === "LANDLORD" ? side : null;
  const openedAt = new Date(opened.createdAt);
  const respondent = reporter && mayAskOtherSide(code) ? (reporter === "TENANT" ? "LANDLORD" : "TENANT") : null;
  const reply = respondent ? after.find((event) => event.type === REPLY_EVENT && event.actorRole === respondent) : undefined;
  return {
    label: problemLabel(code),
    reporter,
    respondent,
    openedAt,
    replyBy: respondent ? new Date(openedAt.getTime() + REPLY_HOURS * HOUR) : null,
    reply: reply ? { text: String(reply.data?.text ?? ""), at: new Date(reply.createdAt) } : null,
    decideBy: addWorkingDays(openedAt, DECISION_WORKING_DAYS),
    lateAlerted: after.some((event) => event.type === LATE_EVENT),
  };
}

/** The current case of each given tenancy. Callers pass only frozen tenancies. */
export async function loadDisputeCases(db: any, tenancyIds: number[]): Promise<Map<number, DisputeCase>> {
  const cases = new Map<number, DisputeCase>();
  if (!tenancyIds.length) return cases;
  const events = await db.tenancyEvent.findMany({
    where: { tenancyId: { in: tenancyIds }, type: { in: ["STATUS_DISPUTED", REPLY_EVENT, LATE_EVENT] } },
    orderBy: { id: "asc" },
    select: { tenancyId: true, type: true, actorRole: true, data: true, createdAt: true },
  });
  for (const id of tenancyIds) {
    const found = disputeCaseOf(events.filter((event: any) => event.tenancyId === id));
    if (found) cases.set(id, found);
  }
  return cases;
}

/** What one side sees. The other side's words are never shown; a private report has no label for them. */
export function disputeViewFor(found: DisputeCase | null | undefined, side: Side) {
  if (!found) return null;
  const mine = found.reporter === side;
  const asked = found.respondent === side;
  return {
    label: mine || asked ? found.label : null,
    mine,
    canReply: asked && !found.reply,
    replyBy: asked ? found.replyBy : null,
    replied: asked && found.reply ? found.reply : null,
    decideBy: found.decideBy,
  };
}

/**
 * Refuses a decision against a side that still has time to answer. A decision
 * that lets the booking continue and frees the payout harms nobody, and an
 * admin who already heard the other side can say so.
 */
export function unheardRefusal(found: DisputeCase | null | undefined, decision: { to: string; payout: string; heard?: boolean }, now = new Date()): string | null {
  if (!found?.respondent || found.reply || !found.replyBy || now >= found.replyBy || decision.heard) return null;
  if (!["CANCELLED", "ENDED"].includes(decision.to) && decision.payout === "READY") return null;
  return `The ${found.respondent.toLowerCase()} has not answered yet and still has time. Wait for the answer, or confirm that you spoke to them.`;
}

/** Worker: cases past the decision time, each alerted once. */
export async function alertLateDisputes(db: any, now: Date, alert: (tenancy: any, found: DisputeCase) => Promise<unknown>) {
  const rows = await db.tenancy.findMany({
    where: { status: "DISPUTED", disputedAt: { lt: new Date(now.getTime() - DECISION_WORKING_DAYS * 24 * HOUR) } },
    select: { id: true, publicRef: true, propertyId: true }, orderBy: { disputedAt: "asc" }, take: 200,
  });
  const cases = await loadDisputeCases(db, rows.map((row: any) => row.id));
  let late = 0;
  for (const row of rows) {
    const found = cases.get(row.id);
    if (!found || found.lateAlerted || now < found.decideBy) continue;
    await db.tenancyEvent.create({ data: { tenancyId: row.id, actorRole: "SYSTEM", type: LATE_EVENT, data: {} } });
    late += 1;
    await alert(row, found).catch(() => undefined);
  }
  return { late };
}
