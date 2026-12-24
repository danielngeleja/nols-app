// Sliding-window signals for inline rules: "how many distinct X for this Y in
// the last N minutes" and "how many times". Shared across instances through
// Redis; one process's memory when Redis is not ready (approximate, which is
// acceptable for detection, unlike lockouts).
import { chooseSecurityStore } from "../securityStore.js";

type MemSet = { members: Set<string>; expiresAt: number };
type MemCount = { n: number; expiresAt: number };
const memSets = new Map<string, MemSet>();
const memCounts = new Map<string, MemCount>();

function prune(now: number) {
  if (memSets.size + memCounts.size < 10_000) return;
  for (const [k, v] of memSets) if (v.expiresAt <= now) memSets.delete(k);
  for (const [k, v] of memCounts) if (v.expiresAt <= now) memCounts.delete(k);
}

/** Adds member to the set for key and returns how many distinct members it holds. */
export async function distinctInWindow(key: string, member: string, windowMs: number): Promise<number> {
  const full = `sec:sig:d:${key}`;
  const store = chooseSecurityStore("signals");
  if (store.kind === "redis") {
    try {
      const r = store.redis as any;
      await r.sadd(full, member);
      if ((await r.pttl(full)) < 0) await r.pexpire(full, windowMs);
      return Number(await r.scard(full));
    } catch {
      // memory below
    }
  }
  const now = Date.now();
  prune(now);
  let s = memSets.get(full);
  if (!s || s.expiresAt <= now) {
    s = { members: new Set(), expiresAt: now + windowMs };
    memSets.set(full, s);
  }
  s.members.add(member);
  return s.members.size;
}

/**
 * Adds member and returns every member seen in the window, plus whether this
 * one is new. Stops growing at cap, so a flood of addresses stays cheap.
 */
export async function collectInWindow(key: string, member: string, windowMs: number, cap: number): Promise<{ members: string[]; added: boolean }> {
  const full = `sec:sig:d:${key}`;
  const store = chooseSecurityStore("signals");
  if (store.kind === "redis") {
    try {
      const r = store.redis as any;
      const added = Number(await r.scard(full)) < cap && Number(await r.sadd(full, member)) === 1;
      if ((await r.pttl(full)) < 0) await r.pexpire(full, windowMs);
      return { members: await r.smembers(full), added };
    } catch {
      // memory below
    }
  }
  const now = Date.now();
  prune(now);
  let s = memSets.get(full);
  if (!s || s.expiresAt <= now) {
    s = { members: new Set(), expiresAt: now + windowMs };
    memSets.set(full, s);
  }
  const added = s.members.size < cap && !s.members.has(member);
  if (added) s.members.add(member);
  return { members: [...s.members], added };
}

/** Counts one occurrence for key and returns the count in the window. */
export async function countInWindow(key: string, windowMs: number): Promise<number> {
  const full = `sec:sig:c:${key}`;
  const store = chooseSecurityStore("signals");
  if (store.kind === "redis") {
    try {
      const r = store.redis as any;
      const n = Number(await r.incr(full));
      if (n === 1 || (await r.pttl(full)) < 0) await r.pexpire(full, windowMs);
      return n;
    } catch {
      // memory below
    }
  }
  const now = Date.now();
  prune(now);
  let c = memCounts.get(full);
  if (!c || c.expiresAt <= now) {
    c = { n: 0, expiresAt: now + windowMs };
    memCounts.set(full, c);
  }
  c.n += 1;
  return c.n;
}

/** Test helper. */
export function __resetSignals() {
  memSets.clear();
  memCounts.clear();
}
