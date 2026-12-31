/** Event stay pages: the days around an event, and what the page shows for the nights chosen. */
import type { Backer, Giving } from "./backers";
import type { Tour } from "@/app/public/sales-partner/[code]/TourCard";

export type KeyDay = { on: string; label: string };
export type EventPlace = { slug: string; country: string; countryName: string; region: string; venue: string | null; open: boolean; days: KeyDay[]; radiusKm?: number };
export type EventBasics = { slug: string; name: string; story: string | null; officialUrl: string | null; startsOn: string | null; endsOn: string | null; expected: string | null; places: EventPlace[] };
export type EventInfo = EventBasics & { ended: boolean };
export type EventStay = { slug: string; title: string; type: string; area: string; image: string | null; at?: [number, number]; km: number; approximate: boolean; first: boolean; currency: string; total: number; joined?: boolean; /** By what the owner gives the event. */ rank?: HostRank; /** Rooms kept for the event: `of` is null once those are sold and only other rooms are free. */ rooms?: { left: number; of: number | null } | null };
export type HostRank = "LEAD" | "KEY" | "HOST";
/** "8 rooms left". Null when there is nothing true to say. */
export function roomsWords(rooms: EventStay["rooms"]): string | null {
  if (!rooms || rooms.left < 1) return null;
  return `${rooms.left} ${rooms.left === 1 ? "room" : "rooms"} left`;
}
/** Few enough to be told in the warning colour. */
export const fewRooms = (rooms: EventStay["rooms"]) => Boolean(rooms && rooms.left < 4 && (rooms.of === null || rooms.left < rooms.of || rooms.left === 1));
/** COMING: a sponsor signed, tickets are not open. SELLING: entries are sold with stays. DONE: entries are closed, or the event is over. OFF: nothing to offer now. */
export type ProgrammeStage = "COMING" | "SELLING" | "DONE" | "OFF";
/** A programme in the list of events and in a partner's message. The fee is said only while entries are sold. */
export type ProgrammeShort = { key?: string; stage: ProgrammeStage; fee: number | null; organiser: string | null; sponsors: string[]; /** Places that joined. */ places?: number; backers?: Array<{ name: string; provider: string | null }> };
/** "Organised by A, sponsored by B and C." */
export const behind = ({ organiser, sponsors }: { organiser: string | null; sponsors: string[] }) => {
  // One company can do both, and is then named once.
  const both = organiser && sponsors.some((s) => s.toLowerCase() === organiser.toLowerCase()), others = sponsors.filter((s) => s.toLowerCase() !== organiser?.toLowerCase());
  return `Organised ${both ? "and sponsored " : ""}by ${organiser ?? "its own organiser"}${others.length ? `, ${both ? "with" : "sponsored by"} ${list(others)}` : ""}.`;
};
/** A sponsored programme: who organises it, and what one entry costs while it sells. */
export type EventProgramme = { key: string; title: string; stage: ProgrammeStage; /** The event will not happen. */ calledOff?: boolean; /** Places that joined. */ places: number; fee: number; soldOut: boolean; left: number | null; organiser: string | null; sponsors: string[]; /** Everyone who signed, highest first. */ backers?: Backer[]; gives: string; firstNight: string; lastNight: string; refundWords: string; nameWords: string };
export type EventTour = Tour & { fromCollection: boolean };
/** `city`: the place on show. `dates` is null while the event has none; `roomsOpenOn` is set while rooms are not open yet. */
/** `next`: the same event the next time, once a finished one has it. `staysNear`: every stay in range of the city on show, when counted. */
export type EventPage = { event: EventInfo; next?: Pick<EventBasics, "slug" | "name" | "startsOn" | "endsOn" | "expected"> | null; staysNear?: number | null; city: string | null; today: string; roomsOpenOn: string | null; dates: Nights | null; partner: { name: string } | null; tours: EventTour[]; programme?: EventProgramme | null; /** What goes to the community, from the day tickets open. */ giving?: Giving | null };
export type Nights = { checkIn: string; checkOut: string };

export const addDays = (day: string, days: number) => new Date(Date.parse(`${day}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
export const nightsOf = ({ checkIn, checkOut }: Nights) => Math.round((Date.parse(checkOut) - Date.parse(checkIn)) / 86_400_000);

export type Days = { startsOn: string; endsOn: string };
/** Longer than this, nobody stays for all of it: the guest picks nights inside the event. */
const WHOLE_EVENT_DAYS = 4;
export const isLong = ({ startsOn, endsOn }: Days) => endsOn >= addDays(startsOn, WHOLE_EVENT_DAYS);

/** Three days before the event to two days after it; a long event that has begun starts from today. */
export function stripDays(event: Days, today = ""): string[] {
  const days: string[] = [], first = addDays(event.startsOn, -3);
  for (let day = isLong(event) && today > first ? today : first; day <= addDays(event.endsOn, 2); day = addDays(day, 1)) days.push(day);
  return days;
}

/** The night before one day and the night of it. */
export const aroundDay = (day: string, today: string): Nights => ({ checkIn: day <= today ? today : addDays(day, -1), checkOut: addDays(day, 1) });

/**
 * The nights after tapping a day, or null when it cannot be chosen. Around a
 * short event, a day before it is when you arrive and any other when you leave.
 * Inside a long one, the first tap is when you arrive and the next when you
 * leave (`leaving`: the arrival has just been tapped).
 */
export function chooseDay(day: string, now: Nights, event: Days, today: string, leaving = false): Nights | null {
  if (day < today) return null;
  if (isLong(event)) return leaving && day > now.checkIn ? { ...now, checkOut: day } : { checkIn: day, checkOut: addDays(day, 1) };
  if (day < event.startsOn) return { ...now, checkIn: day };
  return day > now.checkIn ? { ...now, checkOut: day } : null;
}

const show = (day: string, options: Intl.DateTimeFormatOptions) => new Date(`${day}T00:00:00Z`).toLocaleDateString("en-GB", { ...options, timeZone: "UTC" });
export const weekday = (day: string) => show(day, { weekday: "short" });
/** How far a stay is, in words. Under 50 metres rounds to 0, which is no way to say it. */
export const distance = (stay: { km: number; approximate: boolean }) => stay.km > 0 ? `${stay.approximate ? "about " : ""}${stay.km} km` : stay.approximate ? "close by" : "next door";
export const longWeekday = (day: string) => show(day, { weekday: "long" });
export const shortDay = (day: string) => show(day, { day: "numeric", month: "short" });
/** "Sunday 28 February 2027", "26 to 28 February 2027", or when it is expected. */
export function eventDays({ startsOn, endsOn, expected }: { startsOn: string | null; endsOn: string | null; expected?: string | null }): string {
  if (!startsOn || !endsOn) return expected ? `${expected}, dates not announced` : "Dates not announced";
  if (startsOn === endsOn) return `${show(startsOn, { weekday: "long" })} ${show(startsOn, { day: "numeric", month: "long", year: "numeric" })}`;
  const sameMonth = startsOn.slice(0, 7) === endsOn.slice(0, 7);
  return `${show(startsOn, sameMonth ? { day: "numeric" } : { day: "numeric", month: "long" })} to ${show(endsOn, { day: "numeric", month: "long", year: "numeric" })}`;
}

/** How long after one event the next one starts: "4 months later". Nothing when they start together or a date is missing. */
export function untilNext(event: { startsOn: string | null }, next: { startsOn: string | null }): string | null {
  if (!event.startsOn || !next.startsOn) return null;
  const days = Math.round((Date.parse(next.startsOn) - Date.parse(event.startsOn)) / 86_400_000);
  if (days <= 0) return null;
  const [count, unit] = days < 14 ? [days, "day"] : days < 60 ? [Math.round(days / 7), "week"] : [Math.round(days / 30.4), "month"];
  return `${count} ${unit}${count === 1 ? "" : "s"} later`;
}

/** A story is written for guests. Something pasted from a terminal or a file is not one, and is never shown. */
const NOT_WORDS = /\b(npx|npm|pnpm|sudo|curl|prisma)\s+\S|(^|\s)--[a-z]|\.(sql|tsx?|js|sh|json)\b|<\/?[a-z][^>]*>/i;
export const inWords = (story: string | null | undefined): string | null => {
  const text = story?.trim() ?? "";
  return text && !NOT_WORDS.test(text) ? text : null;
};
/** The first sentence leads; the others follow it in smaller type. */
export function storyParts(story: string | null | undefined): { lead: string; rest: string } | null {
  const text = inWords(story);
  if (!text) return null;
  const end = /[.!?](?=\s)|\n/.exec(text)?.index ?? text.length;
  return end > 160 ? { lead: "", rest: text } : { lead: text.slice(0, end + 1).trim(), rest: text.slice(end + 1).trim() };
}

export const eventMoney = (value: number, currency: string) => `${currency === "TZS" ? "TSh" : currency} ${value.toLocaleString("en-US", { maximumFractionDigits: currency === "TZS" ? 0 : 2 })}`;

export const NEAR_KM = 3;
/** Cheapest first keeps shillings together ahead of other currencies: amounts in two currencies cannot be compared. */
export function arrangeStays(stays: EventStay[], { near, cheap }: { near: boolean; cheap: boolean }): EventStay[] {
  const shown = near ? stays.filter((stay) => stay.km <= NEAR_KM) : stays;
  if (!cheap) return shown;
  return [...shown].sort((a, b) => Number(a.currency !== "TZS") - Number(b.currency !== "TZS") || a.currency.localeCompare(b.currency) || a.total - b.total);
}

export const list = (words: string[]) => (words.length < 2 ? words.join("") : `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}`);
/** "Arusha, Tanzania", or the cities of a larger event. */
export function placesLine(places: Pick<EventPlace, "region" | "countryName">[], most = 3): string {
  const cities = [...new Set(places.map((p) => p.region))];
  const countries = [...new Set(places.map((p) => p.countryName))];
  if (cities.length === 1) return `${cities[0]}, ${countries[0]}`;
  return cities.length <= most ? list(cities) : `${cities.slice(0, most - 1).join(", ")} and ${cities.length - most + 1} more`;
}
/** What NoLSAF says about paying, naming only the ways guests can use today. */
export function payLine(methods: unknown): string | null {
  const on = (Array.isArray(methods) ? methods : []).filter((m) => m?.isEnabled === true && typeof m.provider === "string").map((m) => m.provider as string);
  const ways = [on.some((p) => p !== "CARD" && !p.startsWith("BANK_")) && "mobile money", on.some((p) => p.startsWith("BANK_")) && "bank", on.includes("CARD") && "card"].filter((way): way is string => Boolean(way));
  if (!ways.length) return null;
  const said = ways.length > 1 ? `${ways.slice(0, -1).join(", ")} or ${ways[ways.length - 1]}` : ways[0];
  return `${said[0].toUpperCase()}${said.slice(1)}? NoLSAF takes ${ways.length > 2 ? "them all" : ways.length === 2 ? "both" : "it"}.`;
}
/** The cities NoLSAF does not book stays in yet, and where it does; null when there are none. */
export function closedCities(places: EventPlace[]): { cities: string; note: string } | null {
  const closed = [...new Set(places.filter((p) => !p.open).map((p) => p.region))];
  const open = [...new Set(places.filter((p) => p.open).map((p) => p.countryName))];
  return closed.length && open.length ? { cities: `Also in ${list(closed)}`, note: `NoLSAF books stays in ${list(open)} for now` } : null;
}

/** One event page from the API; null when there is no such page. */
export async function readEventPage(slug: string, by = "", city = ""): Promise<EventPage | null> {
  const url = new URL(`/api/public/event-stays/${encodeURIComponent(slug)}`, process.env.API_ORIGIN || process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000");
  if (by) url.searchParams.set("by", by);
  if (city) url.searchParams.set("city", city);
  const response = await fetch(url, { cache: "no-store" });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error("Could not load the event");
  return await response.json() as EventPage;
}
