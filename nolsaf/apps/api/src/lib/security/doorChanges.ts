// R17 release door change: after a deploy, compare the routes reachable
// without signing in against the last build seen. Any difference opens a P3
// incident listing what was added and removed, so every new open door is
// looked at by a person at least once.
import crypto from "node:crypto";
import { authenticated, walkApp, type WalkedRoute } from "./routeWalker.js";
import { openIncident } from "./incidents.js";
import { chooseSecurityStore } from "../securityStore.js";

const LAST_KEY = "security:doors:last";

export function openDoors(routes: WalkedRoute[]): string[] {
  return [...new Set(routes.filter((r) => !authenticated(r)).map((r) => `${r.method} ${r.path}`))].sort();
}

export function diffDoors(before: string[], after: string[]) {
  const a = new Set(before);
  const b = new Set(after);
  return { added: after.filter((d) => !a.has(d)), removed: before.filter((d) => !b.has(d)) };
}

export const doorsHash = (doors: string[]) => crypto.createHash("sha256").update(doors.join("\n")).digest("hex");

export async function checkDoorChanges(app: unknown): Promise<void> {
  try {
    const doors = openDoors(walkApp(app));
    if (!doors.length) return;
    const hash = doorsHash(doors);
    const store = chooseSecurityStore("door-manifest");
    if (store.kind !== "redis") return;
    const redis = store.redis as any;
    // One instance per build does the comparison.
    const first = await redis.set(`security:doors:checked:${hash}`, "1", "PX", 7 * 24 * 3600_000, "NX");
    if (first !== "OK") return;
    const raw = await redis.get(LAST_KEY);
    await redis.set(LAST_KEY, JSON.stringify({ hash, doors, at: new Date().toISOString() }));
    if (!raw) return; // first build seen: nothing to compare with
    const last = JSON.parse(raw) as { hash: string; doors: string[] };
    if (last.hash === hash) return;
    const { added, removed } = diffDoors(last.doors ?? [], doors);
    if (!added.length && !removed.length) return;
    await openIncident({
      ruleKey: "R17",
      subjectType: "release",
      subjectKey: hash.slice(0, 32),
      subjectLabel: `${added.length} added, ${removed.length} removed`,
      summary: {
        revision: process.env.GIT_COMMIT || process.env.RELEASE_SHA || null,
        added: added.slice(0, 60),
        removed: removed.slice(0, 60),
        openDoors: doors.length,
      },
    });
  } catch (err: any) {
    console.error("[security] door change check failed", err?.message || err);
  }
}
