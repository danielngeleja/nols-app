// Audit chain verification run (docs/SECURITY_CENTRE_SPEC.md, A4 and R14).
// Runs nightly on the worker leader and on demand from the Security Centre.
// A break opens a P1 incident naming the chain and the first bad row.
import { prisma } from "@nolsaf/prisma";
import { CHAIN_CLASSES, isMissingChainSchema, prismaChainStore, verifyChain, type ChainStore, type VerifyResult } from "./auditChain.js";
import { ANCHOR_STALE_MS, anchorConfig, anchorLabel, anchorPointFor, latestS3Anchor, type AnchorPayload } from "./auditAnchor.js";
import { openIncident } from "./incidents.js";
import { auditRetentionFields } from "../auditRetention.js";
import { getRedis } from "../redis.js";

export type VerifyRun = {
  at: string;
  trigger: "nightly" | "manual";
  anchor: { date: string; source: "s3" } | null;
  anchorError: string | null;
  results: VerifyResult[];
};

let running = false;

/** Verifies every chain once. null: M2 not applied, or a run is already going. */
export async function verifyAllChains(
  trigger: VerifyRun["trigger"],
  opts: { client?: any; store?: ChainStore; now?: Date; actorId?: number | null } = {},
): Promise<VerifyRun | null> {
  const client = opts.client ?? prisma;
  const store = opts.store ?? prismaChainStore(client);
  const now = opts.now ?? new Date();
  if (running) return null;
  const redis = getRedis();
  const lockKey = "security:audit-chain:verify";
  let locked = false;
  if (redis && redis.status === "ready") {
    locked = (await redis.set(lockKey, "1", "EX", 900, "NX").catch(() => null)) === "OK";
    if (!locked) return null;
  }
  running = true;
  try {
    let anchor: (AnchorPayload & { digest: string }) | null = null;
    let anchorError: string | null = null;
    try {
      anchor = await latestS3Anchor(now);
      // Stopping the anchoring is how a forger would blind this check.
      if (anchorConfig().bucket) {
        if (!anchor) anchorError = "No outside anchor in S3 for the last 7 days";
        else if (now.getTime() - Date.parse(anchor.at) > ANCHOR_STALE_MS) anchorError = `The outside anchor has not been written since ${anchorLabel(anchor)}`;
      }
    } catch (err: any) {
      // A digest that does not match its own object is tampering, not an outage.
      const msg = String(err?.message || "");
      anchorError = /does not match its own digest/.test(msg)
        ? msg.slice(0, 160)
        : `Could not read the S3 anchor: ${String(err?.name || msg || err).slice(0, 120)}`;
    }

    const results: VerifyResult[] = [];
    for (const cls of CHAIN_CLASSES) {
      const result = await verifyChain(store, cls, now, anchorPointFor(anchor, cls));
      results.push(result);
      await client.auditChainHead.update({
        where: { chainClass: cls },
        data: {
          verifiedAt: now,
          verifiedSeq: BigInt(result.verifiedSeq),
          brokenSeq: result.break?.seq ? BigInt(result.break.seq) : null,
          brokenReason: result.break ? result.break.reason.slice(0, 200) : null,
        },
      }).catch(() => undefined);
      if (result.break) {
        await openIncident({
          ruleKey: "R14",
          subjectType: "chain",
          subjectKey: `audit:${cls}`,
          subjectLabel: `${cls.toLowerCase()} audit chain`,
          eventKeys: [`${cls}:${result.break.seq ?? "-"}:${result.break.reason}`],
          summary: { chain: cls, firstBadRow: result.break.seq, reason: result.break.reason, rowsChecked: result.checked },
        });
      }
    }
    if (anchorError && !anchorError.startsWith("Could not read")) {
      await openIncident({
        ruleKey: "R14",
        subjectType: "chain",
        subjectKey: "audit:anchor",
        subjectLabel: "audit anchors",
        eventKeys: [anchorError],
        summary: { reason: anchorError },
      });
    }

    const run: VerifyRun = { at: now.toISOString(), trigger, anchor: anchor ? { date: anchorLabel(anchor), source: "s3" } : null, anchorError, results };
    await client.auditLog.create({
      data: {
        actorId: opts.actorId ?? null,
        actorRole: opts.actorId ? "ADMIN" : "SYSTEM",
        action: "AUDIT_CHAIN_VERIFIED",
        entity: "AUDIT_CHAIN",
        entityId: null,
        afterJson: {
          trigger,
          anchor: run.anchor?.date ?? null,
          anchorError,
          results: results.map((r) => ({ chain: r.chain, rows: r.checked, head: r.headSeq, ok: !r.break, firstBadRow: r.break?.seq ?? null })),
        },
        ...auditRetentionFields("SECURITY_AUDIT_CHAIN"),
      },
    }).catch(() => undefined);
    return run;
  } catch (err) {
    if (isMissingChainSchema(err)) return null;
    throw err;
  } finally {
    running = false;
    if (locked) await redis!.del(lockKey).catch(() => undefined);
  }
}
