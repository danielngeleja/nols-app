/**
 * Sponsored event programmes: set-up and "I want to host" (docs/SPONSORED_EVENTS_STRATEGY.md).
 * The signed contract and joining are in eventProgrammeJoin.ts, selling in eventProgrammeSell.ts.
 *
 * Admin, under /api/admin/sales:
 *   GET  /programmes                               every programme, and events that have none
 *   POST /programmes                               { event, title }
 *   GET  /programmes/:key                          settings, sponsors, and the owners who answered
 *   PUT  /programmes/:key                          { title, settings, joinBy }
 *   PUT  /programmes/:key/sponsors                 { sponsors } those NoLSAF is talking to; never shown outside
 *   POST /programmes/:key/status                   { to, reason?, tellPartners? }
 *   GET  /programmes/:key/places/:place/owners     places near one city, and what each owner said
 *   POST /programmes/:key/places/:place/invite     { stays }
 *
 * Owner:   GET /api/owner/programmes, GET /count, PUT /:key/places/:ref { answer, rooms?, percent? }
 * Partner: GET /api/sales/programmes               the pitch, and their own signed places
 *
 * An answer binds nobody, and no money is kept or moved here.
 */
import { Router, type RequestHandler, type Response } from "express";
import { z } from "zod";
import { prisma } from "@nolsaf/prisma";
import { asyncHandler } from "../middleware/errorHandler.js";
import { type AuthedRequest, blockImpersonated, requireAuth, requireRole } from "../middleware/auth.js";
import { limitSalesAdminRead, limitSalesAdminWrite } from "../middleware/rateLimit.js";
import { partnerIdFor, requireActivePartnerContract, requireWorkspaceAccess, type SalesAuthedRequest } from "../middleware/salesWorkspace.js";
import { type Deal, dealMoney, dealsOf, numberOf, pdfOf } from "../lib/eventDeals.js";
import { sellChecks } from "../lib/eventProgrammeSell.js";
import { audit, auditOrThrow } from "../lib/audit.js";
import { rateLimitWithRedis } from "../lib/redisRateLimitStore.js";
import { notifyAdmins, notifyOwner, notifyUser } from "../lib/notifications.js";
import { publicPartnerName } from "../lib/salesDistribution.js";
import { eventTablesMissing } from "../lib/salesEventCredit.js";
import { eventDaysInWords } from "../lib/salesEventNeeds.js";
import { eventBonusKey, progressOf } from "../lib/eventPartnerBonus.js";
import { type EventPlace, placesInWords, placesOf } from "../lib/salesEventPlaces.js";
import { EVENT_KEY, addDays, eventEnded, sameElsewhere, staysNearPlace, todayEat } from "../lib/salesEvents.js";
import { propertyRef, resolveAmong } from "../lib/salesReference.js";
import {
  MAY_BECOME, PROGRAMME_KEY, SPONSOR_ROLES, STARTING_SETTINGS, STATUSES, type ProgrammeStatus,
  hostCities, hostsAmong, invitingProgrammes, newProgrammeKey, programmeForOthers, programmesOpen, roomTotals, roomsAsked, settingsOf, settingsSchema, sponsorSchema, unsignedSponsorIn, whyNotInviting,
} from "../lib/eventProgramme.js";
import { type SignedSponsor, dateOf, dayOf, eventNights, joinChecks, joinOpen } from "../lib/eventProgrammeJoin.js";
import { hasFinanceGrant } from "../lib/financeGrantStore.js";
import { pickImages } from "../lib/publicPropertyDto.js";
import { publicOrigin } from "./sales.distribution.js";

const db = prisma as any;
const adminRouter = Router();
const ownerRouter = Router();
const partnerRouter = Router();
const adminRead = limitSalesAdminRead as unknown as RequestHandler, adminWrite = limitSalesAdminWrite as unknown as RequestHandler;
export const ownerLimit = rateLimitWithRedis({ windowMs: 60_000, limit: 40, standardHeaders: "draft-7", legacyHeaders: false });
export const CHANGED = "This programme changed while you had it open. Look at it again.";
const say = (error: z.ZodError, fallback: string) => (error.issues[0]?.code === "custom" ? error.issues[0].message : fallback);

/** Until the tables exist: staff are told why, owners and partners simply have no programme. */
export const whenReady = (nothing: unknown, handler: (req: any, res: Response) => Promise<unknown>) => asyncHandler(async (req: any, res: Response) => {
  const missing = (error = "Programmes need a database update first.") => (nothing ? res.json(nothing) : res.status(503).json({ error, migrationNeeded: true }));
  // The tables can be there while a server started before them still runs with the old client.
  if (!db.eventProgramme) return missing("The server started before programmes were added. Restart it.");
  try { return await handler(req, res); } catch (error) {
    if (eventTablesMissing(error)) return missing();
    throw error;
  }
});

// ---------------------------------------------------------------- Admin

adminRouter.use("/programmes", requireAuth as RequestHandler, requireRole("ADMIN") as RequestHandler, blockImpersonated as RequestHandler);

export const load = async (key: unknown) => {
  const value = String(key || ""), programme = PROGRAMME_KEY.test(value) ? await db.eventProgramme.findUnique({ where: { publicKey: value } }) : null;
  const event = programme && (await db.salesEvent.findUnique({ where: { id: programme.eventId } }));
  return event ? { programme, event } : null;
};
export const sponsorsOf = (id: number): Promise<any[]> => db.eventProgrammeSponsor.findMany({ where: { programmeId: id }, orderBy: { id: "asc" } });
/** How far one programme is, and what it waits for now. `page` is the page of the programme where it is done. */
function standing(programme: any, event: any, signed: any[], joined: number, deals: Deal[], entries: any[]) {
  const settings = settingsOf(programme.settings), over = eventEnded(event), count = (state: string): number => entries.find((e) => e.state === state)?._count._all ?? 0, money = dealMoney(deals), owed = count("OWED");
  const waits = programme.status === "CLOSED" || over ? [] : programme.status === "JOINING" ? sellChecks({ programme, event, settings, sponsors: signed, joined }) : programme.status === "SELLING" ? [] : joinChecks({ event, title: programme.title, settings, joinBy: programme.joinBy, sponsors: signed });
  // One company can sign twice, as main sponsor and as the bank. It is one name here, with whichever logo is known.
  const partners = new Map<string, { name: string; provider: string | null; logo: string | null }>();
  for (const s of signed) {
    const same = String(s.name).trim().toLowerCase(), known = partners.get(same);
    partners.set(same, { name: known?.name ?? s.name, provider: known?.provider ?? s.provider ?? null, logo: known?.logo ?? deals.find((d) => d.role === s.role)?.logo ?? null });
  }
  const PAGE: Record<string, string> = { contract: "sponsors", covers: "sponsors", signed: "sponsors", owners: "owners", permits: "owners", page: "event", dates: "event" };
  return {
    firstDay: dayOf(event.startsOn), lastDay: dayOf(event.endsOn), over, joinBy: dayOf(programme.joinBy), needed: settings.ownersToOpen, community: settings.communityPercent,
    partners: [...partners.values()],
    others: deals.filter((d) => !d.role && d.signedOn && !d.ended).length,
    /** Null until a sponsor's value is written. */
    money: deals.length ? { promised: money.promised, received: money.received, late: money.late } : null,
    entries: { all: settings.entries, sold: count("VALID") },
    todo: [
      ...(money.late ? [{ key: "late", label: `TSh ${money.late.toLocaleString("en-US")} from sponsors is late`, page: "sponsors" }] : []),
      ...(owed ? [{ key: "owed", label: `${owed} ${owed === 1 ? "entry" : "entries"} to pay back`, page: "entries" }] : []),
      ...(over && programme.status === "SELLING" ? [{ key: "finish", label: "The event is over. Finish it", page: "entries" }] : []),
      ...waits.filter((c) => !c.done).map((c) => ({ key: c.key, label: c.label, page: PAGE[c.key] ?? "setup" })),
      ...(signed.length && !deals.some((d) => d.role) && programme.status !== "CLOSED" ? [{ key: "value", label: "What the sponsor pays is written", page: "sponsors" }] : []),
    ],
  };
}
/** Events a programme can be made for. */
const WITHOUT = { status: { in: ["PROPOSED", "DRAFT", "LIVE", "COMING"] } };

adminRouter.get("/programmes", adminRead, whenReady(null, async (_req, res) => {
  const [programmes, events] = await Promise.all([
    db.eventProgramme.findMany({ orderBy: { createdAt: "desc" }, take: 100 }),
    db.salesEvent.findMany({ where: { ...WITHOUT, OR: [{ endsOn: null }, { endsOn: { gte: new Date(`${todayEat()}T00:00:00Z`) } }] }, orderBy: { startsOn: "asc" }, take: 200 }),
  ]);
  const taken = new Set(programmes.map((p: any) => p.eventId));
  const free = events.filter((e: any) => !taken.has(e.id));
  const [own, places, counts, joins, signed, deals, entries] = await Promise.all([
    programmes.length ? db.salesEvent.findMany({ where: { id: { in: [...taken] } } }) : [],
    placesOf(db, [...free.map((e: any) => e.id), ...(taken as Set<number>)]),
    programmes.length ? db.eventProgrammeInterest.groupBy({ by: ["programmeId"], where: { state: "INTERESTED", programmeId: { in: programmes.map((p: any) => p.id) } }, _count: { _all: true } }) : [],
    programmes.length ? db.eventProgrammeProperty.findMany({ where: { state: { in: ["JOINED", "ENDED"] }, programmeId: { in: programmes.map((p: any) => p.id) } }, select: { programmeId: true, state: true } }) : [],
    programmes.length ? db.eventProgrammeSponsor.findMany({ where: { signedOn: { not: null }, programmeId: { in: programmes.map((p: any) => p.id) } }, orderBy: { id: "asc" } }) : [],
    dealsOf(db, programmes),
    programmes.length && db.eventEntry ? db.eventEntry.groupBy({ by: ["programmeId", "state"], where: { state: { in: ["VALID", "OWED"] }, programmeId: { in: programmes.map((p: any) => p.id) } }, _count: { _all: true } }) : [],
  ]);
  const eventOf = new Map<number, any>(own.map((e: any) => [e.id, e])), hosts = new Map<number, number>(counts.map((c: any) => [c.programmeId, c._count._all]));
  res.setHeader("Cache-Control", "no-store");
  return res.json({
    open: programmesOpen(),
    programmes: programmes.filter((p: any) => eventOf.has(p.eventId)).map((p: any) => ({
      ...standing(p, eventOf.get(p.eventId), signed.filter((s: any) => s.programmeId === p.id), joins.filter((j: any) => j.programmeId === p.id && j.state === "JOINED").length, deals.get(p.id) ?? [], entries.filter((e: any) => e.programmeId === p.id)),
      key: p.publicKey, event: eventOf.get(p.eventId).publicKey, title: p.title, status: p.status, dates: eventDaysInWords(eventOf.get(p.eventId)), where: placesInWords(places.get(p.eventId) ?? []), hosts: hosts.get(p.id) ?? 0, joined: joins.filter((j: any) => j.programmeId === p.id).length, sponsors: [...new Set(signed.filter((s: any) => s.programmeId === p.id).map((s: any) => s.name as string))], wanted: settingsOf(p.settings).wanted,
    })),
    events: free.map((e: any) => ({ key: e.publicKey, name: e.name, dates: eventDaysInWords(e), where: placesInWords(places.get(e.id) ?? []) })),
  });
}));

const title = z.string().trim().min(3).max(120).refine((v) => !/[<>]/.test(v));
const createSchema = z.object({ event: z.string().regex(EVENT_KEY), title }).strict();

adminRouter.post("/programmes", adminWrite, whenReady(null, async (req: AuthedRequest, res) => {
  const body = createSchema.safeParse(req.body ?? {});
  if (!body.success) return res.status(400).json({ error: "Choose an event and give the programme a title." });
  const event = await db.salesEvent.findFirst({ where: { publicKey: body.data.event, ...WITHOUT } });
  if (!event) return res.status(404).json({ error: "Event not found" });
  if (eventEnded(event)) return res.status(409).json({ error: "This event is over." });
  try {
    const made = await db.eventProgramme.create({ data: { publicKey: newProgrammeKey(), eventId: event.id, title: body.data.title, settings: STARTING_SETTINGS, updatedById: req.user!.id } });
    await audit(req as any, "EVENT_PROGRAMME_CREATE", "EVENT_PROGRAMME", null, { title: made.title, event: event.name }, made.id);
    return res.status(201).json({ key: made.publicKey });
  } catch (error: any) {
    if (error?.code === "P2002") return res.status(409).json({ error: "This event has a programme already." });
    throw error;
  }
}));

/** Partners by the property they signed. */
async function signersOf(ids: number[], partnerId?: number) {
  const rows = ids.length ? await db.propertySalesAttribution.findMany({ where: { propertyId: { in: ids }, status: { in: ["VERIFIED", "ACTIVE"] }, ...(partnerId ? { salesPartnerId: partnerId } : {}) }, select: { propertyId: true, salesPartnerId: true } }) : [];
  return new Map<number, number>(rows.map((r: any) => [r.propertyId, r.salesPartnerId]));
}

adminRouter.get("/programmes/:key", adminRead, whenReady(null, async (req, res) => {
  const found = await load(req.params.key);
  if (!found) return res.status(404).json({ error: "Programme not found" });
  const { programme, event } = found;
  const [sponsors, rows, all, joined] = await Promise.all([
    sponsorsOf(programme.id),
    db.eventProgrammeInterest.findMany({ where: { programmeId: programme.id }, orderBy: [{ answeredAt: "desc" }, { id: "asc" }], take: 2000 }),
    placesOf(db, [event.id]),
    db.eventProgrammeProperty.findMany({ where: { programmeId: programme.id } }) as Promise<any[]>,
  ]);
  const places = all.get(event.id) ?? [], cities = hostCities(places), ids = rows.map((r: any) => r.propertyId);
  const [properties, signers] = await Promise.all([
    ids.length ? db.property.findMany({ where: { id: { in: ids } }, select: { id: true, title: true, type: true, status: true, ward: true, district: true, regionName: true, basePrice: true, currency: true, photos: true, images: { select: { url: true, thumbnailUrl: true, status: true }, orderBy: { createdAt: "asc" }, take: 12 }, owner: { select: { name: true, fullName: true } } } }) : [],
    signersOf(ids),
  ]);
  const partnerIds = [...new Set(signers.values())];
  const partners = partnerIds.length ? await db.salesPartnerProfile.findMany({ where: { id: { in: partnerIds } }, select: { id: true, user: { select: { name: true, fullName: true } } } }) : [];
  const partnerName = new Map<number, string>(partners.map((p: any) => [p.id, publicPartnerName(p.user, "FULL")]));
  const property = new Map<number, any>(properties.map((p: any) => [p.id, p])), city = new Map<number, EventPlace>(places.map((p) => [p.id, p]));
  const joinedAt = new Map<number, any>(joined.map((j) => [j.propertyId, j])), nights = eventNights(event);
  const settings = settingsOf(programme.settings), named = unsignedSponsorIn(programme.title, sponsors);
  res.setHeader("Cache-Control", "no-store");
  return res.json({
    open: programmesOpen(),
    programme: { key: programme.publicKey, title: programme.title, status: programme.status, settings, invitedAt: programme.invitedAt, sellingAt: programme.sellingAt ?? null, joinBy: dayOf(programme.joinBy) },
    event: { key: event.publicKey, name: event.name, dates: eventDaysInWords(event), where: placesInWords(places), over: eventEnded(event) },
    cities: cities.map((p) => ({ slug: p.slug, region: p.region, venue: p.venue ?? null, radiusKm: p.radiusKm })),
    sponsors: sponsors.map((s) => ({ name: s.name, role: s.role, provider: s.provider, signedOn: dayOf(s.signedOn), endsOn: dayOf(s.contractEndsOn), contract: numberOf(s.contractFile), hasFile: Boolean(pdfOf(s.contractFile)) })),
    firstDay: dayOf(event.startsOn), lastDay: dayOf(event.endsOn),
    checks: joinChecks({ event, title: programme.title, settings, joinBy: programme.joinBy, sponsors: sponsors as SignedSponsor[] }),
    joining: joinOpen(programme),
    stopped: ["INVITING", "JOINING", "SELLING"].includes(programme.status) ? null : whyNotInviting({ open: programmesOpen(), event, cities: cities.length, named }),
    owners: rows.flatMap((r: any) => {
      const p = property.get(r.propertyId), j = joinedAt.get(r.propertyId), ended = j && j.state !== "JOINED";
      return p ? [{
        ref: propertyRef(p.id), title: p.title, type: p.type, area: p.ward || p.district || p.regionName || null, city: city.get(r.placeId)?.region ?? null, owner: p.owner?.fullName || p.owner?.name || null,
        // A place that left NoLSAF cannot host, whatever its owner said.
        state: p.status !== "APPROVED" ? "GONE" : j && (!ended || j.state === "REMOVED") ? j.state : r.state, rooms: r.rooms, percent: r.percent == null ? null : Number(r.percent),
        paidTo: j && !ended ? sponsors.find((s) => s.provider === j.provider)?.name ?? j.provider : null, until: j && !ended ? dayOf(j.routeEndsOn) : null,
        // The event moved after this owner agreed: the terms name other nights.
        oldDates: Boolean(j && !ended && nights && (dayOf(j.firstNight) !== nights.first || dayOf(j.lastNight) !== nights.last)),
        price: (p.currency || "TZS") === "TZS" && Number(p.basePrice) > 0 ? Number(p.basePrice) : null, partner: partnerName.get(signers.get(p.id) ?? 0) ?? null, askedAt: r.invitedAt ?? null, answeredAt: r.answeredAt, photo: pickImages({ images: p.images, photos: p.photos, limit: 1 })[0] ?? null,
      }] : [];
    }),
  });
}));

const editSchema = z.object({ title, settings: settingsSchema, joinBy: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional() }).strict();
/** What the terms say. Owners are agreeing to these, so they hold still while joining is open. */
const inTheTerms = (heading: string, s: ReturnType<typeof settingsOf>) => JSON.stringify([heading, s.levels, s.rooms, s.routeMonths, s.contributionTo]);

adminRouter.put("/programmes/:key", adminWrite, whenReady(null, async (req: AuthedRequest, res) => {
  const body = editSchema.safeParse(req.body ?? {});
  if (!body.success) return res.status(400).json({ error: say(body.error, "Check the numbers and try again.") });
  const found = await load(req.params.key);
  if (!found) return res.status(404).json({ error: "Programme not found" });
  const { programme, event } = found, sponsors = await sponsorsOf(programme.id), named = unsignedSponsorIn(body.data.title, sponsors), { joinBy, ...edit } = body.data;
  const hasJoined = await db.eventProgrammeProperty.count({ where: { programmeId: programme.id, state: "JOINED" } });
  const selling = programme.status === "SELLING", now = settingsOf(programme.settings);
  // A price or a last day that guests were promised holds still from the day tickets open.
  if (selling && (["entryFee", "refundDays", "nameDays", "entryOnly"] as const).some((key) => edit.settings[key] !== now[key])) return res.status(409).json({ error: "Tickets are open. The entry fee and the last days for guests cannot change now." });
  if (selling && JSON.stringify(edit.settings.organiser) !== JSON.stringify(now.organiser)) return res.status(409).json({ error: "Tickets are open. The organiser cannot change now." });
  if (selling && edit.settings.entries == null) return res.status(409).json({ error: "Tickets are open. Keep a number of entries." });
  if ((selling || programme.status === "JOINING" || hasJoined) && inTheTerms(edit.title, edit.settings) !== inTheTerms(programme.title, settingsOf(programme.settings))) return res.status(409).json({ error: "Owners are agreeing to this title, percent, rooms and months. They cannot change now." });
  // Partners were shown this bonus and went to owners with it: it may go up, never down.
  if (programme.invitedAt && (edit.settings.partnerBonus ?? 0) < (now.partnerBonus ?? 0)) return res.status(409).json({ error: "Sales partners were told this bonus. It can go up now, never down." });
  // Guests read this percent on the event page from the day tickets opened.
  if (programme.sellingAt && edit.settings.communityPercent < now.communityPercent) return res.status(409).json({ error: "Guests were told how much goes to the community. It can go up now, never down." });
  const lower = JSON.stringify(edit.settings.ranks) === JSON.stringify(now.ranks) ? null : (await dealsOf(db, [programme])).get(programme.id)!.find((d) => d.signedOn && !d.ended && d.rank !== "SUPPORTER" && edit.settings.ranks[d.rank] > d.cash);
  if (lower) return res.status(409).json({ error: `${lower.name} signed for its rank. This would put it lower.` });
  if (selling || programme.status === "JOINING") {
    // Any other change must leave joining allowed, for example a last day too close to the event.
    const broken = joinChecks({ event, title: edit.title, settings: edit.settings, joinBy: joinBy === undefined ? programme.joinBy : joinBy, sponsors: sponsors as SignedSponsor[] }).find((c) => !c.done && ["joinBy", "organiser"].includes(c.key));
    if (broken) return res.status(409).json({ error: `Owners are joining now: ${broken.label.toLowerCase()}.` });
  }
  if (named && programme.status === "INVITING") return res.status(409).json({ error: `Owners read this title now. Leave ${named} out until the contract is signed.` });
  // More entries may be added while selling; never fewer than are sold or held at this moment.
  const saved = await db.eventProgramme.updateMany({ where: { id: programme.id, status: programme.status, ...(selling ? { entriesTaken: { lte: edit.settings.entries! } } : {}) }, data: { ...edit, ...(joinBy === undefined ? {} : { joinBy: joinBy && dateOf(joinBy) }), updatedById: req.user!.id } });
  if (!saved.count) return res.status(409).json({ error: selling ? "More entries than that are sold or being paid for." : CHANGED });
  await audit(req as any, "EVENT_PROGRAMME_EDIT", "EVENT_PROGRAMME", { title: programme.title, settings: settingsOf(programme.settings) }, body.data, programme.id);
  return res.json({ ok: true });
}));

const sponsorsSchema = z.object({ sponsors: z.array(sponsorSchema).max(SPONSOR_ROLES.length).refine((all) => new Set(all.map((s) => s.role)).size === all.length, { message: "Each place can have one sponsor." }) }).strict();

adminRouter.put("/programmes/:key/sponsors", adminWrite, whenReady(null, async (req: AuthedRequest, res) => {
  const body = sponsorsSchema.safeParse(req.body ?? {});
  if (!body.success) return res.status(400).json({ error: say(body.error, "Give each sponsor a name.") });
  const found = await load(req.params.key);
  if (!found) return res.status(404).json({ error: "Programme not found" });
  const { programme, event } = found, before = await sponsorsOf(programme.id), next = body.data.sponsors, plain = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  if (next.some((s) => !before.some((b) => b.signedOn && b.role === s.role) && [programme.title, event.name].some((name) => plain(name) === plain(s.name)))) return res.status(400).json({ error: "That is the event's name. Write the company that sponsors it." });
  // A signed contract stays as it was signed; the page sends it back unchanged.
  const signed = before.filter((s) => s.signedOn);
  if (signed.some((s) => !next.some((n) => n.role === s.role && n.name === s.name && (n.provider ?? null) === (s.provider ?? null)))) return res.status(409).json({ error: "A signed sponsor cannot be changed here." });
  const open = next.filter((n) => !signed.some((s) => s.role === n.role));
  const named = ["INVITING", "JOINING", "SELLING"].includes(programme.status) ? unsignedSponsorIn(programme.title, next.map((n) => ({ ...n, signedOn: before.find((s) => s.role === n.role)?.signedOn }))) : null;
  if (named) return res.status(409).json({ error: `Owners read the title now, and it names ${named}. Change the title first.` });
  await db.$transaction(async (tx: any) => {
    await tx.eventProgrammeSponsor.deleteMany({ where: { programmeId: programme.id, signedOn: null } });
    if (open.length) await tx.eventProgrammeSponsor.createMany({ data: open.map((s) => ({ ...s, programmeId: programme.id })) });
    await auditOrThrow(tx, req as any, "EVENT_PROGRAMME_SPONSORS", "EVENT_PROGRAMME", before.map(({ name, role, provider }) => ({ name, role, provider })), next, programme.id);
  });
  return res.json({ ok: true });
}));

const statusSchema = z.object({ to: z.enum(STATUSES), reason: z.string().trim().min(5).max(300).optional(), tellPartners: z.boolean().default(false) }).strict();
const SHARES = { status: "ACTIVE", salesLines: { contains: "STAYS" } };

adminRouter.post("/programmes/:key/status", adminWrite, whenReady(null, async (req: AuthedRequest, res) => {
  const body = statusSchema.safeParse(req.body ?? {});
  if (!body.success) return res.status(400).json({ error: "Give a short reason (5 to 300 characters)." });
  const found = await load(req.params.key);
  if (!found) return res.status(404).json({ error: "Programme not found" });
  const { programme, event } = found, { to, reason, tellPartners } = body.data, from = programme.status as ProgrammeStatus;
  // Opening tickets, and everything after it, has its own steps (eventProgrammeSell.ts).
  if (to === "SELLING" || from === "SELLING" || !MAY_BECOME[from]?.includes(to) || (from === "CLOSED" && programme.sellingAt)) return res.status(409).json({ error: CHANGED });
  if (["INVITING", "JOINING"].includes(from) && to !== "JOINING" && !reason) return res.status(400).json({ error: "Give a short reason (5 to 300 characters)." });
  const places = (await placesOf(db, [event.id])).get(event.id) ?? [];
  if (to === "INVITING") {
    const why = whyNotInviting({ open: programmesOpen(), event, cities: hostCities(places).length, named: unsignedSponsorIn(programme.title, await sponsorsOf(programme.id)) });
    if (why) return res.status(409).json({ error: why });
  }
  // Opening joining, and closing it, touch what owners agreed to: both need the finance code.
  if ((to === "JOINING" || from === "JOINING") && !(await hasFinanceGrant(req as any))) return res.status(403).json({ error: "OTP required", require2fa: true });
  if (to === "JOINING") {
    const missing = programmesOpen() && !eventEnded(event) ? joinChecks({ event, title: programme.title, settings: settingsOf(programme.settings), joinBy: programme.joinBy, sponsors: (await sponsorsOf(programme.id)) as SignedSponsor[] }).find((c) => !c.done) : { label: "This event is not open" };
    if (missing) return res.status(409).json({ error: `Not yet: ${missing.label}.` });
    const twin = await sameElsewhere(db, event, true);
    if (twin) return res.status(409).json({ error: `${twin.name} also has a normal event page on these days. Take that page off first, so guests find one page.` });
  }
  if (from === "JOINING") {
    const joined: any[] = await db.eventProgrammeProperty.findMany({ where: { programmeId: programme.id, state: "JOINED" }, select: { ownerId: true } });
    if (to !== "CLOSED" && joined.length) return res.status(409).json({ error: "Owners have joined. The programme can only be closed now." });
    const now = new Date();
    const closed = await db.$transaction(async (tx: any) => {
      const moved = await tx.eventProgramme.updateMany({ where: { id: programme.id, status: "JOINING" }, data: { status: to, updatedById: req.user!.id } });
      if (!moved.count) return null;
      if (to !== "CLOSED") {
        // Someone may have joined since the look above; the row is locked now, so this count holds.
        if (await tx.eventProgrammeProperty.count({ where: { programmeId: programme.id, state: "JOINED" } })) throw Object.assign(new Error("joined"), { joined: true });
      }
      const ended = to === "CLOSED" ? await tx.eventProgrammeProperty.findMany({ where: { programmeId: programme.id, state: "JOINED" }, select: { ownerId: true } }) : [];
      if (ended.length) await tx.eventProgrammeProperty.updateMany({ where: { programmeId: programme.id, state: "JOINED" }, data: { state: "ENDED", endedAt: now, endReason: reason, endedById: req.user!.id } });
      await auditOrThrow(tx, req as any, `EVENT_PROGRAMME_${to}`, "EVENT_PROGRAMME", { status: from }, { status: to, reason, ended: ended.length }, programme.id);
      return ended as Array<{ ownerId: number }>;
    }).catch((error: any) => { if (error?.joined) return null; throw error; });
    if (!closed) return res.status(409).json({ error: CHANGED });
    for (const ownerId of new Set<number>(closed.map((r: { ownerId: number }) => r.ownerId))) await notifyOwner(ownerId, "event_programme_ended", { eventName: programme.title, reason });
    return res.json({ ok: true });
  }
  const first = to === "INVITING" && !programme.invitedAt;
  // From the day owners can join, the event itself is a programme, in the same step and for good.
  const changed = await db.$transaction(async (tx: any) => {
    const moved = await tx.eventProgramme.updateMany({ where: { id: programme.id, status: from }, data: { status: to, updatedById: req.user!.id, ...(first ? { invitedAt: new Date() } : {}), ...(to === "JOINING" ? { joiningAt: programme.joiningAt ?? new Date() } : {}) } });
    if (moved.count && to === "JOINING") await tx.salesEvent.update({ where: { id: event.id }, data: { kind: "PROGRAMME" } });
    return moved;
  });
  if (!changed.count) return res.status(409).json({ error: CHANGED });
  await audit(req as any, `EVENT_PROGRAMME_${to}`, "EVENT_PROGRAMME", { status: from }, { status: to, reason: reason ?? null }, programme.id);
  if (to === "JOINING" && !programme.joiningAt) void tellSignersToCall(programme).catch((error) => console.error("[programmes] signers were not told:", error?.message));
  if (to === "JOINING" && !programme.joiningAt) void tellOwnersToJoin(programme).catch((error) => console.error("[programmes] owners were not told:", error?.message));
  if (first && tellPartners) void tellPartnersOf(programme, places).catch((error) => console.error("[programmes] partners were not told:", error?.message));
  return res.json({ ok: true });
}));

async function tellPartnersOf(programme: any, places: EventPlace[]) {
  const partners = await db.salesPartnerProfile.findMany({ where: SHARES, select: { userId: true } });
  const told = { eventName: programme.title, region: placesInWords(places), actionPath: "/sales/events" };
  for (let i = 0; i < partners.length; i += 5) await Promise.all(partners.slice(i, i + 5).map((p: any) => notifyUser(p.userId, "sales_programme_open", told)));
}

/** Each partner once, with how many of their own places can accept now. */
async function tellSignersToCall(programme: any) {
  const rows: any[] = await db.eventProgrammeInterest.findMany({ where: { programmeId: programme.id, state: { in: ["INTERESTED", "INVITED"] } }, select: { propertyId: true } });
  const signers = await signersOf(rows.map((r) => r.propertyId)), counts = new Map<number, number>();
  for (const partnerId of signers.values()) counts.set(partnerId, (counts.get(partnerId) ?? 0) + 1);
  const partners: any[] = counts.size ? await db.salesPartnerProfile.findMany({ where: { id: { in: [...counts.keys()] }, status: "ACTIVE" }, select: { id: true, userId: true } }) : [];
  const joinBy = eventDaysInWords({ startsOn: programme.joinBy, endsOn: null });
  for (let i = 0; i < partners.length; i += 5) await Promise.all(partners.slice(i, i + 5).map((p) => notifyUser(p.userId, "sales_programme_terms", { eventName: programme.title, count: counts.get(p.id), joinBy, actionPath: "/sales/events" })));
}

/** Everyone who said yes, or never answered, hears once that the real terms are ready. */
async function tellOwnersToJoin(programme: any) {
  const rows: any[] = await db.eventProgrammeInterest.findMany({ where: { programmeId: programme.id, state: { in: ["INTERESTED", "INVITED"] } }, select: { ownerId: true }, distinct: ["ownerId"] });
  const told = { eventName: programme.title, joinBy: eventDaysInWords({ startsOn: programme.joinBy, endsOn: null }) };
  for (let i = 0; i < rows.length; i += 5) await Promise.all(rows.slice(i, i + 5).map((r) => notifyOwner(r.ownerId, "event_programme_terms", told)));
}

/** One city of a programme, its nearby places, and what each owner said already. */
async function aroundCity(key: unknown, slug: string) {
  const found = await load(key);
  const place = found && hostCities((await placesOf(db, [found.event.id])).get(found.event.id) ?? []).find((p) => p.slug === slug);
  if (!found || !place) return null;
  const near = await staysNearPlace(db, place, { everyone: true }), ids = near.map((r) => r.property.id);
  const [owners, rows] = await Promise.all([
    ids.length ? db.property.findMany({ where: { id: { in: ids } }, select: { id: true, ownerId: true } }) : [],
    ids.length ? db.eventProgrammeInterest.findMany({ where: { programmeId: found.programme.id, propertyId: { in: ids } }, select: { propertyId: true, state: true } }) : [],
  ]);
  return { ...found, place, near, ownerOf: new Map<number, number>(owners.map((o: any) => [o.id, o.ownerId])), said: new Map<number, string>(rows.map((r: any) => [r.propertyId, r.state])) };
}

adminRouter.get("/programmes/:key/places/:place/owners", adminRead, whenReady(null, async (req, res) => {
  const city = await aroundCity(req.params.key, String(req.params.place));
  if (!city) return res.status(404).json({ error: "City not found" });
  const owners = [...new Set(city.ownerOf.values())];
  res.setHeader("Cache-Control", "no-store");
  return res.json({
    radiusKm: city.place.radiusKm,
    owners: city.near.filter((r) => city.ownerOf.has(r.property.id)).sort((a, b) => a.km - b.km).map(({ property: p, km }) => ({
      ref: propertyRef(p.id), owner: owners.indexOf(city.ownerOf.get(p.id)!), title: String(p.title || "Stay"), area: p.ward || p.district || p.regionName || null, km, state: city.said.get(p.id) ?? null,
    })),
  });
}));

const inviteSchema = z.object({ stays: z.array(z.string().max(80)).min(1).max(300) }).strict();

adminRouter.post("/programmes/:key/places/:place/invite", adminWrite, whenReady(null, async (req: AuthedRequest, res) => {
  const body = inviteSchema.safeParse(req.body ?? {});
  if (!body.success) return res.status(400).json({ error: "Choose who to invite." });
  const city = await aroundCity(req.params.key, String(req.params.place));
  if (!city) return res.status(404).json({ error: "City not found" });
  const { programme, event, place } = city;
  if (!(programme.status === "INVITING" || joinOpen(programme)) || !programmesOpen()) return res.status(409).json({ error: "Open the programme to owners first." });
  if (eventEnded(event)) return res.status(409).json({ error: "This event is over." });
  const ids = city.near.map((r) => r.property.id), chosen = new Set(body.data.stays.map((ref) => resolveAmong("property", ref, ids)));
  const now = new Date(), byOwner = new Map<number, string[]>();
  for (const { property } of city.near) {
    const ownerId = city.ownerOf.get(property.id);
    if (!ownerId || !chosen.has(property.id) || city.said.has(property.id)) continue;
    // The table allows one row a property, so two admins pressing together still ask once.
    const made = await db.eventProgrammeInterest.createMany({ data: [{ programmeId: programme.id, placeId: place.id, propertyId: property.id, ownerId, state: "INVITED", invitedAt: now }], skipDuplicates: true });
    if (made.count) byOwner.set(ownerId, [...(byOwner.get(ownerId) ?? []), String(property.title || "your place")]);
  }
  if (!byOwner.size) return res.status(409).json({ error: "Everyone you chose was already invited." });
  await audit(req as any, "EVENT_PROGRAMME_INVITE", "EVENT_PROGRAMME", null, { place: place.slug, ownerIds: [...byOwner.keys()] }, programme.id);
  for (const [ownerId, titles] of byOwner) {
    await notifyOwner(ownerId, "event_programme_invited", { eventName: programme.title, region: place.region, dates: eventDaysInWords(event), stays: titles.length > 2 ? `${titles.slice(0, 2).join(", ")} and ${titles.length - 2} more` : titles.join(" and ") });
  }
  return res.json({ owners: byOwner.size });
}));

// ---------------------------------------------------------------- Owner

ownerRouter.use(requireAuth as RequestHandler, requireRole("OWNER") as RequestHandler);
const NONE = { programmes: [] }, NO_COUNT = { waiting: 0, any: false };

export const ownPlaces = (ownerId: number) => db.property.findMany({ where: { ownerId, status: "APPROVED", rentalMode: "NIGHTLY", latitude: { not: null }, longitude: { not: null } }, select: { id: true, latitude: true, longitude: true }, take: 200 });
const joinedOf = async (ownerId: number, programmeIds: number[]) => new Map<string, any>((programmeIds.length ? await db.eventProgrammeProperty.findMany({ where: { ownerId, programmeId: { in: programmeIds } } }) : []).map((r: any) => [`${r.programmeId}:${r.propertyId}`, r]));
/** What this place can do now, or null when the programme no longer concerns it. */
const stageOf = (programme: any, row: any) => (row?.state === "JOINED" ? "JOINED" : row?.state === "REMOVED" ? "REMOVED" : programme.status === "INVITING" ? "ASK" : joinOpen(programme) ? "JOIN" : null);
const answersOf = async (ownerId: number, programmeIds: number[]) => new Map<string, any>((programmeIds.length ? await db.eventProgrammeInterest.findMany({ where: { ownerId, programmeId: { in: programmeIds } } }) : []).map((r: any) => [`${r.programmeId}:${r.propertyId}`, r]));

/** For the side menu: how many of the owner's places still have no answer. */
ownerRouter.get("/count", ownerLimit, whenReady(NO_COUNT, async (req: AuthedRequest, res) => {
  const open = await invitingProgrammes(db);
  if (!open.length) return res.json(NO_COUNT);
  const hosts = await hostsAmong(db, await ownPlaces(req.user!.id), open), ids = open.map((o) => o.programme.id), [said, joined] = await Promise.all([answersOf(req.user!.id, ids), joinedOf(req.user!.id, ids)]);
  const stages = hosts.map((h) => { const at = `${h.programme.id}:${h.row.property.id}`; return { stage: stageOf(h.programme, joined.get(at)), state: said.get(at)?.state ?? "INVITED" }; }).filter((s) => s.stage);
  // Someone who said yes has one more thing to do once the terms are ready.
  const waiting = stages.filter((s) => (s.stage === "ASK" && s.state === "INVITED") || (s.stage === "JOIN" && s.state !== "DECLINED")).length;
  return res.json({ waiting, any: stages.length > 0 });
}));

/** For the owner's own list of properties: which of them are in a programme, by the id that list already holds. */
ownerRouter.get("/joined", ownerLimit, whenReady({ joined: [] }, async (req: AuthedRequest, res) => {
  const rows: any[] = await db.eventProgrammeProperty.findMany({ where: { ownerId: req.user!.id, state: "JOINED", routeEndsOn: { gte: dateOf(todayEat()) } } });
  const titles = new Map<number, string>((rows.length ? await db.eventProgramme.findMany({ where: { id: { in: rows.map((r) => r.programmeId) } }, select: { id: true, title: true } }) : []).map((p: any) => [p.id, p.title]));
  return res.json({ joined: rows.map((r) => ({ propertyId: r.propertyId, title: titles.get(r.programmeId) ?? "an event", percent: Number(r.percent) })) });
}));

ownerRouter.get("/", ownerLimit, whenReady(NONE, async (req: AuthedRequest, res) => {
  const open = await invitingProgrammes(db);
  res.setHeader("Cache-Control", "no-store");
  if (!open.length) return res.json(NONE);
  const ids = open.map((o) => o.programme.id);
  const [hosts, said, joined, sponsors] = await Promise.all([ownPlaces(req.user!.id).then((mine: any[]) => hostsAmong(db, mine, open)), answersOf(req.user!.id, ids), joinedOf(req.user!.id, ids), db.eventProgrammeSponsor.findMany({ where: { programmeId: { in: ids }, signedOn: { not: null } } })]);
  const totals = await roomTotals([...new Map(hosts.map((h) => [h.row.property.id, h.row.property])).values()]);
  return res.json({
    programmes: open.flatMap(({ programme, event }) => {
      const mine = hosts.filter((h) => h.programme.id === programme.id && stageOf(programme, joined.get(`${programme.id}:${h.row.property.id}`))), settings = settingsOf(programme.settings), nights = eventNights(event);
      return mine.length ? [{
        ...programmeForOthers(programme, event, sponsors.filter((s: any) => s.programmeId === programme.id)),
        joinBy: joinOpen(programme) ? dayOf(programme.joinBy) : null, nights: nights ? Math.round((Date.parse(nights.last) - Date.parse(nights.first)) / 86_400_000) + 1 : null,
        places: mine.map(({ row, place }) => {
          const p = row.property, j = joined.get(`${programme.id}:${p.id}`), stage = stageOf(programme, j), answer = said.get(`${programme.id}:${p.id}`), total = totals.get(p.id) ?? null;
          return {
            ref: propertyRef(p.id), title: String(p.title || "Your place"), region: place.region, venue: place.venue ?? null, km: row.km, photo: pickImages({ images: p.images, photos: p.photos, limit: 1 })[0] ?? null,
            price: (p.currency || "TZS") === "TZS" && Number(p.basePrice) > 0 ? Number(p.basePrice) : null, rooms: total, asked: roomsAsked(settings.rooms, total ?? settings.rooms * 2),
            stage, joined: stage === "JOINED" ? {
              rooms: j.rooms, percent: Number(j.percent), until: dayOf(j.routeEndsOn), sponsor: sponsors.find((s: any) => s.programmeId === programme.id && s.provider === j.provider)?.name ?? null,
              oldDates: Boolean(nights && (dayOf(j.firstNight) !== nights.first || dayOf(j.lastNight) !== nights.last)),
            } : null,
            answer: answer && answer.state !== "INVITED" ? { state: answer.state, rooms: answer.rooms, percent: answer.percent == null ? null : Number(answer.percent) } : null,
          };
        }),
      }] : [];
    }),
  });
}));

const answerSchema = z.discriminatedUnion("answer", [
  z.object({ answer: z.literal("INTERESTED"), rooms: z.number().int().min(1).max(500), percent: z.number().min(1).max(20).nullable() }).strict(),
  z.object({ answer: z.literal("DECLINED") }).strict(),
]);

ownerRouter.put("/:key/places/:ref", blockImpersonated as RequestHandler, ownerLimit, whenReady(null, async (req: AuthedRequest, res) => {
  const body = answerSchema.safeParse(req.body ?? {});
  if (!body.success) return res.status(400).json({ error: "Choose how many rooms you could keep." });
  const ownerId = req.user!.id, open = (await invitingProgrammes(db)).filter((o) => o.programme.publicKey === req.params.key);
  const mine = open.length ? await ownPlaces(ownerId) : [], propertyId = resolveAmong("property", req.params.ref, mine.map((p: any) => p.id));
  const [host] = propertyId ? await hostsAmong(db, mine.filter((p: any) => p.id === propertyId), open) : [];
  if (!host) return res.status(404).json({ error: "This place cannot answer for this event now." });
  const { programme, place, row } = host, settings = settingsOf(programme.settings);
  const stage = stageOf(programme, await db.eventProgrammeProperty.findUnique({ where: { programmeId_propertyId: { programmeId: programme.id, propertyId: row.property.id } } }));
  // Once the terms are ready, a yes is given by joining; a no can still be said.
  if (stage !== "ASK" && !(stage === "JOIN" && body.data.answer === "DECLINED")) return res.status(409).json({ error: "This place cannot answer now. Open the page again." });
  const answer = body.data.answer === "INTERESTED" ? { rooms: body.data.rooms, percent: body.data.percent } : { rooms: null, percent: null };
  if (answer.rooms != null) {
    const total = (await roomTotals([row.property])).get(row.property.id) ?? null, least = roomsAsked(settings.rooms, total ?? settings.rooms * 2);
    if (total != null && answer.rooms > total) return res.status(400).json({ error: `This place has ${total} ${total === 1 ? "room" : "rooms"}.` });
    if (answer.rooms < least) return res.status(400).json({ error: `Keep at least ${least} ${least === 1 ? "room" : "rooms"} for the event.` });
  }
  if (answer.percent != null && !settings.levels.includes(answer.percent)) return res.status(400).json({ error: "Choose one of the percents shown." });
  const key = { programmeId: programme.id, propertyId: row.property.id }, before = await db.eventProgrammeInterest.findUnique({ where: { programmeId_propertyId: key } });
  const data = { ownerId, placeId: place.id, state: body.data.answer, ...answer, answeredAt: new Date() };
  await db.eventProgrammeInterest.upsert({ where: { programmeId_propertyId: key }, create: { ...key, ...data }, update: data });
  await audit(req as any, "EVENT_PROGRAMME_ANSWER", "EVENT_PROGRAMME", before ? { state: before.state, rooms: before.rooms, percent: before.percent == null ? null : Number(before.percent) } : null, { propertyId: row.property.id, state: data.state, ...answer }, programme.id);
  if (data.state === "INTERESTED" && before?.state !== "INTERESTED") {
    void notifyAdmins("event_programme_host", { eventName: programme.title, propertyTitle: row.property.title, rooms: answer.rooms, region: place.region, programmeKey: programme.publicKey });
  }
  return res.json({ ok: true });
}));

// ---------------------------------------------------------------- Partner

partnerRouter.use("/programmes", requireAuth as RequestHandler, requireWorkspaceAccess("SALES"), requireActivePartnerContract);

/** Days a finished event stays on a partner's page: the bonus is earned after the last guest has left. */
const FOLLOW_DAYS = 60;

partnerRouter.get("/programmes", ownerLimit, whenReady(NONE, async (req: SalesAuthedRequest, res) => {
  const partnerId = partnerIdFor(req);
  res.setHeader("Cache-Control", "no-store");
  if (!programmesOpen()) return res.json(NONE);
  const open = await invitingProgrammes(db);
  const claims: any[] = await db.propertySalesAttribution.findMany({ where: { salesPartnerId: partnerId, status: { in: ["VERIFIED", "ACTIVE"] } }, select: { propertyId: true, productType: true, attributedAt: true, reassignedAt: true }, take: 2000 });
  const signed = [...new Set<number>(claims.map((c) => c.propertyId))];
  const joins: any[] = signed.length ? await db.eventProgrammeProperty.findMany({ where: { propertyId: { in: signed }, state: { in: ["JOINED", "ENDED"] } } }) : [];
  const past = await finishedProgrammes(joins, open);
  if (!open.length && !past.length) return res.json(NONE);
  const ids = [...open, ...past].map((o) => o.programme.id), followed = joins.filter((j) => ids.includes(j.programmeId));
  const mine: any[] = signed.length ? await db.property.findMany({ where: { id: { in: signed } }, select: { id: true, title: true, status: true, latitude: true, longitude: true } }) : [];
  const [hosts, sponsors, partner, progress, said] = await Promise.all([
    hostsAmong(db, mine.filter((p) => p.status === "APPROVED"), open), db.eventProgrammeSponsor.findMany({ where: { programmeId: { in: ids }, signedOn: { not: null } } }), db.salesPartnerProfile.findUnique({ where: { id: partnerId }, select: { distributionCode: true } }),
    progressOf(db, partnerId!, followed, claims), signed.length ? db.eventProgrammeInterest.findMany({ where: { programmeId: { in: ids }, propertyId: { in: signed } }, select: { programmeId: true, propertyId: true, state: true } }) : [],
  ]);
  const code = partner?.distributionCode, titles = new Map(mine.map((p) => [p.id, String(p.title || "Place")]));
  // The partner signed these, so they may know the answer; never the percent, the guests or the money.
  const placesOfProgramme = (programme: any, places: EventPlace[]) => {
    const near = hosts.filter((h) => h.programme.id === programme.id), joined = followed.filter((j) => j.programmeId === programme.id);
    const line = (propertyId: number, title: string, region: string, km: number | null) => {
      const join = joined.find((j) => j.propertyId === propertyId), got = progress.get(eventBonusKey(programme.id, propertyId));
      const claim = claims.find((c) => c.propertyId === propertyId && c.productType === "MARKETPLACE");
      return {
        title, region, km, state: join ? "JOINED" : (said as any[]).find((s) => s.programmeId === programme.id && s.propertyId === propertyId)?.state ?? null,
        stay: got?.stay ?? null, bonus: got?.bonus ?? null, earns: got ? got.earns : Boolean(claim),
      };
    };
    return [
      ...near.map(({ row, place }) => line(row.property.id, String(row.property.title || "Place"), place.region, row.km)),
      // A place that joined and is hidden now, or whose event is over, is still followed to its bonus.
      ...joined.filter((j) => !near.some((h) => h.row.property.id === j.propertyId)).map((j) => line(j.propertyId, titles.get(j.propertyId) ?? "Place", places.find((p) => p.id === j.placeId)?.region ?? "", null)),
    ];
  };
  return res.json({
    programmes: [...open.map((o) => ({ ...o, over: false })), ...past.map((o) => ({ ...o, over: true }))].map(({ programme, event, places, over }) => ({
      ...programmeForOthers(programme, event, sponsors.filter((s: any) => s.programmeId === programme.id)), where: placesInWords(places), over, joining: joinOpen(programme) && !over ? "OPEN" : over || programme.status === "SELLING" || (programme.joinBy && dayOf(programme.joinBy)! < todayEat()) ? "OVER" : "NOT_YET", bonus: settingsOf(programme.settings).partnerBonus,
      // The event's own page for owners once it is public, else the form that asks for a visit.
      link: event.status === "LIVE" ? `${publicOrigin()}/public/events/${event.slug}/owners?city=${places[0]?.slug ?? ""}${code ? `&by=${code}` : ""}` : `${publicOrigin()}/public/request-a-visit`,
      places: placesOfProgramme(programme, places),
    })),
  });
}));

/** Events that are over, or no longer asking owners, where this partner's places hosted. */
async function finishedProgrammes(joins: any[], open: Array<{ programme: any }>) {
  const ids = [...new Set(joins.map((j) => j.programmeId))].filter((id) => !open.some((o) => o.programme.id === id));
  const programmes: any[] = ids.length ? await db.eventProgramme.findMany({ where: { id: { in: ids }, sellingAt: { not: null }, calledOffAt: null } }) : [];
  if (!programmes.length) return [];
  const eventIds = programmes.map((p) => p.eventId), since = addDays(todayEat(), -FOLLOW_DAYS);
  const [events, places] = await Promise.all([db.salesEvent.findMany({ where: { id: { in: eventIds } } }), placesOf(db, eventIds)]);
  return programmes.flatMap((programme) => {
    const event = events.find((e: any) => e.id === programme.eventId), last = event && dayOf(event.endsOn ?? event.startsOn);
    return last && last >= since && !["DECLINED", "DROPPED", "OFF"].includes(event.status) ? [{ programme, event, places: hostCities(places.get(event.id) ?? []) }] : [];
  });
}

export { adminRouter as adminEventProgrammesRouter, ownerRouter as ownerEventProgrammesRouter, partnerRouter as salesEventProgrammesRouter };
