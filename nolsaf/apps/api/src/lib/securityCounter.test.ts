import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createFakeSecurityRedis } from "./testing/fakeSecurityRedis.js";

const fake = createFakeSecurityRedis();
let redisMissing = false;
const auditCreate = vi.fn(async (_args: any) => ({}));

vi.mock("./redis.js", () => ({ getRedis: () => (redisMissing ? null : fake.redis) }));
vi.mock("@nolsaf/prisma", () => ({ prisma: { auditLog: { create: (args: any) => auditCreate(args) } } }));

import {
  isLocked,
  recordFailure,
  clearFailures,
  setFlag,
  flagRemaining,
  __resetLocalSecurityCounters,
  type LockoutPolicy,
} from "./securityCounter.js";
import { __resetSecurityStoreState, securityStoreFallbackCounts } from "./securityStore.js";
import { PASSWORD_CHANGE_LOCKOUT, getPasswordChangeCooldownRemaining, recordPasswordChangeSuccess } from "./security.js";

const POLICY: LockoutPolicy = { name: "test", limit: 3, windowMs: 60_000, lockMs: 300_000 };
const ENV = { ...process.env };

describe("securityCounter", () => {
  beforeEach(() => {
    fake.store.clear();
    fake.state.down = false;
    fake.state.status = "ready";
    redisMissing = false;
    auditCreate.mockClear();
    __resetLocalSecurityCounters();
    __resetSecurityStoreState();
    vi.spyOn(console, "warn").mockImplementation(() => {});
  });
  afterEach(() => {
    process.env = { ...ENV };
    vi.useRealTimers();
  });

  it("counts failures across instances through Redis and locks at the limit", async () => {
    expect((await recordFailure(POLICY, "u1")).failures).toBe(1);
    __resetLocalSecurityCounters(); // a different instance
    expect((await recordFailure(POLICY, "u1")).failures).toBe(2);
    const third = await recordFailure(POLICY, "u1");
    expect(third.lockedNow).toBe(true);
    expect((await isLocked(POLICY, "u1")).locked).toBe(true);
    expect(securityStoreFallbackCounts()).toEqual({});
  });

  it("forgets failures after the window", async () => {
    vi.useFakeTimers();
    await recordFailure(POLICY, "u1");
    await recordFailure(POLICY, "u1");
    vi.advanceTimersByTime(POLICY.windowMs + 1);
    expect((await recordFailure(POLICY, "u1")).failures).toBe(1);
  });

  it("clear removes failures and the lock", async () => {
    for (let i = 0; i < 3; i++) await recordFailure(POLICY, "u1");
    await clearFailures(POLICY, "u1");
    expect((await isLocked(POLICY, "u1")).locked).toBe(false);
  });

  it("treats a connecting Redis client as unavailable and falls back in lenient mode", async () => {
    fake.state.status = "connecting";
    for (let i = 0; i < 3; i++) await recordFailure(POLICY, "u1");
    expect((await isLocked(POLICY, "u1")).locked).toBe(true);
    expect(fake.store.size).toBe(0);
    expect(securityStoreFallbackCounts().test).toBeGreaterThan(0);
  });

  it("falls back on a Redis error mid-call in lenient mode, without throwing", async () => {
    fake.state.down = true;
    for (let i = 0; i < 3; i++) await recordFailure(POLICY, "u1");
    expect((await isLocked(POLICY, "u1")).locked).toBe(true);
  });

  it("fails closed in strict mode in production when Redis is down", async () => {
    process.env.NODE_ENV = "production";
    process.env.SECURITY_STORE_MODE = "strict";
    fake.state.down = true;
    const status = await isLocked(POLICY, "u1");
    expect(status).toMatchObject({ locked: true, unavailable: true });
    expect(await flagRemaining("cooldown", "u1")).toBeGreaterThan(0);
    // One audit row per area ("test" and "cooldown"), throttled after that.
    expect(auditCreate).toHaveBeenCalledTimes(2);
    expect(auditCreate.mock.calls.every(([args]) => args.data.action === "SECURITY_STORE_FALLBACK")).toBe(true);
    await isLocked(POLICY, "u1");
    expect(auditCreate).toHaveBeenCalledTimes(2);
  });

  it("strict mode outside production still falls back (local development)", async () => {
    process.env.NODE_ENV = "development";
    process.env.SECURITY_STORE_MODE = "strict";
    redisMissing = true;
    expect((await isLocked(POLICY, "u1")).locked).toBe(false);
  });

  it("flags expire", async () => {
    vi.useFakeTimers();
    await setFlag("cooldown", "u1", 1000);
    expect(await flagRemaining("cooldown", "u1")).toBeGreaterThan(0);
    vi.advanceTimersByTime(1001);
    expect(await flagRemaining("cooldown", "u1")).toBe(0);
  });
});

describe("password change protections", () => {
  beforeEach(() => {
    fake.store.clear();
    fake.state.down = false;
    fake.state.status = "ready";
    redisMissing = false;
    __resetLocalSecurityCounters();
  });

  it("the 30 minute cooldown is shared across instances", async () => {
    await recordPasswordChangeSuccess(42);
    __resetLocalSecurityCounters();
    const remaining = await getPasswordChangeCooldownRemaining(42);
    expect(remaining).toBeGreaterThan(29 * 60 * 1000);
    expect(await getPasswordChangeCooldownRemaining(43)).toBe(0);
  });

  it("wrong current password locks after 3 tries for 5 minutes", async () => {
    expect(PASSWORD_CHANGE_LOCKOUT).toMatchObject({ limit: 3, lockMs: 5 * 60 * 1000 });
    await recordFailure(PASSWORD_CHANGE_LOCKOUT, "42");
    await recordFailure(PASSWORD_CHANGE_LOCKOUT, "42");
    const third = await recordFailure(PASSWORD_CHANGE_LOCKOUT, "42");
    expect(third.lockedNow).toBe(true);
    expect(third.lockedUntil! - Date.now()).toBeLessThanOrEqual(5 * 60 * 1000);
  });
});
