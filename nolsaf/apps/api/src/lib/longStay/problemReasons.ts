/**
 * The problem reasons and admin outcomes for long stays (see problems.ts).
 * No imports, so tenancyService.ts can read the list without an import loop.
 */
type TenancySide = "TENANT" | "LANDLORD";
export type ProblemSeverity = "ISSUE" | "HOLD" | "EMERGENCY";

/** Tanzania's emergency number (police, fire, ambulance). */
export const EMERGENCY_NUMBER = "112";

// ---------- Outcomes ----------

export type HoldOutcome = "CONTINUE" | "CANCEL_REFUND" | "CANCEL_REVIEW";
export type IssueOutcome = "FIXED" | "AGREED" | "NO_FAULT" | "WARNED_LANDLORD" | "WARNED_TENANT" | "CLAIM" | "POLICE" | "FREEZE";

/** A held dispute's outcome: where the tenancy may go and what happens to the first month. */
export const HOLD_OUTCOMES: Record<HoldOutcome, { label: string; to: string[]; payout: "READY" | "REVIEW" | "REFUND_DUE" }> = {
  CONTINUE: { label: "Sorted: the tenancy goes on", to: ["RESERVED", "MOVE_IN", "ACTIVE"], payout: "READY" },
  CANCEL_REFUND: { label: "Landlord at fault: cancel and refund the tenant", to: ["CANCELLED", "ENDED"], payout: "REFUND_DUE" },
  CANCEL_REVIEW: { label: "Tenant at fault: cancel, money held for review", to: ["CANCELLED", "ENDED"], payout: "REVIEW" },
};

export const ISSUE_OUTCOMES: Record<IssueOutcome, string> = {
  FIXED: "Fixed",
  AGREED: "Both sides agreed a way forward",
  NO_FAULT: "Checked: nothing wrong found",
  WARNED_LANDLORD: "Landlord warned",
  WARNED_TENANT: "Tenant warned",
  CLAIM: "Money claim to follow",
  POLICE: "Handed to the police",
  FREEZE: "Freeze the tenancy for a decision",
};

// ---------- Reasons ----------

const BEFORE = ["RESERVED", "MOVE_IN"];
const LIVING = ["MOVE_IN", "ACTIVE", "ENDING", "OVERDUE", "DISPUTED"];
const ANY = ["RESERVED", ...LIVING];

export type Reason = {
  side: TenancySide;
  severity: ProblemSeverity;
  label: string;
  /** Tenancy statuses in which it can be reported. */
  when: string[];
  /** What the admin may answer: hold outcomes for HOLD, issue outcomes otherwise. */
  outcomes: Array<HoldOutcome | IssueOutcome>;
  /** An upheld report about the home itself ends the home's inspection. */
  aboutHome?: boolean;
};

export const ISSUE_DEFAULT: IssueOutcome[] = ["FIXED", "AGREED", "NO_FAULT", "WARNED_LANDLORD", "WARNED_TENANT", "FREEZE"];

export const PROBLEM_REASONS = {
  // Tenant
  KEYS_NOT_GIVEN: { side: "TENANT", severity: "HOLD", label: "No keys or no access", when: BEFORE, outcomes: ["CONTINUE", "CANCEL_REFUND", "CANCEL_REVIEW"] },
  NOT_AS_LISTED: { side: "TENANT", severity: "HOLD", label: "The home is not the one listed", when: [...BEFORE, "ACTIVE"], outcomes: ["CONTINUE", "CANCEL_REFUND", "CANCEL_REVIEW"], aboutHome: true },
  REPAIRS: { side: "TENANT", severity: "ISSUE", label: "Something needs repair", when: LIVING, outcomes: ["FIXED", "AGREED", "NO_FAULT", "WARNED_LANDLORD", "FREEZE"], aboutHome: true },
  UTILITIES: { side: "TENANT", severity: "ISSUE", label: "Water, power or internet cut", when: LIVING, outcomes: ["FIXED", "AGREED", "NO_FAULT", "WARNED_LANDLORD", "FREEZE"] },
  LANDLORD_ENTRY: { side: "TENANT", severity: "ISSUE", label: "Landlord enters without notice or harasses", when: LIVING, outcomes: ["AGREED", "WARNED_LANDLORD", "NO_FAULT", "POLICE", "FREEZE"] },
  NEIGHBOURS: { side: "TENANT", severity: "ISSUE", label: "Noise or neighbours", when: LIVING, outcomes: ["AGREED", "NO_FAULT", "WARNED_LANDLORD"] },
  TENANT_MONEY: { side: "TENANT", severity: "ISSUE", label: "Rent, deposit or receipts", when: LIVING, outcomes: ["AGREED", "NO_FAULT", "CLAIM", "WARNED_LANDLORD", "FREEZE"] },
  TENANT_DANGER: { side: "TENANT", severity: "EMERGENCY", label: "Danger: threat, violence or break-in", when: ANY, outcomes: ["POLICE", "AGREED", "WARNED_LANDLORD", "NO_FAULT", "FREEZE"] },
  TENANT_OTHER: { side: "TENANT", severity: "ISSUE", label: "Something else", when: LIVING, outcomes: ISSUE_DEFAULT },
  // Landlord
  TENANT_NO_SHOW: { side: "LANDLORD", severity: "HOLD", label: "The tenant did not move in", when: BEFORE, outcomes: ["CONTINUE", "CANCEL_REVIEW"] },
  BALANCE_UNPAID: { side: "LANDLORD", severity: "HOLD", label: "The balance was not paid", when: ["MOVE_IN"], outcomes: ["CONTINUE", "CANCEL_REVIEW"] },
  RENT_LATE: { side: "LANDLORD", severity: "ISSUE", label: "Rent is late", when: ["ACTIVE", "ENDING", "OVERDUE", "DISPUTED"], outcomes: ["AGREED", "WARNED_TENANT", "CLAIM", "NO_FAULT", "FREEZE"] },
  DAMAGE: { side: "LANDLORD", severity: "ISSUE", label: "Damage to the home", when: LIVING, outcomes: ["AGREED", "WARNED_TENANT", "CLAIM", "NO_FAULT"] },
  RULES_BROKEN: { side: "LANDLORD", severity: "ISSUE", label: "Living rules broken", when: LIVING, outcomes: ["AGREED", "WARNED_TENANT", "NO_FAULT", "FREEZE"] },
  OVER_OCCUPIED: { side: "LANDLORD", severity: "ISSUE", label: "More people living there than agreed", when: LIVING, outcomes: ["AGREED", "WARNED_TENANT", "NO_FAULT", "FREEZE"] },
  ILLEGAL_USE: { side: "LANDLORD", severity: "EMERGENCY", label: "Illegal or dangerous activity", when: LIVING, outcomes: ["POLICE", "WARNED_TENANT", "NO_FAULT", "FREEZE"] },
  LANDLORD_DANGER: { side: "LANDLORD", severity: "EMERGENCY", label: "Danger: threat or violence", when: ANY, outcomes: ["POLICE", "AGREED", "WARNED_TENANT", "NO_FAULT", "FREEZE"] },
  LANDLORD_OTHER: { side: "LANDLORD", severity: "ISSUE", label: "Something else", when: LIVING, outcomes: ISSUE_DEFAULT },
} as Record<string, Reason>;

export type ProblemCode = keyof typeof PROBLEM_REASONS;
export const reasonOf = (code: string): Reason | null => (PROBLEM_REASONS as Record<string, Reason>)[code] ?? null;

/** Tenant reports the landlord is told by name, because fixing them is the landlord's job. */
const TOLD_TO_LANDLORD = new Set(["REPAIRS", "UTILITIES"]);
export const landlordMayKnow = (code: string | null | undefined) => Boolean(code && TOLD_TO_LANDLORD.has(code));

/**
 * Reports the other side may be asked to answer, so they are told what was
 * reported. Danger, harassment, money and "something else" are never here.
 */
const ASK_OTHER_SIDE = new Set(["KEYS_NOT_GIVEN", "NOT_AS_LISTED", "REPAIRS", "UTILITIES", "TENANT_NO_SHOW", "BALANCE_UNPAID", "RENT_LATE", "RULES_BROKEN", "OVER_OCCUPIED"]);
export const mayAskOtherSide = (code: string | null | undefined) => Boolean(code && ASK_OTHER_SIDE.has(code));

export function problemLabel(code: string | null | undefined): string | null {
  return code ? reasonOf(code)?.label ?? null : null;
}

/** The reasons this side can report now, for the form. */
export function reportableReasons(side: TenancySide, status: string) {
  return Object.entries(PROBLEM_REASONS as Record<string, Reason>)
    .filter(([, r]) => r.side === side && r.when.includes(status))
    // A tenancy already frozen cannot be frozen again.
    .filter(([, r]) => !(status === "DISPUTED" && r.severity === "HOLD"))
    .map(([code, r]) => ({ code, label: r.label, severity: r.severity }));
}

