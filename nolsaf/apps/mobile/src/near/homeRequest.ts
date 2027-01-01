import AsyncStorage from "@react-native-async-storage/async-storage";

import { apiRequest, type ApiError } from "../lib/apiClient";
import { ANY_SIZE, bedrooms, type NearAsk, type NearDates, placeName } from "./nearPlace";

/** "Find one for me": what is asked, how it is sent, and how the answer is read back out of the person's own chat. */
export type HomeKind = "" | "APARTMENT" | "HOUSE" | "HOTEL";
export type HomeNeed = {
  per: "night" | "month"; kind: HomeKind; bedrooms: string; furnishing: "" | "FURNISHED" | "SEMI" | "UNFURNISHED";
  from: string; length: number; budget: string; currency: "TZS" | "USD"; note: string;
};
export const LONGEST = { night: 60, month: 24 } as const, NOTE_MAX = 500;

/** The form opens on what they already told us. */
export function needFrom(ask: NearAsk, dates: NearDates): HomeNeed {
  const dated = ask.per === "night" && dates, nights = dated ? Math.round((Date.parse(dated.checkOut) - Date.parse(dated.checkIn)) / 86_400_000) : 0;
  return { per: ask.per, kind: "", bedrooms: ask.size, furnishing: "", from: dated ? dated.checkIn : "", length: dated ? Math.min(LONGEST.night, Math.max(1, nights)) : ask.per === "month" ? 6 : 3, budget: "", currency: "TZS", note: "" };
}
export type HomeBody = ReturnType<typeof needBody>;
export function needBody({ place }: NearAsk, need: HomeNeed) {
  const [lng, lat] = place.at;
  return {
    place: placeName(place), area: place.area || null, lat, lng, per: need.per, kind: need.kind || null, bedrooms: need.bedrooms === ANY_SIZE ? null : need.bedrooms,
    furnishing: need.per === "month" && need.furnishing ? need.furnishing : null, from: need.from || null, length: need.length,
    budget: Number(need.budget) || null, currency: need.currency, note: need.note.trim() || null, language: "en"
  };
}
/** "An unfurnished house with 2 bedrooms": what they are asking for, said back. */
export function homeWords({ kind, bedrooms: size, furnishing, per }: Pick<HomeNeed, "kind" | "bedrooms" | "furnishing" | "per">): string {
  const words = [per === "month" && furnishing && { FURNISHED: "furnished", SEMI: "semi-furnished", UNFURNISHED: "unfurnished" }[furnishing], kind ? { APARTMENT: "apartment", HOUSE: "house", HOTEL: "hotel room" }[kind] : per === "month" ? "home" : "place to stay", size && `with ${bedrooms(size)}`].filter(Boolean).join(" ");
  return `${/^[au]/.test(words) ? "An" : "A"} ${words}`;
}

export const sendHome = (body: HomeBody, token: string) => apiRequest<{ success: boolean }>("/api/chatbot/find-home", { method: "POST", token, body, timeoutMs: 20_000 });

/** Without an account the request stays on this phone: our team must know who to answer. */
const HELD = "nolsaf.near.held", HELD_FOR = 3 * 86_400_000;
export const holdHome = (body: HomeBody) => AsyncStorage.setItem(HELD, JSON.stringify({ body, at: Date.now() }));
/** Sends what was kept, once they are signed in. True when something was sent. Kept for the next time when the line fails. */
export async function sendHeldHome(token: string, today: string): Promise<boolean> {
  let kept: { body: HomeBody; at: number } | null = null;
  try { kept = JSON.parse((await AsyncStorage.getItem(HELD)) || "null"); } catch { /* Nothing readable is kept. */ }
  if (!kept) return false;
  if (!kept.body?.place || !(Date.now() - kept.at < HELD_FOR)) { await AsyncStorage.removeItem(HELD); return false; }
  const { body } = kept;
  try {
    await sendHome({ ...body, from: body.from && body.from >= today ? body.from : null }, token);
    await AsyncStorage.removeItem(HELD);
    return true;
  } catch (error) {
    // Refused for what it says: asking again would not help.
    if ((error as ApiError)?.status === 400) await AsyncStorage.removeItem(HELD);
    return false;
  }
}

export type ChatMessage = { id: number; role: string; content: string; timestamp: string };
export type HomeChat = { status: string; messages: ChatMessage[] };
export async function fetchHomeChat(userId: number, token: string): Promise<HomeChat> {
  const answer = await apiRequest<{ conversation?: { status?: string }; messages?: ChatMessage[] }>(`/api/chatbot/conversations/user_${userId}`, { token, timeoutMs: 15_000 });
  return { status: answer.conversation?.status ?? "BOT", messages: answer.messages ?? [] };
}
/** What came since `after`. Our team sees that it was read. */
export const fetchHomeNews = (after: number, token: string) => apiRequest<{ status?: string; messages?: ChatMessage[] }>(`/api/chatbot/updates?after=${after}&seen=1`, { token, timeoutMs: 15_000 });
export const sayToTeam = (message: string, token: string) => apiRequest("/api/chatbot/message", { method: "POST", token, body: { message, language: "en", page: "/public/properties" }, timeoutMs: 30_000 });
export const stopLooking = (token: string) => apiRequest("/api/chatbot/cancel-handoff", { method: "POST", token, body: {}, timeoutMs: 15_000 });

const TITLE = "Find a home for me";
export type HomeAsk = { near: string; facts: Array<{ name: string; value: string }>; need: HomeNeed };
/** The request inside a chat message, or null for any other message. The server writes these lines. */
export function readHome(text: string): HomeAsk | null {
  const [first, ...lines] = text.split("\n");
  if (first !== TITLE) return null;
  const facts = lines.flatMap((line) => { const at = line.indexOf(": "); return at > 0 ? [{ name: line.slice(0, at), value: line.slice(at + 2) }] : []; });
  const of = (name: string) => facts.find((fact) => fact.name === name)?.value ?? "", near = of("Near");
  if (!near) return null;
  const kind = of("Kind"), furniture = of("Furniture"), stay = of("Stay");
  return {
    near, facts: facts.filter(({ name }) => name !== "Near" && name !== "Point"),
    need: {
      per: /month/.test(stay) ? "month" : "night", kind: kind.startsWith("Apartment") ? "APARTMENT" : kind.startsWith("House") ? "HOUSE" : kind.startsWith("Hotel") ? "HOTEL" : "",
      bedrooms: of("Bedrooms").slice(0, 1), furnishing: furniture.startsWith("Semi") ? "SEMI" : furniture.startsWith("Unf") ? "UNFURNISHED" : furniture ? "FURNISHED" : "",
      from: "", length: parseInt(stay, 10) || 1, budget: "", currency: "TZS", note: ""
    }
  };
}

const LINK = /@\[([^\]\n]{1,120})\]\((property|region):([^)\s]{1,200})\)/g;
export type SentPlace = { slug: string; title: string };
/** The places linked in a reply. */
export const placesIn = (text: string): SentPlace[] => [...text.matchAll(LINK)].flatMap(([, title, kind, slug]) => (kind === "property" ? [{ title, slug }] : []));
/** The reply as people read it. */
export const plainWords = (text: string) => text.replace(LINK, "$1").replace(/\*\*(.+?)\*\*/g, "$1").trim();

export type HomeStage = "LOOKING" | "ANSWERED" | "FOUND" | "ENDED";
export type HomeWay = { ask: HomeAsk; sentAt: string; stage: HomeStage; places: SentPlace[]; talk: Array<ChatMessage & { who: "you" | "team" | "twiga" }> };
/** The last request in the chat, and everything that came of it. */
export function homeWay({ status, messages }: HomeChat): HomeWay | null {
  let at = -1, ask: HomeAsk | null = null;
  messages.forEach((message, i) => { const read = message.role === "user" ? readHome(message.content) : null; if (read) { at = i; ask = read; } });
  if (!ask) return null;
  const after = messages.slice(at + 1), team = after.filter(({ role }) => role === "agent");
  const places = [...new Map(team.flatMap(({ content }) => placesIn(content)).map((place) => [place.slug, place])).values()];
  // Twiga's first words only say that it was sent, which the page already shows.
  const talk = after.filter(({ role }, i) => role !== "assistant" || i > 0).map((message) => ({ ...message, who: message.role === "user" ? "you" as const : message.role === "agent" ? "team" as const : "twiga" as const }));
  const withTeam = status === "AWAITING_AGENT" || status === "AGENT_ACTIVE";
  return { ask, sentAt: messages[at].timestamp, places, talk, stage: places.length ? "FOUND" : team.length ? "ANSWERED" : withTeam ? "LOOKING" : "ENDED" };
}
