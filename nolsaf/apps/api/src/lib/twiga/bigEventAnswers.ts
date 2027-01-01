import { prisma } from "@nolsaf/prisma";
import { isoDay, todayEat, addDays, countStaysNear, defaultStayDates, eventEnded, roomsOpenOn, sameEvent, staysNearEvent } from "../salesEvents";
import { countryNameOf, countryOpen, placesOf, type EventPlace } from "../salesEventPlaces";
import { type InShort, onShow, programmesOn } from "../eventProgrammeSell";
import { publicCacheKey, withCache } from "../performance";
import type { Lang, PlaceAnswer } from "./placeAnswers";
import { knownPlaces } from "./staySearch";
import { BIG_EVENT, earlierTalk, subjectOf } from "./subject";
import { oneSlip, plainWords, readStayWords, type KnownPlace } from "./stayWords";
import { carriesOn, detailFor, NEVER_TAKE, type Detail } from "./topics";
import type { TwigaResolution } from "./types";

/*
 * Marathons, matches and festivals people travel to: when, where, and where to
 * sleep. Everything is read from the live event pages, so publishing an event
 * teaches it to Twiga. What is not listed is said to be not listed: no date,
 * city or ticket is ever guessed.
 */

const db = prisma as any;
const t = (lang: Lang, en: string, sw: string) => (lang === "sw" ? sw : en);

type BigEvent = { id: number; slug: string; name: string; story: string | null; officialUrl: string | null; startsOn: string | null; endsOn: string | null; expected: string | null; places: EventPlace[]; /** Set for an event of a sponsored programme. */ programme?: InShort | null };

async function readEvents(): Promise<BigEvent[]> {
  // Those over within a year too, so "when was it" is not answered with "never heard of it".
  const since = new Date(`${addDays(todayEat(), -400)}T00:00:00Z`);
  const rows = await db.salesEvent.findMany({
    where: { status: "LIVE", OR: [{ endsOn: null }, { endsOn: { gte: since } }] }, orderBy: { startsOn: "asc" }, take: 500,
    select: { id: true, slug: true, name: true, story: true, officialUrl: true, startsOn: true, endsOn: true, expected: true, kind: true },
  });
  const [places, programmes] = await Promise.all([placesOf(db, rows.map((row: any) => row.id)), programmesOn(db, rows)]);
  return rows.filter((row: any) => onShow(programmes.get(row.id))).map((row: any) => ({ ...row, programme: programmes.get(row.id) ?? null, startsOn: row.startsOn && isoDay(row.startsOn), endsOn: row.endsOn && isoDay(row.endsOn), places: places.get(row.id) ?? [] }))
    .sort((a: BigEvent, b: BigEvent) => (a.startsOn ?? "9999").localeCompare(b.startsOn ?? "9999"));
}
const liveEvents = (): Promise<BigEvent[]> => (db.salesEvent ? withCache(publicCacheKey("twiga-events", {}), readEvents, { ttl: 60 }) : Promise.resolve([]));

/* ── which event ──────────────────────────────────────────────────────── */

const SMALL = new Set(["the", "and", "of", "for", "in", "at", "international", "annual", "event", "wa", "ya", "za", "la", "na", "kwa"]);
/** What sort of event a word says. The first word is how lists name it. */
const SORTS: Array<{ en: string; sw: string; said: RegExp }> = [
  { en: "marathon or run", sw: "marathon au mbio", said: /\b(marathons?|mbio|(fun|charity|night|city) runs?|run|races?|triathlon|walkathon)\b/ },
  { en: "festival or concert", sw: "tamasha", said: /\b(festivals?|tamasha|matamasha|concerts?|carnival)\b/ },
  { en: "football or sports event", sw: "tukio la michezo", said: /\b(afcon|chan|cup|kombe|tournaments?|championships?|games|football|soccer|mpira|(the|a|football|soccer) match(es)?|derby)\b/ },
  { en: "race", sw: "mashindano ya magari", said: /\b(grand prix|formula (one|1)|f1|rally)\b/ },
  { en: "fair or expo", sw: "maonesho", said: /\b(expo|trade fairs?|exhibitions?|maonesho|maonyesho|saba ?saba|nane ?nane)\b/ },
];
/** Said alone, these can only be the event. */
const SHORT_NAMES: Array<[RegExp, string]> = [[/\bafcon\b|africa cup of nations/i, "afcon"], [/african nations championship|\bchan\b/i, "chan"]];
/** "I run a hotel" is no race. */
const RUNS_A_PLACE = /\b(i|we|who|to|you) run\b|\brun (an?|my|our)\b/g;
/** The name decides; the story helps only when the name says nothing. */
const sortOf = (event: Pick<BigEvent, "name" | "story">) => SORTS.find(({ said }) => said.test(plainWords(event.name))) ?? SORTS.find(({ said }) => said.test(plainWords(event.story ?? "").replace(RUNS_A_PLACE, " ")));
const tokens = (name: string) => sameEvent(name).split(" ").filter((word) => word.length > 1 && !SMALL.has(word));
const isSort = (word: string) => SORTS.some(({ said }) => said.test(word));
const same = (said: string, word: string) => said === word || (word.length >= 6 && said.length >= 6 && oneSlip(said, word)) || (word.length >= 7 && said.length >= 4 && word.startsWith(said));

/** The words of a message that name this event, or null. "Kilimanjaro" alone is the mountain; "kili marathon" is the race. */
function namedBy(event: Pick<BigEvent, "name">, words: string[], places: KnownPlace[]): string[] | null {
  const short = SHORT_NAMES.find(([name, word]) => name.test(event.name) && words.includes(word))?.[1];
  if (short) return [short];
  const own = tokens(event.name), sorts = own.filter(isSort), rest = own.filter((word) => !isSort(word));
  const hits = (list: string[]) => list.flatMap((word) => words.find((said) => same(said, word)) ?? []);
  const sort = hits(sorts), named = hits(rest);
  if (!rest.length) return sort.length === sorts.length && sort.length ? sort : null;
  if (sorts.length) return sort.length && named.length ? [...sort, ...named] : null;
  // No word such as "marathon" to go by, so the whole name is needed, and more than the name of a place.
  return named.length === rest.length && !findPlaceExact(named.join(" "), places) ? named : null;
}
const findPlaceExact = (text: string, places: KnownPlace[]) => places.some((place) => place.words.includes(text));

type Named = { event: BigEvent; words: string[] };
/** The event a message names, the next time it is held; several when it could be more than one. */
function eventsNamed(message: string, events: BigEvent[], places: KnownPlace[], today: string): Named[] {
  const words = plainWords(message).replace(RUNS_A_PLACE, " ").match(/[\p{L}\d]+/gu) ?? [];
  const hits = events.flatMap((event) => { const by = namedBy(event, words, places); return by ? [{ event, words: by }] : []; });
  const most = Math.max(0, ...hits.map((hit) => hit.words.length));
  const byName = new Map<string, Named>();
  for (const hit of hits.filter((h) => h.words.length === most)) {
    const key = sameEvent(hit.event.name), kept = byName.get(key), over = (e: BigEvent) => Boolean(e.endsOn && e.endsOn < today);
    // Soonest first, so the first one still to come stays; of those over, the latest.
    if (!kept || over(kept.event)) byName.set(key, hit);
  }
  return [...byName.values()];
}

/* ── words ────────────────────────────────────────────────────────────── */

const day = (on: string, lang: Lang, year = true) => new Date(`${on}T00:00:00Z`).toLocaleDateString(lang === "sw" ? "sw" : "en-GB", { day: "numeric", month: "long", ...(year ? { year: "numeric" } : {}), timeZone: "UTC" });
function whenOf(event: BigEvent, lang: Lang): string | null {
  const { startsOn, endsOn } = event;
  if (!startsOn || !endsOn) return null;
  if (startsOn !== endsOn && startsOn.slice(0, 7) === endsOn.slice(0, 7)) return `${Number(startsOn.slice(8))} ${t(lang, "to", "hadi")} ${day(endsOn, lang)}`;
  return startsOn === endsOn ? day(startsOn, lang) : t(lang, `${day(startsOn, lang, startsOn.slice(0, 4) !== endsOn.slice(0, 4))} to ${day(endsOn, lang)}`, `${day(startsOn, lang, startsOn.slice(0, 4) !== endsOn.slice(0, 4))} hadi ${day(endsOn, lang)}`);
}
const listed = (names: string[], lang: Lang) => (names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} ${t(lang, "and", "na")} ${names[names.length - 1]}`);
const cities = (places: EventPlace[]) => [...new Set(places.map((place) => place.region))];
const pageOf = (event: BigEvent, place: EventPlace | null = null) => `/public/events/${event.slug}${place && event.places.length > 1 ? `?city=${place.slug}` : ""}`;
const allEvents = (lang: Lang) => ({ label: t(lang, "All events", "Matukio yote"), href: "/public/events" });

/* ── one question about an event ──────────────────────────────────────── */

type About = { event: BigEvent; place: EventPlace | null; now: Date };
/** An event of a programme that sells no entry today: not open yet, or closed. */
function soon(about: About | null, lang: Lang): string | null {
  const programme = about?.event.programme;
  if (!about || !programme || programme.stage === "SELLING") return null;
  const by = programme.organiser ? t(lang, ` It is organised by ${programme.organiser}.`, ` Limeandaliwa na ${programme.organiser}.`) : "";
  return programme.stage === "COMING"
    ? t(lang, `Entries for ${about.event.name} open soon on its page here, sold together with your stay in one payment.${by} A stay booked before that day comes without an entry.`, `Viingilio vya ${about.event.name} vitafunguliwa hivi karibuni kwenye ukurasa wake hapa, pamoja na malazi kwa malipo mamoja.${by} Malazi yanayolipwa kabla ya siku hiyo hayana kiingilio.`)
    : t(lang, `Entries for ${about.event.name} are closed.${by} You can still book a stay on its page and come to support.`, `Viingilio vya ${about.event.name} vimefungwa.${by} Bado unaweza kuhifadhi malazi kwenye ukurasa wake na kuja kushangilia.`);
}

const DETAILS: Array<Detail<About | null>> = [
  {
    asked: /\b(i|we|my|have|own|nina|tuna|yangu)\b.*\b((house|home|hotel|lodge|guest ?house|apartment|property|rooms?|nyumba|hoteli|vyumba) (near|close to|around|in|to (rent|list|offer))|karibu na|(list|rent out|host) (my|our))\b|\b(list|rent out|earn from) (my|our) \w+/,
    say: (about, lang) => t(lang,
      `Yes, guests${about ? ` of ${about.event.name}` : ""} will need a place to sleep. The page for owners shows how near yours is and how to list it. Listing is free, and NoLSAF checks each place before it goes live.`,
      `Ndiyo, wageni${about ? ` wa ${about.event.name}` : ""} watahitaji pa kulala. Ukurasa wa wenye nyumba unaonyesha umbali wa eneo lako na jinsi ya kulisajili. Kusajili ni bure, na NoLSAF inakagua kila eneo kabla halijaonekana.`),
  },
  {
    asked: /\b(tickets?|entry|entrance|register for|registration|sign up for|bib|tiketi|kiingilio|kujiandikisha|najiandikishaje|usajili wa mbio|organi[sz]ers?|organi[sz]ed by|organi[sz]ing it|official partner|waandaaji|mwandaaji)\b/,
    say: (about, lang) => soon(about, lang) ?? (about?.event.programme?.fee ? t(lang,
      `You can get your entry to ${about.event.name} here, together with your stay. Choose a stay on its page, add the runners, and pay once. One entry is TSh ${about.event.programme.fee.toLocaleString("en-US")}, and each runner gets a ticket.`,
      `Unaweza kupata kiingilio cha ${about.event.name} hapa, pamoja na malazi yako. Chagua malazi kwenye ukurasa wake, ongeza wakimbiaji, kisha ulipe mara moja. Kiingilio kimoja ni TSh ${about.event.programme.fee.toLocaleString("en-US")}, na kila mkimbiaji anapata tiketi.`) : t(lang,
      "Entry and tickets come from the organiser, not from NoLSAF. We are not the organiser or an official partner: we book the place where you sleep.",
      "Kiingilio na tiketi hutolewa na waandaaji, si NoLSAF. Sisi si waandaaji wala washirika rasmi: tunahifadhi mahali pa kulala.")),
  },
  {
    asked: /\b(which (nights?|days?|dates?)|how many nights|when should (i|we) (arrive|come|book|leave)|nights should|usiku (gani|ngapi)|(nifike|tufike|niondoke) lini)\b/,
    say: (about, lang) => {
      const nights = about && defaultStayDates(about.event, about.place, about.now), opens = about && roomsOpenOn(about.event, about.now);
      if (opens) return t(lang, `Rooms for ${about!.event.name} open on ${day(opens, lang)}, one year before it.`, `Vyumba vya ${about!.event.name} vinafunguliwa ${day(opens, lang)}, mwaka mmoja kabla.`);
      if (nights) return t(lang,
        `For ${about!.event.name}, arrive ${day(nights.checkIn, lang)} and leave ${day(nights.checkOut, lang)}, so you sleep close the night before. You can choose other nights on its page.`,
        `Kwa ${about!.event.name}, fika ${day(nights.checkIn, lang)} na uondoke ${day(nights.checkOut, lang)}, ili ulale karibu usiku wa kabla. Unaweza kuchagua usiku mwingine kwenye ukurasa wake.`);
      return about
        ? t(lang, `The dates of ${about.event.name} are not announced yet, so there are no nights to choose. Its page will have them first.`, `Tarehe za ${about.event.name} bado hazijatangazwa, hivyo hakuna usiku wa kuchagua. Ukurasa wake utakuwa nazo.`)
        : t(lang, "Arrive the day before and leave the day after, so you are rested and close. Which event are you going to?", "Fika siku moja kabla na uondoke siku inayofuata, ili uwe karibu na umepumzika. Unaenda tukio gani?");
    },
  },
  {
    asked: /\b((what|which) time|start time|starts? at|saa ngapi)\b.*\b(start|starts|begin|begins|kick ?-?off|linaanza|yanaanza|inaanza|zinaanza)\b/,
    say: (about, lang) => t(lang,
      `The organiser gives the start time${about ? ` of ${about.event.name}` : ""}, and it can change, so check with them. NoLSAF helps you sleep close enough to be there early.`,
      `Muda wa kuanza${about ? ` wa ${about.event.name}` : ""} hutolewa na waandaaji, na unaweza kubadilika, hivyo waulize wao. NoLSAF inakusaidia kulala karibu ili uwahi.`),
  },
  {
    asked: /\b(how much|prices?|costs?|bei|gharama)\b/,
    say: (about, lang) => soon(about, lang) ? `${t(lang, "Each stay on the event's page shows its total for the nights you choose.", "Kila malazi kwenye ukurasa wa tukio yanaonyesha jumla ya usiku unaochagua.")} ${soon(about, lang)}` : (about?.event.programme?.fee ? t(lang,
      `Each stay on the event's page shows its total for the nights you choose. The entry is TSh ${about.event.programme.fee.toLocaleString("en-US")} for each runner, paid together with the stay.`,
      `Kila malazi kwenye ukurasa wa tukio yanaonyesha jumla ya usiku unaochagua. Kiingilio ni TSh ${about.event.programme.fee.toLocaleString("en-US")} kwa kila mkimbiaji, na kinalipwa pamoja na malazi.`) : t(lang,
      "Each stay on the event's page shows its total for the nights you choose. If you mean the entry fee, the organiser sets it, not NoLSAF.",
      "Kila malazi kwenye ukurasa wa tukio yanaonyesha jumla ya usiku unaochagua. Kama unamaanisha kiingilio, kinapangwa na waandaaji, si NoLSAF.")),
  },
];
/** Their own booking, or a rule that is the same for every stay. */
const NOT_THE_EVENT = /\b(cancel\w*|refund\w*|pay(ing|ment|ments)?|paid|(my|our) (booking|account|payment|receipt|money)|ghairi\w*|kughairi|kulipa|nalipa\w*|malipo)\b/;
const HOST = DETAILS[0], ENTRY = DETAILS[1];
/** Which question a message asks, or -1. */
export const bigEventDetail = (text: string) => DETAILS.findIndex((detail) => detail.asked.test(text));

function answerDetail(detail: Detail<About | null>, about: About | null, lang: Lang): PlaceAnswer {
  const site = about?.event.officialUrl;
  const links = !about ? [allEvents(lang)]
    : detail === HOST && about.place && countryOpen(about.place.country) && !eventEnded(about.event, about.now) ? [{ label: t(lang, "For owners near it", "Kwa wenye nyumba"), href: `/public/events/${about.event.slug}/owners?city=${about.place.slug}` }]
    : [...(detail === ENTRY && site && /^https:\/\//.test(site) ? [{ label: t(lang, "Organiser's site", "Tovuti ya waandaaji"), href: site }] : []), { label: t(lang, "Stays near it", "Malazi karibu"), href: pageOf(about.event, about.place) }];
  return { text: detail.say(about, lang), links, followUps: [] };
}

/* ── the event itself ─────────────────────────────────────────────────── */

const at = (place: EventPlace) => [...new Set([place.venue, place.region].filter(Boolean))].join(", ");

function describe(event: BigEvent, asked: KnownPlace | null, crowd: boolean, year: string | null, now: Date, lang: Lang): PlaceAnswer {
  const place = asked ? event.places.find((p) => isAt(p, asked)) ?? null : null;
  const open = event.places.filter((p) => countryOpen(p.country)), closed = cities(event.places.filter((p) => !countryOpen(p.country)));
  const when = whenOf(event, lang), where = place ? at(place) : event.places.length === 1 ? at(event.places[0]) : listed(cities(event.places), lang);
  const inOrAt = (place ?? (event.places.length === 1 ? event.places[0] : null))?.venue ? "at" : "in";
  if (eventEnded(event, now)) return {
    text: t(lang, `${event.name} was held ${event.startsOn === event.endsOn ? "on" : "from"} ${when}${where ? ` ${inOrAt} ${where}` : ""}. NoLSAF does not have its next dates yet. Once they are announced and listed, I will know them.`, `${event.name} ilifanyika ${when}${where ? `, ${where}` : ""}. NoLSAF bado haina tarehe zake zijazo. Zikitangazwa na kuorodheshwa, nitazijua.`),
    links: [allEvents(lang)], followUps: [],
  };
  const other = year && event.startsOn && event.startsOn.slice(0, 4) !== year ? t(lang, `NoLSAF has no ${year} dates for it. This is the one listed:`, `NoLSAF haina tarehe za ${year}. Hii ndiyo iliyoorodheshwa:`) : null;
  const facts = when
    ? t(lang, `${event.name} is ${event.startsOn === event.endsOn ? "on" : "from"} ${when}${where ? `, ${inOrAt} ${where}` : ""}.`, `${event.name} ni ${when}${where ? `, ${where}` : ""}.`)
    : t(lang, `${event.name}${where ? `, in ${where},` : ""} has no announced dates yet${event.expected ? `. It is expected: ${event.expected}` : ""}.`, `${event.name}${where ? `, ${where},` : ""} bado haijatangaziwa tarehe${event.expected ? `. Inatarajiwa: ${event.expected}` : ""}.`);
  const country = [...new Set(open.map((p) => countryNameOf(p.country) ?? p.country))];
  if (place ? !countryOpen(place.country) : !open.length) return {
    text: [other, facts, t(lang, `NoLSAF does not book stays in ${place?.region ?? listed(closed, lang)} yet.${open.length ? ` It does in ${listed(cities(open), lang)}.` : ""}`, `NoLSAF bado haihifadhi malazi ${place?.region ?? listed(closed, lang)}.${open.length ? ` Inahifadhi ${listed(cities(open), lang)}.` : ""}`)].filter(Boolean).join("\n\n"),
    links: [...(open.length ? [{ label: t(lang, "See the event", "Tazama tukio"), href: pageOf(event) }] : []), allEvents(lang)], followUps: [],
  };
  const opens = roomsOpenOn(event, now), programme = Boolean(event.programme), count = programme ? null : staysNearEvent(place ? [place] : open);
  const sleep = !when ? t(lang, "Its page will have the dates first, then the rooms.", "Ukurasa wake utakuwa na tarehe kwanza, kisha vyumba.")
    : opens ? t(lang, `Rooms open on ${day(opens, lang)}, one year before.`, `Vyumba vinafunguliwa ${day(opens, lang)}, mwaka mmoja kabla.`)
    : [count ? t(lang, `NoLSAF has ${count} ${count === 1 ? "stay" : "stays"} close to it.`, `NoLSAF ina malazi ${count} karibu nalo.`) : "", t(lang, "Choose your nights on its page to see what is free, how far each stay is and what it costs.", "Chagua usiku kwenye ukurasa wake uone vilivyo wazi, umbali na bei ya kila malazi.")].filter(Boolean).join(" ");
  // A programme lists only the places that joined it, so it does not send a group to every owner near the venue.
  const group = crowd && when && !opens && !programme ? t(lang, "You are a group, so you can also ask for group offers.", "Mko wengi, hivyo mnaweza pia kuomba ofa za kikundi.") : null;
  const elsewhere = !place && closed.length ? t(lang, `NoLSAF books stays in ${listed(country, lang)} only for now, not yet in ${listed(closed, lang)}.`, `Kwa sasa NoLSAF inahifadhi malazi ${listed(country, lang)} tu, bado si ${listed(closed, lang)}.`) : null;
  return {
    text: [other, facts, sleep, group, elsewhere].filter(Boolean).join("\n\n"),
    links: [{ label: when && !opens ? t(lang, "Find my stay", "Tafuta malazi yangu") : t(lang, "See the event", "Tazama tukio"), href: pageOf(event, place) }, ...(group ? [{ label: t(lang, "Group offers", "Ofa za kikundi"), href: "/public/group-stays" }] : [])],
    followUps: [],
  };
}

const flat = (text: string) => ` ${text.toLowerCase().replace(/[^\p{L}\d]+/gu, " ").trim()} `;
const isAt = (place: EventPlace, asked: KnownPlace) => [...asked.terms, ...(asked.near ? [asked.near] : [])].some((term) => flat(`${place.region} ${place.venue ?? ""}`).includes(flat(term)));

/** Coming events of the sort and place asked for, or the plain truth and the nearest thing to it. */
function list(events: BigEvent[], sort: (typeof SORTS)[number] | null, place: KnownPlace | null, lang: Lang): PlaceAnswer {
  const fits = (event: BigEvent, by: { sort: boolean; place: boolean }) => (!by.sort || !sort || sortOf(event) === sort) && (!by.place || !place || event.places.some((p) => isAt(p, place)));
  const here = place ? t(lang, ` in ${place.name}`, ` ${place.name}`) : "";
  const lines = (found: BigEvent[]) => found.slice(0, 4).map((event) => `- ${[event.name, whenOf(event, lang) ?? event.expected ?? t(lang, "dates to come", "tarehe bado"), listed(cities(event.places).slice(0, 3), lang)].filter(Boolean).join(" · ")}`).join("\n");
  const links = (found: BigEvent[]) => [...found.slice(0, 2).map((event) => ({ label: event.name.length > 34 ? `${event.name.slice(0, 32).trimEnd()}...` : event.name, href: pageOf(event, place ? event.places.find((p) => isAt(p, place)) ?? null : null) })), ...(events.length ? [allEvents(lang)] : [])];
  const found = events.filter((event) => fits(event, { sort: true, place: true }));
  if (found.length) return { text: `${t(lang, `Coming up${here}:`, `Yanayokuja${here}:`)}\n${lines(found)}\n\n${t(lang, "Which one are you going to?", "Unaenda lipi?")}`, links: links(found), followUps: [] };
  const none = t(lang, `NoLSAF has no ${sort ? sort.en : "event"}${here} listed yet.`, `NoLSAF bado haijaorodhesha ${sort ? sort.sw : "tukio"}${here}.`);
  const near = [events.filter((event) => fits(event, { sort: true, place: false })), events.filter((event) => fits(event, { sort: false, place: true })), events].find((some) => some.length);
  const stays = place ? [{ label: t(lang, `Stays in ${place.name}`, `Malazi ${place.name}`), href: `/public/properties?q=${encodeURIComponent(place.name)}` }] : [];
  return {
    text: [none, near ? `${t(lang, "Listed now:", "Yaliyopo sasa:")}\n${lines(near)}` : null, t(lang, "If you know the date and the city, tell me and I will look for a place to stay.", "Kama unajua tarehe na mji, niambie nikutafutie malazi.")].filter(Boolean).join("\n\n"),
    links: [...stays, ...(near ? links(near).slice(-1) : [])], followUps: [],
  };
}

/** The answer to a message about a marathon, match or festival, or null when it is not one. */
export async function answerForBigEvents(
  input: { conversationId: number; messageId: number; message: string; language: string; page: string | null; found: TwigaResolution },
  now: Date = new Date()
): Promise<PlaceAnswer | null> {
  const lang: Lang = input.language === "sw" ? "sw" : "en";
  try {
    const text = plainWords(input.message);
    if (text.length > 300 || NOT_THE_EVENT.test(text) || (input.found.confidence === 1 && NEVER_TAKE.has(input.found.entryId ?? ""))) return null;
    const [places, events] = await Promise.all([knownPlaces(), liveEvents()]);
    const today = todayEat(now), coming = events.filter((event) => !eventEnded(event, now));
    void countStaysNear(db, coming.flatMap((event) => event.places));

    const named = eventsNamed(input.message, events, places, today);
    // What is asked about it: "a tour after the Safari Rally" is a tour, though a safari is in the name.
    let rest = text;
    for (const word of named.flatMap((hit) => hit.words)) rest = rest.replace(new RegExp(`(^|[^\\p{L}\\d])${word}(?![\\p{L}\\d])`, "u"), "$1");
    const words = readStayWords(input.message, places, now), subject = subjectOf(rest, readStayWords(rest, places, now));
    if (subject && !["bigEvents", "stays", "group"].includes(subject)) return null;
    const detail = detailFor(DETAILS, text), place = words.place;
    const about = (event: BigEvent): About => ({ event, place: (place && event.places.find((p) => isAt(p, place))) || event.places.find((p) => countryOpen(p.country)) || event.places[0] || null, now });
    const crowd = subject === "group" || (words.guests ?? 0) >= 8;

    if (named.length === 1) {
      const { event } = named[0];
      if (detail && !(eventEnded(event, now) && detail !== ENTRY)) return answerDetail(detail, about(event), lang);
      return describe(event, place, crowd, /\b(20\d\d)\b/.exec(text)?.[1] ?? null, now, lang);
    }
    if (named.length > 1) return list(named.map((hit) => hit.event).filter((event) => !eventEnded(event, now)), null, null, lang);

    // Nothing named: "any marathon in Arusha?", "which events are coming?", or more about the one just talked of.
    const onPage = events.find((event) => event.slug === /^\/public\/events\/([a-z0-9-]{1,90})(?:[/?#]|$)/.exec(input.page ?? "")?.[1]);
    const says = BIG_EVENT.test(text);
    if (!says && !detail) return onPage && !subject && /^(so |and |ok )?(when|where) is (it|this|the (event|race|match|festival))\b|^(ni|iko|liko) (lini|wapi)\b/.test(text) ? describe(onPage, place, false, null, now, lang) : null;
    const said = (await earlierTalk(input.conversationId, input.messageId, places, now));
    const before = said.tagged ? undefined : said.said.map((message) => eventsNamed(message, events, places, today)).find((hits) => hits.length === 1)?.[0].event;
    const current = before ?? onPage;
    if (detail) {
      if (!says && !(current || said.subject === "bigEvents") ) return null;
      if (!says && !carriesOn(text, input.found, false)) return null;
      return answerDetail(detail, current ? about(current) : null, lang);
    }
    // "Hotels for the marathon", said on its page or after naming it, is about that one.
    const sort = SORTS.find((entry) => entry.said.test(text)) ?? null;
    if (current && !place && /\b(the|this|that|hii|hiyo|hilo)\b/.test(text) && (!sort || sortOf(current) === sort)) return describe(current, null, crowd, null, now, lang);
    return list(coming, sort, place, lang);
  } catch (error: any) {
    console.warn("Twiga event answer failed:", error?.message || error);
    return null;
  }
}
