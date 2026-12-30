"use client";

import { useState } from "react";
import {
  Bike, Building2, Bus, CarTaxiFront, Church, CircleHelp, Dumbbell, Footprints, Fuel, GraduationCap, HeartPulse, Landmark, MapPin, MapPinned,
  Pill, Plane, ShieldCheck, ShoppingBag, ShoppingCart, Ship, Train, TreePalm, Utensils, type LucideIcon,
} from "lucide-react";
import css from "./nearby-services.module.css";

const PLACES: Array<[RegExp, LucideIcon]> = [
  [/airport|airstrip/, Plane], [/rail|train|sgr/, Train], [/ferry|\bport\b|harbou?r|boat/, Ship], [/\bbus\b|stand|terminal|brt|daladala/, Bus],
  [/hospital|clinic|health|medical/, HeartPulse], [/pharma|chemist|dawa/, Pill], [/police/, ShieldCheck], [/school|college|universit|campus/, GraduationCap],
  [/fuel|petrol|gas station/, Fuel], [/supermarket|grocery/, ShoppingCart], [/mall|shop|market|store/, ShoppingBag], [/restaurant|cafe|food|\bbar\b|eat/, Utensils],
  [/beach|\bpark\b|garden/, TreePalm], [/church|mosque|temple/, Church], [/\bbank\b|\batm\b/, Landmark], [/\bgym\b|fitness/, Dumbbell], [/office|embassy|government/, Building2],
];
// The kind of place decides first; its name only when the kind says nothing.
const iconOf = (type: string, name: string) => [type, name].flatMap((words) => PLACES.find(([match]) => match.test(words.toLowerCase()))?.[1] ?? [])[0] ?? MapPin;

const STOPS: Array<{ name: string; note: string; upTo: number; Icon: LucideIcon }> = [
  { name: "A walk away", note: "Up to 1 km", upTo: 1, Icon: Footprints },
  { name: "A short ride", note: "1 to 5 km", upTo: 5, Icon: Bike },
  { name: "A drive", note: "5 to 15 km", upTo: 15, Icon: CarTaxiFront },
  { name: "Further out", note: "Over 15 km", upTo: Infinity, Icon: MapPinned },
];

type Place = { name: string; type: string; km: number | null; about: boolean; ways: string; url: string | null };

function placeOf(raw: any): Place[] {
  const name = String(raw?.name ?? "").trim(), type = String(raw?.type ?? "").trim();
  if (!name && !type) return [];
  const km = raw.distanceKm === "" || raw.distanceKm == null ? NaN : Number(raw.distanceKm);
  const ways = (Array.isArray(raw.reachableBy) ? raw.reachableBy : []).filter((way: unknown): way is string => typeof way === "string").map(wayOf).join(", ");
  // The owner types this address, so only a real web link may be opened.
  const url = typeof raw.url === "string" && /^https?:\/\//i.test(raw.url.trim()) ? raw.url.trim() : null;
  return [{ name: name || type, type: name && name.toLowerCase() !== type.toLowerCase() ? type : "", km: Number.isFinite(km) && km >= 0 ? km : null, about: raw.distanceKind === "straight_line", ways, url }];
}
const WAYS: Array<[RegExp, string]> = [[/walk|foot/, "on foot"], [/car|taxi/, "by car or taxi"], [/public|bus|daladala/, "by public transport"], [/boda|motorcycle/, "by boda boda"]];
const wayOf = (way: string) => WAYS.find(([match]) => match.test(way.toLowerCase()))?.[1] ?? `by ${way.toLowerCase()}`;
const far = (km: number) => (km < 1 ? `${Math.round(km * 1000)} m` : `${Number(km.toFixed(1))} km`);

/** What is near the property, nearest first, in stops from its door outwards. */
export default function NearbyServices({ facilities, perStop = 4 }: { facilities: any[]; /** How many show at each stop before "Show all". */ perStop?: number }) {
  const [all, setAll] = useState(false);
  const places = (Array.isArray(facilities) ? facilities : []).flatMap(placeOf).sort((a, b) => (a.km ?? Infinity) - (b.km ?? Infinity));
  if (!places.length) return null;

  const stops = STOPS.map((stop, i) => ({ ...stop, unknown: false, places: places.filter(({ km }) => km != null && km <= stop.upTo && (i === 0 || km > STOPS[i - 1].upTo)) }));
  const unknown = places.filter(({ km }) => km == null);
  if (unknown.length) stops.push({ name: "Distance not given", note: "Missing from the listing", upTo: 0, Icon: CircleHelp, unknown: true, places: unknown });
  const nearest = places[0].km == null ? null : places[0];
  // One place left over is shown, never hidden behind a button.
  const limit = (n: number) => (all || n <= perStop + 1 ? n : perStop);
  const long = stops.some((stop) => stop.places.length > perStop + 1);

  return (
    <div className={css.card}>
      <header className={css.head}>
        <h2>Nearby</h2>
        <p>{places.length} {places.length === 1 ? "place" : "places"}{nearest ? `. Nearest is ${nearest.name}, ${far(nearest.km!)} away.` : ""}</p>
      </header>
      <ol className={css.line}>{stops.map((stop, i) => (
        <li key={stop.name} data-none={!stop.places.length || undefined} data-unknown={stop.unknown || undefined} data-last={!stops.slice(i + 1).some((next) => next.places.length && !next.unknown) || undefined}>
          <span className={css.stop}><stop.Icon aria-hidden /></span>
          <h3>{stop.name}</h3><p>{stop.places.length ? stop.note : `${stop.note}, none listed`}</p>
          {stop.places.length > 0 && <ul className={css.places}>{stop.places.slice(0, limit(stop.places.length)).map((place, n) => {
            const Icon = iconOf(place.type, place.name), more = [place.type, place.ways].filter(Boolean).join(", ");
            return (
              <li key={`${place.name}-${n}`}>
                <Icon aria-hidden />
                <b>{place.url ? <a href={place.url} target="_blank" rel="noopener noreferrer">{place.name}</a> : place.name}</b>
                {place.km != null && <strong title={place.about ? "Measured in a straight line" : undefined}>{place.about ? "about " : ""}{far(place.km)}</strong>}
                {more && <small>{more.charAt(0).toUpperCase() + more.slice(1)}</small>}
              </li>
            );
          })}</ul>}
        </li>
      ))}</ol>
      {long && <button type="button" className={css.more} aria-expanded={all} onClick={() => setAll(!all)}>{all ? "Show fewer" : `Show all ${places.length} places`}</button>}
    </div>
  );
}
