// Staged rollout. Never infer privilege from an email address or a client claim.
export function privilegedIds(): number[] {
  const raw = process.env.PRIVILEGED_ADMIN_IDS?.trim();
  if (!raw) return [];
  const ids = raw.split(",").map(s => s.trim());
  if (ids.some(s => !/^[1-9]\d*$/.test(s) || !Number.isSafeInteger(Number(s)))) {
    throw new Error("Invalid PRIVILEGED_ADMIN_IDS");
  }
  return [...new Set(ids.map(Number))];
}

export const privileged = (id: number) => privilegedIds().includes(id);
export function adminMethodAllowed(id: number, method: unknown) {
  return method === "passkey" || (method === "totp" && !privileged(id));
}

export function freshPasskey(user: { id: number; role?: string; imp?: boolean; adminMethod?: string; authenticatedAt?: number }, now = Date.now()) {
  const age = now - (user.authenticatedAt ?? NaN) * 1000;
  return user.role === "ADMIN" && !user.imp && user.adminMethod === "passkey" && age >= 0 && age < 300_000;
}

// Decimal(14,2) values fit exactly in integer minor units.
function minor(value: string) {
  if (!/^\d{1,12}(\.\d{1,2})?$/.test(value)) throw new Error("Invalid payout amount or threshold");
  const [whole, fraction = ""] = value.split(".");
  return Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
}

function thresholds() {
  const values = new Map<string, number>();
  const raw = process.env.PAYOUT_DUAL_CONTROL_LIMITS?.trim();
  if (!raw) return values;
  for (const entry of raw.split(",")) {
    const [currency, amount, ...extra] = entry.trim().split(":");
    if (!/^[A-Z]{3}$/.test(currency) || extra.length || values.has(currency) || !minor(amount)) {
      throw new Error("Invalid PAYOUT_DUAL_CONTROL_LIMITS");
    }
    values.set(currency, minor(amount));
  }
  return values;
}

export function highValue(batch: { currency: string; totalAmount: { toString(): string } }) {
  const limits = thresholds();
  if (!limits.size) return false;
  const limit = limits.get(batch.currency);
  // Unlisted currencies need independent approval too.
  return limit === undefined || minor(batch.totalAmount.toString()) >= limit;
}

export function validatePrivilegedPolicy() {
  const ids = privilegedIds();
  if (ids.length === 1) throw new Error("Enroll at least two privileged admins for independent recovery");
  thresholds();
  if (process.env.FINANCE_GRANT_REQUIRE_REDIS && !["true", "false"].includes(process.env.FINANCE_GRANT_REQUIRE_REDIS)) {
    throw new Error("Invalid FINANCE_GRANT_REQUIRE_REDIS");
  }
  const start = process.env.OWNER_MFA_POLICY_START?.trim();
  const required = process.env.OWNER_MFA_POLICY_REQUIRED?.trim();
  if (!start && !required && process.env.NODE_ENV !== "production") return;
  if (required && !["true", "false"].includes(required)) throw new Error("Invalid OWNER_MFA_POLICY_REQUIRED");
  if (start && (!/^\d{4}-\d{2}-\d{2}(T.*)?$/.test(start) || !Number.isFinite(Date.parse(start)) ||
    new Date(start.slice(0, 10)).toISOString().slice(0, 10) !== start.slice(0, 10))) {
    throw new Error("Invalid OWNER_MFA_POLICY_START");
  }
  if (required === "true" && (!start || Date.parse(start) > Date.now())) throw new Error("An active OWNER_MFA_POLICY_START is required");
  if (!start && process.env.NODE_ENV === "production") console.warn("[security] Owner payout MFA policy has no start date");
}
