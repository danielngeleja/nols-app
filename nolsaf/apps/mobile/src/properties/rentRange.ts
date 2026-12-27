export type RentCurrency = "TZS" | "USD";

/** Where the slider ends. A rent above it is typed, and the far end means "and up". */
export const RENT_TOP: Record<RentCurrency, number> = { TZS: 5_000_000, USD: 2_500 };

export const rentShort = (n: number) => n >= 1_000_000 ? `${Number((n / 1_000_000).toFixed(2))}M` : n >= 10_000 ? `${Number((n / 1_000).toFixed(1))}k` : n.toLocaleString("en-US");

/** The rent looked for, in one phrase: "TZS 400k to 1.2M". */
export function rentWords(low: number | undefined, high: number | undefined, currency?: RentCurrency): string {
  if (!low && !high) return currency ? `Any rent in ${currency}` : "Any rent";
  const unit = currency === "USD" ? "$" : "TZS ";
  if (!high) return `${unit}${rentShort(low!)} and up`;
  return low ? `${unit}${rentShort(low)} to ${rentShort(high)}` : `Up to ${unit}${rentShort(high)}`;
}
