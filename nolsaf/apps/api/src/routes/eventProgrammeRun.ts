/**
 * Running a sponsored programme, phases 4 and 5 (docs/SPONSORED_EVENTS_STRATEGY.md).
 *
 * Admin, under /api/admin/sales/programmes (changes need the finance code):
 *   GET  /:key/route                    joined places and where each is paid
 *   POST /:key/route/:ref/try-again     pay the sponsor's account again now
 *   GET  /:key/day                      tickets used, and the scanning desks
 *   POST /:key/desks                    { name } a new desk; its link is shown once
 *   POST /:key/desks/:ref/close
 *   GET  /:key/result                   the totals a sponsor may see, with a ticket to seal them
 *
 * Event team, under /api/public/event-desk, with the desk's key in X-Desk-Key:
 *   GET  /        the event, the counts, and the marks of tickets for when there is no signal
 *   POST /scan    { code }
 *   POST /sync    { scans: [{ code, at }] } what was scanned without signal
 */
import { Router, type RequestHandler } from "express";
import { z } from "zod";
import { prisma } from "@nolsaf/prisma";
import { type AuthedRequest, blockImpersonated, requireAuth, requireRole } from "../middleware/auth.js";
import { requireAdminFinanceGrant } from "../middleware/financeGrant.js";
import { limitSalesAdminRead, limitSalesAdminWrite } from "../middleware/rateLimit.js";
import { audit, auditOrThrow } from "../lib/audit.js";
import { MAX_GATES, MAX_SYNC, codeMark, dayFigures, gateDays, gateHash, newGateKey, openGate, scanTicket, scanTime } from "../lib/eventGates.js";
import { settingsOf } from "../lib/eventProgramme.js";
import { dayOf } from "../lib/eventProgrammeJoin.js";
import { resultFigures, routePayouts, sponsorTotals } from "../lib/eventProgrammeResult.js";
import { WHY_ENDED, tryAgain } from "../lib/eventProgrammeWatch.js";
import { makeQR } from "../lib/qr.js";
import { rateLimitWithRedis } from "../lib/redisRateLimitStore.js";
import { signReportSealTicket } from "../lib/reportSealTicket.js";
import { eventDaysInWords } from "../lib/salesEventNeeds.js";
import { eventEnded, todayEat } from "../lib/salesEvents.js";
import { eventDeskRef, propertyRef, resolveAmong } from "../lib/salesReference.js";
import { webOrigin } from "../lib/salesPartnerCard.js";
import { accountWaitsUntil, onFallback, routeFacts, routeOver, routesOf } from "../services/payouts/route.js";
import { eatDay } from "../services/payouts/routeAccounts.js";
import { maskDestination } from "../services/payouts/withdrawal.js";
import { load, whenReady } from "./eventProgrammes.js";

const db = prisma as any;
const refuse = (status: number, error: string, code?: string) => Object.assign(new Error(error), { refusal: { status, body: { error, ...(code ? { code } : {}) } } });
const ready = (handler: (req: any, res: any) => Promise<unknown>) => whenReady(null, async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  try { return await handler(req, res); } catch (error: any) {
    if (error?.refusal) return res.status(error.refusal.status).json(error.refusal.body);
    throw error;
  }
});

// ---------------------------------------------------------------- Admin

const adminRouter = Router();
adminRouter.use("/programmes", requireAuth as RequestHandler, requireRole("ADMIN") as RequestHandler, blockImpersonated as RequestHandler);
const read = limitSalesAdminRead as unknown as RequestHandler;
const money = [limitSalesAdminWrite as unknown as RequestHandler, requireAdminFinanceGrant as unknown as RequestHandler];
async function at(req: any) {
  const found = await load(req.params.key);
  if (!found) throw refuse(404, "Programme not found");
  return found;
}

adminRouter.get("/programmes/:key/route", read, ready(async (req, res) => {
  const { programme } = await at(req), now = new Date(), today = eatDay(now);
  const rows: any[] = await db.eventProgrammeProperty.findMany({ where: { programmeId: programme.id, state: { in: ["JOINED", "ENDED"] } }, orderBy: { id: "asc" } });
  const [facts, routes, paid] = await Promise.all([routeFacts(rows), routesOf({ propertyIds: rows.map((r) => r.propertyId) }, now), routePayouts(db, rows)]);
  const owners: any[] = rows.length ? await db.user.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.ownerId))] } }, select: { id: true, name: true, fullName: true } }) : [];
  const usual: any[] = rows.length ? await db.payoutAccount.findMany({ where: { userId: { in: owners.map((o) => o.id) }, isActive: true, isVerified: true }, select: { userId: true } }) : [];
  const places = await Promise.all(facts.map(async (f) => {
    const { row } = f, route = routes.get(row.propertyId), watch = f.watch as any, over = row.state === "ENDED" ? watch?.routeEndReason ?? "OVER" : f.sponsor ? routeOver(f, today) : null;
    const waits = f.account && !over ? await accountWaitsUntil(f.account, now) : null, mine = paid.filter((p) => p.joinId === row.id);
    // Paid through an earlier event, or on its own sponsor, or neither.
    const state = !f.account ? "MISSING" : over ? "ENDED" : !f.sponsor ? "FOLLOWS" : onFallback(watch?.failingSince, now) ? "FALLBACK" : waits ? "WAITING" : ["SUSPENDED", "REJECTED"].includes(String(f.property?.status)) ? "PAUSED" : "READY";
    return {
      ref: propertyRef(row.propertyId), title: (f.property as any)?.title ?? "A place", owner: ((o) => o?.fullName || o?.name || null)(owners.find((o) => o.id === row.ownerId)),
      state, sponsor: (f.sponsor as any)?.name ?? route?.sponsor ?? null, account: f.account ? maskDestination(f.account.provider, f.account.accountNumber) : null,
      until: route?.until ?? dayOf(row.routeEndsOn), waitsUntil: waits, failingSince: watch?.failingSince ?? null, why: over ? WHY_ENDED[over as keyof typeof WHY_ENDED] ?? null : null, hasUsual: usual.some((u) => u.userId === row.ownerId),
      paid: mine.filter((p) => p.event).reduce((all, p) => all + p.amount, 0), elsewhere: mine.filter((p) => !p.event).reduce((all, p) => all + p.amount, 0),
      rooms: row.rooms, roomsShort: row.state === "JOINED" ? watch?.roomsShort ?? 0 : 0,
    };
  }));
  return res.json({ places });
}));

adminRouter.post("/programmes/:key/route/:ref/try-again", ...money, ready(async (req: AuthedRequest, res) => {
  const { programme } = await at(req), rows: any[] = await db.eventProgrammeProperty.findMany({ where: { programmeId: programme.id, state: "JOINED" } });
  const id = resolveAmong("property", req.params.ref, rows.map((r) => r.propertyId)), row = rows.find((r) => r.propertyId === id);
  if (!row || !(await tryAgain(db, row.id))) throw refuse(409, "This place is not on its fallback any more.");
  await audit(req, "EVENT_ROUTE_TRY_AGAIN", "EVENT_PROGRAMME", null, { propertyId: row.propertyId, provider: row.provider }, programme.id);
  return res.json({ ok: true });
}));

const desksOf = (day: Awaited<ReturnType<typeof dayFigures>>) => ({ ...day, desks: day.desks.map(({ id, ...desk }) => ({ ref: eventDeskRef(id), ...desk })) });
adminRouter.get("/programmes/:key/day", read, ready(async (req, res) => {
  const { programme, event } = await at(req);
  return res.json(desksOf(await dayFigures(db, programme, event)));
}));

const deskSchema = z.object({ name: z.string().trim().min(2).max(60).refine((v) => !/[<>]/.test(v)) }).strict();
adminRouter.post("/programmes/:key/desks", ...money, ready(async (req: AuthedRequest, res) => {
  const body = deskSchema.safeParse(req.body ?? {});
  if (!body.success) throw refuse(400, "Give the desk a short name.");
  const { programme, event } = await at(req), days = gateDays(event, settingsOf(programme.settings));
  if (programme.status !== "SELLING" || !days || eventEnded(event)) throw refuse(409, "Desks open while tickets are on sale, until the event ends.");
  if ((await db.eventGate.count({ where: { programmeId: programme.id, closedAt: null } })) >= MAX_GATES) throw refuse(409, `Close a desk first. ${MAX_GATES} are open.`);
  const key = newGateKey(), link = `${webOrigin()}/verify/desk#${key}`;
  await db.$transaction(async (tx: any) => {
    const gate = await tx.eventGate.create({ data: { programmeId: programme.id, name: body.data.name, keyHash: gateHash(key), endsAt: days.endsAt, createdById: req.user!.id } });
    await auditOrThrow(tx, req, "EVENT_DESK_OPEN", "EVENT_PROGRAMME", null, { deskId: gate.id, name: gate.name }, programme.id);
  });
  return res.json({ link, qr: `data:image/png;base64,${(await makeQR(link)).png.toString("base64")}` });
}));
adminRouter.post("/programmes/:key/desks/:ref/close", limitSalesAdminWrite as unknown as RequestHandler, ready(async (req: AuthedRequest, res) => {
  const { programme } = await at(req), gates: any[] = await db.eventGate.findMany({ where: { programmeId: programme.id, closedAt: null } });
  const id = resolveAmong("event-desk", req.params.ref, gates.map((g) => g.id));
  const closed = id ? await db.eventGate.updateMany({ where: { id, closedAt: null }, data: { closedAt: new Date() } }) : { count: 0 };
  if (!closed.count) throw refuse(409, "This desk is closed already.");
  await audit(req, "EVENT_DESK_CLOSE", "EVENT_PROGRAMME", null, { deskId: id }, programme.id);
  return res.json({ ok: true });
}));

adminRouter.get("/programmes/:key/result", read, ready(async (req: AuthedRequest, res) => {
  const { programme, event } = await at(req), totals = await sponsorTotals(db, programme, event), over = eventEnded(event) && !programme.calledOffAt;
  return res.json({
    ...totals, title: programme.title, dates: eventDaysInWords(event), over,
    sealTicket: over ? signReportSealTicket(req.user!.id, { kind: "EVENT_SPONSOR", title: `${programme.title}: result for sponsors`, from: totals.firstDay!, to: totals.lastDay!, figures: resultFigures(totals) }) : null,
  });
}));

// ---------------------------------------------------------------- Event team

const deskRouter = Router();
const limitOf = (limit: number) => rateLimitWithRedis({ windowMs: 60_000, limit, standardHeaders: "draft-7", legacyHeaders: false });
// Several desks often share one hall's internet, so the limit is for them all.
const listLimit = limitOf(120), scanLimit = limitOf(900);
const desk = (handler: (req: any, res: any, found: NonNullable<Awaited<ReturnType<typeof openGate>>> & { collecting: boolean }) => Promise<unknown>) => ready(async (req, res) => {
  const now = new Date(), found = await openGate(db, req.get("X-Desk-Key"), now), today = todayEat(now);
  if (!found) throw refuse(404, "This desk is closed. Ask NoLSAF for a new link.", "CLOSED");
  if (!found.gate.lastSeenAt || now.getTime() - found.gate.lastSeenAt.getTime() > 30_000) await db.eventGate.updateMany({ where: { id: found.gate.id }, data: { lastSeenAt: now } });
  return handler(req, res, { ...found, collecting: today >= found.days.from && today <= found.days.last });
});

deskRouter.get("/", listLimit, desk(async (_req, res, { gate, programme, event, collecting, days }) => {
  const [entries, scans]: any[][] = await Promise.all([db.eventEntry.findMany({ where: { programmeId: programme.id, state: "VALID" }, select: { id: true, code: true } }), db.eventEntryScan.findMany({ where: { programmeId: programme.id }, select: { entryId: true, gateId: true } })]);
  const used = new Set(scans.map((s) => s.entryId));
  return res.json({
    event: programme.title, dates: eventDaysInWords(event), desk: gate.name, collecting, from: days.from, sold: entries.length, used: scans.length, mine: scans.filter((s) => s.gateId === gate.id).length,
    // Marks of codes, never a code or a name: this list stays on the phone.
    salt: programme.publicKey, open: entries.filter((e) => !used.has(e.id)).map((e) => codeMark(programme.publicKey, e.code)), done: entries.filter((e) => used.has(e.id)).map((e) => codeMark(programme.publicKey, e.code)),
  });
}));

const scanSchema = z.object({ code: z.string().max(80), at: z.number().optional() }).strict();
deskRouter.post("/scan", scanLimit, desk(async (req, res, found) => {
  const body = scanSchema.safeParse(req.body ?? {});
  if (!body.success) throw refuse(400, "Scan the ticket again.");
  return res.json(await scanTicket(db, found, body.data.code, scanTime(body.data.at, found.gate), { again: body.data.at !== undefined }));
}));

const syncSchema = z.object({ scans: z.array(z.object({ code: z.string().max(80), at: z.number() }).strict()).min(1).max(MAX_SYNC) }).strict();
deskRouter.post("/sync", scanLimit, desk(async (req, res, found) => {
  const body = syncSchema.safeParse(req.body ?? {});
  if (!body.success) throw refuse(400, "These scans could not be read.");
  const results: Array<{ code: string; result: string }> = [];
  for (const scan of body.data.scans) results.push({ code: scan.code, result: (await scanTicket(db, found, scan.code, scanTime(scan.at, found.gate), { late: true })).result });
  return res.json({ results });
}));

export { adminRouter as adminProgrammeRunRouter, deskRouter as publicEventDeskRouter };
