/*
 * Staff removing someone's two-step sign-in, from any admin screen.
 *
 * This is what a thief with a stolen SIM card asks support for, so it always
 * needs a recorded identity check, is never allowed on an admin, tells the
 * holder on every contact they have, and starts the payout wait
 * (services/payouts/securityWait.ts).
 */
import { prisma } from "@nolsaf/prisma";
import { z } from "zod";
import { loadPayoutSafeguards } from "../services/payouts/riskScoring.js";
import { retentionFields } from "./auditRetention.js";
import { invalidateAuthSessionCacheForUser } from "./authSessionCache.js";
import { revokeUserAuthorization } from "./authorizationInvalidation.js";
import { proDetailRows, proDivider, proEmail } from "./emailBase.js";
import { SECURITY_EMAIL_FROM, sendMail } from "./mailer.js";
import { eatDate, esc, mailLink, mutedPara, para, signOff } from "./proEmailParts.js";
import { AccountControlError } from "./security/accountControls.js";
import { sendSms } from "./sms.js";

export const signInResetFields = {
  checks: z
    .array(z.enum(["EMAIL_REPLY", "PHONE_CALLBACK", "ID_CHECK"]))
    .min(1, "Record how the account holder was checked")
    .max(3)
    // Whoever holds a stolen SIM card answers the phone too.
    .refine((checks) => checks.includes("EMAIL_REPLY") || checks.includes("ID_CHECK"), "A phone call alone is not enough. Also get a reply from their registered email, or check their ID."),
  reason: z.string().trim().min(10, "Say what was asked for, in at least 10 characters").max(500),
};
export type IdentityCheck = z.infer<typeof signInResetFields.checks>[number];

export async function resetSignIn(input: { userId: number; adminId: number; checks: IdentityCheck[]; reason: string }) {
  const { userId, adminId } = input;
  const checks = [...new Set(input.checks)];
  if (userId === adminId) throw new AccountControlError(400, "Use your own account settings for your own account.");
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      role: true, email: true, phone: true, emailVerifiedAt: true, phoneVerifiedAt: true, deletedAt: true,
      twoFactorEnabled: true, totpSecretEnc: true, _count: { select: { passkeys: true } },
    },
  });
  if (!user) throw new AccountControlError(404, "User not found");
  if (user.deletedAt) throw new AccountControlError(409, "This account is retired.");
  if (user.role === "ADMIN") throw new AccountControlError(400, "Admin passkeys are replaced through approved recovery, so an admin is never left with no way in.");
  if (checks.includes("EMAIL_REPLY") && !(user.email && user.emailVerifiedAt)) throw new AccountControlError(400, "This account has no verified email to get a reply from. Check their ID instead.");
  if (checks.includes("PHONE_CALLBACK") && !(user.phone && user.phoneVerifiedAt)) throw new AccountControlError(400, "This account has no verified phone to call back.");
  if (!user.twoFactorEnabled && !user.totpSecretEnc && !user._count.passkeys) throw new AccountControlError(409, "This account has no two-step sign-in or passkey to reset.");

  const [{ recentChangeHours }, payoutAccounts] = await Promise.all([loadPayoutSafeguards(), prisma.payoutAccount.count({ where: { userId } })]);
  const at = new Date();
  const removed = await prisma.$transaction(async (tx) => {
    // First, so a reset that cannot be recorded (and so cannot pause payouts) does not happen.
    await tx.adminAudit.create({
      data: { adminId, targetUserId: userId, action: "RESET_2FA", details: { checks, reason: input.reason }, createdAt: at, ...retentionFields("SECURITY", at) },
    });
    const passkeys = await tx.passkey.deleteMany({ where: { userId } });
    await tx.user.update({
      where: { id: userId },
      data: { twoFactorEnabled: false, twoFactorSecret: null, twoFactorMethod: null, totpSecretEnc: null, backupCodesHash: null as any },
    });
    return passkeys.count;
  });
  await revokeUserAuthorization(userId);
  await invalidateAuthSessionCacheForUser(userId).catch(() => {});

  const pause = payoutAccounts ? `Withdrawals are paused for ${recentChangeHours} hours to protect your money.` : "";
  const delivery = await Promise.allSettled([
    user.email
      ? sendMail(user.email, "Your two-step sign-in was reset", proEmail("Your two-step sign-in was reset", `
          ${para("NoLSAF support removed the passkeys and authenticator app from your account, and signed it out everywhere. You can set them up again the next time you sign in.")}
          ${pause ? para(pause) : ""}
          ${proDetailRows("", [["Reset on", esc(eatDate(at, true))]])}
          ${proDivider()}
          ${mutedPara(`If you did not ask for this, contact ${mailLink("support@nolsaf.com")} straight away.`)}
          ${signOff("NoLSAF Support")}
        `), undefined, { bypassEligibilityCheck: true, sensitiveContent: true, from: SECURITY_EMAIL_FROM })
      : null,
    user.phone
      ? sendSms(user.phone, `NoLSAF: support reset the two-step sign-in on your account. ${pause ? `${pause} ` : ""}If you did not ask for this, contact support@nolsaf.com straight away.`, { bypassEligibilityCheck: true, sensitiveContent: true })
      : null,
  ]);
  // Any contact that could not be reached is worth a person's follow-up.
  const noticeFailed = delivery.every((d) => d.status === "fulfilled" && d.value === null)
    || delivery.some((d) => d.status === "rejected" || (d.value && d.value.success === false));
  if (noticeFailed) {
    await prisma.adminAudit
      .create({ data: { adminId, targetUserId: userId, action: "SIGN_IN_RESET_NOTICE_FAILED", details: { email: Boolean(user.email), phone: Boolean(user.phone) }, ...retentionFields("SECURITY") } })
      .catch((err) => console.error("Failed to record sign-in reset notice failure", err));
  }
  return { passkeysRemoved: removed, payoutsPausedHours: payoutAccounts ? recentChangeHours : 0, noticeFailed };
}
