import { Fingerprint, KeyRound, Mail, Phone, ShieldCheck, type LucideIcon } from "lucide-react";
import type { AdminActivity } from "@/lib/adminActivity";

export type PasskeyPlace = "device" | "phone" | "key" | null;
export type AdminProfile = {
  me: { fullName: string | null; email: string | null; phone: string | null; address: string | null; avatarUrl: string | null; createdAt: string; emailVerifiedAt: string | null; phoneVerifiedAt: string | null };
  signIn: { password: boolean; authenticator: boolean; twoKeys: boolean; keys: Array<{ id: string; place: PasskeyPlace; createdAt: string }> };
  sessions: Array<{ id: string; device: string | null; startedAt: string; lastSeenAt: string; current: boolean; moved: boolean }>;
  events: Array<{ what: string; ok: boolean; device: string | null; at: string }>;
  work: { days: number[]; total: number; recent: AdminActivity[] };
};
export type Asked = "details" | "password" | "passkeys" | "authenticator" | "email" | "phone";
/** good: done. warn: needs you. quiet: a choice, nothing is wrong. */
export type Lock = { key: Asked; label: string; said: string; state: "good" | "warn" | "quiet"; Icon: LucideIcon };

const eat = (options: Intl.DateTimeFormatOptions) => (value: string | Date) => new Date(value).toLocaleString("en-GB", { timeZone: "Africa/Dar_es_Salaam", ...options });
export const day = eat({ day: "numeric", month: "short", year: "numeric" });
const time = eat({ hour: "2-digit", minute: "2-digit" }), shortDay = eat({ day: "numeric", month: "short" });

/** "Today, 23:22" or "3 Dec, 10:05", always East Africa Time. */
export function when(value: string, now = new Date()): string {
  const on = day(value) === day(now) ? "Today" : day(value) === day(new Date(now.getTime() - 864e5)) ? "Yesterday" : shortDay(value);
  return `${on}, ${time(value)}`;
}

/** The number with its country code, or null when it cannot be one. A local number is Tanzanian. */
export function fullPhone(value: string): string | null {
  const raw = value.replace(/[\s().-]/g, "").replace(/^00/, "+");
  const next = raw.startsWith("+") ? raw : /^0\d{9}$/.test(raw) ? `+255${raw.slice(1)}` : /^[67]\d{8}$/.test(raw) ? `+255${raw}` : /^255\d{9}$/.test(raw) ? `+${raw}` : "";
  return /^\+[1-9]\d{7,14}$/.test(next) ? next : null;
}

export const PLACES: Record<string, string> = { device: "Fingerprint, face or screen lock", phone: "On a phone", key: "Security key" };

/** The ways that lead to this account, each with what it says about itself. */
export function locks({ me, signIn }: AdminProfile): Lock[] {
  const keys = signIn.keys.length, enough = signIn.twoKeys ? keys >= 2 : keys > 0 && (keys > 1 || signIn.authenticator);
  const contact = (value: string | null, verified: string | null): Pick<Lock, "said" | "state"> => (!value ? { said: "Add", state: "warn" } : verified ? { said: value, state: "good" } : { said: "Verify it", state: "warn" });
  return [
    { key: "passkeys", label: "Passkeys", said: !keys ? "Add one" : enough ? `${keys} saved` : "Add a spare", state: enough ? "good" : "warn", Icon: Fingerprint },
    { key: "authenticator", label: "Authenticator app", said: signIn.authenticator ? "On" : "Off", state: signIn.authenticator ? "good" : keys ? "quiet" : "warn", Icon: ShieldCheck },
    { key: "password", label: "Password", said: signIn.password ? "Set" : "Set one", state: signIn.password ? "good" : "warn", Icon: KeyRound },
    { key: "email", label: "Email", ...contact(me.email, me.emailVerifiedAt), Icon: Mail },
    // A number without its country code may not receive codes.
    { key: "phone", label: "Phone", ...(me.phone && !me.phone.startsWith("+") && !/^255\d{9}$/.test(me.phone) ? { said: "Add country code", state: "warn" as const } : contact(me.phone, me.phoneVerifiedAt)), Icon: Phone },
  ];
}

const EVENTS: Record<string, string> = {
  USER_LOGIN: "Signed in", USER_PASSWORD_CHANGE: "Changed the password", USER_PASSWORD_CHANGE_FAILED: "Password change refused", USER_PROFILE_UPDATE: "Changed the details", CONTACT_CHANGED: "Changed a contact",
  USER_SESSION_REVOKE: "Signed out a device", USER_SESSION_REVOKE_OTHERS: "Signed out other devices", USER_2FA_ENABLED: "Turned on the authenticator", USER_2FA_DISABLED: "Turned off the authenticator", USER_2FA_CODES_REGEN: "Made new backup codes",
  ADMIN_PASSKEY_ADDED: "Added a passkey", ADMIN_PASSKEY_REMOVED: "Removed a passkey", SESSION_MOVED: "Session used from a new place",
};
/** The account's own story: signing out is not news. */
export function story(events: AdminProfile["events"], take = 6) {
  return events.filter((one) => EVENTS[one.what]).slice(0, take).map((one) => ({ ...one, said: one.what === "USER_LOGIN" && !one.ok ? "Sign-in refused" : EVENTS[one.what], hot: !one.ok || one.what === "SESSION_MOVED" || one.what === "USER_PASSWORD_CHANGE_FAILED" }));
}

/** What went wrong, in the API's own words when it has any. */
export function whyNot(error: unknown): string {
  const body = (error as { response?: { data?: { error?: unknown; message?: unknown; attemptsRemaining?: number; reasons?: string[]; details?: { reasons?: string[] } } } })?.response?.data;
  // The password rules say exactly what is missing; that is worth more than the headline.
  const reasons = body?.reasons ?? body?.details?.reasons;
  if (Array.isArray(reasons) && reasons.length) return reasons.join(" ");
  const said = typeof body?.error === "string" ? body.error : typeof body?.message === "string" ? body.message : null;
  if (!said) return "That did not work. Check the connection and try again.";
  return typeof body?.attemptsRemaining === "number" ? `${said} ${body.attemptsRemaining} left.` : said;
}
