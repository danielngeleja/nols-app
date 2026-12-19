// Shared failure counters, lockouts and cooldowns for security checks.
//
// One implementation for every "N wrong tries, then wait" rule, so the limit
// holds across all API instances and survives restarts. Redis operations are
// single Lua scripts (atomic). Storage policy, fallback and strict mode come
// from securityStore.ts.
import { chooseSecurityStore, degraded } from "./securityStore.js";

export type LockoutPolicy = {
  /** Short stable name, part of the Redis key. */
  name: string;
  /** Failures that trigger the lock. */
  limit: number;
  /** Failures older than this (since the last failure) are forgotten. */
  windowMs: number;
  /** How long the lock lasts. */
  lockMs: number;
};

export type LockStatus = { locked: boolean; lockedUntil: number | null; unavailable?: boolean };
export type FailureResult = { lockedNow: boolean; lockedUntil: number | null; failures: number };

const PREFIX = "sec:";
/** While the store is unavailable in strict mode, callers see a short lock. */
const UNAVAILABLE_RETRY_MS = 60 * 1000;

const failKey = (p: LockoutPolicy, subject: string) => `${PREFIX}${p.name}:fails:${subject}`;
const lockKey = (p: LockoutPolicy, subject: string) => `${PREFIX}${p.name}:lock:${subject}`;
const flagKey = (name: string, subject: string) => `${PREFIX}${name}:flag:${subject}`;

// Process-local fallback (lenient mode, local development).
type Local = { failures: number; lastFailure: number; lockedUntil: number | null };
const localCounters = new Map<string, Local>();
const localFlags = new Map<string, number>();

function localState(key: string, p: LockoutPolicy, now: number): Local | null {
  const s = localCounters.get(key);
  if (!s) return null;
  const expired = s.lockedUntil ? s.lockedUntil <= now : now - s.lastFailure > p.windowMs;
  if (expired) {
    localCounters.delete(key);
    return null;
  }
  return s;
}

function unavailableLock(): LockStatus {
  return { locked: true, lockedUntil: Date.now() + UNAVAILABLE_RETRY_MS, unavailable: true };
}

export async function isLocked(p: LockoutPolicy, subject: string): Promise<LockStatus> {
  const now = Date.now();
  let store = chooseSecurityStore(p.name);
  if (store.kind === "redis") {
    try {
      const ttl = Number(await store.redis.pttl(lockKey(p, subject)));
      return ttl > 0 ? { locked: true, lockedUntil: now + ttl } : { locked: false, lockedUntil: null };
    } catch (err: any) {
      store = degraded(p.name, `redis error: ${err?.message || err}`);
    }
  }
  if (store.kind === "unavailable") return unavailableLock();
  const s = localState(`${p.name}:${subject}`, p, now);
  return s?.lockedUntil ? { locked: true, lockedUntil: s.lockedUntil } : { locked: false, lockedUntil: null };
}

// KEYS[1]=fails KEYS[2]=lock ARGV[1]=limit ARGV[2]=windowMs ARGV[3]=lockMs
// Returns {failures, lockTtlMs, lockedNow}
const RECORD_FAILURE = `
local lockTtl = redis.call('PTTL', KEYS[2])
if lockTtl > 0 then return {0, lockTtl, 0} end
local n = redis.call('INCR', KEYS[1])
redis.call('PEXPIRE', KEYS[1], ARGV[2])
if n >= tonumber(ARGV[1]) then
  redis.call('SET', KEYS[2], '1', 'PX', ARGV[3])
  redis.call('DEL', KEYS[1])
  return {n, tonumber(ARGV[3]), 1}
end
return {n, -1, 0}
`;

/** Records one failure. While locked, further failures neither count nor extend the lock. */
export async function recordFailure(p: LockoutPolicy, subject: string): Promise<FailureResult> {
  const now = Date.now();
  let store = chooseSecurityStore(p.name);
  if (store.kind === "redis") {
    try {
      const [failures, lockTtl, lockedNow] = (await store.redis.eval(
        RECORD_FAILURE,
        2,
        failKey(p, subject),
        lockKey(p, subject),
        String(p.limit),
        String(p.windowMs),
        String(p.lockMs),
      )) as [number, number, number];
      return {
        failures: Number(failures),
        lockedNow: Number(lockedNow) === 1,
        lockedUntil: Number(lockTtl) > 0 ? now + Number(lockTtl) : null,
      };
    } catch (err: any) {
      store = degraded(p.name, `redis error: ${err?.message || err}`);
    }
  }
  if (store.kind === "unavailable") return { failures: 0, lockedNow: false, lockedUntil: now + UNAVAILABLE_RETRY_MS };

  const key = `${p.name}:${subject}`;
  const s = localState(key, p, now) || { failures: 0, lastFailure: now, lockedUntil: null };
  if (s.lockedUntil) return { failures: 0, lockedNow: false, lockedUntil: s.lockedUntil };
  s.failures += 1;
  s.lastFailure = now;
  let lockedNow = false;
  if (s.failures >= p.limit) {
    s.lockedUntil = now + p.lockMs;
    lockedNow = true;
  }
  localCounters.set(key, s);
  return { failures: lockedNow ? p.limit : s.failures, lockedNow, lockedUntil: s.lockedUntil };
}

/** Clears failures and any lock (call on success). */
export async function clearFailures(p: LockoutPolicy, subject: string): Promise<void> {
  localCounters.delete(`${p.name}:${subject}`);
  const store = chooseSecurityStore(p.name);
  if (store.kind !== "redis") return;
  try {
    await store.redis.del(failKey(p, subject), lockKey(p, subject));
  } catch {
    // Keys expire on their own.
  }
}

/** Sets a time-limited flag (for example a cooldown). */
export async function setFlag(name: string, subject: string, ttlMs: number): Promise<void> {
  let store = chooseSecurityStore(name);
  if (store.kind === "redis") {
    try {
      await store.redis.set(flagKey(name, subject), "1", "PX", ttlMs);
      return;
    } catch (err: any) {
      store = degraded(name, `redis error: ${err?.message || err}`);
    }
  }
  if (store.kind === "unavailable") return;
  localFlags.set(`${name}:${subject}`, Date.now() + ttlMs);
}

/**
 * Milliseconds left on a flag, 0 when absent. In strict mode with the store
 * unavailable this reports a short wait, so the guarded action fails closed.
 */
export async function flagRemaining(name: string, subject: string): Promise<number> {
  let store = chooseSecurityStore(name);
  if (store.kind === "redis") {
    try {
      const ttl = Number(await store.redis.pttl(flagKey(name, subject)));
      return ttl > 0 ? ttl : 0;
    } catch (err: any) {
      store = degraded(name, `redis error: ${err?.message || err}`);
    }
  }
  if (store.kind === "unavailable") return UNAVAILABLE_RETRY_MS;
  const until = localFlags.get(`${name}:${subject}`) ?? 0;
  const remaining = until - Date.now();
  if (remaining <= 0) {
    localFlags.delete(`${name}:${subject}`);
    return 0;
  }
  return remaining;
}

/** Test helper. */
export function __resetLocalSecurityCounters() {
  localCounters.clear();
  localFlags.clear();
}
