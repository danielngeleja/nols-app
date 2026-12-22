import { prisma } from "@nolsaf/prisma";
import { EVENT_CLIENT_FEE_PERCENT, EVENT_OWNER_FEE_PERCENT, type EventSpaceType, type EventType } from "../eventHire";
import { publicEventHireView } from "../eventHirePublic";
import { buildPropertySlug } from "../publicPropertyDto";
import { money, placeName, type Lang, type PlaceAnswer } from "./placeAnswers";
import { isIn, knownPlaces } from "./staySearch";
import { earlierTalk, fillIn, headcount, pageSubject, subjectOf } from "./subject";
import { plainWords, readStayWords, type KnownPlace, type StayWords } from "./stayWords";
import { carriesOn, CHAT, detailFor, NEVER_TAKE, type Detail } from "./topics";
import type { TwigaResolution } from "./types";

/*
 * Event venues: which spaces fit an occasion, what they cost and how hiring
 * one works. Venues and prices are the ones on the public venue pages; the
 * rules are the ones the system enforces (lib/eventHire*) and the policy states.
 */

const t = (lang: Lang, en: string, sw: string) => (lang === "sw" ? sw : en);
const requestsOpen = () => process.env.EVENT_HIRE_REQUESTS_ENABLED === "true";

const KINDS: Array<{ key: EventType; asked: RegExp; en: string; sw: string }> = [
  { key: "SEND_OFF", asked: /\b(send ?-?off|sendoff)\b/, en: "send-off", sw: "send-off" },
  { key: "KITCHEN_PARTY", asked: /\bkitchen party\b/, en: "kitchen party", sw: "kitchen party" },
  { key: "WEDDING", asked: /\b(weddings?|harusi|reception)\b/, en: "wedding", sw: "harusi" },
  { key: "BIRTHDAY", asked: /\b(birthdays?|kuzaliwa|bethdei)\b/, en: "birthday", sw: "siku ya kuzaliwa" },
  { key: "GRADUATION", asked: /\b(graduations?|mahafali)\b/, en: "graduation", sw: "mahafali" },
  { key: "WORKSHOP", asked: /\b(workshops?|trainings?|seminars?|semina|mafunzo|warsha)\b/, en: "workshop", sw: "semina" },
  { key: "MEETING", asked: /\b(meetings?|conferences?|board ?room|mikutano|mkutano|kikao|kongamano)\b/, en: "meeting", sw: "mkutano" },
  { key: "CHURCH", asked: /\b(church|fellowship|kanisa|ibada)\b/, en: "church gathering", sw: "ibada" },
  { key: "PHOTO_SHOOT", asked: /\b((photo|video) ?-?shoots?|kupiga picha)\b/, en: "photo shoot", sw: "kupiga picha" },
  { key: "HOUSE_PARTY", asked: /\b(house party|part(y|ies)|sherehe|pati)\b/, en: "party", sw: "sherehe" },
];
const SPACES: Record<EventSpaceType, [string, string]> = {
  GARDEN: ["garden", "bustani"], HALL: ["hall", "ukumbi"], ROOFTOP: ["rooftop", "juu ya jengo"], WHOLE_HOUSE: ["whole house", "nyumba nzima"], POOL_AREA: ["pool area", "eneo la bwawa"], OTHER: ["event space", "eneo la sherehe"],
};

/* ── how it works ─────────────────────────────────────────────────────── */

const HOST: Detail<null> = {
  asked: /\b((list|rent out|hire out|offer) my|i (have|own) an? (\w+ )?(venue|hall|garden|space|rooftop|property|house)|as an? owner|commission|nina (ukumbi|bustani|eneo)|kukodisha ukumbi wangu|kamisheni)\b/,
  say: (_, lang) => t(lang,
    `Earning from your space with events:\n\n1. Register as an owner and get your accommodation listing approved\n2. Add event hire: guests seated and standing, hours, what is allowed, and 7 to 12 photos\n3. Set your own prices for a half day, a full day and an evening, with a cleaning fee and a refundable deposit if you want them\n4. NoLSAF reviews it, then clients can find you\n\nNoLSAF keeps ${EVENT_OWNER_FEE_PERCENT}% of your price, and nothing from the cleaning fee or the deposit. We hold the deposit, so proven damage can be paid from it.`,
    `Kupata kipato kwa matukio kwenye eneo lako:\n\n1. Jisajili kama mwenye nyumba na upate idhini ya tangazo lako la malazi\n2. Ongeza ukodishaji wa matukio: idadi ya wageni waliokaa na waliosimama, saa, kinachoruhusiwa, na picha 7 hadi 12\n3. Weka bei zako za nusu siku, siku nzima na jioni, pamoja na ada ya usafi na dhamana ukitaka\n4. NoLSAF inakagua, kisha wateja wanakuona\n\nNoLSAF inachukua ${EVENT_OWNER_FEE_PERCENT}% ya bei yako, na hakuna kwenye ada ya usafi wala dhamana. Tunashikilia dhamana, hivyo uharibifu uliothibitishwa unaweza kulipwa kutoka humo.`),
  links: (lang) => [{ label: t(lang, "Register as an owner", "Jisajili kama mwenye nyumba"), href: "/account/register?role=owner" }],
};

const DETAILS: Array<Detail<null>> = [
  HOST,
  {
    asked: /\b(deposit|damages?|dhamana|uharibifu)\b/,
    say: (_, lang) => t(lang,
      "Some venues ask for a refundable deposit, shown with the price. NoLSAF holds it, not the owner.\n\nThe owner has 48 hours after your event to claim for damage, with photos from before and after. You get 48 hours to answer, then an independent NoLSAF reviewer decides. No claim means the whole deposit is returned.\n\nTake photos of the space when you arrive and when you leave.",
      "Baadhi ya kumbi zinahitaji dhamana inayorudishwa, inayoonyeshwa pamoja na bei. NoLSAF ndiyo inaishikilia, si mwenye eneo.\n\nMwenye eneo ana saa 48 baada ya tukio kudai uharibifu, kwa picha za kabla na baada. Wewe una saa 48 kujibu, kisha mkaguzi huru wa NoLSAF anaamua. Bila madai, dhamana yote inarudishwa.\n\nPiga picha za eneo unapofika na unapoondoka."),
  },
  {
    asked: /\b(cancel\w*|refund\w*|postpone\w*|money back|ghairi\w*|kughairi|rudishi\w*|ahirisha)\b/,
    say: (_, lang) => t(lang,
      "Cancelling an event venue:\n\n- Before you pay: cancel freely, at no cost\n- After you pay: ask in the app and give the reason. NoLSAF looks at it and may speak to you and the owner. If it agrees to cancel, you get everything back, including the deposit. If not, the booking stands\n\nSo confirm your date and guest numbers before you pay.",
      "Kughairi ukumbi wa tukio:\n\n- Kabla ya kulipa: ghairi bure\n- Baada ya kulipa: omba kwenye app na utoe sababu. NoLSAF inaangalia na inaweza kuongea nawe na mwenye eneo. Ikikubali kughairi, unarudishiwa chote pamoja na dhamana. Isipokubali, uhifadhi unabaki\n\nHivyo hakikisha tarehe na idadi ya wageni kabla ya kulipa."),
  },
  {
    asked: /\b(cater\w*|food|drinks?|alcohol|dj|music|decorat\w*|tents?|chairs|tables|parking|generator|chakula|vinywaji|pombe|muziki|mapambo|hema|viti|meza)\b/,
    say: (_, lang) => t(lang,
      "NoLSAF hires you the space. Catering, music, decoration and tents are not sold by us: you bring your own or arrange them separately.\n\nEach venue page says what is allowed (loud music, decorations, outside catering, cooking, alcohol), when noise must stop, and what comes with the space, such as chairs, tables, parking, toilets and backup power. Check it before you pay anyone else.",
      "NoLSAF inakukodishia eneo. Chakula, muziki, mapambo na mahema hatuuzi: unaleta wako au unapanga tofauti.\n\nKila ukurasa wa ukumbi unaonyesha kinachoruhusiwa (muziki wa sauti kubwa, mapambo, wapishi wa nje, kupika, pombe), muda wa kuzima kelele, na vinavyokuja na eneo, kama viti, meza, maegesho, vyoo na umeme wa akiba. Angalia kabla ya kumlipa mtu mwingine."),
  },
  {
    asked: /\b((several|many|two|three|\d+) days|multi ?-?day|weekend long|siku (mbili|tatu|kadhaa|\d+))\b/,
    say: (_, lang) => t(lang,
      "Some venues offer several days in a row, often with a discount, and their page shows an estimate. Booking several days online is not available yet, so ask me for a person and our team will arrange it.",
      "Baadhi ya kumbi zinatoa siku kadhaa mfululizo, mara nyingi kwa punguzo, na ukurasa wao unaonyesha makadirio. Kuhifadhi siku kadhaa mtandaoni bado hakupo, hivyo omba kuongea na mtu na timu yetu itapanga."),
  },
  {
    asked: /\b(hours?|how long|half ?-?day|full ?-?day|evening|what time|until when|packages?|saa|nusu siku|siku nzima|jioni|muda)\b/,
    say: (_, lang) => t(lang,
      "Venues are hired by package:\n\n- Half day: up to 5 hours\n- Full day: any time within the venue's own hours\n- Evening: from 17:00, up to 6 hours, where the owner offers it\n\nEach venue shows its earliest start, latest end and when noise must stop. Count setting up and clearing away inside your hours.",
      "Kumbi zinakodishwa kwa vifurushi:\n\n- Nusu siku: hadi saa 5\n- Siku nzima: muda wowote ndani ya saa za ukumbi\n- Jioni: kuanzia saa 11 jioni, hadi saa 6, pale mwenye eneo anapotoa\n\nKila ukumbi unaonyesha muda wa kuanza, wa mwisho na wa kuzima kelele. Hesabu maandalizi na usafi ndani ya muda wako."),
  },
  {
    asked: /\b(safe|scam\w*|trust|guarantee|salama|utapeli)\b/,
    say: (_, lang) => t(lang,
      "NoLSAF approves each venue separately for events, and its owner has confirmed that events are allowed there. You pay NoLSAF, never the owner, and we hold your deposit. The owner is paid only after your event.\n\nIf anyone asks you to pay outside NoLSAF, do not pay, and tell us.",
      "NoLSAF inaidhinisha kila ukumbi kwa matukio, na mwenye eneo amethibitisha matukio yanaruhusiwa hapo. Unailipa NoLSAF, si mwenye eneo, na tunashikilia dhamana yako. Mwenye eneo analipwa baada ya tukio lako tu.\n\nMtu akikuomba ulipe nje ya NoLSAF, usilipe, na utuambie."),
  },
  {
    asked: /\b(how (do|can|should) i pay|pay(ment)? (by|with|method)|mobile money|m-?pesa|card|in advance|kulipa|nalipa\w*|malipo)\b/,
    say: (_, lang) => t(lang,
      "You pay only after the owner confirms your date. The date is then held for a short time, up to 1 hour for a direct request, so be ready to pay by card.\n\nEverything goes through NoLSAF in one payment: the venue, the cleaning fee and the deposit. Your date is booked once we confirm the payment.",
      "Unalipa baada ya mwenye eneo kuthibitisha tarehe yako tu. Tarehe inashikiliwa kwa muda mfupi, hadi saa 1 kwa ombi la moja kwa moja, hivyo uwe tayari kulipa kwa kadi.\n\nKila kitu kinapitia NoLSAF kwa malipo moja: ukumbi, ada ya usafi na dhamana. Tarehe yako imehifadhiwa tukithibitisha malipo."),
  },
  {
    asked: /\b(how much|prices?|costs?|fees?|charges?|bei|gharama|ada|ngapi)\b/,
    say: (_, lang) => t(lang,
      `Each owner sets the price for a half day, a full day or an evening. The price you see already includes NoLSAF's ${EVENT_CLIENT_FEE_PERCENT}% service fee.\n\nTwo things may be added, and both are shown before you pay:\n- A fixed cleaning fee\n- A refundable deposit, which comes back if nothing is damaged\n\nTell me the place, the occasion and how many guests, and I will show you real prices.`,
      `Kila mwenye eneo anaweka bei ya nusu siku, siku nzima au jioni. Bei unayoona tayari ina ada ya huduma ya NoLSAF ya ${EVENT_CLIENT_FEE_PERCENT}%.\n\nVitu viwili vinaweza kuongezwa, na vyote vinaonyeshwa kabla ya kulipa:\n- Ada ya usafi\n- Dhamana, inayorudi kama hakuna uharibifu\n\nNiambie mahali, aina ya tukio na idadi ya wageni, nikuonyeshe bei halisi.`),
  },
  {
    asked: /\b(how (do|does|can|to)|steps?|process|works?|explain|what (is|are)|tell me|\w*fanyaje|vipi|hatua|nawezaje|ni nini)\b/,
    say: (_, lang) => t(lang,
      "NoLSAF hires out gardens, halls, rooftops and pool areas for weddings, send-offs, parties, meetings and more.\n\n1. Choose a venue that holds your guests\n2. Request your date and a package: half day, full day or evening\n3. The owner answers within 24 hours\n4. Pay through NoLSAF to book the date. We hold any deposit\n5. After the event, the deposit comes back if nothing was damaged",
      "NoLSAF inakodisha bustani, kumbi, maeneo ya juu ya majengo na ya mabwawa kwa harusi, send-off, sherehe, mikutano na zaidi.\n\n1. Chagua eneo linalotosha wageni wako\n2. Omba tarehe na kifurushi: nusu siku, siku nzima au jioni\n3. Mwenye eneo anajibu ndani ya saa 24\n4. Lipa kupitia NoLSAF kuhifadhi tarehe. Tunashikilia dhamana kama ipo\n5. Baada ya tukio, dhamana inarudi kama hakuna uharibifu"),
  },
];

/** Which question a message asks, or -1. */
export const venueDetail = (text: string) => DETAILS.findIndex((detail) => detail.asked.test(text));

/* ── venues ───────────────────────────────────────────────────────────── */

type Venue = { title: string; slug: string; regionName: string | null; district: string | null; ward: string | null; city: string | null; space: EventSpaceType | null; kinds: EventType[]; seated: number; standing: number; price: number | null };

async function venues(): Promise<Venue[]> {
  const rows = await prisma.propertyEventHire.findMany({
    where: { status: "APPROVED", property: { status: "APPROVED", rentalMode: "NIGHTLY" } }, take: 200,
    select: {
      status: true, terms: true, termsFingerprint: true, approvedFingerprint: true,
      property: { select: { title: true, nrmsBookingKey: true, regionName: true, district: true, ward: true, city: true } },
    },
  });
  return rows.flatMap((row: any) => {
    const view = publicEventHireView(row, { photos: null, photoAreas: null });
    if (!view) return [];
    const { title, nrmsBookingKey, ...where } = row.property;
    return [{ title, slug: buildPropertySlug(title, nrmsBookingKey), ...where, space: view.spaceType, kinds: view.eventTypes, seated: view.capacitySeated ?? 0, standing: view.capacityStanding ?? 0, price: view.fromPrice }];
  });
}

type Wishes = { place: KnownPlace | null; kind: (typeof KINDS)[number] | null; guests: number | null; standing: boolean; maxPrice: number | null };
const holds = (venue: Venue, standing: boolean) => (standing ? venue.standing : venue.seated);

function listHref({ place, kind, guests, standing }: Wishes): string {
  const params = new URLSearchParams({ rental: "events" });
  if (place) params.set("q", place.name);
  if (kind) params.set("eventOccasion", kind.key);
  if (guests) params.set("eventGuests", String(guests));
  if (guests && standing) params.set("eventSeating", "standing");
  return `/public/properties?${params}`;
}

function venueLine(venue: Venue, standing: boolean, lang: Lang): string {
  const space = venue.space ? SPACES[venue.space][lang === "sw" ? 1 : 0] : null;
  const size = holds(venue, standing) ? t(lang, `up to ${holds(venue, standing)} ${standing ? "standing" : "seated"}`, `hadi watu ${holds(venue, standing)} ${standing ? "waliosimama" : "waliokaa"}`) : null;
  return `- ${[venue.title, placeName(venue.district || venue.city || venue.regionName || ""), space, size, venue.price ? `${t(lang, "from", "kuanzia")} ${money(venue.price, "TZS")}` : null].filter(Boolean).join(" · ")}`;
}

function findVenues(all: Venue[], wishes: Wishes, dated: boolean, lang: Lang): PlaceAnswer {
  const { place, kind, guests, standing, maxPrice } = wishes;
  const at = place ? t(lang, ` in ${place.name}`, ` ${place.name}`) : "";
  const group = { label: t(lang, "Rooms for your guests", "Vyumba vya wageni wako"), href: "/public/group-stays" };
  const person = t(lang, "Talk to a person", "Nataka kuongea na mtu");
  const what = [kind ? t(lang, ` for a ${kind.en}`, ` za ${kind.sw}`) : "", guests ? t(lang, `${kind ? " of" : " for"} ${guests} guests`, ` kwa wageni ${guests}`) : "", maxPrice ? t(lang, ` under ${money(maxPrice, "TZS")}`, ` chini ya ${money(maxPrice, "TZS")}`) : ""].join("");
  const here = place ? all.filter((venue) => isIn(venue, place)) : all;
  const right = (venue: Venue, by: { guests: boolean; price: boolean }) =>
    (!kind || venue.kinds.includes(kind.key)) && (!by.guests || !guests || holds(venue, standing) >= guests) && (!by.price || !maxPrice || (venue.price !== null && venue.price <= maxPrice));
  // The tightest space that still fits comes first, as on the venues page.
  const order = (list: Venue[]) => [...list].sort((a, b) => (guests ? holds(a, standing) - holds(b, standing) : 0) || (a.price ?? Infinity) - (b.price ?? Infinity));
  const biggest = (list: Venue[]) => [...list].sort((a, b) => holds(b, standing) - holds(a, standing));
  const show = (list: Venue[], next: Wishes) => ({
    lines: list.slice(0, 3).map((venue) => venueLine(venue, standing, lang)).join("\n"),
    links: [...list.slice(0, 3).map((venue) => ({ label: venue.title.length > 34 ? `${venue.title.slice(0, 32).trimEnd()}...` : venue.title, href: `/public/event-venues/${encodeURIComponent(venue.slug)}` })),
      { label: t(lang, "All event venues", "Kumbi zote"), href: listHref(next) }],
  });
  const closed = requestsOpen() ? "" : t(lang, " You cannot request a date online yet, so ask me for a person once you have chosen.", " Bado huwezi kuomba tarehe mtandaoni, hivyo omba kuongea na mtu ukishachagua.");

  const found = order(here.filter((venue) => right(venue, { guests: true, price: true })));
  if (found.length) {
    const { lines, links } = show(found, wishes);
    const next = !place ? t(lang, "Where is your event?", "Tukio lako ni wapi?")
      : !guests ? t(lang, "How many guests are you expecting?", "Unatarajia wageni wangapi?")
      : dated && requestsOpen() ? t(lang, "Open a venue and request your date. The owner answers within 24 hours.", "Fungua ukumbi na uombe tarehe yako. Mwenye eneo anajibu ndani ya saa 24.")
      : t(lang, "Open a venue for its photos, hours, rules and full price.", "Fungua ukumbi kuona picha, saa, kanuni na bei kamili.");
    return {
      text: `${t(lang, `NoLSAF has ${found.length} event ${found.length === 1 ? "venue" : "venues"}${at}${what}:`, `NoLSAF ina kumbi ${found.length}${at}${what}:`)}\n${lines}\n\n${next}${closed}`,
      links,
      followUps: place && !guests ? [50, 100, 200].map((n) => t(lang, `${n} guests`, `wageni ${n}`)) : closed ? [person] : [],
    };
  }

  const none = t(lang, `NoLSAF has no event venues${at}${what} yet.`, `NoLSAF bado haina kumbi${at}${what}.`);
  const near: Array<[Venue[], string, Wishes]> = [
    [order(here.filter((venue) => right(venue, { guests: true, price: false }))), t(lang, "At a higher price:", "Kwa bei ya juu zaidi:"), { ...wishes, maxPrice: null }],
    [biggest(here.filter((venue) => right(venue, { guests: false, price: false }))), t(lang, `The largest${at}:`, `Kubwa zaidi${at}:`), { ...wishes, guests: null, maxPrice: null }],
    [order(all.filter((venue) => right(venue, { guests: true, price: false }))), t(lang, "In other places:", "Sehemu nyingine:"), { ...wishes, place: null, maxPrice: null }],
    [biggest(here), t(lang, `Other venues${at}:`, `Kumbi nyingine${at}:`), { place, kind: null, guests: null, standing, maxPrice: null }],
  ];
  for (const [list, title, next] of near) if (list.length) {
    const { lines, links } = show(list, next);
    return { text: `${none}\n\n${title}\n${lines}${closed && `\n\n${closed.trim()}`}`, links, followUps: [person] };
  }
  return {
    text: `${none}\n\n${t(lang, "Ask me for a person: give the date, the place and how many guests, and our team will look for a space. If your guests need somewhere to sleep, a group request covers the rooms.", "Omba kuongea na mtu: toa tarehe, mahali na idadi ya wageni, na timu yetu itatafuta eneo. Kama wageni wako wanahitaji pa kulala, ombi la kikundi linashughulikia vyumba.")}`,
    links: [group], followUps: [person],
  };
}

/** The answer to a message about hiring a space, or null when it is not one. */
export async function answerForVenues(
  input: { conversationId: number; messageId: number; message: string; language: string; page: string | null; found: TwigaResolution },
  now: Date = new Date()
): Promise<PlaceAnswer | null> {
  const lang: Lang = input.language === "sw" ? "sw" : "en";
  try {
    const text = plainWords(input.message);
    const { found } = input;
    if (text.length > 300 || (found.confidence === 1 && NEVER_TAKE.has(found.entryId ?? ""))) return null;

    const places = await knownPlaces();
    const words: StayWords = readStayWords(input.message, places, now);
    const names = subjectOf(text, words);
    if (names && names !== "events") return null;
    const says = names === "events";
    if (!says && found.confidence === 1 && CHAT.has(found.entryId ?? "") && !words.place) return null;

    const kindOf = (said: string) => KINDS.find((entry) => entry.asked.test(said)) ?? null;
    const heads = headcount(text);
    const kind = kindOf(text);
    const adds = Boolean(words.place || words.stay.mentionsDates || heads || words.maxPrice || kind);
    let detail = detailFor(DETAILS, text);
    if (detail && !says && !carriesOn(text, found, detail === DETAILS[DETAILS.length - 1])) detail = null;
    if (!says && !adds && !detail) return null;

    const earlier = await earlierTalk(input.conversationId, input.messageId, places, now);
    const onEvents = !earlier.tagged && (earlier.subject ?? pageSubject(input.page)) === "events";
    if (!says && !onEvents) return null;
    if (!says && /\b(my|our) (booking|account|payment|receipt|money)\b/.test(text)) return null;
    if (!says && words.place && found.entryId?.startsWith("dest-") && /\b(tell me about|what is|things to do)\b/.test(text)) return null;

    const findsPlace = Boolean(words.place || heads || words.maxPrice);
    if (detail && !findsPlace) {
      const venuesLink = { label: t(lang, "See event venues", "Tazama kumbi"), href: "/public/properties?rental=events" };
      const closed = requestsOpen() || detail === HOST ? "" : `\n\n${t(lang, "Date requests are not open online yet. You can look at the venues, then ask me for a person.", "Maombi ya tarehe bado hayajafunguliwa mtandaoni. Unaweza kutazama kumbi, kisha uombe kuongea na mtu.")}`;
      return {
        text: detail.say(null, lang) + closed, links: detail.links?.(lang) ?? [venuesLink],
        followUps: [],
      };
    }

    const said = onEvents ? earlier.said : [];
    const past = said.map(plainWords);
    const whole = fillIn(words, said, places, now);
    return findVenues(await venues(), {
      place: whole.place, maxPrice: whole.maxPrice, kind: kind ?? past.map(kindOf).find(Boolean) ?? null,
      guests: heads ?? past.map(headcount).find(Boolean) ?? null, standing: /\b(standing|cocktail|wamesimama|kusimama)\b/.test([text, ...past].join(" ")),
    }, whole.stay.mentionsDates, lang);
  } catch (error: any) {
    console.warn("Twiga venue answer failed:", error?.message || error);
    return null;
  }
}
