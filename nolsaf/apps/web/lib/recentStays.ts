/** The stays this visitor opened last, kept on their own device only. */
export type RecentStay = {
  slug: string; title: string; place: string; photos: string[];
  /** The price when they looked. Nightly prices are before commission. */
  price: number | null;
  /** The listing's own commission; null means the platform's usual one. */
  commission: number | null;
  currency: string;
  per: "night" | "month";
  /** When they looked, in milliseconds; null for visits saved before this was kept. */
  at: number | null;
};

const KEY = "nolsaf_recent_properties";
export const RECENT_LIMIT = 4;

/** "MAKUTOPORA, DODOMA, DODOMA, Tanzania" reads as "Makutopora, Dodoma". */
export function tidyPlace(parts: Array<string | null | undefined>): string {
  const seen = new Set<string>(["tanzania"]);
  const out: string[] = [];
  for (const part of parts.flatMap((text) => String(text ?? "").split(","))) {
    const name = part.trim().replace(/\s+/g, " "), key = name.toLowerCase();
    if (!name || seen.has(key)) continue;
    seen.add(key);
    out.push(name === name.toUpperCase() || name === key ? key.replace(/(^|[\s'-])([a-z])/g, (_, gap: string, letter: string) => gap + letter.toUpperCase()) : name);
  }
  return out.slice(0, 2).join(", ");
}

const positive = (value: unknown) => { const n = Number(value); return Number.isFinite(n) && n > 0 ? n : null; };

/** Reads a property as the public API sends it: a list card or the full page. */
export function toRecentStay(p: any, monthly = false, at: number | null = null): RecentStay | null {
  if (!p || typeof p.slug !== "string" || !p.slug || !p.title) return null;
  const byMonth = p.rentalMode === "LONG_STAY" || (monthly && Boolean(p.monthly));
  const rent = p.rentalMode === "LONG_STAY" ? p.longStay : p.monthly;
  const own = p.services && typeof p.services === "object" ? p.services.commissionPercent : null;
  const percent = own == null ? NaN : Number(own);
  const photos: string[] = (Array.isArray(p.images) && p.images.length ? p.images : [p.primaryImage]).filter((url: unknown): url is string => typeof url === "string" && url.length > 0);
  return {
    slug: p.slug,
    title: String(p.title),
    place: tidyPlace(p.ward || p.district ? [p.ward, p.district, p.regionName] : p.location ? [p.location] : [p.city, p.regionName]),
    // Web addresses only: a photo pasted into the listing would fill the visitor's storage.
    photos: photos.filter((url) => !url.startsWith("data:")).slice(0, 2),
    price: positive(byMonth ? rent?.monthlyRent : p.basePrice),
    commission: percent >= 0 && percent <= 100 ? percent : null,
    currency: String((byMonth ? rent?.currency : p.currency) || "TZS"),
    per: byMonth ? "month" : "night",
    at,
  };
}

export function readRecentStays(): RecentStay[] {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) || "[]");
    if (!Array.isArray(saved)) return [];
    // Older visits were saved as whole property cards.
    return saved.map((row) => (row?.per && Array.isArray(row.photos) ? (row as RecentStay) : row?.per ? { ...row, photos: row.image ? [row.image] : [] } as RecentStay : toRecentStay(row, row?.stayView === "month"))).filter((row): row is RecentStay => Boolean(row?.slug && row.title)).slice(0, RECENT_LIMIT);
  } catch { return []; }
}

function save(stays: RecentStay[]) {
  try { if (stays.length) localStorage.setItem(KEY, JSON.stringify(stays)); else localStorage.removeItem(KEY); } catch { /* private browsing */ }
  return stays;
}

export const rememberStay = (stay: RecentStay) => save([stay, ...readRecentStays().filter((row) => row.slug !== stay.slug)].slice(0, RECENT_LIMIT));
export const forgetStay = (slug: string) => save(readRecentStays().filter((row) => row.slug !== slug));
export const forgetAllStays = () => save([]);

/** "2 hours ago", in plain words. */
export function sinceText(at: number | null, now: number): string {
  if (!at || at > now + 60_000) return "";
  const minutes = Math.floor((now - at) / 60_000), hours = Math.floor(minutes / 60), days = Math.floor(hours / 24);
  if (minutes < 2) return "just now";
  if (minutes < 60) return `${minutes} minutes ago`;
  if (hours < 24) return hours === 1 ? "1 hour ago" : `${hours} hours ago`;
  if (days < 30) return days === 1 ? "yesterday" : `${days} days ago`;
  return "over a month ago";
}
