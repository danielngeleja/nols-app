"use client";

/** Where they are coming for, on a still map, with the places offered for it around. Nothing to drag. */
import { Check, House, MapPin } from "lucide-react";
import { pictureOf, placeOn, viewOf, type Point } from "@/lib/mapView";
import css from "./point-map.module.css";

const TOKEN = process.env.NEXT_PUBLIC_MAPBOX_TOKEN ?? process.env.NEXT_PUBLIC_MAPBOX_ACCESS_TOKEN ?? "";
export type MapHome = { key: string; at: Point; chosen: boolean };

export default function PointMap({ at, name, width, height, zoom = 12.5, homes = [] }: { at: Point | null; name: string; width: number; height: number; zoom?: number; homes?: MapHome[] }) {
  const size = { width, height }, view = at ? (homes.length ? viewOf([at, ...homes.map((home) => home.at)], size, 56, zoom + 1) : { at, zoom }) : null;
  const spot = (point: Point) => { const { x, y } = placeOn(point, view!, size); return { left: `${(x / width) * 100}%`, top: `${(y / height) * 100}%` }; };
  return (
    <span className={css.map} role="img" aria-label={`Map of ${name}${homes.length ? `, with ${homes.length} ${homes.length === 1 ? "place" : "places"} around it` : ""}`}>
      {/* The picture keeps its shape, so the pins stay on their streets whatever the frame cuts away. */}
      <span style={{ aspectRatio: `${width} / ${height}` }}>
        {/* eslint-disable-next-line @next/next/no-img-element -- A map picture of its own size, from the map service. */}
        {view && TOKEN ? <img src={pictureOf(view, size, TOKEN, true)} alt="" loading="lazy" decoding="async" /> : null}
        {homes.map((home) => <b key={home.key} aria-hidden data-chosen={home.chosen || undefined} style={spot(home.at)}>{home.chosen ? <Check /> : <House />}</b>)}
        <i aria-hidden style={at && homes.length ? spot(at) : undefined}><MapPin /></i>
      </span>
    </span>
  );
}
