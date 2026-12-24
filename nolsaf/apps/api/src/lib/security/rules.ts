// Detection rules (docs/SECURITY_CENTRE_SPEC.md, B2).
//
// Every rule has a mode:
//   OFF      does nothing
//   OBSERVE  opens incidents, takes no automatic action (the default)
//   ENFORCE  opens incidents and runs the rule's automatic response
// Only rules with a built automatic response can be set to ENFORCE.
// Modes and thresholds live in security_rule_config; no row means defaults.
import { prisma } from "@nolsaf/prisma";

export type RuleMode = "OFF" | "OBSERVE" | "ENFORCE";
export type Severity = "P1" | "P2" | "P3";

export type RuleDef = {
  key: string;
  title: string;
  severity: Severity;
  /** What it watches, in one line, for the rules screen. */
  watches: string;
  /** What ENFORCE does. null: no automatic response is built, ENFORCE is refused. */
  enforce: string | null;
  defaults: Record<string, number>;
  /** Rules that may never be switched off. */
  alwaysOn?: boolean;
};

const rule = (key: string, title: string, severity: Severity, watches: string, enforce: string | null, defaults: Record<string, number> = {}, alwaysOn = false): RuleDef => ({
  key, title, severity, watches, enforce, defaults, alwaysOn,
});

export const RULES: Record<string, RuleDef> = {
  R1: rule("R1", "Credential stuffing", "P2",
    "One IP fails sign-in on many different accounts",
    "Block the IP for blockMinutes",
    { accounts: 10, windowMinutes: 10, blockMinutes: 60 }),
  R2: rule("R2", "Account targeted", "P2",
    "One account fails sign-in from many different IPs",
    "Require a one-time code or passkey to sign in for stepUpHours (a password alone is refused)",
    { ips: 5, windowMinutes: 30, stepUpHours: 24 }),
  R3: rule("R3", "Takeover chain", "P1",
    "Password, contact or 2FA change, then a payout destination change or withdrawal on the same account",
    "Hold the account's owner payouts and sales withdrawals until a finance admin releases them",
    { windowHours: 72 }),
  R4: rule("R4", "New destination cash-out", "P2",
    "An automatic withdrawal soon after the payout destination was set or changed",
    "Hold the account's payouts, which takes it out of the automatic lane until released",
    { windowHours: 24 }),
  R5: rule("R5", "Privileged sign-in anomaly", "P2",
    "An admin signs in from a new IP and device, or at night (EAT)",
    null,
    { dayStartHour: 6, dayEndHour: 23 }),
  R6: rule("R6", "Privileged change", "P2",
    "Any change to an admin's passkeys, email, password, 2FA, role or recovery",
    null),
  R7: rule("R7", "Impersonation", "P3",
    "Any impersonation session start",
    null),
  R8: rule("R8", "Admin probing", "P2",
    "One signed-in user or IP keeps getting refused by admin routes",
    "Revoke the user's sessions",
    { denials: 20, windowMinutes: 10 }),
  R9: rule("R9", "Callback review", "P1",
    "Repeated callback failures or flagged payment discrepancies. A failed check alone does not establish fraud",
    null,
    { failures: 3, windowMinutes: 10 }),
  R10: rule("R10", "OTP pumping", "P2",
    "Sign-in code SMS to one country prefix or from one IP above normal",
    "Pause SMS codes for that prefix or IP for pauseMinutes (email codes still work)",
    { perIp: 10, perForeignPrefix: 20, perHomePrefix: 500, windowMinutes: 60, pauseMinutes: 60 }),
  R11: rule("R11", "Export spike", "P2",
    "One admin runs many exports or report prints",
    null,
    { exports: 20, windowMinutes: 60 }),
  R12: rule("R12", "Security store fallback", "P2",
    "Security state fell back to one server's memory in production",
    null),
  R13: rule("R13", "Config drift", "P1",
    "Live API instances run different security settings",
    null,
    { minutes: 5 }),
  R14: rule("R14", "Audit chain break", "P1",
    "A recorded audit row was changed, removed or added outside the chain",
    null,
    {},
    true),
  R15: rule("R15", "Dormant privileged account", "P3",
    "An admin account that has not signed in for a long time",
    null,
    { days: 45 }),
  R16: rule("R16", "Signed link abuse", "P2",
    "One link token used from many IPs, or many invalid link tokens from one IP",
    "Block the IP sending invalid tokens for blockMinutes",
    { ipsPerToken: 5, tokenWindowMinutes: 60, invalidPerIp: 20, invalidWindowMinutes: 10, blockMinutes: 60 }),
  R17: rule("R17", "Release door change", "P3",
    "A release added or removed routes that need no sign-in",
    null),
  R18: rule("R18", "Cloud control change", "P1",
    "AWS root or console sign-in, IAM change, port 22 or 3306 opened to the world, logging switched off, or a GitHub access change",
    null),
  R19: rule("R19", "Data copy", "P1",
    "A database snapshot or export created outside a release window, or shared with anyone",
    null),
  R20: rule("R20", "Env change", "P2",
    "Environment variables changed on the live API",
    null),
  R21: rule("R21", "Tripwire", "P1",
    "Any touch of a decoy (account, secret or link)",
    "Block the IP for blockMinutes",
    { blockMinutes: 1440 },
    true),
  R22: rule("R22", "Session moved", "P2",
    "A live admin or owner session is used from a new network and a new device",
    null),
  R23: rule("R23", "Rule disabled off-app", "P1",
    "A detection rule's stored mode is weaker than the last change approved in the app",
    null,
    {},
    true),
  R24: rule("R24", "Suspicious account", "P2",
    "An account with a throwaway email or a phone number that cannot exist starts a booking or payment",
    null),
  R25: rule("R25", "Checkout abuse", "P2",
    "One account keeps starting payments without completing any, or one IP starts far more than normal",
    null,
    { perAccount: 8, perIp: 30, windowMinutes: 60 }),
};

export type RuleConfig = { mode: RuleMode; thresholds: Record<string, number> };

const CACHE_MS = 30_000;
let cache: { at: number; rows: Map<string, { mode: string; thresholds: unknown }> } | null = null;

/** Test helper and post-save refresh. */
export function invalidateRuleConfigCache() {
  cache = null;
}

async function loadRows() {
  if (cache && Date.now() - cache.at < CACHE_MS) return cache.rows;
  const rows = new Map<string, { mode: string; thresholds: unknown }>();
  try {
    const found = await (prisma as any).securityRuleConfig.findMany();
    for (const r of found) rows.set(r.ruleKey, { mode: r.mode, thresholds: r.thresholds });
  } catch {
    // Table missing (migration not applied yet) or DB down: defaults apply.
  }
  cache = { at: Date.now(), rows };
  return rows;
}

export function mergeThresholds(def: RuleDef, stored: unknown): Record<string, number> {
  const out = { ...def.defaults };
  if (stored && typeof stored === "object") {
    for (const [k, v] of Object.entries(stored as Record<string, unknown>)) {
      if (k in out && typeof v === "number" && Number.isFinite(v) && v > 0) out[k] = v;
    }
  }
  return out;
}

export async function ruleConfig(key: string): Promise<RuleConfig> {
  const def = RULES[key];
  if (!def) return { mode: "OFF", thresholds: {} };
  const row = (await loadRows()).get(key);
  let mode = (["OFF", "OBSERVE", "ENFORCE"].includes(String(row?.mode)) ? row!.mode : "OBSERVE") as RuleMode;
  if (mode === "ENFORCE" && !def.enforce) mode = "OBSERVE";
  if (mode === "OFF" && def.alwaysOn) mode = "OBSERVE";
  return { mode, thresholds: mergeThresholds(def, row?.thresholds) };
}

export function validateRuleChange(key: string, mode: string, thresholds: unknown): string | null {
  const def = RULES[key];
  if (!def) return "Unknown rule";
  if (!["OFF", "OBSERVE", "ENFORCE"].includes(mode)) return "Mode must be OFF, OBSERVE or ENFORCE";
  if (mode === "ENFORCE" && !def.enforce) return "This rule has no automatic response yet, so it can only observe";
  if (mode === "OFF" && def.alwaysOn) return "This rule cannot be switched off";
  if (thresholds != null) {
    if (typeof thresholds !== "object" || Array.isArray(thresholds)) return "Thresholds must be an object";
    for (const [k, v] of Object.entries(thresholds as Record<string, unknown>)) {
      if (!(k in def.defaults)) return `Unknown threshold ${k}`;
      if (typeof v !== "number" || !Number.isFinite(v) || v <= 0 || v > 100_000) return `Threshold ${k} must be a positive number`;
    }
  }
  return null;
}
