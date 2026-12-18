import { describe, it, expect, vi, beforeEach } from "vitest";

const store = new Map<string, { value: string; expiresAt: number | null }>();
let redisDown = false;
let redisMissing = false;

function live(key: string) {
  const entry = store.get(key);
  if (!entry) return null;
  if (entry.expiresAt !== null && entry.expiresAt <= Date.now()) {
    store.delete(key);
    return null;
  }
  return entry;
}

function guard() {
  if (redisDown) throw new Error("ECONNREFUSED");
}

// Minimal shared Redis: every "API instance" in these tests talks to the same store.
const fakeRedis = {
  async get(key: string) {
    guard();
    return live(key)?.value ?? null;
  },
  async incr(key: string) {
    guard();
    const entry = live(key);
    const next = Number(entry?.value ?? 0) + 1;
    store.set(key, { value: String(next), expiresAt: entry?.expiresAt ?? null });
    return next;
  },
  async pexpire(key: string, ms: number) {
    guard();
    const entry = live(key);
    if (entry) entry.expiresAt = Date.now() + ms;
    return entry ? 1 : 0;
  },
  async set(key: string, value: string, _px: "PX", ms: number, nx?: "NX") {
    guard();
    if (nx && live(key)) return null;
    store.set(key, { value, expiresAt: Date.now() + ms });
    return "OK";
  },
  async del(...keys: string[]) {
    guard();
    keys.forEach((k) => store.delete(k));
    return keys.length;
  },
};

vi.mock("./redis.js", () => ({
  getRedis: () => (redisMissing ? null : fakeRedis),
}));

import {
  isVerificationLocked,
  recordFailedVerification,
  clearVerificationAttempts,
  MAX_VERIFICATION_ATTEMPTS,
  VERIFICATION_LOCKOUT_MS,
  __resetLocalAdminOtpLockout,
} from "./adminOtpLockout.js";

describe("admin OTP lockout", () => {
  beforeEach(() => {
    store.clear();
    redisDown = false;
    redisMissing = false;
    __resetLocalAdminOtpLockout();
    vi.useRealTimers();
    vi.spyOn(console, "warn").mockImplementation(() => {});
  });

  it("locks after the limit and the lock is shared through Redis", async () => {
    for (let i = 1; i < MAX_VERIFICATION_ATTEMPTS; i++) {
      expect(await recordFailedVerification(7, "FINANCE_VIEW")).toBe(false);
    }
    expect((await isVerificationLocked(7, "FINANCE_VIEW")).locked).toBe(false);
    expect(await recordFailedVerification(7, "FINANCE_VIEW")).toBe(true);

    const status = await isVerificationLocked(7, "FINANCE_VIEW");
    expect(status.locked).toBe(true);
    expect(status.lockedUntil).toBeGreaterThan(Date.now());
    // Nothing is held in process memory, so another instance (or a restart) sees the same lock.
    __resetLocalAdminOtpLockout();
    expect((await isVerificationLocked(7, "FINANCE_VIEW")).locked).toBe(true);
  });

  it("keeps admins and purposes separate", async () => {
    for (let i = 0; i < MAX_VERIFICATION_ATTEMPTS; i++) await recordFailedVerification(7, "FINANCE_VIEW");
    expect((await isVerificationLocked(8, "FINANCE_VIEW")).locked).toBe(false);
    expect((await isVerificationLocked(7, "OTHER")).locked).toBe(false);
  });

  it("does not extend the lock on further failures", async () => {
    for (let i = 0; i < MAX_VERIFICATION_ATTEMPTS; i++) await recordFailedVerification(7, "FINANCE_VIEW");
    const first = (await isVerificationLocked(7, "FINANCE_VIEW")).lockedUntil;
    expect(await recordFailedVerification(7, "FINANCE_VIEW")).toBe(false);
    expect((await isVerificationLocked(7, "FINANCE_VIEW")).lockedUntil).toBe(first);
  });

  it("unlocks after the lockout window", async () => {
    vi.useFakeTimers();
    for (let i = 0; i < MAX_VERIFICATION_ATTEMPTS; i++) await recordFailedVerification(7, "FINANCE_VIEW");
    vi.advanceTimersByTime(VERIFICATION_LOCKOUT_MS + 1);
    expect((await isVerificationLocked(7, "FINANCE_VIEW")).locked).toBe(false);
  });

  it("success clears the failure count", async () => {
    for (let i = 1; i < MAX_VERIFICATION_ATTEMPTS; i++) await recordFailedVerification(7, "FINANCE_VIEW");
    await clearVerificationAttempts(7, "FINANCE_VIEW");
    expect(await recordFailedVerification(7, "FINANCE_VIEW")).toBe(false);
    expect((await isVerificationLocked(7, "FINANCE_VIEW")).locked).toBe(false);
  });

  it("falls back to per-process counting when Redis is not configured", async () => {
    redisMissing = true;
    for (let i = 1; i < MAX_VERIFICATION_ATTEMPTS; i++) await recordFailedVerification(7, "FINANCE_VIEW");
    expect(await recordFailedVerification(7, "FINANCE_VIEW")).toBe(true);
    expect((await isVerificationLocked(7, "FINANCE_VIEW")).locked).toBe(true);
  });

  it("falls back to per-process counting when Redis errors, without throwing", async () => {
    redisDown = true;
    for (let i = 1; i < MAX_VERIFICATION_ATTEMPTS; i++) await recordFailedVerification(7, "FINANCE_VIEW");
    expect(await recordFailedVerification(7, "FINANCE_VIEW")).toBe(true);
    expect((await isVerificationLocked(7, "FINANCE_VIEW")).locked).toBe(true);
    await expect(clearVerificationAttempts(7, "FINANCE_VIEW")).resolves.toBeUndefined();
    expect((await isVerificationLocked(7, "FINANCE_VIEW")).locked).toBe(false);
  });
});
