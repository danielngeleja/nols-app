/**
 * What the admin's visit queue adds to a request: who could go, best first,
 * and how far the partner it was given to has come. Read only.
 */
import { parseSalesLines } from "./salesLines.js";
import { CLOSED_LEAD_STATUSES, isContractEarning } from "./salesPartner.js";
import { OWNER_ACTION } from "./salesEventCredit.js";
import { VISIT_FOLLOW_UP_HOURS } from "./salesVisitRequests.js";

const HOUR_MS = 3_600_000;
export const hoursSince = (at: Date | string, now: Date) => Math.max(0, Math.floor((now.getTime() - new Date(at).getTime()) / HOUR_MS));

export type VisitPartner = { code: string; name: string; region: string | null; near: boolean; knows: boolean; /** Their event link brought this owner. */ sent: boolean; toCall: number };

/** Someone already working with this owner, then whoever's link brought them, then the owner's region, then whoever has the fewest owners still to call. */
export function rankPartners(partners: VisitPartner[]) {
  return [...partners].sort((a, b) => Number(b.knows) - Number(a.knows) || Number(b.sent) - Number(a.sent) || Number(b.near) - Number(a.near) || a.toCall - b.toCall || a.name.localeCompare(b.name));
}

/** The partners assignVisitRequest would accept for this request. */
export async function visitPartners(db: any, request: { regionId: number | null; contactPhoneNormalized: string }, now = new Date(), sentBy: number | null = null): Promise<VisitPartner[]> {
  const rows = await db.salesPartnerProfile.findMany({
    where: { status: "ACTIVE" },
    select: {
      id: true, agentCode: true, regionId: true, salesLines: true,
      user: { select: { name: true, fullName: true, suspendedAt: true, isDisabled: true } },
      contracts: { orderBy: { startsAt: "desc" }, take: 5, select: { status: true, startsAt: true, expiresAt: true } },
    },
  });
  const able = rows.filter((p: any) => !p.user?.suspendedAt && !p.user?.isDisabled && p.contracts.some((c: any) => isContractEarning(c, now))
    && parseSalesLines(p.salesLines).some((line) => line !== "TOURS"));
  if (!able.length) return [];
  const [regions, working, given] = await Promise.all([
    db.salesRegion.findMany({ select: { id: true, name: true } }),
    db.salesLead.findMany({ where: { contactPhoneNormalized: request.contactPhoneNormalized, status: { notIn: [...CLOSED_LEAD_STATUSES] } }, select: { salesPartnerId: true } }),
    db.salesVisitRequest.findMany({ where: { status: "ASSIGNED", assignedPartnerId: { in: able.map((p: any) => p.id) }, leadId: { not: null } }, orderBy: { id: "desc" }, take: 2000, select: { assignedPartnerId: true, leadId: true } }),
  ]);
  const fresh = given.length ? await db.salesLead.findMany({ where: { id: { in: given.map((g: any) => g.leadId) }, status: "NEW" }, select: { id: true } }) : [];
  const uncalled = new Set(fresh.map((l: any) => l.id)), regionName = new Map(regions.map((r: any) => [r.id, r.name])), knows = new Set(working.map((l: any) => l.salesPartnerId));
  return rankPartners(able.map((p: any) => ({
    code: p.agentCode, name: p.user?.fullName || p.user?.name || p.agentCode, region: (regionName.get(p.regionId) as string) ?? null,
    near: request.regionId != null && p.regionId === request.regionId, knows: knows.has(p.id), sent: p.id === sentBy,
    toCall: given.filter((g: any) => g.assignedPartnerId === p.id && uncalled.has(g.leadId)).length,
  })));
}

/** The event page each request came from, and the partner whose link opened it. */
export async function visitOrigins(db: any, rows: Array<{ id: number; createdAt: Date }>): Promise<Map<number, { event: string; partnerId: number | null }>> {
  const out = new Map<number, { event: string; partnerId: number | null }>();
  if (!rows.length || !db.salesEvent) return out;
  try {
    const wanted = new Set(rows.map((r) => r.id)), first = new Date(Math.min(...rows.map((r) => new Date(r.createdAt).getTime())));
    const notes = (await db.auditLog.findMany({ where: { action: OWNER_ACTION, entity: "SALES_EVENT", createdAt: { gte: first } }, select: { entityId: true, afterJson: true }, orderBy: { id: "desc" }, take: 5000 })).filter((n: any) => wanted.has(Number(n.afterJson?.visitRequestId)));
    const events = notes.length ? await db.salesEvent.findMany({ where: { id: { in: [...new Set(notes.map((n: any) => n.entityId))] } }, select: { id: true, name: true } }) : [];
    const name = new Map<number, string>(events.map((e: any) => [e.id, e.name]));
    for (const n of notes) out.set(Number(n.afterJson.visitRequestId), { event: name.get(n.entityId) ?? "an event", partnerId: Number(n.afterJson.partnerId) || null });
  } catch (error: any) { console.warn("[visit-requests] origins unavailable:", error?.code || error?.message); }
  return out;
}

/** GIVEN, then CALLED, VISITED and JOINED; ENDED when the partner let it go. */
export type VisitStage = "GIVEN" | "CALLED" | "VISITED" | "JOINED" | "ENDED";
export type VisitProgress = { stage: VisitStage; late: boolean; visitedAt: Date | null; joinedAt: Date | null; why: string | null } & Contact;
/** What the partner has recorded with this owner. */
export type Contact = { calledAt: Date | null; followedUpAt: Date | null; nextAt: Date | null; /** Their latest words. */ last: { text: string; at: Date } | null };
const NO_CONTACT: Contact = { calledAt: null, followedUpAt: null, nextAt: null, last: null };
const REACHED = ["CALL", "MEETING"], FOLLOWED = [...REACHED, "FOLLOW_UP", "EMAIL", "PROPOSAL_SENT", "DOCUMENT_RECEIVED"];

/** Called is the first time they spoke; anything done with the owner after that is a follow-up. Oldest first. */
export function contactOf(activities: Array<{ type: string; description: string; createdAt: Date; createdById: number }>, partnerUserId: number | null, nextAt: Date | null = null): Contact {
  const called = activities.find((a) => REACHED.includes(a.type));
  const followed = activities.filter((a) => a !== called && FOLLOWED.includes(a.type)).at(-1);
  const said = activities.filter((a) => a.createdById === partnerUserId && a.type !== "STATUS_CHANGED").at(-1);
  // Called can also be set by hand, as the lead's status; then that is when it happened.
  const moved = activities.find((a) => a.type === "STATUS_CHANGED" && /from NEW to (?!LOST|CANCELLED)/.test(a.description));
  return { calledAt: called?.createdAt ?? moved?.createdAt ?? null, followedUpAt: followed?.createdAt ?? null, nextAt, last: said ? { text: said.description.slice(0, 200), at: said.createdAt } : null };
}

export function progressOf(lead: { status: string; lostReason: string | null; convertedAt?: Date | null } | undefined, visitedAt: Date | null, assignedAt: Date | string | null, now: Date, contact: Contact = NO_CONTACT): VisitProgress {
  const status = lead?.status ?? "NEW";
  const stage: VisitStage = status === "CONVERTED" ? "JOINED" : status === "LOST" || status === "CANCELLED" ? "ENDED" : visitedAt ? "VISITED" : status === "NEW" && !contact.calledAt ? "GIVEN" : "CALLED";
  return { ...contact, stage, visitedAt, joinedAt: stage === "JOINED" ? lead?.convertedAt ?? null : null, why: stage === "ENDED" ? lead?.lostReason ?? null : null, late: stage === "GIVEN" && assignedAt != null && hoursSince(assignedAt, now) >= VISIT_FOLLOW_UP_HOURS };
}

/** Progress by lead id, for the requests already given to a partner. */
export async function visitProgress(db: any, rows: Array<{ leadId: number | null; assignedAt: Date | null }>, now = new Date()): Promise<Map<number, VisitProgress>> {
  const given = rows.filter((r): r is { leadId: number; assignedAt: Date | null } => r.leadId != null), ids = given.map((r) => r.leadId);
  if (!ids.length) return new Map();
  const [leads, visits, activities] = await Promise.all([
    db.salesLead.findMany({ where: { id: { in: ids } }, select: { id: true, status: true, lostReason: true, convertedAt: true, nextFollowUpAt: true, salesPartner: { select: { userId: true } } } }),
    db.salesLeadVisit.findMany({ where: { leadId: { in: ids }, status: "VERIFIED" }, orderBy: { id: "asc" }, select: { leadId: true, capturedAt: true } }).catch(() => []),
    db.salesLeadActivity.findMany({ where: { leadId: { in: ids } }, orderBy: { id: "asc" }, select: { leadId: true, type: true, description: true, createdAt: true, createdById: true } }).catch(() => []),
  ]);
  const byId = new Map<number, any>(leads.map((l: any) => [l.id, l])), seen = new Map<number, Date>(visits.map((v: any) => [v.leadId, v.capturedAt]));
  const done = new Map<number, any[]>();
  for (const a of activities as any[]) done.set(a.leadId, [...(done.get(a.leadId) ?? []), a]);
  return new Map(given.map((r) => {
    const lead = byId.get(r.leadId);
    return [r.leadId, progressOf(lead, seen.get(r.leadId) ?? null, r.assignedAt, now, contactOf(done.get(r.leadId) ?? [], lead?.salesPartner?.userId ?? null, lead?.nextFollowUpAt ?? null))];
  }));
}
