import { dayParts, type EventKind, money, placesLine } from "./eventWords";
import type { Backer, EventPage, EventProgramme, EventStay, KeyDay, Nights } from "./types";

/** The days around an event and what its page says about them. Same rules as the website. */
type Days = { startsOn: string; endsOn: string };

export const addDays = (day: string, days: number) => new Date(Date.parse(`${day}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
export const nightsOf = ({ checkIn, checkOut }: Nights) => Math.round((Date.parse(checkOut) - Date.parse(checkIn)) / 86_400_000);
export const nightWord = (count: number) => `${count} ${count === 1 ? "night" : "nights"}`;
export const shortDay = (day: string) => { const d = dayParts(day); return `${d.day} ${d.short}`; };

/** Longer than this, nobody stays for all of it: the guest picks nights inside the event. */
export const isLong = ({ startsOn, endsOn }: Days) => endsOn >= addDays(startsOn, 4);

/** Three days before the event to two days after it; a long event that has begun starts from today. */
export function eventStrip(event: Days, today: string): string[] {
  const days: string[] = [], first = addDays(event.startsOn, -3);
  for (let day = isLong(event) && today > first ? today : first; day <= addDays(event.endsOn, 2); day = addDays(day, 1)) days.push(day);
  return days;
}

/** The night before one day and the night of it. */
export const aroundDay = (day: string, today: string): Nights => ({ checkIn: day <= today ? today : addDays(day, -1), checkOut: addDays(day, 1) });

/**
 * The nights after touching a day, or null when it cannot be chosen. Around a short event a day before it is
 * when you arrive and any other when you leave. Inside a long one the first touch is when you arrive and the
 * next when you leave (`leaving`: the arrival has just been touched).
 */
export function chooseDay(day: string, now: Nights, event: Days, today: string, leaving = false): Nights | null {
  if (day < today) return null;
  if (isLong(event)) return leaving && day > now.checkIn ? { ...now, checkOut: day } : { checkIn: day, checkOut: addDays(day, 1) };
  if (day < event.startsOn) return day === now.checkIn && now.checkOut > event.startsOn ? { ...now, checkIn: event.startsOn } : { ...now, checkIn: day };
  return day > now.checkIn ? { ...now, checkOut: day } : null;
}

/** The days something is on that can still be chosen. */
export const comingDays = (days: KeyDay[], today: string) => days.filter((d) => d.on >= today);

export const distance = (stay: { km: number; approximate: boolean }) => (stay.km > 0 ? `${stay.approximate ? "about " : ""}${stay.km} km` : stay.approximate ? "close by" : "next door");
export const roomsWords = (rooms: EventStay["rooms"]) => (!rooms || rooms.left < 1 ? null : `${rooms.left} ${rooms.left === 1 ? "room" : "rooms"} left`);
/** Few enough to be told in the warning colour. */
export const fewRooms = (rooms: EventStay["rooms"]) => Boolean(rooms && rooms.left < 4 && (rooms.of === null || rooms.left < rooms.of || rooms.left === 1));
/** "DAR ES SALAAM" as people write it. */
export const readable = (text: string) => {
  const plain = text.replace(/_/g, " ").trim();
  return plain === plain.toUpperCase() ? plain.toLowerCase().replace(/(^|[\s,(-])(\p{L})/gu, (_, before: string, letter: string) => before + letter.toUpperCase()).replace(/ (Es|And|Of|Ya|Wa|Na) /g, (word) => word.toLowerCase()) : plain;
};

export const NEAR_KM = 3;
/** Cheapest first keeps shillings together ahead of other currencies: amounts in two currencies cannot be compared. */
export function arrangeStays(stays: EventStay[], { near, cheap }: { near: boolean; cheap: boolean }): EventStay[] {
  const shown = near ? stays.filter((stay) => stay.km <= NEAR_KM) : stays;
  return cheap ? [...shown].sort((a, b) => Number(a.currency !== "TZS") - Number(b.currency !== "TZS") || a.currency.localeCompare(b.currency) || a.total - b.total) : shown;
}

/** One entry, while this stay is sold with one. 0 otherwise. */
export const entryFee = (programme: EventProgramme | null | undefined, stay: Pick<EventStay, "joined">) =>
  programme?.stage === "SELLING" && !programme.soldOut && stay.joined ? programme.fee : 0;

/** The partners and the two highest ranks: they stand on the ticket. */
export const topBackers = (backers: Backer[] = []) => backers.filter((b) => !b.rank || b.rank === "PLATINUM" || b.rank === "GOLD").slice(0, 4);

/** A story is written for guests. Something pasted from a terminal or a file is not one, and is never shown. */
const NOT_WORDS = /\b(npx|npm|pnpm|sudo|curl|prisma)\s+\S|(^|\s)--[a-z]|\.(sql|tsx?|js|sh|json)\b|<\/?[a-z][^>]*>/i;
export const inWords = (story: string | null | undefined): string | null => {
  const text = story?.trim() ?? "";
  return text && !NOT_WORDS.test(text) ? text : null;
};

export const kindLine: Record<EventKind, string> = {
  MOTOR: "Sleep close and be in your place before the engines start.",
  SAIL: "Sleep close and be at the water when the sails go up.",
  ROAD: "Sleep close, rest well and be fresh at the start.",
  STADIUM: "Sleep close, and the way back after the match is short.",
  STAGE: "Sleep close and stay until the last song.",
  HALL: "Sleep close and be in your seat on time.",
  GATHERING: "Sleep close and enjoy every moment of it."
};

const list = (words: string[]) => (words.length < 2 ? words.join("") : `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}`);
/** "Organised by A, sponsored by B and C." One company can do both, and is then named once. */
export function behind({ organiser, sponsors }: Pick<EventProgramme, "organiser" | "sponsors">): string {
  const both = organiser && sponsors.some((s) => s.toLowerCase() === organiser.toLowerCase()), others = sponsors.filter((s) => s.toLowerCase() !== organiser?.toLowerCase());
  return `Organised ${both ? "and sponsored " : ""}by ${organiser ?? "its own organiser"}${others.length ? `, ${both ? "with" : "sponsored by"} ${list(others)}` : ""}.`;
}

/** The cities NoLSAF does not book stays in yet: "Also in Nairobi and Kampala". */
export function closedCities(places: EventPage["event"]["places"]): string | null {
  const closed = [...new Set(places.filter((p) => !p.open).map((p) => p.region))];
  return closed.length && places.some((p) => p.open) ? `Also in ${list(closed)}. Stays are not open there yet.` : null;
}

export type Asked = "PLACE" | "ENTRY" | "CHANGE" | "WHO";
/** What people ask before a trip and the page has not already shown. */
export function eventAnswers({ event, city, programme }: EventPage): { about: Asked; ask: string; say: string }[] {
  const place = event.places.find((p) => p.slug === city);
  const answers: { about: Asked; ask: string; say: string }[] = [];
  if (event.places.length) answers.push({ about: "PLACE", ask: "Where is it held?", say: event.places.length === 1 && place ? `${[place.venue, place.region, place.countryName].filter((part, i, all) => part && all.indexOf(part) === i).join(", ")}.` : `In ${placesLine(event.places)}.` });
  if (!programme || programme.stage === "OFF") return [...answers, { about: "ENTRY", ask: "Where do I get my entry?", say: "From the organiser. NoLSAF books the stays only." }];
  answers.push({ about: "ENTRY", ask: "Where do I get my entry?", say: programme.stage === "COMING" ? "Here, soon. It will be sold together with your stay, in one payment. A stay booked before that day comes without an entry."
    : programme.stage === "DONE" ? "Entries are closed. You can still book a stay and come to support."
    : programme.soldOut ? "All entries are sold. You can still book a stay and come to support."
    : `Here, with your stay and in one payment. One entry is ${money(programme.fee)}, and each runner gets their own ticket.` });
  if (programme.stage === "SELLING" && !programme.soldOut) answers.push({ about: "CHANGE", ask: "What if a runner cannot come?", say: `Give the entry back until ${programme.refundWords} for your money, or put another runner's name on it until ${programme.nameWords}.` });
  return [...answers, { about: "WHO", ask: "Who organises it?", say: behind(programme) }];
}

/** A point on the flat map, in pixels at this zoom. Mapbox tiles are 512 wide. */
const flat = ([lng, lat]: [number, number], zoom: number): [number, number] => {
  const size = 512 * 2 ** zoom, sin = Math.sin((lat * Math.PI) / 180);
  return [((lng + 180) / 360) * size, (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * size];
};
export type MapView = { center: [number, number]; zoom: number };
/** The closest view that holds every point, with room around them. */
export function fitMap(points: [number, number][], width: number, height: number, pad = 52): MapView {
  const lng = points.map((p) => p[0]), lat = points.map((p) => p[1]);
  const west = Math.min(...lng), east = Math.max(...lng), south = Math.min(...lat), north = Math.max(...lat);
  const a = flat([west, north], 0), b = flat([east, south], 0);
  const wide = Math.max(1e-9, b[0] - a[0]), tall = Math.max(1e-9, b[1] - a[1]);
  const zoom = Math.min(15, Math.log2(Math.min((width - pad * 2) / wide, (height - pad * 2) / tall)));
  // The middle of the flat map, turned back into a latitude.
  const middle = (a[1] + b[1]) / 2 / 512;
  return { center: [(west + east) / 2, (Math.atan(Math.sinh(Math.PI * (1 - 2 * middle))) * 180) / Math.PI], zoom: Math.max(6, Math.floor(zoom * 100) / 100) };
}
/** Where a point stands on the picture, from its top left corner. */
export function onMap(point: [number, number], { center, zoom }: MapView, width: number, height: number): [number, number] {
  const p = flat(point, zoom), c = flat(center, zoom);
  return [p[0] - c[0] + width / 2, p[1] - c[1] + height / 2];
}
/** Pins too close to touch apart stand side by side; the first keeps its place. */
export function spreadPins(pins: [number, number][], apart: number): [number, number][] {
  const placed: [number, number][] = [];
  const free = ([x, y]: [number, number]) => placed.every(([a, b]) => Math.hypot(x - a, y - b) >= apart - 0.5);
  for (const pin of pins) {
    let spot = pin;
    for (let step = 0; step < 48 && !free(spot); step++) {
      const ring = apart * (1 + Math.floor(step / 12) * 0.6), turn = -Math.PI / 2 + ((step % 12) * Math.PI) / 6;
      spot = [pin[0] + Math.cos(turn) * ring, pin[1] + Math.sin(turn) * ring];
    }
    placed.push(spot);
  }
  return placed;
}
