/**
 * Messages the team sends to whole groups of users. Who may receive what:
 *
 *   NOTICE    something people must know, such as a policy change. Everyone in the group.
 *   GREETING  such as New Year. In the app for everyone. By SMS to partners who did
 *             not stop them, and to guests only when they said yes to offers and news.
 *   OFFER     only people who said yes to offers and news, in the app and by SMS.
 *
 * The privacy policy (3.4) promises consent before marketing, so these rules are
 * the only way a name gets on a list. They are read again just before each SMS.
 */
import { createHash, randomBytes } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { mergeNotificationPrefs } from "./notificationPrefs.js";
import { canonicalGuestPhone } from "./guestSmsCampaigns.js";

export const MESSAGE_KINDS = ["NOTICE", "GREETING", "OFFER"] as const;
export type MessageKind = (typeof MESSAGE_KINDS)[number];
export const USER_GROUPS = ["GUESTS", "OWNERS", "DRIVERS", "OPERATORS", "PARTNERS"] as const;
export type UserGroup = (typeof USER_GROUPS)[number];
export type SmsReason = "NO_PHONE" | "NOT_AGREED" | "STOPPED";

export const SMS_TEXT_MAX = 320;
/** SMS only go out in the day, East Africa Time. */
export const SMS_HOURS = { from: 8, to: 20 };

const ROLES: Record<string, UserGroup> = { CUSTOMER: "GUESTS", USER: "GUESTS", OWNER: "OWNERS", DRIVER: "DRIVERS", AGENT: "OPERATORS", SALES_EXECUTIVE: "PARTNERS" };
export const groupOfRole = (role: string): UserGroup | null => ROLES[role] ?? null;

export const readGroups = (value: string): UserGroup[] => USER_GROUPS.filter((group) => value.split(",").includes(group));

/** Regions are written both as "Dar es Salaam" and "DAR-ES-SALAAM"; the database ignores capitals. */
const regionKey = (region: string) => region.trim().toLowerCase().replace(/[\s-]+/g, " ");
const regionIn = (region: string) => ({ in: [regionKey(region), regionKey(region).replace(/ /g, "-")] });

const WHERE: Record<UserGroup, (region: string | null) => Prisma.UserWhereInput> = {
  // A guest belongs to a region by having stayed there.
  GUESTS: (region) => ({ role: { in: ["CUSTOMER", "USER"] }, ...(region ? { bookings: { some: { status: { notIn: ["NEW", "CANCELED", "CANCELLED"] }, property: { regionName: regionIn(region) } } } } : {}) }),
  OWNERS: (region) => ({ role: "OWNER", ...(region ? { properties: { some: { regionName: regionIn(region), status: "APPROVED" } } } : {}) }),
  DRIVERS: (region) => ({ role: "DRIVER", ...(region ? { region: regionIn(region) } : {}) }),
  // Their areas are a JSON list, read in inRegion().
  OPERATORS: () => ({ role: "AGENT", agentProfile: { is: { status: "ACTIVE" } } }),
  PARTNERS: (region) => ({ role: "SALES_EXECUTIVE", salesPartnerProfile: { is: { status: "ACTIVE", ...(region ? { region: regionIn(region) } : {}) } } }),
};

export type Audience = { groups: UserGroup[]; region: string | null; activeDays: number | null };

export function audienceWhere({ groups, region, activeDays }: Audience, now = new Date()): Prisma.UserWhereInput {
  return {
    deletedAt: null,
    suspendedAt: null,
    AND: [
      { OR: [{ isDisabled: false }, { isDisabled: null }] },
      { OR: groups.map((group) => WHERE[group](region)) },
      ...(activeDays ? [{ sessions: { some: { lastSeenAt: { gte: new Date(now.getTime() - activeDays * 86_400_000) } } } }] : []),
    ],
  };
}

export const PERSON = { id: true, role: true, phone: true, notificationPrefs: true, agentProfile: { select: { areasOfOperation: true } } } satisfies Prisma.UserSelect;
export type Person = { id: number; role: string; phone: string | null; notificationPrefs: unknown; agentProfile?: { areasOfOperation: unknown } | null };

/** An operator's areas are free text in a list; everyone else was matched by the query. */
export function inRegion(person: Person, region: string | null): boolean {
  if (!region || person.role !== "AGENT") return true;
  const areas = Array.isArray(person.agentProfile?.areasOfOperation) ? person.agentProfile.areasOfOperation : [];
  return areas.some((area) => regionKey(String(typeof area === "object" && area ? (area as any).region ?? (area as any).name ?? "" : area)) === regionKey(region));
}

/** Why this person may not get this kind of SMS, or null when they may. */
export function smsRefusal(person: Pick<Person, "role" | "notificationPrefs">, kind: MessageKind): Exclude<SmsReason, "NO_PHONE"> | null {
  if (kind === "NOTICE") return null;
  const prefs = mergeNotificationPrefs(person.notificationPrefs);
  // Stop turns both off, so a later yes to offers counts again.
  if (kind === "OFFER") return prefs.promotions ? null : prefs.greetings ? "NOT_AGREED" : "STOPPED";
  if (!prefs.greetings) return "STOPPED";
  return groupOfRole(person.role) === "GUESTS" && !prefs.promotions ? "NOT_AGREED" : null;
}

export type Place = { group: UserGroup; inApp: boolean; phone: string | null; reason: SmsReason | null };

/** How one person is reached, or null when this message is not for them at all. */
export function placeFor(person: Person, message: { kind: MessageKind; inApp: boolean; sms: boolean; region: string | null }): Place | null {
  const group = groupOfRole(person.role);
  if (!group || !inRegion(person, message.region)) return null;
  const inApp = message.inApp && (message.kind !== "OFFER" || mergeNotificationPrefs(person.notificationPrefs).promotions);
  const phone = canonicalGuestPhone(person.phone);
  const reason = !message.sms ? null : smsRefusal(person, message.kind) ?? (phone ? null : "NO_PHONE");
  return { group, inApp, phone: message.sms && !reason ? phone : null, reason };
}

/** What the admin sees before sending. */
export function countPeople(people: Person[], message: Parameters<typeof placeFor>[1]) {
  const groups = Object.fromEntries(USER_GROUPS.map((group) => [group, 0])) as Record<UserGroup, number>;
  const left = { NO_PHONE: 0, NOT_AGREED: 0, STOPPED: 0 };
  let inApp = 0, reached = 0;
  const phones = new Set<string>();
  for (const person of people) {
    const place = placeFor(person, message);
    if (!place) continue;
    if (place.reason) left[place.reason] += 1;
    if (place.inApp) inApp += 1;
    if (place.phone) phones.add(place.phone);
    if (place.inApp || place.phone) { reached += 1; groups[place.group] += 1; }
  }
  return { people: reached, inApp, sms: phones.size, groups, left };
}

const GSM = /^[@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞ ÆæßÉ!"#¤%&'()*+,\-./0-9:;<=>?¡A-ZÄÖÑÜ§¿a-zäöñüà]*$/;
const GSM_LONG = /[\^{}\\[\]~|€]/g;

/** How many SMS one text is charged as. A sign outside the basic set halves the room. */
export function smsParts(text: string): { parts: number; length: number; plain: boolean } {
  const bare = text.replace(GSM_LONG, "");
  const plain = GSM.test(bare), length = plain ? text.length + (text.length - bare.length) : text.length;
  const [one, more] = plain ? [160, 153] : [70, 67];
  return { parts: length <= one ? (length ? 1 : 0) : Math.ceil(length / more), length, plain };
}

const ALPHABET = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789";
export const STOP_CODE = /^[a-zA-Z2-9]{10}$/;
export const newStopCode = (): string => { let code = ""; while (code.length < 10) for (const byte of randomBytes(16)) if (byte < 216 && code.length < 10) code += ALPHABET[byte % 54]; return code; };

function stopHost(): string {
  const raw = process.env.FRONTEND_URL || process.env.WEB_ORIGIN || process.env.APP_ORIGIN || "https://nolsaf.com";
  return String(raw).split(",")[0].trim().replace(/^https?:\/\/(www\.)?/, "").replace(/\/.*$/, "") || "nolsaf.com";
}

/** An offer always says how to stop it. A greeting is only a wish, so it carries no such words; the Greetings switch is in the account. */
export const smsBody = (text: string, kind: MessageKind, stopCode: string | null): string =>
  kind !== "OFFER" || !stopCode ? text : `${text} Acha/Stop: ${stopHost()}/stop/${stopCode}`;

export const smsSample = (text: string, kind: MessageKind): string => smsBody(text, kind, "a".repeat(10));

export function inSmsHours(now = new Date()): boolean {
  const hour = (now.getUTCHours() + 3) % 24;
  return hour >= SMS_HOURS.from && hour < SMS_HOURS.to;
}

/** Fingerprint of exactly what is approved, so a passkey signs this message and no other. */
export const messageBinding = (m: { reference: string; kind: string; title: string; body: string; smsText: string | null; inApp: boolean; groups: string; region: string | null; activeDays: number | null; sendAt: Date }): string =>
  createHash("sha256").update(JSON.stringify([m.reference, m.kind, m.title, m.body, m.smsText, m.inApp, m.groups, m.region, m.activeDays, m.sendAt.toISOString()])).digest("hex");

/** The inbox row, written the way each group's own inbox reads it. */
export function inboxRow(userId: number, group: UserGroup, message: { reference: string; kind: string; title: string; body: string }): Prisma.NotificationCreateManyInput {
  return {
    userId,
    ownerId: group === "OWNERS" ? userId : null,
    title: message.title,
    body: message.body,
    unread: true,
    type: group === "PARTNERS" ? "sales" : "system",
    meta: { notificationKind: "admin_message", userMessage: message.reference, messageKind: message.kind, ...(group === "OPERATORS" ? { recipientRole: "AGENT" } : {}) },
  };
}
