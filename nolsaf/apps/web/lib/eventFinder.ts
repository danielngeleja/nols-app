import { kindOf, type EventKind } from "./eventScene";
import { inWords, type EventBasics } from "./eventStays";

/** The year line shows from two events; fewer than SEARCH_FROM are seen at a glance, so no search or types are offered. */
export const LINE_FROM = 2;
export const SEARCH_FROM = 7;
export const EVENT_TYPES = { runs: "Runs", sport: "Sport", festivals: "Festivals", fairs: "Fairs" } as const;
export type EventType = keyof typeof EVENT_TYPES;
const TYPE_OF: Record<EventKind, EventType | null> = { ROAD: "runs", STADIUM: "sport", MOTOR: "sport", SAIL: "sport", STAGE: "festivals", HALL: "fairs", GATHERING: null };

/** `when` is a month, "2027-06". All three live in the page's address, so a choice can be shared. */
export type Finding = { q: string; type: EventType | null; when: string | null };
type Asked = Record<string, string | string[] | undefined>;

const one = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value) ?? "";
export function readFinding(asked: Asked): Finding {
  const type = one(asked.type), when = one(asked.when);
  return { q: one(asked.q).slice(0, 80), type: Object.hasOwn(EVENT_TYPES, type) ? (type as EventType) : null, when: /^20\d\d-(0[1-9]|1[0-2])$/.test(when) ? when : null };
}
export function findingHref({ q, type, when }: Finding): string {
  const query = new URLSearchParams();
  if (q.trim()) query.set("q", q.trim());
  if (type) query.set("type", type);
  if (when) query.set("when", when);
  return `/public/events${query.size ? `?${query}` : ""}`;
}

export const typeOf = (event: EventBasics): EventType | null => TYPE_OF[kindOf(event.name, inWords(event.story))];

// "Sao Tome" finds "São Tomé".
const plain = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
const inMonth = ({ startsOn, endsOn }: EventBasics, month: string) => startsOn != null && startsOn.slice(0, 7) <= month && (endsOn ?? startsOn).slice(0, 7) >= month;

export function findEvents<T extends EventBasics>(events: T[], { q, type, when }: Finding): T[] {
  const words = plain(q).split(/\s+/).filter(Boolean);
  return events.filter((event) => {
    if (type && typeOf(event) !== type) return false;
    if (when && !inMonth(event, when)) return false;
    if (!words.length) return true;
    const said = plain([event.name, ...event.places.flatMap((p) => [p.region, p.countryName, p.venue ?? ""])].join(" "));
    return words.every((word) => said.includes(word));
  });
}

/** The types there are to choose from, and the years the line can show: this one until the last event's. */
export const typesIn = (events: EventBasics[]): EventType[] => (Object.keys(EVENT_TYPES) as EventType[]).filter((type) => events.some((event) => typeOf(event) === type));
export function yearsIn(events: EventBasics[]): number[] {
  return [...new Set(events.flatMap(({ startsOn, endsOn }) => (startsOn ? [Number(startsOn.slice(0, 4)), Number((endsOn ?? startsOn).slice(0, 4))] : [])))].sort((a, b) => a - b);
}
/** How many events touch each month of a year. */
export const monthCounts = (events: EventBasics[], year: number, finding: Finding): number[] => {
  const found = findEvents(events, { ...finding, when: null });
  return Array.from({ length: 12 }, (_, n) => found.filter((event) => inMonth(event, `${year}-${String(n + 1).padStart(2, "0")}`)).length);
};
