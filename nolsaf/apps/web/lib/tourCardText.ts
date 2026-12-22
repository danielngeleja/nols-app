/** How a tour reads on its card: the operator's own words, tidied, never rewritten. */

const SMALL = new Set(["to", "and", "of", "the", "in", "with", "via", "for", "from", "by", "at", "on", "a"]);

function readable(value: string): string {
  const text = value.replace(/_+/g, " ").replace(/\s+/g, " ").trim();
  const letters = text.replace(/[^\p{L}]/gu, "");
  // Typed entirely in capitals reads as shouting; anything else keeps the operator's casing.
  if (letters.length < 4 || letters !== letters.toLocaleUpperCase()) return text;
  return text.toLocaleLowerCase().split(" ").map((word, i) => (i && SMALL.has(word) ? word : word.replace(/(^|[-/(])(\p{L})/gu, (_m, lead: string, letter: string) => lead + letter.toLocaleUpperCase()))).join(" ");
}

/** The tour's name without the day count in front, which the card already shows. */
export function tourName(title: string): string {
  const name = readable(title);
  const rest = name.replace(/^\d{1,2}[\s-]*days?\b(?:\s*[/,&]?\s*\d{1,2}[\s-]*nights?\b)?[\s:,-]*/i, "");
  return rest.length >= 6 ? rest.charAt(0).toLocaleUpperCase() + rest.slice(1) : name;
}

/** The places in the order the operator wrote them. */
export function tourStops(destination: string | null): string[] {
  const seen = new Set<string>();
  return (destination || "").split(/\s*(?:,|;|&|→|>|\band\b|\s-\s)\s*/i).map(readable).filter((stop) => {
    const key = stop.toLocaleLowerCase();
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** "4 Days/3 night" as { days: 4, nights: 3 }; null when the operator wrote something else. */
export function tourLength(duration: string | null): { days: number; nights: number | null } | null {
  const match = /^\s*(\d{1,2})\s*-?\s*days?\s*(?:[/,&+-]|and)?\s*(?:(\d{1,2})\s*-?\s*nights?)?\s*$/i.exec(duration || "");
  return match ? { days: Number(match[1]), nights: match[2] ? Number(match[2]) : null } : null;
}

/** "4 Days/3 night" as "4 days, 3 nights". */
export function tourLengthText(duration: string | null | undefined): string | null {
  const length = tourLength(duration ?? null);
  if (!length) return null;
  const count = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`;
  return length.nights ? `${count(length.days, "day")}, ${count(length.nights, "night")}` : count(length.days, "day");
}
