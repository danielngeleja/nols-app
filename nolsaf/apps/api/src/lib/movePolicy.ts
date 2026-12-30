// The agreed rules for moving a paid guest (2026-12-30). The system picks the place and
// works out every amount; nobody types either one.
//
//   Guest       never pays more. A cheaper place gives the difference back.
//   New owner   earns their own price. On a dearer place they give up half the gap.
//   NoLSAF      covers the other half, never more than its commission on the stay.
import { extractOwnerPayoutFromAccommodationGross as split, roundMoney } from "./accommodationPayout.js";

/** The new place must list between these shares of what the guest paid. */
export const LOWEST = 0.8, HIGHEST = 1.2;
/** Places a guest may be shown before the refund is the only thing left. */
export const MOST_PLACES = 3;
/** How far to look, nearest first. The last one is only for places outside a town. */
export const STEPS_KM = [3, 5, 10] as const, FAR_KM = 25;

export type MoveMoney = {
  /** Goes back to the guest. */
  refund: number;
  /** What the new owner is paid. */
  ownerNet: number;
  /** What the new owner gives up from their own price. */
  gives: number;
  /** What NoLSAF adds from its commission. */
  topUp: number;
  /** What NoLSAF keeps. */
  commission: number;
};

/** The money for one place, or null when the rules do not allow that place. */
export function moveMoney(paid: number, listed: number, commissionPercent: number): MoveMoney | null {
  if (!(paid > 0) || !(listed > 0) || listed < paid * LOWEST - 0.005 || listed > paid * HIGHEST + 0.005) return null;
  const own = split(listed, commissionPercent);
  if (listed <= paid) return { refund: roundMoney(paid - listed), ownerNet: own.ownerPayout, gives: 0, topUp: 0, commission: own.commissionAmount };
  const now = split(paid, commissionPercent), gap = roundMoney(own.ownerPayout - now.ownerPayout), topUp = Math.floor(gap * 50 + 1e-6) / 100;
  // With a small commission, half the gap can be more than NoLSAF earns. Then the place is too dear.
  if (topUp > now.commissionAmount + 0.01) return null;
  return { refund: 0, ownerNet: roundMoney(now.ownerPayout + topUp), gives: roundMoney(gap - topUp), topUp, commission: roundMoney(Math.max(0, now.commissionAmount - topUp)) };
}

type Pin = { lat: number; lon: number };
type Box = [south: number, north: number, west: number, east: number];
/** Islands with a sea or lake crossing to anywhere else. A guest is never sent over water. */
const ISLANDS: Record<string, Box> = {
  UNGUJA: [-6.55, -5.68, 39.12, 39.65],
  PEMBA: [-5.55, -4.8, 39.55, 39.95],
  MAFIA: [-8.1, -7.55, 39.5, 40],
  UKEREWE: [-2.15, -1.85, 32.7, 33.15],
};
export const islandOf = ({ lat, lon }: Pin): string | null =>
  Object.keys(ISLANDS).find((name) => { const [s, n, w, e] = ISLANDS[name]; return lat >= s && lat <= n && lon >= w && lon <= e; }) ?? null;

/** Town centres and how far each town reaches, in km. */
const TOWNS: Array<[name: string, lat: number, lon: number, reach: number]> = [
  ["Dar es Salaam", -6.8, 39.27, 30], ["Dodoma", -6.17, 35.74, 15], ["Arusha", -3.37, 36.69, 14], ["Moshi", -3.35, 37.34, 10], ["Mwanza", -2.52, 32.9, 14],
  ["Mbeya", -8.9, 33.45, 12], ["Morogoro", -6.82, 37.66, 12], ["Tanga", -5.07, 39.1, 12], ["Iringa", -7.77, 35.69, 10], ["Tabora", -5.02, 32.8, 10],
  ["Kigoma", -4.88, 29.63, 10], ["Bukoba", -1.33, 31.81, 8], ["Musoma", -1.5, 33.8, 8], ["Shinyanga", -3.66, 33.42, 10], ["Singida", -4.82, 34.74, 10],
  ["Songea", -10.68, 35.65, 10], ["Mtwara", -10.27, 40.18, 10], ["Lindi", -10, 39.71, 8], ["Sumbawanga", -7.97, 31.62, 8], ["Njombe", -9.33, 34.77, 8],
  ["Babati", -4.21, 35.75, 8], ["Geita", -2.87, 32.23, 8], ["Kahama", -3.84, 32.6, 8], ["Mpanda", -6.34, 31.07, 8], ["Bariadi", -2.79, 33.99, 8],
  ["Kibaha", -6.77, 38.92, 10], ["Zanzibar City", -6.17, 39.2, 10],
];
export function kmBetween(a: Pin, b: Pin) {
  const r = Math.PI / 180;
  const h = Math.sin(((a.lat - b.lat) * r) / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(((a.lon - b.lon) * r) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(Math.min(1, h)));
}
/** The distances to try from here, nearest first. */
export const stepsFrom = (at: Pin): number[] => (TOWNS.some(([, lat, lon, reach]) => kmBetween(at, { lat, lon }) <= reach) ? [...STEPS_KM] : [...STEPS_KM, FAR_KM]);

const STARS = ["basic", "simple", "moderate", "high", "luxury"];
type Place = { type?: string | null; hotelStar?: string | null; regionName?: string | null };
const plain = (text: string | null | undefined) => String(text ?? "").toLowerCase().replace(/[^a-z]+/g, " ").trim();
/** Same kind of place, same region and island, and a rating that is not lower. */
export function alike(from: Place, fromPin: Pin, to: Place, toPin: Pin) {
  const had = STARS.indexOf(plain(from.hotelStar)), has = STARS.indexOf(plain(to.hotelStar));
  return Boolean(plain(from.regionName)) && plain(from.regionName) === plain(to.regionName) && plain(from.type) === plain(to.type) && has >= had && islandOf(fromPin) === islandOf(toPin);
}
