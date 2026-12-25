import { randomBytes } from "crypto";
import { eventOfStay, recordEventBooking } from "./salesEventCredit.js";

export const PORTFOLIO_TOKEN = /^[a-f0-9]{32}$/;
export const PORTFOLIO_WINDOW_DAYS = 30;
export const PORTFOLIO_SOURCES = ["instagram", "facebook", "whatsapp", "tiktok", "website", "search", "copy", "qr", "other"] as const;
/** Reopening the same page inside this window is the same look, not a new open. */
export const REPEAT_OPEN_WINDOW_MS = 30 * 60_000;
export const MAX_PINNED = 6;
/** EAT has no daylight saving, so a fixed offset is exact on MySQL and MariaDB. */
export const EAT_OFFSET_HOURS = 3;
const EAT_OFFSET_MS = EAT_OFFSET_HOURS * 3_600_000;

export function newPortfolioToken(): string {
  return randomBytes(16).toString("hex");
}

export function newDistributionCode(): string {
  return randomBytes(10).toString("hex");
}

/** Crawlers and link previewers open pages too; they are not visitors. Nothing about the agent is stored. */
const BOT_AGENT = /bot|crawl|spider|slurp|preview|facebookexternalhit|whatsapp\/|discord|skype|embedly|headless|lighthouse|pingdom|uptime|curl|wget|python-requests|axios|node-fetch|go-http/i;
export function isLikelyBot(userAgent: unknown): boolean {
  const agent = typeof userAgent === "string" ? userAgent : "";
  return !agent.trim() || BOT_AGENT.test(agent);
}

/** Start of the EAT calendar day `days - 1` days before today, as a UTC instant. */
export function eatPeriodStart(days: number, now = new Date()): Date {
  const eat = new Date(now.getTime() + EAT_OFFSET_MS);
  return new Date(Date.UTC(eat.getUTCFullYear(), eat.getUTCMonth(), eat.getUTCDate() - days + 1) - EAT_OFFSET_MS);
}

/** The EAT calendar days of the period, oldest first, as YYYY-MM-DD. */
export function eatDayKeys(days: number, now = new Date()): string[] {
  const start = eatPeriodStart(days, now).getTime() + EAT_OFFSET_MS;
  return Array.from({ length: days }, (_, index) => new Date(start + index * 86_400_000).toISOString().slice(0, 10));
}

/** Name shown to guests. FIRST keeps the surname private. */
export function publicPartnerName(user: { name?: string | null; fullName?: string | null } | null | undefined, style: unknown): string {
  const full = String(user?.fullName || user?.name || "").trim();
  if (!full) return "NoLSAF partner";
  return style === "FIRST" ? full.split(/\s+/)[0] : full;
}

const NUMBER_WORDS: Record<string, string> = {
  zero: "0", oh: "0", o: "0", one: "1", two: "2", three: "3", four: "4", five: "5", six: "6", seven: "7", eight: "8", nine: "9",
  ten: "10", eleven: "11", twelve: "12", thirteen: "13", fourteen: "14", fifteen: "15", sixteen: "16", seventeen: "17", eighteen: "18", nineteen: "19",
  twenty: "2", thirty: "3", forty: "4", fifty: "5", sixty: "6", seventy: "7", eighty: "8", ninety: "9", hundred: "", thousand: "",
  sifuri: "0", sufuri: "0", ziro: "0", moja: "1", mbili: "2", tatu: "3", nne: "4", tano: "5", sita: "6", saba: "7", nane: "8", tisa: "9",
  kumi: "1", ishirini: "2", thelathini: "3", arobaini: "4", hamsini: "5", sitini: "6", sabini: "7", themanini: "8", tisini: "9", mia: "", elfu: "",
};
const WORD = Object.keys(NUMBER_WORDS).sort((a, b) => b.length - a.length).join("|");
const JOINED = new RegExp(`^(?:${WORD})+$`);

/**
 * Number words in English and Swahili turned into digits ("zero seven one two",
 * "sifuri saba moja mbili", "double five"), so a phone number spelled out is
 * found like a typed one. Digits a person typed keep their own separators, so
 * prices and years are not run together. Tens count one digit: this only finds
 * long numbers, it does not read them.
 */
export function spelledDigits(text: string): string {
  let out = "";
  let end = 0;
  let last: "word" | "digits" | null = null;
  let times = 1;
  const parts = text.toLowerCase().matchAll(/[a-z]+|\d+/g);
  for (const part of parts) {
    const token = part[0];
    const gap = text.slice(end, part.index);
    const word = JOINED.test(token);
    // "kumi na mbili", "twenty and one", "double seven": part of the same number.
    if (last === "word" && (token === "na" || token === "and")) { end = part.index! + token.length; continue; }
    if (token === "double" || token === "triple") { times = token === "double" ? 2 : 3; end = part.index! + token.length; if (!last) out += gap; continue; }
    if (!word && !/^\d+$/.test(token)) { out += `${gap}${token}`; last = null; times = 1; end = part.index! + token.length; continue; }
    const digits = word ? token.replace(new RegExp(WORD, "g"), (w) => NUMBER_WORDS[w]) : token;
    // Between a spelled number and its neighbour, only spaces and punctuation: one number.
    out += `${last && (word || last === "word") ? "" : gap}${digits.repeat(times)}`;
    last = word ? "word" : "digits";
    times = 1;
    end = part.index! + token.length;
  }
  return out + text.slice(end);
}

const MAILBOX = /(?:\b|at)(g[\s._-]*mail|hotmail|yahoo|icloud|proton[\s._-]*mail)(?=\b|dot)/i;
const SPELLED_DOT = /(dot|nukta|doti)[\s()[\]{}._-]*(com|co|tz|net|org|me|ly|link)\b|\.\s+com\b/i;

/**
 * An email or link written in words: "asha at gmail dot com", "asha (at)
 * example", "asha kwenye example nukta com". A mailbox name is enough, because
 * "my gmail is asha.m" gives the address away. "outlook" is an ordinary word,
 * so it counts only with its "dot com".
 */
export function spelledContact(note: string): "email" | "link" | null {
  if (MAILBOX.test(note) || /[([{]\s*at\s*[)\]}]/i.test(note)) return "email";
  if (!SPELLED_DOT.test(note)) return null;
  return /\b(at|kwenye)\s+\S+?[\s()[\]{}._-]*(dot|nukta|doti|\.)/i.test(note) ? "email" : "link";
}

/**
 * The welcome line is public, so it must not carry ways to book around
 * NoLSAF: no phone numbers or emails (typed or in words), handles or links.
 * The partner's page warns with the same rule: noteContacts.ts in the web app.
 */
export function checkCollectionNote(input: unknown): { ok: true; note: string | null } | { ok: false; error: string } {
  if (input == null) return { ok: true, note: null };
  if (typeof input !== "string") return { ok: false, error: "Invalid note" };
  const note = input.replace(/<[^>]*>/g, "").replace(/\s+/g, " ").trim();
  if (!note) return { ok: true, note: null };
  if (note.length > 280) return { ok: false, error: "Keep the note to 280 characters." };
  const digits = spelledDigits(note).replace(/[\s().+-]/g, "");
  if (/\d{7,}/.test(digits) || /@|https?:|www\.|\.(com|co|tz|net|org|me|ly|link)\b/i.test(note) || spelledContact(note)) {
    return { ok: false, error: "Leave out phone numbers, emails, handles and links, also when written in words. Guests book on NoLSAF." };
  }
  return { ok: true, note };
}

/** The note as guests see it. One saved before a rule existed is held back until the partner fixes it. */
export function publicNote(saved: unknown): string | null {
  const checked = checkCollectionNote(saved);
  return checked.ok ? checked.note : null;
}

/** Reporting only: a portfolio visit cannot change the booking or commission. */
export async function recordPortfolioBooking(db: any, token: unknown, bookingId: number): Promise<boolean> {
  if (typeof token !== "string" || !PORTFOLIO_TOKEN.test(token) || !Number.isSafeInteger(bookingId)) return false;
  try {
    const visit = await db.salesPortfolioVisit.findUnique({ where: { token } });
    if (!(visit?.partnerId > 0) || Date.now() - new Date(visit.firstOpenedAt).getTime() > PORTFOLIO_WINDOW_DAYS * 86_400_000) return false;
    const booking = await db.booking.findUnique({ where: { id: bookingId }, select: { propertyId: true, userId: true } });
    if (!booking) return false;
    if (booking.userId) {
      const partner = await db.salesPartnerProfile.findUnique({ where: { id: visit.partnerId }, select: { userId: true } });
      if (partner?.userId === booking.userId) return false;
    }
    const attributed = await db.propertySalesAttribution.findFirst({
      where: { propertyId: booking.propertyId, salesPartnerId: visit.partnerId, status: { in: ["VERIFIED", "ACTIVE"] } },
      select: { id: true },
    });
    // A NoLSAF pick in the partner's collection counts too; whether it earns is
    // decided later, at payment, by lib/salesDistributionReferral.ts.
    const picked = attributed ? null : await db.salesPortfolioItem.findFirst({
      where: { partnerId: visit.partnerId, propertyId: booking.propertyId, added: true },
      select: { id: true },
    });
    // A stay opened from an event page the partner shared counts as well.
    const event = await eventOfStay(db, visit.id, booking.propertyId);
    if (!attributed && !picked && !event) return false;
    const opened = await db.salesPortfolioPropertyOpen.findFirst({
      where: { visitId: visit.id, partnerId: visit.partnerId, propertyId: booking.propertyId },
      select: { id: true },
    });
    if (!opened) return false;
    await db.salesPortfolioBooking.create({
      data: { bookingId, visitId: visit.id, partnerId: visit.partnerId, propertyId: booking.propertyId },
    });
    if (event) await recordEventBooking(db, { bookingId, ...event, visitId: visit.id, partnerId: visit.partnerId, propertyId: booking.propertyId });
    return true;
  } catch (error: any) {
    if (error?.code !== "P2002") console.warn("[sales-distribution] booking report unavailable:", error?.message || String(error));
    return false;
  }
}

/** Long-stay reservations follow the same anonymous attribution: signed homes and long-stay picks. */
export async function recordPortfolioTenancy(db: any, token: unknown, tenancyId: number): Promise<boolean> {
  if (typeof token !== "string" || !PORTFOLIO_TOKEN.test(token) || !Number.isSafeInteger(tenancyId)) return false;
  try {
    const visit = await db.salesPortfolioVisit.findUnique({ where: { token } });
    if (!(visit?.partnerId > 0) || Date.now() - new Date(visit.firstOpenedAt).getTime() > PORTFOLIO_WINDOW_DAYS * 86_400_000) return false;
    const tenancy = await db.tenancy.findUnique({ where: { id: tenancyId }, select: { propertyId: true, tenantId: true } });
    if (!tenancy) return false;
    const partner = await db.salesPartnerProfile.findUnique({ where: { id: visit.partnerId }, select: { userId: true } });
    if (partner?.userId === tenancy.tenantId) return false;
    const attributed = await db.propertySalesAttribution.findFirst({
      where: { propertyId: tenancy.propertyId, salesPartnerId: visit.partnerId, status: { in: ["VERIFIED", "ACTIVE"] } }, select: { id: true },
    });
    // A long-stay pick counts too; whether it earns is decided at move-in by
    // lib/salesDistributionLongStay.ts.
    const picked = attributed ? null : await db.salesPortfolioItem.findFirst({
      where: { partnerId: visit.partnerId, propertyId: tenancy.propertyId, added: true }, select: { id: true },
    });
    if (!attributed && !picked) return false;
    const opened = await db.salesPortfolioPropertyOpen.findFirst({
      where: { visitId: visit.id, partnerId: visit.partnerId, propertyId: tenancy.propertyId }, select: { id: true },
    });
    if (!opened) return false;
    await db.salesPortfolioTenancy.create({ data: { tenancyId, visitId: visit.id, partnerId: visit.partnerId, propertyId: tenancy.propertyId } });
    return true;
  } catch (error: any) {
    if (error?.code !== "P2002") console.warn("[sales-distribution] reservation report unavailable:", error?.message || String(error));
    return false;
  }
}

export function bookingOutcome(status: string): "completed" | "confirmed" | "unfinished" | "cancelled" {
  const value = status.toUpperCase();
  if (value === "CHECKED_OUT") return "completed";
  if (["CONFIRMED", "PENDING_CHECKIN", "CHECKED_IN"].includes(value)) return "confirmed";
  if (["CANCELED", "CANCELLED", "NO_SHOW", "EXPIRED"].includes(value)) return "cancelled";
  return "unfinished";
}
