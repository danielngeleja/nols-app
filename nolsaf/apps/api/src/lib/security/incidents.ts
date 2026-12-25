// Security incidents (docs/SECURITY_CENTRE_SPEC.md, B1).
//
// openIncident() is the only writer. One incident stays open per rule and
// subject; later events add to it instead of opening another. Re-evaluating
// the same events never double counts: each event carries a key and only new
// keys raise eventCount.
//
// Writes never throw to the caller: detection must not break the request or
// worker that triggered it.
import crypto from "node:crypto";
import { prisma } from "@nolsaf/prisma";
import { RULES, ruleConfig, type RuleMode } from "./rules.js";
import { chooseSecurityStore } from "../securityStore.js";
import { auditRetentionFields } from "../auditRetention.js";

export type IncidentCandidate = {
  ruleKey: string;
  subjectType: string;
  subjectKey: string;
  subjectLabel?: string | null;
  /** Stable ids of the events behind this candidate (audit ids, hashes). */
  eventKeys?: string[];
  /** Audit row ids to show as evidence. */
  auditIds?: Array<string | number | bigint>;
  /** Source addresses seen. Kept across updates, unlike the summary. */
  ips?: string[];
  /** Latest summary, shown in the drawer. No secrets, no full identifiers. */
  summary?: Record<string, unknown>;
  /** Run only in ENFORCE, once per incident. Returns what was done. */
  respond?: () => Promise<Record<string, unknown> | null>;
  /** Skip if this rule and subject were written less than this long ago. */
  throttleMs?: number;
};

export type OpenResult = { ref: string; created: boolean; mode: RuleMode } | null;

const MAX_KEYS = 200;
const MAX_AUDIT_IDS = 50;
export const MAX_IPS = 50;
const throttleMem = new Map<string, number>();

export const newIncidentRef = () => `si_${crypto.randomBytes(9).toString("base64url")}`;

const openKeyOf = (c: { ruleKey: string; subjectType: string; subjectKey: string }) =>
  `${c.ruleKey}:${c.subjectType}:${c.subjectKey}`.slice(0, 191);

async function throttled(key: string, ms: number): Promise<boolean> {
  const store = chooseSecurityStore("incident-throttle");
  if (store.kind === "redis") {
    try {
      const ok = await store.redis.set(`sec:inc:throttle:${key}`, "1", "PX", ms, "NX");
      return ok !== "OK";
    } catch {
      // fall through to memory
    }
  }
  const now = Date.now();
  if ((throttleMem.get(key) ?? 0) > now) return true;
  throttleMem.set(key, now + ms);
  if (throttleMem.size > 5000) for (const [k, t] of throttleMem) if (t < now) throttleMem.delete(k);
  return false;
}

/** Test helper. */
export function __resetIncidentThrottle() {
  throttleMem.clear();
}

const union = <T>(a: T[], b: T[], cap: number) => [...new Set([...a, ...b])].slice(-cap);

export async function openIncident(c: IncidentCandidate): Promise<OpenResult> {
  const def = RULES[c.ruleKey];
  if (!def) return null;
  try {
    const { mode } = await ruleConfig(c.ruleKey);
    if (mode === "OFF") return null;
    const openKey = openKeyOf(c);
    if (c.throttleMs && (await throttled(openKey, c.throttleMs))) return null;

    const now = new Date();
    const keys = (c.eventKeys ?? []).map(String);
    const auditIds = (c.auditIds ?? []).map(String);
    const db = prisma as any;

    const existing = await db.securityIncident.findUnique({ where: { openKey } });
    if (existing) {
      const ev = (existing.evidence ?? {}) as { keys?: string[]; auditIds?: string[]; ips?: string[]; summary?: unknown };
      const known = new Set(ev.keys ?? []);
      const fresh = keys.filter((k) => !known.has(k));
      if (keys.length && !fresh.length) return { ref: existing.ref, created: false, mode };
      let autoResponse = existing.autoResponse;
      if (mode === "ENFORCE" && !autoResponse && c.respond) autoResponse = await runResponse(c);
      await db.securityIncident.update({
        where: { id: existing.id },
        data: {
          lastSeenAt: now,
          eventCount: existing.eventCount + (keys.length ? fresh.length : 1),
          evidence: {
            keys: union(ev.keys ?? [], fresh, MAX_KEYS),
            auditIds: union(ev.auditIds ?? [], auditIds, MAX_AUDIT_IDS),
            ips: union(ev.ips ?? [], c.ips ?? [], MAX_IPS),
            summary: c.summary ?? ev.summary ?? null,
          },
          ...(autoResponse !== existing.autoResponse ? { autoResponse } : {}),
        },
      });
      return { ref: existing.ref, created: false, mode };
    }

    const autoResponse = mode === "ENFORCE" && c.respond ? await runResponse(c) : null;
    const ref = newIncidentRef();
    try {
      await db.securityIncident.create({
        data: {
          ref,
          ruleKey: c.ruleKey,
          severity: def.severity,
          subjectType: c.subjectType.slice(0, 20),
          subjectKey: c.subjectKey.slice(0, 128),
          subjectLabel: c.subjectLabel ? String(c.subjectLabel).slice(0, 191) : null,
          status: "OPEN",
          openKey,
          firstSeenAt: now,
          lastSeenAt: now,
          eventCount: Math.max(1, keys.length),
          evidence: { keys: keys.slice(-MAX_KEYS), auditIds: auditIds.slice(-MAX_AUDIT_IDS), ips: (c.ips ?? []).slice(-MAX_IPS), summary: c.summary ?? null },
          autoResponse: autoResponse ?? undefined,
        },
      });
    } catch (err: any) {
      // Another instance opened it first: add to that one instead.
      if (err?.code === "P2002") return openIncident({ ...c, throttleMs: undefined, respond: undefined });
      throw err;
    }
    void alertNewIncident(ref, c.ruleKey);
    return { ref, created: true, mode };
  } catch (err: any) {
    console.error("[security] incident write failed", c.ruleKey, err?.message || err);
    return null;
  }
}

async function runResponse(c: IncidentCandidate) {
  try {
    const done = await c.respond!();
    return done ? { ...done, at: new Date().toISOString() } : null;
  } catch (err: any) {
    return { failed: String(err?.message || err).slice(0, 200), at: new Date().toISOString() };
  }
}

export function incidentHref(ref: string) {
  return `/admin/security?incident=${encodeURIComponent(ref)}`;
}

async function alertNewIncident(ref: string, ruleKey: string) {
  const def = RULES[ruleKey];
  if (!def || def.severity === "P3") return;
  try {
    const { notifyAdmins } = await import("../notifications.js");
    await notifyAdmins("security_incident", {
      ref,
      ruleKey,
      ruleTitle: def.title,
      severity: def.severity,
      href: incidentHref(ref),
    });
  } catch (err: any) {
    console.error("[security] incident alert failed", err?.message || err);
  }
  const to = String(process.env.SECURITY_ALERT_EMAIL || "").trim();
  if (def.severity !== "P1" || !to) return;
  try {
    // Reference only: no personal data or evidence leaves the system by email.
    const { sendMail, SECURITY_EMAIL_FROM } = await import("../mailer.js");
    const origin = String(process.env.WEB_ORIGIN || "https://www.nolsaf.com").replace(/\/$/, "");
    await sendMail(
      to,
      `NoLSAF security P1: ${def.title} (${ref})`,
      `<p>A P1 security incident opened: <strong>${def.title}</strong>.</p><p>Reference ${ref}. Open the Security Centre to see the evidence:</p><p><a href="${origin}${incidentHref(ref)}">${origin}${incidentHref(ref)}</a></p>`,
      undefined,
      { bypassEligibilityCheck: true, from: SECURITY_EMAIL_FROM },
    );
  } catch (err: any) {
    console.error("[security] P1 email failed", err?.message || err);
  }
}

const incidentActions = {
  ACKNOWLEDGE: { action: "SECURITY_INCIDENT_ACKNOWLEDGED" },
  NOTE: { action: "SECURITY_INCIDENT_NOTE" },
  ESCALATE: { action: "SECURITY_INCIDENT_ESCALATED" },
  RESOLVED: { action: "SECURITY_INCIDENT_RESOLVED" },
  FALSE_POSITIVE: { action: "SECURITY_INCIDENT_RESOLVED" },
} as const;
export type IncidentTransition = keyof typeof incidentActions;

/** Changes status and writes the audit row in one transaction. */
export async function transitionIncident(
  ref: string,
  to: IncidentTransition,
  actor: { id: number; role: string; ip?: string | null; ua?: string | null },
  note: string,
): Promise<{ ok: true; status: string } | { ok: false; code: number; error: string }> {
  const db = prisma as any;
  const incident = await db.securityIncident.findUnique({ where: { ref } });
  if (!incident) return { ok: false, code: 404, error: "Incident not found" };
  const closed = incident.status === "RESOLVED" || incident.status === "FALSE_POSITIVE";
  if (closed) return { ok: false, code: 409, error: "Incident is already closed" };
  if (to === "ACKNOWLEDGE" && incident.status === "ACKNOWLEDGED") return { ok: false, code: 409, error: "Already acknowledged" };
  const review = to === "ESCALATE" || to === "NOTE";
  if (review && incident.ruleKey !== "R9") return { ok: false, code: 400, error: "Only callback incidents support investigation updates." };
  const now = new Date();
  const data = to === "ACKNOWLEDGE" || review
    ? { status: "ACKNOWLEDGED", note, ...(incident.status === "OPEN" ? { acknowledgedById: actor.id, acknowledgedAt: now } : {}) }
    : { status: to, resolution: to, resolvedById: actor.id, resolvedAt: now, openKey: null, note };
  const { action } = incidentActions[to];
  const saved = await db.$transaction([
    db.securityIncident.update({ where: { id: incident.id, status: incident.status, updatedAt: incident.updatedAt }, data }),
    db.auditLog.create({
      data: {
        actorId: actor.id,
        actorRole: actor.role,
        action,
        entity: `security_incident:${ref}`,
        entityId: incident.id,
        ip: actor.ip ?? null,
        ua: actor.ua ? String(actor.ua).slice(0, 255) : null,
        beforeJson: { status: incident.status },
        afterJson: { status: data.status, ruleKey: incident.ruleKey, note: note.slice(0, 500) },
        createdAt: now,
        ...auditRetentionFields(action, "security_incident", now),
      },
    }),
  ]).catch((error: { code?: string }) => {
    if (error?.code === "P2025") return null;
    throw error;
  });
  if (!saved) return { ok: false, code: 409, error: "Incident changed. Refresh the incident before recording your decision." };
  return { ok: true, status: data.status };
}
