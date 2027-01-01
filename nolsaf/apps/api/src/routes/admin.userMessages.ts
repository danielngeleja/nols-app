// Messages to users (lib/userMessages.ts has the rules, workers/userMessages.ts sends).
//
//   GET  /api/admin/user-messages               what was sent and what waits
//   POST /api/admin/user-messages/count         who a message would reach
//   POST /api/admin/user-messages/test          the SMS, to the admin's own phone
//   POST /api/admin/user-messages               keeps the message and asks for proof
//   POST /api/admin/user-messages/:ref/confirm  passkey or authenticator, then it is on its way
//   POST /api/admin/user-messages/:ref/stop     nobody else gets it
//   GET  /api/admin/user-messages/:ref          one message and how it went

import { randomBytes } from "node:crypto";
import { Router, type RequestHandler } from "express";
import { Prisma } from "@prisma/client";
import { prisma } from "@nolsaf/prisma";
import { z } from "zod";
import { blockImpersonated, requireAuth, requireRole, type AuthedRequest } from "../middleware/auth.js";
import { limitUserMessageTest } from "../middleware/rateLimit.js";
import { audit, auditOrThrow } from "../lib/audit.js";
import { askForProof, isProven, PROOF_MS } from "../lib/adminProof.js";
import { OTP_MAX_ATTEMPTS, registerOtpAttempt } from "../lib/otpAttempts.js";
import { sendSms } from "../lib/sms.js";
import { audienceWhere, countPeople, MESSAGE_KINDS, messageBinding, PERSON, readGroups, SMS_TEXT_MAX, smsParts, smsSample, USER_GROUPS, type Person } from "../lib/userMessages.js";

const PAGE = 20, DAY = 86_400_000;
const router = Router();
router.use(requireAuth as RequestHandler, requireRole("ADMIN") as RequestHandler);

const me = (req: unknown) => Number((req as AuthedRequest).user!.id);
const text = (max: number) => z.string().trim().max(max);
const audience = {
  kind: z.enum(MESSAGE_KINDS),
  groups: z.array(z.enum(USER_GROUPS)).min(1).max(USER_GROUPS.length),
  region: text(120).min(1).nullable(),
  activeDays: z.union([z.literal(30), z.literal(90), z.literal(365)]).nullable(),
  inApp: z.boolean(),
  sms: z.boolean(),
};
const countSchema = z.object(audience).strict();
const messageSchema = z.object({
  ...audience,
  title: text(120).min(3, "Write a title."),
  body: text(1000).min(5, "Write the message."),
  smsText: text(SMS_TEXT_MAX),
  /** East Africa Time, or null for now. */
  sendAt: z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/).nullable(),
}).strict()
  .refine((m) => m.inApp || m.sms, "Choose the app, SMS or both.")
  .refine((m) => !m.sms || m.smsText.length >= 5, "Write the SMS.");

const db = (handler: RequestHandler): RequestHandler => async (req, res, next) => {
  try {
    await handler(req, res, next);
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2021") return void res.status(503).json({ code: "NOT_READY", error: "The tables for this page are not in the database yet." });
    console.error("admin.userMessages", error);
    if (!res.headersSent) res.status(500).json({ error: "Something went wrong. Please try again." });
  }
};

async function counted(input: z.infer<typeof countSchema>) {
  const people = await prisma.user.findMany({ where: audienceWhere(input), select: PERSON }) as Person[];
  return countPeople(people, input);
}

type Saved = Prisma.UserMessageGetPayload<object>;
async function results(ids: number[]) {
  const rows = ids.length ? await prisma.userMessageRecipient.groupBy({ by: ["messageId", "sms", "inApp"], where: { messageId: { in: ids } }, _count: { _all: true } }) : [];
  return (id: number) => {
    const mine = rows.filter((row) => row.messageId === id), sum = (test: (row: (typeof mine)[number]) => boolean) => mine.filter(test).reduce((n, row) => n + row._count._all, 0);
    return { inApp: sum((row) => row.inApp), sent: sum((row) => row.sms === "SENT"), waiting: sum((row) => row.sms === "QUEUED" || row.sms === "SENDING"), failed: sum((row) => row.sms === "FAILED"), skipped: sum((row) => row.sms === "SKIPPED") };
  };
}
const shown = (m: Saved, result: ReturnType<Awaited<ReturnType<typeof results>>>, by: string | null) => ({
  reference: m.reference, kind: m.kind, title: m.title, body: m.body, smsText: m.smsText, inApp: m.inApp, groups: readGroups(m.groups), region: m.region, activeDays: m.activeDays,
  state: m.state, sendAt: m.sendAt, startedAt: m.startedAt, finishedAt: m.finishedAt, expected: m.expected, expectedSms: m.expectedSms, listed: Boolean(m.listedAt), by, result,
});
const names = async (ids: number[]) => new Map<number, string>((await prisma.user.findMany({ where: { id: { in: [...new Set(ids)] } }, select: { id: true, fullName: true, name: true } })).map((user) => [user.id, String(user.fullName || user.name || "Admin")] as const));

router.get("/", db(async (req, res) => {
  const page = Math.max(1, Math.trunc(Number(req.query.page)) || 1), state = String(req.query.state || "");
  const open = { state: { not: "DRAFT" } };
  const where = ["SCHEDULED", "SENDING", "SENT", "STOPPED"].includes(state) ? { state } : open;
  const [items, total, grouped] = await Promise.all([
    prisma.userMessage.findMany({ where, orderBy: { sendAt: "desc" }, skip: (page - 1) * PAGE, take: PAGE }),
    prisma.userMessage.count({ where }),
    prisma.userMessage.groupBy({ by: ["state"], where: open, _count: { _all: true } }),
  ]);
  const [result, by] = await Promise.all([results(items.map((m) => m.id)), names(items.map((m) => m.createdById))]);
  res.json({ items: items.map((m) => shown(m, result(m.id), by.get(m.createdById) ?? null)), total, page, pageSize: PAGE, counts: Object.fromEntries(grouped.map((row) => [row.state, row._count._all])) });
}));

router.post("/count", db(async (req, res) => {
  const body = countSchema.safeParse(req.body);
  if (!body.success) return void res.status(400).json({ error: "Choose at least one group." });
  res.json(await counted(body.data));
}));

router.post("/test", blockImpersonated, limitUserMessageTest, db(async (req, res) => {
  const body = z.object({ kind: z.enum(MESSAGE_KINDS), smsText: text(SMS_TEXT_MAX).min(5) }).strict().safeParse(req.body);
  if (!body.success) return void res.status(400).json({ error: "Write the SMS first." });
  const admin = await prisma.user.findUnique({ where: { id: me(req) }, select: { phone: true } });
  if (!admin?.phone) return void res.status(409).json({ error: "Your admin account has no phone number. Add one in your profile." });
  const sent = await sendSms(admin.phone, smsSample(body.data.smsText, body.data.kind), { provider: "africastalking" });
  if (!sent.success) return void res.status(502).json({ error: "The SMS provider did not accept the test." });
  res.json({ ok: true, to: admin.phone.slice(-4) });
}));

router.post("/", blockImpersonated, db(async (req, res) => {
  const body = messageSchema.safeParse(req.body);
  if (!body.success) return void res.status(400).json({ error: body.error.issues[0]?.message || "Check the message." });
  const input = body.data, now = new Date(), sendAt = input.sendAt ? new Date(`${input.sendAt}:00+03:00`) : now;
  if (!Number.isFinite(sendAt.getTime()) || sendAt.getTime() < now.getTime() - 60_000) return void res.status(400).json({ error: "That time has passed. Choose a later one." });
  if (sendAt.getTime() > now.getTime() + 90 * DAY) return void res.status(400).json({ error: "Choose a time within 90 days." });
  const count = await counted({ kind: input.kind, groups: input.groups, region: input.region, activeDays: input.activeDays, inApp: input.inApp, sms: input.sms });
  if (!count.people) return void res.status(409).json({ error: "Nobody would get this message." });

  const adminId = me(req), reference = `um_${randomBytes(15).toString("base64url")}`;
  const fields = { reference, kind: input.kind, title: input.title, body: input.body, smsText: input.sms ? input.smsText : null, inApp: input.inApp, groups: input.groups.join(","), region: input.region, activeDays: input.activeDays, sendAt };
  const proof = await askForProof(adminId, messageBinding(fields));
  if (!proof) return void res.status(403).json({ error: "Add a passkey in your profile before you send messages." });
  const { passkey, code } = proof;
  // Only the last unconfirmed message of each admin is kept.
  await prisma.userMessage.deleteMany({ where: { createdById: adminId, state: "DRAFT" } });
  await prisma.userMessage.create({ data: { ...fields, state: "DRAFT", expected: count.people, expectedSms: count.sms, createdById: adminId, proofHash: passkey?.challengeHash ?? null, proofUntil: new Date(now.getTime() + PROOF_MS) } });
  res.status(201).json({ reference, count, parts: input.sms ? smsParts(smsSample(input.smsText, input.kind)).parts : 0, passkey: passkey?.publicKey ?? null, code });
}));

router.post("/:reference/confirm", blockImpersonated, db(async (req, res) => {
  const body = z.object({ passkey: z.record(z.string(), z.unknown()).optional(), code: z.string().trim().regex(/^\d{6}$/).optional() }).strict().refine((b) => Boolean(b.passkey) !== Boolean(b.code)).safeParse(req.body);
  if (!body.success) return void res.status(400).json({ error: "Use your passkey or the six digits." });
  const adminId = me(req), message = await prisma.userMessage.findFirst({ where: { reference: String(req.params.reference), createdById: adminId, state: "DRAFT" } });
  if (!message || !message.proofUntil || message.proofUntil <= new Date()) return void res.status(409).json({ code: "ASK_AGAIN", error: "This took too long. Check the message and send it again." });
  if (await registerOtpAttempt(`user-message:${message.reference}`, PROOF_MS / 1000) > OTP_MAX_ATTEMPTS) return void res.status(429).json({ code: "ASK_AGAIN", error: "Too many tries. Check the message and send it again." });
  const proven = await isProven(adminId, message.proofHash, body.data);
  if (!proven) return void res.status(400).json({ error: body.data.passkey ? "Your passkey was not accepted." : "That code is not right." });
  // The record of who sent it and the message itself are saved together, or not at all.
  const on = await prisma.$transaction(async (tx) => {
    const mine = await tx.userMessage.updateMany({ where: { id: message.id, state: "DRAFT" }, data: { state: "SCHEDULED", confirmedAt: new Date(), confirmedBy: body.data.passkey ? "PASSKEY" : "TOTP", proofHash: null, proofUntil: null } });
    if (mine.count === 1) await auditOrThrow(tx, req, "USER_MESSAGE_SENT", "USER_MESSAGE", null, { reference: message.reference, kind: message.kind, title: message.title, groups: message.groups, region: message.region, sms: Boolean(message.smsText), people: message.expected, sendAt: message.sendAt.toISOString() }, message.id);
    return mine.count === 1;
  });
  if (!on) return void res.status(409).json({ code: "ASK_AGAIN", error: "This message was already sent." });
  res.json({ ok: true });
}));

router.post("/:reference/stop", blockImpersonated, db(async (req, res) => {
  const message = await prisma.userMessage.findUnique({ where: { reference: String(req.params.reference) } });
  if (!message || message.state === "DRAFT") return void res.status(404).json({ error: "Message not found." });
  const now = new Date(), stopped = await prisma.userMessage.updateMany({ where: { id: message.id, state: { in: ["SCHEDULED", "SENDING"] } }, data: { state: "STOPPED", finishedAt: now, stoppedById: me(req) } });
  if (!stopped.count) return void res.status(409).json({ error: "This message has already gone out." });
  await prisma.userMessageRecipient.updateMany({ where: { messageId: message.id, sms: "QUEUED" }, data: { sms: "SKIPPED", reason: "CANCELLED" } });
  await audit(req, "USER_MESSAGE_STOPPED", "USER_MESSAGE", { state: message.state }, { reference: message.reference, title: message.title }, message.id);
  res.json({ ok: true });
}));

router.get("/:reference", db(async (req, res) => {
  const message = await prisma.userMessage.findUnique({ where: { reference: String(req.params.reference) } });
  if (!message || message.state === "DRAFT") return void res.status(404).json({ error: "Message not found." });
  const [result, by, reasons, groups] = await Promise.all([
    results([message.id]), names([message.createdById, ...(message.stoppedById ? [message.stoppedById] : [])]),
    prisma.userMessageRecipient.groupBy({ by: ["reason"], where: { messageId: message.id, reason: { not: null } }, _count: { _all: true } }),
    prisma.userMessageRecipient.groupBy({ by: ["userGroup"], where: { messageId: message.id, OR: [{ inApp: true }, { phone: { not: null } }] }, _count: { _all: true } }),
  ]);
  res.json({ ...shown(message, result(message.id), by.get(message.createdById) ?? null), stoppedBy: message.stoppedById ? by.get(message.stoppedById) ?? null : null,
    reasons: Object.fromEntries(reasons.map((row) => [row.reason, row._count._all])), reached: Object.fromEntries(groups.map((row) => [row.userGroup, row._count._all])) });
}));

export default router;
