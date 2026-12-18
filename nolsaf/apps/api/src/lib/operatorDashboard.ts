import type { Prisma } from "@prisma/client";
export function operatorBookingGroup(value: string): "completed" | "active" | "awaiting" | "cancelled" {
  const status = value.trim().replace(/[\s-]+/g, "_").toUpperCase();
  if (["COMPLETED", "CHECKED_OUT", "DONE", "FINISHED"].includes(status)) return "completed";
  if (["CANCELED", "CANCELLED", "REFUNDED", "EXPIRED", "REJECTED"].includes(status)) return "cancelled";
  if (["IN_PROGRESS", "CHECKED_IN", "PENDING_CHECKIN", "CONFIRMED", "ACTIVE", "ONGOING"].includes(status)) return "active";
  return "awaiting";
}
export async function loadOperatorDashboard(db: Prisma.TransactionClient, agentId: number, now = new Date()) {
  const eatDay = new Date(now.getTime() + 3 * 3600_000).toISOString().slice(0, 10);
  const end = new Date(Date.parse(`${eatDay}T00:00:00+03:00`) + 86400_000);
  const start = new Date(end.getTime() - 14 * 86400_000);
  const where = { operatorAgentId: agentId, OR: [{ paymentStatus: "PAID" }, { paidAt: { not: null } }] };
  const [groups, rows] = await Promise.all([
    db.tourBooking.groupBy({ by: ["status"], where, _count: { _all: true } }),
    db.tourBooking.findMany({ where: { ...where, createdAt: { gte: start, lt: end } }, select: { createdAt: true, status: true } }),
  ]);
  const counts = { total: 0, completed: 0, active: 0, awaiting: 0, cancelled: 0 };
  for (const group of groups) { const count = group._count._all; counts.total += count; counts[operatorBookingGroup(group.status)] += count; }
  const days = Array.from({ length: 14 }, (_, i) => ({ date: new Date(start.getTime() + i * 86400_000 + 3 * 3600_000).toISOString().slice(0, 10), total: 0, completed: 0, active: 0, awaiting: 0, cancelled: 0 }));
  for (const row of rows) { const day = new Date(row.createdAt.getTime() + 3 * 3600_000).toISOString().slice(0, 10); const bucket = days.find(d => d.date === day); if (bucket) { bucket.total++; bucket[operatorBookingGroup(row.status)]++; } }
  const completion = counts.total > 0 ? Math.round(counts.completed / counts.total * 100) : null;
  const salesNetwork = await operatorSalesNetwork(db, agentId, now);
  return { counts, completion, days, salesNetwork, from: days[0].date, to: days[13].date, timezone: "Africa/Dar_es_Salaam", generatedAt: now.toISOString() };
}

/**
 * What NoLSAF's sales network brought this operator (docs/SALES_DISTRIBUTION.md,
 * Tours): paid tours booked through a Sales Partner's collection or Agency
 * Desk link, this EAT month and last. Counts and amounts only; the operator is
 * never told which partner sent which guest.
 */
export async function operatorSalesNetwork(db: any, agentId: number, now = new Date()) {
  const eat = new Date(now.getTime() + 3 * 3600_000);
  const thisStart = new Date(Date.UTC(eat.getUTCFullYear(), eat.getUTCMonth(), 1) - 3 * 3600_000);
  const lastStart = new Date(Date.UTC(eat.getUTCFullYear(), eat.getUTCMonth() - 1, 1) - 3 * 3600_000);
  const empty = () => ({ bookings: 0, amounts: [] as Array<{ currency: string; amount: number }> });
  try {
    const tours = await db.tourBooking.findMany({
      where: { operatorAgentId: agentId, paymentStatus: "PAID", paidAt: { gte: lastStart, lte: now } },
      select: { id: true, paidAt: true, grossAmount: true, currency: true },
      take: 5_000,
    });
    const ids = tours.map((t: any) => t.id);
    if (!ids.length) return { thisMonth: empty(), lastMonth: empty() };
    const [desk, collection] = await Promise.all([
      db.tourBookingAttribution.findMany({ where: { tourBookingId: { in: ids }, status: "ACTIVE" }, select: { tourBookingId: true } }),
      db.salesPortfolioTourBooking.findMany({ where: { tourBookingId: { in: ids } }, select: { tourBookingId: true } }).catch(() => []),
    ]);
    const network = new Set<number>([...desk, ...collection].map((r: any) => r.tourBookingId));
    const tally = (from: Date, to: Date) => {
      const out = empty();
      const sums = new Map<string, number>();
      for (const t of tours) {
        const at = new Date(t.paidAt).getTime();
        if (!network.has(t.id) || at < from.getTime() || at >= to.getTime()) continue;
        out.bookings += 1;
        const currency = String(t.currency || "TZS").toUpperCase();
        sums.set(currency, (sums.get(currency) || 0) + Number(t.grossAmount || 0));
      }
      out.amounts = [...sums].map(([currency, amount]) => ({ currency, amount: Math.round(amount * 100) / 100 }));
      return out;
    };
    return { thisMonth: tally(thisStart, new Date(now.getTime() + 1)), lastMonth: tally(lastStart, thisStart) };
  } catch {
    return { thisMonth: empty(), lastMonth: empty() };
  }
}
