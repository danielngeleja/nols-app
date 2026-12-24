/**
 * Event stay pages (docs/SALES_DISTRIBUTION.md, Event stays).
 *
 * Public, no sign-in:
 *   GET  /api/public/event-stays                        live events, for the list page and the sitemap; ?menu=1 the next few, for the site header
 *   GET  /api/public/event-stays/:slug?by=&city=        one event page at one of its places, and who shared it
 *   GET  /api/public/event-stays/:slug/stays?city&checkIn&checkOut   stays free on those nights
 *   GET  /api/public/event-stays/:slug/stays/:stay/drive?city   the drive from one of them to the venue
 *   POST /api/public/event-stays/:slug/open             { code, token?, source? } anonymous open of a partner's link
 *
 * Partner (Sales workspace):
 *   GET  /api/sales/events                              live events with their own link and figures, and their suggestions
 *   POST /api/sales/events/suggest                      suggest one; NoLSAF decides
 *
 * Admin:
 *   GET  /api/admin/sales/events                        every event with totals
 *   GET  /api/admin/sales/events/near?country&lat&lng&km   stays around a pin that is still being placed
 *   GET  /api/admin/sales/events/road?country&lat&lng   how close a car can come to that pin
 *   GET  /api/admin/sales/events/coverage               how many stays each city of the coming events has
 *   GET  /api/admin/sales/events/:key                   one event: stays in range of each place, partners
 *   POST /api/admin/sales/events                        create a draft
 *   PUT  /api/admin/sales/events/:key                   edit
 *   POST /api/admin/sales/events/:key/status            { to: LIVE | OFF | DECLINED, reason? }
 *   PUT  /api/admin/sales/events/:key/share             { percent | null, reason } what a sharer earns on another partner's stay
 *   PUT  /api/admin/sales/events/:key/places/:place/stays/:ref  { choice: FEATURED | HIDDEN | null }
 */
import { Router, type RequestHandler, type Response } from "express";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { prisma } from "@nolsaf/prisma";
import { asyncHandler } from "../middleware/errorHandler.js";
import { type AuthedRequest, blockImpersonated, maybeAuth, requireAuth, requireRole } from "../middleware/auth.js";
import { partnerIdFor, requireActivePartnerContract, requireWorkspaceAccess, type SalesAuthedRequest } from "../middleware/salesWorkspace.js";
import { limitSalesAdminRead, limitSalesAdminWrite } from "../middleware/rateLimit.js";
import { rateLimitWithRedis } from "../lib/redisRateLimitStore.js";
import { sanitizeText } from "../lib/sanitize.js";
import { audit } from "../lib/audit.js";
import { notifyAdmins, notifyUser } from "../lib/notifications.js";
import { PORTFOLIO_SOURCES, PORTFOLIO_TOKEN, PORTFOLIO_WINDOW_DAYS, REPEAT_OPEN_WINDOW_MS, isLikelyBot, newPortfolioToken, publicPartnerName } from "../lib/salesDistribution.js";
import { hasLine, partnerLines } from "../lib/salesLines.js";
import { lineEarns, referralSettings } from "../lib/salesDistributionReferral.js";
import { propertyRef, resolveAmong } from "../lib/salesReference.js";
import { MAX_SHARER_RATE, eventTablesMissing } from "../lib/salesEventCredit.js";
import {
  EVENT_KEY, type EventDates, EVENT_RADIUS, EVENT_SLUG, MAX_EVENT_DAYS, addDays, countStaysNear, defaultStayDates, eventEnded, eventFigures, eventState, eventStayCards, eventStayDrive, eventStayPeek, eventStayDates, eventTours,
  freeEventSlug, isoDay, newEventKey, noFigures, onMap, ROAD_WITHIN_M, roadNear, roomsOpenOn, staysNearEvent, staysNearPlace, todayEat, type EventFigures, type EventStayRow,
} from "../lib/salesEvents.js";
import {
  MAX_EVENT_PLACES, MAX_KEY_DAYS, countryNameOf, countryOpen, keyDays, openCountries, placeSlug, placeView, placesInWords, placesOf, pointInCountry, type EventPlace,
} from "../lib/salesEventPlaces.js";
import { ensureCode, livePartner, publicOrigin } from "./sales.distribution.js";

const db = prisma as any;
const publicRouter = Router();
const partnerRouter = Router();
const adminRouter = Router();
const WINDOW_MS = PORTFOLIO_WINDOW_DAYS * 86_400_000;
/** A partner may have this many suggestions waiting. */
const MAX_WAITING = 3;

// The page itself is read by the web server for every guest, so its limit is wider.
const pageLimit = rateLimitWithRedis({ windowMs: 60_000, limit: 600, standardHeaders: "draft-7", legacyHeaders: false });
const staysLimit = rateLimitWithRedis({ windowMs: 60_000, limit: 40, standardHeaders: "draft-7", legacyHeaders: false });
const driveLimit = rateLimitWithRedis({ windowMs: 60_000, limit: 30, standardHeaders: "draft-7", legacyHeaders: false });
const writeLimit = rateLimitWithRedis({ windowMs: 60_000, limit: 35, standardHeaders: "draft-7", legacyHeaders: false });
const suggestLimit = rateLimitWithRedis({ windowMs: 60_000, limit: 6, standardHeaders: "draft-7", legacyHeaders: false });

/** Before the event tables exist: guests see "no such page", staff are told why. */
const whenReady = (staff: boolean, handler: (req: any, res: Response) => Promise<unknown>) => asyncHandler(async (req: any, res: Response) => {
  const missing = () => (staff ? res.status(503).json({ error: "Event pages need a database update first.", migrationNeeded: true }) : res.status(404).json({ error: "Event not found" }));
  if (!db.salesEvent) return missing();
  try {
    return await handler(req, res);
  } catch (error) {
    if (eventTablesMissing(error)) {
      // Names the table or column, so a half-applied update is not a guess.
      console.warn("[sales-events] database update needed:", (error as any)?.code, String((error as any)?.message ?? "").trim().split("\n").pop());
      return missing();
    }
    throw error;
  }
});

const liveEvent = (slug: unknown) => {
  const value = String(slug || "");
  return value.length <= 90 && EVENT_SLUG.test(value) ? db.salesEvent.findFirst({ where: { slug: value, status: "LIVE" } }) : null;
};

const dayOrNull = (value: Date | string | null | undefined) => (value == null ? null : isoDay(value));

const eventView = (event: any, places: EventPlace[]) => ({
  slug: event.slug, name: event.name, story: event.story, officialUrl: event.officialUrl,
  startsOn: dayOrNull(event.startsOn), endsOn: dayOrNull(event.endsOn), expected: event.expected ?? null, places: places.map(placeView),
});

/** Soonest first; events without dates come last. */
const bySoonest = (a: EventDates, b: EventDates) => Number(a.startsOn == null) - Number(b.startsOn == null) || (a.startsOn && b.startsOn ? isoDay(a.startsOn).localeCompare(isoDay(b.startsOn)) : 0);

/** The place asked for, else the first one with something still to come, among those NoLSAF books stays in. */
function choosePlace(places: EventPlace[], city: unknown): EventPlace | null {
  const open = places.filter((p) => countryOpen(p.country)), today = todayEat();
  return open.find((p) => p.slug === city) ?? open.find((p) => { const days = keyDays(p.days); return !days.length || days.some((d) => d.on >= today); }) ?? open[0] ?? null;
}

// ---------------------------------------------------------------- Public

const MENU_EVENTS = 5;

publicRouter.get("/", pageLimit, whenReady(false, async (req, res) => {
  const events = await db.salesEvent.findMany({ where: { status: "LIVE", OR: [{ endsOn: null }, { endsOn: { gte: new Date(`${todayEat()}T00:00:00Z`) } }] }, orderBy: { startsOn: "asc" }, take: 500 });
  const places = await placesOf(db, events.map((e: any) => e.id));
  events.sort(bySoonest);
  // The site's menu is read on every visit: the next few, in short, and kept a while.
  if (req.query.menu === "1") {
    res.setHeader("Cache-Control", "public, max-age=300");
    return res.json({
      items: events.slice(0, MENU_EVENTS).map((e: any) => {
        const { slug, name, startsOn, endsOn, expected, places: at } = eventView(e, places.get(e.id)!);
        return { slug, name, startsOn, endsOn, expected, places: at.map(({ region, countryName }) => ({ region, countryName })) };
      }),
      total: events.length,
    });
  }
  void countStaysNear(db, events.flatMap((e: any) => places.get(e.id)!));
  return res.json({ items: events.map((e: any) => ({ ...eventView(e, places.get(e.id)!), stays: staysNearEvent(places.get(e.id)!), updatedAt: e.updatedAt })), total: events.length });
}));

publicRouter.get("/:slug", pageLimit, whenReady(false, async (req, res) => {
  const event = await liveEvent(req.params.slug);
  if (!event) return res.status(404).json({ error: "Event not found" });
  const partner = await livePartner(String(req.query.by || ""));
  const lines = partner ? await partnerLines(db, partner.id) : [];
  const shares = Boolean(partner && hasLine(lines, "STAYS"));
  const ended = eventEnded(event);
  const places = (await placesOf(db, [event.id])).get(event.id)!;
  const place = choosePlace(places, req.query.city);
  res.setHeader("Cache-Control", "no-store");
  return res.json({
    event: { ...eventView(event, places), ended },
    city: place?.slug ?? null,
    today: todayEat(),
    roomsOpenOn: roomsOpenOn(event),
    dates: defaultStayDates(event, place),
    partner: shares ? { name: publicPartnerName(partner.user, partner.distributionNameStyle) } : null,
    tours: ended || !place ? [] : await eventTours(db, place, partner && hasLine(lines, "TOURS") ? partner.id : null),
  });
}));

publicRouter.get("/:slug/stays", staysLimit, whenReady(false, async (req, res) => {
  const event = await liveEvent(req.params.slug);
  if (!event) return res.status(404).json({ error: "Event not found" });
  const place = choosePlace((await placesOf(db, [event.id])).get(event.id)!, req.query.city);
  if (eventEnded(event) || !place) return res.json({ stays: [] });
  const dates = eventStayDates(event, place, req.query.checkIn, req.query.checkOut);
  if (!dates) return res.status(400).json({ error: "Choose nights around the event" });
  res.setHeader("Cache-Control", "no-store");
  return res.json({ checkIn: dates.checkIn, checkOut: dates.checkOut, nights: dates.nights, venue: place.latitude == null || place.longitude == null ? null : onMap(place), stays: await eventStayCards(db, place, dates) });
}));

/** One stay of the page, in short: rooms free on these nights, photos, what it offers. */
publicRouter.get("/:slug/stays/:stay", staysLimit, whenReady(false, async (req, res) => {
  const event = await liveEvent(req.params.slug);
  const place = event && choosePlace((await placesOf(db, [event.id])).get(event.id)!, req.query.city);
  if (!event || !place || eventEnded(event) || String(req.params.stay).length > 220) return res.status(404).json({ error: "Stay not found" });
  const dates = eventStayDates(event, place, req.query.checkIn, req.query.checkOut);
  if (!dates) return res.status(400).json({ error: "Choose nights around the event" });
  const peek = await eventStayPeek(db, place, dates, String(req.params.stay));
  res.setHeader("Cache-Control", "no-store");
  return peek ? res.json(peek) : res.status(404).json({ error: "Stay not found" });
}));

/** The road from one stay of the page to the venue, for the map. */
publicRouter.get("/:slug/stays/:stay/drive", driveLimit, whenReady(false, async (req, res) => {
  const event = await liveEvent(req.params.slug);
  const place = event && choosePlace((await placesOf(db, [event.id])).get(event.id)!, req.query.city);
  const drive = place && !eventEnded(event) && String(req.params.stay).length <= 220 ? await eventStayDrive(db, place, String(req.params.stay)) : null;
  if (!drive) return res.status(404).json({ error: "Stay not found" });
  if (drive === "none") return res.status(503).json({ error: "The drive could not be worked out" });
  res.setHeader("Cache-Control", "no-store");
  return res.json(drive);
}));

const openSchema = z.object({ code: z.string().regex(/^[a-f0-9]{20}$/), token: z.string().regex(PORTFOLIO_TOKEN).nullish(), source: z.enum(PORTFOLIO_SOURCES).optional() }).strict();

/**
 * The same anonymous visit a collection link uses, so a guest has one partner
 * at a time and one 30-day window. Crawlers, link previews and the partner's
 * own signed-in visits are never counted.
 */
publicRouter.post("/:slug/open", maybeAuth as RequestHandler, writeLimit, whenReady(false, async (req, res) => {
  const parsed = openSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Invalid visit" });
  const [event, partner] = await Promise.all([liveEvent(req.params.slug), livePartner(parsed.data.code)]);
  if (!event || eventEnded(event) || !partner || !hasLine(await partnerLines(db, partner.id), "STAYS")) return res.json({ token: null });
  if (req.user?.id && req.user.id === partner.user?.id) return res.json({ token: null, self: true });
  if (isLikelyBot(req.headers["user-agent"])) return res.json({ token: null });
  const now = Date.now(), source = parsed.data.source || null;
  const old = parsed.data.token ? await db.salesPortfolioVisit.findUnique({ where: { token: parsed.data.token } }) : null;
  const known = old && old.partnerId === partner.id && now - new Date(old.firstOpenedAt).getTime() <= WINDOW_MS ? old : null;
  // openCount 0: this visit has not looked at the partner's collection.
  const visit = known ?? await db.salesPortfolioVisit.create({ data: { token: newPortfolioToken(), partnerId: partner.id, source, openCount: 0 } });
  const recent = known ? await db.salesEventOpen.findFirst({
    where: { visitId: visit.id, eventId: event.id, propertyId: null, openedAt: { gte: new Date(now - REPEAT_OPEN_WINDOW_MS) } }, select: { id: true },
  }) : null;
  if (!recent) await db.salesEventOpen.create({ data: { eventId: event.id, visitId: visit.id, partnerId: partner.id, source: source || visit.source || null } });
  return res.status(known ? 200 : 201).json({ token: visit.token, counted: !recent });
}));

// --------------------------------------------------------------- Partner

partnerRouter.use("/events", requireAuth as RequestHandler, requireWorkspaceAccess("SALES"), requireActivePartnerContract);

partnerRouter.get("/events", whenReady(true, async (req: SalesAuthedRequest, res) => {
  const partnerId = partnerIdFor(req);
  if (!partnerId) return res.status(403).json({ error: "Sales partner context required" });
  // An event stays on the partner's list for 60 days after it ends, so its results can still be read.
  const since = new Date(`${addDays(todayEat(), -60)}T00:00:00Z`);
  const [partner, lines, events, suggested, settings] = await Promise.all([
    ensureCode(partnerId),
    partnerLines(db, partnerId),
    db.salesEvent.findMany({ where: { status: "LIVE", OR: [{ endsOn: null }, { endsOn: { gte: since } }] }, orderBy: { startsOn: "asc" }, take: 100 }),
    db.salesEvent.findMany({ where: { proposedByPartnerId: partnerId, status: { in: ["PROPOSED", "DRAFT", "DECLINED"] } }, orderBy: { createdAt: "desc" }, take: 10 }),
    referralSettings(db),
  ]);
  const [figures, places] = await Promise.all([eventFigures(db, events.map((e: any) => e.id), partnerId), placesOf(db, [...events, ...suggested].map((e: any) => e.id))]);
  const code = partner?.distributionCode || "";
  const blocked = !hasLine(lines, "STAYS") ? "You do not sell stays yet. Ask NoLSAF to switch on the Stays line."
    : partner?.distributionPausedAt ? "NoLSAF paused your links."
      : partner?.distributionEnabled === false ? "Your collection is switched off. Switch it on under Distribution to share events." : null;
  const ended = (e: any) => Number(eventEnded(e));
  res.setHeader("Cache-Control", "no-store");
  return res.json({
    blocked,
    earning: lineEarns(settings, "STAYS"),
    today: todayEat(),
    events: events.sort((a: any, b: any) => ended(a) - ended(b) || bySoonest(a, b)).map((event: any) => ({
      ...eventView(event, places.get(event.id)!), state: eventState(event),
      url: `${publicOrigin()}/public/events/${event.slug}?by=${code}`,
      figures: figures.get(`${event.id}:${partnerId}`) ?? noFigures(),
    })),
    suggested: suggested.map((event: any) => ({ key: event.publicKey, name: event.name, where: placesInWords(places.get(event.id)!), startsOn: dayOrNull(event.startsOn), expected: event.expected ?? null, status: event.status === "DECLINED" ? "DECLINED" : "WAITING", reason: event.status === "DECLINED" ? event.decisionReason : null })),
  });
}));

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((v) => !Number.isNaN(Date.parse(`${v}T00:00:00Z`)) && isoDay(`${v}T00:00:00Z`) === v);
const text = (min: number, max: number) => z.string().trim().min(min).max(max).transform((v) => sanitizeText(v));
const optional = <T extends z.ZodTypeAny>(schema: T) => z.preprocess((v) => (typeof v === "string" && !v.trim() ? null : v), schema.nullish());
const website = z.string().trim().max(300).url().refine((v) => /^https:\/\//i.test(v), "Use an https address");

const country = z.string().trim().toUpperCase().refine((code) => countryNameOf(code) !== null);

const suggestSchema = z.object({
  name: text(3, 120), country: country.default("TZ"), region: text(2, 80), venue: optional(text(2, 160)), startsOn: optional(day), endsOn: optional(day), expected: optional(text(2, 60)),
  officialUrl: optional(website), note: optional(text(2, 300)),
}).strict();

/** Why these days cannot be an event, or null. Either both days, or when it is expected in words. */
function dayProblem(startsOn: string | null, endsOn: string | null, expected: string | null | undefined): string | null {
  if (!startsOn && !endsOn) return expected ? null : "Give the dates, or say when the event is expected.";
  if (!startsOn || !endsOn) return "Give the first and the last day.";
  if (endsOn < startsOn) return "The last day is before the first day.";
  if (endsOn > addDays(startsOn, MAX_EVENT_DAYS - 1)) return `An event page covers up to ${MAX_EVENT_DAYS} days.`;
  if (startsOn > addDays(todayEat(), 3650)) return "Choose a date within ten years.";
  return endsOn < todayEat() ? "This event is already over." : null;
}
const asDate = (value: string | null) => (value ? new Date(`${value}T00:00:00Z`) : null);

partnerRouter.post("/events/suggest", blockImpersonated as RequestHandler, suggestLimit, whenReady(true, async (req: SalesAuthedRequest, res) => {
  const partnerId = partnerIdFor(req);
  if (!partnerId) return res.status(403).json({ error: "Sales partner context required" });
  const parsed = suggestSchema.safeParse(req.body ?? {});
  if (!parsed.success) return res.status(400).json({ error: parsed.error.issues.some((i) => i.path[0] === "officialUrl") ? "The website must start with https://" : "Give the event name, country, city and date." });
  const input = parsed.data, startsOn = input.startsOn ?? null, endsOn = input.endsOn || startsOn;
  const problem = dayProblem(startsOn, endsOn, input.expected);
  if (problem) return res.status(400).json({ error: problem });
  if ((await db.salesEvent.count({ where: { proposedByPartnerId: partnerId, status: "PROPOSED" } })) >= MAX_WAITING) {
    return res.status(409).json({ error: `You already have ${MAX_WAITING} events waiting for NoLSAF.` });
  }
  const event = await db.salesEvent.create({ data: {
    publicKey: newEventKey(), slug: await freeEventSlug(db, input.name, startsOn), status: "PROPOSED", name: input.name,
    startsOn: asDate(startsOn), endsOn: asDate(endsOn), expected: startsOn ? null : input.expected, officialUrl: input.officialUrl ?? null, proposalNote: input.note ?? null, proposedByPartnerId: partnerId,
  } });
  await db.salesEventPlace.create({ data: { eventId: event.id, slug: placeSlug(input.region, input.venue, new Set()), country: input.country, region: input.region, venue: input.venue ?? null } });
  const where = `${input.region}, ${countryNameOf(input.country)}`;
  await audit(req as any, "SALES_EVENT_SUGGEST", "SALES_EVENT", null, { name: event.name, where, startsOn }, event.id);
  const partner = await db.salesPartnerProfile.findUnique({ where: { id: partnerId }, select: { agentCode: true, user: { select: { name: true, fullName: true } } } });
  await notifyAdmins("sales_event_suggested", { eventName: event.name, region: where, partnerName: publicPartnerName(partner?.user, "FULL"), agentCode: partner?.agentCode || "" }).catch(() => undefined);
  return res.status(201).json({ ok: true });
}));

// ----------------------------------------------------------------- Admin

adminRouter.use("/events", requireAuth as RequestHandler, requireRole("ADMIN") as RequestHandler, blockImpersonated as RequestHandler);

const byKey = (key: unknown) => (EVENT_KEY.test(String(key)) ? db.salesEvent.findUnique({ where: { publicKey: String(key) } }) : null);

function adminView(event: any, places: EventPlace[], extra: Record<string, unknown> = {}) {
  return {
    key: event.publicKey, ...eventView(event, places), state: eventState(event),
    places: places.map((p) => ({ ...placeView(p), radiusKm: p.radiusKm, latitude: p.latitude == null ? null : Number(p.latitude), longitude: p.longitude == null ? null : Number(p.longitude) })),
    sharerRatePercent: event.sharerRatePercent == null ? null : Number(event.sharerRatePercent),
    proposalNote: event.proposalNote, decisionReason: event.decisionReason, url: `${publicOrigin()}/public/events/${event.slug}`,
    missing: missingForLive(event, places), ...extra,
  };
}

/** What still has to be filled in before guests can see the page. */
function missingForLive(event: any, places: Array<Pick<EventPlace, "country" | "region" | "venue" | "latitude" | "longitude">>): string[] {
  const open = places.filter((p) => countryOpen(p.country));
  return [
    !places.length && "a city",
    // A page with nothing to book anywhere would only promise what we cannot do.
    places.length > 0 && !open.length && `a city in ${openCountries().map((code) => countryNameOf(code)).join(" or ")}, where NoLSAF books stays`,
    ...open.map((p) => (!p.venue || p.latitude == null || p.longitude == null) && `the venue and its point in ${p.region}`),
    !event.story && "story", eventEnded(event) && "a date that is not over",
  ].filter(Boolean) as string[];
}

/**
 * Directions end at the event's point, so guests may only see it once a car can come within 100 metres.
 * When the road service does not answer nothing is blocked: the admin has already seen the pin close up.
 */
async function noRoadTo(places: Array<{ country: string; region: string; latitude?: unknown; longitude?: unknown }>): Promise<string | null> {
  const found = await Promise.all(places.filter((p) => countryOpen(p.country) && p.latitude != null && p.longitude != null)
    .map(async (p) => ({ region: p.region, road: await roadNear({ latitude: Number(p.latitude), longitude: Number(p.longitude) }) })));
  const far = found.find((f) => f.road && f.road.metres > ROAD_WITHIN_M);
  return far ? `The pin in ${far.region} is ${far.road!.metres} m from the nearest road. Move it to the gate or start line, within ${ROAD_WITHIN_M} m of a road, so directions end in the right place.` : null;
}

function addUp(rows: EventFigures[]): EventFigures {
  const total = noFigures();
  for (const row of rows) {
    total.opened += row.opened; total.viewed += row.viewed; total.booked += row.booked; total.started += row.started;
    for (const { currency, amount } of row.earned) {
      const line = total.earned.find((e) => e.currency === currency);
      if (line) line.amount += amount; else total.earned.push({ currency, amount });
    }
  }
  return total;
}

async function partnerNames(ids: number[]) {
  const rows = ids.length ? await db.salesPartnerProfile.findMany({ where: { id: { in: ids } }, select: { id: true, agentCode: true, user: { select: { name: true, fullName: true } } } }) : [];
  return new Map<number, { name: string; agentCode: string | null }>(rows.map((r: any) => [r.id, { name: publicPartnerName(r.user, "FULL"), agentCode: r.agentCode }]));
}

adminRouter.get("/events", limitSalesAdminRead as any, whenReady(true, async (_req, res) => {
  const [events, settings] = await Promise.all([db.salesEvent.findMany({ orderBy: { startsOn: "desc" }, take: 300 }), referralSettings(db)]);
  const [figures, places, names] = await Promise.all([
    eventFigures(db, events.map((e: any) => e.id)),
    placesOf(db, events.map((e: any) => e.id)),
    partnerNames([...new Set<number>(events.map((e: any) => e.proposedByPartnerId).filter(Boolean))]),
  ]);
  const of = (id: number) => [...figures].filter(([key]) => key.startsWith(`${id}:`)).map(([, value]) => value);
  res.setHeader("Cache-Control", "no-store");
  return res.json({
    today: todayEat(), earning: lineEarns(settings, "STAYS"), maxSharerRate: MAX_SHARER_RATE, openCountries: openCountries(),
    events: events.map((event: any) => {
      const rows = of(event.id);
      return adminView(event, places.get(event.id)!, { figures: addUp(rows), partners: rows.length, suggestedBy: names.get(event.proposedByPartnerId)?.name ?? null });
    }),
  });
}));

const stayView = (row: EventStayRow) => ({
  ref: propertyRef(row.property.id), title: row.property.title, type: row.property.type, area: row.property.district || row.property.regionName || null,
  km: row.km, approximate: row.approximate, choice: row.choice, at: row.at,
});

const nearSchema = z.object({
  country, lat: z.coerce.number().min(-90).max(90), lng: z.coerce.number().min(-180).max(180), km: z.coerce.number().int().min(EVENT_RADIUS.min).max(EVENT_RADIUS.max),
});

adminRouter.get("/events/near", limitSalesAdminRead as any, whenReady(true, async (req, res) => {
  const at = nearSchema.safeParse(req.query);
  if (!at.success) return res.status(400).json({ error: "Place the pin first." });
  const { country: code, lat, lng, km } = at.data;
  if (!pointInCountry(code, lat, lng)) return res.status(400).json({ error: `This pin is not in ${countryNameOf(code)}.` });
  res.setHeader("Cache-Control", "no-store");
  return res.json({ stays: (await staysNearPlace(db, { country: code, latitude: lat, longitude: lng, radiusKm: km })).map(stayView) });
}));

adminRouter.get("/events/road", limitSalesAdminRead as any, whenReady(true, async (req, res) => {
  const at = nearSchema.omit({ km: true }).safeParse(req.query);
  if (!at.success) return res.status(400).json({ error: "Place the pin first." });
  const { country: code, lat, lng } = at.data;
  if (!pointInCountry(code, lat, lng)) return res.status(400).json({ error: `This pin is not in ${countryNameOf(code)}.` });
  res.setHeader("Cache-Control", "no-store");
  return res.json({ road: await roadNear({ latitude: lat, longitude: lng }), within: ROAD_WITHIN_M });
}));

/** Cities looked at in one reading: enough for a tournament and the races around it. */
const MAX_COVERAGE = 60;

adminRouter.get("/events/coverage", limitSalesAdminRead as any, whenReady(true, async (_req, res) => {
  const events = await db.salesEvent.findMany({
    where: { status: { in: ["PROPOSED", "DRAFT", "LIVE"] }, OR: [{ endsOn: null }, { endsOn: { gte: new Date(`${todayEat()}T00:00:00Z`) } }] }, orderBy: { startsOn: "asc" }, take: 100, select: { id: true, publicKey: true },
  });
  const places = await placesOf(db, events.map((e: any) => e.id));
  const wanted = events.flatMap((e: any) => places.get(e.id)!.filter((p) => countryOpen(p.country) && p.latitude != null).map((place) => ({ key: e.publicKey, place }))).slice(0, MAX_COVERAGE);
  const coverage: Record<string, Record<string, number>> = {};
  // A few at a time, so one screen never takes every database connection.
  for (let i = 0; i < wanted.length; i += 4) {
    await Promise.all(wanted.slice(i, i + 4).map(async ({ key, place }: any) => { (coverage[key] ??= {})[place.slug] = (await staysNearPlace(db, place, { count: true })).length; }));
  }
  res.setHeader("Cache-Control", "no-store");
  return res.json({ coverage });
}));

adminRouter.get("/events/:key", limitSalesAdminRead as any, whenReady(true, async (req, res) => {
  const event = await byKey(req.params.key);
  if (!event) return res.status(404).json({ error: "Event not found" });
  const places = (await placesOf(db, [event.id])).get(event.id)!;
  const [nearby, figures, placeFigures] = await Promise.all([
    Promise.all(places.map((place) => staysNearPlace(db, place, { withHidden: true }))), eventFigures(db, [event.id]), eventFigures(db, [event.id], undefined, "place"),
  ]);
  const near = nearby.flat();
  const signed = near.length ? await db.propertySalesAttribution.findMany({
    where: { propertyId: { in: near.map((r) => r.property.id) }, status: { in: ["VERIFIED", "ACTIVE"] } }, select: { propertyId: true, salesPartnerId: true },
  }) : [];
  const partnerIds = [...figures.keys()].map((key) => Number(key.split(":")[1]));
  const names = await partnerNames([...new Set<number>([...partnerIds, ...signed.map((s: any) => s.salesPartnerId)])]);
  const signer = new Map<number, number>(signed.map((s: any) => [s.propertyId, s.salesPartnerId]));
  res.setHeader("Cache-Control", "no-store");
  return res.json({
    event: adminView(event, places, { figures: addUp([...figures.values()]), partners: figures.size }),
    places: places.map((place, i) => ({
      slug: place.slug, viewed: placeFigures.get(String(place.id))?.viewed ?? 0, booked: placeFigures.get(String(place.id))?.booked ?? 0,
      stays: nearby[i].map((row) => ({ ...stayView(row), signedBy: names.get(signer.get(row.property.id) ?? 0)?.name ?? null })),
    })),
    partners: [...figures].map(([key, value]) => ({ ...(names.get(Number(key.split(":")[1])) ?? { name: "Partner", agentCode: null }), ...value })).sort((a, b) => b.booked - a.booked || b.opened - a.opened),
  });
}));

const placeSchema = z.object({
  /** Set for a place that is already saved, so its choices and figures stay with it. */
  slug: z.string().max(60).nullish(), country, region: text(2, 80), venue: optional(text(2, 160)),
  latitude: z.number().min(-90).max(90).nullish(), longitude: z.number().min(-180).max(180).nullish(),
  radiusKm: z.number().int().min(EVENT_RADIUS.min).max(EVENT_RADIUS.max).default(EVENT_RADIUS.default),
  days: z.array(z.object({ on: day, label: text(2, 40) }).strict()).max(MAX_KEY_DAYS).default([]),
}).strict();
const editSchema = z.object({
  name: text(3, 120), startsOn: optional(day), endsOn: optional(day), expected: optional(text(2, 60)), story: optional(text(20, 600)), officialUrl: optional(website),
  places: z.array(placeSchema).min(1).max(MAX_EVENT_PLACES),
}).strict();

const FIELD_ERRORS: Record<string, string> = {
  latitude: "Write each point as two numbers, like -3.3349, 37.3404.", longitude: "Write each point as two numbers, like -3.3349, 37.3404.", region: "Name the city of every place.",
  country: "Choose the country of every place.", days: `A place may have up to ${MAX_KEY_DAYS} key days.`, label: "Give every key day a short name (2 to 40 characters).", on: "Choose the date of every key day.",
  officialUrl: "The website must start with https://", story: "Write a story of 20 to 600 characters.", radiusKm: `Choose ${EVENT_RADIUS.min} to ${EVENT_RADIUS.max} km.`,
  expected: "Say when the event is expected in 2 to 60 characters.",
};

function readEdit(body: unknown, res: Response) {
  const refuse = (error: string) => { res.status(400).json({ error }); return null; };
  const parsed = editSchema.safeParse(body ?? {});
  if (!parsed.success) {
    const field = [...(parsed.error.issues[0]?.path ?? [])].reverse().find((part) => typeof part === "string" && FIELD_ERRORS[part]);
    return refuse(FIELD_ERRORS[String(field)] || `Give the event name and one to ${MAX_EVENT_PLACES} places.`);
  }
  const { name, story, officialUrl, expected, places } = parsed.data;
  const startsOn = parsed.data.startsOn ?? null, endsOn = parsed.data.endsOn ?? startsOn;
  const problem = dayProblem(startsOn, endsOn, expected);
  if (problem) return refuse(problem);
  for (const place of places) {
    if ((place.latitude == null) !== (place.longitude == null)) return refuse(FIELD_ERRORS.latitude);
    if (place.latitude != null && !pointInCountry(place.country, place.latitude, place.longitude!)) return refuse(`The point for ${place.region} is not in ${countryNameOf(place.country)}. Latitude comes first.`);
    if (place.days.some((d) => !startsOn || d.on < startsOn || d.on > endsOn!)) return refuse(`A key day in ${place.region} is outside the event dates.`);
    if (new Set(place.days.map((d) => d.on)).size !== place.days.length) return refuse(`${place.region} has the same key day twice. Put both in one name.`);
  }
  return {
    startsOn, places, data: { name, story: story ?? null, officialUrl: officialUrl ?? null, startsOn: asDate(startsOn), endsOn: asDate(endsOn), expected: startsOn ? null : expected ?? null },
  };
}

type PlaceEdit = z.infer<typeof placeSchema>;

/** Save the places of an event in the order given; ones left out are removed with their choices. */
async function savePlaces(tx: any, eventId: number, wanted: PlaceEdit[]) {
  const old = (await placesOf(tx, [eventId])).get(eventId)!;
  const kept = new Map(old.map((p) => [p.slug, p]));
  const taken = new Set(kept.keys()), used = new Set<string>();
  for (const [sortOrder, place] of wanted.entries()) {
    const now = place.slug && !used.has(place.slug) ? kept.get(place.slug) : undefined;
    const data = {
      country: place.country, region: place.region, venue: place.venue ?? null, latitude: place.latitude ?? null, longitude: place.longitude ?? null, radiusKm: place.radiusKm,
      days: place.days.length ? keyDays(place.days) : Prisma.DbNull, sortOrder,
    };
    if (now) { used.add(now.slug); await tx.salesEventPlace.update({ where: { id: now.id }, data }); continue; }
    const slug = placeSlug(place.region, place.venue, taken);
    taken.add(slug);
    await tx.salesEventPlace.create({ data: { ...data, eventId, slug } });
  }
  const gone = old.filter((p) => !used.has(p.slug)).map((p) => p.id);
  if (gone.length) {
    await tx.salesEventStay.deleteMany({ where: { placeId: { in: gone } } });
    await tx.salesEventPlace.deleteMany({ where: { id: { in: gone } } });
  }
}

adminRouter.post("/events", limitSalesAdminWrite as any, whenReady(true, async (req: AuthedRequest, res) => {
  const edit = readEdit(req.body, res);
  if (!edit) return;
  const slug = await freeEventSlug(db, edit.data.name, edit.startsOn);
  const event = await db.$transaction(async (tx: any) => {
    const created = await tx.salesEvent.create({ data: { ...edit.data, publicKey: newEventKey(), slug, status: "DRAFT", updatedById: req.user!.id } });
    await savePlaces(tx, created.id, edit.places);
    return created;
  });
  await audit(req as any, "SALES_EVENT_CREATE", "SALES_EVENT", null, { ...edit.data, places: edit.places }, event.id);
  return res.status(201).json({ event: { key: event.publicKey } });
}));

adminRouter.put("/events/:key", limitSalesAdminWrite as any, whenReady(true, async (req: AuthedRequest, res) => {
  const event = await byKey(req.params.key);
  if (!event) return res.status(404).json({ error: "Event not found" });
  const edit = readEdit(req.body, res);
  if (!edit) return;
  const missing = missingForLive({ ...event, ...edit.data }, edit.places as any);
  if (event.status === "LIVE" && missing.length) return res.status(409).json({ error: `This page is live and still needs: ${missing.join(", ")}.` });
  const oldPlaces = (await placesOf(db, [event.id])).get(event.id)!;
  if (event.status === "LIVE") {
    const spot = (p: any) => `${Number(p.latitude)},${Number(p.longitude)}`, checked = new Set(oldPlaces.filter((p) => p.latitude != null).map(spot));
    const problem = await noRoadTo(edit.places.filter((p) => !checked.has(spot(p))));
    if (problem) return res.status(409).json({ error: problem });
  }
  // Links already shared must keep working, so the address is fixed once a page has been live.
  const slug = event.liveAt ? event.slug : await freeEventSlug(db, edit.data.name, edit.startsOn, event.id);
  await db.$transaction(async (tx: any) => {
    await tx.salesEvent.update({ where: { id: event.id }, data: { ...edit.data, slug, updatedById: req.user!.id } });
    await savePlaces(tx, event.id, edit.places);
  });
  const before = Object.fromEntries(Object.keys(edit.data).map((field) => [field, event[field]]));
  await audit(req as any, "SALES_EVENT_UPDATE", "SALES_EVENT", { ...before, places: oldPlaces.map(placeView) }, { ...edit.data, places: edit.places }, event.id);
  return res.json({ ok: true });
}));

const statusSchema = z.object({ to: z.enum(["LIVE", "OFF", "DECLINED"]), reason: optional(text(5, 300)) }).strict();
const FROM: Record<string, string[]> = { LIVE: ["PROPOSED", "DRAFT", "OFF"], OFF: ["LIVE"], DECLINED: ["PROPOSED"] };

adminRouter.post("/events/:key/status", limitSalesAdminWrite as any, whenReady(true, async (req: AuthedRequest, res) => {
  const body = statusSchema.safeParse(req.body ?? {});
  if (!body.success) return res.status(400).json({ error: "Give a short reason (5 to 300 characters)." });
  const event = await byKey(req.params.key);
  if (!event) return res.status(404).json({ error: "Event not found" });
  const { to, reason } = body.data;
  if (!FROM[to].includes(event.status)) return res.status(409).json({ error: "This event has already changed. Refresh and look again." });
  if (to !== "LIVE" && !reason) return res.status(400).json({ error: "Give a short reason (5 to 300 characters)." });
  if (to === "LIVE") {
    const places = (await placesOf(db, [event.id])).get(event.id)!;
    const missing = missingForLive(event, places);
    if (missing.length) return res.status(409).json({ error: `Still needed before this page can go live: ${missing.join(", ")}.` });
    const problem = await noRoadTo(places);
    if (problem) return res.status(409).json({ error: problem });
  }
  const changed = await db.salesEvent.updateMany({
    where: { id: event.id, status: event.status },
    data: { status: to, decisionReason: to === "LIVE" ? null : reason, updatedById: req.user!.id, ...(to === "LIVE" && !event.liveAt ? { liveAt: new Date() } : {}) },
  });
  if (!changed.count) return res.status(409).json({ error: "This event has already changed. Refresh and look again." });
  await audit(req as any, `SALES_EVENT_${to}`, "SALES_EVENT", { status: event.status }, { status: to, reason: reason ?? null }, event.id);
  // The partner who suggested it hears the first decision.
  if (event.proposedByPartnerId && !event.liveAt && to !== "OFF") {
    const partner = await db.salesPartnerProfile.findUnique({ where: { id: event.proposedByPartnerId }, select: { userId: true } });
    if (partner) await notifyUser(partner.userId, to === "LIVE" ? "sales_event_live" : "sales_event_declined", { eventName: event.name, reason: reason ?? null }).catch(() => undefined);
  }
  return res.json({ ok: true });
}));

const shareSchema = z.object({ percent: z.number().min(0.5).max(MAX_SHARER_RATE).nullable(), reason: text(5, 300) }).strict();

adminRouter.put("/events/:key/share", limitSalesAdminWrite as any, whenReady(true, async (req: AuthedRequest, res) => {
  const body = shareSchema.safeParse(req.body ?? {});
  if (!body.success) return res.status(400).json({ error: `Choose 0.5% to ${MAX_SHARER_RATE}%, and give a short reason.` });
  const event = await byKey(req.params.key);
  if (!event) return res.status(404).json({ error: "Event not found" });
  await db.salesEvent.update({ where: { id: event.id }, data: { sharerRatePercent: body.data.percent, updatedById: req.user!.id } });
  await audit(req as any, "SALES_EVENT_SHARE", "SALES_EVENT", { percent: event.sharerRatePercent == null ? null : Number(event.sharerRatePercent) }, body.data, event.id);
  return res.json({ ok: true });
}));

const choiceSchema = z.object({ choice: z.enum(["FEATURED", "HIDDEN"]).nullable() }).strict();

adminRouter.put("/events/:key/places/:place/stays/:ref", limitSalesAdminWrite as any, whenReady(true, async (req: AuthedRequest, res) => {
  const body = choiceSchema.safeParse(req.body ?? {});
  if (!body.success) return res.status(400).json({ error: "Choose first, hidden or normal" });
  const event = await byKey(req.params.key);
  if (!event) return res.status(404).json({ error: "Event not found" });
  const place = (await placesOf(db, [event.id])).get(event.id)!.find((p) => p.slug === req.params.place);
  const near = place ? await staysNearPlace(db, place, { withHidden: true }) : [];
  const propertyId = resolveAmong("property", req.params.ref, near.map((row) => row.property.id));
  if (!place || !propertyId) return res.status(404).json({ error: "This stay is not near the event" });
  const where = { placeId: place.id, propertyId };
  if (body.data.choice) {
    await db.salesEventStay.upsert({ where: { placeId_propertyId: where }, create: { ...where, choice: body.data.choice }, update: { choice: body.data.choice } });
  } else {
    await db.salesEventStay.deleteMany({ where });
  }
  await audit(req as any, "SALES_EVENT_STAY", "SALES_EVENT", { choice: near.find((r) => r.property.id === propertyId)?.choice ?? null }, { place: place.slug, propertyId, choice: body.data.choice }, event.id);
  return res.json({ ok: true });
}));

export { publicRouter as publicSalesEventsRouter, partnerRouter as salesEventsRouter, adminRouter as adminSalesEventsRouter };
