import { prisma } from "@nolsaf/prisma";
import { freeRoomsOf, freeStays, parseAvailabilityDate, STAY_AVAILABILITY_SELECT, type StayAvailability } from "../stayAvailability";
import { homeUnits, sizeBucket } from "../homeSizes";
import { longStayOpen } from "../longStay/fees";
import { MONTHLY_ON_SALE_WHERE } from "../longStay/leaseBlock";
import { askForDates, guestPriceOf, listingLine, money, placeName, problemText, propertySelect, rangeLabel, standardCommission, tripParams, TYPE_LABELS, withoutTokens, type Lang, type Listing, type PlaceAnswer } from "./placeAnswers";
import { dateChoices } from "./stayCalendar";
import { todayInEat } from "./stayDates";
import { PLACES, plainWords, readStayWords, withEarlier, type KnownPlace, type StayWords } from "./stayWords";
import type { TwigaResolution } from "./types";

/*
 * Finding a stay from plain words: "2 bedroom apartment in dar this weekend".
 *
 * stayWords reads the message; this decides whether it is a search at all,
 * looks at live listings with the same availability and price rules as the
 * stays page, and says what it found. When nothing fits it says so first, then
 * gives up one wish at a time to show the closest real options.
 */

const t = (lang: Lang, en: string, sw: string) => (lang === "sw" ? sw : en);
/** Listings read for one answer, and how many of them have their dates checked. */
const READ_AT_MOST = 300, CHECK_AT_MOST = 40;

type Stay = Listing & { ward: string | null; roomsSpec: unknown };

/* ── places ───────────────────────────────────────────────────────────── */

const PLACES_FOR_MS = 10 * 60 * 1000;
let livePlaces: { until: number; list: KnownPlace[] } | null = null;
// Ward and district names that are ordinary words.
const NOT_A_PLACE = new Set(["mjini", "vijijini", "kati", "kaskazini", "kusini", "magharibi", "mashariki", "town", "city", "urban", "rural", "other", "none", "north", "south", "east", "west", "central", "tanzania", "nyumba", "chumba"]);

/** The places Twiga knows by name plus every region and district with a listing. */
export async function knownPlaces(): Promise<KnownPlace[]> {
  if (livePlaces && livePlaces.until > Date.now()) return livePlaces.list;
  const list = [...PLACES];
  try {
    const rows = await prisma.property.findMany({
      where: { status: "APPROVED" }, distinct: ["regionName", "district"], select: { regionName: true, district: true }, take: 500,
    });
    const known = new Set(list.flatMap((place) => place.words));
    for (const { regionName, district } of rows) for (const raw of [regionName, district]) {
      const name = placeName(raw ?? ""), word = plainWords(name);
      if (word.length < 4 || known.has(word) || NOT_A_PLACE.has(word) || !/^[\p{L} ]+$/u.test(word)) continue;
      known.add(word);
      list.push({ name, words: [word], terms: [word], near: raw === district && regionName ? placeName(regionName) : undefined });
    }
    livePlaces = { until: Date.now() + PLACES_FOR_MS, list };
  } catch (error: any) {
    console.warn("Twiga could not read listing places:", error?.message || error);
  }
  return list;
}

const flat = (value: string) => ` ${value.toLowerCase().replace(/[^\p{L}\d]+/gu, " ").trim()} `;
export const isIn = (stay: Pick<Stay, "regionName" | "district" | "ward" | "city">, place: KnownPlace) => {
  const where = [stay.regionName, stay.district, stay.ward, stay.city].map((value) => flat(value ?? "")).join("|");
  return place.terms.some((term) => where.includes(flat(term)));
};
const isRegion = (place: KnownPlace) => !place.near;

/* ── is this a search? ────────────────────────────────────────────────── */

/** Answers a search may replace. Any other clear answer, such as a refund or a tour, stands. */
const GIVES_WAY = new Set(["too-short", "properties", "pricing", "amenities", "nearby", "how-to-book", "about-nolsaf", "greeting", "dest-zanzibar", "dest-dar", "dest-northern", "dest-tanzania", "best-time"]);
/** Never taken over on a noun alone, even when the match was only close. */
const SERIOUS = new Set(["cancellation-refund", "payment-failed", "booking-status", "account-login", "which-id", "trust-safety", "become-owner"]);
/** Someone writing about a stay they already have, or their own property. */
const OWN = /\b(my|our|your|this|yangu|yetu|langu|changu) (\w+ )?(room|stay|house|apartment|hotel|place|property|villa|lodge|booking|reservation|chumba|nyumba|hoteli)\b|\b(cancel|refund|cancellation|complain\w*|dirty|broken|noisy|extend|already (booked|paid)|checked in|i am (at|in) the|i have an? (hotel|house|apartment|property|lodge|villa)|ghairi|rudishi\w*)\b/;
const NOT_A_STAY = /\b(hall|venue|(early|late) (check|arrival|departure)|what time|wedding|conference|meeting room|tours?|safari|flights?|ferry|taxi|airport (pickup|transfer)|office space|plot|land for sale|for sale|to buy|ukumbi|harusi)\b/;
/** A place people name for what is there, not only to sleep. */
const PARKS = new Set(["Serengeti", "Ngorongoro", "Mikumi", "Kilimanjaro"]);
const ASKS_ABOUT = /\b(what|why|when|who|tell me about|things to do|visit|nini|kwa nini)\b/;

export function isStaySearch(message: string, words: StayWords, found: Pick<TwigaResolution, "entryId" | "confidence">, earlier: StayWords | null): boolean {
  const text = plainWords(message);
  if (OWN.test(text) || NOT_A_STAY.test(text)) return false;
  const rental = words.monthly && (words.noun || /\blong[- ]?(stay|term)\b/.test(text));
  const entry = found.entryId;
  // Only an exact match scores 1. While a search is under way, a spelling-based
  // guess at another topic must not take "For 2 people" away from it.
  const open = !entry || GIVES_WAY.has(entry) || found.confidence < 0.75
    || (found.confidence < 1 && !SERIOUS.has(entry) && Boolean(earlier || words.noun)) || (rental && entry === "booking-status");
  if (!open) return false;
  if (entry === "how-to-book" && !words.place && !words.stay.mentionsDates) return false;
  if (entry === "nearby" && !words.place) return false;
  if (words.noun || rental) {
    // "What is a homestay?" and "do you have hotels with a pool?" differ by what is asked, not by the noun.
    return !/^(what is|what are|whats) an? /.test(text);
  }
  if (words.place && words.stay.mentionsDates) return true;
  if (words.onlyPlace && (earlier || !PARKS.has(words.place!.name))) return true;
  // Adding to a search under way: "for 2 people", "under 100,000", "what about Arusha?"
  const adds = words.place || words.stay.mentionsDates || words.stay.nights || words.guests || words.bedrooms || words.maxPrice;
  return Boolean(earlier && adds) && text.split(" ").length <= 10 && !(words.place && ASKS_ABOUT.test(text) && !/^what about\b/.test(text));
}

const CONTEXT_WINDOW_MS = 30 * 60 * 1000;

/** What the visitor has said about their stay in the last half hour, newest first. */
async function earlierWords(conversationId: number, beforeMessageId: number, places: KnownPlace[], now: Date): Promise<StayWords | null> {
  // @ts-ignore - Prisma Client needs regeneration after schema changes
  const rows = await prisma.chatbotMessage.findMany({
    where: { conversationId, role: "user", id: { lt: beforeMessageId }, createdAt: { gte: new Date(now.getTime() - CONTEXT_WINDOW_MS) } },
    orderBy: { id: "desc" }, take: 8, select: { content: true },
  });
  let found: StayWords | null = null;
  for (const row of rows) {
    const content = String(row.content);
    // A tagged place starts its own thread, which recentPlace follows.
    if (withoutTokens(content) !== content) break;
    const text = plainWords(content);
    if (OWN.test(text) || NOT_A_STAY.test(text)) continue;
    const words = readStayWords(content, places, now);
    if (!words.noun && !words.place && !words.stay.mentionsDates && !words.guests && !words.maxPrice && !words.bedrooms) continue;
    found = found ? withEarlier(found, words) : words;
    // The message that began the search; anything older was another one.
    if (words.noun && words.place) break;
  }
  return found && (found.noun || found.place) ? found : null;
}

/* ── finding ──────────────────────────────────────────────────────────── */

type Wishes = Pick<StayWords, "place" | "types" | "bedrooms" | "guests" | "maxPrice" | "stay">;

async function readStays(place: KnownPlace | null): Promise<Stay[]> {
  const rows = await prisma.property.findMany({
    where: {
      status: "APPROVED", rentalMode: "NIGHTLY",
      ...(place ? { OR: (["regionName", "district", "ward", "city"] as const).flatMap((field) => place.terms.map((term) => ({ [field]: { contains: term } }))) } : {}),
    },
    orderBy: { id: "desc" }, take: READ_AT_MOST,
    select: { ...STAY_AVAILABILITY_SELECT, ...propertySelect, ward: true },
  }) as unknown as Stay[];
  return place ? rows.filter((row) => isIn(row, place)) : rows;
}

/** Stays matching every wish, at the price a guest pays, cheapest first. */
async function match(all: Stay[], wishes: Wishes, commission: number, seen: Map<number, StayAvailability | null>): Promise<Stay[]> {
  const { types, bedrooms, guests, maxPrice, stay } = wishes;
  const withPrice = (row: Stay, answer?: StayAvailability): Stay | null => {
    if (bedrooms == null) return { ...row, basePrice: guestPriceOf(row.basePrice, row.services, commission) };
    const units = homeUnits(row as any)
      .filter((unit) => sizeBucket(unit.bedrooms) === bedrooms && (!answer || freeRoomsOf(answer, unit.code, row.roomsSpec) !== 0))
      .sort((a, b) => (a.price ?? Infinity) - (b.price ?? Infinity));
    return units[0] ? { ...row, basePrice: guestPriceOf(units[0].price ?? row.basePrice, row.services, commission) } : null;
  };
  const suits = (row: Stay | null): row is Stay => Boolean(row)
    && (!types.length || types.includes(String(row!.type).toUpperCase()))
    && (!guests || !row!.maxGuests || row!.maxGuests >= guests)
    && (!maxPrice || (Number(row!.basePrice) > 0 && Number(row!.basePrice) <= maxPrice));
  const byPrice = (a: Stay, b: Stay) => (Number(a.basePrice) || Infinity) - (Number(b.basePrice) || Infinity);
  const fitting = all.map((row) => withPrice(row)).filter(suits).sort(byPrice);
  if (!stay.checkIn || !stay.checkOut) return fitting;

  const checking = fitting.slice(0, CHECK_AT_MOST);
  const unseen = checking.filter((row) => !seen.has(row.id));
  if (unseen.length) {
    const free = await freeStays(unseen as any, { checkIn: parseAvailabilityDate(stay.checkIn), checkOut: parseAvailabilityDate(stay.checkOut) }, guests ?? undefined);
    for (const row of unseen) seen.set(row.id, free.get(row.id) ?? null);
  }
  const original = new Map(all.map((row) => [row.id, row]));
  return checking.flatMap((row) => {
    const answer = seen.get(row.id);
    const priced = answer ? withPrice(original.get(row.id)!, answer) : null;
    return suits(priced) ? [priced] : [];
  }).sort(byPrice);
}

/* ── saying it ────────────────────────────────────────────────────────── */

const PLURAL: Record<string, string> = { VILLA: "villas", APARTMENT: "apartments", HOTEL: "hotels", LODGE: "lodges", CONDO: "condos", GUEST_HOUSE: "guest houses", BUNGALOW: "bungalows", CABIN: "cabins", HOMESTAY: "homestays", TOWNHOUSE: "townhouses", HOUSE: "houses" };

/** "apartments with 2 bedrooms", "hotels", "stays"; one of it when `one`. */
function kindName(wishes: Pick<Wishes, "types" | "bedrooms">, lang: Lang, one: boolean): string {
  const main = wishes.types.includes("HOUSE") ? "HOUSE" : wishes.types.length === 1 ? wishes.types[0] : null;
  const noun = lang === "sw" ? (main ? TYPE_LABELS[main].sw : "malazi")
    : one ? (main ? TYPE_LABELS[main].en : "stay") : (main ? PLURAL[main] : "stays");
  if (!wishes.bedrooms) return noun;
  const size = wishes.bedrooms >= 4 ? t(lang, "4 or more", "4 au zaidi") : wishes.bedrooms;
  return lang === "sw" ? `${noun} yenye vyumba vya kulala ${size}` : `${noun} with ${size} bedroom${wishes.bedrooms === 1 ? "" : "s"}`;
}

function listHref(wishes: Wishes, monthly = false): string {
  const params = new URLSearchParams({ rental: monthly ? "long-stay" : "nightly" });
  if (wishes.place) params.set(isRegion(wishes.place) ? "region" : "q", wishes.place.name);
  if (wishes.types.length) params.set("types", wishes.types.join(","));
  if (wishes.bedrooms) params.set("bedrooms", String(wishes.bedrooms));
  if (!monthly) new URLSearchParams(tripParams(wishes.stay, wishes.guests) ?? "").forEach((value, key) => params.set(key, value));
  return `/public/properties?${params}`;
}

/** Places to tap next: where the matching stays are, most first. */
function whereChips(stays: Stay[]): string[] {
  const count = new Map<string, number>();
  for (const stay of stays) if (stay.regionName) {
    const name = placeName(stay.regionName);
    count.set(name, (count.get(name) ?? 0) + 1);
  }
  return [...count].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([name]) => name);
}

const peopleChips = (lang: Lang) => (lang === "sw" ? ["Watu 2", "Watu 4"] : ["For 2 people", "For 4 people"]);
const payChip = (lang: Lang) => (lang === "sw" ? "Naweza kulipa kwa njia gani?" : "Which payment methods can I use?");

async function monthlyAnswer(words: StayWords, lang: Lang): Promise<PlaceAnswer> {
  const at = words.place ? t(lang, ` in ${words.place.name}`, ` ${words.place.name}`) : "";
  const rows = longStayOpen() ? (await prisma.property.findMany({
    where: { status: "APPROVED", ...MONTHLY_ON_SALE_WHERE } as any, take: READ_AT_MOST, select: { ...propertySelect, ward: true, roomsSpec: true },
  }) as unknown as Stay[]).filter((row) => (!words.place || isIn(row, words.place)) && (!words.types.length || words.types.includes(String(row.type).toUpperCase()))) : [];
  if (rows.length) {
    return {
      text: t(lang, `NoLSAF has ${rows.length} ${rows.length === 1 ? "home" : "homes"} to rent by the month${at}. Open the list for the rent and when you can move in.`, `NoLSAF ina nyumba ${rows.length} za kupanga kwa mwezi${at}. Fungua orodha uone kodi na lini unaweza kuhamia.`),
      links: [{ label: t(lang, "Homes by the month", "Nyumba za kupanga"), href: listHref({ ...words, bedrooms: null }, true) }],
      followUps: [],
    };
  }
  return {
    text: t(lang, `There are no homes to rent by the month${at} on NoLSAF right now.\n\nI can find you a nightly stay instead. ${words.place ? "Which dates?" : "Where are you going?"}`, `Kwa sasa hakuna nyumba za kupanga kwa mwezi${at} kwenye NoLSAF.\n\nNaweza kukutafutia malazi ya usiku. ${words.place ? "Tarehe gani?" : "Unakwenda wapi?"}`),
    links: [],
    followUps: lang === "sw" ? ["Hoteli Dar es Salaam", "Hoteli Arusha", "Nataka kuongea na mtu"] : [`Stays in ${words.place?.name ?? "Dar es Salaam"}`, "Talk to a person"],
  };
}

const ABROAD = /\b(kenya|nairobi|mombasa|uganda|kampala|rwanda|kigali|burundi|malawi|zambia|dubai|south africa|cape town)\b/;

export async function answerStayWords(words: StayWords, message: string, lang: Lang, now: Date): Promise<PlaceAnswer> {
  if (words.monthly) return monthlyAnswer(words, lang);

  const today = todayInEat(now);
  const commission = await standardCommission();
  const everywhere = () => readStays(null);
  const { place, stay } = words;
  const here = await readStays(place);
  const seen = new Map<number, StayAvailability | null>();
  const dated = Boolean(stay.checkIn);
  const at = place ? t(lang, ` in ${place.name}`, ` ${place.name}`) : "";
  const range = dated ? rangeLabel(stay, lang) : "";
  const party = words.guests ? t(lang, ` for ${words.guests} ${words.guests === 1 ? "person" : "people"}`, ` kwa watu ${words.guests}`) : "";
  const under = words.maxPrice ? t(lang, ` under ${money(words.maxPrice, "TZS")}`, ` chini ya ${money(words.maxPrice, "TZS")}`) : "";
  const note = words.amenity
    ? t(lang, `I cannot filter by ${words.amenity.replace("wifi", "WiFi")} yet, so check the amenities on each stay.`, "Siwezi kuangalia huduma hizo hapa, hivyo angalia huduma kwenye kila tangazo.") : null;
  const lines = (stays: Stay[], limit = 3) => stays.slice(0, limit).map((row) => listingLine(row, dated ? stay : null, lang)).join("\n");
  const trip = tripParams(stay, words.guests);

  const found = await match(here, words, commission, seen);

  const prices = found.map((row) => Number(row.basePrice)).filter((price) => price > 0);
  const [low, high] = [Math.min(...prices), Math.max(...prices)];
  const costs = !prices.length ? "" : low === high ? t(lang, `, from ${money(low, "TZS")} a night`, `, kuanzia ${money(low, "TZS")} kwa usiku`)
    : t(lang, `, from ${money(low, "TZS")} to ${money(high, "TZS")} a night`, `, kuanzia ${money(low, "TZS")} hadi ${money(high, "TZS")} kwa usiku`);

  if (!place) {
    if (ABROAD.test(plainWords(message))) {
      const all = await match(here, { ...words, types: [], bedrooms: null, maxPrice: null, guests: null }, commission, seen);
      return { text: t(lang, "NoLSAF only has stays in Tanzania for now. Where in Tanzania would you like to stay?", "Kwa sasa NoLSAF ina malazi ya Tanzania tu. Ungependa kukaa wapi Tanzania?"), links: [], followUps: whereChips(all) };
    }
    const pool = found.length ? found : here;
    const opening = found.length
      ? dated
        ? t(lang, `I found ${found.length} ${kindName(words, lang, found.length === 1)}${under} free ${range}${party}.`, `Nimepata ${kindName(words, lang, false)} ${found.length}${under} ${range}${party}.`)
        : t(lang, `NoLSAF has ${found.length} ${kindName(words, lang, found.length === 1)}${under}${party}${costs}.`, `NoLSAF ina ${kindName(words, lang, false)} ${found.length}${under}${party}${costs}.`)
      : dated
        ? t(lang, `I found no ${kindName(words, lang, false)}${under} free ${range}${party}.`, `Sikupata ${kindName(words, lang, false)}${under} ${range}${party}.`)
        : t(lang, `There are no ${kindName(words, lang, false)}${under}${party} on NoLSAF right now.`, `Kwa sasa hakuna ${kindName(words, lang, false)}${under}${party} kwenye NoLSAF.`);
    return {
      text: [opening, note, stay.problem ? problemText(stay, lang) : null, t(lang, "Where are you going?", "Unakwenda wapi?")].filter(Boolean).join("\n\n"),
      links: found.length ? [{ label: t(lang, "See them all", "Yaone yote"), href: listHref(words) }] : [],
      followUps: whereChips(pool),
      trip,
    };
  }

  if (found.length) {
    const from = prices.length && !dated ? t(lang, `, from ${money(Math.min(...prices), found[0].currency)} a night`, `, kuanzia ${money(Math.min(...prices), found[0].currency)} kwa usiku`) : "";
    const opening = dated
      ? t(lang, `${found.length} ${kindName(words, lang, found.length === 1)}${at}${under} ${found.length === 1 ? "is" : "are"} free ${range}${party}:`, `${kindName(words, lang, false)} ${found.length}${at}${under} yako wazi ${range}${party}:`)
      : t(lang, `${place.name} has ${found.length} ${kindName(words, lang, found.length === 1)}${under}${party}${from}:`, `${place.name} ina ${kindName(words, lang, false)} ${found.length}${under}${party}${from}:`);
    return {
      text: [`${opening}\n${lines(found)}`, note, dated ? t(lang, "Tap a stay to open it on those dates.", "Gusa malazi kuyafungua kwa tarehe hizo.") : problemText(stay, lang) ?? askForDates(lang, now)].filter(Boolean).join("\n\n"),
      links: [{ label: t(lang, `See all in ${place.name}`, `Yaone yote ${place.name}`), href: listHref(words) }],
      followUps: dated ? [...(words.guests ? [] : peopleChips(lang)), payChip(lang)] : dateChoices(today, lang),
      trip,
    };
  }

  // Nothing fits. Say what is missing, then let go of one wish at a time.
  const none = here.length === 0
    ? t(lang, `NoLSAF has no stays in ${place.name} yet.`, `NoLSAF bado haina malazi ${place.name}.`)
    : dated && (await match(here, { ...words, stay: { ...stay, checkIn: null, checkOut: null } }, commission, seen)).length
      ? t(lang, `The ${kindName(words, lang, false)}${at}${under}${party} are all taken ${range}.`, `${kindName(words, lang, false)}${at}${under}${party} yote yamechukuliwa ${range}.`)
      : t(lang, `There is no ${kindName(words, lang, true)}${at}${under}${party} on NoLSAF right now.`, `Kwa sasa hakuna ${kindName(words, lang, false)}${at}${under}${party} kwenye NoLSAF.`);

  const hereSteps: Array<[boolean, Partial<Wishes>, string]> = [
    [words.maxPrice != null, { maxPrice: null }, t(lang, "These cost a little more:", "Haya yana bei ya juu kidogo:")],
    [words.bedrooms != null, { bedrooms: null }, t(lang, `Other ${kindName({ types: words.types, bedrooms: null }, lang, false)}${at}:`, `Mengine${at}:`)],
    [words.types.length > 0, { types: [] }, t(lang, `Other stays${at}:`, `Malazi mengine${at}:`)],
    [true, { types: [], bedrooms: null, maxPrice: null }, t(lang, `Other stays${at}:`, `Malazi mengine${at}:`)],
    [words.guests != null, { types: [], bedrooms: null, maxPrice: null, guests: null }, t(lang, "These sleep fewer, so you may need more than one room or stay:", "Haya yanalaza watu wachache, hivyo unaweza kuhitaji zaidi ya chumba kimoja:")],
  ];
  for (const [applies, without, title] of hereSteps) {
    if (!applies || !here.length) continue;
    const next = { ...words, ...without };
    const close = await match(here, next, commission, seen);
    if (close.length) return { text: `${none}\n\n${title}\n${lines(close)}`, links: [{ label: t(lang, "See more like these", "Yaone zaidi"), href: listHref(next) }], followUps: dated ? [] : dateChoices(today, lang), trip };
  }

  // Then the wider region, then the same thing anywhere.
  const wide = place.near ? (await knownPlaces()).find((entry) => entry.name === place.near) ?? null : null;
  for (const [scope, next, title] of [
    [wide, { ...words, place: wide }, t(lang, `Close by, in ${wide?.name}:`, `Karibu, ${wide?.name}:`)],
    [wide, { ...words, place: wide, types: [], bedrooms: null, maxPrice: null }, t(lang, `Close by, in ${wide?.name}:`, `Karibu, ${wide?.name}:`)],
    [null, { ...words, place: null }, t(lang, "The same in other places:", "Kama hayo sehemu nyingine:")],
  ] as Array<[KnownPlace | null, Wishes, string]>) {
    if (scope === null && title.startsWith(t(lang, "Close by", "Karibu"))) continue;
    const close = await match(scope ? await readStays(scope) : await everywhere(), next, commission, seen);
    if (close.length) return { text: `${none}\n\n${title}\n${lines(close)}`, links: [{ label: t(lang, "See more like these", "Yaone zaidi"), href: listHref(next) }], followUps: scope ? [] : whereChips(close), trip };
  }

  return {
    text: `${none}\n\n${dated ? t(lang, "Try other dates, or ask me for a person and our team will look for you.", "Jaribu tarehe nyingine, au omba kuongea na mtu na timu yetu itakutafutia.") : t(lang, "Try another place, or ask me for a person and our team will look for you.", "Jaribu sehemu nyingine, au omba kuongea na mtu na timu yetu itakutafutia.")}`,
    links: [], followUps: [...dateChoices(today, lang).slice(0, 2), t(lang, "Talk to a person", "Nataka kuongea na mtu")],
  };
}

/**
 * Whether a message sent from a stay's own page is about that stay: it says
 * "this property", or it only gives dates.
 */
export function isAboutThisStay(message: string, found: Pick<TwigaResolution, "entryId" | "confidence">, saysDates: boolean): boolean {
  if (found.entryId && !GIVES_WAY.has(found.entryId) && found.confidence === 1) return false;
  return saysDates || /\b(this|the) (property|place|stay|hotel|lodge|apartment|villa|house|listing|room)\b|\b(hapa|hii|hiki)\b/.test(plainWords(message));
}

/** The answer to a message that asks for a stay in plain words, or null when it does not. */
export async function answerForWords(
  input: { conversationId: number; messageId: number; message: string; language: string; found: Pick<TwigaResolution, "entryId" | "confidence"> },
  now: Date = new Date()
): Promise<PlaceAnswer | null> {
  const lang: Lang = input.language === "sw" ? "sw" : "en";
  try {
    const places = await knownPlaces();
    const words = readStayWords(input.message, places, now);
    if (!words.noun && !words.place && !words.monthly && !words.stay.mentionsDates && !words.stay.nights && !words.guests && !words.maxPrice && !words.bedrooms) return null;
    const earlier = await earlierWords(input.conversationId, input.messageId, places, now);
    if (!isStaySearch(input.message, words, input.found, earlier)) return null;
    // A search with its own place and kind starts fresh, on the same trip.
    const whole = !earlier ? words : words.noun && words.place
      ? { ...words, guests: words.guests ?? earlier.guests, stay: words.stay.mentionsDates ? words.stay : earlier.stay.mentionsDates ? earlier.stay : words.stay }
      : withEarlier(words, earlier);
    return await answerStayWords(whole, input.message, lang, now);
  } catch (error: any) {
    console.warn("Twiga stay search failed:", error?.message || error);
    return null;
  }
}
