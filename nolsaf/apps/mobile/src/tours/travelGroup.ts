import type { CustomerTourBookingSummary, TourGroupMember } from "./types";

type Details = Pick<TourGroupMember, "nationality" | "dateOfBirth" | "documentNumber" | "documentUrl">;

/** What the operator's guest list needs from each traveller (agent-portal guests page). The name is asked first of all. */
export const NEEDS = [
  { key: "nationality", name: "Country", missing: "nationality" },
  { key: "dateOfBirth", name: "Birth date", missing: "date of birth" },
  { key: "documentNumber", name: "ID number", missing: "document number" },
  { key: "documentUrl", name: "ID photo", missing: "ID photo" }
] as const satisfies ReadonlyArray<{ key: keyof Details; name: string; missing: string }>;

export const missingFor = (member: Details): string[] => NEEDS.filter(({ key }) => !member[key]).map(({ missing }) => missing);

export type Seat = "ready" | "details" | "empty";
/** One place for each traveller: complete, named only, or not filled yet. */
export function seatsOf(members: Details[], total: number): Seat[] {
  const taken: Seat[] = members.map((member) => (missingFor(member).length ? "details" : "ready"));
  return [...taken, ...Array.from({ length: Math.max(0, total - taken.length) }, (): Seat => "empty")];
}

/** What is left to do, the most urgent first. A group is ready only when every traveller has every detail. */
export function groupSays(seats: Seat[]): { text: string; done: boolean } {
  const empty = seats.filter((seat) => seat === "empty").length, details = seats.filter((seat) => seat === "details").length;
  return empty ? { text: `${empty} to add`, done: false } : details ? { text: `${details} to complete`, done: false } : seats.length ? { text: "Ready", done: true } : { text: "Add travellers", done: false };
}

const EAT = "Africa/Dar_es_Salaam";
const dayOf = (value?: string | null) => { const at = new Date(value ?? NaN); return Number.isNaN(at.getTime()) ? null : at.toLocaleDateString("en-CA", { timeZone: EAT }); };

/** Trips still to come, the nearest first, then the ones that are over, the latest first. A trip without dates is still to come. */
export function splitTrips<T extends Pick<CustomerTourBookingSummary, "startDate" | "endDate" | "completedAt">>(trips: T[], now = new Date()): { ahead: T[]; over: T[] } {
  const today = now.toLocaleDateString("en-CA", { timeZone: EAT }), start = (trip: T) => dayOf(trip.startDate) ?? "9999";
  const ended = (trip: T) => { const last = dayOf(trip.endDate) ?? dayOf(trip.startDate); return Boolean(trip.completedAt) || (last !== null && last < today); };
  return { ahead: trips.filter((trip) => !ended(trip)).sort((a, b) => start(a).localeCompare(start(b))), over: trips.filter(ended).sort((a, b) => start(b).localeCompare(start(a))) };
}

/** Days in the trip, counting both ends; null without both dates. */
export function tripDays(start?: string | null, end?: string | null): number | null {
  const from = dayOf(start), to = dayOf(end);
  return !from || !to || to < from ? null : Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000) + 1;
}
