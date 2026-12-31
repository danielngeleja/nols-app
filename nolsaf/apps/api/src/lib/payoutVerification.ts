/**
 * The one-time check of a payout destination: AzamPay names the holder, the
 * person confirms it once, and only then may an account be saved. Used by the
 * payout account page and by an owner joining an event programme.
 */
import { createHash, randomBytes } from "node:crypto";
import { decrypt, encrypt } from "./crypto.js";
import { getRedis } from "./redis.js";

export const CONTACT_SECURITY_COOLDOWN_MS = 72 * 60 * 60 * 1000;

export type PayoutDestinationInput =
  | { payoutPreferred: "BANK"; bankAccountName?: string; bankName: string; bankAccountNumber: string; bankBranch: string }
  | { payoutPreferred: "MOBILE_MONEY"; mobileMoneyProvider: string; mobileMoneyNumber: string };
export type PayoutVerificationChallenge = {
  userId: number;
  destination: PayoutDestinationInput;
  accountName: string;
  contactSecurityVersion: string;
  issuedAt: number;
  expiresAt: number;
};

const PAYOUT_VERIFICATION_TTL_SEC = 5 * 60;
const PAYOUT_VERIFICATION_PREFIX = "account:payout:verification:";
const payoutVerificationFallback = new Map<string, { encryptedPayload: string; expiresAt: number }>();

function payoutChallengeDigest(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

export type SecurityChangeDates = { emailChangedAt?: Date | null; phoneChangedAt?: Date | null; signInResetAt?: Date | null };

export function contactSecurityVersion(user: SecurityChangeDates): string {
  return [user.emailChangedAt, user.phoneChangedAt, user.signInResetAt].map((at) => at?.toISOString() ?? "never").join("|");
}

export function recentContactChange(user: SecurityChangeDates): Date | null {
  const values = [user.emailChangedAt, user.phoneChangedAt, user.signInResetAt].filter((value): value is Date => value instanceof Date);
  if (values.length === 0) return null;
  const latest = values.reduce((current, value) => value.getTime() > current.getTime() ? value : current);
  return latest.getTime() > Date.now() - CONTACT_SECURITY_COOLDOWN_MS ? latest : null;
}

export async function createPayoutVerificationChallenge(challenge: Omit<PayoutVerificationChallenge, "issuedAt" | "expiresAt">) {
  const token = randomBytes(32).toString("base64url");
  const digest = payoutChallengeDigest(token);
  const issuedAt = Date.now();
  const expiresAt = issuedAt + PAYOUT_VERIFICATION_TTL_SEC * 1000;
  const encryptedPayload = encrypt(JSON.stringify({ ...challenge, issuedAt, expiresAt }));

  let storedInRedis = false;
  try {
    const redis = getRedis();
    if (redis) {
      await redis.set(`${PAYOUT_VERIFICATION_PREFIX}${digest}`, encryptedPayload, "EX", PAYOUT_VERIFICATION_TTL_SEC);
      storedInRedis = true;
    }
  } catch {
    // The encrypted fallback below keeps single-instance development usable.
  }

  if (!storedInRedis) {
    if (process.env.NODE_ENV === "production") {
      throw new Error("Secure payout verification storage is unavailable");
    }
    // Never duplicate a Redis-backed token locally: doing so could permit a
    // consumed token to reappear after a temporary Redis outage. The fallback
    // is intentionally limited to single-instance development and tests.
    for (const [key, entry] of payoutVerificationFallback) {
      if (entry.expiresAt <= issuedAt) payoutVerificationFallback.delete(key);
    }
    payoutVerificationFallback.set(digest, { encryptedPayload, expiresAt });
  }

  return { token, expiresAt };
}

export async function consumePayoutVerificationChallenge(token: string, userId: number): Promise<PayoutVerificationChallenge | null> {
  const digest = payoutChallengeDigest(token);
  let encryptedPayload: string | null = null;
  let redisWasAuthoritative = false;

  try {
    const redis = getRedis();
    if (redis) {
      redisWasAuthoritative = true;
      encryptedPayload = await redis.eval(
        "local value = redis.call('GET', KEYS[1]); if value then redis.call('DEL', KEYS[1]); end; return value",
        1,
        `${PAYOUT_VERIFICATION_PREFIX}${digest}`
      ) as string | null;
      payoutVerificationFallback.delete(digest);
    }
  } catch {
    redisWasAuthoritative = false;
  }

  if (!redisWasAuthoritative) {
    const fallback = payoutVerificationFallback.get(digest);
    payoutVerificationFallback.delete(digest);
    if (fallback && fallback.expiresAt > Date.now()) encryptedPayload = fallback.encryptedPayload;
  }
  if (!encryptedPayload) return null;

  try {
    const challenge = JSON.parse(decrypt(encryptedPayload, { log: false })) as PayoutVerificationChallenge;
    if (challenge.userId !== userId || challenge.expiresAt <= Date.now()) return null;
    return challenge;
  } catch {
    return null;
  }
}
