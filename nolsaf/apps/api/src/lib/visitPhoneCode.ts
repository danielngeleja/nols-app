/**
 * The code an owner reads back before a visit request is saved: it shows the
 * phone is in their hand, so nobody can send a Sales Partner to call a
 * stranger. It belongs to one phone, works once, and allows OTP_MAX_ATTEMPTS
 * tries. The code itself is never stored or logged.
 */
import { timingSafeEqual } from "node:crypto";
import { generate6, hashCode } from "./otp.js";
import { OTP_MAX_ATTEMPTS, registerOtpAttempt, resetOtpAttempts } from "./otpAttempts.js";
import { getRedis } from "./redis.js";
import { degraded } from "./securityStore.js";

export const VISIT_CODE_MINUTES = 5;
const TTL_SEC = VISIT_CODE_MINUTES * 60;
/** Used when the shared store is away, by the rule in securityStore.ts. A code kept here only works on this server, never twice. */
const memory = new Map<string, { hash: string; expiresAt: number }>();
const keyOf = (phone: string) => `visit-code:${phone}`;
export class VisitCodeUnavailable extends Error {}
const live = () => process.env.NODE_ENV === "production";
const hashOf = (phone: string, code: string) => hashCode(`${phone}|${code}`);

/** A fresh code for this phone; an earlier one stops working. */
export async function newVisitCode(phone: string): Promise<string> {
  const code = generate6(), key = keyOf(phone), hash = hashOf(phone, code);
  await resetOtpAttempts(key);
  let away = "redis not configured";
  try {
    const redis = getRedis();
    if (redis) { await redis.set(key, hash, "EX", TTL_SEC); memory.delete(key); return code; }
  } catch (error: any) { away = `redis failed: ${error?.message ?? "unknown"}`; }
  if (degraded("visit-code", away).kind === "unavailable") throw new VisitCodeUnavailable("visit code store unavailable");
  memory.set(key, { hash, expiresAt: Date.now() + TTL_SEC * 1000 });
  return code;
}

async function stored(key: string): Promise<string | null> {
  const here = memory.get(key);
  if (here) { if (here.expiresAt > Date.now()) return here.hash; memory.delete(key); return null; }
  try { return (await getRedis()?.get(key)) ?? null; } catch { if (live()) throw new VisitCodeUnavailable("visit code store unavailable"); return null; }
}

/** True for the one caller that took it away. */
async function take(key: string): Promise<boolean> {
  if (memory.delete(key)) return true;
  try { return (await getRedis()?.del(key)) === 1; } catch { if (live()) throw new VisitCodeUnavailable("visit code store unavailable"); return false; }
}

/** VALID uses the code up. GONE covers ended, used, never sent and too many tries. */
export async function checkVisitCode(phone: string, code: string): Promise<"VALID" | "WRONG" | "GONE"> {
  const key = keyOf(phone), hash = await stored(key);
  if (!hash) return "GONE";
  // Counted before comparing, so guesses sent together cannot slip past the limit.
  const tries = await registerOtpAttempt(key, TTL_SEC);
  if (tries > OTP_MAX_ATTEMPTS) { await take(key); return "GONE"; }
  if (!timingSafeEqual(Buffer.from(hash), Buffer.from(hashOf(phone, code)))) return "WRONG";
  return (await take(key)) ? "VALID" : "GONE";
}
