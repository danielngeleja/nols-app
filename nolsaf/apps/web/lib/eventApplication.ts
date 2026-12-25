/** What a sales partner answers when applying for an event page, the words for it, and what is still missing. */
export const KINDS = [["RACE", "Race"], ["MATCH", "Match or tournament"], ["CONFERENCE", "Conference"], ["FESTIVAL", "Festival"], ["OTHER", "Something else"]] as const;
export const PROOFS = [["POSTER", "Poster"], ["LETTER", "Letter"], ["NEWS", "News or post"]] as const;
export const TIES = [["ORGANISER", "I work with the organiser"], ["TAKING_PART", "I take part"], ["ANNOUNCED", "I saw it announced"]] as const;
export const CROWDS = [["UNDER_500", "Under 500"], ["TO_2000", "500 to 2,000"], ["TO_10000", "2,000 to 10,000"], ["OVER_10000", "More"]] as const;
export const FROMS = [["SAME_CITY", "The same city"], ["REGIONS", "Other regions"], ["ABROAD", "Abroad"]] as const;
export const OWN_STAYS = [["HAVE", "I have some"], ["BRING", "I will bring owners"], ["NONE", "None yet"]] as const;
export const wordFor = (list: ReadonlyArray<readonly [string, string]>, key: string) => list.find(([one]) => one === key)?.[1] ?? key;

export type Point = { latitude: number; longitude: number };
export type Around = { road: { metres: number } | null; within: number; mine: number };
export type Application = {
  name: string; kind: string; country: string; region: string; venue: string; point: Point | null; known: boolean; startsOn: string; endsOn: string; expected: string;
  organiser: string; organiserContact: string; officialUrl: string; proofKind: string; proofUrl: string; tie: string; note: string;
  crowd: string; guestsFrom: string; nights: number; ownStays: string; sharePlan: string;
};
export const EMPTY: Application = {
  name: "", kind: "", country: "TZ", region: "", venue: "", point: null, known: true, startsOn: "", endsOn: "", expected: "", organiser: "", organiserContact: "", officialUrl: "", proofKind: "", proofUrl: "", tie: "", note: "",
  crowd: "", guestsFrom: "", nights: 0, ownStays: "", sharePlan: "",
};

/** What the API gives back of an application: never the organiser's contact or the photo. */
export type SentAnswers = Pick<Application, "kind" | "organiser" | "proofKind" | "tie" | "crowd" | "guestsFrom" | "nights" | "ownStays" | "sharePlan"> & {
  ownStaysNear: number; proofUrl: string | null; country: string; region: string; venue: string | null; latitude: number | null; longitude: number | null; officialUrl: string | null; note: string | null;
};
/** The form filled in again, to correct and send once more. */
export function applicationFrom(event: { name: string; startsOn: string | null; endsOn: string | null; expected: string | null }, a: SentAnswers): Application {
  return {
    name: event.name, kind: a.kind, country: a.country, region: a.region, venue: a.venue ?? "", point: a.latitude != null && a.longitude != null ? { latitude: a.latitude, longitude: a.longitude } : null,
    known: Boolean(event.startsOn), startsOn: event.startsOn ?? "", endsOn: event.endsOn && event.endsOn !== event.startsOn ? event.endsOn : "", expected: event.expected ?? "",
    organiser: a.organiser, organiserContact: "", officialUrl: a.officialUrl ?? "", proofKind: a.proofKind, proofUrl: a.proofUrl ?? "", tie: a.tie, note: a.note ?? "", crowd: a.crowd, guestsFrom: a.guestsFrom, nights: a.nights, ownStays: a.ownStays, sharePlan: a.sharePlan,
  };
}

const HOTEL = /hotel|lodge|resort|motel|guest ?house/i;
const site = (value: string) => /^(https:\/\/)?[^\s/]+\.[^\s/]{2,}(\/\S*)?$/i.test(value.trim());
export const withHttps = (value: string) => { const v = value.trim(); return v && !/^[a-z]+:/i.test(v) ? `https://${v}` : v; };
export const hotelVenue = (a: Application) => a.kind !== "CONFERENCE" && HOTEL.test(a.venue);
export const hotelSite = (a: Application) => HOTEL.test(a.officialUrl);
const reachable = (value: string) => value.replace(/\D/g, "").length >= 9 || /^\S+@\S+\.\S{2,}$/.test(value.trim());
const long = (value: string, least: number) => value.trim().length >= least;

/** "todo" has to be answered before sending. "doubt" may be sent, but NoLSAF will look at it closely. */
export type Check = { says: string; state: "ok" | "todo" | "doubt" };
export function checksOf(a: Application, photo: boolean, around: Around | null): [Check[], Check[], Check[]] {
  const check = (says: string, done: unknown, doubt?: string | false | null): Check => (done ? (doubt ? { says: doubt, state: "doubt" } : { says, state: "ok" }) : { says, state: "todo" });
  const far = around?.road && around.road.metres > around.within ? `The pin is ${around.road.metres} m from a road` : null, asked = hotelVenue(a) || hotelSite(a);
  return [
    [
      check("Full name and kind", long(a.name, 5) && a.kind), check(a.known ? "Dates" : "When it is expected", a.known ? a.startsOn : long(a.expected, 2)), check("City", long(a.region, 2)),
      ...(a.known || a.venue.trim() ? [check("Stadium or start line", long(a.venue, 2), hotelVenue(a) && "The start place looks like a hotel")] : []),
      ...(a.known || a.point ? [check("Exact point on the map", a.point, far)] : []),
    ],
    [
      check("Organiser named", long(a.organiser, 3)), check("Someone NoLSAF can call", reachable(a.organiserContact)), check("Organiser's own page", site(a.officialUrl), hotelSite(a) && "This page looks like a hotel's"),
      ...(asked ? [check("The hotel explained", long(a.note, 10))] : []), check("Proof added", a.proofKind === "NEWS" ? site(a.proofUrl) : a.proofKind && photo), check("How you know it", a.tie),
    ],
    [
      check("Crowd size", a.crowd), check("Guests who need a bed", a.guestsFrom, a.guestsFrom === "SAME_CITY" && "Few people from the same city need a bed"), check("Nights", a.nights),
      check("Stays to offer", a.ownStays, a.ownStays === "NONE" && "You have no stay near it yet"), check("A plan to share it", long(a.sharePlan, 6)),
    ],
  ];
}
export const finished = (checks: Check[]) => checks.every((check) => check.state !== "todo");

/** What is sent: only what belongs to the choices made. */
export function toSend({ point, known, startsOn, endsOn, expected, proofUrl, note, officialUrl, ...rest }: Application) {
  return { ...rest, ...(point ?? {}), ...(known ? { startsOn, endsOn } : { expected }), officialUrl: withHttps(officialUrl), proofUrl: rest.proofKind === "NEWS" ? withHttps(proofUrl) : "", note, declared: true };
}

const KEPT = "nolsaf:event-application", KEEP_MS = 14 * 86_400_000;
/** Kept on this device for two weeks. The organiser's contact and the photo are not. */
export function readDraft(): Application | null {
  try {
    const { at, form } = JSON.parse(localStorage.getItem(KEPT) ?? "null") ?? {};
    return form && Date.now() - at < KEEP_MS ? { ...EMPTY, ...form } : null;
  } catch { return null; }
}
export function keepDraft(form: Application | null) {
  try { if (form) localStorage.setItem(KEPT, JSON.stringify({ at: Date.now(), form: { ...form, organiserContact: "" } })); else localStorage.removeItem(KEPT); } catch { /* Private browsing: nothing is kept. */ }
}
