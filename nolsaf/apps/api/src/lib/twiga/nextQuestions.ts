import { prisma } from "@nolsaf/prisma";
import { ask } from "./index";
import { bigEventDetail } from "./bigEventAnswers";
import { venueDetail } from "./venueAnswers";
import { longStayDetail } from "./longStayAnswers";
import { withoutTokens, type Lang } from "./placeAnswers";
import { knownPlaces } from "./staySearch";
import { pageSubject, subjectOf, type Subject } from "./subject";
import { plainWords, readStayWords, type KnownPlace } from "./stayWords";

/*
 * What to suggest next.
 *
 * Each subject is a journey: the questions people ask, in the order they need
 * them. After an answer Twiga suggests the ones that follow it, and leaves out
 * whatever this visitor has already asked, in any words. A suggestion passed
 * over once goes to the back; passed over twice, it is not made again. When a
 * journey runs out it leads to a neighbouring one, then stops.
 */

type Journey = Subject | "account" | "company" | "owner";
/** English and Kiswahili. {place} is the place being talked about. */
type Step = [en: string, sw: string];

const STAYS_IN: Step = ["Stays in {place}", "Hoteli {place}"];
const TOURS_IN: Step = ["Tours in {place}", "Ziara {place}"];
const RIDE_IN: Step = ["Airport pickup in {place}", "Usafiri {place}"];
const PAY: Step = ["What payment methods do you accept?", "Nakubali malipo gani?"];
const CANCEL: Step = ["How do I cancel my booking?", "Nawezaje kughairi booking yangu?"];
const CODE: Step = ["Where is my booking code?", "Code yangu ya booking iko wapi?"];
const BEST_TIME: Step = ["What is the best time to visit?", "Hali ya hewa ikoje?"];

export const JOURNEYS: Record<Journey, Step[]> = {
  stays: [STAYS_IN, ["How do I book a property?", "Nawezaje kuhifadhi malazi?"], PAY, ["What time is check in?", "Check in ni saa ngapi?"], CANCEL, ["Is NoLSAF safe?", "Je NoLSAF ni salama?"], CODE, TOURS_IN, RIDE_IN],
  monthly: [
    ["Homes by the month in {place}", "Nyumba za kupanga {place}"], ["How do long stays work?", "Upangaji wa mwezi unafanyaje?"], ["What does a long stay cost?", "Gharama za kupanga kwa mwezi"],
    ["What do I need to rent by the month?", "Nahitaji nini kupanga kwa mwezi?"], ["Is a long stay safe?", "Kupanga kwa mwezi ni salama?"], ["What is the deposit for a long stay?", "Dhamana ya kupanga kwa mwezi"],
    ["Are bills included in a long stay?", "Umeme na maji kwenye nyumba za kupanga"], ["How do I pay for a long stay?", "Nalipaje kupanga kwa mwezi?"], ["What if I cancel a long stay?", "Nikighairi kupanga kwa mwezi, kughairi kukoje?"],
    ["How do I renew a long stay?", "Kuongeza muda wa kupanga kwa mwezi"], STAYS_IN,
  ],
  events: [
    ["Event venues in {place}", "Ukumbi {place}"], ["How does event hire work?", "Kukodi ukumbi kunafanyaje?"], ["What does hiring a venue cost?", "Gharama za kukodi ukumbi"],
    ["How many hours is a venue package?", "Ukumbi ni kwa saa ngapi?"], ["Is the venue deposit refundable?", "Dhamana ya ukumbi inarudi?"], ["Can I bring my own caterer to the venue?", "Naweza kuleta chakula ukumbini, ukumbi unaruhusu?"],
    ["How do I pay for a venue?", "Malipo ya ukumbi"], ["What if I cancel an event venue?", "Naweza kughairi ukumbi?"], ["Can I hire a venue for several days?", "Kukodi ukumbi siku kadhaa"],
    ["Is hiring a venue safe?", "Kukodi ukumbi ni salama?"], ["Group stay in {place}", "Malazi ya kikundi {place}"],
  ],
  bigEvents: [
    ["Which events are coming?", "Matukio gani yanakuja?"], ["Which nights should I book for the event?", "Nihifadhi usiku gani kwa tukio?"], ["Where do I get event tickets?", "Tiketi za tukio napata wapi?"],
    STAYS_IN, PAY, CANCEL, RIDE_IN, ["Group stay in {place}", "Malazi ya kikundi {place}"], TOURS_IN,
  ],
  tours: [TOURS_IN, ["How do I book a tour?", "Nawezaje kuhifadhi ziara?"], BEST_TIME, PAY, CANCEL, ["Do I need a visa?", "Nahitaji visa?"], STAYS_IN, RIDE_IN],
  transport: [RIDE_IN, ["How do I book a ride?", "Nawezaje kuhifadhi usafiri?"], PAY, STAYS_IN, TOURS_IN],
  group: [["Group stay in {place}", "Malazi ya kikundi {place}"], ["How much is a group stay?", "Bei ya malazi ya kikundi"], PAY, ["Event venues in {place}", "Ukumbi {place}"], RIDE_IN, TOURS_IN],
  company: [
    ["Why should I choose NoLSAF?", "Kwa nini nichague NoLSAF?"], ["What services does NoLSAF offer?", "NoLSAF inatoa huduma gani?"], ["What are NoLSAF's mission and vision?", "Dira na dhamira ya NoLSAF"], ["What are NoLSAF's values?", "Maadili ya NoLSAF"],
    ["Is NoLSAF safe?", "Je NoLSAF ni salama?"], ["Who founded NoLSAF?", "Nani alianzisha NoLSAF?"], ["Where does NoLSAF operate?", "NoLSAF inapatikana wapi?"], ["How can I work with NoLSAF?", "Ushirikiano na NoLSAF"], STAYS_IN,
  ],
  account: [CODE, ["How do I sign in?", "Naingiaje kwenye akaunti?"], CANCEL, PAY],
  owner: [
    ["How do I add a property?", "Naongezaje mali?"], ["Why is my property still pending?", "Kwa nini mali yangu haijaidhinishwa?"], ["How do I check in a guest?", "Nampokeaje mgeni?"], ["When do I get paid?", "Nalipwa lini?"],
    ["What is NRMS?", "NRMS ni nini?"], ["How much does NRMS cost?", "NRMS inagharimu kiasi gani?"], ["Can NRMS connect to Booking.com?", "NRMS inaunganishwa na Booking.com?"], ["How do I add staff in NRMS?", "Naongezaje wafanyakazi kwenye NRMS?"],
    ["How do I rent my home by the month?", "Kupangisha nyumba kwa mwezi"], ["When am I paid for a long stay?", "Malipo ya kupangisha kwa mwezi"], ["How do I add event hire?", "Kukodisha ukumbi"], ["When am I paid for an event?", "Malipo ya ukumbi"],
    ["How do I secure my account?", "Nalindaje akaunti yangu?"],
  ],
};
const PLACES = ["Dar es Salaam", "Zanzibar", "Arusha", "Dodoma"];

const OF_ENTRY: Record<string, Journey> = {
  tours: "tours", safari: "tours", transport: "transport", "group-stay": "group", "long-stay": "monthly", "event-hire": "events", "event-stays": "bigEvents",
  "about-nolsaf": "company", "who-is-twiga": "company", "company-services": "company", "why-nolsaf": "company", "company-mission": "company", "company-values": "company", "company-story": "company", "company-where": "company", "company-work-with-us": "company",
  "booking-code": "account", "how-to-sign-in": "account", "account-login": "account", "forgot-password": "account", "booked-without-account": "account", "booking-status": "account",
};
/** After these a list of other topics would be out of place. */
const NOTHING_NEXT = new Set(["emergency", "private-access", "human-handoff", "goodbye", "payment-failed", "code-missing", "delete-account", "contact-support"]);
const PERSON = /\b(talk to a person|kuongea na mtu)\b/;
const SHOW = 3;

/** What a message asks for, the same however it is worded. */
function keyOf(message: string, journey: Journey | null, audience: "customer" | "owner", places: KnownPlace[], now: Date): string {
  const text = plainWords(message);
  if (audience === "customer") {
    const words = readStayWords(message, places, now);
    const subject = subjectOf(text, words) ?? (journey === "account" || journey === "company" || journey === "owner" ? null : journey);
    const detail = subject === "monthly" ? longStayDetail(text) : subject === "events" ? venueDetail(text) : subject === "bigEvents" ? bigEventDetail(text) : -1;
    if (detail >= 0 && !words.place) return `${subject}:${detail}`;
    if (words.place) return `${subject ?? "stays"}:${words.place.name}`;
  }
  const found = ask(message, { audience });
  return found.confidence === 1 && found.entryId && found.entryId !== "too-short" ? found.entryId : `says:${text}`;
}

export async function nextQuestions(input: {
  conversationId: number; messageId: number; message: string; language: string; audience: "customer" | "owner"; page: string | null;
  /** The subject that answered, or null when it came from the registry. */
  subject: Subject | null; entryId: string | null;
  /** What the answer itself suggests: often the replies to a question it asks. */
  own: string[];
  /** Suggestions already on screen in this chat. */
  shown: string[];
  /** Twiga was not sure, so a person comes first. */
  unsure: boolean;
}, now: Date = new Date()): Promise<string[]> {
  const lang: Lang = input.language === "sw" ? "sw" : "en";
  const person = input.own.find((chip) => PERSON.test(plainWords(chip)));
  try {
    const { audience } = input;
    const places = await knownPlaces();
    // @ts-ignore - Prisma Client needs regeneration after schema changes
    const rows = await prisma.chatbotMessage.findMany({
      where: { conversationId: input.conversationId, role: "user", id: { lt: input.messageId }, createdAt: { gte: new Date(now.getTime() - 24 * 60 * 60 * 1000) } },
      orderBy: { id: "desc" }, take: 20, select: { content: true },
    });

    // Oldest first, so each message is read in the subject it was sent in.
    const asked = new Set<string>();
    let talk: Journey | null = pageSubject(input.page) ?? (/^\/about\b/.test(input.page ?? "") ? "company" : null), place: string | null = null;
    const read = (message: string) => {
      const words = readStayWords(message, places, now);
      if (audience === "customer") talk = subjectOf(plainWords(message), words) ?? talk;
      place = words.place?.name ?? place;
      const key = keyOf(message, talk, audience, places, now);
      asked.add(key);
      return key;
    };
    for (const row of [...rows].reverse()) read(withoutTokens(String(row.content)));
    const current = read(input.message);

    const journey: Journey | null = NOTHING_NEXT.has(input.entryId ?? "") ? null
      : audience === "owner" ? (OF_ENTRY[input.entryId ?? ""] === "company" ? "company" : "owner") : input.subject ?? OF_ENTRY[input.entryId ?? ""] ?? talk ?? "stays";
    const times = (texts: string[]) => input.shown.filter((chip) => texts.includes(chip)).length;

    type Option = { text: string; key: string; seen: number };
    const options: Option[] = [];
    const add = (text: string, key: string, seen: number) => {
      if (!asked.has(key) && seen < 2 && !options.some((option) => option.key === key)) options.push({ text, key, seen });
    };
    for (const chip of input.own) if (chip !== person) {
      const key = keyOf(chip, journey, audience, places, now);
      // "50 guests" answers the question Twiga just asked, so it stays however often it was seen.
      add(chip, key, key.startsWith("says:") ? 0 : times([chip]));
    }
    const replies = options.filter((option) => option.key.startsWith("says:"));
    if (journey && replies.length < SHOW) {
      const steps = JOURNEYS[journey].map(([en, sw]) => {
        const here = (name: string) => [en, sw].map((text) => text.replace("{place}", name));
        const keyIn = (name: string) => keyOf(here(name)[0], journey, audience, places, now);
        const name = !en.includes("{place}") ? "" : place ?? PLACES.find((entry) => !asked.has(keyIn(entry)) && times(here(entry)) === 0) ?? PLACES[0];
        const texts = here(name);
        return { text: texts[lang === "sw" ? 1 : 0], key: keyIn(name), seen: times(texts) };
      });
      const at = steps.findIndex((step) => step.key === current);
      for (const step of [...steps.slice(at + 1), ...steps.slice(0, at + 1)]) add(step.text, step.key, step.seen);
    }
    const next = options.sort((a, b) => a.seen - b.seen).slice(0, Math.max(SHOW, Math.min(replies.length, 4))).map((option) => option.text);
    return !person ? next : input.unsure ? [person, ...next] : [...next.slice(0, SHOW), person];
  } catch (error: any) {
    console.warn("Twiga next questions failed:", error?.message || error);
    return input.own.slice(0, 4);
  }
}
