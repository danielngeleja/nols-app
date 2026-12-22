import { longStayOpen } from "../longStay/fees";
import type { TwigaEntry } from "./types";
import { PRIORITY } from "./types";

/*
 * NoLSAF itself: what it does, why choose it, mission, vision, values, story.
 *
 * The words are the ones published on /about/who, /about/what and /about/story.
 * Change them there and here together. The reasons to choose NoLSAF are only
 * things the product does, and other companies are never run down.
 */

/** Above "what is NoLSAF?", below anything about a booking or an account. */
const COMPANY = PRIORITY.SERVICE + 5;
const US = "(?:nolsaf|you|your (?:company|platform|app|site|website|service)|this (?:company|platform|app|site|website))";
const rx = (source: string) => new RegExp(`\\b${source}\\b`);

const services = (en: boolean) => {
  const venues = process.env.EVENT_HIRE_REQUESTS_ENABLED === "true";
  return en
    ? `NoLSAF puts your whole trip in Tanzania in one place:\n\n- Stays by the night: hotels, lodges, apartments, villas and homes\n- Homes by the month: 3 to 24 months, with a proper lease${longStayOpen() ? "" : " (not open yet)"}\n- Group stays: owners send offers for your group\n- Event venues: gardens, halls and rooftops${venues ? "" : " (to view, online dates not open yet)"}\n- Tours: from verified operators\n- Transport: a ride to your stay, added when you book\n\nFor businesses, owners list and get paid here, and hotels run their front desk on NRMS.\n\nWhich one do you need?`
    : `NoLSAF inaweka safari yako yote ya Tanzania mahali pamoja:\n\n- Malazi ya usiku: hoteli, lodge, apartment, villa na nyumba\n- Nyumba za kupanga kwa mwezi: miezi 3 hadi 24, kwa mkataba kamili${longStayOpen() ? "" : " (bado haijafunguliwa)"}\n- Malazi ya kikundi: wenye malazi wanatuma ofa kwa kikundi chako\n- Kumbi za matukio: bustani, kumbi na maeneo ya juu ya majengo${venues ? "" : " (kutazama, tarehe mtandaoni bado)"}\n- Ziara: kutoka kwa waendeshaji waliohakikiwa\n- Usafiri: gari hadi unapokaa, unaliongeza unapohifadhi\n\nKwa biashara, wenye malazi wanaorodhesha na kulipwa hapa, na hoteli zinaendesha mapokezi yao kwa NRMS.\n\nUnahitaji ipi?`;
};

/**
 * Why NoLSAF, as facts anyone can check: where the money waits and who looked first.
 * "Verified", "easy payment" and "no surprises" are what every booking site says, so
 * they are not reasons. Each line below is a rule in the code (services/payouts/eligibility.ts,
 * property.reviews.ts, nolsafTrust.ts, longStayAnswers.ts, venueAnswers.ts); change both together.
 */
const whyUs = (en: boolean) => en
  ? `Because your money is safe while you travel. When you book a stay, we hold your payment until you arrive and check in with your booking code.\n\nAnd that care is in everything we do:\n\n- Reviews: only a guest who stayed through NoLSAF can write one\n- Tours: each trip shows a trust score out of 100. We work it out, the operator cannot set it\n- Groups: you do not hunt for rooms. Owners send you offers and you choose\n- Homes by the month${longStayOpen() ? "" : " (not open yet)"}: our partner visits the home first, there is no broker fee, and we hold your first month until you move in\n- Event venues: we hold your deposit, not the owner, and an independent reviewer decides any damage claim\n\nWherever you book, ask one question first: who holds my money until I arrive?`
  : `Kwa sababu pesa yako iko salama unaposafiri. Ukihifadhi malazi, tunashikilia malipo yako hadi ufike na kuingia kwa code yako ya booking.\n\nNa tunajali hivyo katika kila huduma:\n\n- Maoni: ni mgeni aliyekaa kupitia NoLSAF tu anayeweza kuandika\n- Ziara: kila safari ina alama ya uaminifu kati ya 100. Tunaihesabu sisi, mwendeshaji hawezi kuiweka\n- Vikundi: hutafuti vyumba. Wenye malazi wanakutumia ofa na wewe unachagua\n- Nyumba za kupanga kwa mwezi${longStayOpen() ? "" : " (bado haijafunguliwa)"}: mshirika wetu anatembelea nyumba kwanza, hakuna pesa ya dalali, na tunashikilia kodi ya mwezi wa kwanza hadi uhamie\n- Kumbi za matukio: amana yako tunaishikilia sisi, si mwenye ukumbi, na msimamizi huru anaamua madai ya uharibifu\n\nPopote unapohifadhi, uliza swali moja kwanza: nani anashikilia pesa yangu hadi nifike?`;

export const COMPANY_ENTRIES: TwigaEntry[] = [
  {
    id: "company-services",
    audience: "both",
    priority: COMPANY,
    exactOnly: true,
    patterns: [
      rx("(?:what|which) (?:\\w+ ){0,3}services?(?: (?:do|does|can|are) .*)?"),
      rx(`(?:nolsafs?|nolsaf's|your|all|list of|the) (?:\\w+ )?services(?: in general)?`),
      rx("what (?:do|does|can) (?:you|nolsaf) (?:offer|provide|sell)"),
      rx("what (?:do|does) (?:nolsaf|you guys|your company) do"),
      rx("services (?:do you|does nolsaf|of nolsaf|you (?:offer|provide))"),
      rx("(?:huduma (?:zenu|zako|gani|zipi|za nolsaf)|(?:mnatoa|nolsaf inatoa|mnafanya) (?:huduma )?(?:nini|gani|zipi)|nolsaf inafanya nini)"),
    ],
    exclude: [/\b(terms|room services?|service (fee|charge)|customer services?|emergency services?|nrms|cancel\w*)\b/],
    // Read when asked, because what is open changes.
    answer: { get en() { return services(true); }, get sw() { return services(false); } },
    links: [{ label: "What we do", href: "/about/what" }],
  },
  {
    id: "why-nolsaf",
    audience: "both",
    priority: COMPANY,
    exactOnly: true,
    patterns: [
      rx(`why (?:\\w+ ){0,4}(?:choose|use|trust|pick|prefer|go with|book (?:with|on|through|via)) (?:with )?${US}`),
      rx("why nolsaf"),
      rx(`(?:benefits?|advantages?|good) (?:of|about|with|in) (?:using |choosing |booking (?:with|on) )?${US}`),
      rx(`what (?:makes|is|are) (?:${US}|nolsafs?) (?:so )?(?:different|special|unique|better|stand out)`),
      rx("(?:nolsaf|you) (?:\\w+ ){0,3}(?:better than|different from|compared? (?:to|with)|vs|versus)"),
      rx("(?:better than|different from|instead of|compared? (?:to|with)|vs|versus) (?:booking(?:\\.com| com)|airbnb|expedia|agoda|others?|other (?:apps?|sites?|websites?|platforms?|companies))"),
      rx("(?:kwa ?nini|kwanini) (?:\\w+ ){0,4}(?:nolsaf|niwachague|nichague ninyi|nitumie ninyi)"),
      rx("(?:faida|ubora|tofauti) (?:za|ya|wa) (?:\\w+ )?nolsaf"),
    ],
    // Read when asked, because what is open changes.
    answer: { get en() { return whyUs(true); }, get sw() { return whyUs(false); } },
    links: [{ label: "Who we are", href: "/about/who" }],
  },
  {
    id: "company-mission",
    audience: "both",
    priority: COMPANY,
    exactOnly: true,
    patterns: [
      rx(`(?:mission|vision)(?: (?:and|&|or) (?:mission|vision|values?|goals?))*`),
      rx("(?:nolsafs?|nolsaf's|your|company) (?:\\w+ )?(?:goals?|purpose|aims?|objectives?|promise|slogan|motto|plans?|future)"),
      rx("(?:goals?|purpose|aim|objectives?|slogan|motto|future) of nolsaf"),
      rx("why (?:do|does|did|was) (?:nolsaf|you) (?:exist|start|created|founded|begin)"),
      rx("(?:dira|dhamira|dhima|lengo|malengo|kauli mbiu) (?:ya|za|la|yenu|zenu|lenu|yako)"),
    ],
    exclude: [/\b(cancel\w*|refund|payment plans?|my (trip|travel|booking))\b/],
    answer: {
      en: "Our mission: make travel feel connected, calm and reliable, from finding the right stay, to booking transport, to planning what to do next.\n\nOur vision: one travel platform where stays, transport and tourism planning work together in a single journey, at a standard you can trust.\n\nOur promise ties them together: Quality Stay For Every Wallet.\n\nWhy we exist: booking a trip often means one place to find a room, another to find a ride and another to pay. We bring those together.",
      sw: "Dhamira yetu: kufanya safari iwe rahisi, tulivu na ya kuaminika, kuanzia kupata malazi sahihi, kuhifadhi usafiri, hadi kupanga utakachofanya baadaye.\n\nDira yetu: jukwaa moja la safari ambapo malazi, usafiri na mipango ya utalii vinafanya kazi pamoja, kwa kiwango unachoweza kukiamini.\n\nAhadi yetu inaviunganisha: Quality Stay For Every Wallet, malazi bora kwa kila bajeti.\n\nKwa nini tupo: kupanga safari mara nyingi ni mahali pamoja kutafuta chumba, pengine gari na pengine kulipa. Sisi tunaviweka pamoja.",
    },
    links: [{ label: "Our story", href: "/about/story" }],
  },
  {
    id: "company-values",
    audience: "both",
    priority: COMPANY + 1,
    exactOnly: true,
    patterns: [
      rx("(?:core|company|nolsafs?|nolsaf's|your) (?:core )?(?:values|principles|beliefs)"),
      rx("(?:values|principles|beliefs) (?:of|at|does|do) (?:nolsaf|you)"),
      // "What does NoLSAF stand for?" asks about the name, which the brand entry answers.
      rx("what (?:do you stand for|(?:do|does) (?:you|nolsaf) (?:believe in|value))"),
      rx("(?:maadili|misingi|thamani|tunu) (?:ya|za|yenu|zenu)(?: \\w+)?"),
    ],
    exclude: [/\b(mission|vision|dira|dhamira)\b/],
    answer: {
      en: "Our values:\n\n- Trust and verification: accurate listings and clear expectations\n- Budgetary freedom: choices for different budgets, leaving nobody behind\n- Local expertise: built for how travel really works here\n- Support that shows up: help that lets you decide with confidence\n\nOne belief sits behind them all: sleep is therapy. Good rest gives back energy and focus, so finding the right stay should not be stressful.",
      sw: "Maadili yetu:\n\n- Uaminifu na uhakiki: matangazo sahihi na matarajio yaliyo wazi\n- Uhuru wa bajeti: chaguo kwa bajeti tofauti, bila kumwacha mtu nyuma\n- Uzoefu wa hapa: imejengwa kwa hali halisi ya safari za hapa\n- Msaada unaopatikana: msaada unaokuwezesha kuamua kwa uhakika\n\nImani moja iko nyuma ya yote: usingizi ni tiba. Kupumzika vizuri kunarudisha nguvu na umakini, hivyo kupata malazi sahihi kusiwe na usumbufu.",
    },
    links: [{ label: "Who we are", href: "/about/who" }],
  },
  {
    id: "company-story",
    audience: "both",
    priority: COMPANY,
    exactOnly: true,
    patterns: [
      rx("(?:who|when) (?:\\w+ ){0,2}(?:founded|started|created|owns|built|made|runs|founder|ceo|behind)(?: \\w+)? (?:nolsaf|this (?:company|platform|app|site|website))"),
      rx("(?:founders?|co-?founders?|ceo|owners?) (?:of|at) (?:nolsaf|this (?:company|platform|app|site|website))"),
      rx("(?:nolsafs?|nolsaf's|your) (?:founders?|ceo|story|history|background|team)"),
      rx("(?:when|how) (?:was|did) nolsaf (?:founded|started|start|begin|created|come)"),
      rx("(?:nani (?:alianzisha|mmiliki wa|mwanzilishi wa|anamiliki) (?:\\w+ )?nolsaf|(?:mwanzilishi|waanzilishi|mmiliki|historia) (?:wa|ya) nolsaf)"),
    ],
    answer: {
      en: "NoLSAF was founded by Daniel M. Ngeleja, Founder and CEO, with Co-Founder Rashidi Sued Rashidi.\n\nIt began with a simple thought: a stay can change how a person feels. Confusing listings, uncertain transport and unclear costs leave people tired before the trip starts, and booking is not complete when transport is left out. So they set out to build one place where stays, transport, payments and planning work together.",
      sw: "NoLSAF ilianzishwa na Daniel M. Ngeleja, Mwanzilishi na Mkurugenzi Mtendaji, pamoja na Mwanzilishi Mwenza Rashidi Sued Rashidi.\n\nIlianza na wazo rahisi: malazi yanaweza kubadilisha jinsi mtu anavyojisikia. Matangazo yanayochanganya, usafiri usio na uhakika na gharama zisizo wazi vinamchosha mtu kabla ya safari, na kuhifadhi hakujakamilika bila usafiri. Hivyo walianza kujenga mahali pamoja pa malazi, usafiri, malipo na mipango.",
    },
    links: [{ label: "Our story", href: "/about/story" }],
  },
  {
    id: "company-where",
    audience: "both",
    priority: COMPANY,
    exactOnly: true,
    patterns: [
      rx("(?:where|which (?:countries|country|cities|regions|places)) (?:\\w+ ){0,2}(?:nolsaf|you) (?:\\w+ )?(?:operate|work|available|based|located|cover|serve|found)"),
      rx("where (?:is|are) (?:nolsaf|you|your offices?|the nolsaf office)(?: (?:based|located|from))?(?: (?:in tanzania|now|please))?(?=\\s*\\??$)"),
      rx("(?:is|does) nolsaf (?:\\w+ )?(?:in|outside|cover) (?:kenya|uganda|rwanda|tanzania|other countries|africa|abroad)"),
      rx("(?:nolsaf (?:ipo|iko|inapatikana) wapi|mpo wapi|mko wapi|ofisi (?:yenu|zenu|za nolsaf))"),
    ],
    answer: {
      en: "NoLSAF works across Tanzania, mainland and Zanzibar. For now we do not have stays in other countries.\n\nYou can book from anywhere in the world, by card or bank, or with mobile money if you have a Tanzanian line.\n\nIf you need to reach our team or office, ask me for a person.",
      sw: "NoLSAF inafanya kazi Tanzania nzima, bara na Zanzibar. Kwa sasa hatuna malazi nchi nyingine.\n\nUnaweza kuhifadhi ukiwa popote duniani, kwa kadi au benki, au kwa simu kama una laini ya Tanzania.\n\nKama unahitaji kufikia timu au ofisi yetu, omba kuongea na mtu.",
    },
    links: [{ label: "Stays in Tanzania", href: "/public/properties" }],
    followUps: ["Talk to a person"],
  },
  {
    id: "company-work-with-us",
    audience: "both",
    priority: COMPANY,
    exactOnly: true,
    patterns: [
      rx("(?:partner(?:ship)?s?|collaborat\\w*|work|invest\\w*|do business) (?:with|in) (?:nolsaf|you|your (?:company|platform)|us)"),
      rx("(?:partnerships?|investors?|careers?|vacanc(?:y|ies)|internships?|job (?:openings?|opportunit\\w*|vacanc\\w*)|(?:any|get a|looking for a|apply for a) jobs?|are you hiring|sponsorship)"),
      rx("(?:how (?:can|do) i|ways to) (?:earn|make) money (?:with|on|from|through) (?:nolsaf|you)"),
      rx("(?:ushirikiano|kushirikiana|kuwekeza|ajira|nafasi za kazi|kufanya kazi) (?:na|kwa|kwenye|nolsaf|zenu|ninyi)(?: \\w+)?"),
    ],
    // An owner's travel agents have their own answer in NRMS.
    exclude: [/\b(travel agents?|partnership request)\b/],
    answer: {
      en: "Ways to work with NoLSAF:\n\n- Own a hotel, lodge or home: list it and take bookings\n- Run tours: join as a tour operator\n- Have a car: drive guests to their stays\n- Run a hotel: use NRMS for your front desk\n- Want a job: see our careers page\n\nFor investment, partnership or media, ask me for a person and say what you have in mind, so it reaches the right one.",
      sw: "Njia za kufanya kazi na NoLSAF:\n\n- Una hoteli, lodge au nyumba: iorodheshe upokee wageni\n- Unaendesha ziara: jiunge kama mwendeshaji wa ziara\n- Una gari: peleka wageni kwenye malazi yao\n- Unaendesha hoteli: tumia NRMS kwa mapokezi yako\n- Unatafuta ajira: tazama ukurasa wetu wa kazi\n\nKwa uwekezaji, ushirikiano au vyombo vya habari, omba kuongea na mtu na useme unachofikiria, ili ujumbe umfikie anayehusika.",
    },
    links: [{ label: "Careers", href: "/careers" }, { label: "Tour operators", href: "/help/become-agent" }, { label: "Register as an owner", href: "/account/register?role=owner" }],
    followUps: ["Talk to a person"],
  },
];
