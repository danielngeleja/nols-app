import { prisma } from "@nolsaf/prisma";
import { buildPropertySlug } from "../publicPropertyDto";
import { effectiveRoomSelectionCode, roomsSpecEntries } from "../roomSelectionCode";
import { computeLongStayQuote, LONG_STAY_MAX_TERM_MONTHS, LONG_STAY_TERM_MONTHS, isLongStayPropertyType, longStayOpen, type LongStayRates } from "../longStay/fees";
import { addonLines, MONTHLY_ON_SALE_WHERE } from "../longStay/leaseBlock";
import { currentLongStayRates, rowToTerms } from "../longStay/listing";
import { money, placeName, type Lang, type PlaceAnswer } from "./placeAnswers";
import { isIn, knownPlaces } from "./staySearch";
import { ASKS_ABOUT, ASKS_PRICE, earlierTalk, fillIn, pageSubject, subjectOf } from "./subject";
import { plainWords, readStayWords, type KnownPlace, type StayWords } from "./stayWords";
import { carriesOn, CHAT, detailFor, NEVER_TAKE, type Detail } from "./topics";
import type { TwigaResolution } from "./types";

/*
 * Homes by the month: what is on offer, what it costs and how it works.
 *
 * The rules here are the ones the system enforces (lib/longStay) and the
 * published policy states. Fee rates come from the settings and the open/closed
 * switch from longStayOpen(), so Twiga never sells what cannot be reserved.
 */

const t = (lang: Lang, en: string, sw: string) => (lang === "sw" ? sw : en);
const MIN_TERM = LONG_STAY_TERM_MONTHS[0];

/** Something about a tenancy they already have, which their own page answers. */
const OWN = /\b(my|our|yangu|yetu) (\w+ )?(landlord|lease|tenancy|tenant|rent|move ?-?in|long ?-?stay|mkataba|kodi|mwenye nyumba)\b/;

const BOOKINGS = (lang: Lang) => ({ label: t(lang, "My long stays", "Nyumba zangu za kupanga"), href: "/account/bookings/long-stays" });
const ID_CHECK = (lang: Lang) => ({ label: t(lang, "Confirm my ID", "Thibitisha kitambulisho"), href: "/account/long-stay-id" });

type Facts = { rates: LongStayRates };

/** The fee and the first payment on a sample rent, by the same sum the booking uses. */
function example(rates: LongStayRates, lang: Lang): string {
  const quote = computeLongStayQuote({ monthlyRent: 500_000, termMonths: 6, upfrontMonths: 3, currency: "TZS", rates });
  const tzs = (amount: number) => money(amount, "TZS");
  return t(lang,
    `Example: rent of ${tzs(500_000)}, a 6 month lease, 3 months up front.\n- To NoLSAF by card: ${tzs(quote.bookingAmount)} (first month plus a ${tzs(quote.tenantFee)} service fee)\n- To the landlord at move-in: ${tzs(quote.balanceDue)}, plus any deposit`,
    `Mfano: kodi ${tzs(500_000)}, mkataba wa miezi 6, malipo ya awali miezi 3.\n- Kwa NoLSAF kwa kadi: ${tzs(quote.bookingAmount)} (mwezi wa kwanza na ada ya huduma ${tzs(quote.tenantFee)})\n- Kwa mwenye nyumba siku ya kuhamia: ${tzs(quote.balanceDue)}, pamoja na dhamana kama ipo`);
}

const HOST: Detail<Facts> = {
  asked: /\b(rent out|let out|(list|rent|offer) (out )?my|i (have|own) an? (\w+ )?(house|home|apartment|flat|villa|property)|landlords? (pay|fee|commission)|as an? (owner|landlord)|commission|nina nyumba|(kupangisha|pangisha) nyumba|kamisheni)\b/,
  say: ({ rates }, lang) => t(lang,
    `Letting your home by the month:\n\n1. Register as an owner and list the home\n2. NoLSAF approves your account for long stays\n3. You set the rent, a shortest lease of 3, 6 or 12 months, the deposit and which bills are included\n4. A NoLSAF partner visits and photographs the home, at no cost to you\n5. You confirm each reservation within 24 hours\n\nNoLSAF's commission is ${rates.landlordPercent}% of the rent for the whole lease, never more than ${rates.landlordCapMonths === 0.5 ? "half a month's rent" : `${rates.landlordCapMonths} months of rent`}. It comes once, out of the first month. All later rent goes straight to you.`,
    `Kupangisha nyumba yako kwa mwezi:\n\n1. Jisajili kama mwenye nyumba na uiorodheshe\n2. NoLSAF inaidhinisha akaunti yako kwa upangaji\n3. Unaweka kodi, mkataba mfupi zaidi wa miezi 3, 6 au 12, dhamana na bili zilizojumuishwa\n4. Mshirika wa NoLSAF anakagua na kupiga picha nyumba, bila gharama kwako\n5. Unathibitisha kila ombi ndani ya saa 24\n\nKamisheni ya NoLSAF ni ${rates.landlordPercent}% ya kodi ya mkataba mzima, na haizidi ${rates.landlordCapMonths === 0.5 ? "nusu ya kodi ya mwezi mmoja" : `kodi ya miezi ${rates.landlordCapMonths}`}. Inakatwa mara moja kwenye mwezi wa kwanza. Kodi yote inayofuata inakuja kwako moja kwa moja.`),
  links: (lang) => [{ label: t(lang, "Register as an owner", "Jisajili kama mwenye nyumba"), href: "/account/register?role=owner" }],
};

const DETAILS: Array<Detail<Facts>> = [
  HOST,
  {
    asked: /\b(deposit|dhamana)\b/,
    say: (_, lang) => t(lang,
      "The security deposit is set by each landlord: none, half a month, 1 or 2 months of rent, or a fixed TZS amount. You see the amount before reserving and pay it straight to the landlord on move-in day, after walking through the home. NoLSAF does not hold it.\n\nThe landlord returns it within 14 days after you leave, and may keep only the cost of damage beyond normal wear, with a written account. Your move-in and move-out photos are the evidence.",
      "Dhamana inawekwa na kila mwenye nyumba: hakuna, au kodi ya mwezi 1 au 2. Unamlipa mwenye nyumba moja kwa moja siku ya kuhamia, baada ya kuikagua nyumba. NoLSAF haiishikilii.\n\nMwenye nyumba anairudisha ndani ya siku 14 baada ya wewe kuondoka, na anaweza kukata gharama ya uharibifu usio wa kawaida tu, kwa maelezo ya maandishi. Picha za kuhamia na kuondoka ndizo ushahidi."),
  },
  {
    asked: /\b(cancel\w*|refund\w*|change my mind|money back|ghairi|kughairi|rudishi\w*)\b/,
    say: (_, lang) => t(lang,
      "If you cancel a home by the month after paying:\n\n- More than 14 days before move-in: the first month's rent comes back, and NoLSAF keeps the service fee\n- 14 days or less before: no refund\n- The landlord cancels: you get everything you paid back\n- The home was not available, or is not the one listed: you get everything back, once NoLSAF confirms it\n\nBefore you pay, you owe nothing.",
      "Ukighairi nyumba ya kupanga baada ya kulipa:\n\n- Zaidi ya siku 14 kabla ya kuhamia: unarudishiwa kodi ya mwezi wa kwanza, na NoLSAF inabaki na ada ya huduma\n- Siku 14 au chini: hakuna kurudishiwa\n- Mwenye nyumba akighairi: unarudishiwa chote ulicholipa\n- Nyumba haikuwepo au si ile iliyotangazwa: unarudishiwa chote, NoLSAF ikithibitisha\n\nKabla ya kulipa hudaiwi chochote."),
    links: (lang) => [BOOKINGS(lang)],
  },
  {
    asked: /\b(ids?|passports?|nida|identity|documents?|requirements?|(what|do) (do )?i need|who can rent|foreigners?|kitambulisho|pasipoti|nyaraka|mahitaji|nahitaji nini)\b/,
    say: (_, lang) => t(lang,
      "To rent by the month you need:\n\n- To be 18 or older\n- One document valid for at least 30 more days: a passport from any country, a national ID from Tanzania, Kenya, Uganda, Rwanda or Burundi, or a Tanzania residence permit\n- A selfie holding it\n\nOur team checks it once, and you use it again for later rentals. Do it early, because you cannot accept a lease before it is approved. Never send your ID in this chat.",
      "Kupanga kwa mwezi unahitaji:\n\n- Umri wa miaka 18 au zaidi\n- Hati moja yenye uhalali wa angalau siku 30 zaidi: pasipoti ya nchi yoyote, kitambulisho cha taifa cha Tanzania, Kenya, Uganda, Rwanda au Burundi, au kibali cha ukaazi Tanzania\n- Picha yako ukiishika\n\nTimu yetu inaikagua mara moja, na unaitumia tena baadaye. Fanya mapema, kwani huwezi kukubali mkataba kabla haijaidhinishwa. Usitume kitambulisho chako kwenye mazungumzo haya."),
    links: (lang) => [ID_CHECK(lang)],
  },
  {
    asked: /\b(safe|scam\w*|fraud|trust|dalali|broker|agents?|inspect\w*|verified|real|viewings?|(can|could) i (view|visit)|(view|visit) (it|the|a|before)|see (it|the (home|house))|salama|utapeli|matapeli|kagua|ukaguzi|kuiona)\b/,
    say: (_, lang) => t(lang,
      "How NoLSAF protects you when you rent:\n\n- A NoLSAF partner visits and photographs each home before anyone can reserve it, and visits again every 12 months\n- The rent and terms are written on the listing, so there is no broker fee\n- We hold your first month until you have moved in\n- You walk through the home before you pay the landlord the rest\n\nPhone numbers are shared after you pay. If anyone asks you to pay outside NoLSAF before that, do not pay, and tell us.",
      "Jinsi NoLSAF inavyokulinda unapopanga:\n\n- Mshirika wa NoLSAF anatembelea na kupiga picha kila nyumba kabla haijahifadhiwa, na tena kila miezi 12\n- Kodi na masharti yameandikwa kwenye tangazo, hivyo hakuna ada ya dalali\n- Tunashikilia kodi ya mwezi wa kwanza mpaka uhamie\n- Unaikagua nyumba kabla ya kumlipa mwenye nyumba kiasi kilichobaki\n\nNamba za simu zinatolewa baada ya kulipa. Mtu akikuomba ulipe nje ya NoLSAF kabla ya hapo, usilipe, na utuambie."),
  },
  {
    asked: /\b(leav(e|ing) early|move out|moving out|notice|end (the|my) lease|renew\w*|extend\w*|stay longer|kuhama|notisi|kuongeza muda|kuhuisha)\b/,
    say: (_, lang) => t(lang,
      "Leaving or staying on:\n\n- Leaving early: give notice in the app, for the days your lease says (14 to 90). The landlord returns rent you prepaid for the time after the notice\n- Your deposit comes back within 14 days, less only damage beyond normal wear\n- Staying on: ask to renew from 60 days before the lease ends, and the landlord answers within 24 hours",
      "Kuondoka au kuendelea:\n\n- Kuondoka mapema: toa notisi kwenye app, kwa siku zilizo kwenye mkataba (14 hadi 90). Mwenye nyumba anarudisha kodi uliyolipa ya muda baada ya notisi\n- Dhamana inarudi ndani ya siku 14, ikipungua kwa uharibifu usio wa kawaida tu\n- Kuendelea: omba kuhuisha kuanzia siku 60 kabla ya mkataba kuisha, na mwenye nyumba anajibu ndani ya saa 24"),
    links: (lang) => [BOOKINGS(lang)],
  },
  {
    asked: /\b(broken|repairs?|problems?|complain\w*|dispute|not as (listed|described)|enter my|matengenezo|tatizo|mgogoro)\b/,
    say: (_, lang) => t(lang,
      "If something is wrong with a home you rent:\n\n- At move-in: do not confirm it. Report the problem in the app, and the money we hold stays held while we look into it\n- Later: the landlord repairs the structure, roof, water, drainage and electricity. You look after small repairs inside\n- The landlord must give 24 hours' notice before coming in, except in an emergency\n\nTake photos on the first day. They settle most arguments later.",
      "Kama kuna tatizo kwenye nyumba uliyopanga:\n\n- Siku ya kuhamia: usithibitishe. Ripoti tatizo kwenye app, na pesa tunayoshikilia inabaki wakati tunachunguza\n- Baadaye: mwenye nyumba anatengeneza jengo, paa, maji, mifereji na umeme. Wewe unashughulikia matengenezo madogo ya ndani\n- Mwenye nyumba lazima atoe taarifa ya saa 24 kabla ya kuingia, isipokuwa dharura\n\nPiga picha siku ya kwanza. Zinamaliza ubishi mwingi baadaye."),
    links: (lang) => [BOOKINGS(lang)],
  },
  {
    asked: /\b(bills?|electricity|luku|water|internet|wi-?fi|furnished|unfurnished|furniture|pets?|umeme|maji|samani|fenicha)\b/,
    say: (_, lang) => t(lang,
      "Every home by the month says on its page:\n\n- Which bills are in the rent and which you pay: water, electricity, internet, security and service charge\n- Whether it is furnished, partly furnished or empty\n- The house rules, such as pets and how many may live there\n\nAny estimate shown for a bill is a guide.",
      "Kila nyumba ya kupanga inaonyesha kwenye ukurasa wake:\n\n- Bili zilizo ndani ya kodi na unazolipa mwenyewe: maji, umeme, intaneti, ulinzi na ada ya huduma\n- Kama ina samani, samani kiasi au tupu\n- Kanuni za nyumba, kama wanyama na idadi ya wakaazi\n\nMakadirio ya bili ni mwongozo tu."),
  },
  {
    asked: /\b(how (do|can|should) i pay|pay(ment)? (by|with|method)|mobile money|m-?pesa|card|instal\w*|up ?-?front|in advance|kulipa|nalipa\w*|malipo)\b/,
    say: (_, lang) => t(lang,
      "You pay in two parts:\n\n1. To NoLSAF, by card: the first month's rent and the service fee. You have 48 hours after you and the landlord accept the lease\n2. To the landlord, on move-in day, by bank or mobile money as the lease says: the rest of the rent due up front, and any deposit. Walk through the home first\n\nLater rent goes straight to the landlord, before each month starts.",
      "Unalipa kwa sehemu mbili:\n\n1. Kwa NoLSAF, kwa kadi: kodi ya mwezi wa kwanza na ada ya huduma. Una saa 48 baada ya wewe na mwenye nyumba kukubali mkataba\n2. Kwa mwenye nyumba, siku ya kuhamia, kwa benki au simu kama mkataba unavyosema: kodi iliyobaki ya malipo ya awali, na dhamana kama ipo. Kagua nyumba kwanza\n\nKodi inayofuata unamlipa mwenye nyumba moja kwa moja, kabla ya kila mwezi kuanza."),
  },
  {
    asked: /\b(how much|costs?|fees?|charges?|bei|gharama|ada|ngapi)\b/,
    say: ({ rates }, lang) => t(lang,
      `The landlord sets the rent, and it is shown on each home. Longer leases may have a discount.\n\nNoLSAF's service fee is ${rates.tenantPercent}% of the rent for the lease, never more than ${rates.tenantCapMonths === 0.25 ? "a quarter of one month's rent" : `${rates.tenantCapMonths} months of rent`}. You pay it once.\n\n${example(rates, lang)}`,
      `Mwenye nyumba anaweka kodi, na inaonekana kwenye kila nyumba. Mikataba mirefu inaweza kuwa na punguzo.\n\nAda ya huduma ya NoLSAF ni ${rates.tenantPercent}% ya kodi ya mkataba, na haizidi ${rates.tenantCapMonths === 0.25 ? "robo ya kodi ya mwezi mmoja" : `kodi ya miezi ${rates.tenantCapMonths}`}. Unalipa mara moja.\n\n${example(rates, lang)}`),
  },
  {
    asked: /\b(how long|shortest|minimum|longest|maximum|muda gani|mfupi)\b/,
    say: (_, lang) => t(lang,
      `The shortest lease is ${MIN_TERM} months, and some landlords ask for 6 or 12. The longest is ${LONG_STAY_MAX_TERM_MONTHS} months. For less than ${MIN_TERM} months, book a stay by the night.`,
      `Mkataba mfupi zaidi ni miezi ${MIN_TERM}, na baadhi ya wenye nyumba wanataka 6 au 12. Mrefu zaidi ni miezi ${LONG_STAY_MAX_TERM_MONTHS}. Kwa chini ya miezi ${MIN_TERM}, hifadhi malazi ya usiku.`),
  },
  {
    asked: /\b(how (do|does|can|to)|steps?|process|works?|explain|what (is|are)|tell me|\w*fanyaje|vipi|hatua|nawezaje|ni nini)\b/,
    say: (_, lang) => t(lang,
      `A long stay is a home rented by the month, for ${MIN_TERM} to ${LONG_STAY_MAX_TERM_MONTHS} months, with a proper lease.\n\n1. Choose a home, your lease length and a move-in date up to 60 days ahead\n2. The landlord confirms within 24 hours\n3. Confirm your ID, read the lease and accept it in the app\n4. Pay the first month and the service fee by card. We hold the rent until you move in\n5. On move-in day, walk through the home, pay the landlord the rest and get the keys`,
      `Upangaji wa muda mrefu ni nyumba ya kupanga kwa mwezi, kwa miezi ${MIN_TERM} hadi ${LONG_STAY_MAX_TERM_MONTHS}, yenye mkataba kamili.\n\n1. Chagua nyumba, urefu wa mkataba na tarehe ya kuhamia ndani ya siku 60\n2. Mwenye nyumba anathibitisha ndani ya saa 24\n3. Thibitisha kitambulisho chako, soma mkataba na uukubali kwenye app\n4. Lipa mwezi wa kwanza na ada ya huduma kwa kadi. Tunashikilia kodi mpaka uhamie\n5. Siku ya kuhamia, kagua nyumba, mlipe mwenye nyumba kiasi kilichobaki na upokee funguo`),
  },
];

/** Which question a message asks, or -1. */
export const longStayDetail = (text: string) => DETAILS.findIndex((detail) => detail.asked.test(text));

/* ── homes ────────────────────────────────────────────────────────────── */

type Home = { title: string; slug: string; type: string; where: string; regionName: string | null; district: string | null; ward: string | null; city: string | null; rent: number; bedrooms: number | null; minMonths: number; maxMonths: number; from: string };

/** Every home that takes monthly reservations, one row for each kind of unit let. */
async function homes(): Promise<Home[]> {
  const rows = await prisma.property.findMany({
    where: { status: "APPROVED", ...MONTHLY_ON_SALE_WHERE } as any, take: 300,
    select: { title: true, nrmsBookingKey: true, type: true, regionName: true, district: true, ward: true, city: true, totalBedrooms: true, roomsSpec: true, longStayListing: true },
  });
  return rows.flatMap((row: any) => {
    const terms = rowToTerms(row.longStayListing);
    if (!terms) return [];
    const rooms = roomsSpecEntries(row.roomsSpec);
    return (addonLines(row.longStayListing) ?? [null]).map((line): Home => {
      const room: any = line && rooms.find((entry) => effectiveRoomSelectionCode(entry) === line.roomCode);
      return {
        title: row.title, slug: buildPropertySlug(row.title, row.nrmsBookingKey), type: String(row.type).toUpperCase(),
        where: [row.district || row.city, row.regionName].filter(Boolean).map(placeName).slice(0, 1).join(""),
        regionName: row.regionName, district: row.district, ward: row.ward, city: row.city,
        rent: line?.monthlyRent ?? terms.monthlyRent,
        bedrooms: line ? (room?.unitStyle === "UNIT" ? room.bedrooms?.length ?? null : 1) : row.totalBedrooms ?? null,
        minMonths: terms.minTermMonths, maxMonths: terms.maxTermMonths ?? LONG_STAY_MAX_TERM_MONTHS, from: terms.availableFrom,
      };
    });
  });
}

type Wishes = Pick<StayWords, "place" | "types" | "bedrooms" | "maxPrice"> & { months: number | null };

function listHref({ place, types, bedrooms, maxPrice, months }: Wishes): string {
  const params = new URLSearchParams({ rental: "long-stay" });
  if (place) params.set(place.near ? "q" : "region", place.name);
  if (types.length) params.set("types", types.join(","));
  if (bedrooms) params.set("minBedrooms", String(bedrooms));
  if (maxPrice) params.set("maxPrice", String(maxPrice));
  if (months && months >= MIN_TERM && months <= LONG_STAY_MAX_TERM_MONTHS) params.set("leaseMonths", String(months));
  return `/public/properties?${params}`;
}

function homeLine(home: Home, lang: Lang): string {
  const size = home.bedrooms ? t(lang, `${home.bedrooms} bedroom${home.bedrooms === 1 ? "" : "s"}`, `vyumba ${home.bedrooms}`) : null;
  return `- ${[home.title, home.where, size, `${money(home.rent, "TZS")} ${t(lang, "a month", "kwa mwezi")}`, t(lang, `from ${home.minMonths} months`, `kuanzia miezi ${home.minMonths}`)].filter(Boolean).join(" · ")}`;
}

/** Homes to rent that fit, or the plain truth and the closest there is. */
export async function findMonthlyHomes(wishes: Wishes, lang: Lang): Promise<PlaceAnswer> {
  const { place, types, bedrooms, maxPrice, months } = wishes;
  const at = place ? t(lang, ` in ${place.name}`, ` ${place.name}`) : "";
  if (months && months < MIN_TERM) {
    return {
      text: t(lang, `The shortest lease on NoLSAF is ${MIN_TERM} months. For ${months} ${months === 1 ? "month" : "months"}, book a stay by the night: up to 60 nights at a time.${place ? "" : "\n\nWhere are you going?"}`, `Mkataba mfupi zaidi NoLSAF ni miezi ${MIN_TERM}. Kwa ${months === 1 ? "mwezi 1" : `miezi ${months}`}, hifadhi malazi ya usiku: hadi usiku 60 kwa mara moja.${place ? "" : "\n\nUnakwenda wapi?"}`),
      links: [{ label: t(lang, `Stays${at} by the night`, `Malazi ya usiku${at}`), href: `/public/properties?${new URLSearchParams({ rental: "nightly", ...(place ? { [place.near ? "q" : "region"]: place.name } : {}) })}` }],
      followUps: [t(lang, `Rent for ${MIN_TERM} months${at}`, `Kupanga miezi ${MIN_TERM}${at}`)],
    };
  }

  const all = longStayOpen() ? await homes() : [];
  const here = all.filter((home) => !place || isIn(home, place));
  const fits = (home: Home, by: { size: boolean; price: boolean }) =>
    (!by.size || ((!types.length || types.includes(home.type)) && (!bedrooms || (home.bedrooms ?? 0) >= bedrooms)))
    && (!by.price || !maxPrice || home.rent <= maxPrice)
    && (!months || (home.minMonths <= months && home.maxMonths >= months));
  const cheapest = (list: Home[]) => {
    const seen = new Set<string>();
    return [...list].sort((a, b) => a.rent - b.rent).filter((home) => !seen.has(home.slug) && seen.add(home.slug));
  };

  const wanted = [
    bedrooms ? t(lang, ` with ${bedrooms}${bedrooms === 4 ? " or more" : ""} bedroom${bedrooms === 1 ? "" : "s"}`, ` yenye vyumba ${bedrooms}`) : "",
    maxPrice ? t(lang, ` under ${money(maxPrice, "TZS")}`, ` chini ya ${money(maxPrice, "TZS")}`) : "",
    months ? t(lang, ` for ${months} months`, ` kwa miezi ${months}`) : "",
  ].join("");
  const links = (list: Home[], next: Wishes) => [
    ...list.slice(0, 3).map((home) => ({ label: home.title.length > 34 ? `${home.title.slice(0, 32).trimEnd()}...` : home.title, href: `/public/properties/${encodeURIComponent(home.slug)}` })),
    { label: t(lang, "All homes by the month", "Nyumba zote za kupanga"), href: listHref(next) },
  ];

  const found = cheapest(here.filter((home) => fits(home, { size: true, price: true })));
  if (found.length) {
    const next = !place ? t(lang, "Which area do you want to live in?", "Unataka kuishi eneo gani?") : t(lang, "Open a home to see when it is free, the bills and the full cost.", "Fungua nyumba uone lini iko wazi, bili na gharama kamili.");
    return {
      text: `${t(lang, `NoLSAF has ${found.length} ${found.length === 1 ? "home" : "homes"} to rent by the month${at}${wanted}:`, `NoLSAF ina nyumba ${found.length} za kupanga kwa mwezi${at}${wanted}:`)}\n${found.slice(0, 3).map((home) => homeLine(home, lang)).join("\n")}\n\n${next}`,
      links: links(found, wishes), followUps: [],
    };
  }
  const none = t(lang, `There are no homes to rent by the month${at}${wanted} on NoLSAF right now.`, `Kwa sasa hakuna nyumba za kupanga kwa mwezi${at}${wanted} kwenye NoLSAF.`)
    + (longStayOpen() ? "" : t(lang, " Monthly renting is not open yet.", " Upangaji wa mwezi bado haujafunguliwa."));
  const close: Array<[Home[], string, Wishes]> = [
    [here.filter((home) => fits(home, { size: true, price: false })), t(lang, "At a higher rent:", "Kwa kodi ya juu zaidi:"), { ...wishes, maxPrice: null }],
    [here, t(lang, `Others${at}:`, `Nyingine${at}:`), { ...wishes, types: [], bedrooms: null, maxPrice: null, months: null }],
    [all, t(lang, "In other places:", "Sehemu nyingine:"), { place: null, types: [], bedrooms: null, maxPrice: null, months: null }],
  ];
  for (const [list, title, next] of close) if (list.length) {
    const near = cheapest(list);
    return { text: `${none}\n\n${title}\n${near.slice(0, 3).map((home) => homeLine(home, lang)).join("\n")}`, links: links(near, next), followUps: [] };
  }
  return {
    text: `${none}\n\n${t(lang, `I can explain how it works, find you a stay by the night, or pass your request to our team. ${place ? "" : "Where do you want to live?"}`, `Naweza kukueleza inavyofanya kazi, kukutafutia malazi ya usiku, au kupeleka ombi lako kwa timu yetu. ${place ? "" : "Unataka kuishi wapi?"}`).trim()}`,
    links: [],
    followUps: [t(lang, `Stays in ${place?.name ?? "Dar es Salaam"}`, `Hoteli ${place?.name ?? "Dar es Salaam"}`), t(lang, "Talk to a person", "Nataka kuongea na mtu")],
  };
}

/** "for 6 months", "miezi 6", "a year". */
function months(text: string): number | null {
  const count = /\b(\d{1,2}) ?-?months?\b/.exec(text) ?? /\bmiezi (\d{1,2})\b/.exec(text);
  if (count) return Number(count[1]) || null;
  const years = /\b(\d|a|one|two) ?-?years?\b|\bmwaka( mmoja)?\b|\bmiaka miwili\b/.exec(text);
  if (years) return /two|2|miwili/.test(years[0]) ? 24 : 12;
  return /\b(a|one) month\b|\bmwezi mmoja\b/.test(text) ? 1 : null;
}

/** The answer to a message about renting by the month, or null when it is not one. */
export async function answerForLongStay(
  input: { conversationId: number; messageId: number; message: string; language: string; page: string | null; found: TwigaResolution },
  now: Date = new Date()
): Promise<PlaceAnswer | null> {
  const lang: Lang = input.language === "sw" ? "sw" : "en";
  try {
    const text = plainWords(input.message);
    const { found } = input;
    if (text.length > 300 || (found.confidence === 1 && NEVER_TAKE.has(found.entryId ?? ""))) return null;

    const places: KnownPlace[] = await knownPlaces();
    const words = readStayWords(input.message, places, now);
    const names = subjectOf(text, words);
    const says = names === "monthly" || OWN.test(text);
    if (names && names !== "monthly" && !(names === "stays" && pageSubject(input.page) === "monthly")) return null;
    // Hotels, lodges and guest houses are only sold by the night.
    if (!says && words.types.length && !words.types.some(isLongStayPropertyType)) return null;
    if (!says && found.confidence === 1 && CHAT.has(found.entryId ?? "") && !words.place) return null;

    const term = months(text);
    const adds = Boolean(words.place || words.types.length || words.bedrooms || words.maxPrice || term);
    let detail = detailFor(DETAILS, text);
    if (detail && !says && !carriesOn(text, found, detail === DETAILS[DETAILS.length - 1])) detail = null;
    if (!says && !adds && !detail) return null;

    const earlier = await earlierTalk(input.conversationId, input.messageId, places, now);
    const onMonthly = !earlier.tagged && (earlier.subject ?? pageSubject(input.page)) === "monthly";
    if (!says && !onMonthly) return null;
    // "Cancel my booking" while reading about homes is about that booking.
    if (!says && /\b(my|our) (booking|account|payment|receipt|money)\b/.test(text)) return null;
    if (!says && words.place && ASKS_ABOUT.test(text) && found.entryId?.startsWith("dest-")) return null;

    const rates = await currentLongStayRates(prisma);
    const priceHere = ASKS_PRICE.test(text) && (words.place || words.bedrooms || words.types.length > 0) && !/\b(fee|charge|commission)/.test(text);
    if (detail && !priceHere && !(adds && detail === DETAILS[DETAILS.length - 1])) {
      const closed = longStayOpen() ? "" : `\n\n${t(lang, "Long stays are not open for reservations yet. Ask me for a person and our team will tell you when they are.", "Upangaji wa mwezi bado haujafunguliwa kwa uhifadhi. Omba kuongea na mtu na timu yetu itakujulisha utakapofunguliwa.")}`;
      return {
        text: detail.say({ rates }, lang) + closed,
        links: detail.links?.(lang) ?? (longStayOpen() ? [{ label: t(lang, "Homes by the month", "Nyumba za kupanga"), href: "/public/properties?rental=long-stay" }] : []),
        followUps: [],
      };
    }

    const said = !earlier.tagged && (onMonthly || earlier.subject === "stays") ? earlier.said : [];
    const whole = fillIn(words, said, places, now);
    const past = said.map(plainWords);
    const older = said.map((content) => readStayWords(content, places, now));
    return await findMonthlyHomes({
      place: whole.place, maxPrice: onMonthly ? whole.maxPrice : words.maxPrice,
      types: words.types.length ? words.types : older.find((w) => w.types.length)?.types ?? [],
      bedrooms: words.bedrooms ?? older.find((w) => w.bedrooms)?.bedrooms ?? null,
      months: term ?? past.map(months).find(Boolean) ?? null,
    }, lang);
  } catch (error: any) {
    console.warn("Twiga long stay answer failed:", error?.message || error);
    return null;
  }
}
