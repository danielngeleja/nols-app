/**
 * Where each of an owner's monthly homes stands, for the owner's long-stay
 * pages: listed, inspected, open to tenants, let. The same facts decide whether
 * a tenant may reserve (offerService.ts), so the page never promises more.
 */
import { addonLines, addonRoomLabel, takesMonthly, termsForLine } from "./leaseBlock.js";
import { publicAddonOffer } from "./addon.js";
import { computeLongStayQuote, longStayOpen } from "./fees.js";
import { inspectionCurrent } from "./inspection.js";
import { currentLongStayRates, landlordGate, publicLongStayView, rentForTerm, rowToTerms, todayInEat } from "./listing.js";
import { TENANCY_DATE_HOLD_STATUSES } from "./tenancyState.js";

export type HomeStage = "REVIEW" | "TERMS" | "INSPECTION" | "CLOSED" | "OPEN" | "FULL";
const day = (value: Date | string | null | undefined) => (value ? new Date(value).toISOString().slice(0, 10) : null);

/** The visit that matters now: a current pass, else the newest visit. `visits` are newest first, cancelled ones left out. */
export function inspectionNow(visits: any[], today: string) {
  const passed = visits.filter((v) => v.status === "PASSED")
    .sort((a, b) => new Date(b.reviewedAt ?? 0).getTime() - new Date(a.reviewedAt ?? 0).getTime())[0];
  if (inspectionCurrent(passed, today)) return { state: "PASSED", ref: passed.publicRef, validUntil: day(passed.validUntil), dueBy: null, corrected: false };
  const latest = visits[0];
  if (!latest) return { state: "REQUESTED", ref: null, validUntil: null, dueBy: null, corrected: false };
  return {
    state: latest.status === "PASSED" ? "EXPIRED" : latest.status,
    ref: latest.publicRef,
    validUntil: null,
    dueBy: latest.status === "ASSIGNED" && latest.dueBy ? todayInEat(new Date(latest.dueBy)) : null,
    corrected: Boolean(latest.corrections?.length),
  };
}

function firstMonth(terms: any, line: any, rates: any) {
  try {
    const own = termsForLine(terms, line);
    const quote = computeLongStayQuote({
      monthlyRent: rentForTerm(own, own.minTermMonths), termMonths: own.minTermMonths,
      upfrontMonths: own.upfrontMonths, currency: own.currency, rates,
    });
    return { rent: quote.monthlyRent, commission: quote.landlordCommission, payout: quote.landlordPayout, direct: quote.balanceDue, directMonths: quote.upfrontMonths - 1, termMonths: quote.termMonths };
  } catch {
    return null; // Older terms the calculator no longer accepts: show the home without an estimate.
  }
}

export async function ownerMonthlyHomes(db: any, ownerId: number, today = todayInEat()) {
  const rows = await db.property.findMany({
    where: { ownerId, status: { not: "DRAFT" }, OR: [{ rentalMode: "LONG_STAY" }, { longStayListing: { is: { kind: "ADDON" } } }] },
    orderBy: { id: "desc" },
    take: 100,
    select: { id: true, nrmsBookingKey: true, title: true, status: true, photos: true, district: true, regionName: true, rentalMode: true, roomsSpec: true, longStayListing: true },
  });
  if (!rows.length) return { homes: [], bookingsOpen: longStayOpen(), account: null };
  const ids = rows.map((r: any) => r.id);
  const [visits, tenancies, rates, gate] = await Promise.all([
    db.longStayInspection.findMany({
      where: { propertyId: { in: ids }, status: { not: "CANCELLED" } }, orderBy: { id: "desc" },
      select: { propertyId: true, publicRef: true, status: true, dueBy: true, validUntil: true, reviewedAt: true, corrections: { where: { ownerId }, select: { id: true }, take: 1 } },
    }),
    db.tenancy.findMany({ where: { propertyId: { in: ids }, status: { in: TENANCY_DATE_HOLD_STATUSES } }, select: { propertyId: true, roomCode: true, status: true, endDate: true } }),
    currentLongStayRates(db),
    landlordGate(db, ownerId),
  ]);
  const closed = !longStayOpen() || !gate.granted || gate.paused;

  const present = async (row: any) => {
    const listing = row.longStayListing;
    const terms = rowToTerms(listing);
    const lines = addonLines(listing);
    const held = tenancies.filter((t: any) => t.propertyId === row.id);
    const inspection = inspectionNow(visits.filter((v: any) => v.propertyId === row.id), today);
    const units = (lines ?? [null]).map((line, index) => {
      const mine = held.filter((t: any) => !line || (t.roomCode ? t.roomCode.toLowerCase() === line.roomCode.toLowerCase() : index === 0));
      const total = line?.maxLeases ?? 1;
      return {
        label: line ? addonRoomLabel(row.roomsSpec, line.roomCode) : "Whole home",
        code: line?.roomCode ?? null, total, let: Math.min(total, mine.length),
        firstMonth: terms ? firstMonth(terms, line, rates) : null,
        monthlyRent: terms ? termsForLine(terms, line).monthlyRent : null,
        freeFrom: null as string | null,
      };
    });
    const stage: HomeStage = row.status !== "APPROVED" || !takesMonthly(row) ? "REVIEW"
      : terms?.currency !== "TZS" ? "TERMS"
      : inspection.state !== "PASSED" ? "INSPECTION"
      : closed ? "CLOSED"
      : units.every((u) => u.let >= u.total) ? "FULL" : "OPEN";
    if (stage === "OPEN" || stage === "FULL") {
      if (!lines && row.rentalMode === "LONG_STAY") units[0].freeFrom = publicLongStayView(listing, held, today)?.availableFrom ?? null;
      else {
        // The shared calendar counts nightly bookings too, so it decides the date.
        const offer = await publicAddonOffer(db, row.id, listing, row.roomsSpec, today).catch(() => null);
        units.forEach((u) => { u.freeFrom = offer?.options.find((o: any) => (o.room?.code ?? null) === u.code)?.availableFrom ?? null; });
      }
    }
    return {
      id: row.id, key: row.nrmsBookingKey, title: row.title, photo: Array.isArray(row.photos) ? row.photos.find((p: any) => typeof p === "string" && p.trim()) ?? null : null,
      district: row.district ?? null, regionName: row.regionName ?? null,
      kind: row.rentalMode === "LONG_STAY" ? "HOME" : "ADDON",
      listingStatus: row.status, addonStatus: listing?.kind === "ADDON" ? listing.addonStatus ?? null : null, note: listing?.addonNote ?? null,
      currency: terms?.currency ?? null, minTermMonths: terms?.minTermMonths ?? null,
      stage, inspection, units,
    };
  };
  const homes: Awaited<ReturnType<typeof present>>[] = [];
  // A few at a time: each open home reads its calendar.
  for (let i = 0; i < rows.length; i += 5) homes.push(...await Promise.all(rows.slice(i, i + 5).map(present)));
  return { homes, bookingsOpen: longStayOpen(), account: gate.paused ? "PAUSED" : gate.granted ? "ON" : "OFF" };
}
