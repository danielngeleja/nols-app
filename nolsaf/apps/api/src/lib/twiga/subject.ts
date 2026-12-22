import { prisma } from "@nolsaf/prisma";
import { withoutTokens } from "./placeAnswers";
import { plainWords, readStayWords, type KnownPlace, type StayWords } from "./stayWords";

/*
 * What is this conversation about: a tour, a ride, a group, or a stay?
 *
 * "zanzibar" or "for 6 people" alone does not say. The visitor's own last
 * messages do, and before the first one, the page they are on. Tours, rides and
 * groups all ask here, so one subject cannot take a message from another.
 */

export type Subject = "tours" | "transport" | "group" | "stays";

const TOUR = /\b(tours?|tour packages?|excursions?|day trips?|safaris?|game drives?|trekking|hiking|ziara|utalii)\b/;
const TRANSPORT = /\b(transport(ation)?|transfers? (from|to)|airport transfers?|rides?|taxis?|cabs?|shuttles?|pick(ed|ing)? ?-?up|drop(ped)? ?-?off|car (hire|rental)|(hire|rent) a car|how (do|can) i get (to|from|there|around)|usafiri|teksi|boda|bajaji|kuchukuliwa)\b/;
const GROUP_FIRST = /\b(group (stays?|bookings?|requests?|accommodations?|accomodations?|travel|trips?|transport)|(stay|room|hotel|malazi|hoteli|vyumba)s? (for (a|our|my) (large |big )?group|(ya|za|kwa) (kikundi|kundi)))\b/;
const GROUP = /\b(large group|big group|a group|our group|groups|group of|kikundi|kundi|makundi|weddings?|harusi|conference|retreat|school trip|corporate|delegation)\b/;
/** Halls are event hire, and someone who wants to drive is not looking for a ride. */
const NEITHER = /\b(venues?|halls?|ukumbi|kumbi|become (a )?driver|register|driver (registration|account|sign ?up)|kuwa dereva)\b/;

/** "How much is it?": about whatever is being talked about. */
export const ASKS_PRICE = /\b(how much|prices?|pricing|costs?|fares?|bei|gharama|nauli|(shilingi|pesa) ngapi)\b/;
export const ASKS_HOW = /^(how|can|is|are|why|when|what|je|vipi|naweza|nawezaje)\b/;
export const ASKS_ABOUT = /\b(tell me about|what is|whats|why|things to do)\b/;

/** What a message names by itself, or null when it only adds to what came before. */
export function subjectOf(text: string, words: Pick<StayWords, "noun">): Subject | null {
  if (!NEITHER.test(text)) {
    if (GROUP_FIRST.test(text)) return "group";
    if (TRANSPORT.test(text)) return "transport";
    if (TOUR.test(text)) return "tours";
    if (GROUP.test(text)) return "group";
  }
  return words.noun ? "stays" : null;
}

/** The page's own subject, before anything is said. */
export function pageSubject(page: string | null): Subject | null {
  const path = page ?? "";
  if (/^\/(public\/tour-packages|tourism)/.test(path)) return "tours";
  if (/^\/account\/rides/.test(path)) return "transport";
  if (/^\/(public|account)\/group-stays/.test(path)) return "group";
  return null;
}

export type Talk = {
  /** Null when nothing they said names one, so the page decides. */
  subject: Subject | null;
  /** The visitor's messages since they named it, newest first, without tags. */
  said: string[];
  /** They tagged one stay. */
  tagged: boolean;
};

const CONTEXT_WINDOW_MS = 30 * 60 * 1000;

/** What the visitor was last talking about in this chat. */
export async function earlierTalk(conversationId: number, beforeMessageId: number, places: KnownPlace[], now: Date): Promise<Talk> {
  // @ts-ignore - Prisma Client needs regeneration after schema changes
  const rows = await prisma.chatbotMessage.findMany({
    where: { conversationId, role: "user", id: { lt: beforeMessageId }, createdAt: { gte: new Date(now.getTime() - CONTEXT_WINDOW_MS) } },
    orderBy: { id: "desc" }, take: 8, select: { content: true },
  });
  const said: string[] = [];
  for (const row of rows) {
    const content = String(row.content);
    if (/\]\(property:/.test(content)) return { subject: "stays", said, tagged: true };
    said.push(content.replace(/@\[([^\]]+)\]\([^)]*\)/g, "$1"));
    const subject = subjectOf(plainWords(content), readStayWords(withoutTokens(content), places, now));
    if (subject) return { subject, said, tagged: false };
  }
  return { subject: null, said, tagged: false };
}

/** What was said earlier fills the gaps in the newest message. */
export function fillIn(words: StayWords, said: string[], places: KnownPlace[], now: Date): StayWords {
  const past = said.map((content) => readStayWords(content, places, now));
  return {
    ...words,
    place: words.place ?? past.find((w) => w.place)?.place ?? null,
    guests: words.guests ?? past.find((w) => w.guests)?.guests ?? null,
    maxPrice: words.maxPrice ?? past.find((w) => w.maxPrice)?.maxPrice ?? null,
    stay: words.stay.mentionsDates ? words.stay : past.find((w) => w.stay.checkIn)?.stay ?? words.stay,
  };
}
