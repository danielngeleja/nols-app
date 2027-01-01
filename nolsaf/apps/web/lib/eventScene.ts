/** What the picture on an event page shows: read from the event itself, so a race, a match and a concert never look the same. */
export type EventKind = "MOTOR" | "SAIL" | "ROAD" | "STAGE" | "STADIUM" | "HALL" | "GATHERING";
export type Land = "MOUNTAIN" | "WATER" | "HILLS";

// The first that matches wins: "Dhow race" sails before it runs, "World Cup of music" is still a cup.
const KINDS: [EventKind, RegExp][] = [
  ["MOTOR", /\b(grand prix|formula (one|1)|f1|gp|rally|motor ?sports?|motocross|motorbikes?|magari)\b/i],
  ["SAIL", /\b(dhows?|sailing|regatta|boat race|ngalawa|yachts?)\b/i],
  ["ROAD", /\b(marathons?|runs?|runners?|running|races?|mbio|kimbia|triathlon|cycling|bike|walkathon|trail|10k|21k|42k)\b/i],
  ["STADIUM", /\b(afcon|chan|cup|kombe|football|soccer|mpira|league|ligi|derby|rugby|cricket|netball|basketball|athletics|olympics?|championships?|tournament|match(es)?|boxing|games)\b/i],
  ["STAGE", /\b(festival|tamasha|concerts?|music|muziki|jazz|sauti|carnival|fashion|film|theatre|comedy|awards|dance|dj)\b/i],
  ["HALL", /\b(conference|summit|expo|exhibition|maonesho|sabasaba|nane ?nane|trade fair|forum|congress|convention|mkutano|symposium|workshop|seminar|graduation|mahafali)\b/i],
];
const kindIn = (text: string | null | undefined) => (text ? KINDS.find(([, words]) => words.test(text))?.[0] : undefined);
/** The name decides; the story only helps when the name says nothing. Anything unknown is a gathering, which is always true. */
export const kindOf = (name: string, story?: string | null): EventKind => kindIn(name) ?? kindIn(story) ?? "GATHERING";

const MOUNTAIN = /kilimanjaro|moshi|arusha|\bhai\b|rombo|marangu|\bmeru\b|machame|usambara|lushoto|mbeya/i;
const WATER = /dar es salaam|zanzibar|unguja|pemba|tanga\b|mtwara|lindi|pwani|bagamoyo|kilwa|mafia|mombasa|malindi|lamu|diani|kilifi|mwanza|bukoba|kagera|kigoma|musoma|kisumu|entebbe/i;
const CITY = /dar es salaam|nairobi|kigali|kampala|mombasa|dodoma|mwanza|arusha/i;
/** The land behind it: the mountain, the water or the hills, with a skyline for the big cities. */
export function landOf(region: string | null, kind: EventKind): { land: Land; city: boolean } {
  const place = region ?? "";
  return { land: kind === "SAIL" || WATER.test(place) ? "WATER" : MOUNTAIN.test(place) ? "MOUNTAIN" : "HILLS", city: CITY.test(place) };
}

/** Where the sun stands: low when the event is a year away, overhead on the day. */
export function sunOf(today: string, startsOn: string | null, endsOn: string | null): { at: number; days: number | null; state: "UNKNOWN" | "COMING" | "ON" | "OVER" } {
  if (!startsOn) return { at: 0.04, days: null, state: "UNKNOWN" };
  if (today > (endsOn ?? startsOn)) return { at: 1, days: null, state: "OVER" };
  if (today >= startsOn) return { at: 1, days: 0, state: "ON" };
  const days = Math.round((Date.parse(startsOn) - Date.parse(today)) / 86_400_000);
  return { at: Math.max(0.04, 1 - days / 365), days, state: "COMING" };
}

/** While an event runs and a week or less remains: "4 days left". Null at any other time. */
export function daysLeft(today: string, startsOn: string | null, endsOn: string | null): string | null {
  if (sunOf(today, startsOn, endsOn).state !== "ON") return null;
  const left = Math.round((Date.parse(endsOn ?? startsOn!) - Date.parse(today)) / 86_400_000);
  if (left > 7) return null;
  if (left > 0) return `${left} ${left === 1 ? "day" : "days"} left`;
  return !endsOn || endsOn === startsOn ? "Today" : "Last day";
}

/** Its last week as a ring that runs out: how much is left (0 to 1), and how close the end is. Null when it is not running out. */
export function runsOut(today: string, startsOn: string | null, endsOn: string | null): { part: number; heat: 0 | 1 | 2 } | null {
  const said = daysLeft(today, startsOn, endsOn);
  if (!said || said === "Today") return null;
  const left = parseInt(said, 10) || 0;
  return { part: Math.max(0.07, left / 7), heat: left > 4 ? 0 : left > 2 ? 1 : 2 };
}
/** Green, then amber, then burnt orange: each reads on white. */
export const HEAT = ["#02665e", "#a85f08", "#c2410c"] as const;

/** Said when an event has no story of its own. */
export const kindLine: Record<EventKind, string> = {
  MOTOR: "Sleep close and be in your place before the engines start.",
  SAIL: "Sleep close and be at the water when the sails go up.",
  ROAD: "Sleep close, rest well and be fresh at the start.",
  STADIUM: "Sleep close, and the way back after the match is short.",
  STAGE: "Sleep close and stay until the last song.",
  HALL: "Sleep close and be in your seat on time.",
  GATHERING: "Sleep close and enjoy every moment of it.",
};
