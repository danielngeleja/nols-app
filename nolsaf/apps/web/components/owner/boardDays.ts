import { dayParts, plural } from "./lineDays";

/** What GET /api/owner/availability/board answers. Day numbers count from `from`. */
export type Keeper = "nolsaf" | "nrms" | "you" | "calendar" | "group" | "lease";
export type HoldFields = {
  id: number; holdCode: string | null; rooms: number; source: string | null; who: string | null; phone: string | null; country: string | null;
  paid: number | null; currency: string | null; paidVia: string | null; note: string | null; start: string; end: string;
};
export type BoardStay = {
  kind: "booked" | "held"; from: number; to: number; roomSet: boolean;
  show: { by: Keeper; who: string | null; here?: boolean; bookingReference?: string | null } & Partial<HoldFields>;
};
export type BoardRoom = { name: string; type: string; floor: number; holdCode: string | null; planName: string; stays: BoardStay[] };
export type BoardHome = { ref: string; title: string; place: string; rooms: number; free: number };
export type Board = {
  today: string; from: string; nights: number; homes: BoardHome[];
  home: null | { id: number; ref: string; title: string; currency: string; rooms: BoardRoom[]; waiting: Array<Omit<BoardStay, "roomSet"> & { rooms: number }> };
};

export const SOURCES = [
  ["AIRBNB", "Airbnb"], ["BOOKING_COM", "Booking.com"], ["WALK_IN", "Walk-in"], ["PHONE", "Phone"], ["WHATSAPP", "WhatsApp"], ["CORPORATE", "Company"], ["OTHER", "Other"], ["NOT_FOR_SALE", "Not for sale"],
] as const;
export function sourceWords(source: string | null | undefined): string {
  const known = SOURCES.find(([key]) => key === source);
  if (known) return known[1];
  const words = String(source ?? "").replace(/_/g, " ").trim().toLowerCase();
  return words ? words[0].toUpperCase() + words.slice(1) : "Held by you";
}

const DAY = 86_400_000;
export const addDays = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);
export const nightsBetween = (start: string, end: string) => Math.round((Date.parse(`${end}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) / DAY);
/** "Sat 26 Dec", with the year only when it is another one. */
export function dayName(day: string, today: string): string {
  const { weekday, date, month } = dayParts(day, 0);
  return `${weekday} ${date} ${month}${day.slice(0, 4) === today.slice(0, 4) ? "" : ` ${day.slice(0, 4)}`}`;
}

export const takenOn = (room: Pick<BoardRoom, "stays">, night: number) => room.stays.some((s) => night >= s.from && night < s.to);

export type Choice = { room: string; first: number; last: number | null };
/** The next choice after a night is touched: first night, then last night, then start again. */
export function touch(pick: Choice | null, room: BoardRoom, night: number): Choice {
  const again = { room: room.planName, first: night, last: null };
  if (!pick || pick.room !== room.planName || pick.last !== null || night < pick.first) return again;
  for (let n = pick.first; n <= night; n++) if (takenOn(room, n)) return again;
  return { ...pick, last: night };
}

/** Rows shown together. Small homes show all; big ones go floor by floor, or kind by kind on one floor. */
export function groupsOf(rooms: BoardRoom[]): Array<{ key: string; label: string; rooms: BoardRoom[] }> {
  if (rooms.length <= 12) return [{ key: "all", label: "All rooms", rooms }];
  const floors = [...new Set(rooms.map((r) => r.floor))].sort((a, b) => a - b);
  if (floors.length > 1) return floors.map((f) => ({ key: `f${f}`, label: f === 0 ? "Ground" : `Floor ${f}`, rooms: rooms.filter((r) => r.floor === f) }));
  return [...new Set(rooms.map((r) => r.type))].map((t) => ({ key: `t${t}`, label: t, rooms: rooms.filter((r) => r.type === t) }));
}

/** The building from the top floor down, each floor's rooms by kind. Floors the owner has but left empty are kept. */
export function floorsOf(rooms: BoardRoom[], planned = 1) {
  const top = Math.max(planned - 1, ...rooms.map((r) => r.floor), 0);
  return Array.from({ length: top + 1 }, (_, i) => top - i).map((floor) => {
    const here = rooms.filter((r) => r.floor === floor);
    return { floor, label: floor ? `Floor ${floor}` : "Ground", rooms: here, kinds: [...new Set(here.map((r) => r.type))].map((type) => ({ type, rooms: here.filter((r) => r.type === type) })) };
  });
}

/** What the owner wants to know about a room first: who has it, or how long it stays free. */
export function roomWords(room: Pick<BoardRoom, "stays">, today: string, nights: number): string {
  const now = room.stays.find((s) => s.from <= 0 && s.to > 0);
  if (now) return `${stayLabel(now)} until ${dayName(addDays(today, now.to), today)}`;
  const next = room.stays.filter((s) => s.from > 0).sort((a, b) => a.from - b.from)[0];
  return next ? `Free until ${dayName(addDays(today, next.from), today)}, then ${stayLabel(next)}` : `Free for the next ${nights} nights`;
}

/** The words on a stay's line. */
export function stayLabel(s: { show: BoardStay["show"] }): string {
  const { by, who, source } = s.show;
  if (by === "group") return "NoLSAF group";
  if (by === "lease") return "Monthly guest";
  if (by === "you" || by === "calendar") return who ? `${sourceWords(source)}, ${who}` : sourceWords(source);
  return who?.trim() || "Guest";
}

export const nightsWords = (n: number) => plural(n, "night", "nights");

/** Money typed by hand: "120,000" is a number, nothing is nothing, and anything else is wrong. */
export function typedMoney(text: string): number | null | undefined {
  const plain = text.replace(/[,\s]/g, "");
  if (!plain) return null;
  return /^\d{1,10}(\.\d{1,2})?$/.test(plain) ? Number(plain) : undefined;
}
