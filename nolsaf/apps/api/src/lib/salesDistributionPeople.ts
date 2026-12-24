/**
 * The people behind the Distribution overview: how many came through a partner's
 * collection link, what became of their bookings, and which partner and channel
 * brought them. Anonymous, for administrators only; days are EAT calendar days.
 */
import { bookingOutcome, eatDayKeys, eatPeriodStart, publicPartnerName } from "./salesDistribution.js";
import { tenancyOutcome, tourOutcome } from "./salesDistributionReport.js";

const MAX_ROWS = 60_000, TOP = 5;
const BOOKING_RANK = { cancelled: 1, unfinished: 2, confirmed: 3, completed: 4 } as const;
const TENANCY_RANK = { cancelled: 1, requested: 2, active: 3, closed: 4 } as const;

/** One visitor on one day (`day`), or one visitor who opened one place (`service`). */
export type Seen = { visitId: number; partnerId: number; source: string; day: string | null; firstDay: string; service: string | null };
/** 1 cancelled, 2 not paid yet, 3 paid, 4 paid and finished. */
export type Started = { visitId: number; partnerId: number; source: string; day: string; service: string; rank: number };

/** People who came and who looked at a place, then the bookings by what became of them. */
export function peopleCounts(seen: Seen[], started: Started[]) {
  const visited = new Set<number>(), viewed = new Set<number>();
  for (const row of seen) { visited.add(row.visitId); if (row.service) viewed.add(row.visitId); }
  // Whoever booked had opened the place, perhaps before this period began.
  for (const row of started) { visited.add(row.visitId); viewed.add(row.visitId); }
  const at = (rank: number) => started.filter((row) => row.rank === rank).length;
  return { visited: visited.size, viewed: viewed.size, booked: started.length, paid: at(3) + at(4), finished: at(4), waiting: at(2), cancelled: at(1) };
}

/** Visitors per day, or per week over 90 days: those who came for the first time, and those who came back. */
export function peopleLine(seen: Seen[], started: Started[], keys: string[]) {
  const step = keys.length > 45 ? 7 : 1, points = Math.ceil(keys.length / step), spare = points * step - keys.length;
  const line = Array.from({ length: points }, (_, i) => ({ on: keys[Math.max(0, i * step - spare)], own: new Set<number>(), back: new Set<number>(), paid: 0 }));
  const place = new Map(keys.map((key, i) => [key, Math.floor((i + spare) / step)]));
  for (const row of seen) {
    const at = row.day == null ? undefined : place.get(row.day);
    if (at !== undefined) line[at][place.get(row.firstDay) === at ? "own" : "back"].add(row.visitId);
  }
  for (const row of started) { const at = place.get(row.day); if (at !== undefined && row.rank >= 3) line[at].paid++; }
  return { step, line: line.map((p) => ({ on: p.on, fresh: p.own.size, back: p.back.size, paid: p.paid })) };
}

/**
 * The network as nodes and the lines between them: partners, the channels they
 * shared on, and what guests opened. The smallest are joined into one last node,
 * so a column never loses anyone. Lines name nodes by position, never by our ids.
 */
export function peopleNetwork(seen: Seen[], started: Started[], partnerName: (id: number) => string) {
  const rows: Array<Seen | Started> = [...seen, ...started];
  const column = (keyOf: (row: Seen | Started) => string | null, top: number) => {
    const groups = new Map<string, { people: Set<number>; paid: number }>();
    for (const row of rows) {
      const key = keyOf(row);
      if (key == null) continue;
      const group = groups.get(key) ?? { people: new Set<number>(), paid: 0 };
      group.people.add(row.visitId);
      if ("rank" in row && row.rank >= 3) group.paid++;
      groups.set(key, group);
    }
    const order = [...groups].sort((a, b) => b[1].people.size - a[1].people.size || b[1].paid - a[1].paid);
    const kept = order.length > top ? order.slice(0, top - 1) : order, rest = order.slice(kept.length);
    const nodes = kept.map(([key, g]) => ({ key, people: g.people.size, paid: g.paid }));
    if (rest.length) nodes.push({ key: "", people: new Set(rest.flatMap(([, g]) => [...g.people])).size, paid: rest.reduce((sum, [, g]) => sum + g.paid, 0) });
    return { nodes, joined: rest.length, at: (row: Seen | Started) => { const key = keyOf(row); if (key == null) return -1; const i = kept.findIndex(([k]) => k === key); return i < 0 ? kept.length : i; } };
  };
  const partners = column((r) => String(r.partnerId), TOP), channels = column((r) => r.source, TOP), services = column((r) => r.service, 3);
  const between = (from: typeof partners, to: typeof partners) => {
    const lines = new Map<string, Set<number>>();
    for (const row of rows) {
      const a = from.at(row), b = to.at(row);
      if (a < 0 || b < 0) continue;
      const key = `${a}:${b}`;
      if (!lines.has(key)) lines.set(key, new Set());
      lines.get(key)!.add(row.visitId);
    }
    return [...lines].map(([key, people]) => { const [a, b] = key.split(":").map(Number); return { from: a, to: b, people: people.size }; });
  };
  return {
    partners: partners.nodes.map(({ key, ...node }) => ({ ...node, label: key ? partnerName(Number(key)) : `${partners.joined} more` })),
    channels: channels.nodes.map(({ key, ...node }) => ({ ...node, source: key || "other" })),
    services: services.nodes.map(({ key, ...node }) => ({ ...node, service: key })),
    shared: between(partners, channels), opened: between(channels, services),
  };
}

const dayOf = (at: Date) => new Date(new Date(at).getTime() + 3 * 3_600_000).toISOString().slice(0, 10);

export async function networkPeople(db: any, days: number, now = new Date()) {
  const since = eatPeriodStart(days, now), keys = eatDayKeys(days, now), period = { createdAt: { gte: since } };
  const [came, looked, bookings, tenancies, tours] = await Promise.all([
    db.$queryRaw`
      SELECT DISTINCT o.visitId, o.partnerId, COALESCE(v.source, 'direct') AS source, DATE_FORMAT(DATE_ADD(o.openedAt, INTERVAL 3 HOUR), '%Y-%m-%d') AS day, DATE_FORMAT(DATE_ADD(v.firstOpenedAt, INTERVAL 3 HOUR), '%Y-%m-%d') AS firstDay
      FROM sales_portfolio_open o JOIN sales_portfolio_visit v ON v.id = o.visitId WHERE o.openedAt >= ${since} ORDER BY day DESC LIMIT ${MAX_ROWS}`,
    db.$queryRaw`
      SELECT DISTINCT o.visitId, o.partnerId, COALESCE(v.source, 'direct') AS source, CASE WHEN p.rentalMode = 'LONG_STAY' THEN 'LONG_STAY' ELSE 'STAYS' END AS service
      FROM sales_portfolio_property_open o JOIN sales_portfolio_visit v ON v.id = o.visitId JOIN property p ON p.id = o.propertyId WHERE o.openedAt >= ${since}
      UNION ALL SELECT DISTINCT t.visitId, t.partnerId, COALESCE(v.source, 'direct'), 'TOURS'
      FROM sales_portfolio_tour_open t JOIN sales_portfolio_visit v ON v.id = t.visitId WHERE t.openedAt >= ${since} LIMIT ${MAX_ROWS}`,
    db.salesPortfolioBooking.findMany({ where: period, select: { bookingId: true, visitId: true, partnerId: true, createdAt: true } }),
    db.salesPortfolioTenancy.findMany({ where: period, select: { tenancyId: true, visitId: true, partnerId: true, createdAt: true } }),
    db.salesPortfolioTourBooking.findMany({ where: period, select: { tourBookingId: true, visitId: true, partnerId: true, createdAt: true } }),
  ]);
  const statusesOf = async (model: any, ids: number[]) => new Map<number, string>(ids.length ? (await model.findMany({ where: { id: { in: ids } }, select: { id: true, status: true } })).map((r: any) => [r.id, String(r.status)]) : []);
  const visitIds = [...new Set<number>([...bookings, ...tenancies, ...tours].map((r: any) => r.visitId))];
  const [bookingStatus, tenancyStatus, tourStatus, visits] = await Promise.all([
    statusesOf(db.booking, bookings.map((r: any) => r.bookingId)), statusesOf(db.tenancy, tenancies.map((r: any) => r.tenancyId)), statusesOf(db.tourBooking, tours.map((r: any) => r.tourBookingId)),
    visitIds.length ? db.salesPortfolioVisit.findMany({ where: { id: { in: visitIds } }, select: { id: true, source: true } }) : [],
  ]);
  const sourceOf = new Map<number, string>(visits.map((v: any) => [v.id, v.source || "direct"]));
  const started: Started[] = [];
  const add = (row: any, service: string, status: string | undefined, rank: (status: string) => number) => {
    if (status) started.push({ visitId: row.visitId, partnerId: row.partnerId, source: sourceOf.get(row.visitId) ?? "direct", day: dayOf(row.createdAt), service, rank: rank(status) });
  };
  for (const row of bookings) add(row, "STAYS", bookingStatus.get(row.bookingId), (s) => BOOKING_RANK[bookingOutcome(s)]);
  for (const row of tenancies) add(row, "LONG_STAY", tenancyStatus.get(row.tenancyId), (s) => TENANCY_RANK[tenancyOutcome(s)]);
  for (const row of tours) add(row, "TOURS", tourStatus.get(row.tourBookingId), (s) => BOOKING_RANK[tourOutcome(s)]);
  const read = (row: any): Seen => ({ visitId: Number(row.visitId), partnerId: Number(row.partnerId), source: String(row.source), day: row.day ? String(row.day) : null, firstDay: String(row.firstDay ?? ""), service: row.service ? String(row.service) : null });
  const seen = [...came, ...looked].map(read);

  const partnerIds = [...new Set([...seen, ...started].map((r) => r.partnerId))];
  const profiles = partnerIds.length ? await db.salesPartnerProfile.findMany({ where: { id: { in: partnerIds } }, select: { id: true, user: { select: { name: true, fullName: true } } } }) : [];
  const name = new Map<number, string>(profiles.map((p: any) => [p.id, publicPartnerName(p.user, "FULL")]));
  return {
    from: keys[0], to: keys[keys.length - 1], ...peopleLine(seen, started, keys), counts: peopleCounts(seen, started),
    network: peopleNetwork(seen, started, (id) => name.get(id) ?? "Partner"),
    /** Older visits were left out: there are more than one reading takes. */
    cut: came.length >= MAX_ROWS || looked.length >= MAX_ROWS,
  };
}
