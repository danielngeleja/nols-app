/** Who is looking for a home a visitor asked for, and what they found. */
export type HomeStage = "GIVEN" | "LOOKING" | "FOUND" | "NONE";
/** What the visitor asked that a place does not give. */
export type Miss = "kind" | "size" | "budget" | "dates";
export type HomePlace = { title: string; slug: string; km: number; area: string; image: string | null; at: [number, number] | null; price: number | null; currency: string; misses: Miss[] };
const MISSING: Record<Miss, string> = { dates: "not free then", kind: "another kind", size: "other size", budget: "over the budget" };
/** "Fits what they asked", or what does not: "Other size, over the budget". */
export function fitWords(misses: Miss[]): string {
  const text = misses.map((miss) => MISSING[miss]).join(", ");
  return text ? text[0].toUpperCase() + text.slice(1) : "Fits what they asked";
}
export const priceWords = ({ price, currency }: Pick<HomePlace, "price" | "currency">, monthly: boolean) => (price == null ? "" : `${currency === "USD" ? "US$" : "TSh "}${Math.round(price).toLocaleString("en-US")} a ${monthly ? "month" : "night"}`);
/** Our team has linked this place for the visitor since the partner had the request. */
export const wasShared = ({ slug }: HomePlace, messages: Array<{ role: string; content: string; timestamp: string }>, since: string) => messages.some(({ role, content, timestamp }) => role === "agent" && timestamp > since && content.includes(`](property:${slug})`));
/** What a visitor who asked for a home took of what we sent. */
export type HomeBooked = { title: string; at: string };
/** Only a home of ours in a reply answers the request, so a greeting leaves it waiting. */
export const carriesHome = (text: string) => /(?:\]\(property:|\/public\/properties\/)[\w-]+/.test(text);
export type HomeTrip = { name: string; givenAt: string; stage: HomeStage; at: string; said: string | null; places: HomePlace[] };

/** "now" is when the team must act. */
export function inWords({ stage, places }: Pick<HomeTrip, "stage" | "places">): { text: string; tone: "wait" | "now" } {
  if (stage === "FOUND") return { text: places.length ? `Found ${places.length === 1 ? "a place" : `${places.length} places`}. Tell the visitor` : "The place is no longer open", tone: "now" };
  if (stage === "NONE") return { text: "Found nothing there", tone: "now" };
  return { text: stage === "LOOKING" ? "Is looking for it" : "Has it, no answer yet", tone: "wait" };
}

const label = (title: string) => title.replace(/[[\]()\n\r]/g, " ").replace(/\s+/g, " ").trim().slice(0, 120);
/** What the team reads while writing. */
export const placeTag = ({ title }: HomePlace) => `@${label(title)}`;
export function withPlace(reply: string, place: HomePlace, swahili: boolean): string {
  const tag = placeTag(place);
  if (reply.includes(tag)) return reply;
  return reply.trim() ? `${reply.trimEnd()}\n${tag}` : `${swahili ? "Tumekupatia sehemu ya kukaa:" : "We found a place for you:"} ${tag}`;
}
/** What the visitor gets: every tag opens its stay. The longest name goes first, so "Sea View" never cuts "Sea View Two". */
export function withLinks(reply: string, places: HomePlace[]): string {
  return [...places].sort((a, b) => b.title.length - a.title.length).reduce((text, place) => text.split(placeTag(place)).join(`\u0000${place.slug}\u0000`), reply)
    .replace(/\u0000([^\u0000]+)\u0000/g, (_whole, slug: string) => { const place = places.find((one) => one.slug === slug)!; return `@[${label(place.title)}](property:${slug})`; });
}
