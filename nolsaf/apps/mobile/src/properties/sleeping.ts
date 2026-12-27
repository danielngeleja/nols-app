/** Beds seen from above, in centimetres. */
export const BEDS = {
  Twin: { wide: 97, long: 191 },
  Full: { wide: 137, long: 191 },
  Queen: { wide: 152, long: 203 },
  King: { wide: 193, long: 203 }
} as const;
export type BedName = keyof typeof BEDS;

/** "1 Twin, 2 King" as the beds themselves. Anything unknown is left out. */
export function bedList(summary: string): Array<{ bed: BedName; count: number }> {
  return summary.split(",").flatMap((part) => {
    const [, count, name] = part.trim().match(/^(\d+)\s+(\w+)$/) ?? [];
    return name in BEDS && Number(count) > 0 ? [{ bed: name as BedName, count: Number(count) }] : [];
  });
}

/** "Twin, King" and "2 Twin": one bed needs no number. */
export const bedWords = (summary: string) => bedList(summary).map(({ bed, count }) => count > 1 ? `${count} ${bed}` : bed).join(", ") || "Beds not listed";

/** Bedrooms side by side: up to three in a row, and four as two and two. */
export function planRows<T>(rooms: T[]): T[][] {
  const across = rooms.length === 4 ? 2 : 3;
  return Array.from({ length: Math.ceil(rooms.length / across) }, (_, i) => rooms.slice(i * across, (i + 1) * across));
}

/** "Sleeps 6, all 3 bedrooms are yours". A room sold alone only says how many it sleeps. */
export function sleepWords(sleeps: number | null, bedrooms: number, whole: boolean): string {
  const yours = !whole || !bedrooms ? "" : bedrooms === 1 ? "the bedroom is yours" : `${bedrooms === 2 ? "both" : `all ${bedrooms}`} bedrooms are yours`;
  if (!sleeps) return yours.charAt(0).toUpperCase() + yours.slice(1);
  return [`Sleeps ${sleeps}`, yours].filter(Boolean).join(", ");
}
