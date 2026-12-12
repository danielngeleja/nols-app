import { apiRequest } from "@nolsaf/native-ui";
export type CodeArrival = { bookingReference: string; guestName?: string | null; property: string; checkIn: string; checkOut: string; status: string };
export type CodeRequest = { id: number; status: string; adminNote?: string | null; destinationMasked?: string | null; booking: { reference: string; guestName?: string | null; propertyTitle?: string | null } };
export type CodeRequestResult = { ok: boolean; status: "SENT" | "NEEDS_REVIEW" | "UNREACHABLE"; message: string; destinationMasked?: string | null };
export function recoveryArrivals(rows: CodeArrival[], now = new Date()) {
  const day = (date: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Dar_es_Salaam", year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
  const today = day(now);
  return rows.filter(row => row.bookingReference && ["CONFIRMED", "PENDING_CHECKIN"].includes(row.status.toUpperCase()) && Number.isFinite(Date.parse(row.checkOut)) && day(new Date(row.checkOut)) >= today).sort((a, b) => Date.parse(a.checkIn) - Date.parse(b.checkIn));
}
export async function fetchCodeArrivals(token: string, now = new Date()) {
  const query = new URLSearchParams({ from: new Date(now.getTime() - 60 * 86400000).toISOString().slice(0, 10), to: new Date(now.getTime() + 30 * 86400000).toISOString().slice(0, 10) });
  const data = await apiRequest<{ table?: CodeArrival[] }>(`/api/owner/reports/bookings?${query}`, { token });
  if (!Array.isArray(data.table)) throw new Error("Arriving guests could not be loaded.");
  return recoveryArrivals(data.table, now);
}
export async function fetchCodeRequests(token: string) {
  const data = await apiRequest<{ requests?: CodeRequest[] }>("/api/owner/bookings/code-requests", { token });
  if (!Array.isArray(data.requests)) throw new Error("Request history is unavailable.");
  return data.requests;
}
export async function requestGuestCode(token: string, reference: string) {
  const data = await apiRequest<CodeRequestResult>(`/api/owner/bookings/${encodeURIComponent(reference)}/request-code`, { token, method: "POST" });
  if (!data.ok || !["SENT", "NEEDS_REVIEW", "UNREACHABLE"].includes(data.status) || !data.message) throw new Error("The server did not confirm this request. Refresh its history before trying again.");
  return data;
}
