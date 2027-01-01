/**
 * Event stay pages (docs/SALES_DISTRIBUTION.md, Event stays).
 *
 * Public, no sign-in:
 *   GET  /api/public/event-stays                        live events, for the list page and the sitemap (?past=1 those over within a year); ?menu=1 the next few, for the site header
 *   GET  /api/public/event-stays/:slug?by=&city=        one event page at one of its places, and who shared it
 *   GET  /api/public/event-stays/:slug/stays?city&checkIn&checkOut   stays free on those nights
 *   GET  /api/public/event-stays/:slug/stays/:stay/drive?city   the drive from one of them to the venue
 *   POST /api/public/event-stays/:slug/open             { code, token?, source? } anonymous open of a partner's link
 *   POST /api/public/event-stays/:slug/owner-open       { owner? } an owner looked at the page for owners
 *
 * Partner (Sales workspace):
 *   GET  /api/sales/events                              live events with their own link and figures, and their suggestions
 *   GET  /api/sales/events/:slug                        one event to work on: links, cities, own places, next steps; /insights for the graphs
 *   GET  /api/sales/events/suggest/around?country&lat&lng   the road to a pin, and the partner's own stays near it
 *   POST /api/sales/events/suggest                      apply for a page (form: application as JSON, proof as a photo); NoLSAF decides
 *
 * Admin:
 *   GET  /api/admin/sales/events                        every event with totals
 *   GET  /api/admin/sales/events/near?country&lat&lng&km   stays around a pin that is still being placed
 *   GET  /api/admin/sales/events/road?country&lat&lng   how close a car can come to that pin
 *   GET  /api/admin/sales/events/coverage               how many stays each city of the coming events has
 *   GET  /api/admin/sales/events/insights?days&event    the graphs: guests step by step, visits over time, owners
 *   GET  /api/admin/sales/events/:key/report            the result of a finished event, with the ticket its printed copy is sealed with
 *   GET  /api/admin/sales/events/:key                   one event: stays in range of each place, partners, the partner's application
 *   GET  /api/admin/sales/events/:key/proof             opens the photo sent as proof, for five minutes
 *   POST /api/admin/sales/events                        create a draft
 *   PUT  /api/admin/sales/events/:key                   edit
 *   POST /api/admin/sales/events/:key/status            { to: LIVE | OFF | DECLINED, reason? }
 *   PUT  /api/admin/sales/events/:key/share             { percent | null, reason } what a sharer earns on another partner's stay
 *   PUT  /api/admin/sales/events/:key/places/:place/stays/:ref  { choice: FEATURED | HIDDEN | null }
 */
import { Router, type NextFunction, type Request, type RequestHandler, type Response } from "express";
import multer from "multer";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { prisma } from "@nolsaf/prisma";
import { asyncHandler } from "../middleware/errorHandler.js";
import { type AuthedRequest, blockImpersonated, maybeAuth, requireAuth, requireRole } from "../middleware/auth.js";
import { partnerIdFor, requireActivePartnerContract, requireWorkspaceAccess, type SalesAuthedRequest } from "../middleware/salesWorkspace.js";
import { limitSalesAdminRead, limitSalesAdminWrite } from "../middleware/rateLimit.js";
import { rateLimitWithRedis } from "../lib/redisRateLimitStore.js";
import { sanitizeText } from "../lib/sanitize.js";
import { audit, auditOrThrow } from "../lib/audit.js";
import { notifyAdmins, notifyOwner, notifyUser } from "../lib/notifications.js";
import { PORTFOLIO_SOURCES, PORTFOLIO_TOKEN, PORTFOLIO_WINDOW_DAYS, REPEAT_OPEN_WINDOW_MS, isLikelyBot, newPortfolioToken, publicPartnerName } from "../lib/salesDistribution.js";
import { INSIGHT_DAYS, readEventInsights } from "../lib/salesEventInsights.js";
import { ASK_ACTION, asksOf, eventDaysInWords, ownersNear, readEventNeeds } from "../lib/salesEventNeeds.js";
import { partnerEvent, partnerNextSteps } from "../lib/salesEventPartner.js";
import { readEventReport, reportFigures } from "../lib/salesEventReport.js";
import { backersOf, givingFor } from "../lib/eventDeals.js";
import { type HostRank, eventRooms, eventRoomsSold, onShow, programmeForGuests, programmeOnPage, programmesOn, rankJoined, ratedLow } from "../lib/eventProgrammeSell.js";
import { buildPropertySlug } from "../lib/publicPropertyDto.js";
import { signReportSealTicket } from "../lib/reportSealTicket.js";
import { MAX_PROOF_BYTES, applicationFields, dropProof, isPhoto, looksLikeHotel, ownAnswers, ownContact, proofLink, readApplication, refusedWhy, saveProof } from "../lib/salesEventApplication.js";
import { PLACES_WANTED, TARGET_ACTION, circleOf, goalsOf } from "../lib/salesEventPlacesWanted.js";
import { matchRegionId } from "../lib/salesRegions.js";
import { hasLine, partnerLines } from "../lib/salesLines.js";
import { lineEarns, referralSettings } from "../lib/salesDistributionReferral.js";
import { extractPublicKeyFromSlug } from "../lib/publicPropertyKey.js";
import { propertyRef, resolveAmong } from "../lib/salesReference.js";
import { MAX_SHARER_RATE, NOLSAF_ITSELF, isOwnersPage, ownersPageOf, eventTablesMissing } from "../lib/salesEventCredit.js";
import {
  EVENT_KEY, isProgramme, type EventDates, EVENT_RADIUS, EVENT_SLUG, MAX_EVENT_DAYS, addDays, countStaysNear, defaultStayDates, eventEnded, eventFigures, eventState, sameEvent, eventStayCards, eventStayDrive, eventStayPeek, eventStayDates, eventTours, MAX_EVENT_STAYS,
  freeEventSlug, sameElsewhere, isoDay, newEventKey, noFigures, onMap, recordEventStayOpen, ROAD_WITHIN_M, roadNear, roomsOpenOn, staysNearEvent, staysNearPlace, todayEat, type EventFigures, type EventStayRow,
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
/** Until the same event a year later has surely had its turn. */
const PAST_DAYS = 400;

/** The next time a finished event is held, when it has a page already. */
async function nextOf(event: any) {
  const live = await db.salesEvent.findMany({ where: { status: "LIVE", OR: [{ endsOn: null }, { endsOn: { gte: new Date(`${todayEat()}T00:00:00Z`) } }] }, take: 500, select: { id: true, slug: true, name: true, startsOn: true, endsOn: true, expected: true } });
  const next = live.filter((e: any) => e.id !== event.id && sameEvent(e.name) === sameEvent(event.name)).sort(bySoonest)[0];
  return next ? { slug: next.slug, name: next.name, startsOn: dayOrNull(next.startsOn), endsOn: dayOrNull(next.endsOn), expected: next.expected ?? null } : null;
}

publicRouter.get("/", pageLimit, whenReady(false, async (req, res) => {
  // A yearly event keeps its page in search after its day, so the sitemap asks for these too.
  if (req.query.past === "1") {
    const today = todayEat(), day = (on: string) => new Date(`${on}T00:00:00Z`);
    const over = await db.salesEvent.findMany({ where: { status: "LIVE", endsOn: { lt: day(today), gte: day(addDays(today, -PAST_DAYS)) } }, orderBy: { endsOn: "desc" }, take: 500, select: { slug: true, story: true, updatedAt: true } });
    return res.json({ items: over, total: over.length });
  }
  const all = await db.salesEvent.findMany({ where: { status: "LIVE", OR: [{ endsOn: null }, { endsOn: { gte: new Date(`${todayEat()}T00:00:00Z`) } }] }, orderBy: { startsOn: "asc" }, take: 500 });
  const programmes = await programmesOn(db, all), events = all.filter((e: any) => onShow(programmes.get(e.id)));
  const places = await placesOf(db, events.map((e: any) => e.id));
  events.sort(bySoonest);
  // The site's menu is read on every visit: the next few, in short, and kept a while.
  if (req.query.menu === "1") {
    res.setHeader("Cache-Control", "public, max-age=300");
    return res.json({
      items: events.slice(0, MENU_EVENTS).map((e: any) => {
        const { slug, name, startsOn, endsOn, expected, places: at } = eventView(e, places.get(e.id)!);
        return { slug, name, startsOn, endsOn, expected, programme: isProgramme(e), places: at.map(({ region, countryName }) => ({ region, countryName })) };
      }),
      total: events.length,
    });
  }
  void countStaysNear(db, events.flatMap((e: any) => places.get(e.id)!));
  return res.json({ items: events.map((e: any) => ({ ...eventView(e, places.get(e.id)!), programme: programmes.get(e.id) ?? null, stays: isProgramme(e) ? null : staysNearEvent(places.get(e.id)!), updatedAt: e.updatedAt })), total: events.length });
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
  if (!ended) void countStaysNear(db, places);
  const shown = await programmeOnPage(db, event);
  res.setHeader("Cache-Control", "no-store");
  return res.json({
    event: { ...eventView(event, places), ended },
    next: ended ? await nextOf(event) : null,
    staysNear: ended || !place || shown ? null : staysNearEvent([place]),
    city: place?.slug ?? null,
    today: todayEat(),
    roomsOpenOn: roomsOpenOn(event),
    dates: onShow(shown) ? defaultStayDates(event, place) : null,
    partner: shares ? { name: publicPartnerName(partner.user, partner.distributionNameStyle) } : null,
    programme: shown ? programmeForGuests({ ...shown, backers: await backersOf(db, shown.programme, shown.sponsors) }, event) : null,
    giving: await givingFor(db, event.id),
    tours: ended || !place ? [] : await eventTours(db, place, partner && hasLine(lines, "TOURS") ? partner.id : null),
  });
}));

/**
 * An event of a programme lists only the places that joined it, all of them and not only the
 * nearest forty, at every stage. No other hotel appears, also when every joined place is full.
 */
async function staysOf(event: any, place: EventPlace, dates: NonNullable<ReturnType<typeof eventStayDates>>) {
  const programme = await programmeOnPage(db, event);
  if (!programme) return { stays: (await eventStayCards(db, place, dates)).map(({ free: _free, ...s }) => s) };
  const { stage, joined, settings } = programme, of = new Map<string, { joined: any; rank: HostRank }>();
  const low = stage === "SELLING" ? await ratedLow(db, joined.map((j) => j.propertyId)) : new Set<number>();
  // staysNearPlace gives only the joined places of a programme; here they are put in order.
  const stays = await eventStayCards(db, place, dates, (rows) => {
    // What an owner gives counts only while entries are sold; otherwise the nearest stands first.
    const ranked = stage === "SELLING" ? rankJoined(rows, joined, settings.levels, low) : [...rows].sort((x, y) => x.km - y.km).map((row) => ({ row, rank: "HOST" as const }));
    return ranked.slice(0, MAX_JOINED_STAYS).map(({ row, rank }) => {
      of.set(buildPropertySlug(String(row.property.title || ""), String(row.property.nrmsBookingKey || "")), { rank, joined: joined.find((j) => j.propertyId === row.property.id) });
      return row;
    });
  });
  // The count of rooms is an extra: when it cannot be read the places are still listed, without it.
  const sold = stays.length ? await eventRoomsSold(db, programme.programme.id).catch(() => null) : null;
  return { stays: stays.map(({ free, ...s }) => { const at = of.get(s.slug); return { ...s, first: false, joined: true, rank: at?.rank ?? "HOST", rooms: sold && at?.joined?.rooms ? eventRooms(Number(at.joined.rooms), sold.get(at.joined.propertyId) ?? 0, free) : null }; }) };
}
const MAX_JOINED_STAYS = 200;

publicRouter.get("/:slug/stays", staysLimit, whenReady(false, async (req, res) => {
  const event = await liveEvent(req.params.slug);
  if (!event) return res.status(404).json({ error: "Event not found" });
  const place = choosePlace((await placesOf(db, [event.id])).get(event.id)!, req.query.city);
  if (eventEnded(event) || !place) return res.json({ stays: [] });
  const dates = eventStayDates(event, place, req.query.checkIn, req.query.checkOut);
  if (!dates) return res.status(400).json({ error: "Choose nights around the event" });
  res.setHeader("Cache-Control", "no-store");
  return res.json({ checkIn: dates.checkIn, checkOut: dates.checkOut, nights: dates.nights, venue: place.latitude == null || place.longitude == null ? null : onMap(place), ...(await staysOf(event, place, dates)) });
}));

/** The partner whose link this is, when their links work and they sell stays. */
async function senderOf(code: unknown) {
  const partner = code ? await livePartner(String(code)) : null;
  return partner && hasLine(await partnerLines(db, partner.id), "STAYS") ? partner : null;
}

/** For owners near a venue: the circle, and what is still wanted inside it. Their own place is measured in their browser and never sent here. */
publicRouter.get("/:slug/owners", staysLimit, whenReady(false, async (req, res) => {
  const event = await liveEvent(req.params.slug);
  const places = event && !eventEnded(event) ? (await placesOf(db, [event.id])).get(event.id)! : [];
  const place = choosePlace(places, req.query.city);
  if (!event || !place || place.latitude == null || place.longitude == null) return res.status(404).json({ error: "Event not found" });
  res.setHeader("Cache-Control", "no-store");
  const sender = await senderOf(req.query.by);
  return res.json({ event: eventView(event, places), programme: (await programmesOn(db, [event])).get(event.id) ?? null, city: place.slug, today: todayEat(), partner: sender ? { name: publicPartnerName(sender.user, sender.distributionNameStyle) } : null, venue: onMap(place), radiusKm: Number(place.radiusKm) || EVENT_RADIUS.default, ...(await circleOf(db, event.id, place)) });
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

const visitToken = z.string().regex(PORTFOLIO_TOKEN);
const openSchema = z.object({ code: z.string().regex(/^[a-f0-9]{20}$/).nullish(), token: visitToken.nullish(), own: visitToken.nullish(), source: z.enum(PORTFOLIO_SOURCES).optional() }).strict();

const visitOf = async (token: string | null | undefined, partnerId?: number) => {
  const visit = token ? await db.salesPortfolioVisit.findUnique({ where: { token } }) : null;
  return visit && (partnerId === undefined ? visit.partnerId > NOLSAF_ITSELF : visit.partnerId === partnerId) && Date.now() - new Date(visit.firstOpenedAt).getTime() <= WINDOW_MS ? visit : null;
};

/**
 * The same anonymous visit a collection link uses, so a guest has one partner
 * at a time and one 30-day window. Crawlers, link previews and the partner's
 * own signed-in visits are never counted. A guest nobody sent is counted for
 * NoLSAF itself, with a token of its own, so a partner's credit is never touched.
 */
publicRouter.post("/:slug/open", maybeAuth as RequestHandler, writeLimit, whenReady(false, async (req, res) => {
  const parsed = openSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Invalid visit" });
  const { code, token, own } = parsed.data;
  const [event, shared] = await Promise.all([liveEvent(req.params.slug), code ? livePartner(code) : null]);
  if (!event || eventEnded(event) || isLikelyBot(req.headers["user-agent"])) return res.json({ token: null });
  if (req.user?.id && req.user.id === shared?.user?.id) return res.json({ token: null, self: true });
  const partner = shared && hasLine(await partnerLines(db, shared.id), "STAYS") ? shared : null;
  if (!partner) {
    // NoLSAF's own people looking at the page are not guests.
    if (String(req.user?.role ?? "").toUpperCase() === "ADMIN") return res.json({ token: null, self: true });
    // Back without the link: still the guest of the partner who first sent them here.
    const sent = await visitOf(token);
    if (sent && await db.salesEventOpen.findFirst({ where: { visitId: sent.id, eventId: event.id }, select: { id: true } })) return res.json({ token: null });
  }
  const partnerId = partner?.id ?? NOLSAF_ITSELF;
  const now = Date.now(), source = parsed.data.source || null;
  const known = await visitOf(partner ? token : own, partnerId);
  // openCount 0: this visit has not looked at the partner's collection.
  const visit = known ?? await db.salesPortfolioVisit.create({ data: { token: newPortfolioToken(), partnerId, source, openCount: 0 } });
  const recent = known ? await db.salesEventOpen.findFirst({
    where: { visitId: visit.id, eventId: event.id, propertyId: null, openedAt: { gte: new Date(now - REPEAT_OPEN_WINDOW_MS) } }, select: { id: true },
  }) : null;
  if (!recent) await db.salesEventOpen.create({ data: { eventId: event.id, visitId: visit.id, partnerId, source: source || visit.source || null } });
  return res.status(known ? 200 : 201).json({ [partner ? "token" : "own"]: visit.token, counted: !recent });
}));

const ownerOpenSchema = z.object({ owner: visitToken.nullish(), code: z.string().regex(/^[a-f0-9]{20}$/).nullish().catch(null) }).strict();

/** An owner looked at the page made for owners. Kept apart from the guests, with a token of its own. */
publicRouter.post("/:slug/owner-open", maybeAuth as RequestHandler, writeLimit, whenReady(false, async (req, res) => {
  const parsed = ownerOpenSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Invalid visit" });
  const event = await liveEvent(req.params.slug);
  if (!event || eventEnded(event) || isLikelyBot(req.headers["user-agent"]) || String(req.user?.role ?? "").toUpperCase() === "ADMIN") return res.json({ owner: null });
  const sender = await senderOf(parsed.data.code);
  if (sender && req.user?.id && req.user.id === sender.user?.id) return res.json({ owner: null });
  const page = ownersPageOf(sender?.id);
  const kept = parsed.data.owner ? await db.salesPortfolioVisit.findUnique({ where: { token: parsed.data.owner } }) : null;
  // Back without the link: still the owner of whoever sent them first.
  const known = kept && (kept.partnerId === page || (!sender && isOwnersPage(kept.partnerId))) && Date.now() - new Date(kept.firstOpenedAt).getTime() <= WINDOW_MS ? kept : null;
  const visit = known ?? await db.salesPortfolioVisit.create({ data: { token: newPortfolioToken(), partnerId: page, source: null, openCount: 0 } });
  const seen = known ? await db.salesEventOpen.findFirst({ where: { visitId: visit.id, eventId: event.id, propertyId: null }, select: { id: true } }) : null;
  if (!seen) await db.salesEventOpen.create({ data: { eventId: event.id, visitId: visit.id, partnerId: visit.partnerId } });
  return res.status(known ? 200 : 201).json({ owner: visit.token });
}));

const stayOpenSchema = z.object({ own: visitToken, stay: z.string().trim().max(220) }).strict();

/** A stay looked at by a guest nobody sent. A partner's guest is counted by /sales-portfolios/property-open. */
publicRouter.post("/stay-open", maybeAuth as RequestHandler, writeLimit, whenReady(false, async (req, res) => {
  const parsed = stayOpenSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ counted: false });
  const key = extractPublicKeyFromSlug(parsed.data.stay);
  const visit = key && !isLikelyBot(req.headers["user-agent"]) ? await visitOf(parsed.data.own, NOLSAF_ITSELF) : null;
  const property = visit ? await db.property.findFirst({ where: { nrmsBookingKey: key, status: "APPROVED", rentalMode: "NIGHTLY" }, select: { id: true } }) : null;
  return res.json({ counted: property ? await recordEventStayOpen(db, visit, property.id) : false });
}));

// --------------------------------------------------------------- Partner

partnerRouter.use("/events", requireAuth as RequestHandler, requireWorkspaceAccess("SALES"), requireActivePartnerContract);

const whyBlocked = (partner: any, lines: Awaited<ReturnType<typeof partnerLines>>): string | null => !hasLine(lines, "STAYS") ? "You do not sell stays yet. Ask NoLSAF to switch on the Stays line."
  : partner?.distributionPausedAt ? "NoLSAF paused your links."
    : partner?.distributionEnabled === false ? "Your collection is switched off. Switch it on under Distribution to share events." : null;
const insightsSchema = z.object({ days: z.coerce.number().refine((n) => (INSIGHT_DAYS as readonly number[]).includes(n)).default(30), event: z.string().max(20).optional() });

/** How long a page that just went live stays among the events a partner sent. */
const NEW_PAGE_DAYS = 14;
/** An event corrected and sent again replaces the one that was declined. */
const newest = (sent: any[]) => sent.filter((event, i) => event.status !== "DECLINED" || !sent.slice(0, i).some((later) => sameEvent(later.name) === sameEvent(event.name)));

partnerRouter.get("/events", whenReady(true, async (req: SalesAuthedRequest, res) => {
  const partnerId = partnerIdFor(req);
  if (!partnerId) return res.status(403).json({ error: "Sales partner context required" });
  // An event stays on the partner's list for 60 days after it ends, so its results can still be read.
  const since = new Date(`${addDays(todayEat(), -60)}T00:00:00Z`);
  const [partner, lines, events, suggested, settings] = await Promise.all([
    ensureCode(partnerId),
    partnerLines(db, partnerId),
    db.salesEvent.findMany({ where: { status: "LIVE", OR: [{ endsOn: null }, { endsOn: { gte: since } }] }, orderBy: { startsOn: "asc" }, take: 100 }),
    db.salesEvent.findMany({ where: { proposedByPartnerId: partnerId, OR: [{ status: { in: ["PROPOSED", "DRAFT", "DECLINED"] } }, { status: "LIVE", liveAt: { gte: new Date(Date.now() - NEW_PAGE_DAYS * 86_400_000) } }] }, orderBy: { createdAt: "desc" }, take: 10 }),
    referralSettings(db),
  ]);
  const [programmes, figures, places, answers] = await Promise.all([programmesOn(db, events), eventFigures(db, events.map((e: any) => e.id), partnerId), placesOf(db, [...events, ...suggested].map((e: any) => e.id)), ownAnswers(db, suggested.map((e: any) => e.id))]);
  const code = partner?.distributionCode || "";
  const blocked = whyBlocked(partner, lines);
  const ended = (e: any) => Number(eventEnded(e));
  res.setHeader("Cache-Control", "no-store");
  return res.json({
    blocked,
    earning: lineEarns(settings, "STAYS"),
    today: todayEat(),
    events: events.sort((a: any, b: any) => ended(a) - ended(b) || bySoonest(a, b)).map((event: any) => ({
      ...eventView(event, places.get(event.id)!), state: eventState(event), programme: programmes.get(event.id) ?? null,
      url: `${publicOrigin()}/public/events/${event.slug}?by=${code}`,
      figures: figures.get(`${event.id}:${partnerId}`) ?? noFigures(),
    })),
    suggested: newest(suggested).map((event: any) => {
      const [place] = places.get(event.id)!, given = answers.get(event.id);
      return {
        key: event.publicKey, slug: event.slug, name: event.name, where: placesInWords(places.get(event.id)!), region: place?.region ?? null, startsOn: dayOrNull(event.startsOn), endsOn: dayOrNull(event.endsOn), expected: event.expected ?? null, over: eventEnded(event),
        status: event.status === "DECLINED" ? "DECLINED" : event.status === "LIVE" ? "PUBLISHED" : "WAITING", reason: event.status === "DECLINED" ? event.decisionReason : null, sentAt: event.createdAt,
        answers: given && place ? { ...given, country: place.country, region: place.region, venue: place.venue ?? null, latitude: place.latitude == null ? null : Number(place.latitude), longitude: place.longitude == null ? null : Number(place.longitude), officialUrl: event.officialUrl, note: event.proposalNote } : null,
      };
    }),
  });
}));

/** One event of the partner's list, also for 60 days after it is over. */
const sharedEvent = async (slug: unknown) => {
  const event = await liveEvent(slug);
  return event && (event.endsOn == null || isoDay(event.endsOn) >= addDays(todayEat(), -60)) ? event : null;
};

/** The partner's workspace for one event: links, cities, their own places near it and what to do next. */
partnerRouter.get("/events/:slug", staysLimit, whenReady(true, async (req: SalesAuthedRequest, res) => {
  const partnerId = partnerIdFor(req);
  if (!partnerId) return res.status(403).json({ error: "Sales partner context required" });
  const event = await sharedEvent(req.params.slug);
  if (!event) return res.status(404).json({ error: "This event is not open to share" });
  const [partner, lines, settings, figures, places] = await Promise.all([ensureCode(partnerId), partnerLines(db, partnerId), referralSettings(db), eventFigures(db, [event.id], partnerId), placesOf(db, [event.id])]);
  const all = places.get(event.id)!, work = await partnerEvent(db, event, all, partnerId), mine = figures.get(`${event.id}:${partnerId}`) ?? noFigures(), blocked = whyBlocked(partner, lines);
  const link = `${publicOrigin()}/public/events/${event.slug}`, code = partner?.distributionCode || "", ended = eventEnded(event), bookable = event.startsOn != null && !roomsOpenOn(event);
  res.setHeader("Cache-Control", "no-store");
  return res.json({
    blocked, earning: lineEarns(settings, "STAYS"), today: todayEat(), event: { ...eventView(event, all), state: eventState(event) }, url: `${link}?by=${code}`, ownersUrl: `${link}/owners?by=${code}`,
    programme: (await programmesOn(db, [event])).get(event.id) ?? null, roomsOpenOn: roomsOpenOn(event), sharerRatePercent: event.sharerRatePercent == null ? null : Number(event.sharerRatePercent), figures: mine, ...work,
    next: blocked ? [] : partnerNextSteps({ ended, bookable, opened: mine.opened, viewed: mine.viewed, booked: mine.booked + mine.started, ...work }),
  });
}));

partnerRouter.get("/events/:slug/insights", staysLimit, whenReady(true, async (req: SalesAuthedRequest, res) => {
  const partnerId = partnerIdFor(req), asked = insightsSchema.safeParse(req.query);
  if (!partnerId) return res.status(403).json({ error: "Sales partner context required" });
  if (!asked.success) return res.status(400).json({ error: "Choose one of the periods shown" });
  const event = await sharedEvent(req.params.slug);
  if (!event) return res.status(404).json({ error: "This event is not open to share" });
  res.setHeader("Cache-Control", "no-store");
  return res.json(await readEventInsights(db, [event], asked.data.days, async () => new Map(), new Date(), partnerId));
}));

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((v) => !Number.isNaN(Date.parse(`${v}T00:00:00Z`)) && isoDay(`${v}T00:00:00Z`) === v);
const text = (min: number, max: number) => z.string().trim().min(min).max(max).transform((v) => sanitizeText(v));
const optional = <T extends z.ZodTypeAny>(schema: T) => z.preprocess((v) => (typeof v === "string" && !v.trim() ? null : v), schema.nullish());
const website = z.string().trim().max(300).url().refine((v) => /^https:\/\//i.test(v), "Use an https address");

const country = z.string().trim().toUpperCase().refine((code) => countryNameOf(code) !== null);

/** The application travels as one JSON field beside the photo that proves it. */
const suggestSchema = z.object({
  name: text(5, 120), country: country.default("TZ"), region: text(2, 80), venue: optional(text(2, 160)), latitude: z.number().min(-90).max(90).nullish(), longitude: z.number().min(-180).max(180).nullish(),
  startsOn: optional(day), endsOn: optional(day), expected: optional(text(2, 60)),
  officialUrl: website, proofUrl: optional(website), note: optional(text(10, 300)), ...applicationFields,
}).strict();
const proofUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_PROOF_BYTES, files: 1, fields: 1, fieldSize: 8 * 1024 } }).single("proof");
const readProof = (req: Request, res: Response, next: NextFunction) => proofUpload(req, res, (error: any) => {
  if (!error) return next();
  return error.code === "LIMIT_FILE_SIZE" ? res.status(413).json({ error: "The photo is too large. The limit is 5 MB." }) : res.status(400).json({ error: "The photo could not be read. Try another one." });
});
const readJson = (value: unknown) => { try { return JSON.parse(String(value ?? "")); } catch { return {}; } };

/** How many stays this partner signed that guests of the pin could sleep in. */
async function ownStaysNear(partnerId: number, place: { country: string; latitude: number; longitude: number }): Promise<number> {
  const ids = (await staysNearPlace(db, { ...place, radiusKm: EVENT_RADIUS.default }, { count: true })).map((row) => row.property.id);
  if (!ids.length) return 0;
  const signed = await db.propertySalesAttribution.findMany({ where: { propertyId: { in: ids }, salesPartnerId: partnerId, status: { in: ["VERIFIED", "ACTIVE"] } }, select: { propertyId: true } });
  return new Set(signed.map((row: any) => row.propertyId)).size;
}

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

partnerRouter.get("/events/suggest/around", staysLimit, whenReady(true, async (req: SalesAuthedRequest, res) => {
  const partnerId = partnerIdFor(req), at = nearSchema.omit({ km: true }).safeParse(req.query);
  if (!partnerId) return res.status(403).json({ error: "Sales partner context required" });
  if (!at.success) return res.status(400).json({ error: "Place the pin first." });
  const { country: code, lat, lng } = at.data, point = { latitude: lat, longitude: lng };
  if (!pointInCountry(code, lat, lng)) return res.status(400).json({ error: `This pin is not in ${countryNameOf(code)}.` });
  const [road, mine] = await Promise.all([roadNear(point), ownStaysNear(partnerId, { country: code, ...point })]);
  res.setHeader("Cache-Control", "no-store");
  return res.json({ road, within: ROAD_WITHIN_M, mine });
}));

partnerRouter.post("/events/suggest", blockImpersonated as RequestHandler, suggestLimit, readProof as RequestHandler, whenReady(true, async (req: SalesAuthedRequest, res) => {
  const partnerId = partnerIdFor(req), refuse = (error: string, status = 400) => res.status(status).json({ error });
  if (!partnerId) return refuse("Sales partner context required", 403);
  if (!db.salesEventApplication) return res.status(503).json({ error: "Event pages need a database update first.", migrationNeeded: true });
  const parsed = suggestSchema.safeParse(readJson(req.body?.application));
  if (!parsed.success) return refuse(refusedWhy(parsed.error));
  const input = parsed.data, startsOn = input.startsOn ?? null, endsOn = input.endsOn || startsOn;
  const problem = dayProblem(startsOn, endsOn, input.expected);
  if (problem) return refuse(problem);
  const point = input.latitude != null && input.longitude != null ? { latitude: input.latitude, longitude: input.longitude } : null;
  // Before the organiser gives a date, the venue is often not chosen either.
  if (startsOn && !input.venue) return refuse("Name the stadium or start line.");
  if (startsOn && !point) return refuse("Point to the start line on the map.");
  if (point && !pointInCountry(input.country, point.latitude, point.longitude)) return refuse(`This pin is not in ${countryNameOf(input.country)}.`);
  if (looksLikeHotel(input.kind, input.venue, input.officialUrl).length && !input.note) return refuse("An answer looks like a hotel's. Explain it in a few words.");
  const photo = input.proofKind === "NEWS" ? null : (req as any).file?.buffer as Buffer | undefined;
  if (input.proofKind === "NEWS" && !input.proofUrl) return refuse("Add the link to the news or post.");
  if (input.proofKind !== "NEWS" && !photo) return refuse("Add a photo of the poster or letter.");
  if (photo && !isPhoto(photo)) return refuse("Use a JPG, PNG or WebP photo.");
  const partner = await db.salesPartnerProfile.findUnique({ where: { id: partnerId }, select: { agentCode: true, user: { select: { name: true, fullName: true, email: true, phone: true } } } });
  if (ownContact(input.organiserContact, partner?.user)) return refuse("Give the organiser's own contact, not yours.");
  if ((await db.salesEvent.count({ where: { proposedByPartnerId: partnerId, status: "PROPOSED" } })) >= MAX_WAITING) return refuse(`You already have ${MAX_WAITING} events waiting for NoLSAF.`, 409);
  // Asked first, so a photo is never stored for a table that is not there yet.
  await db.salesEventApplication.count({ where: { eventId: 0 } });
  const [slug, near] = await Promise.all([freeEventSlug(db, input.name, startsOn), point ? ownStaysNear(partnerId, { country: input.country, ...point }) : 0]);
  let proofFileId: string | null = null;
  if (photo) {
    try { proofFileId = await saveProof(photo, partnerId); }
    catch { return refuse("The photo could not be saved. Try again.", 502); }
  }
  let event: any;
  try {
    event = await db.$transaction(async (tx: any) => {
      const made = await tx.salesEvent.create({ data: {
        publicKey: newEventKey(), slug, status: "PROPOSED", name: input.name,
        startsOn: asDate(startsOn), endsOn: asDate(endsOn), expected: startsOn ? null : input.expected, officialUrl: input.officialUrl, proposalNote: input.note ?? null, proposedByPartnerId: partnerId,
      } });
      await tx.salesEventPlace.create({ data: { eventId: made.id, slug: placeSlug(input.region, input.venue, new Set()), country: input.country, region: input.region, venue: input.venue ?? null, ...(point ?? {}) } });
      await tx.salesEventApplication.create({ data: {
        eventId: made.id, kind: input.kind, organiser: input.organiser, organiserContact: input.organiserContact, proofKind: input.proofKind, proofUrl: input.proofKind === "NEWS" ? input.proofUrl : null, proofFileId,
        tie: input.tie, crowd: input.crowd, guestsFrom: input.guestsFrom, nights: input.nights, ownStays: input.ownStays, ownStaysNear: near, sharePlan: input.sharePlan,
      } });
      return made;
    });
  } catch (error) {
    if (proofFileId) await dropProof(proofFileId);
    throw error;
  }
  const where = `${input.region}, ${countryNameOf(input.country)}`;
  await audit(req as any, "SALES_EVENT_SUGGEST", "SALES_EVENT", null, { name: event.name, where, startsOn, organiser: input.organiser, proof: input.proofKind }, event.id);
  await notifyAdmins("sales_event_suggested", { eventName: event.name, region: where, partnerName: publicPartnerName(partner?.user, "FULL"), agentCode: partner?.agentCode || "", eventId: event.id, href: `/admin/sales/events/pages?event=${event.publicKey}` }).catch(() => undefined);
  await notifyUser(req.user!.id, "sales_event_received", { eventName: event.name, actionPath: "/sales/events" }).catch(() => undefined);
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

/** Where eventFigures keeps the guests nobody sent. */
const ownKey = (eventId: number) => `${eventId}:${NOLSAF_ITSELF}`;

/** Events NoLSAF only keeps an eye on. Nobody outside sees them, and they have no page yet. */
const KNOWN_ONLY = ["COMING", "DROPPED"];
const comingView = (event: any, places: EventPlace[]) => ({
  key: event.publicKey, slug: event.slug, name: event.name, startsOn: event.startsOn ? isoDay(event.startsOn) : null, endsOn: event.endsOn ? isoDay(event.endsOn) : null, expected: event.expected,
  officialUrl: event.officialUrl, note: event.proposalNote, places: places.map((p) => ({ country: p.country, region: p.region, venue: p.venue })),
});

/** Partners who can share an event page. */
const SHARES_EVENTS = { status: "ACTIVE", salesLines: { contains: "STAYS" } };

adminRouter.get("/events", limitSalesAdminRead as any, whenReady(true, async (_req, res) => {
  const [all, settings] = await Promise.all([db.salesEvent.findMany({ orderBy: { startsOn: "desc" }, take: 500 }), referralSettings(db)]);
  const events = all.filter((e: any) => !KNOWN_ONLY.includes(e.status));
  const [programmes, figures, places, names] = await Promise.all([
    programmesOn(db, events), eventFigures(db, events.map((e: any) => e.id)),
    placesOf(db, all.map((e: any) => e.id)),
    partnerNames([...new Set<number>(events.map((e: any) => e.proposedByPartnerId).filter(Boolean))]),
  ]);
  const of = (id: number) => [...figures].filter(([key]) => key.startsWith(`${id}:`) && key !== ownKey(id)).map(([, value]) => value);
  res.setHeader("Cache-Control", "no-store");
  const known = (status: string) => all.filter((e: any) => e.status === status).map((e: any) => comingView(e, places.get(e.id)!));
  return res.json({
    coming: known("COMING"), dropped: known("DROPPED"),
    partnersToTell: await db.salesPartnerProfile.count({ where: SHARES_EVENTS }),
    today: todayEat(), earning: lineEarns(settings, "STAYS"), maxSharerRate: MAX_SHARER_RATE, openCountries: openCountries(),
    events: events.map((event: any) => {
      const rows = of(event.id);
      return adminView(event, places.get(event.id)!, { programme: programmes.get(event.id) ?? null, figures: addUp(rows), own: figures.get(ownKey(event.id)) ?? noFigures(), partners: rows.length, suggestedBy: names.get(event.proposedByPartnerId)?.name ?? null });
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

/** Stays and free rooms of every city, and what needs doing. It takes longer than the list, so it is asked for on its own. */
adminRouter.get("/events/coverage", limitSalesAdminRead as any, whenReady(true, async (_req, res) => {
  res.setHeader("Cache-Control", "no-store");
  return res.json(await readEventNeeds(db));
}));

/** The graphs: people from the first look to the paid stay, over time and by where they came from. */
adminRouter.get("/events/insights", limitSalesAdminRead as any, whenReady(true, async (req, res) => {
  const asked = insightsSchema.safeParse(req.query);
  if (!asked.success) return res.status(400).json({ error: "Choose one of the periods shown" });
  const one = asked.data.event ? await byKey(asked.data.event) : null;
  if (asked.data.event && !one) return res.status(404).json({ error: "Event not found" });
  const events = one ? [one] : await db.salesEvent.findMany({ where: { status: { in: ["LIVE", "OFF"] } }, orderBy: { id: "desc" }, take: 300 });
  res.setHeader("Cache-Control", "no-store");
  return res.json(await readEventInsights(db, events, asked.data.days, partnerNames));
}));

/** What a finished event brought, city by city, and what to do differently next time. */
adminRouter.get("/events/:key/report", limitSalesAdminRead as any, whenReady(true, async (req: AuthedRequest, res) => {
  const event = await byKey(req.params.key);
  if (!event) return res.status(404).json({ error: "Event not found" });
  if (eventState(event) !== "ENDED") return res.status(409).json({ error: "The result is ready when the event is over." });
  const report = await readEventReport(db, event, partnerNames), places = (await placesOf(db, [event.id])).get(event.id)!;
  res.setHeader("Cache-Control", "no-store");
  return res.json({
    event: { key: event.publicKey, ...eventView(event, places) }, ...report,
    sealTicket: signReportSealTicket(req.user!.id, { kind: "EVENT_RESULT", title: `${event.name}: event result`, from: isoDay(event.startsOn), to: isoDay(event.endsOn), figures: reportFigures(report) }),
  });
}));

adminRouter.get("/events/:key/proof", limitSalesAdminRead as any, whenReady(true, async (req, res) => {
  const event = await byKey(req.params.key), row = event && await db.salesEventApplication?.findUnique({ where: { eventId: event.id }, select: { proofFileId: true } });
  const link = row?.proofFileId ? proofLink(row.proofFileId) : null;
  if (!link) return res.status(404).json({ error: "No photo was sent with this event" });
  await audit(req as any, "SALES_EVENT_PROOF_OPEN", "SALES_EVENT", null, null, event.id);
  res.setHeader("Cache-Control", "no-store");
  return res.redirect(302, link);
}));

adminRouter.get("/events/:key", limitSalesAdminRead as any, whenReady(true, async (req, res) => {
  const event = await byKey(req.params.key);
  if (!event) return res.status(404).json({ error: "Event not found" });
  const places = (await placesOf(db, [event.id])).get(event.id)!;
  const [nearby, figures, placeFigures] = await Promise.all([
    Promise.all(places.map((place) => staysNearPlace(db, place, { withHidden: true }))), eventFigures(db, [event.id]), eventFigures(db, [event.id], undefined, "place"),
  ]);
  const own = figures.get(ownKey(event.id)) ?? noFigures(), application = await readApplication(db, event, places[0]?.venue);
  figures.delete(ownKey(event.id));
  const near = nearby.flat();
  const signed = near.length ? await db.propertySalesAttribution.findMany({
    where: { propertyId: { in: near.map((r) => r.property.id) }, status: { in: ["VERIFIED", "ACTIVE"] } }, select: { propertyId: true, salesPartnerId: true },
  }) : [];
  const partnerIds = [...figures.keys()].map((key) => Number(key.split(":")[1]));
  const names = await partnerNames([...new Set<number>([...partnerIds, ...signed.map((s: any) => s.salesPartnerId)])]);
  const signer = new Map<number, number>(signed.map((s: any) => [s.propertyId, s.salesPartnerId]));
  res.setHeader("Cache-Control", "no-store");
  return res.json({
    event: adminView(event, places, { programme: (await programmesOn(db, [event])).get(event.id) ?? null, figures: addUp([...figures.values()]), own, partners: figures.size }), application,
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
/** An event we only know about: what it is, when and where. */
const comingSchema = z.object({
  name: text(3, 120), startsOn: optional(day), endsOn: optional(day), expected: optional(text(2, 60)), officialUrl: optional(website), note: optional(text(2, 300)),
  places: z.array(z.object({ country, region: text(2, 80), venue: optional(text(2, 160)) }).strict()).min(1).max(MAX_EVENT_PLACES),
}).strict();
const newComingSchema = comingSchema.extend({
  /** The name NoLSAF first knew it by, so an event changed or removed is not offered again. */
  was: optional(text(3, 120)), drop: z.boolean().optional(),
}).strict();

const CHANGED = "This event has already changed. Refresh and look again.";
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

function comingDates(input: z.infer<typeof comingSchema>) {
  const startsOn = input.startsOn ?? null, endsOn = input.endsOn ?? startsOn;
  return { startsOn, problem: dayProblem(startsOn, endsOn, input.expected), data: { name: input.name, startsOn: asDate(startsOn), endsOn: asDate(endsOn), expected: startsOn ? null : input.expected ?? null, officialUrl: input.officialUrl ?? null, proposalNote: input.note ?? null } };
}
const comingPlaces = (places: z.infer<typeof comingSchema>["places"]) => places.map((p) => placeSchema.parse(p));
const comingRefused = (error: z.ZodError) => FIELD_ERRORS[String([...(error.issues[0]?.path ?? [])].reverse().find((part) => typeof part === "string" && FIELD_ERRORS[part]))] || "Give the event name, its city and when it is.";

/** Put an event on the list of coming ones, or take one that NoLSAF knew off it. */
adminRouter.post("/events/coming", limitSalesAdminWrite as any, whenReady(true, async (req: AuthedRequest, res) => {
  const parsed = newComingSchema.safeParse(req.body ?? {});
  if (!parsed.success) return res.status(400).json({ error: comingRefused(parsed.error) });
  const { was, drop, ...input } = parsed.data, { startsOn, problem, data } = comingDates(input);
  if (problem && !drop) return res.status(400).json({ error: problem });
  const status = drop ? "DROPPED" : "COMING", slug = await freeEventSlug(db, was || input.name, startsOn);
  const event = await db.$transaction(async (tx: any) => {
    const created = await tx.salesEvent.create({ data: { ...data, publicKey: newEventKey(), slug, status, updatedById: req.user!.id } });
    await savePlaces(tx, created.id, comingPlaces(input.places));
    return created;
  });
  await audit(req as any, drop ? "SALES_EVENT_COMING_REMOVE" : "SALES_EVENT_COMING_ADD", "SALES_EVENT", null, { ...data, places: input.places }, event.id);
  return res.status(201).json({ event: { key: event.publicKey } });
}));

adminRouter.put("/events/coming/:key", limitSalesAdminWrite as any, whenReady(true, async (req: AuthedRequest, res) => {
  const parsed = comingSchema.safeParse(req.body ?? {});
  if (!parsed.success) return res.status(400).json({ error: comingRefused(parsed.error) });
  const { problem, data } = comingDates(parsed.data);
  if (problem) return res.status(400).json({ error: problem });
  const event = await byKey(req.params.key);
  if (!event) return res.status(404).json({ error: "Event not found" });
  const before = (await placesOf(db, [event.id])).get(event.id)!;
  const saved = await db.$transaction(async (tx: any) => {
    // Its address keeps the first name; it is made anew when the page is started.
    const { count } = await tx.salesEvent.updateMany({ where: { id: event.id, status: "COMING" }, data: { ...data, updatedById: req.user!.id } });
    if (count) await savePlaces(tx, event.id, comingPlaces(parsed.data.places));
    return count > 0;
  });
  if (!saved) return res.status(409).json({ error: CHANGED });
  await audit(req as any, "SALES_EVENT_COMING_UPDATE", "SALES_EVENT", { ...comingView(event, before) }, { ...data, places: parsed.data.places }, event.id);
  return res.json({ ok: true });
}));

/** Take it off the list, or put it back. */
adminRouter.post("/events/coming/:key/list", limitSalesAdminWrite as any, whenReady(true, async (req: AuthedRequest, res) => {
  const body = z.object({ listed: z.boolean() }).strict().safeParse(req.body ?? {});
  if (!body.success) return res.status(400).json({ error: "Choose to remove it or put it back." });
  const event = await byKey(req.params.key), [from, to] = body.data.listed ? ["DROPPED", "COMING"] : ["COMING", "DROPPED"];
  if (!event) return res.status(404).json({ error: "Event not found" });
  const { count } = await db.salesEvent.updateMany({ where: { id: event.id, status: from }, data: { status: to, updatedById: req.user!.id } });
  if (!count) return res.status(409).json({ error: CHANGED });
  await audit(req as any, body.data.listed ? "SALES_EVENT_COMING_ADD" : "SALES_EVENT_COMING_REMOVE", "SALES_EVENT", { status: from }, { status: to }, event.id);
  return res.json({ ok: true });
}));

adminRouter.post("/events", limitSalesAdminWrite as any, whenReady(true, async (req: AuthedRequest, res) => {
  const { coming, ...form } = req.body ?? {};
  const edit = readEdit(form, res);
  if (!edit) return;
  // A page started from the list of coming events takes that event over, so it is never there twice.
  const listed = coming == null ? null : await byKey(coming);
  if (coming != null && listed?.status !== "COMING") return res.status(409).json({ error: CHANGED });
  const slug = await freeEventSlug(db, edit.data.name, edit.startsOn, listed?.id);
  const event = await db.$transaction(async (tx: any) => {
    if (listed) {
      const { count } = await tx.salesEvent.updateMany({ where: { id: listed.id, status: "COMING" }, data: { ...edit.data, slug, status: "DRAFT", updatedById: req.user!.id } });
      if (!count) return null;
      await savePlaces(tx, listed.id, edit.places);
      return listed;
    }
    const created = await tx.salesEvent.create({ data: { ...edit.data, publicKey: newEventKey(), slug, status: "DRAFT", updatedById: req.user!.id } });
    await savePlaces(tx, created.id, edit.places);
    return created;
  });
  if (!event) return res.status(409).json({ error: CHANGED });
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

const statusSchema = z.object({ to: z.enum(["LIVE", "OFF", "DECLINED"]), reason: optional(text(5, 300)), tellPartners: z.boolean().optional() }).strict();
const FROM: Record<string, string[]> = { LIVE: ["PROPOSED", "DRAFT", "OFF"], OFF: ["LIVE"], DECLINED: ["PROPOSED"] };

adminRouter.post("/events/:key/status", limitSalesAdminWrite as any, whenReady(true, async (req: AuthedRequest, res) => {
  const body = statusSchema.safeParse(req.body ?? {});
  if (!body.success) return res.status(400).json({ error: "Give a short reason (5 to 300 characters)." });
  const event = await byKey(req.params.key);
  if (!event) return res.status(404).json({ error: "Event not found" });
  const { to, reason, tellPartners } = body.data;
  if (!FROM[to].includes(event.status)) return res.status(409).json({ error: CHANGED });
  if (to !== "LIVE" && !reason) return res.status(400).json({ error: "Give a short reason (5 to 300 characters)." });
  if (to === "LIVE") {
    const places = (await placesOf(db, [event.id])).get(event.id)!;
    const missing = missingForLive(event, places);
    if (missing.length) return res.status(409).json({ error: `Still needed before this page can go live: ${missing.join(", ")}.` });
    const problem = await noRoadTo(places);
    if (problem) return res.status(409).json({ error: problem });
  }
  const twin = to === "LIVE" ? await sameElsewhere(db, event) : null;
  if (twin) return res.status(409).json({ error: isProgramme(twin) ? `${twin.name} is already a programme on these days. Guests must find one page, not two.` : `${twin.name} already has a normal event page on these days. Take that page off first.` });
  const changed = await db.salesEvent.updateMany({
    where: { id: event.id, status: event.status },
    data: { status: to, decisionReason: to === "LIVE" ? null : reason, updatedById: req.user!.id, ...(to === "LIVE" && !event.liveAt ? { liveAt: new Date() } : {}) },
  });
  if (!changed.count) return res.status(409).json({ error: CHANGED });
  await audit(req as any, `SALES_EVENT_${to}`, "SALES_EVENT", { status: event.status }, { status: to, reason: reason ?? null }, event.id);
  // The partner who suggested it hears the first decision.
  if (event.proposedByPartnerId && !event.liveAt && to !== "OFF") {
    const partner = await db.salesPartnerProfile.findUnique({ where: { id: event.proposedByPartnerId }, select: { userId: true } });
    if (partner) await notifyUser(partner.userId, to === "LIVE" ? "sales_event_live" : "sales_event_declined", { eventName: event.name, reason: reason ?? null, actionPath: "/sales/events" }).catch(() => undefined);
  }
  // Only the first time a page goes live, so taking it off and back on never repeats the message.
  if (to === "LIVE" && !event.liveAt && tellPartners) void tellEveryPartner(event).catch((error) => console.error("[sales-events] partners were not told:", error?.message));
  return res.json({ ok: true });
}));

async function tellEveryPartner(event: any) {
  const [partners, places] = await Promise.all([db.salesPartnerProfile.findMany({ where: SHARES_EVENTS, select: { id: true, userId: true } }), placesOf(db, [event.id])]);
  const cities = [...new Set(places.get(event.id)!.filter((p) => countryOpen(p.country)).map((p) => p.region))];
  const told = { eventName: event.name, dates: eventDaysInWords(event), cities: cities.length > 3 ? `${cities.slice(0, 3).join(", ")} and ${cities.length - 3} more` : cities.join(", "), actionPath: "/sales/events" };
  const others = partners.filter((p: any) => p.id !== event.proposedByPartnerId);
  for (let i = 0; i < others.length; i += 5) await Promise.all(others.slice(i, i + 5).map((p: any) => notifyUser(p.userId, "sales_event_open", told)));
}

/** Start the next edition from one that is over: its story, cities, pins and chosen stays, never its dates or its percent. */
adminRouter.post("/events/:key/repeat", limitSalesAdminWrite as any, whenReady(true, async (req: AuthedRequest, res) => {
  const event = await byKey(req.params.key);
  if (!event) return res.status(404).json({ error: "Event not found" });
  if (!eventEnded(event)) return res.status(409).json({ error: "This event is not over yet." });
  const year = Number(isoDay(event.startsOn).slice(0, 4)) + 1;
  const made = await db.$transaction(async (tx: any) => {
    // One next edition, however many times the button is pressed.
    await tx.$queryRaw`SELECT id FROM sales_event WHERE id = ${event.id} FOR UPDATE`;
    const others = await tx.salesEvent.findMany({ where: { status: { in: ["PROPOSED", "DRAFT", "LIVE", "COMING"] }, OR: [{ startsOn: null }, { startsOn: { gt: event.endsOn ?? event.startsOn } }] }, select: { id: true, name: true, publicKey: true, status: true, startsOn: true, endsOn: true, expected: true } });
    const same = others.filter((e: any) => sameEvent(e.name) === sameEvent(event.name)), there = same.find((e: any) => e.status !== "COMING");
    if (there) return { key: there.publicKey as string, id: null };
    // The dates already written on the list of coming events are used, and its line there is done.
    const planned = same.find((e: any) => e.status === "COMING"), name = planned?.name ?? event.name.replace(/\b20\d\d\b/, String(year));
    const when = planned ? { startsOn: planned.startsOn, endsOn: planned.endsOn, expected: planned.expected } : { startsOn: null, endsOn: null, expected: String(year) };
    if (planned) await tx.salesEvent.update({ where: { id: planned.id }, data: { status: "DROPPED", updatedById: req.user!.id } });
    const created = await tx.salesEvent.create({ data: { name, story: event.story, officialUrl: event.officialUrl, ...when, publicKey: newEventKey(), slug: await freeEventSlug(tx, name, when.startsOn ? isoDay(when.startsOn) : null), status: "DRAFT", updatedById: req.user!.id } });
    for (const place of (await placesOf(tx, [event.id])).get(event.id)!) {
      const next = await tx.salesEventPlace.create({ data: { eventId: created.id, slug: place.slug, country: place.country, region: place.region, venue: place.venue, latitude: place.latitude, longitude: place.longitude, radiusKm: place.radiusKm, days: Prisma.DbNull, sortOrder: place.sortOrder } });
      const stays = await tx.salesEventStay.findMany({ where: { placeId: place.id }, select: { propertyId: true, choice: true } });
      if (stays.length) await tx.salesEventStay.createMany({ data: stays.map((s: any) => ({ placeId: next.id, propertyId: s.propertyId, choice: s.choice })) });
    }
    return { key: created.publicKey as string, id: created.id as number };
  });
  if (made.id) await audit(req as any, "SALES_EVENT_CREATE", "SALES_EVENT", null, { from: event.publicKey, expected: String(year) }, made.id);
  return res.status(made.id ? 201 : 200).json({ event: { key: made.key } });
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

/** A live, dated event and one of its cities where NoLSAF books stays, or why owners cannot be asked for it. */
async function cityToAsk(key: unknown, slug: string): Promise<{ event: any; place: EventPlace } | string> {
  const event = await byKey(key);
  const place = event && (await placesOf(db, [event.id])).get(event.id)!.find((p) => p.slug === slug);
  if (!place) return "City not found";
  if (event.status !== "LIVE" || event.startsOn == null || eventEnded(event)) return "Publish the event with its dates first.";
  if (!countryOpen(place.country) || place.latitude == null) return "NoLSAF does not book stays in this city yet.";
  return { event, place };
}

const leadFor = async (place: EventPlace) => {
  const regions = await db.salesRegion.findMany({ where: { status: "ACTIVE", leadPartnerId: { not: null } }, select: { id: true, name: true, areas: true, leadPartnerId: true } });
  const id = matchRegionId(place.region, regions), region = regions.find((r: any) => r.id === id);
  const lead = region ? await db.salesPartnerProfile.findFirst({ where: { id: region.leadPartnerId, status: "ACTIVE" }, select: { userId: true } }) : null;
  return lead ? { userId: lead.userId as number, region: region.name as string } : null;
};

adminRouter.get("/events/:key/places/:place/owners", limitSalesAdminRead as any, whenReady(true, async (req, res) => {
  const city = await cityToAsk(req.params.key, req.params.place);
  if (typeof city === "string") return res.status(404).json({ error: city });
  const [owners, lead, asks] = await Promise.all([ownersNear(db, city.event, city.place), leadFor(city.place), asksOf(db, [city.event.id])]);
  res.setHeader("Cache-Control", "no-store");
  return res.json({
    radiusKm: city.place.radiusKm, venue: city.place.venue ?? null, maxKm: EVENT_RADIUS.max,
    owners: owners.map(({ propertyId, ownerId, ...owner }) => ({ ref: propertyRef(propertyId), owner: owners.findIndex((o) => o.ownerId === ownerId), ...owner })),
    lead: lead ? { region: lead.region, asked: asks.get(city.event.id)!.places.get(city.place.id)?.lead ?? false } : null,
  });
}));

const goalSchema = z.object({ wanted: z.number().int().min(PLACES_WANTED.min).max(PLACES_WANTED.max) }).strict();

/** How many places to sleep NoLSAF wants near one venue. */
adminRouter.put("/events/:key/places/:place/wanted", limitSalesAdminWrite as any, whenReady(true, async (req: AuthedRequest, res) => {
  const body = goalSchema.safeParse(req.body ?? {});
  if (!body.success) return res.status(400).json({ error: `Choose ${PLACES_WANTED.min} to ${PLACES_WANTED.max} places.` });
  const city = await cityToAsk(req.params.key, String(req.params.place));
  if (typeof city === "string") return res.status(409).json({ error: city });
  const { event, place } = city, before = (await goalsOf(db, [event.id])).get(place.id) ?? PLACES_WANTED.default;
  if (before !== body.data.wanted) await auditOrThrow(db, req as any, TARGET_ACTION, "SALES_EVENT", { placeId: place.id, wanted: before }, { placeId: place.id, place: place.slug, wanted: body.data.wanted }, event.id);
  return res.json({ wanted: body.data.wanted });
}));

const askSchema = z.object({ stays: z.array(z.string().max(80)).max(200), lead: z.boolean() }).strict();
const askingNow = new Set<number>();

/** Ask owners to open rooms, once for an event each, and the regional lead to bring new ones. */
adminRouter.post("/events/:key/places/:place/ask", limitSalesAdminWrite as any, whenReady(true, async (req: AuthedRequest, res) => {
  const body = askSchema.safeParse(req.body ?? {});
  if (!body.success) return res.status(400).json({ error: "Choose who to ask." });
  const city = await cityToAsk(req.params.key, String(req.params.place));
  if (typeof city === "string") return res.status(409).json({ error: city });
  const { event, place } = city;
  if (askingNow.has(event.id)) return res.status(409).json({ error: "Owners are being asked right now. Look again in a moment." });
  askingNow.add(event.id);
  try {
    const near = await ownersNear(db, event, place), ids = near.map((o) => o.propertyId);
    const chosen = new Set(body.data.stays.map((ref) => resolveAmong("property", ref, ids)));
    const byOwner = new Map<number, string[]>();
    for (const stay of near) if (chosen.has(stay.propertyId) && !stay.asked) byOwner.set(stay.ownerId, [...(byOwner.get(stay.ownerId) ?? []), stay.title]);
    const known = (await asksOf(db, [event.id])).get(event.id)!.places.get(place.id);
    const lead = body.data.lead && !known?.lead ? await leadFor(place) : null;
    if (!byOwner.size && !lead) return res.status(409).json({ error: "Everyone you chose was already asked for this event." });
    // Written first: should a message fail, nobody is ever asked twice.
    await auditOrThrow(db, req as any, ASK_ACTION, "SALES_EVENT", null, { placeId: place.id, place: place.slug, ownerIds: [...byOwner.keys()], lead: Boolean(lead) }, event.id);
    const told = { eventName: event.name, region: place.region, dates: eventDaysInWords(event) };
    for (const [ownerId, stays] of byOwner) await notifyOwner(ownerId, "event_guests_coming", { ...told, stays: stays.length > 2 ? `${stays.slice(0, 2).join(", ")} and ${stays.length - 2} more` : stays.join(" and ") });
    if (lead) await notifyUser(lead.userId, "sales_event_region_need", { ...told, venue: place.venue ?? place.region, link: `${publicOrigin()}/public/events/${event.slug}/owners?city=${place.slug}`, actionPath: `/sales/events/${event.slug}?part=owners` });
    return res.json({ owners: byOwner.size, lead: Boolean(lead) });
  } finally { askingNow.delete(event.id); }
}));

const choiceSchema = z.object({ choice: z.enum(["FEATURED", "HIDDEN"]).nullable() }).strict();

adminRouter.put("/events/:key/places/:place/stays/:ref", limitSalesAdminWrite as any, whenReady(true, async (req: AuthedRequest, res) => {
  const body = choiceSchema.safeParse(req.body ?? {});
  if (!body.success) return res.status(400).json({ error: "Choose first, hidden or normal" });
  const event = await byKey(req.params.key);
  if (!event) return res.status(404).json({ error: "Event not found" });
  if (isProgramme(event)) return res.status(409).json({ error: "A programme shows every place that joined it. What an owner gives sets the order." });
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
