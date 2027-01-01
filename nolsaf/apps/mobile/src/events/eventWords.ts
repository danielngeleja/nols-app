import type { EventListItem, EventPlace, ProgrammeShort } from "./types";

/** What the picture on an event shows, read from its own name, so a race and a concert never look the same. Same words as the website. */
export type EventKind = "MOTOR" | "SAIL" | "ROAD" | "STAGE" | "STADIUM" | "HALL" | "GATHERING";
export type Land = "MOUNTAIN" | "WATER" | "HILLS";

// The first that matches wins: "Dhow race" sails before it runs, "World Cup of music" is still a cup.
const KINDS: [EventKind, RegExp][] = [
  ["MOTOR", /\b(grand prix|formula (one|1)|f1|gp|rally|motor ?sports?|motocross|motorbikes?|magari)\b/i],
  ["SAIL", /\b(dhows?|sailing|regatta|boat race|ngalawa|yachts?)\b/i],
  ["ROAD", /\b(marathons?|runs?|runners?|running|races?|mbio|kimbia|triathlon|cycling|bike|walkathon|trail|10k|21k|42k)\b/i],
  ["STADIUM", /\b(afcon|chan|cup|kombe|football|soccer|mpira|league|ligi|derby|rugby|cricket|netball|basketball|athletics|olympics?|championships?|tournament|match(es)?|boxing|games)\b/i],
  ["STAGE", /\b(festival|tamasha|concerts?|music|muziki|jazz|sauti|carnival|fashion|film|theatre|comedy|awards|dance|dj)\b/i],
  ["HALL", /\b(conference|summit|expo|exhibition|maonesho|sabasaba|nane ?nane|trade fair|forum|congress|convention|mkutano|symposium|workshop|seminar|graduation|mahafali)\b/i]
];
const kindIn = (text: string | null | undefined) => (text ? KINDS.find(([, words]) => words.test(text))?.[0] : undefined);
export const kindOf = (name: string, story?: string | null): EventKind => kindIn(name) ?? kindIn(story) ?? "GATHERING";

const MOUNTAIN = /kilimanjaro|moshi|arusha|\bhai\b|rombo|marangu|\bmeru\b|machame|usambara|lushoto|mbeya/i;
const WATER = /dar es salaam|zanzibar|unguja|pemba|tanga\b|mtwara|lindi|pwani|bagamoyo|kilwa|mafia|mwanza|bukoba|kagera|kigoma|musoma/i;
const CITY = /dar es salaam|dodoma|mwanza|arusha/i;
export function landOf(region: string | null, kind: EventKind): { land: Land; city: boolean } {
  const place = region ?? "";
  return { land: kind === "SAIL" || WATER.test(place) ? "WATER" : MOUNTAIN.test(place) ? "MOUNTAIN" : "HILLS", city: CITY.test(place) };
}

/** The day in Tanzania, whatever the phone's own clock zone is. */
export const todayEat = (now = Date.now()) => new Date(now + 3 * 3_600_000).toISOString().slice(0, 10);

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
export function dayParts(day: string) {
  const at = new Date(`${day}T00:00:00Z`), month = MONTHS[at.getUTCMonth()] ?? "";
  return { day: at.getUTCDate(), month, short: month.slice(0, 3), year: at.getUTCFullYear(), weekday: WEEKDAYS[at.getUTCDay()] ?? "" };
}

/** "Sunday 7 February 2027", "10 to 11 April 2027", or when it is expected. */
export function eventDays({ startsOn, endsOn, expected }: Pick<EventListItem, "startsOn" | "endsOn" | "expected">): string {
  if (!startsOn) return expected || "Dates to come";
  const from = dayParts(startsOn);
  if (!endsOn || endsOn === startsOn) return `${from.weekday} ${from.day} ${from.month} ${from.year}`;
  const to = dayParts(endsOn);
  return `${from.day}${from.month === to.month && from.year === to.year ? "" : ` ${from.month}`} to ${to.day} ${to.month} ${to.year}`;
}

/** "38 days to go", "Tomorrow", "Today", "On now". Null while there is no date. */
export function toGo(event: Pick<EventListItem, "startsOn" | "endsOn">, today: string): string | null {
  if (!event.startsOn) return null;
  const days = Math.round((Date.parse(event.startsOn) - Date.parse(today)) / 86_400_000);
  if (days > 1) return `${days.toLocaleString("en-US")} days to go`;
  if (days === 1) return "Tomorrow";
  return days === 0 && (!event.endsOn || event.endsOn === event.startsOn) ? "Today" : "On now";
}

/** "Arusha, Tanzania", or the cities of a larger event. */
export function placesLine(places: Pick<EventPlace, "region" | "countryName">[]): string {
  const cities = [...new Set(places.map((p) => p.region))];
  if (cities.length <= 1) return [cities[0], places[0]?.countryName].filter(Boolean).join(", ");
  return cities.length === 2 ? cities.join(" and ") : `${cities.slice(0, 2).join(", ")} and ${cities.length - 2} more`;
}

export const money = (amount: number) => `TSh ${Math.round(amount).toLocaleString("en-US")}`;

/** A programme that still has something to offer; without one the event is shown as any other. */
export const programmeOf = (event: Pick<EventListItem, "programme">): ProgrammeShort | null =>
  event.programme && event.programme.stage !== "OFF" ? event.programme : null;

/** The entry as a ticket says it: open green, soon amber, shut grey. */
export function entryWords({ stage, fee }: Pick<ProgrammeShort, "stage" | "fee">): { state: "open" | "soon" | "shut"; title: string; note: string } {
  if (stage === "SELLING") return { state: "open", title: "Your entry", note: fee ? money(fee) : "with your bed" };
  if (stage === "COMING") return { state: "soon", title: "Entries soon", note: "with your bed" };
  return { state: "shut", title: "Entries closed", note: "come and support" };
}

/** The one event the home page speaks of: the soonest programme, else the soonest event with a date. */
export const nextEvent = (events: EventListItem[]): EventListItem | null =>
  events.find((e) => programmeOf(e) && e.startsOn) ?? events.find((e) => e.startsOn) ?? events[0] ?? null;
