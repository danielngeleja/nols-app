import { darDay, isStayDay } from "./longStayDates";
import type { StayDocumentType } from "./longStayIdentityApi";

export const CARD_COUNTRIES = ["TZ", "KE", "UG", "RW", "BI"];

/** The same formats as the API, so a wrong number is caught before any photo is sent. */
const CARD_NUMBERS: Record<string, { shape: RegExp; words: string }> = {
  TZ: { shape: /^\d{20}$/, words: "A NIDA number has 20 digits" },
  KE: { shape: /^\d{7,9}$/, words: "A Kenyan ID number has 7 to 9 digits" },
  UG: { shape: /^C[MF][A-Z0-9]{12}$/, words: "A Ugandan NIN starts with CM or CF and has 14 characters" },
  RW: { shape: /^\d{16}$/, words: "A Rwandan ID number has 16 digits" },
  BI: { shape: /^[A-Z0-9]{6,20}$/, words: "Write the number as it is on the card" }
};

export type IdentityDraft = {
  idType: StayDocumentType; country: string; nationality: string; number: string; name: string; born: string; expires: string;
};

export const cleanNumber = (value: string) => value.trim().toUpperCase().replace(/[\s-]/g, "");
export const cleanName = (value: string) => value.trim().replace(/\s+/g, " ");

export function numberRule(idType: StayDocumentType, country: string): { shape: RegExp; words: string } {
  if (idType === "NATIONAL_ID") return CARD_NUMBERS[country] ?? { shape: /^$/, words: "Choose the country of the card" };
  return idType === "PASSPORT"
    ? { shape: /^(?=.*\d)[A-Z0-9]{6,9}$/, words: "A passport number has 6 to 9 letters and digits" }
    : { shape: /^(?=.*\d)[A-Z0-9]{6,20}$/, words: "Write the number as it is on the permit" };
}

export function ageOn(born: string, today: string) {
  return Number(today.slice(0, 4)) - Number(born.slice(0, 4)) - (today.slice(5) < born.slice(5) ? 1 : 0);
}

/** What is wrong with each part. An empty object means the details are ready. */
export function identityProblems(draft: IdentityDraft, now = new Date()): Partial<Record<keyof IdentityDraft, string>> {
  const found: Partial<Record<keyof IdentityDraft, string>> = {};
  const today = darDay(now);
  if (draft.idType !== "RES_PERMIT" && !/^[A-Z]{2}$/.test(draft.country)) found.country = "Choose the country that gave it";
  if (draft.idType !== "NATIONAL_ID" && !/^[A-Z]{2}$/.test(draft.nationality)) found.nationality = "Choose your nationality";
  else if (draft.idType === "RES_PERMIT" && draft.nationality === "TZ") found.nationality = "Tanzanians use a NIDA card or a passport";
  const rule = numberRule(draft.idType, draft.country);
  if (!rule.shape.test(cleanNumber(draft.number))) found.number = rule.words;
  if (!/^[\p{L}][\p{L}\p{M} .,'-]{1,119}$/u.test(cleanName(draft.name))) found.name = "Write your name as it is on the document";
  const age = isStayDay(draft.born) ? ageOn(draft.born, today) : -1;
  if (age < 0 || age > 120) found.born = "Check your date of birth";
  else if (age < 18) found.born = "Tenants must be at least 18";
  if (!isStayDay(draft.expires)) found.expires = "Check the last day on the document";
  else if (draft.expires < darDay(now, 30)) found.expires = "It must be valid for at least 30 more days";
  return found;
}
