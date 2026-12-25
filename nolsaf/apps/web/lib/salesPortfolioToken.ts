/**
 * Opaque, reporting-only token from a public Sales Partner collection.
 *
 * Kept in this browser (like the Agency Desk link) so a guest who comes back
 * in a new tab within 30 days is still recognised. It holds no identity; the
 * server checks it completely and a missing or expired token only means the
 * booking is not reported against the collection. It never changes the price.
 */
import { marketingConsent } from "./acquisitionSource";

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

let arriving: Promise<unknown> = Promise.resolve();

/** A shared page is still asking who sent this guest. */
export function visitArriving(asked: Promise<unknown>): void { arriving = asked.catch(() => undefined); }

/** The visit, once that answer is in: a guest who opens a stay at once is still counted. */
export async function whenVisitKnown(): Promise<string | null> { await arriving; return readSalesPortfolioToken(); }

const OWN_KEY = "nolsaf.eventVisit";

/**
 * A guest who reached an event without anybody's link. Kept in this tab, and
 * for 30 days only when the guest allows Marketing cookies.
 */
export function saveOwnEventVisit(token: string | null): void {
  const value = token && PATTERN.test(token) ? JSON.stringify({ token, at: Date.now() }) : null;
  try {
    for (const store of [window.sessionStorage, window.localStorage]) {
      if (value && (store === window.sessionStorage || marketingConsent())) store.setItem(OWN_KEY, value); else store.removeItem(OWN_KEY);
    }
  } catch { /* Browsing still works. */ }
}

export function readOwnEventVisit(): string | null {
  try {
    const kept = JSON.parse(window.sessionStorage.getItem(OWN_KEY) || (marketingConsent() ? window.localStorage.getItem(OWN_KEY) : null) || "null") as Stored | null;
    return kept?.token && PATTERN.test(kept.token) && kept.at && Date.now() - kept.at <= MAX_AGE_MS ? kept.token : null;
  } catch { return null; }
}

const OWNER_KEY = "nolsaf.eventOwner";

/** The owner page's own token: kept like a guest's own visit, in this tab, and for 30 days with Marketing cookies. */
export function readEventOwner(): string | null {
  try {
    const kept = JSON.parse(window.sessionStorage.getItem(OWNER_KEY) || (marketingConsent() ? window.localStorage.getItem(OWNER_KEY) : null) || "null") as Stored | null;
    return kept?.token && PATTERN.test(kept.token) && kept.at && Date.now() - kept.at <= MAX_AGE_MS ? kept.token : null;
  } catch { return null; }
}

/** An owner opened an event's page for owners. Remembered, so reading it twice counts once and a place they list is counted for the event. */
export async function noteOwnersPage(event: string, code = ""): Promise<void> {
  try {
    const kept = readEventOwner();
    const response = await fetch(`/api/public/event-stays/${encodeURIComponent(event)}/owner-open`, {
      method: "POST", credentials: "include", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ owner: kept, code: code || null }),
    });
    const { owner } = response.ok ? await response.json() : { owner: null };
    if (!owner || !PATTERN.test(owner) || owner === kept) return;
    const value = JSON.stringify({ token: owner, at: Date.now() });
    window.sessionStorage.setItem(OWNER_KEY, value);
    if (marketingConsent()) window.localStorage.setItem(OWNER_KEY, value); else window.localStorage.removeItem(OWNER_KEY);
  } catch { /* The page works without being counted. */ }
}

/** A stay was looked at: counted for the partner who sent the guest, or for the event the guest found alone. */
export async function noteStayOpened(slug: string): Promise<void> {
  const token = await whenVisitKnown(), own = readOwnEventVisit();
  const tell = (path: string, body: object) => fetch(path, { method: "POST", credentials: "include", keepalive: true, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).catch(() => undefined);
  await Promise.all([
    token ? tell("/api/public/sales-portfolios/property-open", { token, slug }) : null,
    own ? tell("/api/public/event-stays/stay-open", { own, stay: slug }) : null,
  ]);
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
