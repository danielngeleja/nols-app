/** What the Awaiting approval page reads from one listing. */
export type WaitingListing = {
  id: number;
  title?: string | null;
  status: string;
  type?: string | null;
  photos?: string[] | null;
  ward?: string | null;
  district?: string | null;
  city?: string | null;
  regionName?: string | null;
  latitude?: number | string | null;
  longitude?: number | string | null;
  basePrice?: number | string | null;
  currency?: string | null;
  rentalMode?: string | null;
  longStay?: { monthlyRent: number; currency: string } | null;
  roomsSpec?: Array<{ pricePerNight?: number | string | null }> | null;
  services?: unknown;
  rejectionReasons?: unknown;
  suspensionReason?: string | null;
  suspensionReference?: string | null;
  lastSubmittedAt?: string | null;
};

/** "DAR-ES-SALAAM" and "Dar es Salaam" are one place, written once. */
export function listingPlace(p: WaitingListing): string {
  const seen = new Set<string>();
  return [p.ward, p.district, p.city, p.regionName].flatMap((raw) => {
    const text = String(raw ?? "").trim(), key = text.toLowerCase().replace(/[^a-z]/g, "");
    if (!key || seen.has(key)) return [];
    seen.add(key);
    return [text === text.toUpperCase() ? text.toLowerCase().replace(/-/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()).replace(/\bEs\b/g, "es").replace(/\bCbd\b/g, "CBD") : text];
  }).join(", ");
}

export function listingRate(p: WaitingListing): { amount: string; per: string; from: boolean } | null {
  const monthly = p.rentalMode === "LONG_STAY";
  const nights = (Array.isArray(p.roomsSpec) ? p.roomsSpec : []).map((r) => Number(r?.pricePerNight) || 0).filter((n) => n > 0);
  const base = Number(p.basePrice) || 0;
  const price = monthly ? Number(p.longStay?.monthlyRent) || 0 : base || (nights.length ? Math.min(...nights) : 0);
  if (price <= 0) return null;
  const currency = (monthly ? p.longStay?.currency : p.currency) || "TZS";
  return { amount: `${currency} ${price.toLocaleString("en-US", { maximumFractionDigits: 0 })}`, per: monthly ? "a month" : "a night", from: !monthly && !base && new Set(nights).size > 1 };
}

/** The parts the wizard asks for before it sends a listing. */
export function draftParts(p: WaitingListing): Array<{ label: string; done: boolean }> {
  // An older API does not send the pin; the district then stands for it.
  const pin = p.latitude === undefined || (p.latitude !== null && p.longitude != null);
  const services = p.services as { tags?: unknown[] } | unknown[] | null | undefined;
  const tags = Array.isArray(services) ? services : services?.tags;
  return [
    { label: "Details", done: String(p.title ?? "").trim().length >= 3 && Boolean(p.district) && pin },
    { label: "Rooms", done: Array.isArray(p.roomsSpec) && p.roomsSpec.length > 0 },
    { label: "Services", done: Array.isArray(tags) && tags.length > 0 },
    { label: "Photos", done: (p.photos?.length ?? 0) >= 3 },
  ];
}

export function reasonsOf(p: WaitingListing): string[] {
  let value = p.rejectionReasons;
  if (typeof value === "string") try { value = JSON.parse(value); } catch { /* One plain sentence. */ }
  return [...new Set((Array.isArray(value) ? value : [value]).filter((r): r is string => typeof r === "string" && r.trim() !== ""))];
}

/** "30 Dec, 14:05 EAT" */
export function sentOn(at: string | null | undefined): string | null {
  const date = at ? new Date(at) : null;
  if (!date || Number.isNaN(date.getTime())) return null;
  return `${date.toLocaleString("en-GB", { timeZone: "Africa/Dar_es_Salaam", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })} EAT`;
}
