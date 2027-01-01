/** Homes visitors asked NoLSAF to find, as the partner who looks for them sees them. */
import type { HomeAsk } from "./homeRequest";
import type { HomePlace, HomeStage } from "./homeSearch";

export type PartnerHome = { ref: string; text: string; monthly: boolean; givenAt: string; note: string | null; stage: HomeStage; at: string; said: string | null; ended: boolean; /** When NoLSAF sent it on to the visitor. */ sharedAt: string | null; /** When the visitor booked the place they found. */ bookedAt: string | null; /** When we should hear from the partner. Null once they answered. */ replyBy: string | null; /** The known place nearest to the point. */ close: { name: string; area: string; km: number } | null };
export type OwnPlace = HomePlace & { ref: string; offered: boolean };
export type OpenHome = PartnerHome & { near: OwnPlace[] };
export const MAX_OFFERED = 3;

/** Still for the partner to answer. */
export const waits = ({ stage, ended }: Pick<PartnerHome, "stage" | "ended">) => !ended && (stage === "GIVEN" || stage === "LOOKING");
export const factOf = (ask: HomeAsk, name: string) => ask.facts.find((fact) => fact.name === name)?.value ?? "";
/** "Apartment, 2 bedrooms, 4 months from 2 February 2027". The place itself stands above it. */
export function needLine(ask: HomeAsk): string {
  const rooms = factOf(ask, "Bedrooms");
  return [factOf(ask, "Kind"), rooms && `${rooms} bedroom${rooms === "1" ? "" : "s"}`, factOf(ask, "Stay")].filter(Boolean).join(", ");
}
const SPOT = "A spot on the map", DAY = 86_400_000;
/** Where to look. A point touched on the map has no name, so the place everybody knows beside it is said. */
export function whereWords(ask: HomeAsk, close: PartnerHome["close"]): { name: string; around: string } {
  const [name, ...around] = factOf(ask, "Near").split(", ");
  if (name !== SPOT) return { name, around: around.join(", ") };
  if (!close) return { name, around: around.join(", ") || "Open it to see the map" };
  return { name: close.km < 1 ? `Close to ${close.name}` : `${close.km} km from ${close.name}`, around: close.area };
}
/** "29 Jan 2027" and "in 28 days". Null while the visitor has not decided. */
export function arrival(ask: HomeAsk, now = Date.now()): { day: string; away: string } | null {
  const at = Date.parse(`${/ from (\d.*)$/.exec(factOf(ask, "Stay"))?.[1] ?? ""} UTC`);
  if (!Number.isFinite(at)) return null;
  const days = Math.round((at - Math.floor((now + 3 * 3_600_000) / DAY) * DAY) / DAY);
  return { day: new Date(at).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }), away: days > 1 ? `in ${days} days` : days === 1 ? "tomorrow" : days === 0 ? "today" : "has passed" };
}
/** "3 nights", without the day it starts. */
export const lengthOf = (ask: HomeAsk) => factOf(ask, "Stay").split(/ from |, /)[0];
/** Time to answer: what is left in words, and how much of it is used. */
export function timeLeft({ replyBy, at }: Pick<PartnerHome, "replyBy" | "at">, now = Date.now()): { by: string; left: string; used: number; state: "calm" | "soon" | "late" } | null {
  if (!replyBy) return null;
  const end = Date.parse(replyBy), ms = end - now, hours = Math.floor(Math.abs(ms) / 3_600_000), days = Math.floor(hours / 24), much = hours < 1 ? "under an hour" : hours < 48 ? `${hours} hour${hours === 1 ? "" : "s"}` : `${days} days`;
  const by = new Date(end).toLocaleString("en-GB", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Africa/Dar_es_Salaam" });
  return { by, left: ms > 0 ? `${much[0].toUpperCase()}${much.slice(1)} left` : `Late by ${much}`, used: Math.min(1, Math.max(0.04, (now - Date.parse(at)) / Math.max(1, end - Date.parse(at)))), state: ms <= 0 ? "late" : ms < 6 * 3_600_000 ? "soon" : "calm" };
}
export function stageWords({ stage, ended, sharedAt, bookedAt }: Pick<PartnerHome, "stage" | "ended"> & { sharedAt?: string | null; bookedAt?: string | null }): string {
  if (bookedAt) return "They booked it";
  if (sharedAt) return "Visitor has it";
  if (ended) return stage === "FOUND" ? "Ended, you found one" : "Ended";
  return { GIVEN: "New for you", LOOKING: "You are looking", FOUND: "Sent to NoLSAF", NONE: "Nothing found" }[stage];
}
