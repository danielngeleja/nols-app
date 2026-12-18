// Brute-force lockout for admin OTP verification (finance code etc).
// Counters live in Redis so every API instance shares them and a restart does
// not reset them. If Redis is missing or failing, the process-local map keeps
// the old per-instance behaviour so local development still works.
import { getRedis } from "./redis.js";

export const MAX_VERIFICATION_ATTEMPTS = 5;
export const VERIFICATION_LOCKOUT_MS = 15 * 60 * 1000;

const PREFIX = "admin:otp-verify:";

type LocalAttempt = { count: number; lockedUntil: number | null; lastAttempt: number };
const localAttempts = new Map<string, LocalAttempt>();

function id(adminId: number, purpose: string) {
  return `${adminId}:${purpose}`;
}
function failKey(adminId: number, purpose: string) {
  return `${PREFIX}fails:${id(adminId, purpose)}`;
}
function lockKey(adminId: number, purpose: string) {
  return `${PREFIX}lock:${id(adminId, purpose)}`;
}

function localGet(key: string, now: number): LocalAttempt | null {
  const attempt = localAttempts.get(key);
  if (!attempt) return null;
  const expired = attempt.lockedUntil
    ? attempt.lockedUntil <= now
    : now - attempt.lastAttempt > VERIFICATION_LOCKOUT_MS;
  if (expired) {
    localAttempts.delete(key);
    return null;
  }
  return attempt;
}

export async function isVerificationLocked(
  adminId: number,
  purpose: string,
): Promise<{ locked: boolean; lockedUntil: number | null }> {
  const now = Date.now();
  const redis = getRedis();
  if (redis) {
    try {
      const until = Number(await redis.get(lockKey(adminId, purpose)));
      if (Number.isFinite(until) && until > now) return { locked: true, lockedUntil: until };
      return { locked: false, lockedUntil: null };
    } catch {
      // Fall through to the process-local counter.
    }
  }
  const attempt = localGet(id(adminId, purpose), now);
  if (attempt?.lockedUntil && attempt.lockedUntil > now) return { locked: true, lockedUntil: attempt.lockedUntil };
  return { locked: false, lockedUntil: null };
}

/** Records one failed code. Returns true when this failure triggered the lockout. */
export async function recordFailedVerification(adminId: number, purpose: string): Promise<boolean> {
  const now = Date.now();
  const redis = getRedis();
  if (redis) {
    try {
      const fails = failKey(adminId, purpose);
      // INCR is atomic across instances; the window slides with each failure,
      // matching the previous in-memory behaviour.
      const count = await redis.incr(fails);
      await redis.pexpire(fails, VERIFICATION_LOCKOUT_MS);
      if (count >= MAX_VERIFICATION_ATTEMPTS) {
        const lockedUntil = now + VERIFICATION_LOCKOUT_MS;
        // NX keeps the first lock's expiry; extra failures do not extend it.
        const set = await redis.set(lockKey(adminId, purpose), String(lockedUntil), "PX", VERIFICATION_LOCKOUT_MS, "NX");
        await redis.del(fails);
        if (set) {
          console.warn(`[SECURITY] OTP verification locked for admin ${adminId}, purpose ${purpose} after ${count} failed attempts`);
          return true;
        }
      }
      return false;
    } catch {
      // Fall through to the process-local counter.
    }
  }

  const key = id(adminId, purpose);
  const attempt = localGet(key, now) || { count: 0, lockedUntil: null, lastAttempt: now };
  attempt.count += 1;
  attempt.lastAttempt = now;
  let lockedNow = false;
  if (attempt.count >= MAX_VERIFICATION_ATTEMPTS && !attempt.lockedUntil) {
    attempt.lockedUntil = now + VERIFICATION_LOCKOUT_MS;
    lockedNow = true;
    console.warn(`[SECURITY] OTP verification locked for admin ${adminId}, purpose ${purpose} after ${attempt.count} failed attempts`);
  }
  localAttempts.set(key, attempt);
  return lockedNow;
}

export async function clearVerificationAttempts(adminId: number, purpose: string): Promise<void> {
  localAttempts.delete(id(adminId, purpose));
  const redis = getRedis();
  if (!redis) return;
  try {
    await redis.del(failKey(adminId, purpose), lockKey(adminId, purpose));
  } catch {
    // Counters expire on their own.
  }
}

/** Test helper. */
export function __resetLocalAdminOtpLockout() {
  localAttempts.clear();
}
