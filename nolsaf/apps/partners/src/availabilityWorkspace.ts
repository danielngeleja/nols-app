import { apiRequest } from "@nolsaf/native-ui";
import { availabilityRoomOptions } from "./externalAvailability";
export function eatCalendarDay(value: string | Date) {
  const date = value instanceof Date ? value : new Date(value.length === 10 ? `${value}T12:00:00+03:00` : value);
  if (!Number.isFinite(date.getTime())) return "";
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Dar_es_Salaam", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(date);
  const get = (type: string) => parts.find(part => part.type === type)?.value;
  return `${get("year")}-${get("month")}-${get("day")}`;
}
export function nextCalendarDay(day: string) { return new Date(Date.parse(`${day}T12:00:00Z`) + 86400000).toISOString().slice(0, 10); }
export function roomMatchesCalendar(code: string | null | undefined, selected: string | null, specs: unknown) {
  if (!selected) return true;
  if (!code) return false;
  const options = availabilityRoomOptions(specs);
  const entry = options.find(row => row.roomCode === selected || row.roomType === selected);
  const aliases = [selected, entry?.roomType, entry?.roomCode].filter(Boolean).map(value => String(value).trim().toLowerCase());
  const value = code.trim().toLowerCase();
  return aliases.some(alias => value === alias || value.startsWith(`${alias}-`) || value.startsWith(`${alias}_`));
}
export function stayCoversDay(day: string, from: string, to: string) { const start = eatCalendarDay(from), end = eatCalendarDay(to); return !!start && !!end && day >= start && day < end; }
function query(propertyId: number, from: string, to: string, roomCode?: string | null) {
  if (!eatCalendarDay(from) || !eatCalendarDay(to) || to <= from) throw new Error("Choose an end date after the start date.");
  return new URLSearchParams({ propertyId: String(propertyId), startDate: `${from}T00:00:00+03:00`, endDate: `${to}T00:00:00+03:00`, ...(roomCode ? { roomCode } : {}) });
}
export async function readAvailabilityCalendar(token: string | null, propertyId: number, from: string, to: string) {
  const data = await apiRequest<{ bookings?: unknown[]; blocks?: unknown[] }>(`/api/owner/availability/calendar?${query(propertyId, from, to)}`, { token });
  if (!Array.isArray(data.bookings) || !Array.isArray(data.blocks)) throw new Error("Calendar records could not be loaded.");
  return { bookings: data.bookings, blocks: data.blocks };
}
export async function readAvailabilitySummary(token: string | null, propertyId: number, from: string, to: string, roomCode: string | null) {
  const data = await apiRequest<{ summary?: Record<string, number>; byRoomType?: Record<string, any> }>(`/api/owner/availability/summary?${query(propertyId, from, to, roomCode)}`, { token });
  if (!data.summary || !["totalRooms", "totalBookedRooms", "totalBlockedRooms", "totalAvailableRooms"].every(key => Number.isFinite(data.summary?.[key]))) throw new Error("Room inventory totals could not be loaded.");
  return { summary: data.summary, byRoomType: data.byRoomType || {} };
}
