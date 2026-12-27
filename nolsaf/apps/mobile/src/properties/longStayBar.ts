import { rentShort, type RentCurrency } from "./rentRange";

export type BarPart = "area" | "beds" | "months" | "rent";
export type BarChoice = { region?: string; text?: string; beds?: number; months?: number; low?: number; high?: number; currency?: RentCurrency };

/** Ready answers for the most a tenant wants to pay. */
export const RENT_PICKS: Record<RentCurrency, number[]> = { TZS: [500_000, 1_000_000, 2_000_000], USD: [250, 500, 1_000] };

/** What each part of the bar says: the choice, or its own name while anything goes. */
export function barWords(choice: BarChoice): Record<BarPart, { words: string; set: boolean }> {
  const { region, text, beds, months, low, high, currency } = choice;
  const unit = currency === "USD" ? "$" : "";
  const area = text?.trim() || (region && /^dar[ -]es[ -]salaam$/i.test(region) ? "Dar" : region);
  const rent = low && high ? `${unit}${rentShort(low)} to ${rentShort(high)}` : high ? `to ${unit}${rentShort(high)}` : low ? `from ${unit}${rentShort(low)}` : currency;
  const part = (words: string | undefined, name: string) => ({ words: words || name, set: Boolean(words) });
  return {
    area: part(area, "Area"),
    beds: part(beds ? `${beds}+ beds` : undefined, "Beds"),
    months: part(months ? `${months} mo` : undefined, "Months"),
    rent: part(rent, "Rent")
  };
}

/** The regions with the most homes first, so every place offered has one. */
export function topRegions(homes: Array<{ regionName: string | null }>, most = 4): string[] {
  const count = new Map<string, number>();
  for (const { regionName } of homes) {
    const name = regionName?.trim();
    if (name) count.set(name, (count.get(name) ?? 0) + 1);
  }
  return [...count].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, most).map(([name]) => name);
}
