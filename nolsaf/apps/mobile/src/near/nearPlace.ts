import AsyncStorage from "@react-native-async-storage/async-storage";

import { apiRequest } from "../lib/apiClient";
import type { Point } from "./mapView";

/** A place a visitor is coming for. `at`: longitude first, as maps read it. */
export type PlaceKind = "university" | "hospital" | "airport" | "venue" | "bus" | "place" | "area";
export type NearPlace = { name: string; area: string; kind: PlaceKind; at: Point; /** The letters it goes by: "UDSM", "DAR". */ short?: string };
/** `size`: "" for any, "1", "2", or "3" for three and more. */
export type NearAsk = { place: NearPlace; per: "night" | "month"; size: string };
export type NearDates = { checkIn: string; checkOut: string } | null;
export type NearStay = { slug: string; title: string; type: string; area: string; image: string | null; at: Point; km: number; approximate: boolean; currency: string; total: number };
export type NearStays = { within: number; otherSizes: number; stays: NearStay[] };
export type Drive = { km: number; minutes: number; line: Point[] };

export const ANY_SIZE = "", SPOT_NAME = "Your spot";
const pointOf = ({ at: [lng, lat] }: NearPlace) => `lat=${lat.toFixed(4)}&lng=${lng.toFixed(4)}`;

export function nearPath({ place, per, size }: NearAsk, dates: NearDates): string {
  return `/api/public/near/stays?${pointOf(place)}&stay=${per}${size ? `&bedrooms=${size}` : ""}${per === "night" && dates ? `&checkIn=${dates.checkIn}&checkOut=${dates.checkOut}` : ""}`;
}
const TIMEOUT = 15_000;
export const fetchKnownPlaces = async () => (await apiRequest<{ places?: NearPlace[] }>("/api/public/near/places?kind=all", { timeoutMs: TIMEOUT })).places ?? [];
export const findPlaces = async (words: string) => (await apiRequest<{ places?: NearPlace[] }>(`/api/public/near/places?q=${encodeURIComponent(words)}`, { timeoutMs: TIMEOUT })).places ?? [];
export const fetchNearStays = (ask: NearAsk, dates: NearDates) => apiRequest<NearStays>(nearPath(ask, dates), { timeoutMs: TIMEOUT });
export const fetchNearDrive = (slug: string, place: NearPlace) => apiRequest<Drive>(`/api/public/near/stays/${encodeURIComponent(slug)}/drive?${pointOf(place)}`, { timeoutMs: TIMEOUT });

export const placeKey = ({ name, at }: NearPlace) => `${name}@${at}`;
/** A touched point has no name of its own. */
export const placeName = ({ name }: Pick<NearPlace, "name">) => (name === SPOT_NAME ? "A spot on the map" : name);
export const bedrooms = (size: string) => (size === "3" ? "3 or more bedrooms" : size === "1" ? "1 bedroom" : `${size} bedrooms`);

/** The places of one town. `at` is the middle of them. */
export type Town = { name: string; at: Point; places: NearPlace[] };
/** "Moshi, Kilimanjaro" stands with Kilimanjaro. Towns with the most to come for go first. */
export function townsOf(places: NearPlace[]): Town[] {
  const by = new Map<string, NearPlace[]>();
  for (const place of places) { const name = place.area.split(",").pop()!.trim(); by.set(name, [...(by.get(name) ?? []), place]); }
  const mean = (all: NearPlace[], i: 0 | 1) => all.reduce((sum, { at }) => sum + at[i], 0) / all.length;
  return [...by].map(([name, all]): Town => ({ name, at: [mean(all, 0), mean(all, 1)], places: all })).sort((a, b) => b.places.length - a.places.length);
}

const cut = (n: number) => String(Number(n.toFixed(n < 10 ? 1 : 0)));
/** Short enough for a pin: "85k", "1.2M", "$40". */
export function pinPrice(total: number, currency: string): string {
  const n = Math.round(total), short = n >= 1e6 ? `${cut(n / 1e6)}M` : n >= 1e4 ? `${cut(n / 1e3)}k` : n.toLocaleString("en-US");
  return currency === "TZS" ? short : currency === "USD" ? `$${short}` : `${currency} ${short}`;
}
export const fullPrice = (total: number, currency: string) => `${currency === "TZS" ? "TSh " : currency === "USD" ? "US$" : `${currency} `}${Math.round(total).toLocaleString("en-US")}`;
export const kmWords = ({ km, approximate }: Pick<NearStay, "km" | "approximate">) => (km > 0 ? `${approximate ? "about " : ""}${km} km` : approximate ? "close by" : "next door");

const LAST = "nolsaf.near.last";
/** The place asked about last, so nobody starts again. */
export async function lastAsk(): Promise<NearAsk | null> {
  try {
    const kept = JSON.parse((await AsyncStorage.getItem(LAST)) || "null"), [lng, lat] = kept?.place?.at ?? [];
    return typeof kept?.place?.name === "string" && Number.isFinite(lng) && Number.isFinite(lat) && ["night", "month"].includes(kept.per) && ["", "1", "2", "3"].includes(kept.size) ? kept : null;
  } catch { return null; }
}
export const keepAsk = (ask: NearAsk) => AsyncStorage.setItem(LAST, JSON.stringify(ask)).catch(() => undefined);
