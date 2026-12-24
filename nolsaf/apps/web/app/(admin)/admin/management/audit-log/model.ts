import { Banknote, Building2, Download, KeyRound, Layers, Settings2, Share2, Users, type LucideIcon } from "lucide-react";
import type { AdminActivity } from "@/lib/adminActivity";

export type Fact = { label: string; was: string | null; now: string | null };
export type Entry = AdminActivity & { area: string; sealed: boolean; facts: Fact[]; ip: string | null; device: string | null; keptUntil: string | null; held: boolean };
export type Book = {
  period: string; byMonth: boolean; capped: boolean; area: string | null; day: string | null;
  people: Array<{ ref: string; name: string; count: number }>; areas: Record<string, number>; bars: Array<{ key: string; count: number }>;
  found: number; page: number; items: Entry[];
};
export const PERIODS: Array<[string, string]> = [["week", "7 days"], ["month", "30 days"], ["quarter", "90 days"], ["year", "Year"], ["all", "All"]];
export const AREAS: Array<[string, string, LucideIcon]> = [
  ["", "Everything", Layers], ["access", "Access", KeyRound], ["taken", "Viewed or exported", Download], ["money", "Money", Banknote], ["places", "Places and bookings", Building2], ["people", "People", Users], ["sales", "Distribution", Share2], ["rest", "Other work", Settings2],
];
const timeZone = "Africa/Dar_es_Salaam";
export const dayKey = (at: string | Date) => new Date(at).toLocaleDateString("en-CA", { timeZone });
export const clock = (at: string) => new Date(at).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone });
export const full = (at: string) => `${new Date(at).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit", timeZone })} EAT`;
/** "2026-12" or "2026-12-24", as people say it. */
export const said = (key: string, short = false) => (key.length === 7
  ? new Date(`${key}-15T12:00:00Z`).toLocaleDateString("en-GB", { month: short ? "short" : "long", year: "numeric" })
  : new Date(`${key}T12:00:00Z`).toLocaleDateString("en-GB", { ...(short ? {} : { weekday: "short" as const }), day: "numeric", month: "short" }));
