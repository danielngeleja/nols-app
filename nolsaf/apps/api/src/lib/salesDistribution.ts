import { randomBytes } from "crypto";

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

/**
 * The welcome line is public, so it must not carry ways to book around
 * NoLSAF: no phone numbers, emails, handles or links.
 */
export function checkCollectionNote(input: unknown): { ok: true; note: string | null } | { ok: false; error: string } {
  if (input == null) return { ok: true, note: null };
  if (typeof input !== "string") return { ok: false, error: "Invalid note" };
  const note = input.replace(/<[^>]*>/g, "").replace(/\s+/g, " ").trim();
  if (!note) return { ok: true, note: null };
  if (note.length > 280) return { ok: false, error: "Keep the note to 280 characters." };
  const digits = note.replace(/[\s().+-]/g, "");
  if (/\d{7,}/.test(digits) || /@|https?:|www\.|\.(com|co|tz|net|org|me|ly|link)\b/i.test(note)) {
    return { ok: false, error: "Leave out phone numbers, emails, handles and links. Guests book on NoLSAF." };
  }
  return { ok: true, note };
}

/** Reporting only: a portfolio visit cannot change the booking or commission. */
export async function recordPortfolioBooking(db: any, token: unknown, bookingId: number): Promise<boolean> {
  if (typeof token !== "string" || !PORTFOLIO_TOKEN.test(token) || !Number.isSafeInteger(bookingId)) return false;
  try {
    const visit = await db.salesPortfolioVisit.findUnique({ where: { token } });
    if (!visit || Date.now() - new Date(visit.firstOpenedAt).getTime() > PORTFOLIO_WINDOW_DAYS * 86_400_000) return false;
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
    if (!attributed && !picked) return false;
    const opened = await db.salesPortfolioPropertyOpen.findFirst({
      where: { visitId: visit.id, partnerId: visit.partnerId, propertyId: booking.propertyId },
      select: { id: true },
    });
    if (!opened) return false;
    await db.salesPortfolioBooking.create({
      data: { bookingId, visitId: visit.id, partnerId: visit.partnerId, propertyId: booking.propertyId },
    });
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
    if (!visit || Date.now() - new Date(visit.firstOpenedAt).getTime() > PORTFOLIO_WINDOW_DAYS * 86_400_000) return false;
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
