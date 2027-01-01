// Who is on NoLSAF now: seen by the API or a live connection in the last 15
// minutes. Kept in this server's memory and, where Redis is set, shared there,
// so the list survives a release and is the same on every server.

import { getRedis } from "./redis.js";

export type Device = "PHONE" | "TABLET" | "COMPUTER" | "APP";
export type Here = { key: string; userId: number | null; visit: string | null; role: string; device: Device; since: number; seen: number };
type Kept = Here & { pushed: number };

export const ACTIVE_MS = 15 * 60_000;
/** One person's calls come in bursts; the shared list hears of them twice a minute at most. */
const PUSH_MS = 30_000, MOST = 5_000;
const INDEX = "presence:v2:seen", RECORD = "presence:v2:";
const here = new Map<string, Kept>();

export function deviceOf(agent: string | null | undefined): Device {
  const ua = String(agent ?? "");
  if (/okhttp|CFNetwork|Expo|NoLSAF/i.test(ua)) return "APP";
  if (/iPad|Tablet/i.test(ua) || /Android/i.test(ua) && !/Mobile/i.test(ua)) return "TABLET";
  return /Mobi|iPhone|Android/i.test(ua) ? "PHONE" : "COMPUTER";
}
const roleOf = (role: unknown) => { const raw = String(role || "").trim().toUpperCase(); return !raw || raw === "CUSTOMER" ? "USER" : raw; };

async function share(one: Kept): Promise<void> {
  const redis = getRedis();
  if (!redis) return;
  const before = await redis.get(RECORD + one.key);
  if (before) { const since = Number((JSON.parse(before) as Here).since); if (since > 0 && since < one.since) one.since = since; }
  const { pushed: _pushed, ...record } = one;
  await redis.multi().set(RECORD + one.key, JSON.stringify(record), "PX", ACTIVE_MS).zadd(INDEX, one.seen, one.key).exec();
}

function touch(key: string, who: Pick<Here, "userId" | "visit" | "role" | "device">): void {
  const now = Date.now(), old = here.get(key), fresh = old && now - old.seen < ACTIVE_MS;
  const one: Kept = { key, ...who, since: fresh ? old.since : now, seen: now, pushed: fresh ? old.pushed : 0 };
  here.set(key, one);
  if (here.size > MOST) for (const [other, record] of here) if (now - record.seen >= ACTIVE_MS) here.delete(other);
  if (now - one.pushed < PUSH_MS) return;
  one.pushed = now;
  // Presence is a help, never a reason for a request to fail.
  void share(one).catch(() => undefined);
}

export function touchActiveUser(userId: number, role: unknown, agent?: string | null): void {
  if (!Number.isFinite(userId) || userId <= 0) return;
  const key = `u:${userId}`;
  // Live connections say nothing of the device; what the last request said stands.
  touch(key, { userId, visit: null, role: roleOf(role), device: agent === undefined ? here.get(key)?.device ?? "APP" : deviceOf(agent) });
}

/** Someone who allowed analytics and has not signed in. */
export const touchVisitor = (visit: string, device: Device): void => touch(`v:${visit}`, { userId: null, visit, role: "VISITOR", device });

/** They signed in, so they are on the list by name now. */
export function forgetVisitor(visit: string): void {
  const key = `v:${visit}`;
  here.delete(key);
  const redis = getRedis();
  if (redis) void redis.multi().del(RECORD + key).zrem(INDEX, key).exec().catch(() => undefined);
}

export async function listHere(windowMs = ACTIVE_MS): Promise<Here[]> {
  const from = Date.now() - Math.min(Math.max(0, windowMs), ACTIVE_MS);
  const all = new Map<string, Here>();
  for (const [key, { pushed: _pushed, ...record }] of here) { if (record.seen < Date.now() - ACTIVE_MS) here.delete(key); else if (record.seen >= from) all.set(key, record); }
  try {
    const redis = getRedis();
    if (redis) {
      await redis.zremrangebyscore(INDEX, 0, Date.now() - ACTIVE_MS);
      const keys = await redis.zrangebyscore(INDEX, from, "+inf", "LIMIT", 0, MOST);
      const records = keys.length ? await redis.mget(keys.map((key) => RECORD + key)) : [];
      for (const raw of records) {
        if (!raw) continue;
        const record = JSON.parse(raw) as Here, mine = all.get(record.key);
        all.set(record.key, mine ? { ...(mine.seen >= record.seen ? mine : record), since: Math.min(mine.since, record.since) } : record);
      }
    }
  } catch { /* This server's own list still answers. */ }
  return [...all.values()].sort((a, b) => b.seen - a.seen);
}

export const bucketOf = (role: string): "admins" | "owners" | "drivers" | "users" => role === "ADMIN" ? "admins" : role === "OWNER" ? "owners" : role === "DRIVER" ? "drivers" : "users";

/** Signed-in people by role; visitors without an account are counted apart. */
export async function getActiveSnapshot(windowMs = ACTIVE_MS) {
  const people = await listHere(windowMs), byRole = { users: 0, drivers: 0, owners: 0, admins: 0 };
  let visitors = 0;
  for (const one of people) { if (one.userId) byRole[bucketOf(one.role)] += 1; else visitors += 1; }
  return { total: people.length - visitors, visitors, byRole, windowMs, cutoff: new Date(Date.now() - windowMs).toISOString() };
}
