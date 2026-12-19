// Security rules worker (docs/SECURITY_CENTRE_SPEC.md, B2). Runs on the
// worker leader every minute:
//   - reads new AuditLog rows for watched actions (cursor kept in Redis) and
//     runs the audit rules over them;
//   - checks config drift across instances (R13);
//   - once an hour, checks dormant admin accounts (R15).
// Inline rules (R1, R2, R8, R9, R10, R16, R21) run on the request path, and
// R17 runs once per build at boot.
import { prisma } from "@nolsaf/prisma";
import { getRedis } from "../lib/redis.js";
import { privilegedIds } from "../lib/privilegedPolicy.js";
import { openIncident, type IncidentCandidate } from "../lib/security/incidents.js";
import { RULES, ruleConfig } from "../lib/security/rules.js";
import { approvedModesFromAudit, reconcileRuleModes } from "../lib/security/ruleConfigReconcile.js";
import { buildEnvFingerprint, diffFingerprint } from "../lib/security/envFingerprint.js";
import { readReleaseWindow } from "../lib/security/externalIngest.js";
import { beat } from "../lib/security/heartbeat.js";
import { auditRetentionFields } from "../lib/auditRetention.js";
import { readFleetPosture } from "../lib/security/posture.js";
import { holdPayouts } from "../lib/security/accountControls.js";
import {
  SIGN_INS,
  WATCHED_ACTIONS,
  ruleConfigDrift,
  ruleDormantPrivileged,
  ruleExportSpike,
  ruleImpersonation,
  ruleNewDestinationCashout,
  rulePrivilegedChange,
  rulePrivilegedSignIn,
  ruleSessionMoved,
  ruleStoreFallback,
  ruleTakeoverChain,
  type AuditRow,
  type RuleDb,
} from "../lib/security/auditRules.js";

const INTERVAL_MS = 60_000;
const BATCH = 1000;
const MAX_BATCHES_PER_TICK = 5;
const CURSOR_KEY = "security:rules:cursor";
const DRIFT_KEY = "security:rules:drift-since";
const DORMANT_KEY = "security:rules:dormant-checked";
const RULECONFIG_KEY = "security:rules:config-checked";
const ENVFP_KEY = "security:rules:envfp-checked";

const SELECT = { id: true, actorId: true, actorRole: true, action: true, entity: true, entityId: true, ip: true, ua: true, afterJson: true, createdAt: true } as const;

export const prismaRuleDb: RuleDb = {
  async rowsForUser(userId, actions, since, until) {
    return (await prisma.auditLog.findMany({
      where: { action: { in: actions }, createdAt: { gte: since, lt: until }, OR: [{ entity: `user:${userId}` }, { actorId: userId }] },
      select: SELECT,
      orderBy: { id: "asc" },
      take: 200,
    })) as AuditRow[];
  },
  async rowsByActor(actorId, actions, since, until) {
    return (await prisma.auditLog.findMany({
      where: { action: { in: actions }, actorId, createdAt: { gte: since, lt: until } },
      select: SELECT,
      orderBy: { id: "asc" },
      take: 500,
    })) as AuditRow[];
  },
  async watchedAdminIds() {
    let ids: number[] = [];
    try {
      ids = privilegedIds();
    } catch {
      ids = [];
    }
    if (ids.length) return ids;
    const admins = await prisma.user.findMany({ where: { role: "ADMIN", isDisabled: false } as any, select: { id: true }, take: 200 });
    return admins.map((a) => a.id);
  },
  async lastSignIns(adminIds) {
    const out = new Map<number, Date | null>();
    for (const id of adminIds) {
      const rows = await prisma.auditLog.findMany({
        where: { actorId: id, action: { in: SIGN_INS } },
        orderBy: { id: "desc" },
        select: { createdAt: true, afterJson: true },
        take: 20,
      });
      const ok = rows.find((r) => (r.afterJson as any)?.success !== false);
      out.set(id, ok?.createdAt ?? null);
    }
    return out;
  },
  async recentlyClosed(ruleKey, subjectKey, days) {
    const found = await (prisma as any).securityIncident.findFirst({
      where: { ruleKey, subjectKey, status: { in: ["RESOLVED", "FALSE_POSITIVE"] }, resolvedAt: { gte: new Date(Date.now() - days * 86_400_000) } },
      select: { id: true },
    });
    return Boolean(found);
  },
};

/** R3 and R4 in ENFORCE: hold the account's payouts with the existing controls. */
function withPayoutHold(candidates: IncidentCandidate[], reason: string): IncidentCandidate[] {
  return candidates.map((c) => {
    const userId = Number(String(c.subjectKey).split(":")[1]);
    if (c.subjectType !== "user" || !Number.isSafeInteger(userId) || userId <= 0) return c;
    return {
      ...c,
      respond: async () => {
        const done = await holdPayouts(userId, reason, null);
        return { action: "payouts_held", target: `user:${userId}`, owner: done.owner, sales: done.sales };
      },
    };
  });
}

async function openAll(candidates: IncidentCandidate[]) {
  for (const c of candidates) await openIncident(c);
}

/** Runs every audit rule over one batch of rows. Exported for tests. */
export async function evaluateAuditRows(rows: AuditRow[], db: RuleDb = prismaRuleDb) {
  if (!rows.length) return;
  const [r3, r4, r5, r6, r7, r11, r12, r22] = await Promise.all(["R3", "R4", "R5", "R6", "R7", "R11", "R12", "R22"].map((k) => ruleConfig(k)));
  const run = async (cfg: { mode: string }, fn: () => Promise<IncidentCandidate[]> | IncidentCandidate[]) => {
    if (cfg.mode === "OFF") return;
    try {
      await openAll(await fn());
    } catch (err: any) {
      console.error("[security-rules] rule failed", err?.message || err);
    }
  };
  await run(r3, async () => withPayoutHold(await ruleTakeoverChain(rows, db, r3.thresholds), "Takeover chain (security rule R3)"));
  await run(r4, async () => withPayoutHold(await ruleNewDestinationCashout(rows, db, r4.thresholds), "New destination cash-out (security rule R4)"));
  await run(r5, () => rulePrivilegedSignIn(rows, db, r5.thresholds));
  await run(r6, () => rulePrivilegedChange(rows, db));
  await run(r7, () => ruleImpersonation(rows));
  await run(r11, () => ruleExportSpike(rows, db, r11.thresholds));
  await run(r12, () => ruleStoreFallback(rows));
  await run(r22, () => ruleSessionMoved(rows));
}

async function auditPass(redis: any) {
  let cursorRaw = await redis.get(CURSOR_KEY);
  if (!cursorRaw) {
    // First run: start from now, never replay history into incidents.
    const latest = await prisma.auditLog.findFirst({ orderBy: { id: "desc" }, select: { id: true } });
    await redis.set(CURSOR_KEY, String(latest?.id ?? 0));
    return;
  }
  for (let i = 0; i < MAX_BATCHES_PER_TICK; i++) {
    const rows = (await prisma.auditLog.findMany({
      where: { id: { gt: BigInt(cursorRaw) }, action: { in: WATCHED_ACTIONS } },
      select: SELECT,
      orderBy: { id: "asc" },
      take: BATCH,
    })) as AuditRow[];
    if (!rows.length) return;
    await evaluateAuditRows(rows);
    cursorRaw = String(rows[rows.length - 1].id);
    await redis.set(CURSOR_KEY, cursorRaw);
    if (rows.length < BATCH) return;
  }
}

async function driftPass(redis: any) {
  const r13 = await ruleConfig("R13");
  if (r13.mode === "OFF") return;
  const fleet = await readFleetPosture();
  if (!fleet.drift) {
    await redis.del(DRIFT_KEY);
    return;
  }
  await redis.set(DRIFT_KEY, String(Date.now()), "NX");
  const since = Number(await redis.get(DRIFT_KEY)) || Date.now();
  const candidate = ruleConfigDrift(fleet as any, since, r13.thresholds);
  if (candidate) await openIncident(candidate);
}

/**
 * Every ~5 minutes: compare each rule's stored mode against the mode its last
 * approved change set in the audit log. A stored mode weaker than approved is
 * detection switched off outside the app (red-team attack 3). R23 is always-on,
 * so this watchdog cannot be disabled the same way.
 */
async function ruleConfigPass(redis: any) {
  const first = await redis.set(RULECONFIG_KEY, "1", "EX", 300, "NX");
  if (first !== "OK") return;
  const r23 = await ruleConfig("R23");
  if (r23.mode === "OFF") return; // always-on, so never OFF; guard kept for safety
  await beat("ruleReconcile");

  const live = new Map<string, string>();
  for (const row of await prisma.securityRuleConfig.findMany({ select: { ruleKey: true, mode: true } })) {
    live.set(row.ruleKey, row.mode);
  }
  const auditRows = await prisma.auditLog.findMany({
    where: { action: "SECURITY_RULE_CHANGED" },
    orderBy: { id: "desc" },
    select: { entity: true, afterJson: true },
    take: 3000,
  });
  const approved = approvedModesFromAudit(auditRows as any);

  for (const mm of reconcileRuleModes(Object.keys(RULES), live, approved)) {
    await openIncident({
      ruleKey: "R23",
      subjectType: "rule",
      subjectKey: `security_rule:${mm.ruleKey}`,
      subjectLabel: `${RULES[mm.ruleKey]?.title ?? mm.ruleKey} (${mm.ruleKey})`,
      eventKeys: [`${mm.ruleKey}:${mm.live}<${mm.approved}`],
      summary: {
        rule: mm.ruleKey,
        storedMode: mm.live,
        approvedMode: mm.approved,
        note: "Stored mode is weaker than the last change approved in the app; set outside the audit trail.",
      },
    });
  }
}

/**
 * Every ~2 minutes: fingerprint the sensitive environment and compare it to the
 * last fingerprint in the audit log. A changed value outside a release window
 * opens R20 (host env tampering, red-team attack 4). The fingerprint carries no
 * secret values, only short salted tags.
 */
async function envFingerprintPass(redis: any) {
  const first = await redis.set(ENVFP_KEY, "1", "EX", 120, "NX");
  if (first !== "OK") return;
  const r20 = await ruleConfig("R20");
  if (r20.mode === "OFF") return;
  await beat("envFingerprint");

  const current = buildEnvFingerprint();
  const last = await prisma.auditLog.findFirst({
    where: { action: "SECURITY_ENV_FINGERPRINT" },
    orderBy: { id: "desc" },
    select: { afterJson: true },
  });
  const prev = (last?.afterJson as any)?.fingerprint as Record<string, string> | undefined;
  if (!prev) {
    // First run: record the baseline, raise nothing.
    await writeEnvFingerprint(current, [], false);
    return;
  }
  const changed = diffFingerprint(prev, current);
  if (!changed.length) return;

  const released = Boolean(await readReleaseWindow());
  await writeEnvFingerprint(current, changed, released);
  if (!released) {
    await openIncident({
      ruleKey: "R20",
      subjectType: "instance",
      subjectKey: "env:host",
      subjectLabel: "host environment",
      eventKeys: changed.map((name) => `${name}:${current[name]}`),
      summary: { changed, note: "A sensitive environment value changed outside a release window." },
    });
  }
}

async function writeEnvFingerprint(fingerprint: Record<string, string>, changed: string[], released: boolean) {
  await prisma.auditLog.create({
    data: {
      actorId: null,
      actorRole: "SYSTEM",
      action: "SECURITY_ENV_FINGERPRINT",
      entity: "env:host",
      entityId: null,
      afterJson: { fingerprint, changed: changed.length ? changed : undefined, released: released || undefined },
      ...auditRetentionFields("SECURITY_ENV_FINGERPRINT", "env:host"),
    },
  }).catch(() => undefined);
}

async function dormantPass(redis: any) {
  const first = await redis.set(DORMANT_KEY, "1", "EX", 3600, "NX");
  if (first !== "OK") return;
  const r15 = await ruleConfig("R15");
  if (r15.mode === "OFF") return;
  await openAll(await ruleDormantPrivileged(prismaRuleDb, r15.thresholds));
}

let running = false;
async function tick() {
  if (running) return;
  running = true;
  try {
    const redis = getRedis();
    if (!redis || redis.status !== "ready") return;
    await auditPass(redis).catch((e) => console.error("[security-rules] audit pass failed", e?.message || e));
    await driftPass(redis).catch((e) => console.error("[security-rules] drift pass failed", e?.message || e));
    await dormantPass(redis).catch((e) => console.error("[security-rules] dormant pass failed", e?.message || e));
    await ruleConfigPass(redis).catch((e) => console.error("[security-rules] rule-config pass failed", e?.message || e));
    await envFingerprintPass(redis).catch((e) => console.error("[security-rules] env fingerprint pass failed", e?.message || e));
  } finally {
    running = false;
  }
}

let timer: NodeJS.Timeout | null = null;
export function startSecurityRulesWorker() {
  if (timer) return;
  timer = setInterval(() => void tick(), INTERVAL_MS);
  timer.unref?.();
  setTimeout(() => void tick(), 10_000).unref?.();
}

export function stopSecurityRulesWorker() {
  if (timer) clearInterval(timer);
  timer = null;
}
