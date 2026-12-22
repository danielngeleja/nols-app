/**
 * Problems on a long stay (docs/LONG_STAY_RENTALS.md 3.3, step 7).
 *
 * A report is never free text alone: the reporter picks a reason from this
 * list and adds a short note. The reason decides what happens:
 *
 *  - ISSUE      day-to-day trouble (repairs, noise, late rent). Nothing is
 *               frozen; NoLSAF follows up and closes it with an outcome.
 *  - HOLD       the move-in itself failed (no keys, wrong home, no balance).
 *               The tenancy and the first month freeze until an admin decides.
 *  - EMERGENCY  danger to a person or illegal use. The reporter is shown the
 *               police number at once; NoLSAF is alerted as critical and the
 *               landlord's payout waits for review. The tenancy is not frozen,
 *               so nobody is punished before the facts are known.
 *
 * Admin outcomes are limited to the ones that fit the reason, so a decision
 * always answers what was reported.
 */
import { randomBytes } from "node:crypto";
import { z } from "zod";
import { moveTenancy, TenancyError, type TenancySide } from "./tenancyService.js";
import { withPayoutHeld } from "./payoutStop.js";

import { EMERGENCY_NUMBER, HOLD_OUTCOMES, ISSUE_DEFAULT, ISSUE_OUTCOMES, landlordMayKnow, PROBLEM_REASONS, problemLabel, reasonOf, reportableReasons, type HoldOutcome, type IssueOutcome, type ProblemSeverity, type Reason } from "./problemReasons.js";

export { EMERGENCY_NUMBER, HOLD_OUTCOMES, ISSUE_OUTCOMES, landlordMayKnow, PROBLEM_REASONS, problemLabel, reportableReasons };
export type { HoldOutcome, IssueOutcome, ProblemSeverity, Reason };
export const reportSchema = z.object({
  code: z.string().trim().min(2).max(40),
  /** A short account in the reporter's words. */
  note: z.string().trim().min(10).max(500),
}).strict();

// ---------- Reporting ----------

const REPORT_EVENT = "ISSUE_REPORTED";
const CLOSE_EVENT = "ISSUE_RESOLVED";
const MAX_OPEN_REPORTS = 5;

function newReportRef() {
  return `rp_${randomBytes(9).toString("base64url")}`;
}

export type OpenReport = { ref: string; tenancyId: number; code: string; label: string; severity: ProblemSeverity; side: string; note: string; at: string; outcomes: Array<{ code: string; label: string }> };

/** Open (unresolved) ISSUE and EMERGENCY reports, newest first, for the given tenancies or all. */
export async function openReports(db: any, tenancyIds?: number[]): Promise<OpenReport[]> {
  const where = tenancyIds ? { tenancyId: { in: tenancyIds } } : {};
  const [reports, closes] = await Promise.all([
    db.tenancyEvent.findMany({ where: { ...where, type: REPORT_EVENT }, orderBy: { id: "desc" }, take: 2000, select: { tenancyId: true, actorRole: true, data: true, createdAt: true } }),
    db.tenancyEvent.findMany({ where: { ...where, type: CLOSE_EVENT }, take: 4000, select: { data: true } }),
  ]);
  const closed = new Set(closes.map((c: any) => c.data?.ref).filter(Boolean));
  return reports
    .filter((r: any) => r.data?.ref && !closed.has(r.data.ref))
    .map((r: any) => {
      const reason = reasonOf(r.data.code);
      return {
        ref: r.data.ref,
        tenancyId: r.tenancyId,
        code: r.data.code,
        label: reason?.label ?? r.data.code,
        severity: (reason?.severity ?? "ISSUE") as ProblemSeverity,
        side: r.actorRole,
        note: r.data.note ?? "",
        at: new Date(r.createdAt).toISOString(),
        outcomes: (reason?.outcomes ?? ISSUE_DEFAULT).map((o) => ({ code: o, label: ISSUE_OUTCOMES[o as IssueOutcome] ?? o })),
      };
    });
}

/**
 * A party reports a problem. HOLD freezes the tenancy (DISPUTED); ISSUE and
 * EMERGENCY are recorded for NoLSAF to follow up. Returns what happened.
 */
export async function reportProblem(db: any, tenancy: any, side: TenancySide, userId: number, input: { code: string; note: string }, now = new Date()) {
  const reason = reasonOf(input.code);
  if (!reason || reason.side !== side) throw new TenancyError("Choose what the problem is.");
  if (!reason.when.includes(tenancy.status) || (tenancy.status === "DISPUTED" && reason.severity === "HOLD")) {
    throw new TenancyError("This problem cannot be reported at this stage of the tenancy.", 409);
  }
  const ref = newReportRef();
  const data = { ref, code: input.code, note: input.note, side, statusBefore: tenancy.status };

  if (reason.severity === "HOLD") {
    await withPayoutHeld(db, tenancy, reason.label, userId, side, (tx, hold) =>
      moveTenancy(tx, tenancy, "DISPUTED", side, userId, { disputedAt: now, ...hold }, { ...data, reason: `${reason.label}: ${input.note}` }));
    return { ref, severity: reason.severity, label: reason.label, frozen: true };
  }

  const open = (await openReports(db, [tenancy.id])).length;
  if (open >= MAX_OPEN_REPORTS) throw new TenancyError("NoLSAF is already following up several reports on this tenancy. Add to them by message.", 429);
  await db.tenancyEvent.create({ data: { tenancyId: tenancy.id, actorId: userId, actorRole: side, type: REPORT_EVENT, data } });
  // Danger: the money waits until NoLSAF has looked, but the tenancy runs on.
  if (reason.severity === "EMERGENCY") {
    await withPayoutHeld(db, tenancy, reason.label, userId, side, async (tx, hold) => {
      if (hold.payoutStatus) await tx.tenancy.updateMany({ where: { id: tenancy.id, payoutStatus: { in: ["HELD", "READY", "APPROVED"] } }, data: hold });
    });
  }
  return { ref, severity: reason.severity, label: reason.label, frozen: false };
}

// ---------- Deciding ----------

/** The reason behind the current dispute, from its STATUS_DISPUTED event (null for older free-text disputes). */
export async function currentDisputeReason(db: any, tenancyId: number): Promise<{ code: string | null; label: string | null; note: string | null; side: string | null; statusBefore: string | null; aboutHome: boolean; outcomes: HoldOutcome[] } | null> {
  const event = await db.tenancyEvent.findFirst({ where: { tenancyId, type: "STATUS_DISPUTED" }, orderBy: { id: "desc" }, select: { actorRole: true, data: true } });
  if (!event) return null;
  const code: string | null = event.data?.code ?? null;
  const reason = code ? reasonOf(code) : null;
  return {
    code,
    label: reason?.label ?? (code ? code : null),
    note: event.data?.note ?? event.data?.reason ?? null,
    side: event.actorRole ?? null,
    statusBefore: event.data?.statusBefore ?? null,
    aboutHome: Boolean(reason?.aboutHome),
    // A frozen issue (or an admin freeze) can end any of the three ways.
    outcomes: reason?.severity === "HOLD" ? (reason.outcomes as HoldOutcome[]) : (Object.keys(HOLD_OUTCOMES) as HoldOutcome[]),
  };
}

/** Refuses an admin decision that does not answer the reported reason. */
export function holdDecisionRefusal(
  dispute: { code: string | null; outcomes: HoldOutcome[] } | null,
  decision: { outcome?: string; to: string; payout: string },
): string | null {
  if (!dispute?.code) return null; // older free-text dispute: any decision
  if (!decision.outcome) return "Choose an outcome that answers the problem reported.";
  const outcome = decision.outcome as HoldOutcome;
  if (!dispute.outcomes.includes(outcome)) return "That outcome does not fit the problem reported.";
  const rule = HOLD_OUTCOMES[outcome];
  if (!rule.to.includes(decision.to)) return "That outcome does not fit where the tenancy goes.";
  if (rule.payout !== decision.payout) return "That outcome does not fit what happens to the first month.";
  return null;
}

/**
 * Closes an ISSUE or EMERGENCY report with an outcome that fits its reason.
 * FREEZE turns it into a dispute (the tenancy and first month freeze).
 */
export async function closeReport(db: any, tenancy: any, adminId: number, input: { ref: string; outcome: string; note: string }, now = new Date()) {
  const report = (await openReports(db, [tenancy.id])).find((r) => r.ref === input.ref);
  if (!report) throw new TenancyError("This report is already closed.", 409);
  if (!report.outcomes.some((o) => o.code === input.outcome)) throw new TenancyError("That outcome does not fit the problem reported.");
  if (input.outcome === "FREEZE") {
    if (!["RESERVED", "MOVE_IN", "ACTIVE", "ENDING", "OVERDUE"].includes(tenancy.status)) throw new TenancyError("This tenancy cannot be frozen now.", 409);
    await withPayoutHeld(db, tenancy, report.label, adminId, "ADMIN", (tx, hold) =>
      moveTenancy(tx, tenancy, "DISPUTED", "ADMIN", adminId, { disputedAt: now, ...hold },
        { ref: report.ref, code: report.code, note: report.note, side: report.side, statusBefore: tenancy.status, reason: `${report.label}: ${report.note}` }));
  }
  await db.tenancyEvent.create({ data: { tenancyId: tenancy.id, actorId: adminId, actorRole: "ADMIN", type: CLOSE_EVENT, data: { ref: report.ref, code: report.code, outcome: input.outcome, note: input.note } } });
  return { report, frozen: input.outcome === "FREEZE" };
}

/** Words for a tenancy event that reports, freezes or decides a problem (null for any other event). */
export function problemOfEvent(event: { type: string; fromStatus?: string | null; actorRole?: string; data?: any }) {
  const d = event.data ?? {};
  const reason = d.code ? reasonOf(String(d.code)) : null;
  if (event.type === "ISSUE_REPORTED" || (event.type === "STATUS_DISPUTED")) {
    return { kind: "REPORT" as const, ref: d.ref ?? null, label: reason?.label ?? (d.reason ? "Problem reported" : "Tenancy frozen"), severity: reason?.severity ?? "HOLD", note: d.note ?? d.reason ?? null, frozen: event.type === "STATUS_DISPUTED" };
  }
  if (event.type === "ISSUE_RESOLVED") {
    return { kind: "OUTCOME" as const, ref: d.ref ?? null, label: reason?.label ?? null, outcome: ISSUE_OUTCOMES[d.outcome as IssueOutcome] ?? d.outcome ?? null, note: d.note ?? null };
  }
  if (event.type.startsWith("STATUS_") && event.fromStatus === "DISPUTED" && event.actorRole === "ADMIN") {
    const rule = d.outcome ? HOLD_OUTCOMES[d.outcome as HoldOutcome] : null;
    const payout = d.payout === "READY" ? "Landlord paid" : d.payout === "REFUND_DUE" ? "Tenant refunded" : d.payout === "REVIEW" ? "Money held for review" : null;
    return { kind: "DECISION" as const, ref: null, label: null, outcome: rule?.label ?? "Decided by NoLSAF", payout, reinspect: Boolean(d.reinspect), note: d.note ?? null };
  }
  return null;
}

export const closeReportSchema = z.object({
  ref: z.string().regex(/^rp_[A-Za-z0-9_-]{8,20}$/),
  outcome: z.enum(Object.keys(ISSUE_OUTCOMES) as [IssueOutcome, ...IssueOutcome[]]),
  note: z.string().trim().min(10).max(500),
}).strict();

export type { TenancySide };
