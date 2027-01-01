/** "Find one for me": what a visitor asks our team to find, and how it reads back out of the chat. */
import type { NearAsk } from "./nearPlace";
import { ANY_SIZE, SPOT_NAME } from "./nearPlace";
import { tripNights, type StayTrip } from "./stayTrip";

export type HomeNeed = {
  per: "night" | "month"; kind: "" | "APARTMENT" | "HOUSE" | "HOTEL"; bedrooms: string; furnishing: "" | "FURNISHED" | "SEMI" | "UNFURNISHED";
  from: string; length: number; budget: string; currency: "TZS" | "USD"; note: string;
};
export const LONGEST = { night: 60, month: 24 } as const, NOTE_MAX = 500;
/** The place as we say it: a touched point has no name of its own. */
export const placeName = ({ place }: NearAsk) => (place.name === SPOT_NAME ? "A spot on the map" : place.name);

/** The form opens on what they already told us. */
export function needFrom(ask: NearAsk, trip: StayTrip): HomeNeed {
  const dated = ask.per === "night" && trip.checkIn && trip.checkOut;
  return { per: ask.per, kind: "", bedrooms: ask.size, furnishing: "", from: dated ? trip.checkIn : "", length: dated ? Math.min(LONGEST.night, Math.max(1, tripNights(trip.checkIn, trip.checkOut))) : ask.per === "month" ? 6 : 3, budget: "", currency: "TZS", note: "" };
}
export function needBody(ask: NearAsk, need: HomeNeed, language: string) {
  const [lng, lat] = ask.place.at, month = need.per === "month";
  return {
    place: placeName(ask), area: ask.place.area || null, lat, lng, per: need.per, kind: need.kind || null, bedrooms: need.bedrooms === ANY_SIZE ? null : need.bedrooms,
    furnishing: month && need.furnishing ? need.furnishing : null, from: need.from || null, length: need.length,
    budget: Number(need.budget) || null, currency: need.currency, note: need.note.trim() || null, language,
  };
}

/** The chat in the corner, asked to open. */
export const OPEN_TWIGA = "nolsaf:twiga-open";
export const openTwiga = () => window.dispatchEvent(new Event(OPEN_TWIGA));

/** This browser has a request that waits for an account, so it is sent whichever way they sign in. */
const HELD = "nolsaf:home-held";
export const homeIsHeld = () => { try { return localStorage.getItem(HELD) === "1"; } catch { return false; } };
export const holdHome = (held: boolean) => { try { if (held) localStorage.setItem(HELD, "1"); else localStorage.removeItem(HELD); } catch { /* A private window: the way back in the link still sends it. */ } };
/** Still on the way to an account: nothing is sent before they have finished. */
export const isJoining = (path: string | null | undefined) => /^\/(login|account\/(login|register|onboard))(\/|$)/.test(path ?? "");
/** The way to an account and back to this page, where the chat sends what it kept. */
export function joinHref(way: "register" | "login", path: string, search: string): string {
  const query = new URLSearchParams(search);
  query.set("twiga", "handoff");
  return `${way === "register" ? "/account/register" : "/login"}?next=${encodeURIComponent(`${path}?${query}`)}`;
}

const TITLE = "Find a home for me";
export type HomeAsk = { facts: Array<{ name: string; value: string }>; map: string | null; /** Longitude first. */ at: [number, number] | null };
/** The request inside a chat message, or null for any other message. The server writes these lines. */
export function readHomeRequest(text: string | null | undefined): HomeAsk | null {
  const [first, ...lines] = String(text ?? "").split("\n");
  if (first !== TITLE) return null;
  const facts = lines.flatMap((line) => { const at = line.indexOf(": "); return at > 0 ? [{ name: line.slice(0, at), value: line.slice(at + 2) }] : []; });
  if (!facts.some(({ name }) => name === "Near")) return null;
  const point = facts.find(({ name }) => name === "Point")?.value.match(/^(-?\d{1,2}\.\d{1,6}), (\d{1,3}\.\d{1,6})$/);
  return { facts: facts.filter(({ name }) => name !== "Point"), map: point ? `https://www.google.com/maps/search/?api=1&query=${point[1]},${point[2]}` : null, at: point ? [Number(point[2]), Number(point[1])] : null };
}
/** One line for a list: "2 bedrooms, Mbagala, Dar es Salaam, 6 months". */
export function homeRequestLine({ facts }: HomeAsk): string {
  const of = (name: string) => facts.find((fact) => fact.name === name)?.value;
  const rooms = of("Bedrooms"), kind = of("Kind");
  return [[kind, rooms && `${rooms} bedroom${rooms === "1" ? "" : "s"}`].filter(Boolean).join(", "), of("Near"), of("Stay")?.split(",")[0]].filter(Boolean).join(" · ");
}
