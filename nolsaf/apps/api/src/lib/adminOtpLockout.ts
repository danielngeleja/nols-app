// Brute-force lockout for admin OTP verification (finance code etc).
// Shared across API instances via securityCounter (Redis, atomic).
import { clearFailures, isLocked, recordFailure, type LockoutPolicy } from "./securityCounter.js";

export const MAX_VERIFICATION_ATTEMPTS = 5;
export const VERIFICATION_LOCKOUT_MS = 15 * 60 * 1000;

const POLICY: LockoutPolicy = {
  name: "admin-otp",
  limit: MAX_VERIFICATION_ATTEMPTS,
  windowMs: VERIFICATION_LOCKOUT_MS,
  lockMs: VERIFICATION_LOCKOUT_MS,
};

const subject = (adminId: number, purpose: string) => `${adminId}:${purpose}`;

export async function isVerificationLocked(
  adminId: number,
  purpose: string,
): Promise<{ locked: boolean; lockedUntil: number | null }> {
  const status = await isLocked(POLICY, subject(adminId, purpose));
  return { locked: status.locked, lockedUntil: status.lockedUntil };
}

/** Records one failed code. Returns true when this failure triggered the lockout. */
export async function recordFailedVerification(adminId: number, purpose: string): Promise<boolean> {
  const result = await recordFailure(POLICY, subject(adminId, purpose));
  if (result.lockedNow) {
    console.warn(`[SECURITY] OTP verification locked for admin ${adminId}, purpose ${purpose} after ${result.failures} failed attempts`);
  }
  return result.lockedNow;
}

export async function clearVerificationAttempts(adminId: number, purpose: string): Promise<void> {
  await clearFailures(POLICY, subject(adminId, purpose));
}
