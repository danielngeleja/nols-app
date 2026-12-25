/**
 * Distribution reporting across many Sales Partners: the admin monitor
 * (every partner) and a Regional lead's view (their region's partners).
 * Same anonymous tables and definitions as the partner's own report
 * (docs/SALES_DISTRIBUTION.md); days are EAT calendar days.
 */
import { Prisma } from "@prisma/client";
import { bookingOutcome, eatDayKeys, eatPeriodStart, publicPartnerName } from "./salesDistribution.js";
import { DEFAULT_SALES_LINES, SALES_LINES, SALES_LINE_LABELS, parseSalesLines, type SalesLine } from "./salesLines.js";

type Outcomes = { completed: number; confirmed: number; unfinished: number; cancelled: number };
type Reservations = { requested: number; active: number; closed: number; cancelled: number };
export type CollectionState = "LIVE" | "OFF" | "PAUSED" | "NOT_SHARED";

const emptyOutcomes = (): Outcomes => ({ completed: 0, confirmed: 0, unfinished: 0, cancelled: 0 });
const emptyReservations = (): Reservations => ({ requested: 0, active: 0, closed: 0, cancelled: 0 });

export function tenancyOutcome(status: string): keyof Reservations {
  const value = String(status || "").toUpperCase();
  if (["ACTIVE", "ENDING"].includes(value)) return "active";
  if (["CLOSED", "COMPLETED"].includes(value)) return "closed";
  if (["CANCELLED", "CANCELED", "EXPIRED", "DECLINED"].includes(value)) return "cancelled";
  return "requested";
}

export function collectionState(profile: { distributionCode?: string | null; distributionEnabled?: boolean | null; distributionPausedAt?: Date | null }): CollectionState {
  if (profile.distributionPausedAt) return "PAUSED";
  if (!profile.distributionCode) return "NOT_SHARED";
  return profile.distributionEnabled === false ? "OFF" : "LIVE";
}

type LineRow = { line: SalesLine; label: string; partners: number; opens: number; starts: number; completed: number; earnedTzs: number | null };

/** Tour activity per partner. Empty when the tour tables are not there yet. */
async function tourActivity(db: any, where: Record<string, unknown>, since: Date) {
  try {
    const [inCollection, opens, booked] = await Promise.all([
      db.salesPortfolioTour.groupBy({ by: ["partnerId"], where, _count: { id: true } }),
      db.salesPortfolioTourOpen.groupBy({ by: ["partnerId"], where: { ...where, openedAt: { gte: since } }, _count: { id: true } }),
      db.salesPortfolioTourBooking.findMany({ where: { ...where, createdAt: { gte: since } }, select: { tourBookingId: true, partnerId: true } }),
    ]);
    const statuses = booked.length
      ? await db.tourBooking.findMany({ where: { id: { in: booked.map((b: any) => b.tourBookingId) } }, select: { id: true, status: true } })
      : [];
    return { inCollection, opens, booked, statuses };
  } catch {
    return { inCollection: [], opens: [], booked: [], statuses: [] };
  }
}

/** Tour opens and bookings per channel. Empty when the tour tables are not there yet. */
async function tourSources(db: any, since: Date, scope: (column: string) => Prisma.Sql): Promise<any[]> {
  try {
    return await db.$queryRaw`
      SELECT 'tourOpens' AS kind, COALESCE(v.source, 'direct') AS source, COUNT(*) AS total FROM sales_portfolio_tour_open t JOIN sales_portfolio_visit v ON v.id = t.visitId WHERE t.openedAt >= ${since} ${scope("t.partnerId")} GROUP BY 2
      UNION ALL SELECT 'tourBookings', COALESCE(v.source, 'direct'), COUNT(*) FROM sales_portfolio_tour_booking b JOIN sales_portfolio_visit v ON v.id = b.visitId WHERE b.createdAt >= ${since} ${scope("b.partnerId")} GROUP BY 2`;
  } catch {
    return [];
  }
}

/** Collection opens of stays and of monthly homes, apart. */
async function propertyOpensByMode(db: any, since: Date, scope: Prisma.Sql): Promise<{ nightly: number; longStay: number }> {
  try {
    const rows = await db.$queryRaw`
      SELECT p.rentalMode AS mode, COUNT(*) AS total FROM sales_portfolio_property_open o JOIN property p ON p.id = o.propertyId
      WHERE o.openedAt >= ${since} ${scope} GROUP BY 1`;
    let nightly = 0, longStay = 0;
    for (const row of rows as any[]) {
      if (String(row.mode).toUpperCase() === "LONG_STAY") longStay += Number(row.total);
      else nightly += Number(row.total);
    }
    return { nightly, longStay };
  } catch {
    return { nightly: 0, longStay: 0 };
  }
}

/** Each partner's lines. Before the lines column exists, everyone sells the default lines. */
async function linesByPartner(db: any, ids: number[]): Promise<Map<number, SalesLine[]>> {
  const out = new Map<number, SalesLine[]>();
  if (!ids.length) return out;
  try {
    const rows = await db.salesPartnerProfile.findMany({ where: { id: { in: ids } }, select: { id: true, salesLines: true } });
    for (const row of rows) out.set(row.id, parseSalesLines(row.salesLines));
  } catch {
    // Column not there yet.
  }
  for (const id of ids) if (!out.has(id)) out.set(id, [...DEFAULT_SALES_LINES]);
  return out;
}

/** Collection referral earnings in the period by line (not reversed). */
async function earnedByLine(db: any, ids: number[] | null, since: Date): Promise<Record<SalesLine, number>> {
  const out: Record<SalesLine, number> = { STAYS: 0, LONG_STAY: 0, TOURS: 0 };
  try {
    const rows = await db.salesCommission.groupBy({
      by: ["type"],
      where: {
        type: { in: Object.keys(LINE_OF_REFERRAL) }, status: { not: "REVERSED" }, reversalOfId: null, earnedAt: { gte: since },
        ...(ids ? { salesPartnerId: { in: ids } } : {}),
      },
      _sum: { commissionAmount: true },
    });
    for (const row of rows) {
      const line = LINE_OF_REFERRAL[String(row.type)];
      if (line) out[line] += Number(row._sum?.commissionAmount || 0);
    }
  } catch {
    // Leave zeros.
  }
  return out;
}

const LINE_OF_REFERRAL: Record<string, SalesLine> = { DISTRIBUTION_REFERRAL: "STAYS", DISTRIBUTION_LONG_STAY: "LONG_STAY", DISTRIBUTION_TOUR: "TOURS" };

export function tourOutcome(status: string): keyof Outcomes {
  const value = String(status || "").toUpperCase();
  if (value === "COMPLETED") return "completed";
  if (["CANCELED", "CANCELLED", "REFUNDED"].includes(value)) return "cancelled";
  if (value === "PENDING_PAYMENT") return "unfinished";
  return "confirmed";
}

/**
 * `partnerIds` null means every partner. An empty list means nobody.
 * `withEarnings` adds referral money per line: the admin monitor only, never a regional lead.
 */
export async function networkReport(db: any, { partnerIds, days, now = new Date(), withEarnings = false }: { partnerIds: number[] | null; days: number; now?: Date; withEarnings?: boolean }) {
  const since = eatPeriodStart(days, now);
  const keys = eatDayKeys(days, now);
  const scope = (column: string) => partnerIds ? Prisma.sql`AND ${Prisma.raw(column)} IN (${Prisma.join(partnerIds.length ? partnerIds : [-1])})` : Prisma.empty;
  const where = partnerIds ? { partnerId: { in: partnerIds } } : {};

  const profiles = await db.salesPartnerProfile.findMany({
    where: partnerIds ? { id: { in: partnerIds } } : { status: { in: ["ACTIVE", "SUSPENDED"] } },
    select: {
      id: true, agentCode: true, status: true, region: true, distributionCode: true, distributionEnabled: true, distributionPausedAt: true, distributionPauseReason: true, distributionNameStyle: true,
      regionId: true,
      user: { select: { name: true, fullName: true } },
    },
  });
  const ids = profiles.map((p: any) => p.id);
  if (partnerIds && !ids.length) return emptyReport(days, keys);
  const regionIds = [...new Set(profiles.map((p: any) => p.regionId).filter(Boolean))];
  const regionRows = regionIds.length ? await db.salesRegion.findMany({ where: { id: { in: regionIds } }, select: { id: true, name: true } }) : [];
  const regionName = new Map<number, string>(regionRows.map((r: any) => [r.id, r.name]));

  const [daily, sources, visits, opens, propertyOpens, bookings, tenancies, attributions] = await Promise.all([
    db.$queryRaw`
      SELECT 'opens' AS kind, DATE_FORMAT(DATE_ADD(openedAt, INTERVAL 3 HOUR), '%Y-%m-%d') AS day, COUNT(*) AS total FROM sales_portfolio_open WHERE openedAt >= ${since} ${scope("partnerId")} GROUP BY 2
      UNION ALL SELECT 'propertyOpens', DATE_FORMAT(DATE_ADD(openedAt, INTERVAL 3 HOUR), '%Y-%m-%d'), COUNT(*) FROM sales_portfolio_property_open WHERE openedAt >= ${since} ${scope("partnerId")} GROUP BY 2
      UNION ALL SELECT 'bookings', DATE_FORMAT(DATE_ADD(createdAt, INTERVAL 3 HOUR), '%Y-%m-%d'), COUNT(*) FROM sales_portfolio_booking WHERE createdAt >= ${since} ${scope("partnerId")} GROUP BY 2
      UNION ALL SELECT 'reservations', DATE_FORMAT(DATE_ADD(createdAt, INTERVAL 3 HOUR), '%Y-%m-%d'), COUNT(*) FROM sales_portfolio_tenancy WHERE createdAt >= ${since} ${scope("partnerId")} GROUP BY 2`,
    db.$queryRaw`
      SELECT 'opens' AS kind, COALESCE(v.source, 'direct') AS source, COUNT(*) AS total FROM sales_portfolio_open o JOIN sales_portfolio_visit v ON v.id = o.visitId WHERE o.openedAt >= ${since} ${scope("o.partnerId")} GROUP BY 2
      UNION ALL SELECT 'propertyOpens', COALESCE(v.source, 'direct'), COUNT(*) FROM sales_portfolio_property_open p JOIN sales_portfolio_visit v ON v.id = p.visitId WHERE p.openedAt >= ${since} ${scope("p.partnerId")} GROUP BY 2
      UNION ALL SELECT 'bookings', COALESCE(v.source, 'direct'), COUNT(*) FROM sales_portfolio_booking b JOIN sales_portfolio_visit v ON v.id = b.visitId WHERE b.createdAt >= ${since} ${scope("b.partnerId")} GROUP BY 2
      UNION ALL SELECT 'reservations', COALESCE(v.source, 'direct'), COUNT(*) FROM sales_portfolio_tenancy t JOIN sales_portfolio_visit v ON v.id = t.visitId WHERE t.createdAt >= ${since} ${scope("t.partnerId")} GROUP BY 2`,
    db.salesPortfolioVisit.groupBy({ by: ["partnerId"], where: { ...where, openCount: { gt: 0 }, firstOpenedAt: { gte: since } }, _count: { id: true } }),
    db.salesPortfolioOpen.groupBy({ by: ["partnerId"], where: { ...where, openedAt: { gte: since } }, _count: { id: true } }),
    db.salesPortfolioPropertyOpen.groupBy({ by: ["partnerId"], where: { ...where, openedAt: { gte: since } }, _count: { id: true } }),
    db.salesPortfolioBooking.findMany({ where: { ...where, createdAt: { gte: since } }, select: { bookingId: true, partnerId: true } }),
    db.salesPortfolioTenancy.findMany({ where: { ...where, createdAt: { gte: since } }, select: { tenancyId: true, partnerId: true } }),
    db.propertySalesAttribution.findMany({
      where: { salesPartnerId: { in: ids }, status: { in: ["VERIFIED", "ACTIVE"] }, property: { status: "APPROVED" } },
      select: { salesPartnerId: true, propertyId: true }, distinct: ["salesPartnerId", "propertyId"],
    }),
  ]);

  const [bookingRows, tenancyRows] = await Promise.all([
    bookings.length ? db.booking.findMany({ where: { id: { in: bookings.map((b: any) => b.bookingId) } }, select: { id: true, status: true } }) : [],
    tenancies.length ? db.tenancy.findMany({ where: { id: { in: tenancies.map((t: any) => t.tenancyId) } }, select: { id: true, status: true } }) : [],
  ]);
  const bookingStatus = new Map<number, string>(bookingRows.map((b: any) => [b.id, b.status]));
  const tenancyStatus = new Map<number, string>(tenancyRows.map((t: any) => [t.id, t.status]));

  const [tours, modeOpens, lines, earned, bySourceTours] = await Promise.all([
    tourActivity(db, where, since),
    propertyOpensByMode(db, since, scope("o.partnerId")),
    linesByPartner(db, ids),
    withEarnings ? earnedByLine(db, partnerIds ? ids : null, since) : Promise.resolve(null),
    tourSources(db, since, scope),
  ]);
  const tourStatus = new Map<number, string>(tours.statuses.map((t: any) => [t.id, t.status]));
  const toursInCollection = new Map<number, number>(tours.inCollection.map((row: any) => [row.partnerId, Number(row._count.id || 0)]));
  const tourOpensBy = new Map<number, number>(tours.opens.map((row: any) => [row.partnerId, Number(row._count.id || 0)]));
  const tourOutcomesBy = new Map<number, Outcomes>();
  const tourTotals = emptyOutcomes();
  for (const row of tours.booked) {
    const status = tourStatus.get(row.tourBookingId);
    if (!status) continue;
    const outcome = tourOutcome(status);
    tourTotals[outcome]++;
    const mine = tourOutcomesBy.get(row.partnerId) || emptyOutcomes();
    mine[outcome]++;
    tourOutcomesBy.set(row.partnerId, mine);
  }

  const count = (rows: any[]) => new Map<number, number>(rows.map((row: any) => [row.partnerId, Number(row._count.id || 0)]));
  const visitsBy = count(visits), opensBy = count(opens), propertyOpensBy = count(propertyOpens);
  const collectionSize = new Map<number, number>();
  for (const row of attributions) collectionSize.set(row.salesPartnerId, (collectionSize.get(row.salesPartnerId) || 0) + 1);

  const outcomesBy = new Map<number, Outcomes>();
  const totals = emptyOutcomes();
  for (const row of bookings) {
    const status = bookingStatus.get(row.bookingId);
    if (!status) continue;
    const outcome = bookingOutcome(status);
    totals[outcome]++;
    const mine = outcomesBy.get(row.partnerId) || emptyOutcomes();
    mine[outcome]++;
    outcomesBy.set(row.partnerId, mine);
  }
  const reservationsBy = new Map<number, Reservations>();
  const reservationTotals = emptyReservations();
  for (const row of tenancies) {
    const status = tenancyStatus.get(row.tenancyId);
    if (!status) continue;
    const outcome = tenancyOutcome(status);
    reservationTotals[outcome]++;
    const mine = reservationsBy.get(row.partnerId) || emptyReservations();
    mine[outcome]++;
    reservationsBy.set(row.partnerId, mine);
  }

  const dayMap = new Map<string, { collectionOpens: number; propertyOpens: number; bookings: number; reservations: number }>();
  const field: Record<string, "collectionOpens" | "propertyOpens" | "bookings" | "reservations"> = { opens: "collectionOpens", propertyOpens: "propertyOpens", bookings: "bookings", reservations: "reservations" };
  for (const row of daily as any[]) {
    const day = String(row.day);
    const entry = dayMap.get(day) || { collectionOpens: 0, propertyOpens: 0, bookings: 0, reservations: 0 };
    entry[field[String(row.kind)]] += Number(row.total);
    dayMap.set(day, entry);
  }
  const bySource = new Map<string, { source: string; opens: number; propertyOpens: number; bookings: number; reservations: number; tourOpens: number; tourBookings: number }>();
  for (const row of [...(sources as any[]), ...(bySourceTours ?? [])]) {
    const source = String(row.source || "direct");
    const entry = bySource.get(source) || { source, opens: 0, propertyOpens: 0, bookings: 0, reservations: 0, tourOpens: 0, tourBookings: 0 };
    entry[String(row.kind) as "opens" | "propertyOpens" | "bookings" | "reservations" | "tourOpens" | "tourBookings"] += Number(row.total);
    bySource.set(source, entry);
  }

  const partners = profiles.map((p: any) => {
    const outcomes = outcomesBy.get(p.id) || emptyOutcomes();
    const reservations = reservationsBy.get(p.id) || emptyReservations();
    const sessions = visitsBy.get(p.id) || 0;
    const tourBookings = tourOutcomesBy.get(p.id) || emptyOutcomes();
    const starts = Object.values(outcomes).reduce((a, b) => a + b, 0) + Object.values(reservations).reduce((a, b) => a + b, 0) + Object.values(tourBookings).reduce((a, b) => a + b, 0);
    return {
      lines: lines.get(p.id) || [...DEFAULT_SALES_LINES],
      tours: { inCollection: toursInCollection.get(p.id) || 0, opens: tourOpensBy.get(p.id) || 0, bookings: tourBookings },
      name: publicPartnerName(p.user, "FULL"),
      agentCode: p.agentCode,
      region: (p.regionId && regionName.get(p.regionId)) || p.region || null,
      collection: collectionState(p),
      pauseReason: p.distributionPausedAt ? p.distributionPauseReason || null : null,
      collectionSize: collectionSize.get(p.id) || 0,
      collectionOpens: opensBy.get(p.id) || 0,
      sessions,
      propertyOpens: propertyOpensBy.get(p.id) || 0,
      bookings: outcomes,
      reservations,
      starts,
      conversion: sessions ? Math.round(starts / sessions * 1000) / 10 : null,
    };
  }).sort((a: any, b: any) => b.starts - a.starts || b.collectionOpens - a.collectionOpens || a.name.localeCompare(b.name));

  const regions = new Map<string, { region: string; partners: number; sharing: number; collectionOpens: number; propertyOpens: number; tourOpens: number; starts: number }>();
  for (const row of partners) {
    const key = row.region || "No region";
    const entry = regions.get(key) || { region: key, partners: 0, sharing: 0, collectionOpens: 0, propertyOpens: 0, tourOpens: 0, starts: 0 };
    entry.partners++;
    if (row.collectionOpens > 0) entry.sharing++;
    entry.collectionOpens += row.collectionOpens;
    entry.propertyOpens += row.propertyOpens;
    entry.tourOpens += row.tours.opens;
    entry.starts += row.starts;
    regions.set(key, entry);
  }

  const sum = (map: Map<number, number>) => [...map.values()].reduce((a, b) => a + b, 0);
  const selling = (line: SalesLine) => partners.filter((p: any) => p.lines.includes(line)).length;
  const lineRows: LineRow[] = [
    { line: "STAYS", label: SALES_LINE_LABELS.STAYS, partners: selling("STAYS"), opens: modeOpens.nightly, starts: bookings.length, completed: totals.completed, earnedTzs: earned ? earned.STAYS : null },
    { line: "LONG_STAY", label: SALES_LINE_LABELS.LONG_STAY, partners: selling("LONG_STAY"), opens: modeOpens.longStay, starts: tenancies.length, completed: reservationTotals.active + reservationTotals.closed, earnedTzs: earned ? earned.LONG_STAY : null },
    { line: "TOURS", label: SALES_LINE_LABELS.TOURS, partners: selling("TOURS"), opens: sum(tourOpensBy), starts: tours.booked.length, completed: tourTotals.completed, earnedTzs: earned ? earned.TOURS : null },
  ];
  return {
    days,
    lines: lineRows,
    summary: {
      tourOpens: sum(tourOpensBy),
      tourBookings: tours.booked.length,
      tour: tourTotals,
      partners: profiles.length,
      liveCollections: partners.filter((p: any) => p.collection === "LIVE").length,
      paused: partners.filter((p: any) => p.collection === "PAUSED").length,
      sharingPartners: partners.filter((p: any) => p.collectionOpens > 0).length,
      collectionOpens: sum(opensBy),
      visitorSessions: sum(visitsBy),
      propertyOpens: sum(propertyOpensBy),
      referredBookings: bookings.length,
      referredReservations: tenancies.length,
      ...totals,
      tenancy: reservationTotals,
    },
    trend: keys.map((day) => ({ day, ...(dayMap.get(day) || { collectionOpens: 0, propertyOpens: 0, bookings: 0, reservations: 0 }) })),
    sources: [...bySource.values()].sort((a, b) => b.opens - a.opens || a.source.localeCompare(b.source)),
    regions: [...regions.values()].sort((a, b) => b.starts - a.starts || b.collectionOpens - a.collectionOpens),
    partners,
  };
}

function emptyReport(days: number, keys: string[]) {
  return {
    days,
    lines: SALES_LINES.map((line): LineRow => ({ line, label: SALES_LINE_LABELS[line], partners: 0, opens: 0, starts: 0, completed: 0, earnedTzs: null })),
    summary: { tourOpens: 0, tourBookings: 0, tour: emptyOutcomes(), partners: 0, liveCollections: 0, paused: 0, sharingPartners: 0, collectionOpens: 0, visitorSessions: 0, propertyOpens: 0, referredBookings: 0, referredReservations: 0, ...emptyOutcomes(), tenancy: emptyReservations() },
    trend: keys.map((day) => ({ day, collectionOpens: 0, propertyOpens: 0, bookings: 0, reservations: 0 })),
    sources: [], regions: [], partners: [],
  };
}
