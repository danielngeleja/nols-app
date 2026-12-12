import { apiRequest } from "@nolsaf/native-ui";
export type OperatorCounts = { total: number; completed: number; active: number; awaiting: number; cancelled: number };
export type OperatorDashboard = { counts: OperatorCounts; completion: number | null; days: ({ date: string } & OperatorCounts)[]; from: string; to: string; timezone: string };
export type OperatorTour = { id: number; ref?: string; title: string; status: string; tripDate: string | null; requester?: { fullName?: string | null } };
export type OperatorProfile = { [key: string]: unknown; operatorProfile?: Record<string, unknown>; user?: Record<string, unknown>; status?: string; employmentCommencedAt?: string; level?: string; performanceMetrics?: { overallRating?: number | null; totalReviews?: number }; levelProgress?: unknown };
export function parseOperatorDashboard(value: unknown): OperatorDashboard {
  const d = value as OperatorDashboard;
  const validCounts = (c: OperatorCounts) => c && [c.total, c.completed, c.active, c.awaiting, c.cancelled].every(n => Number.isSafeInteger(n) && n >= 0) && c.total === c.completed + c.active + c.awaiting + c.cancelled;
  if (!d || !validCounts(d.counts) || !Array.isArray(d.days) || d.days.length !== 14 || d.days.some(day => !validCounts(day) || !/^\d{4}-\d{2}-\d{2}$/.test(day.date)) || d.from !== d.days[0].date || d.to !== d.days[13].date || d.completion !== (d.counts.total ? Math.round(d.counts.completed / d.counts.total * 100) : null)) throw new Error("Booking overview could not be verified. Please refresh.");
  return d;
}
export async function fetchOperatorDashboard(token: string) {
  const r = await apiRequest<{ ok: boolean; dashboard: unknown }>("/api/agent/home-summary", { token });
  if (r?.ok !== true) throw new Error("Booking overview is unavailable.");
  return parseOperatorDashboard(r.dashboard);
}
export async function fetchOperatorTours(token: string, page = 1) {
  const r = await apiRequest<{ ok: boolean; items: OperatorTour[]; total: number }>(`/api/agent/tour-bookings?page=${page}&pageSize=20`, { token });
  if (!r?.ok || !Array.isArray(r.items) || !Number.isSafeInteger(r.total) || r.total < 0) throw new Error("Could not load your tour bookings.");
  return r;
}
export async function fetchOperatorProfile(token: string) {
  const r = await apiRequest<{ ok: boolean; agent: OperatorProfile }>("/api/agent/me", { token });
  if (r?.ok !== true || !r.agent) throw new Error("Operator profile is unavailable.");
  return r.agent;
}
