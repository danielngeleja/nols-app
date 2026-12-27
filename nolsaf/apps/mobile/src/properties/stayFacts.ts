import { PROPERTY_TYPES } from "./stayFilters";
import type { StayBookingStyle } from "./stayPresentation";

export type StayFact = { title: string; detail: string };
export type StayCheck = "checked" | "pending" | "none";

const count = (n: number, one: string, many = `${one}s`) => n > 0 ? `${n} ${n === 1 ? one : many}` : "";

/** "2 and 3 bedrooms", from the sizes of the units on offer. */
function sizes(list: number[]): string {
  const own = [...new Set(list.filter((n) => n > 0))].sort((a, b) => a - b);
  if (!own.length) return "";
  if (own.length === 1) return count(own[0], "bedroom");
  return own.length === 2 ? `${own[0]} and ${own[1]} bedrooms` : `${own[0]} to ${own[own.length - 1]} bedrooms`;
}

/**
 * What a guest asks first, in order: what is it, what do I get, can I trust it.
 * Numbers that are not known are left out, never shown as zero.
 */
export function stayFacts(stay: {
  type: string | null | undefined;
  style: StayBookingStyle;
  /** Bedrooms of each unit on offer; for an entire place, its own. */
  bedrooms: number[];
  bathrooms: number;
  guests: number;
  /** Rooms, or separate units, in all. */
  total: number;
  roomTypes: number;
  check: StayCheck;
}): [StayFact, StayFact, StayFact] {
  const key = String(stay.type ?? "").trim().toUpperCase().replace(/[\s-]+/g, "_");
  const words = key.replace(/_+/g, " ").toLowerCase();
  const title = PROPERTY_TYPES.find((row) => row.value === key)?.label ?? (words ? words.charAt(0).toUpperCase() + words.slice(1) : "Stay");
  const what: StayFact = stay.style === "ROOM" ? { title, detail: count(stay.total, "room") }
    : { title, detail: [sizes(stay.bedrooms), stay.style === "ENTIRE" ? count(stay.bathrooms, "bathroom") : ""].filter(Boolean).join(", ") };
  const get: StayFact = stay.style === "ENTIRE" ? { title: "Whole place", detail: stay.guests ? `up to ${count(stay.guests, "guest")}` : "all yours" }
    : stay.style === "UNITS" ? { title: "Whole unit", detail: count(stay.total, "unit") || "all yours" }
    : { title: "One room", detail: stay.roomTypes > 1 ? `${stay.roomTypes} kinds to pick` : "all yours" };
  const trust: StayFact = stay.check === "pending" ? { title: "Being checked", detail: "by NoLSAF" }
    : { title: stay.check === "checked" ? "Checked" : "Approved", detail: "by NoLSAF" };
  return [what, get, trust];
}
