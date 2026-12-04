/**
 * Reading a tour package the way a traveller does.
 *
 * Operators write packages in their own words. These helpers turn that text into the answers a
 * traveller looks for first (how long, where do I sleep, what is covered) so the trip card and the
 * trip page say the same thing. Nothing is guessed: when the text does not say, the answer is null.
 */
import { BadgeCheck, BedDouble, Binoculars, Car, Check, Globe, Plane, ShieldCheck, Ticket, UtensilsCrossed } from "lucide-react-native";

import type { DiscoveryPackage } from "../tours";

type Icon = typeof Globe;

/** Whole days and nights from "4 days, 3 nights", "5 Days", or the plan length. */
export function tripLength(pkg: DiscoveryPackage) {
  const text = `${pkg.duration || ""} ${pkg.title || ""}`;
  const d = text.match(/(\d+)\s*-?\s*days?/i);
  const n = text.match(/(\d+)\s*-?\s*nights?/i);
  const days = d ? Number(d[1]) : pkg.itinerary.length || null;
  const nights = n ? Number(n[1]) : days && days > 1 ? days - 1 : null;
  return { days, nights };
}

/**
 * Nights at each stop, read from the day plan: each night belongs to the stop named last in that
 * day's title (where the day ends). Returned only when every night lands somewhere, never guessed.
 */
export function routeNights(pkg: DiscoveryPackage, stops: string[], nights: number | null): number[] | null {
  if (!nights || stops.length < 2 || pkg.itinerary.length < nights) return null;
  const pick = (text: string) => {
    const t = text.toLowerCase();
    let best = -1;
    let bestAt = -1;
    stops.forEach((s, i) => {
      const at = t.lastIndexOf(s.toLowerCase());
      if (at > bestAt) {
        bestAt = at;
        best = i;
      }
    });
    return best;
  };
  const counts = stops.map(() => 0);
  let last = -1;
  for (const day of [...pkg.itinerary].sort((a, b) => a.day - b.day).slice(0, nights)) {
    let at = pick(day.title || "");
    if (at < 0) at = pick(day.description || "");
    if (at < 0) at = last;
    if (at < 0) return null;
    counts[at] += 1;
    last = at;
  }
  return counts;
}

/** What a traveller checks first, in the order they check it. Matched from the operator's own words. */
const PACKED: Array<{ key: string; icon: Icon; label: (hits: string) => string; test: RegExp; also?: (p: DiscoveryPackage) => string | null }> = [
  { key: "park", icon: Ticket, label: () => "Park fees", test: /(park|conservation|entr(y|ance)|gate|crater)\s*(fee|fees|permit|charges?)|\bpark fees?\b/i },
  {
    key: "meals",
    icon: UtensilsCrossed,
    label: (t) => (/(all meals|full board|breakfast, lunch|three meals|3 meals|b,\s*l\s*(&|and)\s*d)/i.test(t) ? "All meals" : "Meals"),
    test: /(meal|full board|half board|breakfast|lunch|dinner|food)/i,
    also: (p) => p.mealPlan
  },
  {
    key: "stay",
    icon: BedDouble,
    label: (t) => (/lodge/i.test(t) ? "Lodges" : /(camp|tent)/i.test(t) ? "Camps" : /hotel/i.test(t) ? "Hotels" : "Stays"),
    test: /(accommodation|lodge|camp|tent|hotel|stay)/i,
    also: (p) => p.accommodation
  },
  { key: "vehicle", icon: Car, label: () => "Safari car", test: /(vehicle|land ?cruiser|4\s*x\s*4|4wd|jeep|game drives?|pop.?up roof)/i },
  { key: "airport", icon: Plane, label: () => "Airport pickup", test: /(airport|pick.?up|drop.?off)/i },
  { key: "guide", icon: BadgeCheck, label: () => "Guide", test: /(guide|driver)/i }
];

export type PackedChip = { key: string; icon: Icon; label: string };

/* ------------------------------------------------------------------ */
/* What the price covers                                               */
/* ------------------------------------------------------------------ */

/** Common misspellings in operator lists, fixed on screen only (the operator's data is untouched). */
const SPELLING: Array<[RegExp, string]> = [
  [/\binsu+a?rance\b/gi, "insurance"],
  [/\bac+om+[ao]dation(s?)\b/gi, "accommodation$1"],
  [/\btransfere\b/gi, "transfer"],
  [/\bexpences\b/gi, "expenses"],
  [/\bgoverment\b/gi, "government"],
  [/\bbeverage s\b/gi, "beverages"]
];

/** Fixes spelling and keeps the operator's capitalisation of the first letter. */
export function tidyInclusion(raw: string) {
  let text = String(raw || "").replace(/\s+/g, " ").trim();
  for (const [pattern, fix] of SPELLING) {
    text = text.replace(pattern, (match, ...groups) => {
      const out = fix.replace("$1", typeof groups[0] === "string" ? groups[0] : "");
      return match[0] === match[0].toUpperCase() ? out[0].toUpperCase() + out.slice(1) : out;
    });
  }
  return text;
}

const AIRPORT = /(airport|pick.?up|drop.?off)/i;

/**
 * Tidy and fold near duplicates: "Accommodation" and "Accommodation Coordination" read as one,
 * as do "Airport transfer" and "Airport Pickup & Drop-off". The fuller wording is kept.
 */
export function mergeInclusions(list: string[]) {
  const out: string[] = [];
  for (const item of list.map(tidyInclusion).filter(Boolean)) {
    const low = item.toLowerCase();
    const at = out.findIndex((kept) => {
      const k = kept.toLowerCase();
      return k === low || k.startsWith(`${low} `) || low.startsWith(`${k} `) || (AIRPORT.test(k) && AIRPORT.test(low));
    });
    if (at < 0) out.push(item);
    else if (item.length > out[at].length) out[at] = item;
  }
  return out;
}

export type InclusionGroup = { title: string; icon: Icon; items: string[] };

const INCLUSION_GROUPS: Array<{ title: string; icon: Icon; test: RegExp }> = [
  { title: "Care and support", icon: ShieldCheck, test: /(support|emergency|first.?aid|insurance|flying doctor|evacuation|assist|24\s*\/\s*7|safety)/i },
  { title: "Food and drink", icon: UtensilsCrossed, test: /(meal|breakfast|lunch|dinner|food|water|drink|full board|half board|picnic|snack|coffee|tea)/i },
  { title: "Where you stay", icon: BedDouble, test: /(accommodation|lodge|camp|tent|hotel|stay|room)/i },
  { title: "Getting around", icon: Car, test: /(transfer|pick.?up|drop.?off|airport|vehicle|land ?cruiser|4\s*x\s*4|transport|fuel|flight|driver)/i },
  { title: "On the trip", icon: Binoculars, test: /(park|fee|entr(y|ance)|permit|game|safari|tour|walk|visit|village|bird|activit|guide|crater|boat|balloon)/i }
];

/** Inclusions under the headings a traveller thinks in, in the order they ask about them. */
export function groupInclusions(list: string[]): InclusionGroup[] {
  const groups = INCLUSION_GROUPS.map((g) => ({ title: g.title, icon: g.icon, items: [] as string[] }));
  const other: string[] = [];
  for (const item of list) {
    const at = INCLUSION_GROUPS.findIndex((g) => g.test.test(item));
    (at >= 0 ? groups[at].items : other).push(item);
  }
  const order = ["On the trip", "Where you stay", "Food and drink", "Getting around", "Care and support"];
  return [...order.map((t) => groups.find((g) => g.title === t)!), { title: "Also included", icon: Check, items: other }].filter((g) => g.items.length);
}

/** The headline inclusions, how many other inclusions there are, and whether park fees are in. */
export function packedOf(pkg: DiscoveryPackage) {
  const used = new Set<number>();
  const chips: PackedChip[] = [];
  for (const rule of PACKED) {
    const hits = pkg.included.map((item, i) => (rule.test.test(item) ? i : -1)).filter((i) => i >= 0);
    const extra = rule.also?.(pkg);
    if (!hits.length && !(extra && rule.test.test(extra))) continue;
    hits.forEach((i) => used.add(i));
    chips.push({ key: rule.key, icon: rule.icon, label: rule.label([...hits.map((i) => pkg.included[i]), extra || ""].join(" ")) });
  }
  return { chips, others: pkg.included.length - used.size, parkFees: chips.some((c) => c.key === "park") };
}
