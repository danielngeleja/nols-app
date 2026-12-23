import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const redisState = { status: "ready" as string, store: new Map<string, string>() };
const fakeRedis = {
  get status() {
    return redisState.status;
  },
  async set(key: string, value: string) {
    redisState.store.set(key, value);
    return "OK";
  },
  async scan(_cursor: string) {
    return ["0", [...redisState.store.keys()]];
  },
  async mget(...keys: string[]) {
    return keys.map((k) => redisState.store.get(k) ?? null);
  },
};
vi.mock("../redis.js", () => ({ getRedis: () => fakeRedis }));
vi.mock("@nolsaf/prisma", () => ({ prisma: { auditLog: { create: vi.fn(async () => ({})) } } }));

import { evaluateBootGuards, runBootGuards } from "./bootGuards.js";
import { readSecurityFlags } from "./flagRegistry.js";
import { buildPostureSnapshot, publishPosture, readFleetPosture, POSTURE_KEY_PREFIX } from "./posture.js";

const ENV = { ...process.env };
const STRONG = "x".repeat(48);

function setEnv(values: Record<string, string | undefined>) {
  process.env = { ...ENV };
  for (const k of ["NODE_ENV", "JWT_SECRET", "DEV_JWT_SECRET", "PUBLIC_LINK_TOKEN_SECRET", "RENDER", "SECURITY_BOOT_GUARD", "DRIVER_APP_ONLY_LOGIN", "PRIVILEGED_ADMIN_IDS", "AZAMPAY_DISBURSE_CALLBACK_SECRET", "AZAMPAY_DISBURSE_CALLBACK_ALLOWED_IPS"]) {
    delete process.env[k];
  }
  for (const [k, v] of Object.entries(values)) if (v !== undefined) process.env[k] = v;
}

describe("boot guards", () => {
  beforeEach(() => vi.spyOn(console, "warn").mockImplementation(() => {}));
  afterEach(() => {
    process.env = { ...ENV };
    vi.restoreAllMocks();
  });

  it("flags a hosted server running outside production with the default signing key", () => {
    setEnv({ NODE_ENV: "development", RENDER: "true" });
    const ids = evaluateBootGuards().map((f) => f.id);
    expect(ids).toContain("hosted_non_production");
    expect(ids).toContain("weak_jwt_secret");
  });

  it("stays quiet on a developer laptop", () => {
    setEnv({ NODE_ENV: "development" });
    expect(evaluateBootGuards()).toEqual([]);
  });

  it("flags public links signed with the session key", () => {
    setEnv({ NODE_ENV: "development", RENDER: "1", JWT_SECRET: STRONG, PUBLIC_LINK_TOKEN_SECRET: STRONG });
    expect(evaluateBootGuards().map((f) => f.id)).toContain("public_links_share_session_key");
  });

  it("runs the production secret validation that was never wired at startup", () => {
    setEnv({ NODE_ENV: "production", JWT_SECRET: STRONG, PUBLIC_LINK_TOKEN_SECRET: "y".repeat(48) });
    const finding = evaluateBootGuards().find((f) => f.id === "production_secrets");
    expect(finding?.severity).toBe("critical");
  });

  it("reports must-stay-off flags in production", () => {
    setEnv({ NODE_ENV: "production", JWT_SECRET: STRONG, DRIVER_APP_ONLY_LOGIN: "true" });
    expect(evaluateBootGuards().map((f) => f.id)).toContain("flag_DRIVER_APP_ONLY_LOGIN");
  });

  it("warn mode never throws; enforce mode refuses a critical finding", () => {
    setEnv({ NODE_ENV: "development", RENDER: "1" });
    expect(() => runBootGuards()).not.toThrow();
    setEnv({ NODE_ENV: "development", RENDER: "1", SECURITY_BOOT_GUARD: "enforce" });
    expect(() => runBootGuards()).toThrow(/Refusing to start/);
  });
});

describe("flag registry", () => {
  afterEach(() => {
    process.env = { ...ENV };
  });

  it("never reports a secret value", () => {
    setEnv({ JWT_SECRET: "super-secret-value-that-must-not-leak-0123456789" });
    const json = JSON.stringify(readSecurityFlags());
    expect(json).not.toContain("super-secret-value");
    expect(readSecurityFlags().find((f) => f.name === "JWT_SECRET")?.state).toBe("set");
  });

  it("judges privileged admins: one is not enough", () => {
    setEnv({ PRIVILEGED_ADMIN_IDS: "16" });
    expect(readSecurityFlags().find((f) => f.name === "PRIVILEGED_ADMIN_IDS")).toMatchObject({ state: "1 admins", safe: false });
    setEnv({ PRIVILEGED_ADMIN_IDS: "16,21" });
    expect(readSecurityFlags().find((f) => f.name === "PRIVILEGED_ADMIN_IDS")?.safe).toBe(true);
  });

  it("judges the disbursement callback secret together with the IP allowlist", () => {
    const secretFlag = () => readSecurityFlags().find((f) => f.name === "AZAMPAY_DISBURSE_CALLBACK_SECRET");
    setEnv({});
    expect(secretFlag()).toMatchObject({ state: "unset", safe: false });
    setEnv({ AZAMPAY_DISBURSE_CALLBACK_ALLOWED_IPS: "102.221.117.130" });
    expect(secretFlag()).toMatchObject({ state: "covered by IP allowlist", safe: true });
    setEnv({ AZAMPAY_DISBURSE_CALLBACK_SECRET: "short", AZAMPAY_DISBURSE_CALLBACK_ALLOWED_IPS: "102.221.117.130" });
    expect(secretFlag()).toMatchObject({ state: "weak, covered by IP allowlist", safe: true });
    setEnv({ AZAMPAY_DISBURSE_CALLBACK_SECRET: "short" });
    expect(secretFlag()).toMatchObject({ state: "weak", safe: false });
    setEnv({ AZAMPAY_DISBURSE_CALLBACK_SECRET: STRONG });
    expect(secretFlag()).toMatchObject({ state: "set", safe: true });
  });
});

describe("posture", () => {
  beforeEach(() => {
    redisState.store.clear();
    redisState.status = "ready";
  });
  afterEach(() => {
    process.env = { ...ENV };
  });

  it("publishes a snapshot and detects config drift between instances", async () => {
    setEnv({ NODE_ENV: "production", JWT_SECRET: STRONG });
    expect(await publishPosture()).toBe(true);
    const mine = buildPostureSnapshot();

    // A second instance with one flag different.
    setEnv({ NODE_ENV: "production", JWT_SECRET: STRONG, DRIVER_APP_ONLY_LOGIN: "true" });
    const other = { ...buildPostureSnapshot(), instance: "other-host:1" };
    redisState.store.set(`${POSTURE_KEY_PREFIX}${other.instance}`, JSON.stringify(other));

    const fleet = await readFleetPosture();
    expect(fleet.instances).toHaveLength(2);
    expect(fleet.drift).toBe(true);
    expect(fleet.hashes).toContain(mine.controlsHash);
  });

  it("the same configuration on a different code revision is not drift", async () => {
    setEnv({ NODE_ENV: "production", JWT_SECRET: STRONG });
    await publishPosture();
    const other = { ...buildPostureSnapshot(), instance: "other-host:2", revision: "newer" };
    redisState.store.set(`${POSTURE_KEY_PREFIX}${other.instance}`, JSON.stringify(other));
    const fleet = await readFleetPosture();
    expect(fleet.drift).toBe(false);
    expect(fleet.revisions.length).toBe(2);
  });

  it("reports callback authentication and expiring items", () => {
    setEnv({ AZAMPAY_DISBURSE_CALLBACK_ALLOWED_IPS: "1.2.3.4" });
    const snap = buildPostureSnapshot(new Date("2027-02-01T00:00:00Z"));
    expect(snap.azamDisburseCallbackAuth).toBe("ip_allowlist");
    expect(snap.expiring.find((e) => e.id === "mobile_tls_leaf_pin")?.daysLeft).toBe(27);
  });
});
