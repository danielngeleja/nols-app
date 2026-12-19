// Account and payout responses for the Security Centre (docs/SECURITY_CENTRE_SPEC.md,
// section 5, S3). Each one reuses what already exists:
//
//   force password reset  security_account_control.forceResetAt; password
//                         sign-in refused while the password hash is unchanged
//   step-up               security_account_control.stepUpUntil; a password
//                         alone is refused, a code or a passkey still works
//   reset second factors  removes passkeys and the authenticator app, signs
//                         the account out everywhere
//   hold / release        the owner payout control and the sales partner
//                         withdrawal freeze that Finance already uses
//
// Nothing here writes its own audit row for admin actions: the Security Centre
// route records the action first (auditOrThrow). Payout holds keep their
// existing audit rows as well, so they show in the owner and partner timelines.
import crypto from "node:crypto";
import { prisma } from "@nolsaf/prisma";
import { revokeUserAuthorization } from "../authorizationInvalidation.js";
import { invalidateAuthSessionCacheForUser } from "../authSessionCache.js";
import {
  OwnerPayoutControlError,
  applyOwnerPayoutControl,
  loadOwnerPayoutControl,
} from "../../services/payouts/ownerPayoutControl.js";
import { SalesWithdrawalError, clearSalesPayoutHold, placeSalesPayoutHold } from "../../services/payouts/salesWithdrawal.js";

const db = prisma as any;

export class AccountControlError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

function missingTable(err: any): boolean {
  const message = String(err?.message ?? "");
  return err?.code === "P2021" || err?.code === "P2022" || message.includes("does not exist") || message.includes("Cannot read properties of undefined");
}

const fingerprint = (passwordHash: string | null | undefined) =>
  crypto.createHash("sha256").update(String(passwordHash ?? "")).digest("hex");

export type AccountControl = {
  forceResetAt: Date | null;
  forceResetFrom: string | null;
  stepUpUntil: Date | null;
  stepUpSource: string | null;
};

/** null: no row, or the table is not there yet (M4 not applied). */
export async function readAccountControl(userId: number): Promise<AccountControl | null> {
  try {
    if (!db.securityAccountControl) return null;
    return await db.securityAccountControl.findUnique({ where: { userId } });
  } catch (err) {
    if (missingTable(err)) return null;
    throw err;
  }
}

async function requireTable() {
  try {
    if (!db.securityAccountControl) throw new Error("does not exist");
    await db.securityAccountControl.findFirst({ select: { userId: true } });
  } catch (err) {
    if (missingTable(err)) throw new AccountControlError(503, "Apply the Security Centre account controls database update (M4) first.");
    throw err;
  }
}

// ------------------------------------------------------------------ sign-in gate

export type SignInRefusal = { status: number; body: { error: string; code: string; message: string } };

/**
 * Called by password sign-in after the password is verified. Admins are not
 * gated here: they always need a passkey or authenticator after the password,
 * and their resets go through approved recovery.
 */
export async function passwordSignInGate(user: { id: number; role?: string | null; passwordHash?: string | null }, now = new Date()): Promise<SignInRefusal | null> {
  if (String(user.role || "").toUpperCase() === "ADMIN") return null;
  const control = await readAccountControl(user.id);
  if (!control) return null;
  if (control.forceResetAt) {
    if (control.forceResetFrom && control.forceResetFrom === fingerprint(user.passwordHash)) {
      return {
        status: 403,
        body: {
          error: "password_reset_required",
          code: "PASSWORD_RESET_REQUIRED",
          message: "For your security, set a new password before signing in. Use Forgot password to get a reset link.",
        },
      };
    }
    // The password has changed since the reset was asked for: done.
    await db.securityAccountControl
      .update({ where: { userId: user.id }, data: { forceResetAt: null, forceResetFrom: null, forceResetById: null } })
      .catch(() => {});
  }
  if (control.stepUpUntil && control.stepUpUntil.getTime() > now.getTime()) {
    return {
      status: 403,
      body: {
        error: "step_up_required",
        code: "STEP_UP_REQUIRED",
        message: "For your security, sign in with a one-time code sent to your phone or email, or with your passkey, this time.",
      },
    };
  }
  return null;
}

// ------------------------------------------------------------------ actions

async function userFor(userId: number) {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { id: true, role: true, passwordHash: true } });
  if (!user) throw new AccountControlError(404, "User not found");
  return user;
}

export async function forcePasswordReset(userId: number, adminId: number | null, now = new Date()) {
  await requireTable();
  const user = await userFor(userId);
  if (user.role === "ADMIN") throw new AccountControlError(400, "Admin passwords are reset through approved recovery on the Privileged access screen.");
  if (!user.passwordHash) throw new AccountControlError(400, "This account has no password. Sign it out instead.");
  const data = { forceResetAt: now, forceResetFrom: fingerprint(user.passwordHash), forceResetById: adminId };
  await db.securityAccountControl.upsert({ where: { userId }, create: { userId, ...data }, update: data });
  await revokeUserAuthorization(userId);
}

export async function cancelPasswordReset(userId: number) {
  await requireTable();
  const control = await readAccountControl(userId);
  if (!control?.forceResetAt) throw new AccountControlError(409, "No password reset is pending for this account.");
  await db.securityAccountControl.update({ where: { userId }, data: { forceResetAt: null, forceResetFrom: null, forceResetById: null } });
}

export async function setStepUp(userId: number, hours: number, source: string, now = new Date()) {
  await requireTable();
  const until = new Date(now.getTime() + hours * 3_600_000);
  await db.securityAccountControl.upsert({
    where: { userId },
    create: { userId, stepUpUntil: until, stepUpSource: source.slice(0, 40) },
    update: { stepUpUntil: until, stepUpSource: source.slice(0, 40) },
  });
  return until;
}

export async function clearStepUp(userId: number) {
  await requireTable();
  const control = await readAccountControl(userId);
  if (!control?.stepUpUntil || control.stepUpUntil.getTime() <= Date.now()) throw new AccountControlError(409, "No step-up is active for this account.");
  await db.securityAccountControl.update({ where: { userId }, data: { stepUpUntil: null, stepUpSource: null } });
}

/** Removes every passkey and the authenticator app, then signs out everywhere. */
export async function resetSecondFactors(userId: number) {
  const user = await userFor(userId);
  if (user.role === "ADMIN") throw new AccountControlError(400, "Admin passkeys are replaced through approved recovery, so an admin is never left with no way in.");
  const removed = await prisma.$transaction(async (tx) => {
    const passkeys = await tx.passkey.deleteMany({ where: { userId } });
    await tx.user.update({
      where: { id: userId },
      data: { twoFactorEnabled: false, twoFactorSecret: null, twoFactorMethod: null, totpSecretEnc: null, backupCodesHash: null as any },
    });
    return passkeys.count;
  });
  await revokeUserAuthorization(userId);
  await invalidateAuthSessionCacheForUser(userId).catch(() => {});
  return { passkeysRemoved: removed };
}

// ------------------------------------------------------------------ payouts

export type PayoutHoldState = {
  owner: { held: boolean; at: Date | null; reason: string | null } | null;
  sales: { partnerId: number; held: boolean; at: Date | null; reason: string | null } | null;
};

export async function payoutHoldState(userId: number): Promise<PayoutHoldState> {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { role: true } });
  let owner: PayoutHoldState["owner"] = null;
  if (user?.role === "OWNER") {
    const control = await loadOwnerPayoutControl(userId);
    if (control.available) owner = { held: Boolean(control.hold), at: control.hold?.at ?? null, reason: control.hold?.reason ?? null };
  }
  const profile = await db.salesPartnerProfile
    .findFirst({ where: { userId }, select: { id: true, payoutHoldAt: true, payoutHoldReason: true } })
    .catch(() => null);
  const sales = profile ? { partnerId: profile.id, held: Boolean(profile.payoutHoldAt), at: profile.payoutHoldAt ?? null, reason: profile.payoutHoldReason ?? null } : null;
  return { owner, sales };
}

type Outcome = "held" | "already" | "released" | "not_held" | "none";

/** Holds every payout path this person has. adminId null: a rule did it. */
export async function holdPayouts(userId: number, reason: string, adminId: number | null) {
  const state = await payoutHoldState(userId);
  if (!state.owner && !state.sales) throw new AccountControlError(400, "This account has no owner payouts or sales withdrawals to hold.");
  const out: { owner: Outcome; sales: Outcome } = { owner: "none", sales: "none" };
  if (state.owner) {
    try {
      await applyOwnerPayoutControl({ ownerId: userId, action: "HOLD", reason, adminId });
      out.owner = "held";
    } catch (err) {
      if (err instanceof OwnerPayoutControlError && err.code === "NO_CHANGE") out.owner = "already";
      else throw err;
    }
  }
  if (state.sales) {
    try {
      await placeSalesPayoutHold(state.sales.partnerId, adminId, reason);
      out.sales = "held";
    } catch (err) {
      if (err instanceof SalesWithdrawalError && err.code === "ALREADY_ON_HOLD") out.sales = "already";
      else throw err;
    }
  }
  return out;
}

/** Lifts the holds. The route also requires the finance code, as Finance does. */
export async function releasePayouts(userId: number, reason: string, adminId: number) {
  const state = await payoutHoldState(userId);
  if (!state.owner?.held && !state.sales?.held) throw new AccountControlError(409, "Nothing is on hold for this account.");
  const out: { owner: Outcome; sales: Outcome } = { owner: "none", sales: "none" };
  if (state.owner?.held) {
    await applyOwnerPayoutControl({ ownerId: userId, action: "RELEASE", reason, adminId });
    out.owner = "released";
  }
  if (state.sales?.held) {
    await clearSalesPayoutHold(state.sales.partnerId, adminId, reason);
    out.sales = "released";
  }
  return out;
}
