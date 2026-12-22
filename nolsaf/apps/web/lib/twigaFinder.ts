/**
 * The words behind Twiga's trip finder. Each tap becomes part of an ordinary
 * message, so the chat reads naturally and the answer comes from the same place
 * as a typed one. twigaTopics.test.ts in apps/api checks that they are understood.
 */
export interface TripPick { where: string | null; when: string | null; who: number | null }

/** Shown until the live list arrives, or when it cannot be read. */
export const USUAL_PLACES = ["Dar es Salaam", "Zanzibar", "Arusha", "Dodoma"];

/** "DAR-ES-SALAAM" as people write it. */
export function placeLabel(name: string): string {
  const spaced = name.replace(/[-_\s]+/g, " ").trim();
  if (spaced !== spaced.toUpperCase()) return spaced;
  return spaced.toLowerCase().replace(/(^|\s)\p{L}/gu, (letter) => letter.toUpperCase()).replace(/\bEs\b/g, "es");
}

/** Dates to tap today, in East Africa Time. Holidays appear when they are near. */
export function whenChoices(now: Date = new Date()): string[] {
  const today = new Date(now.getTime() + 3 * 60 * 60 * 1000);
  const day = (today.getUTCMonth() + 1) * 100 + today.getUTCDate();
  const near = [day >= 1120 && day <= 1226 ? "Christmas" : null, day >= 1201 || day === 101 ? "New Year" : null];
  return ["Tonight", "Tomorrow", "This weekend", ...near.filter((name): name is string => name !== null)];
}

const lower = (when: string) => (/^(Christmas|New Year)$/.test(when) ? `for ${when}` : when.toLowerCase());

export function finderMessage({ where, when, who }: TripPick, thisStay = false): string {
  const people = who ? `for ${who} ${who === 1 ? "person" : "people"}` : null;
  const parts = thisStay ? ["Is this property available"] : [where ? `Stays in ${where}` : "Find me a place to stay"];
  return [...parts, when && lower(when), people].filter(Boolean).join(" ") + (thisStay ? "?" : "");
}

/** The start of a message for someone who wants to write their own dates. */
export function datesDraft(pick: TripPick, thisStay = false): string {
  return `${finderMessage({ ...pick, when: null }, thisStay).replace("?", "")}, from `;
}
