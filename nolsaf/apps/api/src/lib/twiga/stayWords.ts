/*
 * What kind of stay is this message asking for?
 *
 * People type "apartment in dar" or "2 bedroom masaki under 150,000", not an
 * @ tag. This reads the place, the kind of stay, its size, the party, the
 * budget and the dates out of ordinary words, in English and Kiswahili. Like
 * stayDates it is a small predictable parser: what it does not recognise it
 * leaves alone, so Twiga asks instead of guessing.
 */
import { parseStay, type StayRequest } from "./stayDates";

export type KnownPlace = {
  name: string;
  /** Words that name it in a message, lower case. */
  words: string[];
  /** What to look for in a listing's region, district, ward or city. */
  terms: string[];
  /** The wider place to try when it has nothing. */
  near?: string;
};

export type StayWords = {
  place: KnownPlace | null;
  types: string[];
  /** 0 is a private room; 4 is four or more, as on the stays page. */
  bedrooms: number | null;
  guests: number | null;
  maxPrice: number | null;
  monthly: boolean;
  /** Amenities named; Twiga does not filter by these and says so. */
  amenity: string | null;
  stay: StayRequest;
  /** The message names a stay: "apartment", "room", "place to stay". */
  noun: boolean;
  /** Nothing but a place name. */
  onlyPlace: boolean;
};

const place = (name: string, words: string[] = [], terms: string[] = [], near?: string): KnownPlace => ({
  name, words: [name.toLowerCase(), ...words], terms: [name.toLowerCase(), ...terms], near,
});
const within = (near: string, names: string[]) => names.map((name) => place(name, [], [], near));

/** Tanzania's regions and the areas travellers name. More come from live listings. */
export const PLACES: KnownPlace[] = [
  place("Dar es Salaam", ["dar-es-salaam", "dar es salam", "daresalaam", "dar", "dsm"], ["dar-es-salaam"]),
  place("Oyster Bay", ["oysterbay"], ["oysterbay"], "Dar es Salaam"),
  ...within("Dar es Salaam", ["Masaki", "Mikocheni", "Kigamboni", "Kariakoo", "Sinza", "Mbezi", "Kinondoni", "Ilala", "Temeke", "Ubungo"]),
  place("Zanzibar", ["unguja", "znz"], ["unguja", "pemba", "mjini magharibi"]),
  place("Stone Town", ["stonetown"], ["stonetown"], "Zanzibar"),
  ...within("Zanzibar", ["Nungwi", "Kendwa", "Paje", "Jambiani", "Matemwe", "Pemba"]),
  place("Kilimanjaro"), place("Moshi", [], [], "Kilimanjaro"),
  place("Pwani", [], []), place("Bagamoyo", [], [], "Pwani"), place("Kibaha", [], [], "Pwani"),
  place("Mara", [], []), place("Musoma", [], [], "Mara"), place("Serengeti", [], [], "Mara"),
  place("Kagera"), place("Bukoba", [], [], "Kagera"),
  place("Ngorongoro", [], [], "Arusha"), place("Karatu", [], [], "Arusha"), place("Mikumi", [], [], "Morogoro"),
  ...["Arusha", "Dodoma", "Geita", "Iringa", "Katavi", "Kigoma", "Lindi", "Manyara", "Mbeya", "Morogoro", "Mtwara", "Mwanza", "Njombe", "Rukwa", "Ruvuma", "Shinyanga", "Simiyu", "Singida", "Songwe", "Tabora", "Tanga"].map((name) => place(name)),
];
// Ordinary Kiswahili words too ("coast", "times"), so they need "region" beside them.
for (const name of ["pwani", "mara"]) PLACES.find((entry) => entry.name.toLowerCase() === name)!.words = [`${name} region`, `mkoa wa ${name}`];

const TYPES: Array<[RegExp, string[]]> = [
  [/\b(guest ?-?houses?|nyumba (ya|za) wageni|gesti)\b/, ["GUEST_HOUSE"]],
  [/\b(town ?-?houses?)\b/, ["TOWNHOUSE"]],
  [/\b(ap+artments?|appartments?|flats?|apatimenti|fleti)\b/, ["APARTMENT"]],
  [/\b(hotels?|hoteli)\b/, ["HOTEL"]],
  [/\b(lodges?|loji)\b/, ["LODGE"]],
  [/\b(villas?)\b/, ["VILLA"]],
  [/\b(condos?)\b/, ["CONDO"]],
  [/\b(bungalows?)\b/, ["BUNGALOW"]],
  [/\b(cabins?)\b/, ["CABIN"]],
  [/\b(home ?-?stays?)\b/, ["HOMESTAY"]],
  [/\b(hostels?|hosteli)\b/, ["HOSTEL"]],
  [/\b(houses?|nyumba)\b/, ["HOUSE", "TOWNHOUSE", "VILLA", "BUNGALOW"]],
];
const GENERIC = /\b(rooms?|studios?|resorts?|accommodations?|accomodations?|(place|somewhere|where|need) to (stay|sleep)|(a|any) place|stays?|chumba|vyumba|malazi|(pa|mahali pa) (kulala|kukaa|kufikia))\b/;
const MONTHLY = /\b(monthly|per month|by the month|a month|long[- ]?(stays?|term)|rent for \d+ months?|\d+ months?|kwa mwezi|miezi|upangaji|(ya|za|cha|vya|pa) kupanga|kupangisha)\b/;
const AMENITY = /\b(pool|swimming pool|wi-?fi|parking|breakfast|gym|kitchen|air condition(?:ing|er)|beach ?front|bwawa|maegesho|kiyoyozi)\b/;
const NUMBER: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, moja: 1, kimoja: 1, viwili: 2, vitatu: 3, vinne: 4 };

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
export const plainWords = (text: string) => text.toLowerCase().replace(/[’'`]/g, "").replace(/[_\s]+/g, " ").trim();

/** One letter missing, added or changed. */
export function oneSlip(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  const [restA, restB] = [a.slice(i), b.slice(i)];
  return restA.slice(1) === restB.slice(1) || restA === restB.slice(1) || restA.slice(1) === restB;
}

export function findPlace(message: string, known: KnownPlace[]): { place: KnownPlace; word: string } | null {
  const text = plainWords(message);
  let best: { place: KnownPlace; word: string } | null = null;
  for (const entry of known) for (const word of entry.words) {
    // The longest name wins, and an area beats the region around it.
    if (best && (word.length < best.word.length ? !(entry.near === best.place.name) : best.place.near === entry.name)) continue;
    if (new RegExp(`(^|[^\\p{L}])${escape(word)}($|[^\\p{L}])`, "u").test(text)) best = { place: entry, word };
  }
  if (best) return best;
  for (const token of text.match(/[\p{L}]{6,}/gu) ?? []) {
    const hit = known.find((entry) => entry.words.some((word) => word.length >= 6 && oneSlip(token, word)));
    if (hit) return { place: hit, word: token };
  }
  return null;
}

function budget(text: string): number | null {
  if (/\$|\busd\b|dollars?/.test(text)) return null;
  const amount = "(?:tzs|tsh|tshs|sh)?\\.?\\s*(\\d{1,3}(?:[, ]\\d{3})+|\\d+(?:\\.\\d+)?)\\s*(k|elfu|thousand|laki|million|milioni|m)?\\b";
  const cue = new RegExp(`\\b(?:under|below|less than|max(?:imum)?|up to|at most|budget(?: is| of| ya)?|chini ya|isizidi|isiyozidi|mpaka)\\s*:?\\s*${amount}`).exec(text);
  const bare = cue ?? /\b(?:tzs|tshs?)\.?\s*(\d{1,3}(?:[, ]\d{3})+|\d+)\s*(k)?\b/.exec(text) ?? /\b(\d{2,3})\s*(k)\b/.exec(text) ?? /\b(\d{1,3}(?:,\d{3})+)()\b/.exec(text);
  if (!bare) return null;
  const times = { k: 1e3, elfu: 1e3, thousand: 1e3, laki: 1e5, million: 1e6, milioni: 1e6, m: 1e6 }[bare[2] as string] ?? 1;
  const value = Number(bare[1].replace(/[, ]/g, "")) * times;
  return value >= 5_000 && value <= 50_000_000 ? value : null;
}

function bedroomCount(text: string): number | null {
  const found = /\b(\d{1,2}|one|two|three|four|five)[\s-]*(?:bed ?-?rooms?|beds?|bdrm?s?|br|bhk)\b/.exec(text)
    ?? /\bvyumba(?: vya kulala)? (viwili|vitatu|vinne|\d{1,2})\b/.exec(text);
  if (!found) return null;
  const count = NUMBER[found[1]] ?? Number(found[1]);
  return count > 0 ? Math.min(count, 4) : null;
}

/** `message` should have mention tokens removed, as for parseStay. */
export function readStayWords(message: string, known: KnownPlace[], now: Date = new Date()): StayWords {
  const text = plainWords(message);
  const where = findPlace(message, known);
  const stay = parseStay(message, now);
  let rest = text;
  const types: string[] = [];
  for (const [pattern, kinds] of TYPES) {
    if (!pattern.test(rest)) continue;
    types.push(...kinds);
    // "guest house" must not also count as a house.
    rest = rest.replace(new RegExp(pattern, "g"), " ");
  }
  const guests = stay.guests ?? (Number(/\b(?:family|group|party|familia) (?:of|ya) (?:watu )?(\d{1,2})\b/.exec(text)?.[1]) || null);
  const leftover = where ? text.replace(where.word, " ").replace(/\b(in|at|to|near|the|region|please|kwa|katika|huko)\b/g, " ").replace(/[^\p{L}\d]+/gu, "") : text;
  return {
    place: where?.place ?? null,
    types: [...new Set(types)],
    bedrooms: bedroomCount(text),
    guests,
    maxPrice: budget(text),
    monthly: MONTHLY.test(text),
    amenity: AMENITY.exec(text)?.[1] ?? null,
    stay,
    noun: types.length > 0 || GENERIC.test(rest),
    onlyPlace: Boolean(where) && leftover === "",
  };
}

/** Adds what was said a moment ago; anything said now wins. */
export function withEarlier(now: StayWords, before: StayWords): StayWords {
  return {
    ...now,
    place: now.place ?? before.place,
    types: now.types.length ? now.types : before.types,
    bedrooms: now.bedrooms ?? before.bedrooms,
    guests: now.guests ?? before.guests,
    maxPrice: now.maxPrice ?? before.maxPrice,
    monthly: now.monthly || before.monthly,
    amenity: now.amenity ?? before.amenity,
    stay: now.stay.mentionsDates ? now.stay : before.stay.mentionsDates ? before.stay : now.stay,
    noun: now.noun || before.noun,
  };
}
