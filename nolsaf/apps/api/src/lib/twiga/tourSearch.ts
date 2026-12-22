import { prisma } from "@nolsaf/prisma";
import { publicCacheKey, withCache } from "../performance";
import { approvedOperatorProfile, bookablePackages } from "../salesAgencyTours";
import { tourCards, tourCommissionPercent, type TourCard } from "../salesDistributionTours";
import { money, type Lang, type PlaceAnswer } from "./placeAnswers";
import { knownPlaces } from "./staySearch";
import { ASKS_ABOUT, ASKS_HOW, ASKS_PRICE, earlierTalk, fillIn, pageSubject, subjectOf } from "./subject";
import { plainWords, readStayWords, type KnownPlace, type StayWords } from "./stayWords";
import type { TwigaResolution } from "./types";

/*
 * Finding a tour from plain words: "safari in Serengeti", or "zanzibar" right
 * after asking about tours.
 *
 * A place name alone says nothing about what is wanted there, so this looks at
 * what the visitor was just talking about, then at the page they are on. Until
 * they name a stay, a tour conversation stays about tours. Tours and prices are
 * the ones on the public tours page.
 */

const t = (lang: Lang, en: string, sw: string) => (lang === "sw" ? sw : en);

/** A tour they already have, a ride, or something no list of tours answers. */
const NOT_LOOKING = /\b(my|our|this|the|yangu|yetu|hii) (\w+ )?(tours?|safaris?|ziara|trip)\b|\b(cancel\w*|refund\w*|ghairi|rudishi\w*|included?|operators? (account|register)|become|register|receipt|voucher|flights?|ndege|taxi|pick ?up|bus|basi|(join|review|rate) a tour|safari (njema|salama|kwenda|za mjini|za kati))\b/;
/** "How do I book a tour?" wants the steps; "what tours do you have?" wants tours. */
const WANTS_LIST = /\b(have|show|list|find|available|looking for|want|which|cheap\w*|zipi|nionyeshe|natafuta|nataka)\b/;
/** Answers a tour search may replace. Anything else that matched exactly stands. */
const GIVES_WAY = new Set(["tours", "too-short", "pricing", "how-to-book", "nearby", "properties", "about-nolsaf", "greeting", "group-stay", "safari", "dest-zanzibar", "dest-dar", "dest-northern", "dest-tanzania"]);

/** Parks and islands people tour, beyond the places they sleep. */
const PARKS: KnownPlace[] = ([
  ["Tarangire"], ["Lake Manyara"], ["Ruaha"], ["Nyerere", "selous"], ["Udzungwa"], ["Saadani"], ["Gombe"], ["Mahale"], ["Lake Natron", "natron"],
  ["Mafia Island", "mafia"], ["Mnemba", "Zanzibar"], ["Prison Island", "Zanzibar"], ["Materuni", "Kilimanjaro"], ["Bongoyo", "Dar es Salaam"],
] as Array<[string, string?]>).map(([name, extra]) => {
  const near = extra && /^[A-Z]/.test(extra) ? extra : undefined;
  const words = [name.toLowerCase(), ...(extra && !near ? [extra] : [])];
  return { name, words, terms: words, near };
});

const KINDS: Array<{ asked: RegExp; has: RegExp; en: string; sw: string }> = [
  { asked: /\b(safaris?|game drives?|wildlife)\b/, has: /safari|wildlife|game drive|national park/, en: "safaris", sw: "safari za wanyama" },
  { asked: /\b(trek\w*|hik(e|ing)|climb\w*|mountain)\b/, has: /trek|hik|climb|mountain/, en: "treks", sw: "safari za kupanda mlima" },
  { asked: /\b(beach|snorkel\w*|diving|dolphins?|ufukwe\w*)\b/, has: /beach|snorkel|div(e|ing)|dolphin|island/, en: "beach tours", sw: "ziara za ufukweni" },
  { asked: /\b(cultur\w*|histor\w*|city|walking|utamaduni)\b/, has: /cultur|histor|city|walking|heritage/, en: "culture and city tours", sw: "ziara za utamaduni na mji" },
];

type Tour = TourCard & { words: string; largest: number | null };

/** Every tour on the public tours page, at the price a guest pays. */
async function liveTours(): Promise<Tour[]> {
  return withCache(publicCacheKey("twiga-tours"), async () => {
    const [agents, commission] = await Promise.all([
      prisma.agent.findMany({
        where: { status: "ACTIVE", operatorProfile: { not: null as any } },
        select: { publicKey: true, operatorProfile: true }, orderBy: { totalCompletedTrips: "desc" }, take: 200,
      }),
      tourCommissionPercent(prisma),
    ]);
    const all = agents.flatMap((agent: any) => {
      const profile = approvedOperatorProfile(agent.operatorProfile);
      return profile && agent.publicKey ? bookablePackages(profile).map(({ id, pkg }) => ({ agent, profile, packageId: id, pkg })) : [];
    });
    return tourCards(all, commission).map((card, i) => ({
      ...card,
      largest: Number(all[i].pkg.maxPax) || null,
      words: ` ${[card.title, card.destination, card.category].filter(Boolean).join(" ").toLowerCase().replace(/[^\p{L}\d]+/gu, " ")} `,
    }));
  }, { ttl: 60, tags: ["public:agents"] });
}

const names = (tour: Tour, place: KnownPlace) => place.terms.some((term) => tour.words.includes(` ${term.replace(/-/g, " ")} `));

/** Tours that name the place, or somewhere inside it. */
const toursIn = (tours: Tour[], place: KnownPlace, places: KnownPlace[]) => {
  const inside = [place, ...places.filter((other) => other.near === place.name)];
  return tours.filter((tour) => inside.some((spot) => names(tour, spot)));
};

const listHref = (place: KnownPlace | null) => `/public/tour-packages${place ? `?${new URLSearchParams({ q: place.name })}` : ""}`;
const short = (title: string) => (title.length > 36 ? `${title.slice(0, 34).trimEnd()}...` : title);

function show(tours: Tour[], lang: Lang): { lines: string; links: PlaceAnswer["links"] } {
  const top = tours.slice(0, 3);
  return {
    lines: top.map((tour) => `- ${[tour.title, tour.duration, t(lang, `${money(tour.pricePerPerson, tour.currency)} a person`, `${money(tour.pricePerPerson, tour.currency)} kwa mtu`)].filter(Boolean).join(" · ")}`).join("\n"),
    links: top.map((tour) => ({ label: short(tour.title), href: tour.href })),
  };
}

/** Places to tap next: where the tours go, most first. */
function whereChips(tours: Tour[], places: KnownPlace[], lang: Lang, not?: string): string[] {
  return places
    .map((place) => ({ name: place.name, count: tours.filter((tour) => names(tour, place)).length }))
    .filter((entry) => entry.count > 0 && entry.name !== not)
    .sort((a, b) => b.count - a.count)
    .slice(0, 4)
    .map(({ name }) => t(lang, `Tours in ${name}`, `Ziara ${name}`));
}

function answer(all: Tour[], words: StayWords, text: string, places: KnownPlace[], lang: Lang): PlaceAnswer {
  const { place, guests, maxPrice } = words;
  const kind = KINDS.find((entry) => entry.asked.test(text)) ?? null;
  const at = place ? t(lang, ` in ${place.name}`, ` ${place.name}`) : "";
  const browse = (where: KnownPlace | null) => ({ label: t(lang, where ? `All tours in ${where.name}` : "Browse all tours", where ? `Ziara zote ${where.name}` : "Tazama ziara zote"), href: listHref(where) });
  if (!all.length) {
    return { text: t(lang, "There are no tours on NoLSAF right now. Ask me for a person and our team will help you plan one.", "Kwa sasa hakuna ziara kwenye NoLSAF. Omba kuongea na mtu na timu yetu itakusaidia kupanga."), links: [], followUps: [t(lang, "Talk to a person", "Nataka kuongea na mtu")] };
  }

  const here = place ? toursIn(all, place, places) : all;
  if (!here.length) {
    const wide = place!.near ? places.find((entry) => entry.name === place!.near) ?? null : null;
    const close = wide ? toursIn(all, wide, places) : [];
    const { lines, links } = show(close.length ? close : all, lang);
    const title = close.length ? t(lang, `Close by, in ${wide!.name}:`, `Karibu, ${wide!.name}:`) : t(lang, "Tours in other places:", "Ziara sehemu nyingine:");
    return {
      text: `${t(lang, `NoLSAF has no tours${at} yet.`, `NoLSAF bado haina ziara${at}.`)}\n\n${title}\n${lines}`,
      links: [...links, browse(close.length ? wide : null)], followUps: whereChips(all, places, lang, place!.name),
    };
  }

  const suits = (tour: Tour, by: { kind: boolean; price: boolean }) =>
    (!by.kind || !kind || kind.has.test(tour.words))
    && (!by.price || !maxPrice || (tour.currency === "TZS" && tour.pricePerPerson <= maxPrice))
    && (!guests || !tour.largest || tour.largest >= guests);
  const byPrice = (a: Tour, b: Tour) => a.currency.localeCompare(b.currency) || a.pricePerPerson - b.pricePerPerson;
  const under = maxPrice ? t(lang, ` under ${money(maxPrice, "TZS")}`, ` chini ya ${money(maxPrice, "TZS")}`) : "";
  const named = kind ? kind[lang] : t(lang, "tours", "ziara");
  const party = guests ? t(lang, ` for ${guests}`, ` kwa watu ${guests}`) : "";

  let found = here.filter((tour) => suits(tour, { kind: true, price: true })).sort(byPrice);
  let missed: string | null = null;
  if (!found.length) {
    missed = t(lang, `I found no ${named}${at}${under}${party}. Here is what there is:`, `Sikupata ${named}${at}${under}${party}. Hizi ndizo zilizopo:`);
    found = here.filter((tour) => suits(tour, { kind: true, price: false })).sort(byPrice);
    if (!found.length) found = [...here].sort(byPrice);
  }
  const opening = missed ?? (found.length === 1
    ? t(lang, `NoLSAF has 1 tour${at}${under}${party}:`, `NoLSAF ina ziara 1${at}${under}${party}:`)
    : t(lang, `NoLSAF has ${found.length} ${named}${at}${under}${party}:`, `NoLSAF ina ${named} ${found.length}${at}${under}${party}:`));
  const { lines, links } = show(found, lang);
  const next = words.stay.mentionsDates
    ? t(lang, "Open a tour to choose your date there.", "Fungua ziara kuchagua tarehe yako.")
    : place ? t(lang, "Open a tour to see the plan for each day and book it.", "Fungua ziara kuona mpango wa kila siku na kuhifadhi.") : t(lang, "Where are you going?", "Unakwenda wapi?");
  return {
    text: `${opening}\n${lines}\n\n${next}`,
    links: [...links, browse(place)],
    followUps: place ? [t(lang, "How do I book a tour?", "Nawezaje kuhifadhi ziara?"), t(lang, `Stays in ${place.name}`, `Hoteli ${place.name}`)] : whereChips(all, places, lang),
  };
}

/** The answer to a message about finding a tour, or null when it is not one. */
export async function answerForTours(
  input: { conversationId: number; messageId: number; message: string; language: string; page: string | null; found: TwigaResolution },
  now: Date = new Date()
): Promise<PlaceAnswer | null> {
  const lang: Lang = input.language === "sw" ? "sw" : "en";
  try {
    const text = plainWords(input.message);
    const { found } = input;
    if (NOT_LOOKING.test(text) || text.length > 300) return null;
    if (found.entryId && !GIVES_WAY.has(found.entryId) && found.confidence === 1) return null;

    const places = [...await knownPlaces(), ...PARKS];
    const words = readStayWords(input.message, places, now);
    const names = subjectOf(text, words);
    const saysTour = names === "tours";
    const adds = Boolean(words.place || words.stay.mentionsDates || words.guests || words.maxPrice || (!saysTour && ASKS_PRICE.test(text)));
    if (!saysTour && (names || !adds)) return null;
    if (saysTour && !adds && ASKS_HOW.test(text) && !WANTS_LIST.test(text)) return null;

    const earlier = await earlierTalk(input.conversationId, input.messageId, places, now);
    const onTours = (earlier.subject ?? pageSubject(input.page)) === "tours";
    if (!saysTour && !onTours) return null;

    // "Tell me about Zanzibar" while planning a tour keeps the article, and points at tours.
    if (!saysTour && words.place && ASKS_ABOUT.test(text) && found.entryId?.startsWith("dest-")) {
      return { text: found.text, links: [{ label: t(lang, `Tours in ${words.place.name}`, `Ziara ${words.place.name}`), href: listHref(words.place) }], followUps: [t(lang, `Tours in ${words.place.name}`, `Ziara ${words.place.name}`)] };
    }

    // What was said before fills the gaps. A new tour search with its own place starts fresh.
    const before = onTours && !(saysTour && words.place) ? earlier.said : [];
    const whole: StayWords = { ...fillIn(words, before, places, now), stay: words.stay };
    const kindFrom = [text, ...before.map(plainWords)].find((said) => KINDS.some((kind) => kind.asked.test(said))) ?? text;
    return answer(await liveTours(), whole, kindFrom, places, lang);
  } catch (error: any) {
    console.warn("Twiga tour search failed:", error?.message || error);
    return null;
  }
}
