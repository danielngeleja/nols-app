import { prisma } from "@nolsaf/prisma";

/*
 * The wait before money can leave an account whose security just changed.
 *
 * Two things start it: a new phone or email, and NoLSAF staff removing the
 * account's two-step sign-in. The second matters as much as the first: someone
 * holding a stolen SIM card can talk support into the reset, add a passkey of
 * their own, and withdraw to the wallet on that same SIM.
 */

/** The action lib/staffSignInReset.ts records in the same transaction as the reset. */
const STAFF_SIGN_IN_RESET = "RESET_2FA";
const HOUR_MS = 60 * 60 * 1000;

/** When staff last reset this account's sign-in. Throws if it cannot be read: callers must not guess. */
export async function lastStaffSignInReset(userId: number): Promise<Date | null> {
  const row = await prisma.adminAudit.findFirst({
    where: { targetUserId: userId, action: STAFF_SIGN_IN_RESET },
    orderBy: { createdAt: "desc" },
    select: { createdAt: true },
  });
  return row?.createdAt ?? null;
}

export type SecurityChanges = { phoneChangedAt?: Date | null; emailChangedAt?: Date | null; signInResetAt?: Date | null };

/** Why money waits and until when, or null when nothing is holding it. */
export function securityWait(changes: SecurityChanges, hours: number, now: Date): { until: Date; why: "CONTACT" | "SIGN_IN_RESET"; what: string } | null {
  const reset = changes.signInResetAt?.getTime() ?? 0;
  const contact = Math.max(changes.phoneChangedAt?.getTime() ?? 0, changes.emailChangedAt?.getTime() ?? 0);
  const until = new Date(Math.max(reset, contact) + hours * HOUR_MS);
  if (now >= until) return null;
  return reset > contact
    ? { until, why: "SIGN_IN_RESET", what: "Your two-step sign-in was reset" }
    : { until, why: "CONTACT", what: "Your phone or email was changed" };
}
