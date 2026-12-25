/**
 * An owner who read an event's owner page and then listed a place without
 * asking for a visit (docs/SALES_DISTRIBUTION.md, Event stays). It is only
 * counted: nobody signs the place by this, and no commission changes.
 */
import type { Request } from "express";
import { prisma } from "@nolsaf/prisma";
import { audit } from "./audit.js";
import { notifyUser } from "./notifications.js";
import { OWNER_ACTION, eventTablesMissing, isOwnersPage } from "./salesEventCredit.js";

const db = prisma as any;
const WINDOW_MS = 30 * 86_400_000;

/** Never throws: a listing is saved whether or not it can be counted. */
export async function noteEventListing(req: Request, token: unknown, propertyId: number, now = Date.now()): Promise<void> {
  const ownerId = (req as any).user?.id as number | undefined;
  if (!ownerId || typeof token !== "string" || !/^[a-f0-9]{32}$/.test(token) || !db.salesEventOpen) return;
  try {
    const visit = await db.salesPortfolioVisit.findUnique({ where: { token } });
    if (!visit || !isOwnersPage(visit.partnerId) || now - new Date(visit.firstOpenedAt).getTime() > WINDOW_MS) return;
    // The last event page they read.
    const seen = await db.salesEventOpen.findFirst({ where: { visitId: visit.id, propertyId: null }, orderBy: { openedAt: "desc" }, select: { eventId: true } });
    const event = seen ? await db.salesEvent.findFirst({ where: { id: seen.eventId, status: "LIVE" }, select: { id: true, name: true, slug: true } }) : null;
    if (!event) return;
    const partnerId = -1 - visit.partnerId;
    const sender = partnerId > 0 ? await db.salesPartnerProfile.findFirst({ where: { id: partnerId, status: "ACTIVE", distributionEnabled: true, distributionPausedAt: null }, select: { id: true, userId: true } }) : null;
    // Nobody brings themselves.
    const by = sender && sender.userId !== ownerId ? sender : null;
    const told = by ? await db.auditLog.findFirst({ where: { action: OWNER_ACTION, entity: "SALES_EVENT", entityId: event.id, actorId: ownerId }, select: { id: true } }) : null;
    await audit(req, OWNER_ACTION, "SALES_EVENT", null, { propertyId, ownerId, ...(by ? { partnerId: by.id } : {}) }, event.id);
    if (by && !told) await notifyUser(by.userId, "sales_event_owner_listed", { eventName: event.name, actionPath: `/sales/events/${event.slug}?part=owners` });
  } catch (error: any) {
    if (!eventTablesMissing(error)) console.warn("[sales-events] listing not counted:", error?.code || error?.message);
  }
}
