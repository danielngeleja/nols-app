// Temporary network controls (docs/SECURITY_CENTRE_SPEC.md, section 5):
//   - IP / CIDR blocks, at most 7 days. Permanent rules stay in the admin IP
//     allowlist page.
//   - Pauses on SMS sign-in codes for a phone prefix or an IP.
//
// Entries live in Redis hashes so every instance applies them. Each instance
// keeps a copy refreshed every 15 seconds, so the per-request check never
// waits on Redis.
import ipaddr from "ipaddr.js";
import { chooseSecurityStore } from "../securityStore.js";

export const MAX_BLOCK_MINUTES = 7 * 24 * 60;
const REFRESH_MS = 15_000;
const BLOCK_HASH = "sec:net:blocks";
const SMS_HASH = "sec:net:smspause";

export type NetEntry = { target: string; until: number; reason: string; by: string; incidentRef?: string | null };

type Table = { at: number; entries: Map<string, NetEntry> };
const tables: Record<string, Table> = {
  [BLOCK_HASH]: { at: 0, entries: new Map() },
  [SMS_HASH]: { at: 0, entries: new Map() },
};
const refreshing: Record<string, Promise<void> | null> = {};

export function normalizeIp(value: string): string {
  try {
    const addr = ipaddr.parse(String(value || "").trim());
    if (addr.kind() === "ipv6" && (addr as any).isIPv4MappedAddress?.()) return (addr as any).toIPv4Address().toString();
    return addr.toString();
  } catch {
    return String(value || "").trim();
  }
}

/** Accepts an IP or a CIDR. Returns the canonical form, or null if invalid or too wide. */
export function parseBlockTarget(raw: string): string | null {
  const v = String(raw || "").trim();
  try {
    if (v.includes("/")) {
      const [range, bits] = ipaddr.parseCIDR(v);
      // Never block a range wider than a /16 (IPv4) or /32 (IPv6) from here.
      if ((range.kind() === "ipv4" && bits < 16) || (range.kind() === "ipv6" && bits < 32)) return null;
      return `${range.toString()}/${bits}`;
    }
    return normalizeIp(ipaddr.parse(v).toString());
  } catch {
    return null;
  }
}

function matches(target: string, ip: string): boolean {
  if (!target.includes("/")) return target === ip;
  try {
    const [range, bits] = ipaddr.parseCIDR(target);
    const addr = ipaddr.parse(ip);
    return addr.kind() === range.kind() && addr.match(range, bits);
  } catch {
    return false;
  }
}

async function refresh(hash: string) {
  const store = chooseSecurityStore("network-controls");
  if (store.kind !== "redis") {
    tables[hash].at = Date.now();
    return;
  }
  try {
    const raw: Record<string, string> = await (store.redis as any).hgetall(hash);
    const now = Date.now();
    const entries = new Map<string, NetEntry>();
    const expired: string[] = [];
    for (const [k, v] of Object.entries(raw || {})) {
      try {
        const e = JSON.parse(v) as NetEntry;
        if (e.until > now) entries.set(k, e);
        else expired.push(k);
      } catch {
        expired.push(k);
      }
    }
    if (expired.length) await (store.redis as any).hdel(hash, ...expired).catch(() => {});
    tables[hash] = { at: now, entries };
  } catch {
    tables[hash].at = Date.now();
  }
}

function ensureFresh(hash: string) {
  if (Date.now() - tables[hash].at < REFRESH_MS || refreshing[hash]) return;
  refreshing[hash] = refresh(hash).finally(() => {
    refreshing[hash] = null;
  });
}

function live(hash: string): NetEntry[] {
  ensureFresh(hash);
  const now = Date.now();
  return [...tables[hash].entries.values()].filter((e) => e.until > now);
}

async function put(hash: string, entry: NetEntry) {
  tables[hash].entries.set(entry.target, entry);
  const store = chooseSecurityStore("network-controls");
  if (store.kind === "redis") await (store.redis as any).hset(hash, entry.target, JSON.stringify(entry));
}

async function remove(hash: string, target: string) {
  const had = tables[hash].entries.delete(target);
  const store = chooseSecurityStore("network-controls");
  if (store.kind === "redis") return Number(await (store.redis as any).hdel(hash, target)) > 0 || had;
  return had;
}

// ---- IP blocks ----

/** Synchronous, uses the cached table. */
export function ipBlock(ip: string): NetEntry | null {
  if (!ip) return null;
  const n = normalizeIp(ip);
  return live(BLOCK_HASH).find((e) => matches(e.target, n)) ?? null;
}

export async function blockIp(target: string, minutes: number, reason: string, by: string, incidentRef?: string | null) {
  const t = parseBlockTarget(target);
  if (!t) throw new Error("Invalid IP or range");
  const m = Math.min(Math.max(1, Math.round(minutes)), MAX_BLOCK_MINUTES);
  const entry: NetEntry = { target: t, until: Date.now() + m * 60_000, reason: reason.slice(0, 200), by, incidentRef: incidentRef ?? null };
  await put(BLOCK_HASH, entry);
  return entry;
}

export const unblockIp = (target: string) => remove(BLOCK_HASH, parseBlockTarget(target) ?? target);
export async function listIpBlocks() {
  await refresh(BLOCK_HASH);
  return live(BLOCK_HASH);
}

// ---- SMS code pauses ----

const HOME_PREFIX = "255";

/**
 * The first three digits of an international number ("+255712..." -> "255",
 * "+2348..." -> "234"). For one-digit country codes this also holds part of
 * the area code, which only makes the grouping finer. Good enough to see SMS
 * pumping towards one destination and to pause it.
 */
export function phonePrefix(phone: string): string | null {
  const digits = String(phone || "").replace(/[^\d]/g, "");
  if (digits.length < 8) return null;
  return digits.slice(0, 3);
}

export const isHomePrefix = (prefix: string | null) => prefix === HOME_PREFIX;

/** Target is "prefix:<digits>" or "ip:<address>". */
export function smsPauseFor(phone: string, ip: string): NetEntry | null {
  const prefix = phonePrefix(phone);
  const ipKey = ip ? `ip:${normalizeIp(ip)}` : null;
  return live(SMS_HASH).find((e) => (prefix && e.target === `prefix:${prefix}`) || (ipKey && e.target === ipKey)) ?? null;
}

export function parseSmsTarget(raw: string): string | null {
  const v = String(raw || "").trim();
  const p = v.match(/^(?:prefix:)?\+?(\d{3})$/);
  if (p) return `prefix:${p[1]}`;
  const ip = v.replace(/^ip:/, "");
  try {
    return `ip:${normalizeIp(ipaddr.parse(ip).toString())}`;
  } catch {
    return null;
  }
}

export async function pauseSms(target: string, minutes: number, reason: string, by: string, incidentRef?: string | null) {
  const t = parseSmsTarget(target);
  if (!t) throw new Error("Give a three-digit number prefix (for example 234) or an IP");
  const m = Math.min(Math.max(1, Math.round(minutes)), MAX_BLOCK_MINUTES);
  const entry: NetEntry = { target: t, until: Date.now() + m * 60_000, reason: reason.slice(0, 200), by, incidentRef: incidentRef ?? null };
  await put(SMS_HASH, entry);
  return entry;
}

export const resumeSms = (target: string) => remove(SMS_HASH, parseSmsTarget(target) ?? target);
export async function listSmsPauses() {
  await refresh(SMS_HASH);
  return live(SMS_HASH);
}

/** Test helper. */
export function __resetNetwork() {
  for (const t of Object.values(tables)) {
    t.entries.clear();
    t.at = 0;
  }
}
