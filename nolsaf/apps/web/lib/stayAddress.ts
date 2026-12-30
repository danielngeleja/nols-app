/**
 * Where a stay is, smallest part first: street, ward, district, region. The API
 * sends no street for a private home before it is booked, so none shows there.
 */
export type AddressParts = { street?: string | null; ward?: string | null; district?: string | null; city?: string | null; regionName?: string | null; country?: string | null };

/** Owners often type in capitals ("DAR-ES-SALAAM"). */
function tidy(raw: unknown): string {
  const said = String(raw ?? "").trim();
  if (said !== said.toUpperCase()) return said;
  return said.toLowerCase().replace(/-/g, " ").replace(/\b(\w)(\w*)/g, (word, first: string, rest: string) => (["es", "wa", "la", "ya", "na"].includes(word) ? word : first.toUpperCase() + rest));
}

export function stayAddress(p: AddressParts): string {
  const seen = new Set<string>(), key = (part: string) => part.toLowerCase().replace(/[^a-z0-9]/g, "");
  const parts = [p.street, p.ward, p.district || p.city, p.regionName || p.city].map(tidy).filter((part) => {
    if (!key(part) || seen.has(key(part))) return false;
    seen.add(key(part));
    return true;
  });
  return parts.join(", ") || tidy(p.country);
}
