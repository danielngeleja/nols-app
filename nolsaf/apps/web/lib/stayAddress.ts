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

function join(parts: unknown[]): string {
  const seen = new Set<string>(), key = (part: string) => part.toLowerCase().replace(/[^a-z0-9]/g, "");
  return parts.map(tidy).filter((part) => {
    if (!key(part) || seen.has(key(part))) return false;
    seen.add(key(part));
    return true;
  }).join(", ");
}

export function stayAddress(p: AddressParts): string {
  return join([p.street, p.ward, p.district || p.city, p.regionName || p.city]) || tidy(p.country);
}

/** The short one for a card: street, ward, district. The region shows only when there is no district. */
export function stayArea(p: AddressParts & { location?: string | null }): string {
  return join([p.street, p.ward, p.district || p.city || p.regionName]) || join(String(p.location ?? "").split(",")) || "Tanzania";
}
