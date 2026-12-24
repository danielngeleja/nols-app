import { adminRecordReferenceOrNull, type AdminRecordKind } from "./adminRecordReference.js";
import { entityRecord, readTrail, type TrailRow } from "./auditTrail.js";

/**
 * The admin home feed: who did what, to which record, by name. Raw audit details
 * stay on the server; the page gets a name and an opaque reference only.
 */
export type ActivitySubject = { kind: AdminRecordKind; ref: string | null; name: string | null };
export type ActivityItem = { action: string; at: Date; by: { me: boolean; name: string | null } | null; subject: ActivitySubject | null; support?: boolean };

/** Details were saved as JSON, as JSON text, or as a plain sentence. */
export function activityDetails(details: unknown): Record<string, unknown> {
  let value = details;
  if (typeof value === "string") {
    try { value = JSON.parse(value); } catch { return {}; }
  }
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

const rowId = (value: unknown) => {
  const id = Number(value);
  return Number.isInteger(id) && id > 0 ? id : null;
};
const personName = (user: any) => String(user?.fullName || user?.name || "").trim() || null;
const unique = (ids: Array<number | null>) => [...new Set(ids.filter((id): id is number => id != null))];

export async function recentAdminActivity(db: any, viewerId: number, take: number, mine = false): Promise<ActivityItem[]> {
  const { rows } = await readTrail(db, { ...(mine ? { adminId: viewerId } : {}), quiet: true, details: true, take });
  return nameActivity(db, viewerId, rows.slice(0, take));
}

/** Puts names and opaque references on audit rows. */
export async function nameActivity(db: any, viewerId: number, rows: TrailRow[]): Promise<ActivityItem[]> {
  if (!rows.length) return [];

  const read = rows.map((row) => {
    const details = activityDetails(row.details), about = entityRecord(row), of = (kind: AdminRecordKind) => (about?.kind === kind ? about.id : null);
    return { row, targetId: row.targetUserId ?? of("user"), agentId: of("agent"), propertyId: rowId(details.propertyId) ?? of("property"), bookingId: rowId(details.bookingId) ?? of("booking"), invoiceId: rowId(details.invoiceId) ?? of("owner-invoice") };
  });
  const propertyIds = unique(read.map((item) => item.propertyId));
  const targetIds = unique(read.map((item) => item.targetId)), agentIds = unique(read.map((item) => item.agentId));
  const userIds = unique([...rows.map((row) => row.adminId), ...targetIds]);
  const [properties, users, agents] = await Promise.all([
    propertyIds.length ? db.property.findMany({ where: { id: { in: propertyIds } }, select: { id: true, title: true } }) : [],
    userIds.length ? db.user.findMany({ where: { id: { in: userIds } }, select: { id: true, fullName: true, name: true, role: true } }) : [],
    targetIds.length || agentIds.length ? db.agent.findMany({ where: { OR: [{ userId: { in: targetIds } }, { id: { in: agentIds } }] }, select: { id: true, userId: true, user: { select: { fullName: true, name: true } } } }) : [],
  ]);
  const propertyById = new Map<number, any>(properties.map((item: any) => [item.id, item]));
  const userById = new Map<number, any>(users.map((item: any) => [item.id, item]));
  const agentByUser = new Map<number, any>(agents.map((item: any) => [item.userId, item])), agentById = new Map<number, any>(agents.map((item: any) => [item.id, item]));

  const subject = (kind: AdminRecordKind, id: number | null, name: string | null): ActivitySubject => ({ kind, ref: id ? adminRecordReferenceOrNull(kind, id) : null, name });

  return read.map(({ row, targetId, agentId, propertyId, bookingId, invoiceId }) => {
    let about: ActivitySubject | null = null;
    const target = targetId ? userById.get(targetId) : null;
    // In a support session the account that was opened is what matters.
    if (propertyId && !row.support) {
      // A property removed since keeps no link and no guessed name.
      const property = propertyById.get(propertyId);
      about = subject("property", property ? propertyId : null, String(property?.title || "").trim() || null);
    } else if (target) {
      const agent = target.role === "AGENT" ? agentByUser.get(target.id) : null;
      about = target.role === "OWNER" ? subject("owner", target.id, personName(target))
        : target.role === "DRIVER" ? subject("driver", target.id, personName(target))
        : agent ? subject("agent", agent.id, personName(target))
        : subject("user", target.role === "ADMIN" ? null : target.id, personName(target));
    } else if (agentId) about = subject("agent", agentById.has(agentId) ? agentId : null, personName(agentById.get(agentId)?.user));
    else if (bookingId) about = subject("booking", bookingId, null);
    else if (invoiceId) about = subject("owner-invoice", invoiceId, null);
    return {
      action: row.action,
      at: row.createdAt,
      by: row.adminId ? { me: row.adminId === viewerId, name: row.adminId === viewerId ? null : personName(userById.get(row.adminId)) } : null,
      subject: about,
      ...(row.support ? { support: true } : {}),
    };
  });
}
