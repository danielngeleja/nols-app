/**
 * Display helpers for the tour discovery screens. Operators type titles, places and
 * timetables freely ("5DAYS_Tarangire", "TARANGIRE, SERENGETI", "4 Days/3 night"), so the
 * app tidies them for reading. These only change how text is shown, never the data.
 */

const SMALL_WORDS = new Set(["a", "an", "and", "as", "at", "by", "for", "in", "of", "on", "or", "the", "to", "via", "with"]);

function isShouting(text: string): boolean {
  const letters = text.replace(/[^A-Za-z]/g, "");
  if (letters.length < 5) return false;
  const upper = letters.replace(/[^A-Z]/g, "").length;
  return upper / letters.length > 0.8;
}

/** "4-DAY TANZANIA CLASSIC SAFARI TO TARANGIRE" -> "4-Day Tanzania Classic Safari to Tarangire". */
function toTitleCase(text: string, keepShortAcronyms: boolean): string {
  let first = true;
  return text.replace(/[A-Za-z][A-Za-z']*/g, (word) => {
    const lower = word.toLowerCase();
    const wasFirst = first;
    first = false;
    if (keepShortAcronyms && word.length <= 3 && word === word.toUpperCase() && !SMALL_WORDS.has(lower)) return word;
    if (!wasFirst && SMALL_WORDS.has(lower)) return lower;
    return lower.charAt(0).toUpperCase() + lower.slice(1);
  });
}

/** Tidy a package title for display. */
export function tidyTourTitle(raw: string | null | undefined): string {
  let text = String(raw || "").trim();
  if (!text) return "Tour package";
  // "5DAYS_Tarangire" / "5 days - Tarangire" -> "5 Days: Tarangire"
  text = text.replace(/^(\d+)\s*-?\s*(days?|nights?)\s*[_:]\s*/i, (_m, n: string, unit: string) => {
    const word = unit.toLowerCase().startsWith("night") ? "Nights" : "Days";
    return `${n} ${Number(n) === 1 ? word.slice(0, -1) : word}: `;
  });
  text = text.replace(/_+/g, " ").replace(/\s{2,}/g, " ").trim();
  if (isShouting(text)) text = toTitleCase(text, false);
  return text;
}

/** Tidy a place line: "TARANGIRE, SERENGETI" -> "Tarangire, Serengeti"; keeps "CBD". */
export function tidyPlace(raw: string | null | undefined): string {
  const text = String(raw || "").replace(/_+/g, " ").replace(/\s{2,}/g, " ").trim();
  if (!text) return "";
  return isShouting(text) ? toTitleCase(text, true) : text;
}

/** "4 Days/3 night" -> "4 days, 3 nights". Anything else is returned tidied. */
export function tidyDuration(raw: string | null | undefined): string {
  const text = String(raw || "").trim();
  if (!text) return "";
  const both = text.match(/(\d+)\s*days?\s*[/,&-]?\s*(\d+)\s*nights?/i);
  if (both) {
    const d = Number(both[1]);
    const n = Number(both[2]);
    return `${d} ${d === 1 ? "day" : "days"}, ${n} ${n === 1 ? "night" : "nights"}`;
  }
  const days = text.match(/^(\d+)\s*days?$/i);
  if (days) return `${days[1]} ${Number(days[1]) === 1 ? "day" : "days"}`;
  return text;
}

/** One price format for every tour surface: "USD 2,507". */
export function formatTourPrice(amount: number | null | undefined, currency: string | null | undefined): string | null {
  if (amount == null || !Number.isFinite(amount) || amount <= 0) return null;
  return `${String(currency || "USD").toUpperCase()} ${Math.round(amount).toLocaleString()}`;
}

/** Split a destination line into route stops: "Tarangire, Serengeti & Ngorongoro" -> 3 stops. */
export function routeStops(destination: string | null | undefined, start?: string | null): string[] {
  const stops = tidyPlace(destination)
    .split(/\s*(?:,|&|\band\b|\/|→|->|\s-\s|\s–\s)\s*/i)
    .map((s) => s.trim())
    .filter(Boolean);
  const origin = tidyPlace(start);
  if (origin && !stops.some((s) => s.toLowerCase() === origin.toLowerCase())) stops.unshift(origin);
  const seen = new Set<string>();
  return stops.filter((s) => {
    const k = s.toLowerCase();
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

/** Day titles often repeat the day number ("Day1: Arusha City - Tarangire"); strip it and
 *  split a "from - to" title into its two ends when it reads like a transfer. */
export function splitDayTitle(raw: string | null | undefined): { title: string; from: string | null; to: string | null } {
  const title = String(raw || "")
    .replace(/^\s*day\s*\d+\s*[:.\-–]?\s*/i, "")
    .trim();
  const parts = title.split(/\s+[-–—]\s+|\s*→\s*/).map((p) => p.trim()).filter(Boolean);
  if (parts.length === 2) return { title, from: parts[0], to: parts[1] };
  return { title, from: null, to: null };
}

/** "08:30", "8.30", "8:30 am", "14h" -> minutes after midnight, or null. */
export function parseClock(raw: string | null | undefined): number | null {
  const text = String(raw || "").trim().toLowerCase();
  const m = text.match(/^(\d{1,2})(?:[:.h](\d{2}))?\s*(am|pm)?/);
  if (!m) return null;
  let h = Number(m[1]);
  const min = Number(m[2] || 0);
  if (m[3] === "pm" && h < 12) h += 12;
  if (m[3] === "am" && h === 12) h = 0;
  if (h > 23 || min > 59) return null;
  return h * 60 + min;
}

export function formatClock(minutes: number): string {
  const h = Math.floor(minutes / 60) % 24;
  const m = minutes % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

/** "30 min", "2 h", "1 h 30 min". */
export function formatSpan(minutes: number): string {
  if (minutes <= 0) return "";
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (!h) return `${m} min`;
  return m ? `${h} h ${m} min` : `${h} h`;
}

export type DayPeriod = "Early morning" | "Morning" | "Afternoon" | "Evening" | "Night" | "Anytime";

export function periodOf(minutes: number | null): DayPeriod {
  if (minutes == null) return "Anytime";
  if (minutes < 4 * 60) return "Night";
  if (minutes < 7 * 60) return "Early morning";
  if (minutes < 12 * 60) return "Morning";
  if (minutes < 17 * 60) return "Afternoon";
  if (minutes < 20 * 60) return "Evening";
  return "Night";
}

/** Hide placeholder vibes like "Any". */
export function meaningfulVibe(raw: string | null | undefined): string | null {
  const text = String(raw || "").trim();
  if (!text || /^(any|none|n\/a|-)$/i.test(text)) return null;
  return text;
}
