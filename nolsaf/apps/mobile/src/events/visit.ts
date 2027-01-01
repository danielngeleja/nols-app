import AsyncStorage from "@react-native-async-storage/async-storage";

import { apiRequest } from "../lib/apiClient";

/**
 * Who sent this guest, for the partner's and NoLSAF's own counts, as the website does it. The tokens say nothing
 * about the guest and never change a price. The partner's is kept 30 days; the guest's own only while the app is open.
 */
const KEY = "nolsaf.partnerVisit.v1", TOKEN = /^[a-f0-9]{32}$/, KEEP = 30 * 86_400_000;
const CHANNELS = ["instagram", "facebook", "whatsapp", "tiktok", "website", "search", "copy", "qr", "other"];
let own: string | null = null;
/** A link just opened is still being told; a booking waits for it. */
let telling: Promise<unknown> = Promise.resolve();

async function partnerVisit(): Promise<{ token: string; at: number } | null> {
  try {
    const kept = JSON.parse((await AsyncStorage.getItem(KEY)) ?? "null") as { token?: string; at?: number } | null;
    return kept?.token && TOKEN.test(kept.token) && kept.at && Date.now() - kept.at <= KEEP ? { token: kept.token, at: kept.at } : null;
  } catch {
    return null;
  }
}

/** An event was opened. Never fails: the page works without being counted. */
export function noteEventOpened(event: { slug: string; by?: string; channel?: string }, session: string | null): Promise<void> {
  const work = telling.then(async () => {
    const before = await partnerVisit();
    const body = { code: event.by ?? null, token: before?.token ?? null, own, ...(event.channel && CHANNELS.includes(event.channel) ? { source: event.channel } : {}) };
    const said = await apiRequest<{ token?: string | null; own?: string | null }>(`/api/public/event-stays/${encodeURIComponent(event.slug)}/open`, { method: "POST", token: session, body, timeoutMs: 8_000 });
    own = said.own && TOKEN.test(said.own) ? said.own : null;
    // The 30 days run from the first open.
    if (said.token && TOKEN.test(said.token) && said.token !== before?.token) await AsyncStorage.setItem(KEY, JSON.stringify({ token: said.token, at: Date.now() }));
  }).catch(() => undefined);
  telling = work;
  return work;
}

/** What a booking takes along, once a link just opened is told. */
export async function visitForBooking(): Promise<{ salesPortfolioToken?: string; eventVisitToken?: string }> {
  await telling;
  const partner = await partnerVisit();
  return { ...(partner ? { salesPortfolioToken: partner.token } : {}), ...(own ? { eventVisitToken: own } : {}) };
}

/** A stay was looked at by a guest somebody sent, or who came from an event. Silent for everyone else. */
export async function noteStayOpened(slug: string, session: string | null): Promise<void> {
  const { salesPortfolioToken: token, eventVisitToken } = await visitForBooking();
  const tell = (path: string, body: object) => apiRequest(path, { method: "POST", token: session, body, timeoutMs: 8_000 }).catch(() => undefined);
  await Promise.all([
    token ? tell("/api/public/sales-portfolios/property-open", { token, slug }) : null,
    eventVisitToken ? tell("/api/public/event-stays/stay-open", { own: eventVisitToken, stay: slug }) : null
  ]);
}
