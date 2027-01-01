import type { NolScopeActivity, NolScopeDestinationInput, NolScopeEstimateResult } from "./api";

export type Tier = "budget" | "standard" | "luxury";
export const MAX_PLACES = 10;
export const MAX_ACTIVITIES = 50;

const PASSPORTS: Record<string, string> = {
  AR: "Argentina", AU: "Australia", AT: "Austria", BE: "Belgium", BR: "Brazil", CA: "Canada", CN: "China", CZ: "Czech Republic", DK: "Denmark", FR: "France", DE: "Germany", IN: "India", IL: "Israel", IT: "Italy", JP: "Japan", KE: "Kenya", MX: "Mexico",
  NL: "Netherlands", NZ: "New Zealand", NG: "Nigeria", NO: "Norway", PL: "Poland", PT: "Portugal", RW: "Rwanda", SA: "Saudi Arabia", ZA: "South Africa", KR: "South Korea", ES: "Spain", SE: "Sweden", CH: "Switzerland", AE: "UAE", UG: "Uganda", GB: "United Kingdom", US: "United States"
};
/** Tanzania first, then by name. XX is priced at the general visitor rate. */
export const NATIONALITIES = [{ code: "TZ", label: "Tanzania" }, ...Object.entries(PASSPORTS).map(([code, label]) => ({ code, label })), { code: "XX", label: "Another country" }];

/** Today in East Africa. */
export const todayIso = (now = Date.now()) => new Date(now + 3 * 3_600_000).toISOString().slice(0, 10);
export const usd = (value: number | null | undefined) => `$${Math.round(Number(value ?? 0)).toLocaleString("en-US")}`;
export const many = (count: number, one: string, more = `${one}s`) => `${count} ${count === 1 ? one : more}`;
export function tripDate(value: string, year = false) {
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isNaN(date.getTime()) ? "" : date.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", ...(year ? { year: "numeric" } : {}), timeZone: "UTC" });
}

/** "Day 1 to 2" for each place, in the order of the trip. */
export function dayRanges(places: NolScopeDestinationInput[]): string[] {
  let day = 1;
  return places.map(({ days }) => {
    const from = day, to = day + Math.max(1, days) - 1;
    day = to + 1;
    return from === to ? `Day ${from}` : `Day ${from} to ${to}`;
  });
}

/** Priced per person unless the activity says per vehicle or per group (same rule as the estimate). */
export const perPerson = ({ priceUnit }: Pick<NolScopeActivity, "priceUnit">) => priceUnit !== "per-vehicle" && priceUnit !== "per-group";
/** What one activity adds for the group: per person times adults, or the flat price. */
export const activityPrice = (activity: Pick<NolScopeActivity, "priceUnit" | "basePrice">, adults: number) => (Number(activity.basePrice) || 0) * (perPerson(activity) ? Math.max(1, adults) : 1);

export type CostKey = "accommodation" | "parks" | "activities" | "transport" | "other";
export type CostRow = { key: CostKey; name: string; amount: number; share: number };
/** The four big parts, the largest first, then everything small together. */
export function costRows({ breakdown }: Pick<NolScopeEstimateResult, "breakdown">): { rows: CostRow[]; small: Array<{ name: string; amount: number }> } {
  const total = (item?: { total: number }) => Number(item?.total) || 0;
  const small = [
    { name: "Visa", amount: total(breakdown.visa) }, { name: "Insurance", amount: total(breakdown.travelInsurance) }, { name: "Tips", amount: total(breakdown.tips) },
    { name: "Government charges", amount: total(breakdown.governmentCharges) }, { name: "Service charge", amount: total(breakdown.serviceCharge) }
  ].filter(({ amount }) => amount > 0);
  const main: Array<Omit<CostRow, "share">> = [
    { key: "accommodation", name: "Where you sleep", amount: total(breakdown.accommodation) }, { key: "parks", name: "Park fees", amount: total(breakdown.parkFees) },
    { key: "activities", name: "Activities", amount: total(breakdown.activities) }, { key: "transport", name: "Getting around", amount: total(breakdown.transport) }
  ];
  const rows = [...main.filter(({ amount }) => amount > 0).sort((a, b) => b.amount - a.amount), ...(small.length ? [{ key: "other" as const, name: "Visa, tips and charges", amount: small.reduce((sum, { amount }) => sum + amount, 0) }] : [])];
  const all = rows.reduce((sum, { amount }) => sum + amount, 0) || 1;
  return { rows: rows.map((row) => ({ ...row, share: Math.round((row.amount / all) * 100) })), small };
}
