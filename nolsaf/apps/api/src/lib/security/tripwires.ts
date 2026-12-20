// Tripwires (docs/SECURITY_CENTRE_SPEC.md, A7): decoy values no real user
// ever sends. Any use opens a P1 incident (rule R21), whatever the other
// rules' modes.
//
// Kinds:
//   IDENTIFIER  a decoy sign-in email or phone (failed sign-in or code request)
//   SECRET      a decoy API key or bearer token (Authorization, X-API-Key, ?key=)
//   LINK        a decoy signed-link token (any path segment or query value)
//
// Only a keyed hash is stored, so reading the table does not reveal which
// values are decoys. The key is SECURITY_TRIPWIRE_KEY (falls back to
// JWT_SECRET; rotating either invalidates existing tripwires).
import crypto from "node:crypto";
import { prisma } from "@nolsaf/prisma";
import { openIncident } from "./incidents.js";
import { ruleConfig } from "./rules.js";
import { blockIp } from "./network.js";

export type TripwireKind = "IDENTIFIER" | "SECRET" | "LINK";
export const TRIPWIRE_KINDS: TripwireKind[] = ["IDENTIFIER", "SECRET", "LINK"];

const CACHE_MS = 60_000;
let cache: { at: number; byHash: Map<string, { id: number; kind: TripwireKind; label: string }> } | null = null;
let loading: Promise<void> | null = null;

function key() {
  return process.env.SECURITY_TRIPWIRE_KEY || process.env.JWT_SECRET || "nolsaf-tripwire-development-key";
}

export function normalizeTripwireValue(kind: TripwireKind, value: string) {
  const v = String(value ?? "").trim();
  return kind === "IDENTIFIER" ? v.toLowerCase() : v;
}

export function tripwireHash(kind: TripwireKind, value: string) {
  return crypto.createHmac("sha256", key()).update(`${kind}:${normalizeTripwireValue(kind, value)}`).digest("hex");
}

async function load() {
  const byHash = new Map<string, { id: number; kind: TripwireKind; label: string }>();
  try {
    const rows = await (prisma as any).securityTripwire.findMany({
      where: { active: true },
      select: { id: true, kind: true, valueHash: true, label: true },
    });
    for (const r of rows) byHash.set(r.valueHash, { id: r.id, kind: r.kind, label: r.label });
  } catch {
    // Table missing or DB down: no tripwires armed on this pass.
  }
  cache = { at: Date.now(), byHash };
}

function refreshSoon() {
  if ((cache && Date.now() - cache.at < CACHE_MS) || loading) return;
  loading = load().finally(() => {
    loading = null;
  });
}

/** Test helper and post-save refresh. */
export async function reloadTripwires() {
  await load();
}

export function tripwiresArmed(kind?: TripwireKind): boolean {
  refreshSoon();
  if (!cache) return false;
  if (!kind) return cache.byHash.size > 0;
  for (const t of cache.byHash.values()) if (t.kind === kind) return true;
  return false;
}

export type TripwireContext = { ip?: string | null; path?: string | null; userAgent?: string | null; where: string };

/** Synchronous lookup; reports a hit in the background. */
export function checkTripwire(kind: TripwireKind, value: string | null | undefined, ctx: TripwireContext): boolean {
  if (!value || !tripwiresArmed(kind)) return false;
  const hit = cache!.byHash.get(tripwireHash(kind, value));
  if (!hit || hit.kind !== kind) return false;
  void reportHit(hit, ctx);
  return true;
}

async function reportHit(hit: { id: number; kind: TripwireKind; label: string }, ctx: TripwireContext) {
  const ip = ctx.ip ? String(ctx.ip) : null;
  console.error(`[security] TRIPWIRE ${hit.kind} "${hit.label}" touched from ${ip ?? "unknown"} via ${ctx.where}`);
  try {
    await (prisma as any).securityTripwire.update({
      where: { id: hit.id },
      data: { hitCount: { increment: 1 }, lastHitAt: new Date() },
    });
  } catch {
    // counted in the incident anyway
  }
  const { thresholds } = await ruleConfig("R21");
  await openIncident({
    ruleKey: "R21",
    subjectType: "tripwire",
    subjectKey: `tw:${hit.id}`,
    subjectLabel: `${hit.kind.toLowerCase()} tripwire: ${hit.label}`,
    eventKeys: [`${Date.now()}:${ip ?? ""}`],
    summary: {
      kind: hit.kind,
      label: hit.label,
      ip,
      where: ctx.where,
      path: ctx.path ? String(ctx.path).slice(0, 120) : null,
      userAgent: ctx.userAgent ? String(ctx.userAgent).slice(0, 120) : null,
    },
    respond: ip
      ? async () => {
          const e = await blockIp(ip, thresholds.blockMinutes, `Tripwire ${hit.label}`, "rule:R21");
          return { action: "ip_blocked", target: e.target, until: new Date(e.until).toISOString() };
        }
      : undefined,
  });
}
