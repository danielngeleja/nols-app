/**
 * Selling a sponsored programme, phase 3 (docs/SPONSORED_EVENTS_STRATEGY.md).
 *
 * Admin, under /api/admin/sales/programmes (all changes need the finance code):
 *   GET  /:key/sales                 checks, entries, stays and money, each kind on its own line
 *   GET  /:key/entries?state&q&page  the runners
 *   GET  /:key/refunds               entry money to send back, one line a payment
 *   POST /:key/refunds/:ref          { reference } the money was sent
 *   POST /:key/permits               the permits as one PDF; GET opens it
 *   POST /:key/open-tickets
 *   POST /:key/finish                after the event: selling ends, owners stay in their route
 *   POST /:key/call-off              { reason } every entry is owed back
 *
 * Public, under /api/public/event-entries:
 *   GET  /offer?property&checkIn&checkOut&room?&rooms&guests   entries for a stay, or null
 *   GET  /mark?property              the event this place hosts, for its own page, or null
 *   GET  /:order                     the tickets; the address itself is the key
 *   PUT  /:order/entries/:code       { name, phone, emergencyPhone, shirt } another runner; signed in
 *   POST /:order/entries/:code/return   money back until the last day; signed in
 */
import { createHash } from "node:crypto";
import { Router, type RequestHandler } from "express";
import multer from "multer";
import { z } from "zod";
import { prisma } from "@nolsaf/prisma";
import { type AuthedRequest, blockImpersonated, maybeAuth, requireAuth, requireRole } from "../middleware/auth.js";
import { requireAdminFinanceGrant } from "../middleware/financeGrant.js";
import { limitSalesAdminRead, limitSalesAdminWrite } from "../middleware/rateLimit.js";
import { audit, auditOrThrow } from "../lib/audit.js";
import { EntryRefused, askedDay, ORDER_KEY, SHIRTS, callOff, entryDays, eventStayFor, newTicketCode, programmeOfStay, recordEntryRefund, returnEntry, runnerSchema, tellCalledOff } from "../lib/eventEntries.js";
import { programmesOpen, settingsOf } from "../lib/eventProgramme.js";
import { inWords } from "../lib/eventProgrammeJoin.js";
import { eventStayDays } from "../lib/eventProgrammeMoney.js";
import { backersOf } from "../lib/eventDeals.js";
import { programmeForGuests, salesFigures, sellChecks } from "../lib/eventProgrammeSell.js";
import { referenceUsed, USED_REFERENCE } from "../lib/moveGuards.js";
import { notifyAdmins, notifyOwner, notifyUser } from "../lib/notifications.js";
import { makeQR } from "../lib/qr.js";
import { rateLimitWithRedis } from "../lib/redisRateLimitStore.js";
import { roomsSpecEntries } from "../lib/roomSelectionCode.js";
import { hasSalesContractObjectStorage, programmeContractUrl, storeProgrammeContract } from "../lib/salesContractStorage.js";
import { eventDaysInWords } from "../lib/salesEventNeeds.js";
import { addDays, eventEnded, todayEat } from "../lib/salesEvents.js";
import { eventOrderRef, resolveAmong } from "../lib/salesReference.js";
import { parseStayDates } from "../lib/stayAvailability.js";
import { effectiveCommissionPercent, nightlyNetFor } from "../lib/stayPrice.js";
import { sendSms } from "../lib/sms.js";
import { CHANGED, load, sponsorsOf, whenReady } from "./eventProgrammes.js";

const db = prisma as any;
const refuse = (status: number, error: string, code?: string) => Object.assign(new Error(error), { refusal: { status, body: { error, ...(code ? { code } : {}) } } });
const ready = (handler: (req: any, res: any) => Promise<unknown>, nothing: unknown = null) => whenReady(nothing, async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  try { return await handler(req, res); } catch (error: any) {
    if (error?.refusal) return res.status(error.refusal.status).json(error.refusal.body);
    if (error instanceof EntryRefused) return res.status(error.status).json({ error: error.message, code: error.code });
    throw error;
  }
});

// ---------------------------------------------------------------- Admin

const adminRouter = Router();
adminRouter.use("/programmes", requireAuth as RequestHandler, requireRole("ADMIN") as RequestHandler, blockImpersonated as RequestHandler);
const read = limitSalesAdminRead as unknown as RequestHandler;
const money = [limitSalesAdminWrite as unknown as RequestHandler, requireAdminFinanceGrant as unknown as RequestHandler];
const pdf = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024, files: 1, fields: 2 } }).single("file");
const readPdf: RequestHandler = (req, res, next) => pdf(req, res, (error: any) => (error ? res.status(error.code === "LIMIT_FILE_SIZE" ? 413 : 400).json({ error: "Attach one PDF, up to 10 MB." }) : next()));
const reasonSchema = z.object({ reason: z.string().trim().min(5).max(300) }).strict();

async function at(req: any) {
  const found = await load(req.params.key);
  if (!found) throw refuse(404, "Programme not found");
  return { ...found, settings: settingsOf(found.programme.settings) };
}
const joinedCount = (id: number) => db.eventProgrammeProperty.count({ where: { programmeId: id, state: "JOINED" } });

adminRouter.get("/programmes/:key/sales", read, ready(async (req, res) => {
  const { programme, event, settings } = await at(req), [sponsors, joined, figures] = await Promise.all([sponsorsOf(programme.id), joinedCount(programme.id), salesFigures(db, programme)]);
  return res.json({
    ...figures, fee: settings.entryFee, joined, checks: sellChecks({ programme, event, settings, sponsors, joined }), over: eventEnded(event),
    permits: programme.permitsAt ? { at: programme.permitsAt, hasFile: Boolean(programme.permitsFile) } : null,
    sellingAt: programme.sellingAt, calledOff: programme.calledOffAt ? { at: programme.calledOffAt, reason: programme.calledOffReason } : null, days: entryDays(event, settings),
  });
}));

const PAGE = 25;
const entriesAsk = z.object({ state: z.enum(["VALID", "OWED", "REFUNDED"]).optional(), q: z.string().trim().max(80).default(""), page: z.coerce.number().int().min(1).max(10_000).default(1) });
const masked = (phone: string) => `***${String(phone).slice(-3)}`;

adminRouter.get("/programmes/:key/entries", read, ready(async (req, res) => {
  const ask = entriesAsk.safeParse(req.query);
  if (!ask.success) throw refuse(400, "Check what you are looking for.");
  const { programme } = await at(req), { state, q, page } = ask.data;
  const where = { programmeId: programme.id, state: state ?? { in: ["VALID", "OWED", "REFUNDED"] }, ...(q ? { OR: [{ name: { contains: q } }, { code: { startsWith: q.toUpperCase().replace(/[^A-Z0-9]/g, "") || "-" } }] } : {}) };
  const [rows, total] = await Promise.all([db.eventEntry.findMany({ where, orderBy: { id: "desc" }, skip: (page - 1) * PAGE, take: PAGE }) as Promise<any[]>, db.eventEntry.count({ where })]);
  const orders: any[] = rows.length ? await db.eventOrder.findMany({ where: { id: { in: rows.map((r) => r.orderId) } }, select: { id: true, propertyId: true, paidAt: true } }) : [];
  const homes: any[] = orders.length ? await db.property.findMany({ where: { id: { in: orders.map((o) => o.propertyId) } }, select: { id: true, title: true } }) : [];
  return res.json({
    total, page, pages: Math.max(1, Math.ceil(total / PAGE)),
    items: rows.map((r) => { const order = orders.find((o) => o.id === r.orderId); return { code: r.code, name: r.name, phone: masked(r.phone), shirt: r.shirt, state: r.state, why: r.refundReason, stay: homes.find((h) => h.id === order?.propertyId)?.title ?? null, paidAt: order?.paidAt ?? null }; }),
  });
}));

/** Payments with entries to send back, oldest first. */
async function owedOrders(programmeId: number) {
  const entries: any[] = await db.eventEntry.findMany({ where: { programmeId, state: "OWED" }, orderBy: { refundAskedAt: "asc" } }), byOrder = new Map<number, any[]>();
  for (const entry of entries) byOrder.set(entry.orderId, [...(byOrder.get(entry.orderId) ?? []), entry]);
  return byOrder;
}

adminRouter.get("/programmes/:key/refunds", read, ready(async (req, res) => {
  const { programme } = await at(req), owed = await owedOrders(programme.id), ids = [...owed.keys()].slice(0, 200);
  const orders: any[] = ids.length ? await db.eventOrder.findMany({ where: { id: { in: ids } }, select: { id: true, bookingId: true } }) : [], bookingIds = orders.map((o) => o.bookingId);
  const bookings: any[] = bookingIds.length ? await db.booking.findMany({ where: { id: { in: bookingIds } }, select: { id: true, guestName: true, guestPhone: true, invoices: { where: { invoiceNumber: { startsWith: "INV-" }, status: "PAID" }, take: 1, select: { paymentMethod: true, paymentRef: true, payerPhone: true, receiptNumber: true, paidAt: true } } } }) : [];
  return res.json({
    more: Math.max(0, owed.size - ids.length),
    items: ids.map((id) => {
      const entries = owed.get(id)!, booking = bookings.find((b) => b.id === orders.find((o) => o.id === id)?.bookingId), bill = booking?.invoices[0];
      return {
        ref: eventOrderRef(id), guest: booking?.guestName ?? "Guest", runners: entries.map((e) => e.name), count: entries.length, amount: entries.reduce((sum, e) => sum + Number(e.fee), 0), why: [...new Set(entries.map((e) => e.refundReason))], askedAt: entries[0].refundAskedAt,
        // The money goes back the way it came.
        paid: bill ? { method: bill.paymentMethod, reference: bill.paymentRef, phone: bill.payerPhone ?? booking.guestPhone, receipt: bill.receiptNumber, at: bill.paidAt } : null,
      };
    }),
  });
}));

const referenceSchema = z.object({ reference: z.string().trim().regex(/^[A-Za-z0-9][A-Za-z0-9._\/-]{3,79}$/) }).strict();

adminRouter.post("/programmes/:key/refunds/:ref", ...money, ready(async (req, res) => {
  const body = referenceSchema.safeParse(req.body ?? {});
  if (!body.success) throw refuse(400, "Write the reference exactly as the provider shows it.");
  const { programme } = await at(req), { reference } = body.data, orderId = resolveAmong("event-order", req.params.ref, (await owedOrders(programme.id)).keys());
  if (!orderId) throw refuse(404, "This refund is not waiting any more.");
  if ((await referenceUsed(db, reference)) || (await db.eventEntry.count({ where: { refundReference: reference } }))) throw refuse(409, USED_REFERENCE);
  const sent = await db.$transaction(async (tx: any) => {
    const done = await recordEntryRefund(tx, { orderId, reference, adminId: req.user!.id });
    await auditOrThrow(tx, req, "EVENT_ENTRY_REFUND", "EVENT_PROGRAMME", null, { orderId, reference, ...done }, programme.id);
    return done;
  }, { maxWait: 5_000, timeout: 20_000 });
  const order = await db.eventOrder.findUnique({ where: { id: orderId } }), booking = order && (await db.booking.findUnique({ where: { id: order.bookingId }, select: { userId: true, guestPhone: true } })), amount = `TZS ${sent.amount.toLocaleString("en-US")}`;
  if (booking) void Promise.allSettled([
    ...(booking.userId ? [notifyUser(booking.userId, "event_entry_refunded", { eventName: programme.title, amount, reference, actionPath: `/public/entries/${order.publicKey}` })] : []),
    ...(booking.guestPhone ? [sendSms(booking.guestPhone, `NoLSAF: we sent ${amount} back to you for ${programme.title.slice(0, 50)}. Reference: ${reference}`)] : []),
  ]);
  return res.json({ ok: true, ...sent });
}));

adminRouter.post("/programmes/:key/permits", ...money, readPdf, ready(async (req, res) => {
  const { programme } = await at(req), file: Buffer | undefined = req.file?.buffer;
  if (!file || file.subarray(0, 5).toString("latin1") !== "%PDF-") throw refuse(400, "Attach the permits as one PDF.");
  if (programme.status === "CLOSED") throw refuse(409, CHANGED);
  if (!hasSalesContractObjectStorage() && process.env.NODE_ENV === "production") throw refuse(503, "The private file store is not set up, so the permits cannot be kept.");
  const sha = createHash("sha256").update(file).digest("hex"), stored = await storeProgrammeContract({ programmeKey: programme.publicKey, sha256: sha, pdf: file });
  await db.eventProgramme.update({ where: { id: programme.id }, data: { permitsFile: stored, permitsSha256: sha, permitsAt: new Date(), permitsById: req.user!.id } });
  await audit(req, "EVENT_PROGRAMME_PERMITS", "EVENT_PROGRAMME", programme.permitsSha256 ? { sha256: programme.permitsSha256 } : null, { sha256: sha }, programme.id);
  return res.json({ ok: true });
}));

adminRouter.get("/programmes/:key/permits", ...money, ready(async (req, res) => {
  const { programme } = await at(req), url = programme.permitsFile ? await programmeContractUrl(programme.permitsFile) : null;
  if (!url) throw refuse(404, "No file is kept for the permits.");
  await audit(req, "EVENT_PROGRAMME_PERMITS_READ", "EVENT_PROGRAMME", null, { sha256: programme.permitsSha256 }, programme.id);
  return res.json({ url });
}));

adminRouter.post("/programmes/:key/open-tickets", ...money, ready(async (req, res) => {
  const { programme, event, settings } = await at(req);
  if (!programmesOpen() || programme.status !== "JOINING") throw refuse(409, CHANGED);
  const missing = sellChecks({ programme, event, settings, sponsors: await sponsorsOf(programme.id), joined: await joinedCount(programme.id) }).find((c) => !c.done);
  if (missing) throw refuse(409, `Not yet: ${missing.label}.`);
  await db.$transaction(async (tx: any) => {
    const opened = await tx.eventProgramme.updateMany({ where: { id: programme.id, status: "JOINING", updatedAt: programme.updatedAt }, data: { status: "SELLING", sellingAt: new Date(), updatedById: req.user!.id } });
    if (!opened.count) throw refuse(409, CHANGED);
    await auditOrThrow(tx, req, "EVENT_PROGRAMME_SELLING", "EVENT_PROGRAMME", { status: "JOINING" }, { status: "SELLING", entryFee: settings.entryFee, entries: settings.entries }, programme.id);
  });
  const hosts: any[] = await db.eventProgrammeProperty.findMany({ where: { programmeId: programme.id, state: "JOINED" }, select: { ownerId: true }, distinct: ["ownerId"] });
  void (async () => { for (const { ownerId } of hosts) await notifyOwner(ownerId, "event_programme_selling", { eventName: programme.title, dates: eventDaysInWords(event) }); })().catch((error) => console.error("[programmes] hosts were not told:", error?.message));
  return res.json({ ok: true });
}));

adminRouter.post("/programmes/:key/finish", ...money, ready(async (req, res) => {
  const { programme, event } = await at(req);
  if (!eventEnded(event)) throw refuse(409, "The event is not over. To stop it, call it off.");
  const done = await db.eventProgramme.updateMany({ where: { id: programme.id, status: "SELLING" }, data: { status: "CLOSED", updatedById: req.user!.id } });
  if (!done.count) throw refuse(409, CHANGED);
  await audit(req, "EVENT_PROGRAMME_FINISH", "EVENT_PROGRAMME", { status: "SELLING" }, { status: "CLOSED" }, programme.id);
  return res.json({ ok: true });
}));

adminRouter.post("/programmes/:key/call-off", ...money, ready(async (req, res) => {
  const body = reasonSchema.safeParse(req.body ?? {});
  if (!body.success) throw refuse(400, "Give a short reason (5 to 300 characters).");
  const { programme, event } = await at(req);
  if (eventEnded(event)) throw refuse(409, "This event is over.");
  const done = await db.$transaction(async (tx: any) => {
    const off = await callOff(tx, programme.id, { reason: body.data.reason, adminId: req.user!.id });
    await auditOrThrow(tx, req, "EVENT_PROGRAMME_CALLED_OFF", "EVENT_PROGRAMME", { status: "SELLING" }, { status: "CLOSED", reason: body.data.reason, entries: off.entries }, programme.id);
    return off;
  }, { maxWait: 5_000, timeout: 60_000 });
  void tellCalledOff(programme, body.data.reason, done.ownerIds).catch((error) => console.error("[programmes] not everyone was told the event is off:", error?.message));
  return res.json({ ok: true, entries: done.entries });
}));

// ---------------------------------------------------------------- Public

const publicRouter = Router();
const limitOf = (limit: number) => rateLimitWithRedis({ windowMs: 60_000, limit, standardHeaders: "draft-7", legacyHeaders: false });
const offerLimit = limitOf(60), ticketLimit = limitOf(40), changeLimit = limitOf(15);

const some = (min: number, max: number) => z.coerce.number().int().min(min).max(max);
const offerAsk = z.object({ property: some(1, 2_147_483_647), room: z.string().max(60).optional(), rooms: some(1, 20).default(1), guests: some(1, 200).default(1), checkIn: z.string().max(40), checkOut: z.string().max(40) });

publicRouter.get("/offer", offerLimit, ready(async (req, res) => {
  const ask = offerAsk.safeParse(req.query), stay = ask.success && !Number.isNaN(Date.parse(ask.data.checkIn)) && !Number.isNaN(Date.parse(ask.data.checkOut)) ? { checkIn: askedDay(ask.data.checkIn), checkOut: askedDay(ask.data.checkOut) } : null;
  if (!ask.success || !stay || !validDates(stay)) return res.json({ event: null });
  const property = await db.property.findFirst({ where: { id: ask.data.property, status: "APPROVED" }, select: { id: true, basePrice: true, roomsSpec: true, currency: true, services: true } });
  const found = property && (property.currency || "TZS") === "TZS" ? await programmeOfStay(db, property.id, stay) : null;
  if (!found) return res.json({ event: null });
  const { pricePerNight, room } = nightlyNetFor({ basePrice: property.basePrice, roomsSpec: property.roomsSpec, roomCode: ask.data.room });
  const { money: price, eventNights } = await eventStayFor(db, {
    ask: { programme: found.programme.publicKey, runners: [] }, propertyId: property.id, currency: property.currency, stay, nights: Math.round((Date.parse(stay.checkOut) - Date.parse(stay.checkIn)) / 86_400_000),
    price: pricePerNight, room, roomIndex: roomsSpecEntries(property.roomsSpec).indexOf(room), roomsQty: ask.data.rooms, guestCount: ask.data.guests, commissionPercent: await effectiveCommissionPercent(property.services),
  });
  const sponsors = (await sponsorsOf(found.programme.id)).filter((s) => s.signedOn);
  return res.json({ event: { ...programmeForGuests({ ...found, sponsors, backers: await backersOf(db, found.programme, sponsors) }, found.event), slug: found.event.slug, dates: eventDaysInWords(found.event), stay: price.accommodation, eventNights, shirts: SHIRTS } });
}, { event: null }));
function validDates(stay: { checkIn: string; checkOut: string }) { const dates = parseStayDates(stay.checkIn, stay.checkOut); return Boolean(dates) && dates !== "invalid"; }

const markAsk = z.object({ property: some(1, 2_147_483_647) });
publicRouter.get("/mark", offerLimit, ready(async (req, res) => {
  const ask = markAsk.safeParse(req.query), found = ask.success ? await programmeOfStay(db, ask.data.property, { checkIn: todayEat(), checkOut: addDays(todayEat(), 730) }) : null;
  const { slug, dates, title, fee, soldOut, nights } = found ? { ...programmeForGuests({ ...found, sponsors: [] }, found.event), slug: found.event.slug, dates: eventDaysInWords(found.event), nights: eventStayDays({ first: plainDay(found.row.firstNight)!, last: plainDay(found.row.lastNight)! }, todayEat()) } : ({} as any);
  return res.json({ event: found ? { slug, title, dates, fee, soldOut, ...nights } : null });
}, { event: null }));

const plainDay = (at: Date | null) => (at ? new Date(at).toISOString().slice(0, 10) : null);
async function orderAt(req: any) {
  const key = String(req.params.order), order = ORDER_KEY.test(key) ? await db.eventOrder.findUnique({ where: { publicKey: key } }) : null;
  if (!order || !["PAID", "FULL"].includes(order.state)) throw refuse(404, "These tickets were not found.");
  const programme = await db.eventProgramme.findUnique({ where: { id: order.programmeId } }), [event, booking] = await Promise.all([
    db.salesEvent.findUnique({ where: { id: programme.eventId } }),
    db.booking.findUnique({ where: { id: order.bookingId }, select: { userId: true, checkIn: true, checkOut: true, status: true, property: { select: { title: true, regionName: true, district: true } } } }),
  ]);
  if (!event || !booking) throw refuse(404, "These tickets were not found.");
  return { order, programme, event, booking, settings: settingsOf(programme.settings) };
}

publicRouter.get("/:order", ticketLimit, maybeAuth as RequestHandler, ready(async (req, res) => {
  const { order, programme, event, booking, settings } = await orderAt(req), entries: any[] = await db.eventEntry.findMany({ where: { orderId: order.id }, orderBy: { id: "asc" } });
  const days = entryDays(event, settings)!, today = todayEat(), mine = Boolean(req.user?.id && booking.userId === req.user.id);
  res.setHeader("X-Robots-Tag", "noindex, nofollow");
  return res.json({
    event: { title: programme.title, dates: eventDaysInWords(event), startsOn: plainDay(event.startsOn), endsOn: plainDay(event.endsOn), organiser: settings.organiser.kind === "NOLSAF" ? "NoLSAF" : settings.organiser.name, slug: event.status === "LIVE" ? event.slug : null, calledOff: programme.calledOffAt ? programme.calledOffReason ?? "The event will not happen." : null },
    stay: { title: booking.property.title, area: [booking.property.district, booking.property.regionName].filter(Boolean).join(", "), checkIn: booking.checkIn, checkOut: booking.checkOut, cancelled: booking.status === "CANCELED" },
    // The highest sponsors stand on the ticket itself.
    backers: programme.calledOffAt ? [] : (await backersOf(db, programme)).filter((b) => !b.rank || b.rank === "PLATINUM" || b.rank === "GOLD").slice(0, 6).map(({ name, provider, logo }) => ({ name, provider, logo })),
    mine, fee: Number(order.entryFee), shirts: SHIRTS,
    returnUntil: today <= days.refundUntil ? inWords(days.refundUntil) : null, nameUntil: today <= days.nameUntil ? inWords(days.nameUntil) : null,
    tickets: await Promise.all(entries.filter((e) => e.state !== "WAITING").map(async (e) => ({
      code: e.code, name: e.name, shirt: e.shirt, state: e.state, why: e.refundReason, reference: mine ? e.refundReference : null,
      qr: e.state === "VALID" ? `data:image/png;base64,${(await makeQR(`NOLSAF-ENTRY:${e.code}`)).png.toString("base64")}` : null,
    }))),
  });
}));

const signedIn = [requireAuth as RequestHandler, blockImpersonated as RequestHandler, changeLimit];
/** Only the person who booked may change or give back an entry; the link alone lets others look. */
async function ownEntry(req: any) {
  const found = await orderAt(req), code = String(req.params.code);
  const entry = found.booking.userId === req.user!.id && /^[A-Z0-9]{12}$/.test(code) ? await db.eventEntry.findFirst({ where: { orderId: found.order.id, code } }) : null;
  if (!entry) throw refuse(404, "This ticket was not found in your bookings.");
  if (entry.state !== "VALID") throw refuse(409, "This ticket is not valid any more.");
  if (found.programme.calledOffAt) throw refuse(409, "The event was called off. Your money is coming back.");
  return { ...found, entry, days: entryDays(found.event, found.settings)! };
}

publicRouter.put("/:order/entries/:code", ...signedIn, ready(async (req: AuthedRequest, res) => {
  const body = runnerSchema.safeParse(req.body ?? {});
  if (!body.success) throw refuse(400, body.error.issues[0]?.code === "custom" && body.error.issues[0].path[0] === "emergencyPhone" ? body.error.issues[0].message : "Give the runner's name, phone, another person's phone and the shirt size.");
  const { entry, days, order } = await ownEntry(req);
  if (todayEat() > days.nameUntil) throw refuse(409, `Names could be changed until ${inWords(days.nameUntil)}.`);
  // A new runner gets a new code, so a picture of the old ticket lets nobody in.
  const code = body.data.name === entry.name ? entry.code : newTicketCode();
  await db.$transaction(async (tx: any) => {
    const changed = await tx.eventEntry.updateMany({ where: { id: entry.id, state: "VALID", code: entry.code }, data: { ...body.data, code, nameChangedAt: new Date() } });
    if (!changed.count) throw refuse(409, "This ticket just changed. Open it again.");
    await auditOrThrow(tx, req as any, "EVENT_ENTRY_CHANGED", "EVENT_ORDER", { name: entry.name, shirt: entry.shirt }, { name: body.data.name, shirt: body.data.shirt, newCode: code !== entry.code }, order.id);
  });
  return res.json({ ok: true });
}));

publicRouter.post("/:order/entries/:code/return", ...signedIn, ready(async (req: AuthedRequest, res) => {
  const { entry, days, order, programme } = await ownEntry(req);
  if (todayEat() > days.refundUntil) throw refuse(409, `Entries could be given back until ${inWords(days.refundUntil)}. You can still change the name.`);
  await db.$transaction(async (tx: any) => {
    await returnEntry(tx, order, entry.id);
    await auditOrThrow(tx, req as any, "EVENT_ENTRY_RETURNED", "EVENT_ORDER", { state: "VALID" }, { state: "OWED", name: entry.name, fee: Number(entry.fee) }, order.id);
  });
  void notifyAdmins("event_entry_refund", { eventName: programme.title, count: "1 entry", why: "the guest gave it back", programmeKey: programme.publicKey });
  return res.json({ ok: true });
}));

export { adminRouter as adminProgrammeSellRouter, publicRouter as publicEventEntriesRouter };
