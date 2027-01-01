// Writing and sending a newsletter (lib/newsletterMail.ts builds the email, workers/newsletter.ts sends).
//
//   GET  /api/admin/newsletter/issues               what was sent and what waits
//   POST /api/admin/newsletter/issues/test          the real email, to the admin's own address
//   POST /api/admin/newsletter/issues               keeps it and asks for proof
//   POST /api/admin/newsletter/issues/:ref/confirm  passkey or authenticator, then it is on its way
//   POST /api/admin/newsletter/issues/:ref/stop     nobody else gets it

import { createHash, randomBytes } from "node:crypto";
import { Router, type RequestHandler } from "express";
import { Prisma } from "@prisma/client";
import { prisma } from "@nolsaf/prisma";
import { z } from "zod";
import { askForProof, isProven, PROOF_MS } from "../lib/adminProof.js";
import { audit, auditOrThrow } from "../lib/audit.js";
import { mailReady } from "../lib/mailer.js";
import { NEWSLETTER_STATUS, newToken } from "../lib/newsletter.js";
import { ISSUE_BUTTONS, sendIssue, type IssueButton } from "../lib/newsletterMail.js";
import { OTP_MAX_ATTEMPTS, registerOtpAttempt } from "../lib/otpAttempts.js";
import { blockImpersonated, type AuthedRequest } from "../middleware/auth.js";
import { limitUserMessageTest } from "../middleware/rateLimit.js";
import { dailyMost } from "../workers/newsletter.js";

const DAY = 86_400_000;
/** Mounted inside admin.newsletter.ts, which lets admins in only. */
const router = Router();
const me = (req: unknown) => Number((req as AuthedRequest).user!.id);

const content = {
  subject: z.string().trim().min(3, "Write a subject.").max(120),
  body: z.string().trim().min(20, "Write the newsletter.").max(10_000),
  /** One photo of a site update, named by the update and its place there. */
  photo: z.object({ update: z.string().max(191), index: z.number().int().min(0).max(20) }).strict().nullable(),
  button: z.enum(Object.keys(ISSUE_BUTTONS) as [IssueButton, ...IssueButton[]]).nullable(),
};
const testSchema = z.object(content).strict();
const issueSchema = z.object({ ...content, /** East Africa Time, or null for now. */ sendAt: z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/).nullable() }).strict();

const db = (handler: RequestHandler): RequestHandler => async (req, res, next) => {
  try {
    await handler(req, res, next);
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2021") return void res.status(503).json({ code: "NOT_READY", error: "The tables for sending newsletters are not in the database yet." });
    console.error("admin.newsletterIssues", error);
    if (!res.headersSent) res.status(500).json({ error: "Something went wrong. Please try again." });
  }
};

/** Only photos already on the site leave in an email, never an address the browser sends. */
async function photoOf(photo: z.infer<typeof testSchema>["photo"]): Promise<string | null | undefined> {
  if (!photo) return null;
  const update = await prisma.siteUpdate.findUnique({ where: { id: photo.update }, select: { images: true } });
  const url = Array.isArray(update?.images) ? update.images[photo.index] : undefined;
  return typeof url === "string" && url.startsWith("https://") && url.length <= 500 ? url : undefined;
}
const binding = (issue: { reference: string; subject: string; body: string; photoUrl: string | null; button: string | null; sendAt: Date }) =>
  `newsletter:${createHash("sha256").update(JSON.stringify([issue.reference, issue.subject, issue.body, issue.photoUrl, issue.button, issue.sendAt.toISOString()])).digest("hex")}`;

router.get("/", db(async (_req, res) => {
  const [issues, readers] = await Promise.all([
    prisma.newsletterIssue.findMany({ where: { state: { not: "DRAFT" } }, orderBy: { sendAt: "desc" }, take: 60 }),
    prisma.newsletterSubscriber.count({ where: { status: NEWSLETTER_STATUS.SUBSCRIBED } }),
  ]);
  const [rows, admins] = await Promise.all([
    prisma.newsletterDelivery.groupBy({ by: ["issueId", "state"], where: { issueId: { in: issues.map((issue) => issue.id) } }, _count: { _all: true } }),
    prisma.user.findMany({ where: { id: { in: [...new Set(issues.map((issue) => issue.createdById))] } }, select: { id: true, fullName: true, name: true } }),
  ]);
  const of = (id: number, ...states: string[]) => rows.filter((row) => row.issueId === id && states.includes(row.state)).reduce((sum, row) => sum + row._count._all, 0);
  res.json({
    readers, daily: dailyMost(), mailReady: mailReady(),
    items: issues.map((issue) => {
      const by = admins.find((admin) => admin.id === issue.createdById);
      return { reference: issue.reference, subject: issue.subject, body: issue.body, photoUrl: issue.photoUrl, button: issue.button, state: issue.state, sendAt: issue.sendAt, startedAt: issue.startedAt, finishedAt: issue.finishedAt, expected: issue.expected, by: by?.fullName || by?.name || null,
        sent: of(issue.id, "SENT"), waiting: of(issue.id, "QUEUED", "SENDING"), failed: of(issue.id, "FAILED"), skipped: of(issue.id, "SKIPPED") };
    }),
  });
}));

router.post("/test", blockImpersonated as RequestHandler, limitUserMessageTest, db(async (req, res) => {
  const body = testSchema.safeParse(req.body);
  if (!body.success) return void res.status(400).json({ error: body.error.issues[0]?.message || "Write the newsletter first." });
  if (!mailReady()) return void res.status(503).json({ error: "No email service is set on this server, so nothing can leave." });
  const [admin, photoUrl] = await Promise.all([prisma.user.findUnique({ where: { id: me(req) }, select: { email: true } }), photoOf(body.data.photo)]);
  if (!admin?.email) return void res.status(409).json({ error: "Your admin account has no email address." });
  if (photoUrl === undefined) return void res.status(400).json({ error: "That photo is no longer on the update. Choose another." });
  try {
    // The unsubscribe link of a test belongs to nobody, so it can take nobody off the list.
    await sendIssue(admin.email, { ...body.data, photoUrl }, newToken());
  } catch { return void res.status(502).json({ error: "The email service did not accept the test." }); }
  res.json({ ok: true, to: admin.email });
}));

router.post("/", blockImpersonated as RequestHandler, db(async (req, res) => {
  const body = issueSchema.safeParse(req.body);
  if (!body.success) return void res.status(400).json({ error: body.error.issues[0]?.message || "Check the newsletter." });
  const input = body.data, now = new Date(), sendAt = input.sendAt ? new Date(`${input.sendAt}:00+03:00`) : now;
  if (!Number.isFinite(sendAt.getTime()) || sendAt.getTime() < now.getTime() - 60_000) return void res.status(400).json({ error: "That time has passed. Choose a later one." });
  if (sendAt.getTime() > now.getTime() + 90 * DAY) return void res.status(400).json({ error: "Choose a time within 90 days." });
  const [photoUrl, expected] = await Promise.all([photoOf(input.photo), prisma.newsletterSubscriber.count({ where: { status: NEWSLETTER_STATUS.SUBSCRIBED } })]);
  if (photoUrl === undefined) return void res.status(400).json({ error: "That photo is no longer on the update. Choose another." });
  if (!expected) return void res.status(409).json({ error: "Nobody is on the list yet." });

  const adminId = me(req), fields = { reference: `nl_${randomBytes(15).toString("base64url")}`, subject: input.subject, body: input.body, photoUrl, button: input.button, sendAt };
  const proof = await askForProof(adminId, binding(fields));
  if (!proof) return void res.status(403).json({ error: "Add a passkey in your profile before you send a newsletter." });
  // Only the last unconfirmed newsletter of each admin is kept.
  await prisma.newsletterIssue.deleteMany({ where: { createdById: adminId, state: "DRAFT" } });
  await prisma.newsletterIssue.create({ data: { ...fields, state: "DRAFT", expected, createdById: adminId, proofHash: proof.passkey?.challengeHash ?? null, proofUntil: new Date(now.getTime() + PROOF_MS) } });
  res.status(201).json({ reference: fields.reference, readers: expected, passkey: proof.passkey?.publicKey ?? null, code: proof.code });
}));

router.post("/:reference/confirm", blockImpersonated as RequestHandler, db(async (req, res) => {
  const body = z.object({ passkey: z.record(z.string(), z.unknown()).optional(), code: z.string().trim().regex(/^\d{6}$/).optional() }).strict().refine((b) => Boolean(b.passkey) !== Boolean(b.code)).safeParse(req.body);
  if (!body.success) return void res.status(400).json({ error: "Use your passkey or the six digits." });
  const adminId = me(req), issue = await prisma.newsletterIssue.findFirst({ where: { reference: String(req.params.reference), createdById: adminId, state: "DRAFT" } });
  if (!issue || !issue.proofUntil || issue.proofUntil <= new Date()) return void res.status(409).json({ code: "ASK_AGAIN", error: "This took too long. Check the newsletter and send it again." });
  if (await registerOtpAttempt(`newsletter:${issue.reference}`, PROOF_MS / 1000) > OTP_MAX_ATTEMPTS) return void res.status(429).json({ code: "ASK_AGAIN", error: "Too many tries. Check the newsletter and send it again." });
  if (!await isProven(adminId, issue.proofHash, body.data)) return void res.status(400).json({ error: body.data.passkey ? "Your passkey was not accepted." : "That code is not right." });
  // The record of who sent it and the newsletter itself are saved together, or not at all.
  const on = await prisma.$transaction(async (tx) => {
    const mine = await tx.newsletterIssue.updateMany({ where: { id: issue.id, state: "DRAFT" }, data: { state: "SCHEDULED", confirmedAt: new Date(), confirmedBy: body.data.passkey ? "PASSKEY" : "TOTP", proofHash: null, proofUntil: null } });
    if (mine.count === 1) await auditOrThrow(tx, req, "NEWSLETTER_SENT", "NEWSLETTER", null, { reference: issue.reference, subject: issue.subject, readers: issue.expected, sendAt: issue.sendAt.toISOString() }, issue.id);
    return mine.count === 1;
  });
  if (!on) return void res.status(409).json({ code: "ASK_AGAIN", error: "This newsletter was already sent." });
  res.json({ ok: true });
}));

router.post("/:reference/stop", blockImpersonated as RequestHandler, db(async (req, res) => {
  const issue = await prisma.newsletterIssue.findUnique({ where: { reference: String(req.params.reference) } });
  if (!issue || issue.state === "DRAFT") return void res.status(404).json({ error: "Newsletter not found." });
  const stopped = await prisma.newsletterIssue.updateMany({ where: { id: issue.id, state: { in: ["SCHEDULED", "SENDING"] } }, data: { state: "STOPPED", finishedAt: new Date(), stoppedById: me(req) } });
  if (!stopped.count) return void res.status(409).json({ error: "This newsletter has already gone out." });
  await prisma.newsletterDelivery.updateMany({ where: { issueId: issue.id, state: "QUEUED" }, data: { state: "SKIPPED", reason: "CANCELLED" } });
  await audit(req, "NEWSLETTER_STOPPED", "NEWSLETTER", { state: issue.state }, { reference: issue.reference, subject: issue.subject }, issue.id);
  res.json({ ok: true });
}));

export default router;
