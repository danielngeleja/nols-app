import { apiRequest } from "@nolsaf/native-ui";
import type { OwnerRevenueInvoice, OwnerRevenueInvoicesResponse } from "./ownerRevenue/types";

const DAY = 86_400_000;
const EAT = 3 * 3_600_000;
const dayKey = (date: Date) => new Date(date.getTime() + EAT).toISOString().slice(0, 10);

export type RevenueTrend = {
  values: number[];
  total: number;
  previousTotal: number;
  change: string;
  from: string;
  to: string;
};

export function revenueTrendWindow(now = new Date()) {
  const today = Date.parse(`${dayKey(now)}T00:00:00Z`);
  const days = Array.from({ length: 28 }, (_, i) => new Date(today + (i - 27) * DAY).toISOString().slice(0, 10));
  return { days, from: new Date(today - 27 * DAY - EAT).toISOString(), to: now.toISOString() };
}

export function buildRevenueTrend(invoices: OwnerRevenueInvoice[], now = new Date()): RevenueTrend {
  const { days } = revenueTrendWindow(now);
  const buckets = new Map(days.map(day => [day, 0]));
  const seen = new Set<number>();
  for (const invoice of invoices) {
    if (seen.has(invoice.id)) continue;
    seen.add(invoice.id);
    if (!invoice.issuedAt) throw new Error("A revenue entry is missing its issue date.");
    const issued = new Date(invoice.issuedAt);
    if (!Number.isFinite(issued.getTime())) throw new Error("A revenue entry has an invalid issue date.");
    const key = dayKey(issued);
    if (!buckets.has(key) || issued > now) continue;
    // This endpoint resolves netPayable using the same payout rules as revenue stats.
    const amount = Number(invoice.netPayable ?? invoice.total);
    if (!Number.isFinite(amount) || amount < 0) throw new Error("A revenue entry has an invalid payout amount.");
    buckets.set(key, buckets.get(key)! + amount);
  }
  const amounts = [...buckets.values()];
  const values = amounts.slice(14);
  const total = values.reduce((sum, value) => sum + value, 0);
  const previousTotal = amounts.slice(0, 14).reduce((sum, value) => sum + value, 0);
  const percent = previousTotal > 0 ? Math.round(((total - previousTotal) / previousTotal) * 1000) / 10 : null;
  return {
    values, total, previousTotal,
    change: percent === null ? total > 0 ? "New revenue" : "0%" : `${percent > 0 ? "+" : ""}${percent}%`,
    from: days[14], to: days[27]
  };
}

export async function fetchRevenueTrend(token: string, now = new Date()): Promise<RevenueTrend> {
  const window = revenueTrendWindow(now);
  const invoices: OwnerRevenueInvoice[] = [];
  let beforeId: number | null = null;
  do {
    const query = new URLSearchParams({ date_from: window.from, date_to: window.to, take: "200" });
    if (beforeId !== null) query.set("beforeId", String(beforeId));
    const page = await apiRequest<OwnerRevenueInvoicesResponse>(`/api/owner/revenue/invoices?${query}`, { token });
    if (!Array.isArray(page.items)) throw new Error("Revenue data is unavailable.");
    invoices.push(...page.items);
    if (!page.hasMore) break;
    const next = page.nextBeforeId;
    if (typeof next !== "number" || !Number.isSafeInteger(next) || next <= 0 || (beforeId !== null && next >= beforeId)) {
      throw new Error("Revenue data could not be loaded completely.");
    }
    beforeId = next;
  } while (true);
  return buildRevenueTrend(invoices, now);
}

export function revenueTrendDates(trend: RevenueTrend) {
  const format = (day: string) => new Date(`${day}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "Africa/Dar_es_Salaam" });
  return `${format(trend.from)} – ${format(trend.to)}`;
}
