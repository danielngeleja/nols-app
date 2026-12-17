import { randomBytes } from "crypto";

export const PORTFOLIO_TOKEN = /^[a-f0-9]{32}$/;
export const PORTFOLIO_WINDOW_DAYS = 30;
export const PORTFOLIO_SOURCES = ["instagram", "facebook", "whatsapp", "tiktok", "website", "search", "copy", "other"] as const;

export function newPortfolioToken(): string {
  return randomBytes(16).toString("hex");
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
    if (!attributed) return false;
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

/** Long-stay reservations follow the same anonymous, reporting-only attribution. */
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
    if (!attributed) return false;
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
