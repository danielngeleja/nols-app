import { apiRequest } from "@nolsaf/native-ui";

export type AccountSession = {
  id: string;
  userAgent?: string | null;
  ip?: string | null;
  createdAt?: string | null;
  lastSeenAt?: string | null;
};

export type LoginRecord = {
  id: string;
  at: string;
  ip?: string | null;
  platform?: string | null;
  details?: string | null;
  success?: boolean | null;
};

export async function changeAccountPassword(token: string, input: { currentPassword: string; newPassword: string }) {
  return apiRequest<{ ok?: boolean; message?: string; data?: { forceLogout?: boolean; cooldownUntil?: number } }>("/api/account/password/change", {
    method: "POST",
    token,
    body: input
  });
}

export type Account2faStatus = {
  totpEnabled?: boolean;
  smsEnabled?: boolean;
  phone?: string | null;
};

export async function fetchAccount2faStatus(token: string) {
  const result = await apiRequest<Account2faStatus>("/api/account/security/2fa", { token });
  if (!result || typeof result.totpEnabled !== "boolean" || typeof result.smsEnabled !== "boolean" || (result.totpEnabled && result.smsEnabled)) throw new Error("Could not verify the active two-factor method. Refresh and try again.");
  return result;
}

export async function provisionAccountTotp(token: string) {
  return apiRequest<{ qr?: string | null; secret?: string | null; otpauth?: string | null }>("/api/account/security/2fa/provision?type=totp", { token });
}

export async function updateAccount2fa(token: string, input: { action: "enable" | "disable"; code: string; secret?: string }) {
  // On enable the API also returns a fresh, authenticator-verified session: the
  // one that turned it on stops being accepted at that moment.
  return apiRequest<{ ok?: boolean; backupCodes?: string[]; token?: string }>("/api/account/security/2fa", {
    method: "POST",
    token,
    body: { type: "totp", ...input }
  });
}

/** SMS uses the same account endpoints as the web security settings. */
export async function sendAccountSms2fa(token: string) {
  const result = await apiRequest<{ ok?: boolean; data?: { phoneMasked?: string; cooldownUntil?: number; expiresAt?: number } }>("/api/account/2fa/sms/send", { token, method: "POST", body: {} });
  if (result?.ok !== true) throw new Error("The server did not confirm SMS delivery. Try again.");
  return { destination: result.data?.phoneMasked ?? null, cooldownUntil: result.data?.cooldownUntil ?? null, expiresAt: result.data?.expiresAt ?? null };
}

export async function updateAccountSms2fa(token: string, action: "enable" | "disable", code: string) {
  if (!/^\d{6}$/.test(code)) throw new Error("Enter the six-digit code sent to your phone.");
  const result = await apiRequest<{ ok?: boolean; data?: { token?: string } }>(`/api/account/2fa/sms/${action === "enable" ? "verify" : "disable"}`, { token, method: "POST", body: { code } });
  if (result?.ok !== true) throw new Error("The server did not confirm the change. Refresh security status before trying again.");
  return result;
}

/** New backup codes replace every old one; the current authenticator code is required. */
export async function regenerateBackupCodes(token: string, code: string) {
  const res = await apiRequest<{ data?: { backupCodes?: string[] }; backupCodes?: string[] }>("/api/account/2fa/codes/regenerate", {
    method: "POST",
    token,
    body: { code }
  });
  return res?.data?.backupCodes ?? res?.backupCodes ?? [];
}

export type AccountPasskey = {
  id: string;
  name?: string | null;
  createdAt?: string | null;
};

export async function fetchAccountPasskeys(token: string) {
  return apiRequest<{ items?: AccountPasskey[] }>("/api/account/security/passkeys", { token });
}

export async function deleteAccountPasskey(token: string, id: string) {
  return apiRequest<{ ok?: boolean }>(`/api/account/security/passkeys/${encodeURIComponent(id)}`, {
    method: "DELETE",
    token
  });
}

/** Devices currently signed in to this account. */
export async function fetchAccountSessions(token: string) {
  const res = await apiRequest<{ data?: { sessions?: AccountSession[] }; sessions?: AccountSession[] }>("/api/account/sessions", { token });
  return res.data?.sessions || res.sessions || [];
}

export async function revokeAccountSession(token: string, sessionId: string) {
  return apiRequest<{ ok?: boolean }>("/api/account/sessions/revoke", { token, method: "POST", body: { sessionId } });
}

export async function revokeOtherAccountSessions(token: string) {
  return apiRequest<{ ok?: boolean }>("/api/account/sessions/revoke-others", { token, method: "POST", body: {} });
}

/** Recent sign-in and sign-out events for this account. */
export async function fetchLoginHistory(token: string) {
  const res = await apiRequest<{ records?: LoginRecord[]; items?: LoginRecord[] }>("/api/account/security/logins", { token });
  return res.records || res.items || [];
}
