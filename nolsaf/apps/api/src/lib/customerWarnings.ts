// Reasons an admin should look twice at a customer account.
//
// Built only from what the customer page already shows. A contact that cannot
// be real raises the warning. "Nothing confirmed" and "paid quickly" describe
// many honest guests, so they are only added to a warning, never raise one.

/** Public inboxes anyone can open without a password. */
const THROWAWAY_DOMAINS = [
  "mailinator.com", "guerrillamail.com", "guerrillamail.net", "sharklasers.com", "10minutemail.com",
  "temp-mail.org", "tempmail.com", "yopmail.com", "trashmail.com", "getnada.com", "maildrop.cc",
  "dispostable.com", "throwawaymail.com", "fakeinbox.com", "mailnesia.com", "moakt.com",
];

export function isThrowawayEmail(email: string | null | undefined): boolean {
  const domain = String(email ?? "").trim().toLowerCase().split("@")[1] ?? "";
  return THROWAWAY_DOMAINS.some((d) => domain === d || domain.endsWith(`.${d}`));
}

/** True only when the number cannot exist, so an unusual but real one is never flagged. */
export function isImpossiblePhone(phone: string | null | undefined): boolean {
  const value = String(phone ?? "").replace(/[\s().-]/g, "");
  if (!value.startsWith("+")) return false; // no country code: cannot tell
  if (!/^\+[1-9]\d{6,14}$/.test(value)) return true;
  // US and Canada: neither the area code nor the exchange starts with 0 or 1.
  if (value.startsWith("+1")) return !/^\+1[2-9]\d{2}[2-9]\d{6}$/.test(value);
  if (value.startsWith("+255")) return !/^\+255\d{9}$/.test(value);
  return false;
}

const QUICK_ATTEMPT_MINUTES = 10;

export type CustomerWarning = { code: "THROWAWAY_EMAIL" | "IMPOSSIBLE_PHONE" | "NOTHING_CONFIRMED" | "QUICK_ATTEMPT"; label: string };

export function customerWarnings(input: {
  email?: string | null;
  phone?: string | null;
  emailVerifiedAt?: Date | string | null;
  phoneVerifiedAt?: Date | string | null;
  createdAt: Date | string;
  /** When this account itself started a booking or payment. */
  attemptsAt?: Array<Date | string>;
}): CustomerWarning[] {
  const warnings: CustomerWarning[] = [];
  if (isThrowawayEmail(input.email)) warnings.push({ code: "THROWAWAY_EMAIL", label: "Throwaway email" });
  if (!input.phoneVerifiedAt && isImpossiblePhone(input.phone)) warnings.push({ code: "IMPOSSIBLE_PHONE", label: "Phone number cannot exist" });
  if (!warnings.length) return [];

  if (!input.emailVerifiedAt && !input.phoneVerifiedAt) warnings.push({ code: "NOTHING_CONFIRMED", label: "No contact confirmed" });
  const joined = new Date(input.createdAt).getTime();
  const gaps = (input.attemptsAt ?? []).map((at) => (new Date(at).getTime() - joined) / 60_000).filter((m) => m >= 0);
  const first = gaps.length ? Math.min(...gaps) : Infinity;
  if (first <= QUICK_ATTEMPT_MINUTES) {
    const minutes = Math.max(1, Math.round(first));
    warnings.push({ code: "QUICK_ATTEMPT", label: `Tried to book ${minutes} minute${minutes === 1 ? "" : "s"} after joining` });
  }
  return warnings;
}
