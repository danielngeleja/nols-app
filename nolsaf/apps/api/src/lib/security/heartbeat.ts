// Watchman heartbeats (docs/SECURITY_CENTRE_SPEC.md, section 9A). Each always-on
// guard stamps the time it last ran into Redis; the Posture page reads them so an
// admin can see the watchmen are alive. A guard that silently stopped running is
// itself a gap, so a stale or missing heartbeat is the signal that matters.
import { getRedis } from "../redis.js";

export type Watchman =
  | "auditChain" // links new rows into the hash chains (every minute)
  | "auditAnchor" // writes the outside S3 anchor (hourly)
  | "chainVerify" // verifies every chain end to end (nightly)
  | "ruleReconcile" // checks live rule modes against the approved ones (every ~5 min)
  | "envFingerprint"; // compares the sensitive environment to its baseline (every ~2 min)

const PREFIX = "security:heartbeat:";
const TTL_SECONDS = 14 * 86_400; // keep a fortnight, long enough to outlast any gap

/** Record that a watchman just finished a real pass. Best-effort: never throws. */
export async function beat(name: Watchman, at: Date = new Date()): Promise<void> {
  try {
    const redis = getRedis();
    if (!redis || redis.status !== "ready") return;
    await redis.set(PREFIX + name, at.toISOString(), "EX", TTL_SECONDS);
  } catch {
    /* a missed heartbeat only costs one stale tile, never a failed pass */
  }
}

/** Last-run time of each named watchman, or null where it has not run yet. */
export async function readBeats(names: Watchman[]): Promise<Record<string, string | null>> {
  const out: Record<string, string | null> = {};
  for (const n of names) out[n] = null;
  try {
    const redis = getRedis();
    if (!redis || redis.status !== "ready") return out;
    const vals = await redis.mget(...names.map((n) => PREFIX + n));
    names.forEach((n, i) => {
      out[n] = (vals[i] as string | null) ?? null;
    });
  } catch {
    /* leave every entry null: the UI reads that as "waiting" */
  }
  return out;
}
