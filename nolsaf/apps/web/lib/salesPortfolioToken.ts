/**
 * Opaque, reporting-only token from a public Sales Partner collection.
 *
 * Kept in this browser (like the Agency Desk link) so a guest who comes back
 * in a new tab within 30 days is still recognised. It holds no identity; the
 * server checks it completely and a missing or expired token only means the
 * booking is not reported against the collection. It never changes the price.
 */
const KEY = "nolsaf.salesPortfolioVisit";
const PATTERN = /^[a-f0-9]{32}$/;
const MAX_AGE_MS = 30 * 86_400_000;

type Stored = { token?: string; at?: number };

function storage(): Storage | null {
  try { return typeof window === "undefined" ? null : window.localStorage; } catch { return null; }
}

export function saveSalesPortfolioToken(token: string): void {
  const store = storage();
  if (!store || !PATTERN.test(token)) return;
  try {
    // Keep the original start: the 30-day window runs from the first open.
    const current = JSON.parse(store.getItem(KEY) || "null") as Stored | null;
    const at = current?.token === token && current.at ? current.at : Date.now();
    store.setItem(KEY, JSON.stringify({ token, at }));
  } catch { /* Browsing still works. */ }
}

export function captureSalesPortfolioTokenFromUrl(): void {
  if (typeof window === "undefined") return;
  const token = new URLSearchParams(window.location.search).get("sdv");
  if (token) saveSalesPortfolioToken(token);
}

export function readSalesPortfolioToken(): string | null {
  const store = storage();
  if (!store) return null;
  try {
    const parsed = JSON.parse(store.getItem(KEY) || "null") as Stored | null;
    if (parsed?.token && PATTERN.test(parsed.token) && parsed.at && Date.now() - parsed.at <= MAX_AGE_MS) return parsed.token;
    if (parsed) store.removeItem(KEY);
  } catch { /* Browsing still works. */ }
  return null;
}
