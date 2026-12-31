import { propertyDetailHref } from "./propertyNavigation";
import type { StayTrip } from "./stayTrip";

/** A place a visitor is coming for. `at`: longitude first, as maps read it. */
export type NearPlace = { name: string; area: string; kind: "university" | "hospital" | "airport" | "venue" | "bus" | "place" | "area"; at: [number, number]; /** The letters it goes by: "UDSM", "DAR". */ short?: string };
/** `size`: "" for any, "1", "2", or "3" for three and more. */
export type NearAsk = { place: NearPlace; per: "night" | "month"; size: string };
export type NearStay = { slug: string; title: string; type: string; area: string; image: string | null; at: [number, number]; km: number; approximate: boolean; first: boolean; currency: string; total: number };
export type NearStays = { within: number; otherSizes: number; stays: NearStay[] };

export const ANY_SIZE = "";
export const SPOT_NAME = "Your spot";
const KEY = "nolsaf:near-place";

const point = ({ at: [lng, lat] }: NearPlace) => ({ lat: lat.toFixed(4), lng: lng.toFixed(4) });

export function nearUrl({ place, per, size }: NearAsk, trip?: StayTrip): string {
  const ask = new URLSearchParams({ ...point(place), stay: per });
  if (size) ask.set("bedrooms", size);
  if (per === "night" && trip?.checkIn && trip.checkOut) { ask.set("checkIn", trip.checkIn); ask.set("checkOut", trip.checkOut); }
  return `/api/public/near/stays?${ask}`;
}
export const driveNearUrl = (slug: string, place: NearPlace) => `/api/public/near/stays/${encodeURIComponent(slug)}/drive?${new URLSearchParams(point(place))}`;

/** The stay's own page, opened on the way of paying that was asked for. */
export function stayNearHref(slug: string, per: NearAsk["per"], resultsHref?: string): string {
  const href = propertyDetailHref(slug, resultsHref);
  return per === "month" ? `${href}${href.includes("?") ? "&" : "?"}rental=long-stay` : href;
}

export const bedrooms = (size: string) => (size === "3" ? "3 or more bedrooms" : size === "1" ? "1 bedroom" : `${size} bedrooms`);
export const sizeWords = ({ size, per }: NearAsk) => `${size ? `${bedrooms(size)}, by` : "By"} the ${per}`;

/** The last place asked about, kept in this tab only, so coming back from a stay does not start again. */
export function readAsk(): NearAsk | null {
  try {
    const kept = JSON.parse(sessionStorage.getItem(KEY) || "null");
    const [lng, lat] = kept?.place?.at ?? [];
    return typeof kept?.place?.name === "string" && Number.isFinite(lng) && Number.isFinite(lat) && ["night", "month"].includes(kept.per) && ["", "1", "2", "3"].includes(kept.size) ? kept : null;
  } catch { return null; }
}
export function saveAsk(ask: NearAsk) { try { sessionStorage.setItem(KEY, JSON.stringify(ask)); } catch { /* A private window: it is only not remembered. */ } }
