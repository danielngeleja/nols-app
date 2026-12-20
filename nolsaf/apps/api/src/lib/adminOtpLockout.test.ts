import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createFakeSecurityRedis } from "./testing/fakeSecurityRedis.js";

const fake = createFakeSecurityRedis();
let redisMissing = false;

vi.mock("./redis.js", () => ({
  getRedis: () => (redisMissing ? null : fake.redis),
}));
vi.mock("@nolsaf/prisma", () => ({ prisma: { auditLog: { create: vi.fn(async () => ({})) } } }));

import {
  isVerificationLocked,
  recordFailedVerification,
  clearVerificationAttempts,
  MAX_VERIFICATION_ATTEMPTS,
  VERIFICATION_LOCKOUT_MS,
} from "./adminOtpLockout.js";
import { __resetLocalSecurityCounters } from "./securityCounter.js";

describe("admin OTP lockout", () => {
  beforeEach(() => {
    fake.store.clear();
    fake.state.down = false;
    fake.state.status = "ready";
    redisMissing = false;
    __resetLocalSecurityCounters();
    vi.spyOn(console, "warn").mockImplementation(() => {});
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("locks after the limit and the lock lives in shared Redis", async () => {
    for (let i = 1; i < MAX_VERIFICATION_ATTEMPTS; i++) {
      expect(await recordFailedVerification(7, "FINANCE_VIEW")).toBe(false);
    }
    expect((await isVerificationLocked(7, "FINANCE_VIEW")).locked).toBe(false);
    expect(await recordFailedVerification(7, "FINANCE_VIEW")).toBe(true);

    // Clearing process memory (a restart, or another instance) does not unlock.
    __resetLocalSecurityCounters();
    const status = await isVerificationLocked(7, "FINANCE_VIEW");
    expect(status.locked).toBe(true);
    expect(status.lockedUntil).toBeGreaterThan(Date.now());
  });

  it("keeps admins and purposes separate", async () => {
    for (let i = 0; i < MAX_VERIFICATION_ATTEMPTS; i++) await recordFailedVerification(7, "FINANCE_VIEW");
    expect((await isVerificationLocked(8, "FINANCE_VIEW")).locked).toBe(false);
    expect((await isVerificationLocked(7, "OTHER")).locked).toBe(false);
  });

  it("does not extend the lock on further failures", async () => {
    vi.useFakeTimers();
    for (let i = 0; i < MAX_VERIFICATION_ATTEMPTS; i++) await recordFailedVerification(7, "FINANCE_VIEW");
    const first = (await isVerificationLocked(7, "FINANCE_VIEW")).lockedUntil!;
    vi.advanceTimersByTime(1000);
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
});
