// Rules evaluated from AuditLog rows by the security rules worker
// (docs/SECURITY_CENTRE_SPEC.md, B2). Each rule takes new rows plus a small
// database interface and returns incident candidates; the worker decides
// nothing else. Keeping the rules pure makes every one testable from fixtures.
import type { IncidentCandidate } from "./incidents.js";

export type AuditRow = {
  id: bigint | number | string;
  actorId: number | null;
  actorRole: string | null;
  action: string;
  entity: string;
  entityId: number | null;
  ip: string | null;
  ua: string | null;
  afterJson: any;
  createdAt: Date;
};

export interface RuleDb {
  /** Rows about one user (entity user:<id> or actor <id>) with these actions in [since, until). */
  rowsForUser(userId: number, actions: string[], since: Date, until: Date): Promise<AuditRow[]>;
  /** Rows by one actor with these actions in [since, until). */
  rowsByActor(actorId: number, actions: string[], since: Date, until: Date): Promise<AuditRow[]>;
  /** Admins the privileged rules watch (PRIVILEGED_ADMIN_IDS, else every admin). */
  watchedAdminIds(): Promise<number[]>;
  /** Last successful sign-in per admin. */
  lastSignIns(adminIds: number[]): Promise<Map<number, Date | null>>;
  /** True if this rule closed an incident on this subject within the last `days`. */
  recentlyClosed(ruleKey: string, subjectKey: string, days: number): Promise<boolean>;
}

const HOUR = 3600_000;
const DAY = 24 * HOUR;
const idOf = (r: AuditRow) => String(r.id);
const at = (r: AuditRow) => new Date(r.createdAt).toISOString();

export const CREDENTIAL_CHANGES = [
  "ACCOUNT_PASSWORD_RESET",
  "USER_PASSWORD_CHANGE",
  "USER_2FA_DISABLED",
  "RESET_2FA",
  "EMAIL_CHANGED",
  "CONTACT_CHANGED",
];
export const DESTINATION_CHANGES = ["USER_PAYOUT_DESTINATION_VERIFIED"];
export const WITHDRAWALS = ["OWNER_PAYOUT_WITHDRAWAL_CONFIRMED", "SALES_WITHDRAWAL_CONFIRMED"];
export const SIGN_INS = ["USER_LOGIN", "ADMIN_MFA_VERIFIED"];
export const PRIVILEGED_CHANGES = [
  "ADMIN_PASSKEY_ADDED",
  "ADMIN_PASSKEY_REMOVED",
  "ADMIN_EMAIL_CHANGED",
  "ADMIN_RECOVERY_APPROVED",
  "ADMIN_USER_PROMOTED_TO_ADMIN",
  "ADMIN_USER_DEMOTED_FROM_ADMIN",
];
/** Account changes that are privileged changes when the account is a watched admin. */
export const ADMIN_ACCOUNT_CHANGES = ["USER_PASSWORD_CHANGE", "ACCOUNT_PASSWORD_RESET", "RESET_2FA", "USER_2FA_DISABLED"];
export const IMPERSONATIONS = ["IMPERSONATE_ISSUE", "AGENT_IMPERSONATE_ISSUE", "OWNER_IMPERSONATE_ISSUE"];
export const EXPORTS = [
  "USER_DATA_EXPORT",
  "PAYMENTS_CSV_EXPORT",
  "REPORT_PRINT",
  "OWNER_PAYOUT_RECORD_EXPORTED",
  "NRMS_DISPUTE_EXPORT",
  "COMPANY_PACK_PRINTED",
];
export const STORE_FALLBACKS = ["SECURITY_STORE_FALLBACK"];
export const SESSION_MOVES = ["SESSION_MOVED"];

/** Every action the worker reads. */
export const WATCHED_ACTIONS = [
  ...new Set([
    ...DESTINATION_CHANGES,
    ...WITHDRAWALS,
    ...SIGN_INS,
    ...PRIVILEGED_CHANGES,
    ...ADMIN_ACCOUNT_CHANGES,
    ...IMPERSONATIONS,
    ...EXPORTS,
    ...STORE_FALLBACKS,
    ...SESSION_MOVES,
  ]),
];

/** The user an event is about: entity user:<id>, else a non-admin actor. */
export function subjectUserId(r: AuditRow): number | null {
  const m = /^user:(\d+)$/.exec(String(r.entity || ""));
  if (m) return Number(m[1]);
  const role = String(r.actorRole || "").toUpperCase();
  if (r.actorId && role && !role.startsWith("ADMIN") && role !== "SYSTEM") return r.actorId;
  return null;
}

const succeeded = (r: AuditRow) => r.afterJson?.success !== false;

/** R3: a credential or contact change, then a destination change or withdrawal. */
export async function ruleTakeoverChain(rows: AuditRow[], db: RuleDb, t: Record<string, number>): Promise<IncidentCandidate[]> {
  const out: IncidentCandidate[] = [];
  for (const m of rows.filter((r) => DESTINATION_CHANGES.includes(r.action) || WITHDRAWALS.includes(r.action))) {
    const userId = subjectUserId(m);
    if (!userId) continue;
    const until = new Date(m.createdAt);
    const before = await db.rowsForUser(userId, CREDENTIAL_CHANGES, new Date(until.getTime() - t.windowHours * HOUR), until);
    if (!before.length) continue;
    out.push({
      ruleKey: "R3",
      subjectType: "user",
      subjectKey: `user:${userId}`,
      subjectLabel: `user ${userId}`,
      eventKeys: [idOf(m)],
      auditIds: [...before.map(idOf), idOf(m)],
      summary: {
        userId,
        credentialChanges: before.map((r) => ({ action: r.action, at: at(r), ip: r.ip })),
        moneyEvent: { action: m.action, at: at(m), ip: m.ip },
        windowHours: t.windowHours,
      },
    });
  }
  return out;
}

/** R4: an automatic withdrawal soon after the destination was set or changed. */
export async function ruleNewDestinationCashout(rows: AuditRow[], db: RuleDb, t: Record<string, number>): Promise<IncidentCandidate[]> {
  const out: IncidentCandidate[] = [];
  for (const w of rows.filter((r) => WITHDRAWALS.includes(r.action))) {
    const lane = String(w.afterJson?.lane ?? "").toUpperCase();
    if (!lane || lane === "MANUAL") continue;
    const userId = subjectUserId(w);
    if (!userId) continue;
    const until = new Date(w.createdAt);
    const changes = await db.rowsForUser(userId, DESTINATION_CHANGES, new Date(until.getTime() - t.windowHours * HOUR), until);
    if (!changes.length) continue;
    out.push({
      ruleKey: "R4",
      subjectType: "user",
      subjectKey: `user:${userId}`,
      subjectLabel: `user ${userId}`,
      eventKeys: [idOf(w)],
      auditIds: [...changes.map(idOf), idOf(w)],
      summary: {
        userId,
        lane,
        withdrawal: { action: w.action, at: at(w), amount: w.afterJson?.payable ?? w.afterJson?.total ?? null },
        destinationChangedAt: at(changes[changes.length - 1]),
        windowHours: t.windowHours,
      },
    });
  }
  return out;
}

/** Hour of the day in Dar es Salaam (UTC+3, no daylight saving). */
export const eatHour = (d: Date) => (new Date(d).getUTCHours() + 3) % 24;

/** R5: an admin signs in from a new IP and a new device, or at night (EAT). */
export async function rulePrivilegedSignIn(rows: AuditRow[], db: RuleDb, t: Record<string, number>): Promise<IncidentCandidate[]> {
  const out: IncidentCandidate[] = [];
  const signIns = rows.filter((r) => SIGN_INS.includes(r.action) && r.actorId && succeeded(r));
  if (!signIns.length) return out;
  const watched = new Set(await db.watchedAdminIds());
  for (const s of signIns) {
    if (!watched.has(s.actorId!)) continue;
    const reasons: string[] = [];
    const hour = eatHour(s.createdAt);
    if (hour < t.dayStartHour || hour >= t.dayEndHour) reasons.push(`signed in at ${String(hour).padStart(2, "0")}:00 EAT`);
    const until = new Date(s.createdAt);
    const history = (await db.rowsByActor(s.actorId!, SIGN_INS, new Date(until.getTime() - 90 * DAY), until)).filter(
      (r) => idOf(r) !== idOf(s) && succeeded(r),
    );
    if (history.length) {
      const knownIp = history.some((r) => r.ip && r.ip === s.ip);
      const knownUa = history.some((r) => r.ua && r.ua === s.ua);
      if (!knownIp && !knownUa) reasons.push("new IP and new device");
    }
    if (!reasons.length) continue;
    out.push({
      ruleKey: "R5",
      subjectType: "admin",
      subjectKey: `user:${s.actorId}`,
      subjectLabel: `admin ${s.actorId}`,
      eventKeys: [idOf(s)],
      auditIds: [idOf(s)],
      summary: { adminId: s.actorId, reasons, ip: s.ip, device: s.ua ? s.ua.slice(0, 120) : null, at: at(s) },
    });
  }
  return out;
}

/**
 * R22: a live admin or owner session used from a new network AND a new device.
 * The middleware already decided it was a move and wrote one SESSION_MOVED row
 * per session; this turns each into an incident.
 */
export function ruleSessionMoved(rows: AuditRow[]): IncidentCandidate[] {
  return rows
    .filter((r) => r.action === "SESSION_MOVED" && r.actorId)
    .map((r) => {
      const isOwner = String(r.actorRole || "").toUpperCase() === "OWNER";
      return {
        ruleKey: "R22",
        subjectType: "session",
        subjectKey: `${r.entity || `user:${r.actorId}`}`,
        subjectLabel: `${isOwner ? "owner" : "admin"} ${r.actorId}`,
        eventKeys: [idOf(r)],
        auditIds: [idOf(r)],
        summary: {
          userId: r.actorId,
          role: r.actorRole,
          fromNetwork: r.afterJson?.fromIpPrefix ?? null,
          toNetwork: r.afterJson?.toIpPrefix ?? (r.ip || null),
          device: r.ua ? r.ua.slice(0, 120) : null,
          at: at(r),
        },
      };
    });
}

/** R6: any change to a watched admin's credentials, role or recovery. */
export async function rulePrivilegedChange(rows: AuditRow[], db: RuleDb): Promise<IncidentCandidate[]> {
  const relevant = rows.filter((r) => PRIVILEGED_CHANGES.includes(r.action) || ADMIN_ACCOUNT_CHANGES.includes(r.action));
  if (!relevant.length) return [];
  const watched = new Set(await db.watchedAdminIds());
  const out: IncidentCandidate[] = [];
  for (const r of relevant) {
    // The admin the change is about: entity user:<id>, else whoever did it.
    const m = /^user:(\d+)$/.exec(String(r.entity || ""));
    const target = m ? Number(m[1]) : r.actorId;
    if (!target) continue;
    // A promotion is always recorded: the target is becoming an admin.
    if (r.action !== "ADMIN_USER_PROMOTED_TO_ADMIN" && !watched.has(target)) continue;
    out.push({
      ruleKey: "R6",
      subjectType: "admin",
      subjectKey: `user:${target}`,
      subjectLabel: `admin ${target}`,
      eventKeys: [idOf(r)],
      auditIds: [idOf(r)],
      summary: { adminId: target, action: r.action, by: r.actorId, at: at(r), ip: r.ip },
    });
  }
  return out;
}

/** R7: every impersonation start, recorded per admin. */
export function ruleImpersonation(rows: AuditRow[]): IncidentCandidate[] {
  return rows
    .filter((r) => IMPERSONATIONS.includes(r.action) && r.actorId)
    .map((r) => ({
      ruleKey: "R7",
      subjectType: "admin",
      subjectKey: `user:${r.actorId}`,
      subjectLabel: `admin ${r.actorId}`,
      eventKeys: [idOf(r)],
      auditIds: [idOf(r)],
      summary: { adminId: r.actorId, action: r.action, target: r.entity, at: at(r), ip: r.ip },
    }));
}

/** R11: one admin runs many exports or prints within the window. */
export async function ruleExportSpike(rows: AuditRow[], db: RuleDb, t: Record<string, number>, now = new Date()): Promise<IncidentCandidate[]> {
  const actors = [...new Set(rows.filter((r) => EXPORTS.includes(r.action) && r.actorId).map((r) => r.actorId!))];
  const out: IncidentCandidate[] = [];
  for (const actorId of actors) {
    const recent = await db.rowsByActor(actorId, EXPORTS, new Date(now.getTime() - t.windowMinutes * 60_000), new Date(now.getTime() + 1));
    if (recent.length < t.exports) continue;
    const byAction: Record<string, number> = {};
    for (const r of recent) byAction[r.action] = (byAction[r.action] ?? 0) + 1;
    out.push({
      ruleKey: "R11",
      subjectType: "admin",
      subjectKey: `user:${actorId}`,
      subjectLabel: `user ${actorId}`,
      eventKeys: recent.map(idOf),
      auditIds: recent.slice(-20).map(idOf),
      summary: { actorId, exports: recent.length, windowMinutes: t.windowMinutes, byAction },
    });
  }
  return out;
}

/** R12: security state fell back to process memory in production. */
export function ruleStoreFallback(rows: AuditRow[]): IncidentCandidate[] {
  return rows
    .filter((r) => STORE_FALLBACKS.includes(r.action))
    .map((r) => {
      const instance = String(r.afterJson?.instance || "unknown").slice(0, 100);
      return {
        ruleKey: "R12",
        subjectType: "instance",
        subjectKey: instance,
        subjectLabel: instance,
        eventKeys: [idOf(r)],
        auditIds: [idOf(r)],
        summary: { instance, area: r.afterJson?.area ?? null, reason: r.afterJson?.reason ?? null, mode: r.afterJson?.mode ?? null, at: at(r) },
      };
    });
}

/** R13: posture hashes differ across live instances for longer than the threshold. */
export function ruleConfigDrift(
  fleet: { drift: boolean; instances: Array<{ instance: string; controlsHash: string; revision?: unknown }> },
  driftSince: number | null,
  t: Record<string, number>,
  now = Date.now(),
): IncidentCandidate | null {
  if (!fleet.drift || driftSince == null || now - driftSince < t.minutes * 60_000) return null;
  return {
    ruleKey: "R13",
    subjectType: "fleet",
    subjectKey: "api",
    subjectLabel: `${fleet.instances.length} API instances`,
    summary: {
      since: new Date(driftSince).toISOString(),
      instances: fleet.instances.map((i) => ({ instance: i.instance, controlsHash: i.controlsHash.slice(0, 12), revision: i.revision ?? null })),
    },
  };
}

/** R15: a watched admin who has not signed in for `days`. */
export async function ruleDormantPrivileged(db: RuleDb, t: Record<string, number>, now = new Date()): Promise<IncidentCandidate[]> {
  const ids = await db.watchedAdminIds();
  if (!ids.length) return [];
  const last = await db.lastSignIns(ids);
  const out: IncidentCandidate[] = [];
  for (const id of ids) {
    const when = last.get(id) ?? null;
    if (when && now.getTime() - when.getTime() < t.days * DAY) continue;
    if (await db.recentlyClosed("R15", `user:${id}`, 30)) continue;
    out.push({
      ruleKey: "R15",
      subjectType: "admin",
      subjectKey: `user:${id}`,
      subjectLabel: `admin ${id}`,
      eventKeys: ["dormant"],
      summary: { adminId: id, lastSignIn: when ? when.toISOString() : null, days: t.days },
    });
  }
  return out;
}
