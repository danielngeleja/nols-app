// Audit chain worker (docs/SECURITY_CENTRE_SPEC.md, A4). Runs on the worker
// leader:
//   - every minute: links new SECURITY, FINANCIAL and COMPLIANCE audit rows
//     into their chains;
//   - once an hour: writes today's anchor if it is missing, or retries an
//     outside copy that failed;
//   - once a day after 02:00 East Africa Time: verifies every chain (R14).
// Idle until migration M2 is applied.
import { prisma } from "@nolsaf/prisma";
import { chainPending } from "../lib/security/auditChain.js";
import { eatDate, eatHour, writeDailyAnchor, writeHourlyS3Anchor } from "../lib/security/auditAnchor.js";
import { verifyAllChains } from "../lib/security/auditChainVerify.js";
import { beat } from "../lib/security/heartbeat.js";

const INTERVAL_MS = 60_000;
const ANCHOR_EVERY_MS = 60 * 60_000;
const VERIFY_AFTER_EAT_HOUR = 2;

let lastAnchorTry = 0;
let running = false;

/** True when no verification has run today (EAT) and it is past 02:00 EAT. */
async function verificationDue(now: Date): Promise<boolean> {
  if (eatHour(now) < VERIFY_AFTER_EAT_HOUR) return false;
  const head = await (prisma as any).auditChainHead.findUnique({ where: { chainClass: "SECURITY" }, select: { verifiedAt: true } });
  if (!head) return false;
  return !head.verifiedAt || eatDate(new Date(head.verifiedAt)) !== eatDate(now);
}

export async function auditChainTick(now = new Date()) {
  if (running) return;
  running = true;
  try {
    const chained = await chainPending(prisma, now);
    if (chained === null) return; // M2 not applied
    await beat("auditChain", now);
    if (now.getTime() - lastAnchorTry >= ANCHOR_EVERY_MS) {
      lastAnchorTry = now.getTime();
      await writeHourlyS3Anchor(prisma, now).catch((e) => console.error("[audit-chain] S3 anchor failed", e?.message || e));
      await writeDailyAnchor(prisma, now).catch((e) => console.error("[audit-chain] daily anchor failed", e?.message || e));
    }
    if (await verificationDue(now)) {
      const run = await verifyAllChains("nightly", { now });
      await beat("chainVerify", now);
      const broken = run?.results.filter((r) => r.break) ?? [];
      if (broken.length) console.error("[audit-chain] verification found a break", broken.map((b) => `${b.chain}@${b.break?.seq}`).join(", "));
    }
  } catch (err: any) {
    console.error("[audit-chain] tick failed", err?.message || err);
  } finally {
    running = false;
  }
}

let timer: NodeJS.Timeout | null = null;
export function startAuditChainWorker() {
  if (timer) return;
  timer = setInterval(() => void auditChainTick(), INTERVAL_MS);
  timer.unref?.();
  setTimeout(() => void auditChainTick(), 20_000).unref?.();
  console.log("[audit-chain] Started, interval: 60s");
}
