import type { Prisma } from "@prisma/client";
type Money = { currency: string; amount: number };
const dayKey = (date: Date) => new Date(date.getTime() + 3 * 3600000).toISOString().slice(0, 10);
const cancelled = ["CANCELED", "CANCELLED", "REFUNDED", "EXPIRED", "REJECTED"];
const paid = ["PAID", "APPROVED", "DISBURSED"];
const number = (value: unknown) => { const n = Number(value); if (value == null || !Number.isFinite(n) || n < 0) throw new Error("Package revenue data is incomplete"); return n; };
function addMoney(list: Money[], currency: string, amount: number) { if (!/^[A-Z]{3}$/.test(currency)) throw new Error("Package revenue currency is invalid"); const found = list.find(row => row.currency === currency); if (found) found.amount = Math.round((found.amount + amount) * 100) / 100; else list.push({ currency, amount: Math.round(amount * 100) / 100 }); }
export async function loadOperatorPackagePerformance(db: Prisma.TransactionClient, agentId: number, keys: string[], now = new Date()) {
  const end = new Date(Date.parse(`${dayKey(now)}T00:00:00+03:00`) + 86400000), start = new Date(end.getTime() - 14 * 86400000), previousStart = new Date(start.getTime() - 14 * 86400000);
  const items = keys.map(key => ({ key, bookingsReceived: 0, completed: 0, cancelled: 0, revenue: [] as Money[], recentBookings: 0, previousBookings: 0, changePercent: null as number | null, recentRevenue: [] as Money[], previousRevenue: [] as Money[], days: Array.from({ length: 14 }, (_, i) => ({ date: dayKey(new Date(start.getTime() + i * 86400000)), bookings: 0, revenue: [] as Money[] })) }));
  if (keys.length) {
    const where = { operatorAgentId: agentId, packageId: { in: keys }, status: { notIn: ["DRAFT", "PENDING_PAYMENT"] }, OR: [{ paymentStatus: { in: paid } }, { paidAt: { not: null } }] };
    const [counts, earnings, recent] = await Promise.all([
      db.tourBooking.groupBy({ by: ["packageId", "status"], where, _count: { _all: true } }),
      db.tourBooking.groupBy({ by: ["packageId", "currency"], where: { ...where, status: { notIn: [...cancelled, "DRAFT", "PENDING_PAYMENT"] }, paymentStatus: { in: paid } }, _sum: { operatorPayoutAmount: true } }),
      db.tourBooking.findMany({ where: { ...where, AND: [{ OR: [{ createdAt: { gte: previousStart, lt: end } }, { paidAt: { gte: previousStart, lt: end } }] }] }, select: { packageId: true, createdAt: true, paidAt: true, status: true, paymentStatus: true, currency: true, operatorPayoutAmount: true } }),
    ]);
    const byKey = new Map(items.map(item => [item.key, item]));
    for (const row of counts) { const item = row.packageId != null ? byKey.get(row.packageId) : null; if (!item) continue; item.bookingsReceived += row._count._all; if (row.status === "COMPLETED") item.completed += row._count._all; if (cancelled.includes(row.status)) item.cancelled += row._count._all; }
    for (const row of earnings) { const item = row.packageId != null ? byKey.get(row.packageId) : null; if (item) addMoney(item.revenue, row.currency.toUpperCase(), number(row._sum.operatorPayoutAmount)); }
    for (const row of recent) {
      const item = row.packageId != null ? byKey.get(row.packageId) : null; if (!item) continue;
      if (row.createdAt >= previousStart && row.createdAt < end) {
        if (row.createdAt >= start) { item.recentBookings++; item.days.find(day => day.date === dayKey(row.createdAt))!.bookings++; } else item.previousBookings++;
      }
      if (row.paidAt && row.paidAt >= previousStart && row.paidAt < end && paid.includes(row.paymentStatus) && !cancelled.includes(row.status)) {
        const current = row.paidAt >= start, amount = number(row.operatorPayoutAmount), currency = row.currency.toUpperCase();
        addMoney(current ? item.recentRevenue : item.previousRevenue, currency, amount);
        if (current) addMoney(item.days.find(day => day.date === dayKey(row.paidAt!))!.revenue, currency, amount);
      }
    }
    for (const item of items) item.changePercent = item.previousBookings > 0 ? Math.round((item.recentBookings - item.previousBookings) / item.previousBookings * 1000) / 10 : null;
  }
  return { items, from: dayKey(start), to: dayKey(new Date(end.getTime() - 1)), previousFrom: dayKey(previousStart), previousTo: dayKey(new Date(start.getTime() - 1)), timezone: "Africa/Dar_es_Salaam", generatedAt: now.toISOString() };
}
