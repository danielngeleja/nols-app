/** What the Events screens share: the event as edited, what is still missing, and the events we already know are coming. */
import type { Figures } from "@/components/sales/EventFigures";
import type { EventBasics, EventPlace, KeyDay } from "@/lib/eventStays";

export type Point = { latitude: number; longitude: number };
export type AdminPlace = EventPlace & { radiusKm: number; latitude: number | null; longitude: number | null };
export type EventState = "PROPOSED" | "DRAFT" | "LIVE" | "ENDED" | "OFF" | "DECLINED";
export type AdminEvent = Omit<EventBasics, "places"> & {
  key: string; places: AdminPlace[]; state: EventState; sharerRatePercent: number | null;
  proposalNote: string | null; decisionReason: string | null; url: string; missing: string[]; programme?: import("@/lib/eventStays").ProgrammeShort | null; figures?: Figures; /** Guests who came without a partner's link. */ own?: Figures; partners?: number; suggestedBy?: string | null;
};
/** Rooms still free in one city on the nights its page offers. */
export type CityRooms = { stays: number; free: number; rooms: number; checkIn: string; checkOut: string; more: boolean };
export type CityAsk = { owners: number; lead: boolean; on: string };
export type Need = { kind: "NO_STAYS" | "FULL" | "FILLING" | "NO_DATE" | "NO_PAGE" | "SUGGESTED" | "DRAFT" | "GROUPS"; event: string; name: string; place: string | null; region: string | null; days: number | null; waited: number | null; free: number | null; rooms: number | null; groups?: number; people?: number };
/** A group request made for an event. Who sent it stays on the request itself. */
export type GroupAsk = { ref: string | null; type: string; people: number; rooms: number; region: string; checkIn: string | null; checkOut: string | null; status: string; offers: number; waited: number };
/** Places to sleep near a venue: the goal, the approved ones, and the ones being listed. */
export type PlacesWanted = { wanted: number; ready: number; coming: number };
type ByCity<T> = Record<string, Record<string, T>>;
export type Coverage = { coverage: ByCity<number>; rooms: ByCity<CityRooms>; asked: ByCity<CityAsk>; needs: Need[]; groups: Record<string, GroupAsk[]>; wanted: ByCity<PlacesWanted> };
export type Stay = { ref: string; title: string; type: string; area: string | null; km: number; approximate: boolean; choice: "FEATURED" | "HIDDEN" | null; at: Point; signedBy?: string | null };
export type Partner = Figures & { name: string; agentCode: string | null };
/** What the partner who suggested it told us. The organiser's contact is for administrators only. */
export type PartnerApplication = {
  kind: string; organiser: string; organiserContact: string; proofKind: string; proofUrl: string | null; hasPhoto: boolean; tie: string; crowd: string; guestsFrom: string; nights: number; ownStays: string; ownStaysNear: number; sharePlan: string; sentAt: string; doubts: string[];
};
export type Detail = { application?: PartnerApplication | null; event: AdminEvent; places: Array<{ slug: string; viewed: number; booked: number; stays: Stay[] }>; partners: Partner[] };

export type PlaceForm = { id: string; slug: string | null; country: string; region: string; venue: string; point: Point | null; radiusKm: number; days: KeyDay[] };
export type Form = { name: string; known: boolean; startsOn: string; endsOn: string; expected: string; story: string; officialUrl: string; places: PlaceForm[] };

export const MAX_PLACES = 16;
export const MAX_KEY_DAYS = 20;
export const MAX_EVENT_DAYS = 45;
export const STAGES = [["PROPOSED", "Suggested"], ["DRAFT", "Draft"], ["LIVE", "Live"], ["ENDED", "Over"], ["OFF", "Off"], ["DECLINED", "Declined"]] as const;
export const stageLabel = (state: string) => STAGES.find(([key]) => key === state)?.[1] ?? state;

let made = 0;
export const newPlace = (from: Partial<PlaceForm> = {}): PlaceForm => ({ id: `new-${++made}`, slug: null, country: "TZ", region: "", venue: "", point: null, radiusKm: 15, days: [], ...from });

export const formOf = (e: AdminEvent): Form => ({
  name: e.name, known: Boolean(e.startsOn) || !e.expected, startsOn: e.startsOn ?? "", endsOn: e.endsOn ?? "", expected: e.expected ?? "", story: e.story ?? "", officialUrl: e.officialUrl ?? "",
  places: e.places.length
    ? e.places.map((p) => ({ id: p.slug, slug: p.slug, country: p.country, region: p.region, venue: p.venue ?? "", point: p.latitude == null || p.longitude == null ? null : { latitude: p.latitude, longitude: p.longitude }, radiusKm: p.radiusKm, days: p.days }))
    : [newPlace()],
});

export type Starter = { id: string; name: string; startsOn?: string; endsOn?: string; expected?: string; officialUrl: string; places: Array<[country: string, region: string, venue: string]>;
  /** Set once it is saved on NoLSAF's own list; without it, it is one of those looked up below. */ key?: string; note?: string };
/** A line of that list as the server sends it. */
export type Listed = { key: string; slug: string; name: string; startsOn: string | null; endsOn: string | null; expected: string | null; officialUrl: string | null; note: string | null; places: Array<{ country: string; region: string; venue: string | null }> };

/**
 * Events we know are coming, looked up in December 2026 from news reports, to
 * begin the list with. Editing or removing one saves it on the list. A starter
 * only fills in a draft; a person checks it with the organiser before
 * it is published. Leave out anything that is not known.
 */
export const STARTERS: Starter[] = [
  { id: "kilimanjaro-marathon", name: "Kilimanjaro Marathon", startsOn: "2027-02-07", endsOn: "2027-02-07", officialUrl: "https://www.kilimanjaromarathon.com", places: [["TZ", "Moshi", "Moshi Cooperative University"]] },
  { id: "afcon", name: "AFCON 2027", startsOn: "2027-06-19", endsOn: "2027-07-17", officialUrl: "https://www.cafonline.com", places: [["TZ", "Dar es Salaam", "Benjamin Mkapa Stadium"], ["TZ", "Arusha", "Samia Suluhu Hassan Stadium"], ["TZ", "Zanzibar", "Fumba Stadium"], ["KE", "Nairobi", ""], ["UG", "Kampala", ""], ["UG", "Hoima", ""]] },
  { id: "dodoma-marathon", name: "NBC Dodoma Marathon", expected: "Late July 2027", officialUrl: "", places: [["TZ", "Dodoma", "Jamhuri Stadium"]] },
  { id: "world-athletics", name: "World Athletics Championships", startsOn: "2029-09-08", endsOn: "2029-09-16", officialUrl: "https://worldathletics.org", places: [["KE", "Nairobi", ""]] },
  { id: "african-grand-prix", name: "African Grand Prix", expected: "Early 2030s", officialUrl: "https://www.formula1.com", places: [["RW", "Bugesera", ""]] },
];
export const starterForm = (s?: Starter): Form => ({
  name: s?.name ?? "", known: !s?.expected, startsOn: s?.startsOn ?? "", endsOn: s?.endsOn ?? "", expected: s?.expected ?? "", story: "", officialUrl: s?.officialUrl ?? "",
  places: s ? s.places.map(([country, region, venue]) => newPlace({ country, region, venue })) : [newPlace()],
});
const words = (name: string) => name.toLowerCase().replace(/\b(20\d\d|the|international|tanzania)\b/g, "").replace(/[^a-z]+/g, " ").trim();
/** Starters without a page yet, and not over. */
export const openStarters = (events: Array<Pick<AdminEvent, "name">>, today: string) => {
  const have = new Set(events.map((e) => words(e.name)));
  return STARTERS.filter((s) => !have.has(words(s.name)) && (!s.endsOn || s.endsOn >= today));
};
const starterOf = (l: Listed): Starter => ({ id: l.key, key: l.key, name: l.name, startsOn: l.startsOn ?? undefined, endsOn: l.endsOn ?? undefined, expected: l.expected ?? undefined, officialUrl: l.officialUrl ?? "", note: l.note ?? "", places: l.places.map((p) => [p.country, p.region, p.venue ?? ""]) });
export const isOver = (s: Pick<Starter, "endsOn">, today: string) => Boolean(s.endsOn && s.endsOn < today);
/** Everything coming that has no page: the list, and what we looked up. Soonest first, then the undated, then those whose dates have passed. */
export function comingEvents({ events, coming = [], dropped = [], today }: { events: Array<Pick<AdminEvent, "name" | "state">>; coming?: Listed[]; dropped?: Listed[]; today: string }): Starter[] {
  const paged = new Set(events.filter((e) => e.state !== "ENDED" && e.state !== "DECLINED").map((e) => words(e.name)));
  // The address keeps the first name, so one that was renamed is still known.
  const seen = [...events, ...[...coming, ...dropped].flatMap((l) => [{ name: l.name }, { name: l.slug.replace(/-/g, " ") }])];
  const rank = (s: Starter) => (isOver(s, today) ? `3${s.endsOn}` : s.startsOn ? `1${s.startsOn}` : `2${/20\d\d/.exec(s.expected ?? "")?.[0] ?? "9999"}`);
  return [...coming.filter((l) => !paged.has(words(l.name))).map(starterOf), ...openStarters(seen, today)].sort((a, b) => rank(a).localeCompare(rank(b)));
}

export type Step = "EVENT" | "DATES" | "CITIES" | "STAYS" | "PARTNERS";
export type Gap = { step: Step; text: string; place?: string };

/** How close a car can come to a pin; null when the road service did not answer. */
export type Road = { metres: number; at: [number, number] } | null;
export const ROAD_WITHIN_M = 100;
export const spotOf = (country: string, point: Point) => `${country}|${point.latitude}|${point.longitude}`;

/** What stands between this form and a page guests can see, in the order it is filled in. */
export function gapsOf(form: Form, open: string[], today: string): Gap[] {
  const gaps: Gap[] = [];
  if (form.name.trim().length < 3) gaps.push({ step: "EVENT", text: "Name the event" });
  if (form.story.trim().length < 20) gaps.push({ step: "EVENT", text: "Tell its story" });
  if (form.known ? !form.startsOn || !form.endsOn : form.expected.trim().length < 2) gaps.push({ step: "DATES", text: form.known ? "Choose the dates" : "Say when it is expected" });
  else if (form.known && form.endsOn < today) gaps.push({ step: "DATES", text: "These dates are over" });
  for (const p of form.places) {
    if (p.region.trim().length < 2) gaps.push({ step: "CITIES", text: "Name the city", place: p.id });
    else if (open.includes(p.country) && !p.venue.trim()) gaps.push({ step: "CITIES", text: `Name the venue in ${p.region}`, place: p.id });
    else if (open.includes(p.country) && !p.point) gaps.push({ step: "CITIES", text: `Drop the pin in ${p.region}`, place: p.id });
  }
  if (!form.places.some((p) => open.includes(p.country))) gaps.push({ step: "CITIES", text: "Add a city where NoLSAF books stays" });
  return gaps;
}
/** Enough to keep as a draft. */
export const savable = (form: Form) => form.name.trim().length >= 3 && Boolean(form.known ? form.startsOn && form.endsOn : form.expected.trim().length >= 2) && form.places.every((p) => p.region.trim().length >= 2);

export const daysBetween = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);
export const eachDay = (from: string, to: string) => (from && to ? Array.from({ length: Math.min(MAX_EVENT_DAYS, Math.max(0, daysBetween(from, to) + 1)) }, (_, i) => new Date(Date.parse(from) + i * 86_400_000).toISOString().slice(0, 10)) : []);
