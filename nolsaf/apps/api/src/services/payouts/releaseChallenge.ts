/**
 * Batch Release Challenge — step-up authentication bound to one release
 *
 * The batch architecture's strongest control is two-person release: the
 * authorizer may not be the admin who formed the batch or approved its
 * members. NoLSAF operates with a single finance admin today, so that control
 * would make release impossible rather than safe.
 *
 * This is the compensating control, decided deliberately: one admin may
 * authorize their own batch, but only by answering a fresh challenge that is
 * bound to THAT batch. It is not the ambient finance grant — that grant is a
 * 15-minute, session-wide "this admin re-authenticated recently" flag, which
 * covers every money action taken in that window and proves nothing about any
 * one of them.
 *
 * Two ways to answer it, strongest first:
 *
 *  A. PASSKEY (required whenever the admin has one). The WebAuthn challenge is
 *     derived from the batch id, its fingerprint and total plus fresh random
 *     bytes, so the authenticator's signature covers this exact batch. It
 *     needs the admin's device and their biometric or PIN, cannot be phished
 *     to another site, and cannot be read out of a mailbox.
 *  B. SIX-DIGIT CODE (only for an admin with no passkey). Sent out of band,
 *     stating the batch, count and total.
 *
 * Properties shared by both:
 *  1. BOUND TO THE BATCH. Purpose encodes batch id + fingerprint prefix; a
 *     changed batch makes every outstanding challenge unusable.
 *  2. SINGLE USE, SHORT LIVED. Claimed inside the transaction that reads it.
 *  3. STORED KEYED. Only an HMAC (server secret, admin id, purpose) is kept,
 *     so a database read alone cannot recover a live code.
 *  4. LOCKED IN THE DATABASE. Wrong answers are counted in AuditLog, so the
 *     limit holds across API instances and restarts: 5 per batch per 15
 *     minutes, 10 per admin per hour. Reaching a limit retires every live
 *     challenge for that batch and emails the admin.
 *
 * Set DISBURSEMENT_REQUIRE_TWO_PERSON=true once a second finance admin exists
 * to retire self-release entirely and require genuine two-person release.
 */

import { createHash, createHmac, randomBytes } from "node:crypto";
import { prisma } from "@nolsaf/prisma";
import { generateAuthenticationOptions, verifyAuthenticationResponse } from "@simplewebauthn/server";
import { generate6 } from "../../lib/otp.js";
import { sendMail, SECURITY_EMAIL_FROM } from "../../lib/mailer.js";
import { sendSms } from "../../lib/sms.js";
import { proEmail, proNoteCard, proReferenceCard } from "../../lib/emailBase.js";
import { getWebAuthnRp } from "../../lib/webauthnRp.js";

export class ReleaseChallengeError extends Error {
  constructor(
    message: string,
    readonly reason: "EXPIRED" | "INVALID" | "LOCKED" | "DELIVERY_FAILED" | "NO_DESTINATION" | "PASSKEY_REQUIRED" | "NO_PASSKEY"
  ) {
    super(message);
    this.name = "ReleaseChallengeError";
  }
}

const CHALLENGE_TTL_MS = 5 * 60 * 1000;
const PASSKEY_TTL_MS = 2 * 60 * 1000;
const RESEND_COOLDOWN_MS = 30 * 1000;
const BATCH_FAILURE_LIMIT = 5;
const BATCH_FAILURE_WINDOW_MS = 15 * 60 * 1000;
const ADMIN_FAILURE_LIMIT = 10;
const ADMIN_FAILURE_WINDOW_MS = 60 * 60 * 1000;

const FAILURE_ENTITY = "BATCH_RELEASE_CHALLENGE";
const FAILURE_ACTION = "BATCH_RELEASE_VERIFY_FAILED";

export type ReleaseMethod = "PASSKEY" | "CODE";

/** True when a second finance admin exists and genuine two-person release is required. */
export function twoPersonReleaseRequired(): boolean {
  return ["1", "true", "yes", "on"].includes(
    String(process.env.DISBURSEMENT_REQUIRE_TWO_PERSON || "").trim().toLowerCase()
  );
}

/**
 * AdminOtp.purpose is VarChar(60); this stays well inside it. Including the
 * fingerprint prefix is what binds the code to the batch's exact contents.
 */
export function releaseChallengePurpose(batchId: number, batchFingerprint: string): string {
  return `BR:${batchId}:${batchFingerprint.slice(0, 12)}`;
}

/** Same binding for a passkey challenge, kept apart from codes. */
export function passkeyChallengePurpose(batchId: number, batchFingerprint: string): string {
  return `BP:${batchId}:${batchFingerprint.slice(0, 12)}`;
}

// ---------------------------------------------------------------------------
// Keyed storage
// ---------------------------------------------------------------------------

function releaseKey(): Buffer {
  const secret = process.env.PAYOUT_RELEASE_SECRET || process.env.JWT_SECRET;
  if (!secret) {
    if (process.env.NODE_ENV === "production") {
      throw new Error("PAYOUT_RELEASE_SECRET or JWT_SECRET must be set to issue batch release challenges");
    }
    return createHash("sha256").update("nolsaf:dev-only-batch-release-key").digest();
  }
  return createHash("sha256").update(`nolsaf:batch-release:${secret}`).digest();
}

/**
 * HMAC over admin, purpose and value. A six-digit code has only 900,000
 * values, so a plain hash is reversible in milliseconds by anyone who can read
 * the table; without the server key it is not.
 */
export function releaseDigest(adminId: number, purpose: string, value: string): string {
  return createHmac("sha256", releaseKey()).update(`${adminId}|${purpose}|${value}`).digest("hex");
}

// ---------------------------------------------------------------------------
// Brute-force protection, in the database
// ---------------------------------------------------------------------------

async function failureCounts(adminId: number, batchId: number) {
  const now = Date.now();
  const [forBatch, forAdmin] = await Promise.all([
    prisma.auditLog.count({
      where: { actorId: adminId, entity: FAILURE_ENTITY, entityId: batchId, action: FAILURE_ACTION, createdAt: { gte: new Date(now - BATCH_FAILURE_WINDOW_MS) } },
    }),
    prisma.auditLog.count({
      where: { actorId: adminId, entity: FAILURE_ENTITY, action: FAILURE_ACTION, createdAt: { gte: new Date(now - ADMIN_FAILURE_WINDOW_MS) } },
    }),
  ]);
  return { forBatch, forAdmin };
}

async function assertNotLocked(adminId: number, batchId: number): Promise<void> {
  const { forBatch, forAdmin } = await failureCounts(adminId, batchId);
  if (forAdmin >= ADMIN_FAILURE_LIMIT) {
    throw new ReleaseChallengeError("Too many failed release attempts on your account. Batch release is paused for up to an hour.", "LOCKED");
  }
  if (forBatch >= BATCH_FAILURE_LIMIT) {
    throw new ReleaseChallengeError("Too many failed attempts for this batch. Try again in 15 minutes.", "LOCKED");
  }
}

async function retireLiveChallenges(adminId: number, batchId: number): Promise<void> {
  await prisma.adminOtp.updateMany({
    where: { adminId, usedAt: null, OR: [{ purpose: { startsWith: `BR:${batchId}:` } }, { purpose: { startsWith: `BP:${batchId}:` } }] },
    data: { usedAt: new Date() },
  });
}

async function recordFailure(adminId: number, batch: { id: number; batchReference?: string }, method: ReleaseMethod, why: string): Promise<void> {
  await prisma.auditLog.create({
    data: {
      actorId: adminId,
      actorRole: "ADMIN",
      action: FAILURE_ACTION,
      entity: FAILURE_ENTITY,
      entityId: batch.id,
      afterJson: { method, why },
    },
  });
  const { forBatch, forAdmin } = await failureCounts(adminId, batch.id);
  if (forBatch === BATCH_FAILURE_LIMIT || forAdmin === ADMIN_FAILURE_LIMIT) {
    // A lock means someone kept getting it wrong: kill what is live and tell the admin.
    await retireLiveChallenges(adminId, batch.id);
    await warnAdminOfLock(adminId, batch.batchReference ?? `#${batch.id}`, method).catch(() => undefined);
  }
}

async function warnAdminOfLock(adminId: number, batchReference: string, method: ReleaseMethod): Promise<void> {
  const admin = await prisma.user.findUnique({ where: { id: adminId }, select: { email: true } });
  if (!admin?.email) return;
  const body = `
    <p style="margin:0 0 16px;color:#374151;line-height:1.7;">
      Release of batch ${batchReference} was locked after repeated failed ${method === "PASSKEY" ? "passkey" : "release code"} attempts from your admin account.
      Nothing was sent. If this was not you, change your password and remove unknown sessions now.
    </p>
  `;
  await sendMail(admin.email, `Batch release locked: ${batchReference}`, proEmail("Batch release locked", body), undefined, {
    bypassEligibilityCheck: true,
    from: SECURITY_EMAIL_FROM,
    replyTo: "support@nolsaf.com",
  });
}

// ---------------------------------------------------------------------------
// Which method this admin must use
// ---------------------------------------------------------------------------

/** Passkey whenever the admin has one; the emailed code only for an admin without. */
export async function releaseMethodFor(adminId: number): Promise<{ method: ReleaseMethod; passkeyCount: number }> {
  const passkeyCount = await prisma.passkey.count({ where: { userId: adminId } });
  return { method: passkeyCount > 0 ? "PASSKEY" : "CODE", passkeyCount };
}

// ---------------------------------------------------------------------------
// Code delivery
// ---------------------------------------------------------------------------

export interface BatchReleaseSummary {
  id: number;
  batchReference: string;
  itemCount: number;
  totalAmount: string;
  currency: string;
}

function formatMoney(amount: string, currency: string): string {
  const value = Number(amount);
  const rendered = Number.isFinite(value) ? value.toLocaleString("en-US", { maximumFractionDigits: 2 }) : amount;
  return `${currency === "TZS" ? "TSh" : currency} ${rendered}`;
}

/**
 * The amount and item count are in the message on purpose: it lets the admin
 * catch a release they did not initiate, which is the failure this control
 * exists for.
 */
function buildEmail(code: string, batch: BatchReleaseSummary): { subject: string; html: string } {
  const body = `
    <p style="margin:0 0 16px;color:#374151;line-height:1.7;">
      Someone is releasing a disbursement batch from your admin account. Confirm the details below before entering this code.
      If this was not you, do not enter it, and change your password immediately.
    </p>
    ${proReferenceCard(
      "Release code",
      code,
      `This code expires in ${Math.ceil(CHALLENGE_TTL_MS / 60_000)} minutes and works only for batch ${batch.batchReference}.`,
      "#02665e",
      "#eaf7f4",
    )}
    <div style="height:16px;font-size:0;line-height:0;">&nbsp;</div>
    ${proNoteCard(
      "#92400e",
      `Releasing ${formatMoney(batch.totalAmount, batch.currency)} across ${batch.itemCount} payout(s)`,
      `Batch ${batch.batchReference}. Once released, these payouts are submitted to AzamPay and cannot be recalled by NoLSAF.`,
      "#fffbeb",
    )}
  `;
  return {
    subject: `Release code for batch ${batch.batchReference} (${formatMoney(batch.totalAmount, batch.currency)})`,
    html: proEmail("Confirm this batch release", body),
  };
}

async function deliver(
  admin: { email: string | null; phone: string | null },
  code: string,
  batch: BatchReleaseSummary
): Promise<{ provider: string; destination: "EMAIL" | "PHONE" | "CONSOLE" }> {
  if (admin.email) {
    const email = buildEmail(code, batch);
    await sendMail(admin.email, email.subject, email.html, undefined, {
      bypassEligibilityCheck: true,
      from: SECURITY_EMAIL_FROM,
      replyTo: "support@nolsaf.com",
    });
    return { provider: "email", destination: "EMAIL" };
  }
  if (admin.phone) {
    const text =
      `Code ${code} releases payout batch ${batch.batchReference}: ` +
      `${formatMoney(batch.totalAmount, batch.currency)} across ${batch.itemCount} payout(s). ` +
      `Expires in ${Math.ceil(CHALLENGE_TTL_MS / 60_000)} min. Do not share it.`;
    const result = await sendSms(admin.phone, text, { bypassEligibilityCheck: true });
    if (!result.success) throw new ReleaseChallengeError(result.error || "SMS delivery failed", "DELIVERY_FAILED");
    return { provider: result.provider || "sms", destination: "PHONE" };
  }
  if (process.env.NODE_ENV !== "production") {
    console.warn(`[release-challenge:DEV] no email or phone for this admin; code for batch ${batch.batchReference} is ${code}`);
    return { provider: "console", destination: "CONSOLE" };
  }
  throw new ReleaseChallengeError(
    "This admin has no email or phone on file, so a release code cannot be delivered. Add one before releasing batches.",
    "NO_DESTINATION"
  );
}

// ---------------------------------------------------------------------------
// Code: issue and consume
// ---------------------------------------------------------------------------

export interface IssuedChallenge {
  expiresAt: Date;
  sentVia: "EMAIL" | "PHONE" | "CONSOLE";
  /** Enough to tell the admin where to look, never the destination itself. */
  hint: string;
}

/** Issues a fresh, batch-bound release code and sends it out of band. Refused when the admin has a passkey. */
export async function issueBatchReleaseChallenge(
  adminId: number,
  batch: BatchReleaseSummary,
  batchFingerprint: string
): Promise<IssuedChallenge> {
  const { method } = await releaseMethodFor(adminId);
  if (method === "PASSKEY") {
    throw new ReleaseChallengeError("You have a passkey, so this batch is released with your passkey, not an emailed code.", "PASSKEY_REQUIRED");
  }
  const purpose = releaseChallengePurpose(batch.id, batchFingerprint);
  await assertNotLocked(adminId, batch.id);

  const recent = await prisma.adminOtp.findFirst({
    where: { adminId, purpose, usedAt: null, expiresAt: { gt: new Date() } },
    orderBy: { id: "desc" },
  });
  if (recent && Date.now() - recent.createdAt.getTime() < RESEND_COOLDOWN_MS) {
    const wait = Math.ceil((RESEND_COOLDOWN_MS - (Date.now() - recent.createdAt.getTime())) / 1000);
    throw new ReleaseChallengeError(`A release code was just sent. Wait ${wait} second(s) before requesting another.`, "INVALID");
  }

  const admin = await prisma.user.findUnique({ where: { id: adminId }, select: { email: true, phone: true } });
  if (!admin) throw new ReleaseChallengeError("Admin not found", "INVALID");

  const code = generate6();
  const codeHash = releaseDigest(adminId, purpose, code);
  const expiresAt = new Date(Date.now() + CHALLENGE_TTL_MS);

  // Deliver first, persist second. A stored code that never arrived is a
  // support ticket; a delivered code with no stored record is unusable.
  const delivery = await deliver(admin, code, batch);

  // Any earlier outstanding code for this batch is retired, so exactly one
  // live code exists per batch per admin at a time.
  await prisma.$transaction(async (tx) => {
    await tx.adminOtp.updateMany({ where: { adminId, purpose, usedAt: null }, data: { usedAt: new Date() } });
    await tx.adminOtp.create({ data: { adminId, purpose, codeHash, expiresAt } });
  });

  return {
    expiresAt,
    sentVia: delivery.destination,
    hint:
      delivery.destination === "EMAIL"
        ? "Sent to the email address on your admin account."
        : delivery.destination === "PHONE"
          ? "Sent by SMS to the phone number on your admin account."
          : "Development mode: the code was written to the server log.",
  };
}

/**
 * Verifies and spends a release code. Throws rather than returning false: a
 * caller must not be able to ignore the result by forgetting to branch on it.
 */
export async function consumeBatchReleaseChallenge(
  adminId: number,
  batch: { id: number; batchReference?: string },
  batchFingerprint: string,
  code: string
): Promise<void> {
  const { method } = await releaseMethodFor(adminId);
  if (method === "PASSKEY") {
    throw new ReleaseChallengeError("You have a passkey, so this batch must be released with your passkey.", "PASSKEY_REQUIRED");
  }
  await assertNotLocked(adminId, batch.id);
  const purpose = releaseChallengePurpose(batch.id, batchFingerprint);
  const codeHash = releaseDigest(adminId, purpose, String(code || "").trim());

  const spent = await prisma.$transaction(async (tx) => {
    const otp = await tx.adminOtp.findFirst({
      where: { adminId, purpose, usedAt: null, expiresAt: { gt: new Date() }, codeHash },
      orderBy: { id: "desc" },
    });
    if (!otp) return false;
    const claimed = await tx.adminOtp.updateMany({ where: { id: otp.id, usedAt: null }, data: { usedAt: new Date() } });
    return claimed.count === 1;
  });

  if (!spent) {
    await recordFailure(adminId, batch, "CODE", "wrong, used or expired code");
    throw new ReleaseChallengeError(
      "That release code is not valid for this batch, has already been used, or has expired. Request a new one.",
      "INVALID"
    );
  }
}

// ---------------------------------------------------------------------------
// Passkey: options and verification
// ---------------------------------------------------------------------------

function base64UrlToBuffer(input: string): Buffer {
  let normalized = String(input || "").replace(/-/g, "+").replace(/_/g, "/");
  while (normalized.length % 4) normalized += "=";
  return Buffer.from(normalized, "base64");
}

function bufferToBase64Url(input: Buffer): string {
  return input.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function normalizeCredentialId(input: unknown): string {
  return String(input || "").trim().replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

/** The challenge the authenticator signs: fresh randomness committed to this batch's contents. */
function batchBoundChallenge(batch: BatchReleaseSummary, batchFingerprint: string): string {
  const digest = createHash("sha256")
    .update(randomBytes(32))
    .update(`|${batch.id}|${batchFingerprint}|${batch.totalAmount}|${batch.currency}|${batch.itemCount}`)
    .digest();
  return bufferToBase64Url(digest);
}

/** WebAuthn request options for releasing this batch. One live passkey challenge per batch per admin. */
export async function issuePasskeyReleaseOptions(adminId: number, batch: BatchReleaseSummary, batchFingerprint: string) {
  await assertNotLocked(adminId, batch.id);
  const credentials = await prisma.passkey.findMany({ where: { userId: adminId }, select: { credentialId: true, transports: true } });
  if (!credentials.length) {
    throw new ReleaseChallengeError("No passkey is registered on your admin account.", "NO_PASSKEY");
  }
  const purpose = passkeyChallengePurpose(batch.id, batchFingerprint);
  const challenge = batchBoundChallenge(batch, batchFingerprint);
  const { rpID } = getWebAuthnRp();
  const options = await generateAuthenticationOptions({
    timeout: PASSKEY_TTL_MS,
    rpID,
    challenge: base64UrlToBuffer(challenge),
    userVerification: "required",
    allowCredentials: credentials.map((credential) => ({
      id: credential.credentialId,
      type: "public-key" as const,
      transports: Array.isArray(credential.transports) ? (credential.transports as any) : undefined,
    })),
  } as any);

  await prisma.$transaction(async (tx) => {
    await tx.adminOtp.updateMany({ where: { adminId, purpose, usedAt: null }, data: { usedAt: new Date() } });
    await tx.adminOtp.create({
      data: { adminId, purpose, codeHash: releaseDigest(adminId, purpose, options.challenge), expiresAt: new Date(Date.now() + PASSKEY_TTL_MS) },
    });
  });
  return { publicKey: options, expiresAt: new Date(Date.now() + PASSKEY_TTL_MS) };
}

/** Reads the challenge the browser says it signed. Only used to look up our stored record; the signature check is what proves it. */
function signedChallengeOf(response: any): string {
  try {
    const clientData = JSON.parse(base64UrlToBuffer(response?.response?.clientDataJSON).toString("utf8"));
    return typeof clientData?.challenge === "string" ? clientData.challenge : "";
  } catch {
    return "";
  }
}

/**
 * Verifies a passkey assertion for this batch and spends its challenge.
 * The challenge must be one we issued for this admin, batch and fingerprint,
 * unexpired and unused, and the signature must verify with user
 * verification against one of the admin's own passkeys.
 */
export async function consumePasskeyRelease(
  adminId: number,
  batch: { id: number; batchReference?: string },
  batchFingerprint: string,
  response: unknown
): Promise<{ credentialId: string }> {
  await assertNotLocked(adminId, batch.id);
  const purpose = passkeyChallengePurpose(batch.id, batchFingerprint);
  const challenge = signedChallengeOf(response);
  const fail = async (why: string) => {
    await recordFailure(adminId, batch, "PASSKEY", why);
    return new ReleaseChallengeError("Passkey confirmation failed for this batch. Try again.", "INVALID");
  };
  if (!challenge) throw await fail("no challenge in response");

  // Claim first: a challenge is spent by any attempt, so a captured
  // assertion can never be replayed even if this one fails.
  const claimed = await prisma.$transaction(async (tx) => {
    const row = await tx.adminOtp.findFirst({
      where: { adminId, purpose, usedAt: null, expiresAt: { gt: new Date() }, codeHash: releaseDigest(adminId, purpose, challenge) },
      orderBy: { id: "desc" },
    });
    if (!row) return false;
    const spent = await tx.adminOtp.updateMany({ where: { id: row.id, usedAt: null }, data: { usedAt: new Date() } });
    return spent.count === 1;
  });
  if (!claimed) throw await fail("unknown, used or expired challenge");

  const r = response as any;
  const credentialId = normalizeCredentialId(r?.id || r?.rawId);
  const stored = credentialId ? await prisma.passkey.findFirst({ where: { userId: adminId, credentialId } }) : null;
  if (!stored) throw await fail("passkey not registered to this admin");

  try {
    const { rpID, expectedOrigins } = getWebAuthnRp();
    const verification = await verifyAuthenticationResponse({
      response: r,
      expectedChallenge: challenge,
      expectedOrigin: expectedOrigins,
      expectedRPID: rpID,
      credential: {
        id: stored.credentialId,
        publicKey: Uint8Array.from(base64UrlToBuffer(stored.publicKey)),
        counter: stored.signCount,
      },
      requireUserVerification: true,
    } as any);
    if (!verification.verified) throw new Error("not verified");
    const counter = verification.authenticationInfo?.newCounter;
    if (typeof counter === "number") {
      await prisma.passkey.update({ where: { credentialId: stored.credentialId }, data: { signCount: counter } });
    }
  } catch {
    throw await fail("signature did not verify");
  }
  return { credentialId: stored.credentialId };
}
