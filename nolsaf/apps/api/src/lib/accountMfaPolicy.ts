import { createHash } from "node:crypto";

export function requiresAccountTotp(user: any): boolean {
  return String(user?.role || "").toUpperCase() !== "ADMIN"
    && user?.twoFactorEnabled === true
    && String(user?.twoFactorMethod || "").toUpperCase() === "TOTP";
}

export function requiresAccountMfa(user: any): boolean {
  return String(user?.role || "").toUpperCase() !== "ADMIN"
    && user?.twoFactorEnabled === true
    && ["TOTP", "SMS"].includes(String(user?.twoFactorMethod || "").toUpperCase());
}

export function accountMfaBinding(user: any): string {
  return createHash("sha256").update(String(user?.twoFactorMethod === "SMS" ? `SMS:${user.phone || ""}` : user?.totpSecretEnc || "")).digest("hex");
}

export function accountMfaSessionAllowed(user: any, claims: any): boolean {
  // Support impersonation is separately authorized and cannot change credentials.
  if (!requiresAccountMfa(user) || claims?.imp === true) return true;
  return (user.twoFactorMethod === "SMS"
      ? Boolean(user.phone) && claims?.mfa === "sms"
      : Boolean(user.totpSecretEnc) && (claims?.mfa === "totp" || claims?.mfa === "backup_code"))
    && claims?.mfaBinding === accountMfaBinding(user);
}
