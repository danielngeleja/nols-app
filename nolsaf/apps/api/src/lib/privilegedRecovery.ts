import { passwordSetupLink } from "./passwordSetupLink.js";
import { sendMail, SECURITY_EMAIL_FROM } from "./mailer.js";
import { getPasswordResetEmail } from "./authEmailTemplates.js";
import { createHash, randomBytes } from "node:crypto";
import type { Request } from "express";
import { prisma } from "@nolsaf/prisma";
import { auditOrThrow } from "./audit.js";
import { privileged, privilegedIds, freshPasskey } from "./privilegedPolicy.js";
import type { AuthedRequest } from "../middleware/auth.js";

// Reuse expiring, single-use approvals without retaining the reset link or its digest.
const purpose = (target: number) => "ADMIN_RECOVERY:" + target;
const binding = (id: number, hash: string) => createHash("sha256").update(purpose(id) + ":" + hash).digest("hex");
export async function approveRecovery(req: Request, target: number) {
  const actor = (req as AuthedRequest).user;
  if (!actor || !privileged(actor.id) || !freshPasskey(actor) || actor.id === target || !privileged(target)) return false;
  const webOrigin = process.env.WEB_ORIGIN || process.env.APP_ORIGIN;
  if (!webOrigin) return false;
  const origin = new URL(webOrigin);
  if (origin.protocol !== "https:") return false;
  const raw = randomBytes(24).toString("hex");
  const hash = createHash("sha256").update(raw).digest("hex");
  const recipient = await prisma.$transaction(async tx => {
    const account = await tx.user.findUnique({ where: { id: target },
      select: { role: true, email: true, emailVerifiedAt: true, suspendedAt: true, isDisabled: true } });
    if (!account || account.role !== "ADMIN" || account.isDisabled !== false || account.suspendedAt ||
      !account.email || !account.emailVerifiedAt) return false;
    const expiresAt = new Date(Date.now() + 600_000);
    await tx.user.update({ where: { id: target, role: "ADMIN", isDisabled: false, suspendedAt: null, email: account.email, emailVerifiedAt: account.emailVerifiedAt },
      data: { resetPasswordToken: hash, resetPasswordExpires: expiresAt } });
    await tx.adminOtp.create({ data: { adminId: actor.id, purpose: purpose(target),
      codeHash: binding(target, hash), expiresAt } });
    await auditOrThrow(tx, req, "ADMIN_RECOVERY_APPROVED", "user:" + target, null, { approverId: actor.id, expiresAt }, target);
    return account.email;
  });
  if (!recipient) return false;
  const { subject, html } = getPasswordResetEmail("Administrator", passwordSetupLink(origin.origin, raw), 10);
  await sendMail(recipient, subject, html, undefined, { from: SECURITY_EMAIL_FROM });
  return true;
}

export async function finishRecovery(req: Request, target: number, hash: string, passwordHash: string) {
  if (!privileged(target)) return false;
  return prisma.$transaction(async tx => {
    const criteria = { purpose: purpose(target), codeHash: binding(target, hash), usedAt: null,
      adminId: { in: privilegedIds().filter(id => id !== target) },
      admin: { role: "ADMIN" as const, isDisabled: false, suspendedAt: null } };
    const approval = await tx.adminOtp.findFirst({ where: { ...criteria, expiresAt: { gt: new Date() } }, orderBy: { id: "desc" } });
    if (!approval) return false;
    const now = new Date();
    const claimed = await tx.adminOtp.updateMany({ where: { ...criteria, id: approval.id, expiresAt: { gt: now } }, data: { usedAt: now } });
    if (claimed.count !== 1) return false;
    const result = await tx.user.updateMany({ where: { id: target, role: "ADMIN", isDisabled: false, suspendedAt: null,
      resetPasswordToken: hash, resetPasswordExpires: { gt: now } },
      data: { passwordHash, resetPasswordToken: null, resetPasswordExpires: null, tokensValidAfter: now } });
    if (result.count !== 1) throw new Error("Recovery request changed");
    await tx.session.updateMany({ where: { userId: target, revokedAt: null }, data: { revokedAt: now } });
    await auditOrThrow(tx, req, "ACCOUNT_PASSWORD_RESET", "user:" + target, null,
      { via: "approved_link", approverId: approval.adminId }, target);
    return true;
  });
}
