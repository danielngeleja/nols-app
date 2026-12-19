// Rule-config reconciler (docs/SECURITY_CENTRE_SPEC.md, S6; red-team attack 3).
//
// Attack 3 (2026-12-19): a direct database write set a rule's mode to OFF in
// security_rule_config. The worker honoured it and stopped detecting, with no
// audit row and no incident. Nothing noticed.
//
// The app's own rule changes each write a SECURITY_RULE_CHANGED audit row, and
// S4 chains and anchors the audit log, so that history cannot be forged or
// erased without breaking R14. The audit log is therefore the real record of
// what each rule's mode should be; security_rule_config is only a cache.
//
// This compares the two. A stored mode WEAKER than the last approved change
// (OFF < OBSERVE < ENFORCE) is detection switched off outside the app: a direct
// write, or a deleted row. It opens R23 (always-on, so it cannot be disabled
// the same way). A forged SECURITY_RULE_CHANGED row written straight to the
// database would be caught by R14 within a minute, so it cannot hide the change
// here either.

export const MODE_STRENGTH: Record<string, number> = { OFF: 0, OBSERVE: 1, ENFORCE: 2 };

/** Detection strength of a mode; an unknown or missing mode counts as OBSERVE, the default. */
export function modeStrength(mode: string | null | undefined): number {
  const v = String(mode ?? "OBSERVE").toUpperCase();
  return v in MODE_STRENGTH ? MODE_STRENGTH[v] : 1;
}

export type RuleMismatch = { ruleKey: string; live: string; approved: string };

/**
 * One mismatch per rule whose stored mode is weaker than its last approved
 * mode. A rule with no stored row runs at its default (OBSERVE); a rule with no
 * audited change was never changed, so its approved mode is OBSERVE too.
 * A stored mode stronger than approved is not an attack and is left alone.
 */
export function reconcileRuleModes(
  ruleKeys: string[],
  liveModes: Map<string, string>,
  approvedModes: Map<string, string>,
): RuleMismatch[] {
  const out: RuleMismatch[] = [];
  for (const key of ruleKeys) {
    const live = String(liveModes.get(key) ?? "OBSERVE").toUpperCase();
    const approved = String(approvedModes.get(key) ?? "OBSERVE").toUpperCase();
    if (modeStrength(live) < modeStrength(approved)) out.push({ ruleKey: key, live, approved });
  }
  return out;
}

/** The latest approved mode per rule, read from SECURITY_RULE_CHANGED audit rows (newest first). */
export function approvedModesFromAudit(
  rows: Array<{ entity: string | null; afterJson: any }>,
): Map<string, string> {
  const out = new Map<string, string>();
  for (const r of rows) {
    const m = /^security_rule:(.+)$/.exec(String(r.entity ?? ""));
    if (!m) continue;
    const key = m[1];
    if (out.has(key)) continue; // rows are newest first, so the first seen wins
    const mode = r.afterJson?.after?.mode;
    if (typeof mode === "string") out.set(key, mode.toUpperCase());
  }
  return out;
}
