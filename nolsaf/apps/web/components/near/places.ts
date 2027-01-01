import { Bus, GraduationCap, HeartPulse, MapPin, Plane, Trophy } from "lucide-react";
import type { NearPlace } from "@/lib/nearPlace";

export const KIND_ICONS = { university: GraduationCap, hospital: HeartPulse, airport: Plane, venue: Trophy, bus: Bus, place: MapPin, area: MapPin } as const;
export const placeKey = ({ name, at }: NearPlace) => `${name}@${at}`;

/** The places of one town. `at` is the middle of them. */
export type Town = { name: string; at: [number, number]; places: NearPlace[] };
/** "Moshi, Kilimanjaro" stands with Kilimanjaro. */
export const townOf = ({ area }: NearPlace) => area.split(",").pop()!.trim();
/** Towns with the most to come for first. */
export function townsOf(places: NearPlace[]): Town[] {
  const by = new Map<string, NearPlace[]>();
  for (const place of places) { const name = townOf(place); by.set(name, [...(by.get(name) ?? []), place]); }
  const mean = (all: NearPlace[], i: 0 | 1) => all.reduce((sum, { at }) => sum + at[i], 0) / all.length;
  return [...by].map(([name, all]): Town => ({ name, at: [mean(all, 0), mean(all, 1)], places: all })).sort((a, b) => b.places.length - a.places.length);
}
