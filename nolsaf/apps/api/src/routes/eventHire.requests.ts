import { Router, type RequestHandler, type Response } from "express";
import type { Prisma } from "@prisma/client";
import { prisma } from "@nolsaf/prisma";
import { requireAuth, requireRole, blockImpersonated } from "../middleware/auth.js";
import { requireAdmin } from "../middleware/admin.js";
import { requireWorkspaceAccess, partnerIdFor } from "../middleware/salesWorkspace.js";
import { asyncHandler } from "../middleware/errorHandler.js";
import { rateLimitWithRedis } from "../lib/redisRateLimitStore.js";
import { agencyGateFailure, loadAgencyGateInput } from "../lib/salesAgency.js";
import { EventHireError, sanitizeEventTerms } from "../lib/eventHire.js";
import { publicEventHireView } from "../lib/eventHirePublic.js";
import { buildPropertySlug } from "../lib/publicPropertyDto.js";
import { extractPublicKeyFromSlug } from "../lib/publicPropertyKey.js";
import { createEventRequest, decideEventRequest, createEventBlock, effectiveEventStatus, eventActorScope, eventRequestView, validEventReference, type EventActor } from "../lib/eventHireRequests.js";
import { EVENT_PENDING_STATUSES } from "../lib/eventHireShared.js";
import { eventPaymentsEnabled } from "../lib/eventHireBookings.js";
import { eventVenueSearch, eventVenueShortlist, searchEventAlternatives, sendEventAlternatives } from "../lib/eventHireRecommendations.js";

const db = prisma as any;
const missing = { error: "Not found" };
const feature: RequestHandler = (_req, res, next) => {
  // No routes become accessible merely because the code was deployed.
  if (process.env.EVENT_HIRE_REQUESTS_ENABLED !== "true") return res.status(404).json(missing);
  res.setHeader("Cache-Control", "private, no-store");
  next();
};
const ipLimit = rateLimitWithRedis({ redisPrefix: "event-requests-ip", windowMs: 15 * 60_000, limit: 200,
  standardHeaders: true, legacyHeaders: false, message: { error: "Too many requests. Please try again later." } });
const accountLimit = rateLimitWithRedis({ windowMs: 15 * 60_000, limit: 100, standardHeaders: true, legacyHeaders: false,
  keyGenerator: (req: any) => `event-request:${req.user.id}`, message: { error: "Too many requests. Please try again later." } });
const writeLimit = rateLimitWithRedis({ windowMs: 15 * 60_000, limit: 15, standardHeaders: true, legacyHeaders: false,
  keyGenerator: (req: any) => `event-request-write:${req.user.id}`, message: { error: "Too many changes. Please try again later." } });
function run(fn: (req: any, res: Response) => Promise<any>): RequestHandler {
  return asyncHandler(async (req, res) => {
    try { return await fn(req, res); }
    catch (error: any) {
      if (error instanceof EventHireError) return res.status(error.status).json({ error: error.message, code: error.code });
      if (["P2021", "P2022"].includes(error?.code)) console.warn("[event-hire] database is behind the schema", { code: error.code, table: error.meta?.table ?? error.meta?.modelName ?? null, column: error.meta?.column ?? null, path: req.path });
      if (["P2021", "P2022"].includes(error?.code)) return res.status(503).json({ error: "Event requests are not ready yet." });
      if (["P2034", "P2028"].includes(error?.code)) return res.status(409).json({ error: "Availability changed. Refresh and try again." });
      throw error;
    }
  }) as RequestHandler;
}

const latestPartnerAction = {
  where: { action: { in: ["ASSIGN", "ACCEPT"] } },
  orderBy: [{ createdAt: "desc" }, { id: "desc" }],
  take: 1,
  select: { action: true, actorUserId: true },
} satisfies Prisma.EventHireRequest$eventsArgs;

const partnerAccepted = (action: { action: string; actorUserId: number | null } | undefined, userId: number) =>
  action?.action === "ACCEPT" && action.actorUserId === userId;

type AuditEvent = { action: string; actorUserId: number | null; details: Prisma.JsonValue };
function assignmentTarget(event: AuditEvent) {
  if (event.action !== "ASSIGN" || !event.details || typeof event.details !== "object" || Array.isArray(event.details)) return null;
  const id = event.details.partnerId;
  return typeof id === "number" && Number.isSafeInteger(id) && id > 0 ? id : null;
}

type AssignmentTiming = { started: number; phase: string; phaseStarted: number; durations: Record<string, number> };

function markAssignmentTiming(res: Response, nextPhase: string) {
  const timing: AssignmentTiming | undefined = res.locals.assignmentTiming;
  if (!timing) return;
  const now = performance.now();
  timing.durations[timing.phase] = Math.round(now - timing.phaseStarted);
  timing.phase = nextPhase;
  timing.phaseStarted = now;
}

const startAssignmentTiming: RequestHandler = (req, res, next) => {
  // The list and the opened assignment: both are what partners wait on.
  if (req.method !== "GET" || (req.path !== "/" && !validEventReference(req.path.slice(1)))) return next();
  const started = performance.now();
  const timing: AssignmentTiming = { started, phase: "ip_limit", phaseStarted: started, durations: {} };
  res.locals.assignmentTiming = timing;
  res.once("close", () => {
    const elapsed = Math.round(performance.now() - timing.started);
    if (elapsed < 1000 && res.writableFinished && res.statusCode < 500) return;
    const phase = timing.phase;
    markAssignmentTiming(res, "closed");
    console.warn(JSON.stringify({ event: "sales_event_assignments_timing", route: req.path === "/" ? "list" : "detail", requestId: res.getHeader("x-request-id"),
      status: res.headersSent ? res.statusCode : null, aborted: !res.writableFinished, durationMs: elapsed,
      phase, phasesMs: timing.durations }));
  });
  next();
};

function assignmentPhase(name: string): RequestHandler {
  return (_req, res, next) => { markAssignmentTiming(res, name); next(); };
}

// Actor middleware uses Express next explicitly; handlers below share the same
// actor scope for list, detail and mutation. References are not authorisation.
function actorRouter(kind: EventActor["kind"]) {
  const router = Router();
  if (kind === "PARTNER") router.use(startAssignmentTiming);
  router.use(ipLimit, assignmentPhase("authentication"), requireAuth as RequestHandler, feature);
  if (kind === "CLIENT") router.use(requireRole("USER") as RequestHandler);
  if (kind === "OWNER") router.use(requireRole("OWNER") as RequestHandler);
  if (kind === "ADMIN") router.use(requireAdmin as RequestHandler);
  if (kind === "PARTNER") router.use(assignmentPhase("sales_access"), requireWorkspaceAccess("SALES"));
  router.use(assignmentPhase("account_limit"), accountLimit, assignmentPhase("agency_access"), asyncHandler(async (req: any, res: Response, next: any) => {
    const actor: EventActor = { userId: req.user.id, kind };
    if (kind === "PARTNER") {
      actor.partnerId = partnerIdFor(req) ?? undefined;
      if (!actor.partnerId || agencyGateFailure(await loadAgencyGateInput(db, actor.partnerId))) return res.status(404).json(missing);
    }
    req.eventActor = actor;
    next();
  }) as RequestHandler);
  router.get("/", run(async (req, res) => {
    const propertyId = req.query.propertyId === undefined ? undefined : Number(req.query.propertyId);
    if (propertyId !== undefined && (!Number.isSafeInteger(propertyId) || propertyId <= 0)) return res.status(400).json({ error: "Invalid property" });
    markAssignmentTiming(res, "assignment_query");
    const rows = await db.eventHireRequest.findMany({ where: { ...eventActorScope(req.eventActor), ...(propertyId ? { propertyId } : {}) },
      include: { property: { select: { title: true } }, ...(kind === "CLIENT" ? {
        events: { where: { action: "VENUES_RECOMMENDED" }, select: { id: true }, take: 1 },
      } : kind === "PARTNER" ? {
        events: latestPartnerAction, booking: { select: { status: true } },
      } : {}) }, orderBy: { createdAt: "desc" }, take: 100 });
    markAssignmentTiming(res, "response");
    const timing: AssignmentTiming | undefined = res.locals.assignmentTiming;
    if (timing) res.setHeader("Server-Timing", Object.entries(timing.durations).map(([name, duration]) => `${name};dur=${duration}`).join(", "));
    return res.json({ requests: rows.map((row: any) => ({ ...eventRequestView(row), ...(kind === "ADMIN" ? { assignedPartnerId: row.salesPartnerId } : {}),
      ...(kind === "PARTNER" ? { partnerAccepted: partnerAccepted(row.events?.[0], req.eventActor.userId), bookingStatus: row.booking?.status ?? null } : {}),
      ...(kind === "CLIENT" ? { hasVenueRecommendations: Boolean(row.events?.length) } : {}) })) });
  }));
  router.get("/:ref", run(async (req, res) => {
    if (!validEventReference(req.params.ref)) return res.status(404).json(missing);
    markAssignmentTiming(res, "detail_query");
    const row = await db.eventHireRequest.findFirst({ where: { reference: req.params.ref, ...eventActorScope(req.eventActor) },
      include: { property: { select: { title: true, owner: { select: { name: true, phone: true } } } },client:{select:{name:true,fullName:true,phone:true,email:true}}, events: { orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 50 },
        ...(kind === "PARTNER" ? { booking: { select: { status: true } } } : {}) } });
    if (!row) return res.status(404).json(missing);
    const recommendation = row.events.find((e: any) => e.action === "VENUES_RECOMMENDED")?.details;
    const assignment = (kind === "PARTNER" || (kind === "ADMIN" && row.salesPartnerId)) ? await prisma.eventHireRequestEvent.findFirst({
      where: { requestId: row.id, ...latestPartnerAction.where }, orderBy: latestPartnerAction.orderBy,
      select: { ...latestPartnerAction.select, createdAt: true },
    }) : null;
    let adminDetail;
    if (kind === "ADMIN") {
      const audit: AuditEvent[] = row.events;
      const actorIds = [...new Set(audit.flatMap(event => event.actorUserId == null ? [] : [event.actorUserId]))];
      const partnerIds = [...new Set([row.salesPartnerId, ...audit.map(assignmentTarget)].filter((id): id is number => typeof id === "number"))];
      const partnerSelect = { id: true, agentCode: true, userId: true, user: { select: { name: true, fullName: true } } } satisfies Prisma.SalesPartnerProfileSelect;
      type AuditPartner = Prisma.SalesPartnerProfileGetPayload<{ select: typeof partnerSelect }>;
      const [actors, partners] = await Promise.all([
        actorIds.length ? prisma.user.findMany({ where: { id: { in: actorIds } }, select: { id: true, name: true, fullName: true } }) : [],
        partnerIds.length ? prisma.salesPartnerProfile.findMany({ where: { id: { in: partnerIds } }, select: partnerSelect }) : [],
      ]);
      const actorNames = new Map(actors.map(actor => [actor.id, actor.fullName || actor.name] as const));
      const partnerProfiles = new Map<number, AuditPartner>(partners.map(partner => [partner.id, partner] as const));
      const partnerIdentity = (id: number) => {
        const profile = partnerProfiles.get(id);
        return { id, name: profile?.user.fullName || profile?.user.name || null, agentCode: profile?.agentCode ?? null };
      };
      const accepted = partnerAccepted(assignment ?? undefined, partnerProfiles.get(row.salesPartnerId)?.userId ?? -1);
      adminDetail = {
        assignedPartner: row.salesPartnerId ? { ...partnerIdentity(row.salesPartnerId), accepted, acceptedAt: accepted ? assignment?.createdAt : null } : null,
        assignedPartnerId: row.salesPartnerId ?? null,
        events: row.events.map((event: AuditEvent & { id: number; createdAt: Date }) => {
          const target = assignmentTarget(event);
          return { id: event.id, action: event.action, createdAt: event.createdAt, details: event.details,
            actor: event.actorUserId == null ? null : { id: event.actorUserId, name: actorNames.get(event.actorUserId) ?? null },
            ...(target !== null ? { assignedPartner: partnerIdentity(target) } : {}) };
        }),
      };
    }
    return res.json({ ...eventRequestView(row), ...(["ADMIN", "PARTNER"].includes(kind) ? { ownerContact: row.property.owner,clientContact:row.client } : {}),
      ...(kind === "PARTNER" ? { partnerAccepted: partnerAccepted(assignment ?? undefined, req.eventActor.userId), bookingStatus: row.booking?.status ?? null } : {}),
      ...((kind === "CLIENT" || kind === "PARTNER") && recommendation ? { recommendations: recommendation.recommendations, recommendationNote: recommendation.recommendationNote } : {}),
      events: row.events.map((e: any) => ({ action: e.action, createdAt: e.createdAt,
      ...(kind === "PARTNER" ? { details: e.details } : {}) })), ...adminDetail });
  }));
  router.post("/:ref/decide", blockImpersonated as RequestHandler, writeLimit, run(async (req, res) => {
    return res.json(eventRequestView(await decideEventRequest(db, req.eventActor, req.params.ref, req.body)));
  }));
  return router;
}

export const customerEventRequestsRouter = actorRouter("CLIENT");
customerEventRequestsRouter.post("/", blockImpersonated as RequestHandler, writeLimit, run(async (req, res) => {
  const row = await createEventRequest(db, req.eventActor, req.body);
  return res.status(201).json(eventRequestView(row));
}));
export const ownerEventRequestsRouter = actorRouter("OWNER");
export const salesEventRequestsRouter = actorRouter("PARTNER");
salesEventRequestsRouter.get("/:ref/venue-matches", run(async (req, res) => {
  if (!validEventReference(req.params.ref)) return res.status(404).json(missing);
  const filters = eventVenueSearch.safeParse(req.query);
  if (!filters.success) return res.status(400).json({ error: "Check the area and budget." });
  return res.json({ venues: await searchEventAlternatives(db, req.eventActor, req.params.ref, filters.data) });
}));
salesEventRequestsRouter.post("/:ref/recommendations", blockImpersonated as RequestHandler, writeLimit, run(async (req, res) => {
  if (!validEventReference(req.params.ref)) return res.status(404).json(missing);
  const input = eventVenueShortlist.safeParse(req.body);
  if (!input.success) return res.status(400).json({ error: "Select one to three different venues and keep the note to 500 characters." });
  await sendEventAlternatives(db, req.eventActor, req.params.ref, input.data);
  return res.status(201).json({ ok: true });
}));
export const adminEventRequestsRouter = actorRouter("ADMIN");
adminEventRequestsRouter.get("/assignment/partners/:id/requests", run(async (req, res) => {
  const salesPartnerId = Number(req.params.id);
  const page = req.query.page === undefined ? 1 : Number(req.query.page);
  const view = req.query.view ?? "open";
  if (!Number.isSafeInteger(salesPartnerId) || salesPartnerId <= 0 || !Number.isSafeInteger(page) || page < 1 || !["open", "closed"].includes(view)) {
    return res.status(400).json({ error: "Invalid partner or request view." });
  }
  const partner = await prisma.salesPartnerProfile.findUnique({ where: { id: salesPartnerId }, select: { userId: true } });
  if (!partner) return res.status(404).json({ code: "PARTNER_NOT_FOUND", error: "Partner not found." });

  const now = new Date();
  const active: Prisma.EventHireRequestWhereInput = {
    OR: [
      { status: "PAYMENT_REVIEW" },
      { status: { in: EVENT_PENDING_STATUSES }, expiresAt: { gt: now }, startsAt: { gt: now },
        OR: [{ holdExpiresAt: null }, { holdExpiresAt: { gt: now } }] },
    ],
  };
  const openWhere = { salesPartnerId, ...active };
  const where = view === "open" ? openWhere : { salesPartnerId, NOT: active };
  const [openCount, closedCount] = await Promise.all([
    prisma.eventHireRequest.count({ where: openWhere }),
    prisma.eventHireRequest.count({ where: { salesPartnerId, NOT: active } }),
  ]);
  const pageSize = 10;
  const total = view === "open" ? openCount : closedCount;
  const currentPage = Math.min(page, Math.max(1, Math.ceil(total / pageSize)));
  const rows = await prisma.eventHireRequest.findMany({
    where,
    orderBy: view === "open" ? [{ startsAt: "asc" }, { id: "asc" }] : [{ updatedAt: "desc" }, { id: "desc" }],
    skip: (currentPage - 1) * pageSize,
    take: pageSize,
    select: {
      reference: true, status: true, startsAt: true, endsAt: true, expiresAt: true, holdExpiresAt: true,
      confirmationVia: true, eventType: true, people: true, property: { select: { title: true } },
      events: latestPartnerAction,
    },
  });
  return res.json({ openCount, closedCount, page: currentPage, pageSize, paymentsEnabled: eventPaymentsEnabled(), requests: rows.map((row) => ({
    reference: row.reference, status: effectiveEventStatus(row, now), propertyTitle: row.property.title,
    startsAt: row.startsAt, endsAt: row.endsAt, eventType: row.eventType, people: row.people,
    confirmationVia: row.confirmationVia,
    partnerAccepted: partnerAccepted(row.events[0], partner.userId),
  })) });
}));
adminEventRequestsRouter.get("/assignment/partners", run(async (_req, res) => {
  const candidates = await db.salesPartnerProfile.findMany({ where: { status: "ACTIVE" }, select: { id: true, agentCode: true, user: { select: { name: true } } }, take: 100, orderBy: { id: "asc" } });
  const eligible = await Promise.all(candidates.map(async (p: any) => agencyGateFailure(await loadAgencyGateInput(db, p.id)) ? null : { id: p.id, name: p.user.name, agentCode: p.agentCode }));
  return res.json({ partners: eligible.filter(Boolean) });
}));
customerEventRequestsRouter.get("/venues/approved", run(async (req, res) => {
  const where = { status: "APPROVED", property: { status: "APPROVED", rentalMode: "NIGHTLY", ownerId: { not: req.user.id } } };
  const include = { property: { select: { id: true, title: true, nrmsBookingKey: true, photos: true, photoAreas: true } } };
  const wantedKey = typeof req.query.venue === "string" ? extractPublicKeyFromSlug(req.query.venue) : null;
  const rows = await db.propertyEventHire.findMany({ where, include, orderBy: { propertyId: "desc" }, take: 100 });
  // Package links can point to an older venue outside the chooser's default list.
  if (wantedKey && !rows.some((row: any) => row.property.nrmsBookingKey === wantedKey)) {
    const requested = await db.propertyEventHire.findFirst({ where: { ...where, property: { ...where.property, nrmsBookingKey: wantedKey } }, include });
    if (requested) rows.unshift(requested);
  }
  const approved: { row: any; photo: string | null }[] = rows.flatMap((row: any) => {
    const view = publicEventHireView(row, row.property);
    return view ? [{ row, photo: view.photos[0] ?? null }] : [];
  });
  return res.json({
    selectedVenueId: wantedKey ? approved.find(({ row }) => row.property.nrmsBookingKey === wantedKey)?.row.property.id ?? null : null,
    venues: approved.map(({ row: r, photo }) => ({
      propertyId: r.property.id,
      title: r.property.title,
      slug: buildPropertySlug(String(r.property.title || ""), String(r.property.nrmsBookingKey || "")),
      photo,
      terms: sanitizeEventTerms(r.terms),
    })),
  });
}));

// Separate router avoids /:ref swallowing property availability routes.
export const ownerEventAvailabilityRouter = Router();
ownerEventAvailabilityRouter.use(ipLimit, requireAuth as RequestHandler, feature, requireRole("OWNER") as RequestHandler, accountLimit);
ownerEventAvailabilityRouter.get("/:id/event-availability", run(async (req, res) => {
  const propertyId = Number(req.params.id);
  if (!Number.isSafeInteger(propertyId) || propertyId <= 0) return res.status(404).json(missing);
  const owned = await db.property.findFirst({ where: { id: propertyId, ownerId: req.user.id }, select: { id: true } });
  if (!owned) return res.status(404).json(missing);
  const now = new Date();
  const blocks = await db.eventHireBlock.findMany({ where: { propertyId, cancelledAt: null, endsAt: { gt: now } }, orderBy: { startsAt: "asc" }, take: 200 });
  return res.json({ blocks: blocks.map((b: any) => ({ reference: b.reference, startsAt: b.startsAt, endsAt: b.endsAt, reason: b.reason })) });
}));
ownerEventAvailabilityRouter.post("/:id/event-availability", blockImpersonated as RequestHandler, writeLimit, run(async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id <= 0) return res.status(404).json(missing);
  const block = await createEventBlock(db, { kind: "OWNER", userId: req.user.id }, id, req.body);
  return res.status(201).json({ reference: block.reference, startsAt: block.startsAt, endsAt: block.endsAt, reason: block.reason });
}));
ownerEventAvailabilityRouter.delete("/:id/event-availability/:ref", blockImpersonated as RequestHandler, writeLimit, run(async (req, res) => {
  const propertyId = Number(req.params.id);
  if (!Number.isSafeInteger(propertyId) || propertyId <= 0 || !/^eb_[A-Za-z0-9_-]{32}$/.test(req.params.ref)) return res.status(404).json(missing);
  const result = await db.eventHireBlock.updateMany({ where: { reference: req.params.ref, propertyId, cancelledAt: null, property: { ownerId: req.user.id } }, data: { cancelledAt: new Date(), cancelledById: req.user.id } });
  if (!result.count) return res.status(404).json(missing);
  return res.status(204).end();
}));
