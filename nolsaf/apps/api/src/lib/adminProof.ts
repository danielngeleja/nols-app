// The admin's own passkey or authenticator, asked for again before something goes
// out to many people. Admins who may move money use their passkey only.

import { prisma } from "@nolsaf/prisma";
import { decrypt } from "./crypto.js";
import { passkeyConfirmOptions, verifyPasskeyConfirmation } from "./passkeyAssertion.js";
import { privileged } from "./privilegedPolicy.js";
import { verifyTotp } from "./totp.js";

export const PROOF_MS = 10 * 60_000;
const account = (id: number) => prisma.user.findUnique({ where: { id }, select: { twoFactorEnabled: true, twoFactorMethod: true, totpSecretEnc: true } });
type Account = Awaited<ReturnType<typeof account>>;
const hasApp = (admin: Account) => Boolean(admin?.twoFactorEnabled && String(admin.twoFactorMethod).toUpperCase() === "TOTP" && admin.totpSecretEnc);

/** What this admin can prove it with; null when there is nothing yet. */
export async function askForProof(adminId: number, binding: string) {
  const [passkey, admin] = await Promise.all([passkeyConfirmOptions(adminId, binding), account(adminId)]);
  const code = !privileged(adminId) && hasApp(admin);
  return passkey || code ? { passkey, code } : null;
}

export async function isProven(adminId: number, proofHash: string | null, given: { passkey?: Record<string, unknown>; code?: string }): Promise<boolean> {
  if (given.passkey) return Boolean(proofHash) && await verifyPasskeyConfirmation(adminId, proofHash!, given.passkey);
  if (!given.code || privileged(adminId)) return false;
  const admin = await account(adminId);
  try { return hasApp(admin) && verifyTotp(given.code, decrypt(admin!.totpSecretEnc!, { log: false })); } catch { return false; }
}
