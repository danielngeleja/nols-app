import { prisma } from "@nolsaf/prisma";
import { calculateDistance, MAX_RIDE_KM, usualFare, type TransportVehicleType } from "../rideFare";
import { getTransportAvailability } from "../serviceAvailability";
import { money, tripParams, type Lang, type PlaceAnswer } from "./placeAnswers";
import { isIn, knownPlaces } from "./staySearch";
import { ASKS_PRICE, earlierTalk, fillIn, pageSubject, subjectOf } from "./subject";
import { findPlace, plainWords, readStayWords, type KnownPlace, type StayWords } from "./stayWords";
import type { TwigaResolution } from "./types";

/*
 * Rides, answered for the place asked about.
 *
 * A guest gets a ride by adding it while booking a stay; it cannot be booked on
 * its own. So the answer comes from the stays there: whether our drivers cover
 * them, and what the ride from the airport, bus terminal or port costs, at the
 * same price the booking page charges.
 */

const t = (lang: Lang, en: string, sw: string) => (lang === "sw" ? sw : en);

/** A ride they already have, or something no fare answers. */
const NOT_LOOKING = /\b(my|our|this|yangu|yetu|wangu) (\w+ )?(rides?|taxi|driver|pick ?up|transport|trip|usafiri|dereva)\b|\b(where is|cancel\w*|refund\w*|ghairi|rudishi\w*|become|register|receipt|late|lost|left (my|a)|did ?nt|complain\w*|rude|verified|safe)\b/;
const GIVES_WAY = new Set(["transport", "too-short", "pricing", "how-to-book", "nearby", "properties", "about-nolsaf", "greeting", "group-stay", "tours", "dest-zanzibar", "dest-dar", "dest-northern", "dest-tanzania"]);
const TICKET = /\b(bus(es)?|basi|mabasi|flights?|ndege|train|treni|sgr|ferry|boti|tickets?|tiketi)\b/;
const POINTS = {
  airport: { asked: /\b(airport|flights?|plane|ndege|uwanja)\b/, category: "airport" },
  ferry: { asked: /\b(ferry|port|boat|boti|bandari|kivuko)\b/, category: "ferry_port" },
  bus: { asked: /\b(bus|terminal|stand|basi|mabasi|stendi)\b/, category: "bus_terminal" },
  train: { asked: /\b(train|railway|sgr|treni|reli)\b/, category: "train_station" },
};
const BIG_TOWNS = ["Dar es Salaam", "Zanzibar", "Arusha"];

type Stop = { shortLabel: string; name: string; city: string; category: string; latitude: number; longitude: number };
type Spot = { regionName: string | null; district: string | null; ward: string | null; city: string | null; latitude: number | null; longitude: number | null };

async function stops(): Promise<Stop[]> {
  const rows = await prisma.transportPickupPoint.findMany({
    where: { isActive: true }, select: { shortLabel: true, name: true, city: true, category: true, latitude: true, longitude: true },
  });
  return rows.map((row: any) => ({ ...row, latitude: Number(row.latitude), longitude: Number(row.longitude) }));
}

async function staysIn(place: KnownPlace): Promise<Spot[]> {
  const rows = await prisma.property.findMany({
    where: {
      status: "APPROVED", rentalMode: "NIGHTLY",
      OR: (["regionName", "district", "ward", "city"] as const).flatMap((field) => place.terms.map((term) => ({ [field]: { contains: term } }))),
    },
    take: 300, select: { regionName: true, district: true, ward: true, city: true, latitude: true, longitude: true },
  });
  return rows.filter((row: any) => isIn(row, place)).map((row: any) => ({
    ...row, latitude: row.latitude == null ? null : Number(row.latitude), longitude: row.longitude == null ? null : Number(row.longitude),
  }));
}

/** The stays our drivers cover, by the switch the booking page checks. */
async function covered(stays: Spot[]): Promise<Spot[]> {
  const areas = new Map<string, Spot[]>();
  for (const stay of stays) {
    const key = [stay.regionName, stay.district, stay.ward].join("|").toLowerCase();
    areas.set(key, [...(areas.get(key) ?? []), stay]);
  }
  const checked = await Promise.all([...areas.values()].map(async (area) => ((await getTransportAvailability(area[0])).enabled ? area : [])));
  return checked.flat();
}

const located = (spots: Spot[]) => spots.filter((spot): spot is Spot & { latitude: number; longitude: number } => spot.latitude !== null && spot.longitude !== null);
const middle = (spots: Array<{ latitude: number; longitude: number }>) => spots.length ? {
  latitude: spots.reduce((sum, spot) => sum + spot.latitude, 0) / spots.length,
  longitude: spots.reduce((sum, spot) => sum + spot.longitude, 0) / spots.length,
} : null;
/** To the nearest thousand: a guide, and it gives no home's position away. */
const about = (fare: number) => Math.max(1000, Math.round(fare / 1000) * 1000);

const rideChips = (lang: Lang, not?: string) => BIG_TOWNS.filter((name) => name !== not).map((name) => t(lang, `Airport pickup in ${name}`, `Usafiri wa uwanja wa ndege ${name}`));
const talk = (lang: Lang) => t(lang, "Talk to a person", "Nataka kuongea na mtu");

function staysLink(place: KnownPlace, words: StayWords, lang: Lang) {
  const params = new URLSearchParams({ rental: "nightly", [place.near ? "q" : "region"]: place.name });
  new URLSearchParams(tripParams(words.stay, words.guests) ?? "").forEach((value, key) => params.set(key, value));
  return { label: t(lang, `Stays in ${place.name}`, `Malazi ${place.name}`), href: `/public/properties?${params}` };
}

/** Where the message starts and ends: "from dar to arusha", "kutoka moshi hadi arusha". */
function route(text: string, places: KnownPlace[]): { from: KnownPlace | null; to: KnownPlace | null } {
  const start = /\b(?:from|kutoka|toka)\s+(.+?)(?=\s+(?:to|hadi|mpaka|kwenda)\b|$)/.exec(text);
  const from = start ? findPlace(start[1], places)?.place ?? null : null;
  const to = findPlace(start ? text.replace(start[0], " ") : text, places)?.place ?? null;
  // "Taxi from Zanzibar airport" is a ride in Zanzibar.
  return to ? { from: from && from.name !== to.name ? from : null, to } : { from: null, to: from };
}

function askWhere(words: StayWords, lang: Lang): PlaceAnswer {
  const n = words.guests;
  const size = !n ? "" : n > 7
    ? t(lang, `For ${n} people, a group request with transport is the way, as our largest ride takes 7.\n\n`, `Kwa watu ${n}, tuma ombi la kikundi lenye usafiri, kwani gari letu kubwa linabeba watu 7.\n\n`)
    : t(lang, `For ${n}, ${n > 4 ? "an XL car, which takes up to 7, fits you" : "a car, which takes up to 4, fits you"}.\n\n`, `Kwa watu ${n}, ${n > 4 ? "gari la XL linalobeba hadi watu 7 linawafaa" : "gari linalobeba hadi watu 4 linawafaa"}.\n\n`);
  return {
    text: `${size}${t(lang, "You add the ride while booking your stay, and the price depends on how far it is. Where will you stay?", "Unaongeza usafiri wakati wa kuhifadhi malazi, na bei inategemea umbali. Utakaa wapi?")}`,
    links: n && n > 7 ? [{ label: t(lang, "Start a group request", "Anza ombi la kikundi"), href: "/public/group-stays" }] : [],
    followUps: rideChips(lang),
  };
}

async function rideTo(place: KnownPlace, from: KnownPlace | null, words: StayWords, text: string, places: KnownPlace[], lang: Lang): Promise<PlaceAnswer> {
  const [stays, points, fromStays] = await Promise.all([staysIn(place), stops(), from ? staysIn(from) : Promise.resolve([])]);
  const parts: string[] = [];
  if (TICKET.test(text) && !/\b(pick ?up|transfer|taxi|ride|shuttle|airport|kuchukuliwa)\b/.test(text)) {
    parts.push(t(lang, "NoLSAF does not sell bus, train, ferry or flight tickets. We can take you from where you arrive to your stay.", "NoLSAF haiuzi tiketi za basi, treni, boti wala ndege. Tunaweza kukuchukua unapofika na kukupeleka kwenye malazi yako."));
  }

  if (!stays.length) {
    parts.push(t(lang, `NoLSAF has no stays in ${place.name} yet. A ride is booked together with a stay, so I cannot offer one there.`, `NoLSAF bado haina malazi ${place.name}. Usafiri unahifadhiwa pamoja na malazi, hivyo siwezi kukupatia huko.`));
    const wide = place.near ? t(lang, `Airport pickup in ${place.near}`, `Usafiri wa uwanja wa ndege ${place.near}`) : null;
    return { text: parts.join("\n\n"), links: [], followUps: [...(wide ? [wide] : []), ...rideChips(lang, place.near ?? place.name)].slice(0, 4) };
  }

  // Too far to drive: say so, then offer the last part of the way.
  const target = middle(located(stays));
  const start = from ? middle(located(fromStays)) ?? middle(points.filter((stop) => isIn({ regionName: stop.city, district: null, ward: null, city: null }, from))) : null;
  if (from && target && start && calculateDistance(start, target) > MAX_RIDE_KM) {
    parts.push(t(lang, `${from.name} to ${place.name} is too far for one of our rides, which go up to ${MAX_RIDE_KM} km. We can take you from where you arrive in ${place.name} to your stay.`, `${from.name} hadi ${place.name} ni mbali mno kwa usafiri wetu, unaoishia km ${MAX_RIDE_KM}. Tunaweza kukuchukua unapofika ${place.name} na kukupeleka kwenye malazi yako.`));
  }

  const open = await covered(stays);
  const list = staysLink(place, words, lang);
  if (!open.length) {
    parts.push(t(lang, `We have no drivers in ${place.name} yet. You can still book a stay there and arrange your own way.`, `Bado hatuna madereva ${place.name}. Bado unaweza kuhifadhi malazi huko na kupanga usafiri wako mwenyewe.`));
    return { text: parts.join("\n\n"), links: [list], followUps: rideChips(lang, place.name) };
  }

  const n = words.guests;
  if (n && n > 7) {
    parts.push(t(lang, `Our largest ride takes 7 people. For ${n}, send a group request and turn on transport, and it is planned with your stay.`, `Gari letu kubwa linabeba watu 7. Kwa watu ${n}, tuma ombi la kikundi na uchague usafiri, na utapangwa pamoja na malazi yenu.`));
    return { text: parts.join("\n\n"), links: [{ label: t(lang, "Start a group request", "Anza ombi la kikundi"), href: "/public/group-stays" }, list], followUps: [t(lang, `Group stay in ${place.name}`, `Malazi ya kikundi ${place.name}`)] };
  }

  parts.push(open.length === stays.length
    ? t(lang, `Yes, you can get a ride to your stay in ${place.name}.`, `Ndiyo, unaweza kupata usafiri hadi kwenye malazi yako ${place.name}.`)
    : t(lang, `Yes, you can get a ride to some stays in ${place.name}. Each one tells you while booking.`, `Ndiyo, unaweza kupata usafiri hadi baadhi ya malazi ${place.name}. Utaona wakati wa kuhifadhi.`));

  // From the stop they named, else the nearest airport, else whatever is nearest.
  const ends = located(open);
  const centre = middle(ends);
  const away = (stop: Stop) => calculateDistance(stop, centre!);
  const near = centre ? points.filter((stop) => away(stop) <= MAX_RIDE_KM).sort((a, b) => away(a) - away(b)) : [];
  const named = Object.values(POINTS).find((point) => point.asked.test(text));
  const stop = (named && near.find((entry) => entry.category === named.category)) ?? near.find((entry) => entry.category === "airport") ?? near[0] ?? null;
  const distances = stop ? ends.map((end) => calculateDistance(stop, end)).filter((km) => km <= MAX_RIDE_KM) : [];
  if (stop && distances.length) {
    const cars: Array<[TransportVehicleType, string]> = [
      ["CAR", t(lang, "Car, up to 4 people", "Gari, hadi watu 4")],
      ["XL", t(lang, "XL, up to 7 people", "XL, hadi watu 7")],
    ];
    const lines = cars.filter(([type]) => !n || (type === "XL") === n > 4).map(([type, label]) => {
      const [low, high] = [Math.min(...distances), Math.max(...distances)].map((km) => about(usualFare(km, type)));
      return `- ${label} · ${t(lang, "about", "takriban")} ${low === high ? money(low, "TZS") : `${money(low, "TZS")} ${t(lang, "to", "hadi")} ${money(high, "TZS")}`}`;
    });
    parts.push(`${t(lang, `From ${stop.name}:`, `Kutoka ${stop.name}:`)}\n${lines.join("\n")}\n${t(lang, "Busy hours cost a little more. You see the exact fare before you pay.", "Saa za msongamano bei hupanda kidogo. Unaona nauli kamili kabla ya kulipa.")}`);
  }
  parts.push(t(lang, 'To book it, choose a stay and turn on "Add a ride to the property" while booking.', 'Kuhifadhi, chagua malazi kisha washa "Add a ride to the property" wakati wa kuhifadhi.'));
  return { text: parts.join("\n\n"), links: [list], followUps: rideChips(lang, place.name) };
}

/** The answer to a message about getting a ride, or null when it is not one. */
export async function answerForTransport(
  input: { conversationId: number; messageId: number; message: string; language: string; page: string | null; found: TwigaResolution },
  now: Date = new Date()
): Promise<PlaceAnswer | null> {
  const lang: Lang = input.language === "sw" ? "sw" : "en";
  try {
    const text = plainWords(input.message);
    const { found } = input;
    if (NOT_LOOKING.test(text) || text.length > 300) return null;
    if (found.entryId && !GIVES_WAY.has(found.entryId) && found.confidence === 1) return null;

    const places = await knownPlaces();
    const words = readStayWords(input.message, places, now);
    const names = subjectOf(text, words);
    if (names && names !== "transport") return null;
    const adds = Boolean(words.place || words.stay.mentionsDates || words.guests || ASKS_PRICE.test(text));
    if (!names && !adds) return null;

    const earlier = await earlierTalk(input.conversationId, input.messageId, places, now);
    const onRides = (earlier.subject ?? pageSubject(input.page)) === "transport";
    if (!names && !onRides) return null;

    const past = onRides ? earlier.said : [];
    const { from, to } = route(text, places);
    const whole = fillIn({ ...words, place: to }, past, places, now);
    if (!whole.place) {
      // "How do I get an airport pickup?" wants the steps, which the registry gives.
      return whole.guests || (!names && adds) ? askWhere(whole, lang) : null;
    }
    // The stop they are coming from may have been named a message ago.
    return await rideTo(whole.place, from, whole, [text, ...past.map(plainWords)].join(" "), places, lang);
  } catch (error: any) {
    console.warn("Twiga ride answer failed:", error?.message || error);
    return null;
  }
}
