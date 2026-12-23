// Every security-relevant environment flag, with the value production should
// have. The posture reporter publishes each flag's state (never secret
// values) and whether it matches; the Security Centre shows the differences.
//
// To add a flag: add it here. A flag missing from this list is invisible to
// the posture check.

export type FlagState = string; // a short, non-secret description of the current state
export type FlagCheck = {
  name: string;
  /** What this flag controls, one line. */
  purpose: string;
  /** Reads the flag and returns its non-secret state. */
  read: () => FlagState;
  /** True when the state is the safe production value. */
  safe: (state: FlagState) => boolean;
  /** What production should have, in words. */
  target: string;
};

const raw = (name: string) => String(process.env[name] ?? "").trim();
const lower = (name: string) => raw(name).toLowerCase();
const onOff = (name: string) => (["1", "true", "yes", "on"].includes(lower(name)) ? "on" : raw(name) ? "off" : "unset");
const isOn = (s: FlagState) => s === "on";
const isOffOrUnset = (s: FlagState) => s !== "on";

/** Presence and strength of a secret, never its value. */
export function secretState(name: string, minLength = 32): FlagState {
  const v = raw(name);
  if (!v) return "unset";
  return v.length >= minLength ? "set" : "weak";
}

export const SECURITY_FLAGS: FlagCheck[] = [
  // Phase 1 controls
  {
    name: "PRIVILEGED_ADMIN_IDS",
    purpose: "Admins held to passkey-only sign-in and independent recovery",
    read: () => {
      const ids = raw("PRIVILEGED_ADMIN_IDS").split(",").map((s) => s.trim()).filter(Boolean);
      return ids.length ? `${ids.length} admins` : "unset";
    },
    safe: (s) => /^([2-9]|\d{2,}) admins$/.test(s),
    target: "At least two admin ids",
  },
  {
    name: "PAYOUT_DUAL_CONTROL_LIMITS",
    purpose: "Payouts at or above these amounts need an independent releaser",
    read: () => {
      const currencies = raw("PAYOUT_DUAL_CONTROL_LIMITS").split(",").map((e) => e.split(":")[0]?.trim()).filter(Boolean);
      return currencies.length ? currencies.join(",") : "unset";
    },
    safe: (s) => s !== "unset",
    target: "Limits agreed with finance",
  },
  {
    name: "FINANCE_GRANT_REQUIRE_REDIS",
    purpose: "Finance access grants must live in shared Redis",
    read: () => onOff("FINANCE_GRANT_REQUIRE_REDIS"),
    safe: isOn,
    target: "true",
  },
  {
    name: "OWNER_MFA_POLICY_START",
    purpose: "Date paid owners must have strong sign-in",
    read: () => raw("OWNER_MFA_POLICY_START") || "unset",
    safe: (s) => s !== "unset",
    target: "An agreed ISO date",
  },
  {
    name: "OWNER_MFA_POLICY_REQUIRED",
    purpose: "Refuse to boot unless the owner MFA policy is active",
    read: () => onOff("OWNER_MFA_POLICY_REQUIRED"),
    safe: isOn,
    target: "true, after the start date",
  },
  {
    name: "DISBURSEMENT_REQUIRE_TWO_PERSON",
    purpose: "Every disbursement needs two people",
    read: () => onOff("DISBURSEMENT_REQUIRE_TWO_PERSON"),
    safe: () => true, // a business decision while one finance admin exists; reported, not judged
    target: "Business decision",
  },
  // Security platform
  {
    name: "SECURITY_STORE_MODE",
    purpose: "Refuse security checks rather than fall back to one server's memory",
    read: () => (lower("SECURITY_STORE_MODE") === "strict" ? "strict" : "lenient"),
    safe: (s) => s === "strict",
    target: "strict, after 7 days of healthy Redis",
  },
  {
    name: "SECURITY_BOOT_GUARD",
    purpose: "Refuse to start with unsafe configuration",
    read: () => (lower("SECURITY_BOOT_GUARD") === "enforce" ? "enforce" : "warn"),
    safe: (s) => s === "enforce",
    target: "enforce, once posture is clean",
  },
  // Payment callbacks
  {
    name: "AZAMPAY_WEBHOOK_ENFORCE_TIMESTAMP",
    purpose: "Reject replayed AzamPay webhooks older than 5 minutes",
    read: () => onOff("AZAMPAY_WEBHOOK_ENFORCE_TIMESTAMP"),
    safe: isOn,
    target: "true",
  },
  {
    name: "AZAMPAY_DISBURSE_CALLBACK_SECRET",
    purpose: "Authenticates AzamPay disbursement callbacks",
    // The secret and the IP allowlist each protect the callback on their own
    // (payments.azampay.disbursement.ts), so an allowlist makes this safe too.
    read: () => {
      const secret = secretState("AZAMPAY_DISBURSE_CALLBACK_SECRET", 24);
      if (secret === "set" || !raw("AZAMPAY_DISBURSE_CALLBACK_ALLOWED_IPS")) return secret;
      return secret === "unset" ? "covered by IP allowlist" : `${secret}, covered by IP allowlist`;
    },
    safe: (s) => s === "set" || s.endsWith("covered by IP allowlist"),
    target: "set (or an IP allowlist)",
  },
  {
    name: "AZAMPAY_DISBURSE_CALLBACK_ALLOWED_IPS",
    purpose: "IP allowlist for AzamPay disbursement callbacks",
    read: () => (raw("AZAMPAY_DISBURSE_CALLBACK_ALLOWED_IPS") ? "set" : "unset"),
    safe: () => true, // either this or the secret; judged together in posture
    target: "set (or a callback secret)",
  },
  {
    name: "CORAL_POSTBACK_SETTLE",
    purpose: "Whether card postbacks may settle payments",
    read: () => {
      const v = lower("CORAL_POSTBACK_SETTLE");
      return ["on", "off", "true", "false", ""].includes(v) ? v || "unset" : "other";
    },
    safe: () => true, // operational choice; reported
    target: "Operational choice",
  },
  // Things that must stay off in production
  {
    name: "DRIVER_APP_ONLY_LOGIN",
    purpose: "Restricts driver sign-in to the app (broke web sign-in before)",
    read: () => onOff("DRIVER_APP_ONLY_LOGIN"),
    safe: isOffOrUnset,
    target: "off",
  },
  {
    name: "ALLOW_DEV_PAYMENTS",
    purpose: "Allows production-like payment operations in development",
    read: () => onOff("ALLOW_DEV_PAYMENTS"),
    safe: isOffOrUnset,
    target: "unset",
  },
  {
    name: "DB_ALLOW_PUBLIC_KEY_RETRIEVAL",
    purpose: "Lets the DB client fetch the server key over the wire (MITM risk)",
    read: () => onOff("DB_ALLOW_PUBLIC_KEY_RETRIEVAL"),
    safe: isOffOrUnset,
    target: "unset",
  },
  {
    name: "ALLOW_MANUAL_AGENT_CREATION",
    purpose: "Creates agent accounts outside the hiring flow",
    read: () => onOff("ALLOW_MANUAL_AGENT_CREATION"),
    safe: isOffOrUnset,
    target: "unset",
  },
  {
    name: "PAYROLL_ALLOW_SELF_APPROVAL",
    purpose: "One admin prepares and approves payroll (ignored in production)",
    read: () => onOff("PAYROLL_ALLOW_SELF_APPROVAL"),
    safe: isOffOrUnset,
    target: "unset",
  },
  {
    name: "MAINTENANCE_MODE",
    purpose: "Blocks all traffic except health checks",
    read: () => onOff("MAINTENANCE_MODE"),
    safe: () => true, // operational
    target: "Operational choice",
  },
  // Signing secrets (presence and strength only)
  {
    name: "JWT_SECRET",
    purpose: "Signs every session",
    read: () => secretState("JWT_SECRET"),
    safe: (s) => s === "set",
    target: "set, 32+ characters",
  },
  {
    name: "PUBLIC_LINK_TOKEN_SECRET",
    purpose: "Signs public links; without it they share the session key",
    read: () => secretState("PUBLIC_LINK_TOKEN_SECRET"),
    safe: (s) => s === "set",
    target: "set, different from JWT_SECRET",
  },
];

export type FlagReport = { name: string; state: FlagState; safe: boolean; target: string; purpose: string };

export function readSecurityFlags(): FlagReport[] {
  return SECURITY_FLAGS.map((f) => {
    let state: FlagState;
    try {
      state = f.read();
    } catch {
      state = "unreadable";
    }
    return { name: f.name, state, safe: state !== "unreadable" && f.safe(state), target: f.target, purpose: f.purpose };
  });
}
