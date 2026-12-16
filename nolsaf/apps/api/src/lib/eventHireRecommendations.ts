import { z } from "zod";
import { EventHireError } from "./eventHire.js";
import { assertSpaceFree, quoteEventRequest } from "./eventHireRequests.js";
import { effectiveEventStatus, eventActorScope, lockEventProperty, type EventActor } from "./eventHireShared.js";
import { publicEventHireView } from "./eventHirePublic.js";
import { buildPropertySlug } from "./publicPropertyDto.js";
import { publishUserNotification } from "./notifications.js";

export const eventVenueSearch = z.object({
  area: z.string().trim().max(100).optional(),
  budget: z.coerce.number().int().positive().max(1_000_000_000).optional(),
}).strict();

export const eventVenueShortlist = z.object({
  propertyIds: z.array(z.number().int().positive()).min(1).max(3).refine(ids => new Set(ids).size === ids.length),
  note: z.string().trim().max(500).optional(),
}).strict();

const packages = ["HALF_DAY", "FULL_DAY", "EVENING"] as const;
const usableStatuses = new Set(["WAITING_OWNER", "OWNER_CONFIRMED", "READY_TO_PAY", "DECLINED", "EXPIRED"]);
const includeProperty = { property: { select: { id: true, title: true, nrmsBookingKey: true, regionName: true, district: true, ward: true, photos: true, photoAreas: true } } };

type VenueMatch = { propertyId: number; slug: string; title: string; location: string; photo: string | null; package: typeof packages[number]; total: number; deposit: number };

async function assignedRequest(db: any, actor: EventActor, reference: string, now: Date) {
  if (actor.kind !== "PARTNER") throw new EventHireError("Request not found.", 404, "NOT_FOUND");
  const row = await db.eventHireRequest.findFirst({ where: { reference, ...eventActorScope(actor) } });
  if (!row) throw new EventHireError("Request not found.", 404, "NOT_FOUND");
  if (new Date(row.startsAt) <= now || !usableStatuses.has(effectiveEventStatus(row, now))) {
    throw new EventHireError("This request is no longer open for venue recommendations.", 409, "CLOSED");
  }
  return row;
}

function approvedAlternatives(row: any, actor: EventActor) {
  return {
    status: "APPROVED",
    propertyId: { not: row.propertyId },
    property: { status: "APPROVED", rentalMode: "NIGHTLY", ownerId: { notIn: [actor.userId, row.clientUserId] } },
  };
}

async function matches(db: any, row: any, offering: any, now: Date, budget?: number): Promise<VenueMatch | null> {
  const listing = publicEventHireView(offering, offering.property);
  if (!listing || !offering.property.nrmsBookingKey) return null;
  const startsAt = new Date(row.startsAt), endsAt = new Date(row.endsAt);
  const options = packages.flatMap(pack => {
    try {
      const quote = quoteEventRequest(offering, {
        propertyId: offering.propertyId, startsAt: startsAt.toISOString(), endsAt: endsAt.toISOString(),
        eventType: row.eventType, people: row.people, seating: row.seating, package: pack, assisted: row.assisted,
      }, now);
      return [{ package: pack, total: quote.total, deposit: quote.deposit }];
    } catch (error) {
      if (!(error instanceof EventHireError)) throw error;
      return [];
    }
  }).sort((a, b) => a.total - b.total);
  const option = options[0];
  if (!option || (budget !== undefined && option.total > budget)) return null;
  try {
    await assertSpaceFree(db, offering.propertyId, startsAt, endsAt, now);
  } catch (error) {
    if (!(error instanceof EventHireError) || error.code !== "UNAVAILABLE") throw error;
    return null;
  }
  const property = offering.property;
  return {
    propertyId: offering.propertyId, slug: buildPropertySlug(property.title, property.nrmsBookingKey), title: property.title,
    location: [property.ward, property.district, property.regionName].filter(Boolean).join(", "),
    photo: listing.photos.find(url => /^https:\/\//i.test(url)) ?? null, ...option,
  };
}

export async function searchEventAlternatives(db: any, actor: EventActor, reference: string, filters: z.infer<typeof eventVenueSearch>, now = new Date()) {
  const row = await assignedRequest(db, actor, reference, now);
  const where = approvedAlternatives(row, actor);
  const area = filters.area;
  const rows = await db.propertyEventHire.findMany({
    where: { ...where, property: { ...where.property, ...(area ? { OR: [
      { ward: { contains: area } }, { district: { contains: area } }, { regionName: { contains: area } },
    ] } : {}) } },
    include: includeProperty, orderBy: { reviewedAt: "desc" }, take: 100,
  });
  const available: VenueMatch[] = [];
  for (let offset = 0; offset < rows.length; offset += 8) {
    const batch = await Promise.all(rows.slice(offset, offset + 8).map((offering: any) => matches(db, row, offering, now, filters.budget)));
    available.push(...batch.filter((item): item is VenueMatch => item !== null));
  }
  return available.sort((a, b) => a.total - b.total).slice(0, 24);
}

export async function sendEventAlternatives(db: any, actor: EventActor, reference: string, input: z.infer<typeof eventVenueShortlist>, now = new Date()) {
  const notice = await db.$transaction(async (tx: any) => {
    const current = await assignedRequest(tx, actor, reference, now);
    const locks = [...new Set([current.propertyId, ...input.propertyIds])].sort((a, b) => a - b);
    for (const id of locks) await lockEventProperty(tx, id);
    const row = await assignedRequest(tx, actor, reference, now);
    const where = approvedAlternatives(row, actor);
    const recommendations: Array<Omit<VenueMatch, "propertyId">> = [];
    for (const id of input.propertyIds) {
      if (id === row.propertyId) throw new EventHireError("Choose an alternative venue.", 400, "INVALID_OPTION");
      const offering = await tx.propertyEventHire.findFirst({ where: { ...where, propertyId: id }, include: includeProperty });
      const match = offering && await matches(tx, row, offering, now);
      if (!match) throw new EventHireError("A selected venue no longer fits this request. Search again.", 409, "OPTION_CHANGED");
      const { propertyId: _propertyId, ...publicMatch } = match;
      recommendations.push(publicMatch);
    }
    await tx.eventHireRequestEvent.create({ data: {
      requestId: row.id, actorUserId: actor.userId, action: "VENUES_RECOMMENDED",
      details: { recommendations, ...(input.note ? { recommendationNote: input.note } : {}) },
    } });
    return tx.notification.create({ data: {
      userId: row.clientUserId, type: "booking", title: "Event venue recommendations",
      body: "Your NoLSAF sales partner sent venue options for your requested date. Open your request to compare them.",
      meta: { notificationKind: "event_hire_request", reference, href: `/account/event-requests?tab=requests&ref=${reference}`, actionPath: `/account/event-requests?tab=requests&ref=${reference}` },
    } });
  }, { isolationLevel: "ReadCommitted", maxWait: 5000, timeout: 10000 });
  publishUserNotification(notice, "event_hire_request");
}
