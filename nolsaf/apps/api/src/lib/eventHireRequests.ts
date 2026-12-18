/** Private event enquiries. No bearer links, public writes, or payment side effects.
 * Rollout: review migration 20261127170000_event_hire_requests, apply only through
 * the approved release process, then regenerate Prisma. API and worker are off
 * unless EVENT_HIRE_REQUESTS_ENABLED=true. UI entry points additionally require
 * NEXT_PUBLIC_EVENT_HIRE_REQUESTS_ENABLED=true at web build time.
 * Booking, checkout, deposit and settlement logic lives in eventHireBookings.ts.
 * Apply the workspace migration as well before enabling operations. Payments
 * additionally require EVENT_HIRE_PAYMENTS_ENABLED and verified card settings.
 * Whole-house inventory and multi-day events remain outside this phase.
 * Verify concurrent holds/blocks against a migrated MySQL test database before
 * production activation; unit tests validate queries, not database isolation.
 */
import { randomBytes } from "node:crypto";
import { z } from "zod";
import { EventHireError, EVENT_TYPES, sanitizeEventTerms, eventMoney, depositFor, isEventHireAvailable } from "./eventHire.js";
import { agencyGateFailure, loadAgencyGateInput } from "./salesAgency.js";
import { assertEventInventory, eventPaymentsEnabled } from "./eventHireBookings.js";
import { publishUserNotification } from "./notifications.js";
import { eventActorScope,effectiveEventStatus,lockEventProperty,EVENT_PENDING_STATUSES as pending,type EventActor } from "./eventHireShared.js";
export {eventActorScope,effectiveEventStatus,lockEventProperty,type EventActor} from "./eventHireShared.js";

export const requestBody = z.object({
  propertyId: z.number().int().positive(),
  startsAt: z.string().datetime({ offset: true }), endsAt: z.string().datetime({ offset: true }),
  eventType: z.enum(EVENT_TYPES), people: z.number().int().min(1).max(3000),
  seating: z.enum(["SEATED", "STANDING"]), package: z.enum(["HALF_DAY", "FULL_DAY", "EVENING"]),
  assisted: z.boolean().default(true),
}).strict();
export const decisionBody = z.object({
  version: z.number().int().positive(),
  action: z.enum(["CONFIRM", "DECLINE", "CANCEL", "APPROVE", "RECORD_CALL", "VERIFY_CALL", "ASSIGN", "ACCEPT"]),
  partnerId: z.number().int().positive().optional(),
  note: z.string().trim().min(12).max(500).optional(),
  reason: z.string().trim().max(500).optional(),
  attested: z.literal(true).optional(),
  termsAccepted: z.boolean().optional(),
}).strict();
export const blockBody = z.object({
  startsAt: z.string().datetime({ offset: true }), endsAt: z.string().datetime({ offset: true }),
  reason: z.enum(["EXTERNAL_BOOKING", "MAINTENANCE", "UNAVAILABLE"]),
}).strict();
export const validEventReference = (s: unknown) => typeof s === "string" && /^er_[A-Za-z0-9_-]{32}$/.test(s);
const reference = (prefix: string) => `${prefix}_${randomBytes(24).toString("base64url")}`;
function fail(message: string, code: string, status = 409): never { throw new EventHireError(message, status, code); }
const hour = 3_600_000;
const assistedReviewHoldMs = 2 * hour;

/**
 * The hold while NoLSAF people (partner or desk) review an owner's confirmation
 * counts working hours, so a confirmation at 22:00 is still held at 09:00
 * instead of expiring while everyone sleeps. Still capped by the request's own
 * expiry and the event start.
 */
function assistedHoldUntil(now: Date, row: { expiresAt: Date | string; startsAt: Date | string }) {
  return new Date(Math.min(addEventOperatingMinutes(now, assistedReviewHoldMs / 60_000).getTime(), new Date(row.expiresAt).getTime(), new Date(row.startsAt).getTime()));
}

/** Operating hours: 09:00–18:00 EAT daily. Absolute expiry still applies overnight. */
export function addEventOperatingMinutes(date: Date, count: number): Date {
  let t = date.getTime();
  while (count > 0) {
    const local = new Date(t + 3 * hour);
    const day = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate());
    const opening = day + 6 * hour, closing = day + 15 * hour;
    if (t < opening) t = opening;
    if (t >= closing) { t = day + 24 * hour + 6 * hour; continue; }
    const used = Math.min(count, (closing - t) / 60_000);
    t += used * 60_000;
    count -= used;
  }
  return new Date(t);
}

async function agency(db: any, partnerId: number, now: Date) {
  if (agencyGateFailure(await loadAgencyGateInput(db, partnerId, now), { at: now })) fail("Agency access unavailable.", "AGENCY_UNAVAILABLE", 404);
}

export function quoteEventRequest(offering: any, input: z.infer<typeof requestBody>, now = new Date()) {
  const startsAt = new Date(input.startsAt), endsAt = new Date(input.endsAt);
  const duration = endsAt.getTime() - startsAt.getTime();
  if (startsAt <= now || startsAt.getUTCSeconds() || startsAt.getUTCMilliseconds() || endsAt.getUTCSeconds() || endsAt.getUTCMilliseconds() || startsAt.getTime() > now.getTime() + 366 * 24 * hour || duration <= 0 || duration > 18 * hour) {
    fail("Choose a future event lasting at most 18 hours.", "INVALID_TIME", 400);
  }
  const terms = sanitizeEventTerms(offering.terms);
  // Whole-house events share inventory with accommodation; that inventory must
  // be integrated before selling the whole house through this workflow.
  if (terms.spaceType === "WHOLE_HOUSE") fail("Whole-house event availability needs NoLSAF assistance.", "SHARED_INVENTORY");
  if (!terms.eventTypes.includes(input.eventType)) fail("This event type is not offered.", "EVENT_TYPE", 400);
  const capacity = input.seating === "SEATED" ? terms.capacitySeated : terms.capacityStanding;
  if (!capacity || input.people > capacity) fail("The guest count exceeds this space's capacity.", "CAPACITY", 400);
  if (!terms.earliestStart || !terms.latestEnd) fail("Event hours are unavailable.", "HOURS");
  const mins = (s: string) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3));
  const local = new Date(startsAt.getTime() + 3 * hour);
  const at = local.getUTCHours() * 60 + local.getUTCMinutes();
  const opening = mins(terms.earliestStart), closing = mins(terms.latestEnd);
  const window = (closing - opening + 1440) % 1440 || 1440;
  const offset = (at - opening + 1440) % 1440;
  if (offset + duration / 60_000 > window) fail("Choose a time within the owner's event hours.", "HOURS", 400);
  if (input.package === "HALF_DAY" && duration > 5 * hour) fail("Half-day hire is up to five hours.", "PACKAGE", 400);
  if (input.package === "EVENING" && (at < 17 * 60 || duration > 6 * hour)) fail("Evening hire starts from 17:00 and lasts up to six hours.", "PACKAGE", 400);
  const price = input.package === "HALF_DAY" ? terms.halfDayPrice : input.package === "FULL_DAY" ? terms.fullDayPrice : terms.eveningPrice;
  if (!price) fail("This hire package is not offered.", "PACKAGE", 400);
  const money = eventMoney(price);
  const deposit = depositFor(terms, price), cleaningFee = terms.cleaningFee ?? 0;
  if (deposit === null) fail("The venue deposit is not configured.", "DEPOSIT");
  return { ...money, deposit, cleaningFee, total: money.clientPays + deposit + cleaningFee, currency: "TZS" };
}

const transaction = (db: any, fn: (tx: any) => Promise<any>) => db.$transaction(fn, { isolationLevel: "ReadCommitted", maxWait: 5000, timeout: 10000 });

export async function assertSpaceFree(tx: any, propertyId: number, startsAt: Date, endsAt: Date, now: Date, exceptId?: number) {
  await assertEventInventory(tx, propertyId, startsAt, endsAt, now, exceptId);
  const overlap = { propertyId, startsAt: { lt: endsAt }, endsAt: { gt: startsAt } };
  const block = await tx.eventHireBlock.findFirst({ where: { ...overlap, cancelledAt: null }, select: { id: true } });
  const hold = await tx.eventHireRequest.findFirst({ where: {
    ...overlap, ...(exceptId ? { id: { not: exceptId } } : {}),
    status: { in: ["OWNER_CONFIRMED", "READY_TO_PAY", "PAYMENT_PENDING"] }, holdExpiresAt: { gt: now }, expiresAt: { gt: now },
  }, select: { id: true } });
  if (block || hold) fail("This time is no longer available. Choose another time.", "UNAVAILABLE");
}

async function offeringFor(tx: any, propertyId: number) {
  const property = await tx.property.findUnique({ where: { id: propertyId }, select: { id: true, ownerId: true, title: true, status: true, rentalMode: true, eventHire: true } });
  if (!property || !isEventHireAvailable(property.eventHire, property) || property.eventHire.approvedFingerprint !== property.eventHire.termsFingerprint) {
    fail("This event venue is unavailable.", "VENUE_UNAVAILABLE", 404);
  }
  return property;
}

async function event(tx: any, row: any, actor: EventActor | null, action: string, details: any = {}) {
  await tx.eventHireRequestEvent.create({ data: { requestId: row.id, actorUserId: actor?.userId ?? null, action, details } });
}
async function inbox(tx: any, userId: number, row: any, body: string, href: string) {
  return tx.notification.create({ data: { userId, type: "booking", title: "Event hire request", body,
    meta: { notificationKind: "event_hire_request", reference: row.reference, href, actionPath: href } } });
}

type RequestNotices = Parameters<typeof publishUserNotification>[0][];

async function withRequestNotices(db: any, work: (tx: any, notices: RequestNotices) => Promise<any>) {
  const notices: RequestNotices = [];
  const result = await transaction(db, tx => work(tx, notices));
  for (const notice of notices) publishUserNotification(notice, "event_hire_request");
  return result;
}

async function ownerInbox(tx: any, notices: RequestNotices, ownerId: number, row: any, body: string) {
  notices.push(await tx.notification.create({ data: {
    ownerId, userId: ownerId, unread: true, type: "booking", title: "Event hire request", body,
    meta: { notificationKind: "event_hire_request", reference: row.reference,
      href: `/owner/properties/events?tab=requests&ref=${encodeURIComponent(row.reference)}` },
  } }));
}

async function notifyDecision(tx: any, notices: RequestNotices, row: any, property: any, body: string, assigned = false) {
  notices.push(await inbox(tx, row.clientUserId, row, body, `/account/event-requests?tab=requests&ref=${encodeURIComponent(row.reference)}`));
  await ownerInbox(tx, notices, property.ownerId, row, body);
  if (row.salesPartnerId) {
    const partner = await tx.salesPartnerProfile.findUnique({ where: { id: row.salesPartnerId }, select: { userId: true } });
    if (partner) {
      const href = `/sales/event-requests?tab=requests&ref=${encodeURIComponent(row.reference)}`;
      notices.push(await tx.notification.create({ data: {
        userId: partner.userId,
        type: "sales",
        title: assigned ? "New venue assignment" : "Venue request updated",
        body: assigned ? `Review and accept the request for ${property.title} to start coordinating availability.` : `${property.title} · ${body}`,
        meta: { notificationKind: "event_hire_request", reference: row.reference, href, actionPath: href, ...(assigned ? { action: "ASSIGN" } : {}) },
      } }));
    }
  }
}
async function notifyDesk(tx: any, row: any, body: string) {
  const admins = await tx.user.findMany({ where: { role: "ADMIN" }, select: { id: true }, take: 100 });
  for (const admin of admins) await inbox(tx, admin.id, row, body, "/admin/event-hire/requests");
}

export async function createEventRequest(db: any, actor: EventActor, raw: unknown, now = new Date()) {
  if (actor.kind !== "CLIENT") fail("Not found", "NOT_FOUND", 404);
  const parsed = requestBody.safeParse(raw);
  if (!parsed.success) fail("Check the event request details.", "INVALID_REQUEST", 400);
  const input = parsed.data!;
  return withRequestNotices(db, async (tx, notices) => {
    // Account lock prevents concurrent submissions bypassing the active-request cap.
    await tx.$queryRaw`SELECT id FROM user WHERE id = ${actor.userId} FOR UPDATE`;
    if (await tx.eventHireRequest.count({ where: { clientUserId: actor.userId, status: { in: pending }, expiresAt: { gt: now }, OR: [{ holdExpiresAt: null }, { holdExpiresAt: { gt: now } }] } }) >= 5) {
      fail("You already have five open venue requests.", "REQUEST_LIMIT", 429);
    }
    await lockEventProperty(tx, input.propertyId);
    const property = await offeringFor(tx, input.propertyId);
    if (property.ownerId === actor.userId) fail("You cannot request your own venue.", "SELF_BOOKING", 403);
    const quote = quoteEventRequest(property.eventHire, input, now);
    const startsAt = new Date(input.startsAt), endsAt = new Date(input.endsAt);
    await assertSpaceFree(tx, property.id, startsAt, endsAt, now);
    const duplicate = await tx.eventHireRequest.findFirst({ where: { propertyId: property.id, clientUserId: actor.userId,
      startsAt, endsAt, status: { in: pending }, expiresAt: { gt: now } } });
    if (duplicate && effectiveEventStatus(duplicate, now) !== "EXPIRED") return duplicate;
    const urgent = startsAt.getTime() - now.getTime() < 24 * hour;
    const row = await tx.eventHireRequest.create({ data: {
      reference: reference("er"), propertyId: property.id, clientUserId: actor.userId, assisted: input.assisted,
      startsAt, endsAt, expiresAt: new Date(Math.min(now.getTime() + 24 * hour, startsAt.getTime())),
      eventType: input.eventType, people: input.people, seating: input.seating, package: input.package,
      termsFingerprint: property.eventHire.termsFingerprint, quote, termsSnapshot: sanitizeEventTerms(property.eventHire.terms),
      reminderAt: addEventOperatingMinutes(now, 30), escalateAt: urgent ? now : addEventOperatingMinutes(now, 120),
    } });
    await event(tx, row, actor, "REQUESTED", { assisted: input.assisted });
    await inbox(tx, row.clientUserId, row, "Your request was sent. The venue owner will check availability.", "/account/event-requests");
    await ownerInbox(tx, notices, property.ownerId, row, `New date request for ${property.title || "your venue"}. Open the request to confirm or decline availability.`);
    if (input.assisted || urgent) await notifyDesk(tx, row, "A venue request needs NoLSAF assistance. Assign an Agency Desk partner.");
    return row;
  });
}

export async function decideEventRequest(db: any, actor: EventActor, ref: string, raw: unknown, now = new Date()) {
  if (!validEventReference(ref)) fail("Not found", "NOT_FOUND", 404);
  const parsed = decisionBody.safeParse(raw);
  if (!parsed.success) fail("Check the decision details.", "INVALID_DECISION", 400);
  const input = parsed.data!;
  return withRequestNotices(db, async (tx, notices) => {
    if (actor.kind === "PARTNER") await agency(tx, actor.partnerId!, now);
    const scope = eventActorScope(actor);
    let row = await tx.eventHireRequest.findFirst({ where: { reference: ref, ...scope } });
    if (!row) fail("Not found", "NOT_FOUND", 404);
    await lockEventProperty(tx, row.propertyId);
    // Re-read after acquiring lock, with authorisation scope, not a stale pre-lock row.
    row = await tx.eventHireRequest.findFirst({ where: { reference: ref, ...scope } });
    if (!row) fail("Not found", "NOT_FOUND", 404);
    if (row.version !== input.version) fail("This request changed. Refresh before deciding.", "CHANGED");
    if (!pending.includes(effectiveEventStatus(row, now))) fail("This request is closed or expired.", "CLOSED");
    if (row.status === "PAYMENT_PENDING") fail("Payment is being checked. Manage cancellation from the booking after reconciliation.", "PAYMENT_PENDING");
    const property = await tx.property.findUnique({ where: { id: row.propertyId }, select: { id: true, ownerId: true, title: true } });
    let data: any = {};
    if (input.action === "CANCEL" && actor.kind === "CLIENT") data = { status: "CANCELLED", holdExpiresAt: null };
    else if (input.action === "DECLINE" && actor.kind === "OWNER") {
      if (!input.reason) fail("Enter a reason for declining this request.", "DECLINE_REASON_REQUIRED", 400);
      data = { status: "DECLINED", holdExpiresAt: null };
    }
    else if (input.action === "ACCEPT" && actor.kind === "PARTNER" && row.assisted && !row.partnerApprovedAt) {
      const latest = await tx.eventHireRequestEvent.findFirst({
        where: { requestId: row.id, action: { in: ["ASSIGN", "ACCEPT"] } },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      });
      if (latest?.action === "ACCEPT" && latest.actorUserId === actor.userId) return row;
    } else if (input.action === "ASSIGN" && actor.kind === "ADMIN" && input.partnerId && row.assisted && !row.partnerApprovedAt) {
      await agency(tx, input.partnerId, now);
      const partner = await tx.salesPartnerProfile.findUnique({ where: { id: input.partnerId }, select: { userId: true } });
      if (!partner || [property.ownerId, row.clientUserId].includes(partner.userId)) fail("Assign an independent sales partner.", "SELF_APPROVAL", 403);
      data = { salesPartnerId: input.partnerId };
    } else if ((input.action === "CONFIRM" && actor.kind === "OWNER") || (input.action === "RECORD_CALL" && actor.kind === "PARTNER")) {
      const acknowledgingCall = actor.kind === "OWNER" && row.status === "OWNER_CONFIRMED" && row.confirmationVia === "PARTNER_CALL";
      if (row.status !== "WAITING_OWNER" && !acknowledgingCall) fail("Availability has already been decided.", "CHANGED");
      if (actor.kind === "OWNER" && !input.termsAccepted) fail("Accept NoLSAF’s Terms and Conditions to confirm availability.", "TERMS_ACCEPTANCE_REQUIRED", 400);
      if (actor.kind === "PARTNER" && (!input.attested || !input.note)) fail("Record who confirmed availability and the call details.", "EVIDENCE_REQUIRED", 400);
      const current = await offeringFor(tx, row.propertyId);
      if (current.eventHire.termsFingerprint !== row.termsFingerprint) fail("Venue terms changed. Request a fresh quote.", "TERMS_CHANGED");
      await assertSpaceFree(tx, row.propertyId, row.startsAt, row.endsAt, now, row.id);
      data = { status: row.assisted ? "OWNER_CONFIRMED" : "READY_TO_PAY", ownerConfirmedAt: now,
        confirmedOwnerId: property.ownerId, confirmationVia: actor.kind === "OWNER" ? "APP" : "PARTNER_CALL",
        holdExpiresAt: acknowledgingCall ? row.holdExpiresAt
          : row.assisted ? assistedHoldUntil(now, row)
          : new Date(Math.min(now.getTime() + hour, new Date(row.expiresAt).getTime(), new Date(row.startsAt).getTime())) };
    } else if (input.action === "VERIFY_CALL" && actor.kind === "ADMIN" && row.status === "OWNER_CONFIRMED" && row.confirmationVia === "PARTNER_CALL") {
      if (!input.attested || !input.note) fail("Record your independent call with the owner.", "EVIDENCE_REQUIRED", 400);
      const assigned = await tx.salesPartnerProfile.findUnique({ where: { id: row.salesPartnerId }, select: { userId: true } });
      if ([property.ownerId, row.clientUserId, assigned?.userId].includes(actor.userId)) fail("An independent NoLSAF reviewer is required.", "SELF_APPROVAL", 403);
      const current = await offeringFor(tx, row.propertyId);
      if (current.ownerId !== row.confirmedOwnerId || current.eventHire.termsFingerprint !== row.termsFingerprint) fail("Venue approval changed.", "TERMS_CHANGED");
      data = { confirmationVia: "DESK_CALL" };
    } else if (input.action === "APPROVE" && (actor.kind === "PARTNER" || actor.kind === "ADMIN") && row.assisted && row.status === "OWNER_CONFIRMED") {
      if (!input.attested) fail("Confirm that you checked the owner's availability.", "EVIDENCE_REQUIRED", 400);
      // A partner cannot unilaterally both record a call and approve it. Owner
      // acknowledgement or an independent NoLSAF callback is required.
      if (!["APP", "DESK_CALL"].includes(row.confirmationVia)) fail("The owner or an independent NoLSAF reviewer must acknowledge the recorded call before payment.", "OWNER_ACK_REQUIRED");
      // The desk approves when the partner is silent or none is assigned, so a
      // sleeping partner never costs the booking. The reviewer must be
      // independent of the owner, the client and the assigned partner.
      if (actor.kind === "ADMIN") {
        const assigned = row.salesPartnerId ? await tx.salesPartnerProfile.findUnique({ where: { id: row.salesPartnerId }, select: { userId: true } }) : null;
        if ([property.ownerId, row.clientUserId, assigned?.userId].includes(actor.userId)) fail("An independent NoLSAF reviewer is required.", "SELF_APPROVAL", 403);
      }
      const current = await offeringFor(tx, row.propertyId);
      if (current.ownerId !== row.confirmedOwnerId || current.eventHire.termsFingerprint !== row.termsFingerprint) fail("Venue approval changed.", "TERMS_CHANGED");
      await assertSpaceFree(tx, row.propertyId, row.startsAt, row.endsAt, now, row.id);
      data = { status: "READY_TO_PAY", partnerApprovedAt: now,
        holdExpiresAt: new Date(Math.min(now.getTime() + 30 * 60_000, new Date(row.holdExpiresAt).getTime())) };
    } else fail("This action is not permitted.", "FORBIDDEN", 403);
    const updated = await tx.eventHireRequest.update({ where: { id: row.id }, data: { ...data, version: { increment: 1 } } });
    const note = input.action === "DECLINE" ? input.reason : input.note;
    await event(tx, row, actor, input.action, { from: row.status, to: updated.status, ...(note ? { note } : {}), ...(input.partnerId ? { partnerId: input.partnerId } : {}),
      ...(input.action === "CONFIRM" && actor.kind === "OWNER" ? { termsAccepted: true } : {}) });
    if (input.action !== "ACCEPT") await notifyDecision(tx, notices, updated, property, `Event request: ${updated.status.toLowerCase().replace(/_/g, " ")}. Check the request for details.`, input.action === "ASSIGN");
    return updated;
  });
}

export async function createEventBlock(db: any, actor: EventActor, propertyId: number, raw: unknown, now = new Date()) {
  const parsed = blockBody.safeParse(raw);
  if (!parsed.success) fail("Check the blocked time.", "INVALID_BLOCK", 400);
  const startsAt = new Date(parsed.data!.startsAt), endsAt = new Date(parsed.data!.endsAt);
  if (actor.kind !== "OWNER" || endsAt <= startsAt || endsAt <= now || endsAt.getTime() - startsAt.getTime() > 366 * 24 * hour) fail("Check the blocked time.", "INVALID_BLOCK", 400);
  return transaction(db, async (tx) => {
    await lockEventProperty(tx, propertyId);
    const property = await tx.property.findFirst({ where: { id: propertyId, ownerId: actor.userId }, select: { id: true } });
    if (!property) fail("Not found", "NOT_FOUND", 404);
    await assertSpaceFree(tx, propertyId, startsAt, endsAt, now);
    return tx.eventHireBlock.create({ data: { reference: reference("eb"), propertyId, startsAt, endsAt, reason: parsed.data!.reason, createdById: actor.userId } });
  });
}

/** Explicit allowlist: IDs, owner contacts and call notes never leak to clients. */
export function eventRequestView(row: any, now = new Date()) {
  const status = effectiveEventStatus(row, now);
  return { reference: row.reference, version: row.version, status, assisted: row.assisted,
    propertyTitle: row.property?.title, startsAt: row.startsAt, endsAt: row.endsAt,
    eventType: row.eventType, people: row.people, seating: row.seating, package: row.package,
    quote: row.quote, terms: row.termsSnapshot, expiresAt: row.expiresAt, holdExpiresAt: row.holdExpiresAt,
    ownerConfirmedAt: row.ownerConfirmedAt, confirmationVia: row.confirmationVia,
    partnerAssigned: Boolean(row.salesPartnerId), partnerApprovedAt: row.partnerApprovedAt,
    needsAssistance: status === "WAITING_OWNER" && new Date(row.escalateAt) <= now,
    // There is deliberately no checkout route until event payments, deposit
    // accounting and callback reconciliation are integrated.
    canPay: eventPaymentsEnabled() && status === "READY_TO_PAY",
  };
}

/** Durable reminders, escalation and expiry; repeated or concurrent worker runs
 * cannot duplicate a decision because each request rechecks under its venue lock. */
export async function runEventRequestLifecycle(db: any, now = new Date()) {
  const rows = await db.eventHireRequest.findMany({ where: { status: { in: pending }, OR: [
    { expiresAt: { lte: now } }, { holdExpiresAt: { lte: now } },
    { status: "WAITING_OWNER", remindedAt: null, reminderAt: { lte: now } },
    { status: "WAITING_OWNER", escalatedAt: null, escalateAt: { lte: now } },
  ] }, select: { id: true, propertyId: true }, orderBy: { createdAt: "asc" }, take: 100 });
  for (const candidate of rows) await withRequestNotices(db, async (tx, notices) => {
    await lockEventProperty(tx, candidate.propertyId);
    const row = await tx.eventHireRequest.findUnique({ where: { id: candidate.id } });
    if (!row || !pending.includes(row.status)) return;
    const property = await tx.property.findUnique({ where: { id: row.propertyId }, select: { ownerId: true } });
    if (effectiveEventStatus(row, now) === "EXPIRED") {
      await tx.eventHireRequest.update({ where: { id: row.id }, data: { status: "EXPIRED", holdExpiresAt: null, version: { increment: 1 } } });
      await event(tx, row, null, "EXPIRED");
      await notifyDecision(tx, notices, row, property, "The event request or availability hold expired. No payment was taken.");
      return;
    }
    if (row.status !== "WAITING_OWNER") return;
    if (!row.remindedAt && new Date(row.reminderAt) <= now) {
      await tx.eventHireRequest.update({ where: { id: row.id }, data: { remindedAt: now } });
      await event(tx, row, null, "OWNER_REMINDER");
      await ownerInbox(tx, notices, property.ownerId, row, "Please confirm or decline the requested event time.");
    }
    if (!row.escalatedAt && new Date(row.escalateAt) <= now) {
      await tx.eventHireRequest.update({ where: { id: row.id }, data: { escalatedAt: now } });
      await event(tx, row, null, "ESCALATED");
      await notifyDesk(tx, row, "Owner confirmation is overdue or the event is urgent. Contact the owner or offer an alternative venue.");
      await notifyDecision(tx, notices, row, property, "NoLSAF assistance is needed to confirm this venue. Payment remains closed.");
    }
  });
  return rows.length;
}

/* ---------- partner safety net ---------- */

/** Working minutes after the partner's turn starts: remind them, alert the desk, hand the request back. */
export const PARTNER_SLA = { remind: 30, alert: 60, handBack: 90 } as const;
/** Alert the desk early when the review hold is about to end, whatever the clock says. */
const HOLD_WARNING_MS = 30 * 60_000;
type PartnerStage = "ACCEPT" | "APPROVE";
type SafetyEvent = { action: string; createdAt: Date | string; details: any };

/** Urgent events (under 24 h away) run on the wall clock; the rest on working hours. */
function partnerDue(since: Date, minutes: number, urgent: boolean) {
  return urgent ? new Date(since.getTime() + minutes * 60_000) : addEventOperatingMinutes(since, minutes);
}

/**
 * What the safety net should do for one request now, or null. Pure, so the
 * rules are tested without a database. "ACCEPT": the partner has not accepted
 * the assignment. "APPROVE": the owner confirmed in the app (or NoLSAF verified
 * the call) and the request waits only for approval, which the desk can now
 * give. Each step is written as an event, so it happens once per stage.
 */
export function partnerSafetyStep(row: any, events: SafetyEvent[], now: Date):
  | { stage: PartnerStage; step: "REMIND" | "ALERT" | "HAND_BACK"; noPartner?: boolean }
  | null {
  if (!row.assisted || row.partnerApprovedAt) return null;
  const status = effectiveEventStatus(row, now);
  if (!["WAITING_OWNER", "OWNER_CONFIRMED"].includes(status)) return null;
  const urgent = new Date(row.startsAt).getTime() - now.getTime() < 24 * hour;
  const latest = events.find(e => e.action === "ASSIGN" || e.action === "ACCEPT");
  const doneSince = (since: Date, stage: PartnerStage, action: string) =>
    events.some(e => e.action === action && e.details?.stage === stage && new Date(e.createdAt) >= since);

  if (row.salesPartnerId && latest?.action === "ASSIGN") {
    const since = new Date(latest.createdAt);
    const alerted = doneSince(since, "ACCEPT", "PARTNER_ESCALATED");
    if (alerted && now >= partnerDue(since, PARTNER_SLA.handBack, urgent)) return { stage: "ACCEPT", step: "HAND_BACK" };
    if (!alerted && now >= partnerDue(since, PARTNER_SLA.alert, urgent)) return { stage: "ACCEPT", step: "ALERT" };
    if (!doneSince(since, "ACCEPT", "PARTNER_REMINDER") && now >= partnerDue(since, PARTNER_SLA.remind, urgent)) return { stage: "ACCEPT", step: "REMIND" };
    return null;
  }

  if (status === "OWNER_CONFIRMED" && ["APP", "DESK_CALL"].includes(row.confirmationVia)) {
    const ready = events.find(e => e.action === "CONFIRM" || e.action === "VERIFY_CALL");
    const since = new Date(ready?.createdAt ?? row.ownerConfirmedAt ?? now);
    const alerted = doneSince(since, "APPROVE", "PARTNER_ESCALATED");
    if (alerted) return null;
    const holdEnding = row.holdExpiresAt && new Date(row.holdExpiresAt).getTime() - now.getTime() <= HOLD_WARNING_MS;
    if (!row.salesPartnerId) return { stage: "APPROVE", step: "ALERT", noPartner: true };
    if (holdEnding || now >= partnerDue(since, PARTNER_SLA.alert, urgent)) return { stage: "APPROVE", step: "ALERT" };
    if (!doneSince(since, "APPROVE", "PARTNER_REMINDER") && now >= partnerDue(since, PARTNER_SLA.remind, urgent)) return { stage: "APPROVE", step: "REMIND" };
  }
  return null;
}

async function partnerInbox(tx: any, notices: RequestNotices, partnerId: number, row: any, title: string, body: string) {
  const partner = await tx.salesPartnerProfile.findUnique({ where: { id: partnerId }, select: { userId: true } });
  if (!partner) return;
  const href = `/sales/event-requests?tab=requests&ref=${encodeURIComponent(row.reference)}`;
  notices.push(await tx.notification.create({ data: { userId: partner.userId, type: "sales", title, body,
    meta: { notificationKind: "event_hire_request", reference: row.reference, href, actionPath: href } } }));
}

/**
 * A partner who is asleep or away must never cost a booking. For assisted
 * requests still waiting on the partner, remind them, then alert the desk, and
 * if an assignment is still not accepted, hand it back so the desk can assign
 * someone else. Runs beside the owner lifecycle; every step rechecks under the
 * venue lock and is recorded once.
 */
export async function runPartnerSafetyNet(db: any, now = new Date()) {
  const rows = await db.eventHireRequest.findMany({ where: {
    assisted: true, partnerApprovedAt: null, status: { in: ["WAITING_OWNER", "OWNER_CONFIRMED"] },
    expiresAt: { gt: now }, startsAt: { gt: now },
  }, select: { id: true, propertyId: true }, orderBy: { createdAt: "asc" }, take: 200 });
  let acted = 0;
  for (const candidate of rows) await withRequestNotices(db, async (tx, notices) => {
    await lockEventProperty(tx, candidate.propertyId);
    const row = await tx.eventHireRequest.findUnique({ where: { id: candidate.id } });
    if (!row) return;
    const events: SafetyEvent[] = await tx.eventHireRequestEvent.findMany({ where: { requestId: row.id },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 50, select: { action: true, createdAt: true, details: true } });
    const next = partnerSafetyStep(row, events, now);
    if (!next) return;
    acted += 1;
    const property = await tx.property.findUnique({ where: { id: row.propertyId }, select: { title: true } });
    const venue = property?.title || "the venue";
    if (next.step === "REMIND") {
      await event(tx, row, null, "PARTNER_REMINDER", { stage: next.stage });
      await partnerInbox(tx, notices, row.salesPartnerId, row, next.stage === "ACCEPT" ? "Accept your venue assignment" : "Approve availability now",
        next.stage === "ACCEPT"
          ? `${venue}: accept the assignment so the client is not kept waiting. NoLSAF steps in if it waits longer.`
          : `${venue}: the owner confirmed. Approve availability so the client can pay before the hold ends.`);
    } else if (next.step === "ALERT") {
      await event(tx, row, null, "PARTNER_ESCALATED", { stage: next.stage, ...(next.noPartner ? { noPartner: true } : {}) });
      await notifyDesk(tx, row, next.stage === "ACCEPT"
        ? `${venue}: the assigned partner has not accepted. Reassign it now, or it returns to the desk automatically.`
        : next.noPartner
          ? `${venue}: the owner confirmed but no partner is assigned. Approve availability or assign a partner before the hold ends.`
          : `${venue}: the owner confirmed and the partner has not approved. Approve availability for them before the hold ends.`);
    } else {
      await tx.eventHireRequest.update({ where: { id: row.id }, data: { salesPartnerId: null, version: { increment: 1 } } });
      await event(tx, row, null, "PARTNER_RETURNED", { stage: next.stage, partnerId: row.salesPartnerId });
      await partnerInbox(tx, notices, row.salesPartnerId, row, "Assignment returned to NoLSAF",
        `${venue}: the assignment was not accepted in time, so NoLSAF has taken it back.`);
      await notifyDesk(tx, row, `${venue}: returned to the desk because the partner did not accept. Assign another partner.`);
    }
  });
  return acted;
}
