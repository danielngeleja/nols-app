/**
 * Smart title case for property names, applied when a title is saved.
 *
 * Owners type names in any case ("MAJALIWA HOME", "zion apartment"). A name
 * written entirely in capitals or entirely in lowercase is turned into title
 * case ("Majaliwa Home"). A name that already mixes cases ("Zion Apartment",
 * "NoLS Suites", "McMillan Lodge") is the owner's own styling and is kept.
 *
 * Kept as typed: words with no vowels ("NHC", "B&B", "TZ"), words with digits
 * ("4X4"), Roman numerals ("II") and known abbreviations ("VIP", "TANAPA").
 * English and Swahili joining words stay lowercase inside a name
 * ("Nyumba ya Wageni", "House of Peace").
 */

const KEEP_UPPER = new Set([
  "VIP", "YMCA", "YWCA", "TANAPA", "TPDC", "NHC", "KKKT", "ELCT", "UDSM", "CBD", "ATM", "USA", "UK", "UAE", "EAC", "TZ", "DSM", "ZNZ", "AC", "TV",
]);
const LOWER_INSIDE = new Set([
  "a", "an", "and", "at", "by", "for", "in", "of", "on", "or", "the", "to",
  "ya", "wa", "na", "la", "za", "cha", "kwa", "katika",
]);
const ROMAN = /^(?=[IVXL]+$)L?X{0,3}(IX|IV|V?I{0,3})$/;

function capitalise(part: string): string {
  return part ? part.charAt(0).toLocaleUpperCase("en") + part.slice(1).toLocaleLowerCase("en") : part;
}

function word(token: string, first: boolean): string {
  const upper = token.toLocaleUpperCase("en");
  const letters = upper.replace(/[^\p{L}]/gu, "");
  if (!letters) return token;
  if (KEEP_UPPER.has(letters) || /\d/.test(token) || ROMAN.test(letters) || !/[AEIOUY]/.test(letters)) return upper;
  const lower = token.toLocaleLowerCase("en");
  if (!first && LOWER_INSIDE.has(lower)) return lower;
  // Kili-View, O'Brien, Mama's: capitalise each part after - or ', but not a
  // one-letter part after an apostrophe (the possessive s).
  return token
    .split(/([-'’])/)
    .map((part, i, parts) => (i > 0 && /['’]/.test(parts[i - 1]) && part.length === 1 ? part.toLocaleLowerCase("en") : /[-'’]/.test(part) ? part : capitalise(part)))
    .join("");
}

export function smartTitleCase(input: string): string {
  const name = String(input ?? "").replace(/\s+/g, " ").trim();
  const hasLower = /\p{Ll}/u.test(name);
  const hasUpper = /\p{Lu}/u.test(name);
  if (hasLower && hasUpper) return name;
  return name
    .split(" ")
    .map((token, i) => word(token, i === 0))
    .join(" ");
}
