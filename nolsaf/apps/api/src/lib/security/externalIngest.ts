// Records one external door event (docs/SECURITY_CENTRE_SPEC.md, A9):
// idempotent audit row, then the matching rule. Also holds the release
// window, during which a planned database snapshot (the release runbook
// takes one) is recorded without opening R19. Sharing a snapshot is never
// covered by a window.
import { prisma } from "@nolsaf/prisma";
import { getRedis } from "../redis.js";
import { retentionFields } from "../auditRetention.js";
import { openIncident } from "./incidents.js";
import type { FeedEvent } from "./externalFeed.js";

const SEEN_TTL_S = 7 * 86_400;
const RELEASE_KEY = "security:release-window";
export const MAX_RELEASE_WINDOW_HOURS = 6;

export type ReleaseWindow = { until: string; byId: number; reason: string } | null;

export async function readReleaseWindow(): Promise<ReleaseWindow> {
  const redis = getRedis();
  if (!redis || redis.status !== "ready") return null;
  try {
    const raw = await redis.get(RELEASE_KEY);
    if (!raw) return null;
    const w = JSON.parse(raw);
    return new Date(w.until).getTime() > Date.now() ? w : null;
  } catch {
    return null;
  }
}

/** Opens (or replaces) the window. Throws when Redis is not ready: no silent per-server state. */
export async function openReleaseWindow(hours: number, byId: number, reason: string): Promise<ReleaseWindow> {
  const redis = getRedis();
  if (!redis || redis.status !== "ready") throw new Error("redis_unavailable");
  const h = Math.min(MAX_RELEASE_WINDOW_HOURS, Math.max(1, Math.floor(hours)));
  const w = { until: new Date(Date.now() + h * 3_600_000).toISOString(), byId, reason };
  await redis.set(RELEASE_KEY, JSON.stringify(w), "EX", h * 3600);
  return w;
}

export async function closeReleaseWindow(): Promise<void> {
  const redis = getRedis();
  if (!redis || redis.status !== "ready") throw new Error("redis_unavailable");
  await redis.del(RELEASE_KEY);
}

const seenMem = new Map<string, number>();
async function firstTime(key: string): Promise<boolean> {
  const redis = getRedis();
  if (redis && redis.status === "ready") {
    try {
      return (await redis.set(`security:feed:seen:${key}`, "1", "EX", SEEN_TTL_S, "NX")) === "OK";
    } catch {
      // fall through
    }
  }
  const now = Date.now();
  if ((seenMem.get(key) ?? 0) > now) return false;
  seenMem.set(key, now + SEEN_TTL_S * 1000);
  if (seenMem.size > 5000) for (const [k, t] of seenMem) if (t < now) seenMem.delete(k);
  return true;
}

/** Test helper. */
export function __resetFeedSeen() {
  seenMem.clear();
}

export type IngestResult = { recorded: boolean; duplicate?: boolean; incident?: string | null; coveredByReleaseWindow?: boolean };

export async function ingestExternalEvent(ev: FeedEvent, client: any = prisma): Promise<IngestResult> {
  if (!(await firstTime(ev.eventKey))) return { recorded: false, duplicate: true };
  const window = ev.rule === "R19" && ev.releaseWindowApplies ? await readReleaseWindow() : null;
  const summary = { ...ev.summary, eventKey: ev.eventKey, releaseWindow: window ? window.until : undefined };
  const row = await client.auditLog.create({
    data: {
      actorId: null,
      actorRole: "EXTERNAL",
      action: ev.action,
      entity: ev.entity.slice(0, 200),
      entityId: null,
      beforeJson: null,
      afterJson: summary,
      ip: ev.ip,
      ua: ev.ua,
      // Always chained, whatever the action name looks like.
      ...retentionFields("SECURITY"),
    },
    select: { id: true },
  });
  if (!ev.rule || window) return { recorded: true, incident: null, coveredByReleaseWindow: Boolean(window) };
  const opened = await openIncident({
    ruleKey: ev.rule,
    subjectType: "external",
    subjectKey: ev.subjectKey,
    subjectLabel: ev.subjectLabel,
    eventKeys: [ev.eventKey],
    auditIds: [row.id],
    summary,
  });
  return { recorded: true, incident: opened?.ref ?? null };
}
