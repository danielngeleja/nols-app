/**
 * What sponsors pay, their ranks, what goes to the community, and the reports
 * (docs/SPONSORED_EVENTS_STRATEGY.md, section 13).
 *
 * Admin, under /api/admin/sales (every change needs the finance code):
 *   GET    /programmes/:key/deals                      every sponsor's value, steps and rank
 *   POST   /programmes/:key/deals                      { role?, name?, cash, goods, goodsWhat, logo, steps, anyway? }
 *   PUT    /programmes/:key/deals/:ref                 the same, with { reason } once it is signed
 *   DELETE /programmes/:key/deals/:ref                 one that never signed
 *   POST   /programmes/:key/deals/:ref/contract        a sponsor without duties signed: { number, signedOn }
 *   GET    /programmes/:key/deals/:ref/contract        DELETE: recorded by mistake
 *   POST   /programmes/:key/deals/:ref/end             { reason } it left
 *   GET    /programmes/:key/deals/:ref/report          what it paid and what it got, with a ticket to seal it
 *   POST   /programmes/:key/steps/:ref/received        { receivedOn, reference } the bank shows the money
 *   POST   /programmes/:key/steps/:ref/undo            { reason }
 *   GET    /programmes/:key/community
 *   POST   /programmes/:key/community/gifts            { source, organisation, purpose, amount, givenOn, reference } and the receipt
 *   GET    /programmes/:key/community/gifts/:ref/receipt
 *   POST   /programmes/:key/community/gifts/:ref/undo  { reason }
 *   GET    /programme-reports                          all programmes together
 *
 * No money is moved here. It is written down after the bank shows it.
 */
import { createHash } from "node:crypto";
import { Router, type RequestHandler } from "express";
import multer from "multer";
import { z } from "zod";
import { prisma } from "@nolsaf/prisma";
import { blockImpersonated, requireAuth, requireRole } from "../middleware/auth.js";
import { requireAdminFinanceGrant } from "../middleware/financeGrant.js";
import { limitSalesAdminRead, limitSalesAdminWrite } from "../middleware/rateLimit.js";
import { audit, auditOrThrow } from "../lib/audit.js";
import { type Deal, communityOf, contractNumber, dealMoney, dealsOf, isSponsorLogo, keptNumber, pdfOf, referenceKeyOf } from "../lib/eventDeals.js";
import { RANKS, SPONSOR_ROLES, rivalOf, settingsOf } from "../lib/eventProgramme.js";
import { dateOf, dayOf } from "../lib/eventProgrammeJoin.js";
import { sponsorReport } from "../lib/eventProgrammeResult.js";
import { roundMoney } from "../lib/accommodationPayout.js";
import { signReportSealTicket } from "../lib/reportSealTicket.js";
import { recognizeRevenue, reverseRevenue } from "../lib/revenueLedger.js";
import { hasSalesContractObjectStorage, programmeContractUrl, storeProgrammeContract } from "../lib/salesContractStorage.js";
import { eventDaysInWords } from "../lib/salesEventNeeds.js";
import { eventEnded, todayEat } from "../lib/salesEvents.js";
import { eventDealRef, eventGiftRef, eventStepRef, resolveAmong } from "../lib/salesReference.js";
import { CHANGED, load, sponsorsOf, whenReady } from "./eventProgrammes.js";

const db = prisma as any;
const refuse = (status: number, error: string, code?: string) => Object.assign(new Error(error), { refusal: { status, body: { error, ...(code ? { code } : {}) } } });
const ready = (handler: (req: any, res: any) => Promise<unknown>) => whenReady(null, async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  // The older programme tables can be there while this part's are not.
  if (!db.eventProgrammeDeal) return res.status(503).json({ error: "The server started before sponsor money was added. Restart it.", migrationNeeded: true });
  try { return await handler(req, res); } catch (error: any) {
    if (error?.refusal) return res.status(error.refusal.status).json(error.refusal.body);
    if (error?.code === "P2002") return res.status(409).json({ error: String(error?.meta?.target ?? error?.message ?? "").includes("reference") ? "This bank reference is recorded already." : CHANGED });
    throw error;
  }
});

const router = Router();
router.use("/programmes", requireAuth as RequestHandler, requireRole("ADMIN") as RequestHandler, blockImpersonated as RequestHandler);
router.use("/programme-reports", requireAuth as RequestHandler, requireRole("ADMIN") as RequestHandler, blockImpersonated as RequestHandler);
const read = limitSalesAdminRead as unknown as RequestHandler;
const money = [limitSalesAdminWrite as unknown as RequestHandler, requireAdminFinanceGrant as unknown as RequestHandler];
const pdf = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024, files: 1, fields: 8 } }).single("file");
const readPdf: RequestHandler = (req, res, next) => pdf(req, res, (error: any) => (error ? res.status(error.code === "LIMIT_FILE_SIZE" ? 413 : 400).json({ error: "Attach one PDF, up to 10 MB." }) : next()));

const TOP = 100_000_000_000;
const text = (min: number, max: number) => z.string().trim().min(min).max(max).refine((v) => !/[<>]/.test(v));
const isDay = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((v) => { const at = new Date(`${v}T00:00:00Z`); return Number.isFinite(at.getTime()) && dayOf(at) === v; });
const amount = z.coerce.number().int().min(1).max(TOP);
const reasonSchema = z.object({ reason: text(5, 300) }).strict();
const reasonOf = (req: any) => { const body = reasonSchema.safeParse(req.body ?? {}); if (!body.success) throw refuse(400, "Give a short reason (5 to 300 characters)."); return body.data.reason; };

async function at(req: any) {
  const found = await load(req.params.key);
  if (!found) throw refuse(404, "Programme not found");
  return found;
}
/** Holds the programme until the change is written, so two people never write over each other. */
const hold = (tx: any, id: number) => tx.$queryRaw`SELECT id FROM event_programme WHERE id = ${id} FOR UPDATE`;
const change = <T>(programmeId: number, work: (tx: any) => Promise<T>): Promise<T> => db.$transaction(async (tx: any) => { await hold(tx, programmeId); return work(tx); }, { maxWait: 5_000, timeout: 20_000 });
async function dealAt(req: any, client: any = db, programme?: any) {
  const found = programme ? { programme } : await at(req), deals = (await dealsOf(client, [found.programme])).get(found.programme.id)!;
  const id = resolveAmong("event-deal", req.params.ref, deals.map((d) => d.id)), deal = deals.find((d) => d.id === id);
  if (!deal) throw refuse(404, "This sponsor was not found.");
  return { programme: found.programme, deals, deal };
}
const paper = (file: Buffer | undefined, what: string) => { if (!file || file.subarray(0, 5).toString("latin1") !== "%PDF-") throw refuse(400, `Attach ${what} as a PDF.`); if (!hasSalesContractObjectStorage() && process.env.NODE_ENV === "production") throw refuse(503, "The private file store is not set up, so the file cannot be kept."); return { file, sha: createHash("sha256").update(file).digest("hex") }; };

const dealView = ({ id, steps, ...deal }: Deal) => ({ ref: eventDealRef(id), ...deal, steps: steps.map(({ id: step, ...s }) => ({ ref: eventStepRef(step), ...s })) });

router.get("/programmes/:key/deals", read, ready(async (req, res) => {
  const { programme } = await at(req), deals = (await dealsOf(db, [programme])).get(programme.id)!;
  return res.json({ ranks: settingsOf(programme.settings).ranks, money: dealMoney(deals), deals: deals.map(dealView) });
}));

const dealSchema = z.object({
  role: z.enum(SPONSOR_ROLES).nullable().default(null), name: text(2, 80).optional(), cash: z.number().int().min(0).max(TOP), goods: z.number().int().min(0).max(TOP), goodsWhat: text(0, 200).nullable().default(null),
  logo: z.string().max(500).nullable().default(null), /** The payments still to come. Received ones stay as they are. */ steps: z.array(z.object({ label: text(2, 80), amount, dueOn: isDay }).strict()).max(12), anyway: z.boolean().default(false), reason: text(5, 300).optional(),
}).strict();
type DealBody = z.infer<typeof dealSchema>;
function dealBody(req: any): DealBody {
  const body = dealSchema.safeParse(req.body ?? {});
  if (!body.success) throw refuse(400, body.error.issues[0]?.path[0] === "steps" ? "Give every payment a name, an amount and a day." : body.error.issues[0]?.path[0] === "reason" ? "Give a short reason (5 to 300 characters)." : "Check the sponsor's name and the amounts.");
  const b = body.data;
  if (b.goods && !b.goodsWhat) throw refuse(400, "Write what the goods are.");
  if (b.logo && !isSponsorLogo(b.logo)) throw refuse(400, "Upload the logo again.");
  return { ...b, goodsWhat: b.goods ? b.goodsWhat : null };
}
const addsUp = (b: DealBody, received: number) => {
  if (b.cash < received) throw refuse(409, "The money cannot be less than what was received.");
  if (roundMoney(b.steps.reduce((all, s) => all + s.amount, 0) + received) !== b.cash) throw refuse(400, "The payments must add up to the money agreed.");
};
const makeSteps = (tx: any, dealId: number, programmeId: number, steps: DealBody["steps"]) => (steps.length ? tx.eventDealStep.createMany({ data: steps.map((s) => ({ dealId, programmeId, label: s.label, amount: s.amount, dueOn: dateOf(s.dueOn) })) }) : null);
const plain = (value: string) => value.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

router.post("/programmes/:key/deals", ...money, ready(async (req, res) => {
  const { programme } = await at(req), body = dealBody(req), partners = await sponsorsOf(programme.id), partner = body.role ? partners.find((p) => p.role === body.role) : null;
  if (body.role && !partner) throw refuse(409, "Save the partner's name first.");
  const name = partner?.name ?? body.name;
  if (!name) throw refuse(400, "Give the sponsor's name.");
  if (!partner && partners.some((p) => plain(p.name) === plain(name))) throw refuse(409, `${name} is a partner of this event. Write the value on the partner.`);
  const rival = partner ? null : rivalOf(name, partners);
  if (rival && !body.anyway) throw refuse(409, `${name} works against ${rival}, a partner of this event. Ask ${rival} before you add it.`, "RIVAL");
  addsUp(body, 0);
  const id = await change(programme.id, async (tx) => {
    const now = (await dealsOf(tx, [programme])).get(programme.id)!;
    if (now.some((d) => !d.ended && (partner ? d.role === partner.role : plain(d.name) === plain(name)))) throw refuse(409, `${name} is here already.`);
    // A value kept for another company that stood in this place before it signed. Nothing was paid on it.
    if (partner) {
      const old = await tx.eventProgrammeDeal.findFirst({ where: { programmeId: programme.id, role: partner.role } });
      if (old && (await tx.eventDealStep.count({ where: { dealId: old.id, receivedOn: { not: null } } }))) throw refuse(409, CHANGED);
      if (old) { await tx.eventDealStep.deleteMany({ where: { dealId: old.id } }); await tx.eventProgrammeDeal.deleteMany({ where: { id: old.id } }); }
    }
    const made = await tx.eventProgrammeDeal.create({ data: { programmeId: programme.id, role: partner?.role ?? null, name, cash: body.cash, goods: body.goods, goodsWhat: body.goodsWhat, logoUrl: body.logo, createdById: req.user!.id } });
    await makeSteps(tx, made.id, programme.id, body.steps);
    await auditOrThrow(tx, req, "EVENT_SPONSOR_VALUE", "EVENT_PROGRAMME", null, { sponsor: name, cash: body.cash, goods: body.goods, steps: body.steps, rival }, programme.id);
    return made.id as number;
  });
  return res.status(201).json({ ref: eventDealRef(id) });
}));

router.put("/programmes/:key/deals/:ref", ...money, ready(async (req, res) => {
  const { programme } = await at(req), body = dealBody(req), partners = await sponsorsOf(programme.id);
  await change(programme.id, async (tx) => {
    const { deal, deals } = await dealAt(req, tx, programme), name = deal.role || deal.signedOn ? deal.name : body.name ?? deal.name;
    if (deal.ended) throw refuse(409, "This sponsor left the event.");
    if (deal.signedOn && (body.cash !== deal.cash || body.goods !== deal.goods) && !body.reason) throw refuse(400, "It is signed. Say why the value changes (5 to 300 characters).");
    if (name !== deal.name) {
      if (deals.some((d) => d.id !== deal.id && !d.ended && plain(d.name) === plain(name)) || partners.some((p) => plain(p.name) === plain(name))) throw refuse(409, `${name} is here already.`);
      const rival = rivalOf(name, partners);
      if (rival && !body.anyway) throw refuse(409, `${name} works against ${rival}, a partner of this event. Ask ${rival} before you add it.`, "RIVAL");
    }
    addsUp(body, deal.received);
    await tx.eventProgrammeDeal.update({ where: { id: deal.id }, data: { name, cash: body.cash, goods: body.goods, goodsWhat: body.goodsWhat, logoUrl: body.logo } });
    await tx.eventDealStep.deleteMany({ where: { dealId: deal.id, receivedOn: null, voidedAt: null } });
    await makeSteps(tx, deal.id, programme.id, body.steps);
    await auditOrThrow(tx, req, "EVENT_SPONSOR_VALUE", "EVENT_PROGRAMME", { sponsor: deal.name, cash: deal.cash, goods: deal.goods, steps: deal.steps.map(({ label, amount: value, dueOn, receivedOn }) => ({ label, amount: value, dueOn, receivedOn })) }, { sponsor: name, cash: body.cash, goods: body.goods, steps: body.steps, reason: body.reason ?? null }, programme.id);
  });
  return res.json({ ok: true });
}));

router.delete("/programmes/:key/deals/:ref", ...money, ready(async (req, res) => {
  const { programme } = await at(req);
  await change(programme.id, async (tx) => {
    const { deal } = await dealAt(req, tx, programme);
    if (deal.received || (deal.signedOn && !deal.role) || deal.ended) throw refuse(409, "This sponsor has signed or paid. It can only leave.");
    // Steps that were once received stay, so the ledger's lines still have their source.
    if (await tx.eventDealStep.count({ where: { dealId: deal.id, voidedAt: { not: null } } })) throw refuse(409, "A payment was once recorded here. It can only leave.");
    await tx.eventDealStep.deleteMany({ where: { dealId: deal.id } });
    await tx.eventProgrammeDeal.deleteMany({ where: { id: deal.id } });
    await auditOrThrow(tx, req, "EVENT_SPONSOR_VALUE_OFF", "EVENT_PROGRAMME", { sponsor: deal.name, cash: deal.cash, goods: deal.goods }, null, programme.id);
  });
  return res.json({ ok: true });
}));

router.post("/programmes/:key/deals/:ref/contract", ...money, ready(async (req, res) => {
  const body = z.object({ number: contractNumber, signedOn: isDay }).strict().safeParse(req.body ?? {});
  if (!body.success && body.error.issues[0]?.path[0] === "number") throw refuse(400, "Write the contract number as it stands on the contract.");
  if (!body.success || body.data.signedOn > todayEat()) throw refuse(400, "Give the day it was signed. It cannot be in the future.");
  const { programme, deal } = await dealAt(req);
  if (deal.role) throw refuse(409, "Record a partner's contract on the partner.");
  if (deal.signedOn || deal.ended) throw refuse(409, CHANGED);
  const saved = await db.eventProgrammeDeal.updateMany({ where: { id: deal.id, signedOn: null, endedAt: null }, data: { signedOn: dateOf(body.data.signedOn), contractFile: keptNumber(body.data.number), contractSha256: null, signedById: req.user!.id } });
  if (!saved.count) throw refuse(409, CHANGED);
  await audit(req, "EVENT_PROGRAMME_CONTRACT", "EVENT_PROGRAMME", null, { sponsor: deal.name, number: body.data.number, signedOn: body.data.signedOn }, programme.id);
  return res.json({ ok: true });
}));
router.get("/programmes/:key/deals/:ref/contract", ...money, ready(async (req, res) => {
  const { programme, deal } = await dealAt(req), row = deal.role ? null : await db.eventProgrammeDeal.findUnique({ where: { id: deal.id } }), file = pdfOf(row?.contractFile), url = file ? await programmeContractUrl(file) : null;
  if (!url) throw refuse(404, "No file is kept for this contract.");
  await audit(req, "EVENT_PROGRAMME_CONTRACT_READ", "EVENT_PROGRAMME", null, { sponsor: deal.name }, programme.id);
  return res.json({ url });
}));
router.delete("/programmes/:key/deals/:ref/contract", ...money, ready(async (req, res) => {
  const { programme } = await at(req);
  await change(programme.id, async (tx) => {
    const { deal } = await dealAt(req, tx, programme);
    if (deal.role || !deal.signedOn || deal.ended) throw refuse(409, CHANGED);
    if (deal.received) throw refuse(409, "This sponsor has paid on the contract. It can no longer be taken back.");
    await tx.eventProgrammeDeal.update({ where: { id: deal.id }, data: { signedOn: null, contractFile: null, contractSha256: null, signedById: null } });
    await auditOrThrow(tx, req, "EVENT_PROGRAMME_CONTRACT_UNDO", "EVENT_PROGRAMME", { sponsor: deal.name, signedOn: deal.signedOn, number: deal.contract }, null, programme.id);
  });
  return res.json({ ok: true });
}));

router.post("/programmes/:key/deals/:ref/end", ...money, ready(async (req, res) => {
  const reason = reasonOf(req), { programme } = await at(req);
  await change(programme.id, async (tx) => {
    const { deal } = await dealAt(req, tx, programme);
    if (deal.role) throw refuse(409, "A partner's part ends with its contract.");
    if (deal.ended) throw refuse(409, CHANGED);
    await tx.eventProgrammeDeal.update({ where: { id: deal.id }, data: { endedAt: new Date(), endReason: reason } });
    await auditOrThrow(tx, req, "EVENT_SPONSOR_LEFT", "EVENT_PROGRAMME", { sponsor: deal.name, cash: deal.cash, received: deal.received }, { reason }, programme.id);
  });
  return res.json({ ok: true });
}));

async function stepAt(req: any, tx: any, programme: any) {
  const deals = (await dealsOf(tx, [programme])).get(programme.id)!, id = resolveAmong("event-step", req.params.ref, deals.flatMap((d) => d.steps.map((s) => s.id)));
  const deal = deals.find((d) => d.steps.some((s) => s.id === id)), step = deal?.steps.find((s) => s.id === id);
  if (!deal || !step) throw refuse(404, "This payment was not found. Look at the page again.");
  return { deal, step };
}
const receivedSchema = z.object({ receivedOn: isDay, reference: text(4, 100) }).strict();
router.post("/programmes/:key/steps/:ref/received", ...money, ready(async (req, res) => {
  const body = receivedSchema.safeParse(req.body ?? {}), key = body.success ? referenceKeyOf(body.data.reference) : "";
  if (!body.success || key.length < 4) throw refuse(400, "Give the day the money arrived and the bank's reference.");
  const { receivedOn, reference } = body.data, { programme } = await at(req);
  if (receivedOn > todayEat()) throw refuse(400, "The money cannot have arrived in the future.");
  await change(programme.id, async (tx) => {
    const { deal, step } = await stepAt(req, tx, programme);
    if (!deal.signedOn) throw refuse(409, "Record the signed contract first.");
    if (deal.ended) throw refuse(409, "This sponsor left the event.");
    if (step.receivedOn) throw refuse(409, "This payment is recorded already.");
    await tx.eventDealStep.update({ where: { id: step.id }, data: { receivedOn: dateOf(receivedOn), reference, referenceKey: key, recordedById: req.user!.id, recordedAt: new Date() } });
    await recognizeRevenue(tx, { stream: "EVENT_SPONSOR", sourceType: "SPONSOR_STEP", sourceId: step.id, gross: step.amount, commission: step.amount, partnerNet: 0, occurredAt: dateOf(receivedOn), reason: `${deal.name}: ${step.label}` });
    await auditOrThrow(tx, req, "EVENT_SPONSOR_PAID", "EVENT_PROGRAMME", null, { sponsor: deal.name, step: step.label, amount: step.amount, receivedOn, reference }, programme.id);
  });
  return res.json({ ok: true });
}));
router.post("/programmes/:key/steps/:ref/undo", ...money, ready(async (req, res) => {
  const reason = reasonOf(req), { programme } = await at(req);
  await change(programme.id, async (tx) => {
    const { deal, step } = await stepAt(req, tx, programme);
    if (!step.receivedOn) throw refuse(409, CHANGED);
    // The wrong record stays, voided, and an open copy takes its place: both ledger lines keep their source.
    await tx.eventDealStep.update({ where: { id: step.id }, data: { voidedAt: new Date(), voidReason: reason, referenceKey: null } });
    await tx.eventDealStep.create({ data: { dealId: deal.id, programmeId: programme.id, label: step.label, amount: step.amount, dueOn: dateOf(step.dueOn) } });
    await reverseRevenue(tx, { original: { stream: "EVENT_SPONSOR", sourceType: "SPONSOR_STEP", sourceId: step.id }, sourceType: "SPONSOR_STEP_UNDO", sourceId: step.id, reason });
    await auditOrThrow(tx, req, "EVENT_SPONSOR_PAID_UNDO", "EVENT_PROGRAMME", { sponsor: deal.name, step: step.label, amount: step.amount, receivedOn: step.receivedOn, reference: step.reference }, { reason }, programme.id);
  });
  return res.json({ ok: true });
}));

// ---------------------------------------------------------------- Community

router.get("/programmes/:key/community", read, ready(async (req, res) => {
  const { programme } = await at(req), found = await communityOf(db, programme, (await dealsOf(db, [programme])).get(programme.id)!), settings = settingsOf(programme.settings);
  return res.json({ ...found, told: Boolean(programme.sellingAt), goesTo: { entries: settings.organiser.kind, contribution: settings.contributionTo }, gifts: found.gifts.map(({ id, ...g }) => ({ ref: eventGiftRef(id), ...g })) });
}));

const giftSchema = z.object({ source: z.enum(["SHARE", "CAUSE"]), organisation: text(2, 120), purpose: text(3, 160), amount, givenOn: isDay, reference: text(4, 100) }).strict();
router.post("/programmes/:key/community/gifts", ...money, readPdf, ready(async (req, res) => {
  const body = giftSchema.safeParse(req.body ?? {}), key = body.success ? referenceKeyOf(body.data.reference) : "";
  if (!body.success || key.length < 4) throw refuse(400, "Give who received it, what for, how much, the day and the bank's reference.");
  const gift = body.data;
  if (gift.givenOn > todayEat()) throw refuse(400, "The day cannot be in the future.");
  const { file, sha } = paper(req.file?.buffer, "the receipt"), { programme, event } = await at(req), stored = await storeProgrammeContract({ programmeKey: programme.publicKey, sha256: sha, pdf: file });
  const id = await change(programme.id, async (tx) => {
    const now = await communityOf(tx, programme, (await dealsOf(tx, [programme])).get(programme.id)!), pot = gift.source === "CAUSE" ? now.cause : now.share;
    if (!pot || gift.amount > pot.left) throw refuse(409, pot?.left ? `Only TSh ${pot.left.toLocaleString("en-US")} is left to give.` : "Nothing is left to give now.");
    // NoLSAF's own share is a cost of NoLSAF. What owners gave to a cause only passes through.
    const cost = gift.source === "SHARE" ? await tx.platformExpense.create({ data: { category: "COMMUNITY", description: `${gift.purpose}, from ${programme.title}`.slice(0, 300), vendor: gift.organisation, reference: gift.reference, amount: gift.amount, currency: "TZS", fxTzsPerUnit: 1, fxCapturedAt: new Date(), tzsAmount: gift.amount, incurredAt: new Date(`${gift.givenOn}T00:00:00.000+03:00`), note: `Given because of ${event.name}`.slice(0, 500), origin: "EVENT_GIFT", recordedById: req.user!.id } }) : null;
    const made = await tx.eventCommunityGift.create({ data: { ...gift, givenOn: dateOf(gift.givenOn), programmeId: programme.id, referenceKey: key, receiptFile: stored, receiptSha256: sha, expenseId: cost?.id ?? null, recordedById: req.user!.id } });
    await auditOrThrow(tx, req, "EVENT_COMMUNITY_GIFT", "EVENT_PROGRAMME", null, { ...gift, sha256: sha }, programme.id);
    return made.id as number;
  });
  return res.status(201).json({ ref: eventGiftRef(id) });
}));
async function giftAt(req: any, tx: any, programmeId: number) {
  const rows: any[] = await tx.eventCommunityGift.findMany({ where: { programmeId, voidedAt: null } }), id = resolveAmong("event-gift", req.params.ref, rows.map((r) => r.id)), gift = rows.find((r) => r.id === id);
  if (!gift) throw refuse(404, "This was not found.");
  return gift;
}
router.get("/programmes/:key/community/gifts/:ref/receipt", ...money, ready(async (req, res) => {
  const { programme } = await at(req), gift = await giftAt(req, db, programme.id), url = gift.receiptFile ? await programmeContractUrl(gift.receiptFile) : null;
  if (!url) throw refuse(404, "No file is kept for this receipt.");
  await audit(req, "EVENT_COMMUNITY_RECEIPT_READ", "EVENT_PROGRAMME", null, { organisation: gift.organisation }, programme.id);
  return res.json({ url });
}));
router.post("/programmes/:key/community/gifts/:ref/undo", ...money, ready(async (req, res) => {
  const reason = reasonOf(req), { programme } = await at(req);
  await change(programme.id, async (tx) => {
    const gift = await giftAt(req, tx, programme.id);
    await tx.eventCommunityGift.update({ where: { id: gift.id }, data: { voidedAt: new Date(), voidReason: reason, referenceKey: null } });
    // Someone may have reversed the cost under Expenses already; then there is nothing left to undo there.
    const claimed = gift.expenseId ? await tx.platformExpense.updateMany({ where: { id: gift.expenseId, reversedAt: null }, data: { reversedAt: new Date() } }) : { count: 0 };
    if (claimed.count) {
      const cost = await tx.platformExpense.findUnique({ where: { id: gift.expenseId } });
      await tx.platformExpense.create({ data: { category: cost.category, description: `Reversal: ${cost.description}`.slice(0, 300), vendor: cost.vendor, reference: cost.reference, amount: -Number(cost.amount), currency: cost.currency, fxTzsPerUnit: cost.fxTzsPerUnit, fxCapturedAt: cost.fxCapturedAt, tzsAmount: -Number(cost.tzsAmount), incurredAt: cost.incurredAt, origin: cost.origin, recordedById: req.user!.id, note: reason, reversesExpenseId: cost.id } });
    }
    await auditOrThrow(tx, req, "EVENT_COMMUNITY_GIFT_UNDO", "EVENT_PROGRAMME", { organisation: gift.organisation, amount: Number(gift.amount), reference: gift.reference }, { reason }, programme.id);
  });
  return res.json({ ok: true });
}));

// ---------------------------------------------------------------- Reports

router.get("/programmes/:key/deals/:ref/report", read, ready(async (req, res) => {
  const { programme, event } = await at(req), { deal } = await dealAt(req, db, programme), { figures, ...report } = await sponsorReport(db, programme, event, deal), over = eventEnded(event);
  return res.json({
    ...report, title: programme.title, dates: eventDaysInWords(event), over,
    sealTicket: over && report.level !== "NONE" ? signReportSealTicket(req.user!.id, { kind: "EVENT_SPONSOR", title: `${deal.name}: ${programme.title}`, from: report.firstDay!, to: report.lastDay!, figures }) : null,
  });
}));

router.get("/programme-reports", read, ready(async (_req, res) => {
  const programmes: any[] = await db.eventProgramme.findMany({ orderBy: { createdAt: "desc" }, take: 100 }), [events, deals]: [any[], Map<number, Deal[]>] = await Promise.all([db.salesEvent.findMany({ where: { id: { in: programmes.map((p) => p.eventId) } } }), dealsOf(db, programmes)]);
  const rows: any[] = [], late: Array<{ key: string; programme: string; sponsor: string; label: string; amount: number; dueOn: string }> = [], ranks = Object.fromEntries([...RANKS, "SUPPORTER"].map((rank) => [rank, { rank, sponsors: 0, promised: 0, received: 0 }]));
  // One after another: a figure for every programme at once would take every database connection.
  for (const programme of programmes) {
    const event = events.find((e) => e.id === programme.eventId), mine = deals.get(programme.id)!;
    if (!event || (!mine.length && !programme.sellingAt)) continue;
    const { share, cause, income, percent } = await communityOf(db, programme, mine), sums = dealMoney(mine);
    rows.push({ key: programme.publicKey, title: programme.title, dates: eventDaysInWords(event), status: programme.status, sponsors: mine.filter((d) => d.signedOn && !d.ended).length, ...sums, income: income.total, percent, due: roundMoney(share.due + (cause?.due ?? 0)), given: roundMoney(share.given + (cause?.given ?? 0)) });
    for (const d of mine) {
      if (!d.signedOn) continue;
      const line = ranks[d.rank]; line.sponsors += d.ended ? 0 : 1; line.promised = roundMoney(line.promised + (d.ended ? d.received : d.cash)); line.received = roundMoney(line.received + d.received);
      for (const s of d.steps) if (s.late) late.push({ key: programme.publicKey, programme: programme.title, sponsor: d.name, label: s.label, amount: s.amount, dueOn: s.dueOn });
    }
  }
  const sum = (of: (r: any) => number) => roundMoney(rows.reduce((all, r) => all + of(r), 0));
  return res.json({
    money: { promised: sum((r) => r.promised), received: sum((r) => r.received), late: sum((r) => r.late), goods: sum((r) => r.goods) }, community: { due: sum((r) => r.due), given: sum((r) => r.given) }, income: sum((r) => r.income),
    ranks: Object.values(ranks), late: late.sort((a, b) => a.dueOn.localeCompare(b.dueOn)), programmes: rows,
  });
}));

export const adminProgrammeDealsRouter = router;
