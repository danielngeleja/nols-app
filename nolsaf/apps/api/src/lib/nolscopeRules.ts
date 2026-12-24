/**
 * Which NoLScope price rules touch a trip. Pure: the estimate asks, nothing is read here.
 * A season rule written for one place wins there; everywhere else the general one stands.
 */
export type PriceRule = {
  ruleName: string; destination?: string | null; category?: string | null; seasonName?: string | null; startMonth?: number | null; endMonth?: number | null;
  priceMultiplier: unknown; minTravelers?: number | null; maxTravelers?: number | null; daysInAdvance?: number | null; priority?: number | null;
  validFrom?: Date | string | null; validUntil?: Date | string | null; description?: string | null;
};
export type RulePlace = { destinationCode: string; destinationName: string; region?: string | null };

const DAY = 86_400_000;
const words = (value: unknown) => String(value ?? "").toLowerCase().replace(/[_-]+/g, " ").trim();
const first = (rules: PriceRule[]) => [...rules].sort((a, b) => (b.priority ?? 0) - (a.priority ?? 0))[0] ?? null;

/** Months 1 to 12, over the new year too: December to February is 12 to 2. */
export function monthInRange(month: number, start?: number | null, end?: number | null): boolean {
  if (!start || !end) return false;
  return start <= end ? month >= start && month <= end : month >= start || month <= end;
}

/** A rule counts from the day it starts until the day it ends. */
export const inForce = (rule: PriceRule, now: Date) =>
  (!rule.validFrom || new Date(rule.validFrom) <= now) && (!rule.validUntil || new Date(rule.validUntil) >= now);

const forRooms = (rule: PriceRule) => !rule.category || words(rule.category) === "accommodation";
const names = (place: RulePlace) => [place.destinationCode, place.destinationName, place.region].map(words).filter(Boolean);

/** The season for one place, or for the whole trip when no place is given. */
export function seasonRule(rules: PriceRule[], month: number, place?: RulePlace): PriceRule | null {
  const season = rules.filter((rule) => forRooms(rule) && monthInRange(month, rule.startMonth, rule.endMonth));
  const own = place ? season.filter((rule) => rule.destination && names(place).includes(words(rule.destination))) : [];
  return first(own) ?? first(season.filter((rule) => !rule.destination));
}

/** Rules about the booking itself: a large group, or a trip that starts within days. */
export function tripRules(rules: PriceRule[], people: number, daysAhead: number): PriceRule[] {
  const plain = rules.filter((rule) => forRooms(rule) && !rule.startMonth && !rule.endMonth && !rule.destination);
  const group = plain.filter((rule) => (rule.minTravelers || rule.maxTravelers) && people >= (rule.minTravelers ?? 1) && people <= (rule.maxTravelers ?? Infinity));
  const late = plain.filter((rule) => rule.daysInAdvance != null && !rule.minTravelers && !rule.maxTravelers && daysAhead < rule.daysInAdvance);
  return [first(group), first(late)].filter((rule): rule is PriceRule => rule !== null);
}

/** Whole days from today to the trip, never below zero. */
export const daysAhead = (start: Date, now: Date) => Math.max(0, Math.ceil((start.getTime() - now.getTime()) / DAY));

/** A fare or activity carries its own prices for the busy and the quiet months. */
export function fareMultiplier(season: PriceRule | null, peak: number, quiet: number): number {
  const name = words(season?.seasonName);
  return name === "peak" ? peak : name === "off peak" ? quiet : 1;
}
