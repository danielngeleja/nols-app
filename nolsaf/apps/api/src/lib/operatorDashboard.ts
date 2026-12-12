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
  return { counts, completion, days, from: days[0].date, to: days[13].date, timezone: "Africa/Dar_es_Salaam", generatedAt: now.toISOString() };
}
