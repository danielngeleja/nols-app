import type { ActivitySubject } from "./adminActivityFeed.js";

/**
 * Staff work is saved in two tables: AdminAudit (older admin actions) and
 * AuditLog (everything else). This reads both as one trail, so nothing an
 * administrator did is missing because of where it was written.
 */
export type TrailRow = {
  adminId: number | null; targetUserId: number | null; action: string; details: unknown; createdAt: Date;
  before?: unknown; entity?: string | null; entityId?: number | null; support?: boolean; sealed?: boolean;
  from: { admin: number | null; log: bigint | null };
};
export type TrailAsk = { from?: Date; to?: Date; adminId?: number; quiet?: boolean; details?: boolean; take: number };

/** Machine noise and page counters, not somebody's work. */
const NOISE = ["AUDIT_LOG_ACCESSED", "ANALYTICS_EVENT_SENT", "CLIENT_ERROR", "SERVER_EXCEPTION", "SECURITY_STORE_FALLBACK", "CHECKOUT_STARTED", "SESSION_MOVED", "ADMIN_OTP_SENT", "NO4P_OTP_SENT", "NO4P_OTP_USED"];
const QUIET = ["USER_LOGIN", "USER_LOGOUT", "DOCUMENT_VIEWED", "SECURITY_EVIDENCE_VIEW", "ADMIN_OTP_VERIFIED"];
/** Both tables are written in the same request, a moment apart. */
const SAME_MS = 3_000;

export async function readTrail(db: any, ask: TrailAsk): Promise<{ rows: TrailRow[]; capped: boolean }> {
  const createdAt = ask.from || ask.to ? { createdAt: { ...(ask.from ? { gte: ask.from } : {}), ...(ask.to ? { lt: ask.to } : {}) } } : {}, action = { notIn: ask.quiet ? [...NOISE, ...QUIET] : NOISE }, page = { orderBy: { createdAt: "desc" }, take: ask.take };
  const [admin, log] = await Promise.all([
    db.adminAudit.findMany({ ...page, where: { ...createdAt, action, ...(ask.adminId ? { adminId: ask.adminId } : {}) }, select: { id: true, adminId: true, targetUserId: true, action: true, createdAt: true, ...(ask.details ? { details: true } : {}) } }),
    db.auditLog.findMany({
      ...page, where: { ...createdAt, action, retentionClass: { not: "TECHNICAL" }, ...(ask.adminId ? { actorId: ask.adminId, actorRole: { startsWith: "ADMIN" } } : { OR: [{ actorRole: { startsWith: "ADMIN" } }, { actorRole: { endsWith: ":IMP" } }, { actorRole: "SYSTEM" }] }) },
      select: { id: true, actorId: true, actorRole: true, action: true, entity: true, entityId: true, rowHash: true, createdAt: true, ...(ask.details ? { beforeJson: true, afterJson: true } : {}) },
    }),
  ]);
  // The light read leaves details out, but a support session keeps its administrator there.
  const opened = ask.details ? [] : log.filter((row: any) => String(row.actorRole ?? "").endsWith(":IMP")).map((row: any) => row.id);
  const supporters = new Map<string, any>(opened.length ? (await db.auditLog.findMany({ where: { id: { in: opened } }, select: { id: true, afterJson: true } })).map((row: any) => [String(row.id), row.afterJson]) : []);
  const twins = new Map<string, any[]>(), used = new Set<number>(), key = (who: number | null, what: string) => `${who}|${what}`;
  for (const row of admin) { const at = key(row.adminId, row.action), all = twins.get(at); if (all) all.push(row); else twins.set(at, [row]); }
  const rows: TrailRow[] = log.map((row: any) => {
    const support = String(row.actorRole ?? "").endsWith(":IMP"), twin = support ? undefined : twins.get(key(row.actorId, row.action))?.find((one) => !used.has(one.id) && Math.abs(one.createdAt.getTime() - row.createdAt.getTime()) <= SAME_MS);
    if (twin) used.add(twin.id);
    const saved = Number((row.afterJson ?? supporters.get(String(row.id)))?.supportAdminId);
    return {
      // In a support session the saved actor is the account that was opened, not the person working.
      adminId: support ? (Number.isInteger(saved) && saved > 0 ? saved : null) : row.actorId, targetUserId: support ? row.actorId : twin?.targetUserId ?? null, action: row.action, details: { ...plain(twin?.details), ...plain(row.afterJson) }, before: row.beforeJson, createdAt: row.createdAt,
      entity: row.entity, entityId: row.entityId, support, sealed: Boolean(row.rowHash), from: { admin: twin?.id ?? null, log: row.id },
    };
  });
  for (const row of admin) if (!used.has(row.id)) rows.push({ adminId: row.adminId, targetUserId: row.targetUserId, action: row.action, details: row.details, createdAt: row.createdAt, from: { admin: row.id, log: null } });
  rows.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  return { rows, capped: admin.length === ask.take || log.length === ask.take };
}
/** Merged only when it is a record; a saved sentence stays what it was. */
function plain(value: unknown): Record<string, unknown> {
  if (typeof value === "string") { try { return plain(JSON.parse(value)); } catch { return { note: value }; } }
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

const ENTITY: Record<string, ActivitySubject["kind"]> = { PROPERTY: "property", BOOKING: "booking", USER: "user", OWNER: "user", DRIVER: "user", CUSTOMER: "user", AGENT: "agent", OPERATOR: "agent", INVOICE: "owner-invoice" };
/** "PROPERTY" with 13, or "agent:13", as the record it names. */
export function entityRecord(row: Pick<TrailRow, "entity" | "entityId">): { kind: ActivitySubject["kind"]; id: number } | null {
  const [, name, tail] = /^([A-Za-z]+)(?::(\d+))?$/.exec(String(row.entity ?? "")) ?? [], kind = ENTITY[String(name ?? "").toUpperCase()], id = Number(tail ?? row.entityId);
  return kind && Number.isInteger(id) && id > 0 ? { kind, id } : null;
}
