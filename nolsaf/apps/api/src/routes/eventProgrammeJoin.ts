/**
 * Joining a sponsored programme, phase 2 (docs/SPONSORED_EVENTS_STRATEGY.md).
 *
 * Admin, under /api/admin/sales/programmes, all with the finance code:
 *   POST   /:key/sponsors/:role/contract        signedOn, endsOn, file (PDF): the sponsor has signed
 *   GET    /:key/sponsors/:role/contract        a short-lived link to the file
 *   DELETE /:key/sponsors/:role/contract        recorded by mistake; only before joining opens
 *   POST   /:key/owners/:ref/remove             { reason }
 *
 * Owner, under /api/owner/programmes/:key/places/:ref:
 *   GET  /join      which sponsors pay, and the owner's own accounts with them
 *   POST /account   { challengeToken } keep a checked account for this place only
 *   POST /terms     { rooms, percent, account } the exact terms
 *   POST /agree     the same plus { hash }: sends a code, or asks for the passkey
 *   POST /confirm   { reference, code | passkey }
 *   GET  /agreement the text that was accepted
 *   POST /leave
 *
 * Only the owner accepts. No payout changes here: joining records where this
 * property is to be paid, and services/payouts/route.ts follows that record.
 */
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { Router, type RequestHandler } from "express";
import multer from "multer";
import { z } from "zod";
import { prisma } from "@nolsaf/prisma";
import { type AuthedRequest, blockImpersonated, requireAuth, requireRole } from "../middleware/auth.js";
import { requireAdminFinanceGrant } from "../middleware/financeGrant.js";
import { limitSalesAdminWrite } from "../middleware/rateLimit.js";
import { dealsOf } from "../lib/eventDeals.js";
import { audit, auditOrThrow } from "../lib/audit.js";
import { proEmail, proNoteCard, proReferenceCard } from "../lib/emailBase.js";
import { SPONSOR_ROLES, hostsAmong, invitingProgrammes, roomTotals, roomsAsked, settingsOf } from "../lib/eventProgramme.js";
import { type SignedSponsor, TERMS_VERSION, addMonths, dateOf, dayOf, eventNights, inWords, joinOpen, payingSponsors, roomPrices, sponsorOfAccount, termsFor } from "../lib/eventProgrammeJoin.js";
import { SECURITY_EMAIL_FROM, sendMail } from "../lib/mailer.js";
import { broughtBefore } from "../lib/eventPartnerBonus.js";
import { notifyAdmins, notifyOwner, notifyUser } from "../lib/notifications.js";
import { generate6, hashCode } from "../lib/otp.js";
import { requireOwnerStrongSession } from "../lib/ownerMfaPolicy.js";
import { passkeyConfirmOptions, verifyPasskeyConfirmation } from "../lib/passkeyAssertion.js";
import { consumePayoutVerificationChallenge, contactSecurityVersion, recentContactChange } from "../lib/payoutVerification.js";
import { hasSalesContractObjectStorage, programmeContractUrl, storeProgrammeContract } from "../lib/salesContractStorage.js";
import { eventTablesMissing } from "../lib/salesEventCredit.js";
import { eventEnded, todayEat } from "../lib/salesEvents.js";
import { payoutAccountRef, resolveAmong } from "../lib/salesReference.js";
import { sendSms } from "../lib/sms.js";
import { loadPayoutSafeguards } from "../services/payouts/riskScoring.js";
import { routesOf } from "../services/payouts/route.js";
import { quietly } from "../services/payouts/routeAccounts.js";
import { securityWait } from "../services/payouts/securityWait.js";
import { loadOwnerContact, maskDestination } from "../services/payouts/withdrawal.js";
import { CHANGED, load, ownPlaces, ownerLimit, sponsorsOf, whenReady } from "./eventProgrammes.js";

const db = prisma as any;
const CODE_MS = 5 * 60_000, TRIES = 3, WINDOW_MS = 15 * 60_000;
const refuse = (status: number, error: string, code?: string) => Object.assign(new Error(error), { refusal: { status, body: { error, ...(code ? { code } : {}) } } });
/** A refusal thrown anywhere below becomes its own answer. */
const ready = (handler: (req: any, res: any) => Promise<unknown>) => whenReady(null, async (req, res) => {
  try { return await handler(req, res); } catch (error: any) {
    if (error?.refusal) return res.status(error.refusal.status).json(error.refusal.body);
    throw error;
  }
});

// ---------------------------------------------------------------- Admin

const adminRouter = Router();
adminRouter.use("/programmes", requireAuth as RequestHandler, requireRole("ADMIN") as RequestHandler, blockImpersonated as RequestHandler);
const money = [limitSalesAdminWrite as unknown as RequestHandler, requireAdminFinanceGrant as unknown as RequestHandler];
const pdf = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024, files: 1, fields: 4 } }).single("file");
const readPdf: RequestHandler = (req, res, next) => pdf(req, res, (error: any) => (error ? res.status(error.code === "LIMIT_FILE_SIZE" ? 413 : 400).json({ error: "Attach one PDF, up to 10 MB." }) : next()));

async function sponsorAt(req: any) {
  const role = String(req.params.role).toUpperCase(), found = (SPONSOR_ROLES as readonly string[]).includes(role) ? await load(req.params.key) : null;
  const sponsor = found && (await sponsorsOf(found.programme.id)).find((s) => s.role === role);
  if (!found || !sponsor) throw refuse(404, "Save the sponsor's name first.");
  return { ...found, sponsor };
}

const isDay = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((v) => { const at = new Date(`${v}T00:00:00Z`); return Number.isFinite(at.getTime()) && dayOf(at) === v; });
const contractSchema = z.object({ signedOn: isDay, endsOn: isDay }).strict();

adminRouter.post("/programmes/:key/sponsors/:role/contract", ...money, readPdf, ready(async (req, res) => {
  const body = contractSchema.safeParse(req.body ?? {});
  if (!body.success) throw refuse(400, "Give the day it was signed and the day it ends.");
  const { signedOn, endsOn } = body.data, file: Buffer | undefined = req.file?.buffer;
  if (signedOn > todayEat()) throw refuse(400, "The signing day cannot be in the future.");
  if (endsOn <= signedOn || endsOn < todayEat()) throw refuse(400, "The contract must end after today.");
  if (!file || file.subarray(0, 5).toString("latin1") !== "%PDF-") throw refuse(400, "Attach the signed contract as a PDF.");
  const { programme, sponsor } = await sponsorAt(req);
  if (sponsor.signedOn) throw refuse(409, "This contract is recorded already.");
  if (sponsor.role !== "TITLE" && !sponsor.provider) throw refuse(409, `Choose the ${sponsor.role === "BANK" ? "bank" : "wallet"} owners are paid into first.`);
  if (!hasSalesContractObjectStorage() && process.env.NODE_ENV === "production") throw refuse(503, "The private file store is not set up, so the contract cannot be kept.");
  const sha = createHash("sha256").update(file).digest("hex");
  const stored = await storeProgrammeContract({ programmeKey: programme.publicKey, sha256: sha, pdf: file });
  const saved = await db.eventProgrammeSponsor.updateMany({ where: { id: sponsor.id, signedOn: null }, data: { signedOn: dateOf(signedOn), contractEndsOn: dateOf(endsOn), contractFile: stored, contractSha256: sha, signedById: req.user!.id } });
  if (!saved.count) throw refuse(409, CHANGED);
  await audit(req, "EVENT_PROGRAMME_CONTRACT", "EVENT_PROGRAMME", null, { sponsor: sponsor.name, role: sponsor.role, signedOn, endsOn, sha256: sha }, programme.id);
  return res.json({ ok: true });
}));

adminRouter.get("/programmes/:key/sponsors/:role/contract", ...money, ready(async (req, res) => {
  const { programme, sponsor } = await sponsorAt(req), url = sponsor.contractFile ? await programmeContractUrl(sponsor.contractFile) : null;
  if (!url) throw refuse(404, "No file is kept for this contract.");
  await audit(req, "EVENT_PROGRAMME_CONTRACT_READ", "EVENT_PROGRAMME", null, { sponsor: sponsor.name, role: sponsor.role }, programme.id);
  res.setHeader("Cache-Control", "no-store");
  return res.json({ url });
}));

adminRouter.delete("/programmes/:key/sponsors/:role/contract", ...money, ready(async (req, res) => {
  const { programme, sponsor } = await sponsorAt(req);
  // A title that carries the name must lose it first, and owners who joined relied on this contract.
  if (["JOINING", "SELLING"].includes(programme.status) || (await db.eventProgrammeProperty.count({ where: { programmeId: programme.id, state: "JOINED" } }))) throw refuse(409, "Owners are joining on this contract. It can no longer be taken back.");
  if ((await dealsOf(db, [programme])).get(programme.id)!.some((d) => d.role === sponsor.role && d.received)) throw refuse(409, "This sponsor has paid on the contract. It can no longer be taken back.");
  await db.eventProgrammeSponsor.updateMany({ where: { id: sponsor.id }, data: { signedOn: null, contractEndsOn: null, contractFile: null, contractSha256: null, signedById: null } });
  // Owners read the programme while it is open, so it goes back to getting ready.
  if (programme.status === "INVITING") await db.eventProgramme.updateMany({ where: { id: programme.id, status: "INVITING" }, data: { status: "PREPARING", updatedById: req.user!.id } });
  await audit(req, "EVENT_PROGRAMME_CONTRACT_UNDO", "EVENT_PROGRAMME", { sponsor: sponsor.name, signedOn: dayOf(sponsor.signedOn), sha256: sponsor.contractSha256 }, null, programme.id);
  return res.json({ ok: true });
}));

const reasonSchema = z.object({ reason: z.string().trim().min(5).max(300) }).strict();

adminRouter.post("/programmes/:key/owners/:ref/remove", ...money, ready(async (req, res) => {
  const body = reasonSchema.safeParse(req.body ?? {});
  if (!body.success) throw refuse(400, "Give a short reason (5 to 300 characters).");
  const found = await load(req.params.key);
  if (!found) throw refuse(404, "Programme not found");
  const joined: any[] = await db.eventProgrammeProperty.findMany({ where: { programmeId: found.programme.id, state: "JOINED" } });
  const propertyId = resolveAmong("property", req.params.ref, joined.map((j) => j.propertyId)), row = joined.find((j) => j.propertyId === propertyId);
  if (!row) throw refuse(404, "This place has not joined.");
  const property = await db.property.findUnique({ where: { id: row.propertyId }, select: { title: true } });
  await db.$transaction(async (tx: any) => {
    const ended = await tx.eventProgrammeProperty.updateMany({ where: { id: row.id, state: "JOINED" }, data: { state: "REMOVED", endedAt: new Date(), endReason: body.data.reason, endedById: req.user!.id } });
    if (!ended.count) throw refuse(409, CHANGED);
    await auditOrThrow(tx, req, "EVENT_PROGRAMME_REMOVE", "EVENT_PROGRAMME", { state: "JOINED" }, { propertyId: row.propertyId, reason: body.data.reason }, found.programme.id);
  });
  await notifyOwner(row.ownerId, "event_programme_ended", { eventName: found.programme.title, propertyTitle: property?.title, reason: body.data.reason });
  return res.json({ ok: true });
}));

// ---------------------------------------------------------------- Owner

const ownerRouter = Router();
ownerRouter.use(requireAuth as RequestHandler, requireRole("OWNER") as RequestHandler);
const write = [blockImpersonated as RequestHandler, requireOwnerStrongSession, ownerLimit];

/** One of the owner's own places in a programme that takes owners now, with everything the terms need. */
async function placeJoining(req: any) {
  const ownerId: number = req.user!.id, open = (await invitingProgrammes(db)).filter((o) => o.programme.publicKey === req.params.key);
  const mine: any[] = open.length ? await ownPlaces(ownerId) : [], propertyId = resolveAmong("property", req.params.ref, mine.map((p) => p.id));
  const [host] = propertyId ? await hostsAmong(db, mine.filter((p) => p.id === propertyId), open) : [];
  if (!host) throw refuse(404, "This place cannot join this event now.");
  const { programme, event, place, row } = host, nights = eventNights(event);
  if (!nights || !joinOpen(programme)) throw refuse(409, "Joining is closed.", "CLOSED");
  const [sponsors, before, elsewhere, routes] = await Promise.all([
    sponsorsOf(programme.id) as Promise<any[]>,
    db.eventProgrammeProperty.findUnique({ where: { programmeId_propertyId: { programmeId: programme.id, propertyId: row.property.id } } }),
    db.eventProgrammeProperty.findMany({ where: { propertyId: row.property.id, programmeId: { not: programme.id }, state: "JOINED" }, select: { id: true } }) as Promise<any[]>,
    routesOf({ propertyIds: [row.property.id], notIn: programme.id }),
  ]);
  if (before?.state === "REMOVED") throw refuse(409, "NoLSAF took this place out of the event. Write to support to ask why.", "REMOVED");
  const paying = payingSponsors(sponsors as SignedSponsor[]), held = routes.get(row.property.id) ?? null;
  return {
    ownerId, programme, event, place, property: row.property, nights, settings: settingsOf(programme.settings), sponsors: paying, others: elsewhere.map((r) => r.id as number),
    // Only this owner's own agreement counts as theirs. A place bought from another owner starts anew.
    before: before && (before.ownerId === ownerId || before.state !== "JOINED") ? before : before ? { ...before, state: "LEFT" } : null,
    /** The route this place is on for an earlier event. */
    held, /** That route is with a sponsor who is not in this event, so the place only follows it. */ follows: Boolean(held) && !paying.some((s) => s.provider === held!.provider),
  };
}
type Joining = Awaited<ReturnType<typeof placeJoining>>;

/** The owner's checked accounts with a signed sponsor. A property already paid through another sponsor stays there. */
async function accountsFor(j: Joining) {
  const rows: any[] = await db.payoutAccount.findMany({ where: { userId: j.ownerId, isVerified: true, currency: "TZS" }, orderBy: [{ isDefault: "desc" }, { id: "desc" }] });
  if (j.follows) return rows.filter((account) => account.id === j.held!.account.id).map((account) => ({ account, sponsor: { name: j.held!.sponsor, role: account.type === "BANK" ? "BANK" : "WALLET", provider: j.held!.provider, signedOn: null } as SignedSponsor }));
  return rows.flatMap((account) => { const sponsor = sponsorOfAccount(account, j.sponsors); return sponsor && (!j.held || j.held.provider === sponsor.provider) ? [{ account, sponsor }] : []; });
}

ownerRouter.get("/:key/places/:ref/join", ownerLimit, ready(async (req, res) => {
  const j = await placeJoining(req);
  res.setHeader("Cache-Control", "no-store");
  return res.json({
    sponsors: j.sponsors.filter((s) => !j.held || j.held.provider === s.provider).map((s) => ({ name: s.name, role: s.role, provider: s.provider })),
    accounts: (await accountsFor(j)).map(({ account, sponsor }) => ({ ref: payoutAccountRef(account.id), sponsor: sponsor.name, label: maskDestination(account.provider, account.accountNumber), holder: account.accountName })),
    follows: j.follows ? { sponsor: j.held!.sponsor, event: j.held!.event, until: j.held!.until } : null,
  });
}));

ownerRouter.post("/:key/places/:ref/account", ...write, ready(async (req, res) => {
  const token = z.object({ challengeToken: z.string().trim().min(32).max(256) }).strict().safeParse(req.body ?? {});
  if (!token.success) throw refuse(400, "Check the account first.");
  const j = await placeJoining(req), checked = await consumePayoutVerificationChallenge(token.data.challengeToken, j.ownerId);
  if (!checked) throw refuse(410, "That check ran out. Check the account again.", "PAYOUT_VERIFICATION_EXPIRED");
  const contact = await loadOwnerContact(j.ownerId);
  if (!contact || checked.contactSecurityVersion !== contactSecurityVersion(contact) || recentContactChange(contact)) throw refuse(409, "Your phone, email or sign-in changed recently. Wait 72 hours, then check the account again.");
  const to = checked.destination, bank = to.payoutPreferred === "BANK";
  const provider = bank ? to.bankName : to.mobileMoneyProvider, accountNumber = bank ? to.bankAccountNumber : to.mobileMoneyNumber, type = bank ? "BANK" : "MOBILE_MONEY";
  const sponsor = sponsorOfAccount({ type, provider }, j.sponsors);
  if (!sponsor || (j.held && j.held.provider !== sponsor.provider)) throw refuse(409, "This account is not with a sponsor of the event.");
  const now = new Date(), where = { userId_provider_accountNumber: { userId: j.ownerId, provider, accountNumber } };
  const { account, added } = await db.$transaction(async (tx: any) => {
    const known = await tx.payoutAccount.findUnique({ where });
    // Kept beside the owner's usual account, never in its place: not the default, and not used for other money.
    const saved = known
      ? await tx.payoutAccount.update({ where: { id: known.id }, data: { accountName: checked.accountName, isVerified: true, verifiedAt: known.verifiedAt ?? now, lastVerifiedAt: now } })
      : await tx.payoutAccount.create({ data: { userId: j.ownerId, type, provider, accountNumber, accountName: checked.accountName, currency: "TZS", isVerified: true, verifiedAt: now, lastVerifiedAt: now, destinationChangedAt: now, isDefault: false, isActive: false } });
    await auditOrThrow(tx, req, "EVENT_PROGRAMME_ACCOUNT", `user:${j.ownerId}`, null, { propertyId: j.property.id, payoutAccountId: saved.id, destination: maskDestination(provider, accountNumber), added: !known }, j.ownerId);
    return { account: saved, added: !known };
  });
  const label = maskDestination(provider, accountNumber);
  if (added) await alertNewAccount(contact, label, String(j.property.title || "your place"));
  return res.json({ ref: payoutAccountRef(account.id), sponsor: sponsor.name, label, holder: checked.accountName });
}));

const escape = (text: string) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
/** The owner always hears about a new place their money could go, on every contact they have. */
async function alertNewAccount(contact: any, label: string, place: string) {
  const jobs: Promise<unknown>[] = [];
  if (contact.email) jobs.push(sendMail(contact.email, "Security alert: payout account added for an event", proEmail("Payout account added", `
    <p style="margin:0 0 16px;color:#374151;line-height:1.7;">${escape(label)} was added for ${escape(place)}. It is used only if you accept the event's terms. Your usual payout account did not change.</p>
    ${proNoteCard("#b42318", "If this was not you", "Change your password now and write to support@nolsaf.com.", "#fdf3f2")}`), undefined, { bypassEligibilityCheck: true, from: SECURITY_EMAIL_FROM, replyTo: "support@nolsaf.com" }));
  if (contact.phone) jobs.push(sendSms(contact.phone, `NoLSAF security: payout account ${label} added for ${place.slice(0, 40)}. Your usual account did not change. If not you, contact support@nolsaf.com now.`, { bypassEligibilityCheck: true }));
  await Promise.allSettled(jobs);
}

const choiceSchema = z.object({ rooms: z.number().int().min(1).max(500), percent: z.number().min(1).max(20), account: z.string().max(80) }).strict();
type Choice = z.infer<typeof choiceSchema>;

/** The terms for one choice, worked out from what is true now. */
async function termsOf(j: Joining, choice: Choice) {
  if (!j.settings.levels.includes(choice.percent)) throw refuse(400, "Choose one of the percents shown.");
  const total = (await roomTotals([j.property])).get(j.property.id) ?? null, least = roomsAsked(j.settings.rooms, total ?? j.settings.rooms * 2);
  if (total != null && choice.rooms > total) throw refuse(400, `This place has ${total} ${total === 1 ? "room" : "rooms"}.`);
  if (choice.rooms < least) throw refuse(400, `Keep at least ${least} ${least === 1 ? "room" : "rooms"} for the event.`);
  const accounts = await accountsFor(j), accountId = resolveAmong("payout-account", choice.account, accounts.map((a) => a.account.id)), to = accounts.find((a) => a.account.id === accountId);
  if (!to) throw refuse(400, "Choose the account you will be paid into.");
  const priced = await db.property.findUnique({ where: { id: j.property.id }, select: { roomsSpec: true, basePrice: true, currency: true } }), prices = roomPrices(priced ?? {});
  if (!prices.length) throw refuse(409, "Set this place's room prices first.");
  const routeEndsOn = j.follows ? j.held!.until : addMonths(j.nights.lastDay, j.settings.routeMonths);
  const terms = termsFor({
    title: j.programme.title, property: String(j.property.title || "my place"), settings: j.settings, nights: j.nights, rooms: choice.rooms, percent: choice.percent, prices, currency: String(priced.currency || "TZS").toUpperCase(),
    sponsor: to.sponsor.name, account: maskDestination(to.account.provider, to.account.accountNumber), routeEndsOn, waitHours: (await loadPayoutSafeguards()).recentChangeHours, follows: j.follows,
  });
  return { terms, prices, routeEndsOn, account: to.account, sponsor: to.sponsor, least, total };
}
/** The account's own details are bound too: the masked number alone could hide a change. */
const seal = (hash: string, account: any) => createHash("sha256").update([hash, account.id, account.provider, account.accountNumber, account.destinationChangedAt ? new Date(account.destinationChangedAt).toISOString() : "-"].join("|")).digest("hex");

ownerRouter.post("/:key/places/:ref/terms", blockImpersonated as RequestHandler, ownerLimit, ready(async (req, res) => {
  const choice = choiceSchema.safeParse(req.body ?? {});
  if (!choice.success) throw refuse(400, "Choose the rooms, the percent and the account.");
  const { terms } = await termsOf(await placeJoining(req), choice.data);
  res.setHeader("Cache-Control", "no-store");
  return res.json({ heading: terms.heading, lines: terms.lines, hash: terms.hash });
}));

async function sendCode(contact: any, code: string, what: string): Promise<{ channel: "SMS" | "EMAIL"; sentTo: string }> {
  if (contact.phone && contact.phoneVerifiedAt) {
    try {
      const sent = await sendSms(contact.phone, `NoLSAF code ${code} to accept the terms for ${what.slice(0, 60)}. Expires in 5 min. Never share this code.`, { bypassEligibilityCheck: true, sensitiveContent: true });
      if (sent.success && sent.provider && !["suppressed", "console"].includes(sent.provider)) return { channel: "SMS", sentTo: `***${contact.phone.replace(/\D/g, "").slice(-3)}` };
    } catch { /* The verified email is tried next. */ }
  }
  if (contact.email && contact.emailVerifiedAt) {
    const sent = await sendMail(contact.email, "Your NoLSAF code to accept event terms", proEmail("Accept the event terms", `
      <p style="margin:0 0 16px;color:#374151;line-height:1.7;">Enter this code to accept the terms for ${escape(what)}. If this was not you, do not enter it, and change your password now.</p>
      ${proReferenceCard("Code", code, "This code expires in 5 minutes. Never share it.", "#02665e", "#eaf7f4")}`), undefined, { bypassEligibilityCheck: true, from: SECURITY_EMAIL_FROM, replyTo: "support@nolsaf.com", sensitiveContent: true });
    if (sent.success && !["suppressed", "console"].includes(sent.provider)) { const [name, domain] = contact.email.split("@"); return { channel: "EMAIL", sentTo: `${name.slice(0, 2)}***@${domain}` }; }
  }
  throw refuse(502, "We could not send your code. Check your verified phone or email.");
}

ownerRouter.post("/:key/places/:ref/agree", ...write, ready(async (req, res) => {
  const body = z.object({ ...choiceSchema.shape, hash: z.string().regex(/^[a-f0-9]{64}$/) }).strict().safeParse(req.body ?? {});
  if (!body.success) throw refuse(400, "Read the terms first.");
  const { hash, ...choice } = body.data, j = await placeJoining(req), { terms, account } = await termsOf(j, choice);
  if (terms.hash !== hash) throw refuse(409, "Something in the terms changed. Read them again.", "CHANGED");
  const now = new Date(), contact = await loadOwnerContact(j.ownerId);
  if (!contact) throw refuse(404, "Account not found.");
  // The same wait as before a withdrawal: a takeover starts by changing where codes go.
  const wait = securityWait(contact, (await loadPayoutSafeguards()).recentChangeHours, now);
  if (wait) throw refuse(409, `${wait.what} recently. For your safety, joining waits a short time.`, "CONTACT_RECENTLY_CHANGED");
  if ((await db.eventProgrammeChallenge.count({ where: { userId: j.ownerId, createdAt: { gte: new Date(now.getTime() - WINDOW_MS) } } })) >= 5) throw refuse(429, "Too many codes asked. Try again in 15 minutes.");
  const reference = `ep_${randomBytes(18).toString("base64url")}`, sealed = seal(hash, account), passkey = await passkeyConfirmOptions(j.ownerId, `${reference}|${sealed}`);
  const base = { reference, userId: j.ownerId, programmeId: j.programme.id, propertyId: j.property.id, choice, bodySha256: sealed, expiresAt: new Date(now.getTime() + CODE_MS) };
  await db.eventProgrammeChallenge.updateMany({ where: { userId: j.ownerId, usedAt: null, expiresAt: { gt: now } }, data: { expiresAt: now } });
  if (passkey) {
    await db.eventProgrammeChallenge.create({ data: { ...base, codeHash: passkey.challengeHash, channel: "PASSKEY" } });
    return res.json({ reference, method: "PASSKEY", publicKey: passkey.publicKey, expiresAt: base.expiresAt });
  }
  const code = generate6(), row = await db.eventProgrammeChallenge.create({ data: { ...base, codeHash: hashCode(code), channel: "SMS" } });
  const sent = await sendCode(contact, code, `${j.programme.title} at ${j.property.title}`);
  if (sent.channel !== "SMS") await db.eventProgrammeChallenge.update({ where: { id: row.id }, data: { channel: sent.channel } });
  return res.json({ reference, method: "CODE", ...sent, expiresAt: base.expiresAt });
}));

const assertion = z.object({
  id: z.string().max(1024), rawId: z.string().max(1024), type: z.literal("public-key"),
  response: z.object({ authenticatorData: z.string().max(4096), clientDataJSON: z.string().max(4096), signature: z.string().max(4096), userHandle: z.string().max(1024).nullable().optional() }),
  clientExtensionResults: z.record(z.string(), z.unknown()).optional(), authenticatorAttachment: z.string().max(40).nullable().optional(),
});
const confirmSchema = z.object({ reference: z.string().trim().min(10).max(40), code: z.string().trim().regex(/^\d{6}$/).optional(), passkey: assertion.optional() }).strict().refine((b) => Boolean(b.code) !== Boolean(b.passkey));
const same = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

ownerRouter.post("/:key/places/:ref/confirm", ...write, ready(async (req, res) => {
  const body = confirmSchema.safeParse(req.body ?? {});
  if (!body.success) throw refuse(400, "Enter the 6-digit code, or use your passkey.");
  const j = await placeJoining(req), now = new Date(), asked = await db.eventProgrammeChallenge.findUnique({ where: { reference: body.data.reference } });
  if (!asked || asked.userId !== j.ownerId || asked.programmeId !== j.programme.id || asked.propertyId !== j.property.id) throw refuse(404, "This request was not found. Start again.", "ENDED");
  if (asked.usedAt || asked.expiresAt <= now) throw refuse(409, "This code has ended. Ask for a new one.", "ENDED");
  if ((asked.channel === "PASSKEY") !== Boolean(body.data.passkey)) throw refuse(400, asked.channel === "PASSKEY" ? "Confirm with your passkey." : "Enter the 6-digit code we sent you.");
  // The try is counted before it is checked, so many tries at once cannot pass the limit.
  const counted = await db.eventProgrammeChallenge.updateMany({ where: { id: asked.id, usedAt: null, expiresAt: { gt: now }, attempts: { lt: TRIES } }, data: { attempts: { increment: 1 } } });
  if (!counted.count) throw refuse(409, "Too many wrong tries. Ask for a new code.", "ENDED");
  const proven = body.data.passkey ? await verifyPasskeyConfirmation(j.ownerId, asked.codeHash, body.data.passkey) : same(hashCode(body.data.code!), asked.codeHash);
  if (!proven) {
    await audit(req, "EVENT_PROGRAMME_JOIN_REFUSED", "EVENT_PROGRAMME", null, { propertyId: j.property.id, channel: asked.channel }, j.programme.id);
    throw asked.attempts + 1 >= TRIES ? refuse(409, "Too many wrong tries. Ask for a new code.", "ENDED") : refuse(400, body.data.passkey ? "Your passkey could not confirm this. Try again." : "That code is not correct.");
  }
  // Prices, dates, account and settings are read again: only the terms that were shown can be accepted.
  const choice = choiceSchema.parse(asked.choice), { terms, prices, routeEndsOn, account, sponsor } = await termsOf(j, choice);
  if (seal(terms.hash, account) !== asked.bodySha256) throw refuse(409, "Something in the terms changed. Read them again.", "CHANGED");
  const today = dateOf(todayEat()), key = { programmeId: j.programme.id, propertyId: j.property.id };
  await db.$transaction(async (tx: any) => {
    const used = await tx.eventProgrammeChallenge.updateMany({ where: { id: asked.id, usedAt: null }, data: { usedAt: now } });
    // The programme must still be joining in the same moment, and nobody may have removed the place meanwhile.
    const still = used.count && (await tx.eventProgramme.updateMany({ where: { id: j.programme.id, status: { in: ["JOINING", "SELLING"] } }, data: { updatedAt: now } }));
    if (!still || !still.count) throw refuse(409, CHANGED, "ENDED");
    // One place is on one route. Two events accepted in the same second are taken one after the other.
    await tx.$queryRaw`SELECT id FROM property WHERE id = ${j.property.id} FOR UPDATE`;
    const others: any[] = await tx.eventProgrammeProperty.findMany({ where: { propertyId: j.property.id, programmeId: { not: j.programme.id }, state: "JOINED" }, select: { id: true } });
    if (others.map((r) => r.id).sort().join() !== [...j.others].sort().join()) throw refuse(409, CHANGED, "ENDED");
    // An account that no money goes to now starts its wait again, as when an owner goes back to an old one.
    if (!(await tx.eventProgrammeProperty.count({ where: { ownerId: j.ownerId, payoutAccountId: account.id, state: "JOINED", routeEndsOn: { gte: today } } }))) await tx.payoutAccount.updateMany({ where: { id: account.id, userId: j.ownerId, isActive: false }, data: { destinationChangedAt: now } });
    const agreement = await tx.eventProgrammeAgreement.create({ data: { ...key, ownerId: j.ownerId, version: TERMS_VERSION, body: terms.body, bodySha256: terms.hash, confirmedBy: asked.channel, acceptedAt: now } });
    const data = {
      placeId: j.place.id, ownerId: j.ownerId, state: "JOINED", percent: choice.percent, rooms: choice.rooms, prices, firstNight: dateOf(j.nights.first), lastNight: dateOf(j.nights.last), provider: sponsor.provider!, payoutAccountId: account.id,
      routeStartsOn: j.before?.state === "JOINED" ? j.before.routeStartsOn : today, routeEndsOn: dateOf(routeEndsOn), agreementId: agreement.id, joinedAt: j.before?.state === "JOINED" ? j.before.joinedAt : now, endedAt: null, endReason: null, endedById: null,
    };
    if (j.before) {
      const moved = await tx.eventProgrammeProperty.updateMany({ where: { id: j.before.id, state: { not: "REMOVED" } }, data });
      if (!moved.count) throw refuse(409, CHANGED, "ENDED");
      await quietly(() => (j.before!.state === "JOINED" ? tx.eventProgrammeWatch?.updateMany({ where: { joinId: j.before!.id }, data: { told: null } }) : tx.eventProgrammeWatch?.deleteMany({ where: { joinId: j.before!.id } })), null);
    } else await tx.eventProgrammeProperty.create({ data: { ...key, ...data } });
    const answer = { ownerId: j.ownerId, placeId: j.place.id, state: "INTERESTED", rooms: choice.rooms, percent: choice.percent, answeredAt: now };
    await tx.eventProgrammeInterest.upsert({ where: { programmeId_propertyId: key }, create: { ...key, ...answer }, update: answer });
    await auditOrThrow(tx, req, "EVENT_PROGRAMME_JOIN", "EVENT_PROGRAMME", j.before ? { state: j.before.state } : null, { propertyId: j.property.id, percent: choice.percent, rooms: choice.rooms, provider: sponsor.provider, payoutAccountId: account.id, routeEndsOn, agreement: terms.hash }, j.programme.id);
  });
  if (j.before?.state !== "JOINED") {
    void Promise.allSettled([
      notifyOwner(j.ownerId, "event_programme_joined", { eventName: j.programme.title, propertyTitle: j.property.title, sponsor: sponsor.name, until: inWords(routeEndsOn) }),
      tellSigner(j.programme, j.property, now),
      notifyAdmins("event_programme_joined", { eventName: j.programme.title, propertyTitle: j.property.title, region: j.place.region, programmeKey: j.programme.publicKey }),
    ]);
  }
  return res.json({ ok: true });
}));

/** The partner who signed the place hears that it joined, never the percent or the account. */
async function tellSigner(programme: any, property: any, joinedAt: Date) {
  const claims: any[] = await db.propertySalesAttribution.findMany({ where: { propertyId: property.id, status: { in: ["VERIFIED", "ACTIVE"] } }, select: { salesPartnerId: true, productType: true, attributedAt: true, reassignedAt: true } });
  // Two partners can hold one place, for stays and for NRMS: the bonus is only for stays.
  const claim = claims.find((c) => c.productType === "MARKETPLACE"), partner = claim && (await db.salesPartnerProfile.findUnique({ where: { id: claim.salesPartnerId }, select: { userId: true, status: true } }));
  if (partner?.status !== "ACTIVE") return;
  const bonus = broughtBefore(claim, joinedAt) ? settingsOf(programme.settings).partnerBonus : null;
  await notifyUser(partner.userId, "sales_programme_joined", { eventName: programme.title, propertyTitle: property.title, bonus: bonus ? `TSh ${bonus.toLocaleString("en-US")}` : null, actionPath: "/sales/events" });
}

/** The owner's own row in a programme, open or not. */
async function ownRow(req: any) {
  const found = await load(req.params.key), rows: any[] = found ? await db.eventProgrammeProperty.findMany({ where: { programmeId: found.programme.id, ownerId: req.user!.id } }) : [];
  const id = resolveAmong("property", req.params.ref, rows.map((r) => r.propertyId)), row = rows.find((r) => r.propertyId === id);
  if (!found || !row) throw refuse(404, "This place has not joined.");
  return { ...found, row };
}

ownerRouter.get("/:key/places/:ref/agreement", ownerLimit, ready(async (req, res) => {
  const { row } = await ownRow(req), text = await db.eventProgrammeAgreement.findUnique({ where: { id: row.agreementId } });
  if (!text || text.ownerId !== req.user!.id) throw refuse(404, "The terms were not found.");
  const [heading, ...lines] = String(text.body).split("\n");
  res.setHeader("Cache-Control", "no-store");
  return res.json({ heading, lines: lines.filter((l) => /^\d+\. /.test(l)).map((l) => l.replace(/^\d+\. /, "")), acceptedAt: text.acceptedAt });
}));

/** Stays bought for the event here that are not over, and unpaid ones still held for a guest. */
async function guestsComing(tx: any, programmeId: number, propertyId: number): Promise<number> {
  if (!tx.eventOrder) return 0;
  const orders: any[] = await tx.eventOrder.findMany({ where: { programmeId, propertyId, OR: [{ state: { in: ["PAID", "FULL"] } }, { state: "HELD", heldUntil: { gt: new Date() } }] }, select: { bookingId: true } }).catch((error: unknown) => { if (eventTablesMissing(error)) return []; throw error; });
  return orders.length ? tx.booking.count({ where: { id: { in: orders.map((o) => o.bookingId) }, propertyId, status: { not: "CANCELED" }, checkOut: { gt: new Date() } } }) : 0;
}

ownerRouter.post("/:key/places/:ref/leave", ...write, ready(async (req: AuthedRequest, res) => {
  const { programme, event, row } = await ownRow(req);
  if (row.state === "JOINED" && eventEnded(event)) throw refuse(409, `The event is over, so there is nothing to leave. Payouts of this place go to your event account until ${inWords(dayOf(row.routeEndsOn)!)}, then return to your usual account by themselves.`, "EVENT_OVER");
  await db.$transaction(async (tx: any) => {
    // The same lock a booking takes, so nobody can buy a stay here while the owner leaves.
    await tx.$queryRaw`SELECT id FROM event_programme WHERE id = ${programme.id} FOR UPDATE`;
    if (await guestsComing(tx, programme.id, row.propertyId)) throw refuse(409, "Guests already booked this place for the event, so it stays in until they have left. Write to support if you cannot host them.", "GUESTS_COMING");
    const left = await tx.eventProgrammeProperty.updateMany({ where: { id: row.id, state: "JOINED" }, data: { state: "LEFT", endedAt: new Date(), endReason: null, endedById: req.user!.id } });
    if (!left.count) throw refuse(409, "This place is not in the event now.");
    await tx.eventProgrammeInterest.updateMany({ where: { programmeId: programme.id, propertyId: row.propertyId }, data: { state: "DECLINED", rooms: null, percent: null, answeredAt: new Date() } });
    await auditOrThrow(tx, req as any, "EVENT_PROGRAMME_LEAVE", "EVENT_PROGRAMME", { state: "JOINED" }, { propertyId: row.propertyId }, programme.id);
  });
  return res.json({ ok: true });
}));

export { adminRouter as adminProgrammeJoinRouter, ownerRouter as ownerProgrammeJoinRouter };
