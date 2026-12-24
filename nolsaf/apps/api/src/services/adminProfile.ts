import { recentAdminActivity, type ActivityItem } from "../lib/adminActivityFeed.js";
import { describeDevice } from "../lib/loginDevice.js";
import { privileged } from "../lib/privilegedPolicy.js";
import { uaHash } from "../lib/security/sessionBinding.js";
import { getRoleSessionMaxMinutes, getSessionIdleMinutes } from "../lib/securitySettings.js";

/** What an administrator sees about their own account: how they sign in, where they are signed in, what they did. */
const DAY = 86_400_000, WORK_DAYS = 30, EAT = 3 * 3_600_000;
export const ACCOUNT_EVENTS = [
  "USER_LOGIN", "USER_LOGOUT", "USER_PASSWORD_CHANGE", "USER_PASSWORD_CHANGE_FAILED", "USER_PROFILE_UPDATE", "CONTACT_CHANGED", "USER_SESSION_REVOKE", "USER_SESSION_REVOKE_OTHERS",
  "USER_2FA_ENABLED", "USER_2FA_DISABLED", "USER_2FA_CODES_REGEN", "ADMIN_PASSKEY_ADDED", "ADMIN_PASSKEY_REMOVED", "SESSION_MOVED",
];

/** Where a passkey lives, from what the browser said when it was added. */
export function passkeyPlace(transports: unknown): "device" | "phone" | "key" | null {
  const list = Array.isArray(transports) ? transports : [];
  return list.includes("internal") ? "device" : list.includes("hybrid") ? "phone" : list.some((one) => one === "usb" || one === "nfc" || one === "ble") ? "key" : null;
}

/** One count for each of the last days, oldest first, by the calendar day in East Africa. */
export function byDay(times: Date[], now: Date, days = WORK_DAYS): number[] {
  const dayOf = (at: Date) => Math.floor((at.getTime() + EAT) / DAY), today = dayOf(now), out: number[] = Array(days).fill(0);
  for (const at of times) { const i = days - 1 - (today - dayOf(at)); if (i >= 0 && i < days) out[i] += 1; }
  return out;
}

export type AdminProfile = {
  me: { fullName: string | null; email: string | null; phone: string | null; address: string | null; avatarUrl: string | null; createdAt: Date; emailVerifiedAt: Date | null; phoneVerifiedAt: Date | null };
  signIn: { password: boolean; authenticator: boolean; twoKeys: boolean; keys: Array<{ id: string; place: ReturnType<typeof passkeyPlace>; createdAt: Date }> };
  sessions: Array<{ id: string; device: string | null; startedAt: Date; lastSeenAt: Date; current: boolean; moved: boolean }>;
  events: Array<{ what: string; ok: boolean; device: string | null; at: Date }>;
  work: { days: number[]; total: number; recent: ActivityItem[] };
};

export async function readAdminProfile(db: any, userId: number, current: { sessionId?: string; ua?: string }, now = new Date()): Promise<AdminProfile | null> {
  const [idle, longest] = await Promise.all([getSessionIdleMinutes(), getRoleSessionMaxMinutes("ADMIN")]);
  const since = new Date(now.getTime() - WORK_DAYS * DAY);
  const [user, keys, rows, events, signIns, acts, recent] = await Promise.all([
    db.user.findUnique({ where: { id: userId }, select: { fullName: true, name: true, email: true, phone: true, address: true, avatarUrl: true, createdAt: true, emailVerifiedAt: true, phoneVerifiedAt: true, passwordHash: true, twoFactorEnabled: true, twoFactorMethod: true, tokensValidAfter: true } }),
    db.passkey.findMany({ where: { userId }, orderBy: { createdAt: "asc" }, select: { credentialId: true, transports: true, createdAt: true } }),
    // A session past its idle or longest time is dead even when nobody closed its row.
    db.session.findMany({
      where: { userId, revokedAt: null, lastSeenAt: { gte: new Date(now.getTime() - Math.max(1, idle) * 60_000) }, createdAt: { gte: new Date(now.getTime() - longest * 60_000) } },
      orderBy: { lastSeenAt: "desc" }, take: 20, select: { id: true, createdAt: true, lastSeenAt: true, bindUaHash: true, movedAt: true },
    }),
    db.auditLog.findMany({ where: { actorId: userId, action: { in: ACCOUNT_EVENTS } }, orderBy: { id: "desc" }, take: 12, select: { action: true, ua: true, afterJson: true, createdAt: true } }),
    db.auditLog.findMany({ where: { actorId: userId, action: "USER_LOGIN", createdAt: { gte: new Date(now.getTime() - 90 * DAY) } }, orderBy: { id: "desc" }, take: 200, select: { ua: true } }),
    db.adminAudit.findMany({ where: { adminId: userId, createdAt: { gte: since } }, orderBy: { id: "desc" }, take: 5000, select: { createdAt: true } }),
    recentAdminActivity(db, userId, 6, true),
  ]);
  if (!user) return null;

  // Sessions keep only a digest of the browser; the sign-in history has its name.
  const names = new Map<string, string>();
  for (const ua of [current.ua, ...signIns.map((row: any) => row.ua)]) { const key = uaHash(ua); if (key && !names.has(key)) names.set(key, describeDevice(ua)); }
  const after = user.tokensValidAfter ? Math.floor(new Date(user.tokensValidAfter).getTime() / 1000) * 1000 : 0;
  const authenticator = Boolean(user.twoFactorEnabled && String(user.twoFactorMethod ?? "").toUpperCase() === "TOTP");
  const days = byDay(acts.map((row: any) => row.createdAt), now);
  return {
    me: { fullName: user.fullName || user.name || null, email: user.email, phone: user.phone, address: user.address, avatarUrl: user.avatarUrl, createdAt: user.createdAt, emailVerifiedAt: user.emailVerifiedAt, phoneVerifiedAt: user.phoneVerifiedAt },
    signIn: {
      password: Boolean(user.passwordHash), authenticator, twoKeys: privileged(userId),
      keys: keys.map((key: any) => ({ id: key.credentialId, place: passkeyPlace(key.transports), createdAt: key.createdAt })),
    },
    sessions: rows.filter((row: any) => row.id === current.sessionId || new Date(row.createdAt).getTime() >= after).map((row: any) => ({
      id: row.id, device: row.id === current.sessionId ? describeDevice(current.ua) : names.get(row.bindUaHash) ?? null, startedAt: row.createdAt, lastSeenAt: row.lastSeenAt, current: row.id === current.sessionId, moved: Boolean(row.movedAt),
    })).sort((a: any, b: any) => Number(b.current) - Number(a.current)),
    events: events.map((row: any) => ({ what: row.action, ok: row.afterJson?.success !== false, device: row.ua ? describeDevice(row.ua) : null, at: row.createdAt })),
    work: { days, total: days.reduce((sum, one) => sum + one, 0), recent },
  };
}
