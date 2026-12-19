import { describe, it, expect, vi, beforeEach } from "vitest";

const store = new Map<string, string>();
const fake: any = {
  status: "ready",
  async set(k: string, v: string) {
    store.set(k, v);
    return "OK";
  },
  async mget(...keys: string[]) {
    return keys.map((k) => store.get(k) ?? null);
  },
};
vi.mock("../redis.js", () => ({ getRedis: () => fake }));

import { beat, readBeats } from "./heartbeat.js";

describe("watchman heartbeats", () => {
  beforeEach(() => store.clear());

  it("stamps a run time and reads it back", async () => {
    const at = new Date("2026-12-19T20:00:00.000Z");
    await beat("auditChain", at);
    const r = await readBeats(["auditChain", "envFingerprint"]);
    expect(r.auditChain).toBe(at.toISOString());
    expect(r.envFingerprint).toBeNull();
  });

  it("returns null for a watchman that has not run", async () => {
    const r = await readBeats(["ruleReconcile"]);
    expect(r.ruleReconcile).toBeNull();
  });

  it("never throws when Redis is down", async () => {
    fake.status = "connecting";
    await expect(beat("auditAnchor")).resolves.toBeUndefined();
    await expect(readBeats(["auditAnchor"])).resolves.toEqual({ auditAnchor: null });
    fake.status = "ready";
  });
});
