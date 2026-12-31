"use client";

/** Where people ask for homes: a circle for each area, larger with more people. Areas too close to tell apart stand as one, and a touch goes nearer. */
import { useMemo, useState } from "react";
import { Globe2 } from "lucide-react";
import { supplyOf, type DemandArea } from "@/lib/homeDemand";
import { bunch, pictureOf, placeOn, settled, viewOf, type Point } from "@/lib/mapView";
import css from "./home-requests.module.css";

const TOKEN = process.env.NEXT_PUBLIC_MAPBOX_TOKEN ?? process.env.NEXT_PUBLIC_MAPBOX_ACCESS_TOKEN ?? "";
const SIZE = { width: 560, height: 440 }, APART = 62;
type Placed = DemandArea & { at: Point };

export default function AreaMap({ areas, lit, onLit, onPick }: { areas: DemandArea[]; lit: string; onLit: (key: string) => void; onPick: (area: DemandArea) => void }) {
  const placed = useMemo(() => areas.filter((area): area is Placed => Boolean(area.at)), [areas]), [near, setNear] = useState<string[] | null>(null);
  const inside = near ? placed.filter(({ key }) => near.includes(key)) : placed;
  const view = useMemo(() => (inside.length ? settled(viewOf(inside.map(({ at }) => at), SIZE, 80, 11)) : null), [inside]);
  if (!view) return null;
  const most = Math.max(...placed.map(({ people }) => people));
  return (
    <div className={css.map}>
      <div>
        {/* eslint-disable-next-line @next/next/no-img-element -- A map picture of its own size, from the map service. */}
        {TOKEN ? <img key={view.at.join()} src={pictureOf(view, SIZE, TOKEN, true)} alt="" decoding="async" /> : null}
        {bunch(inside, view, SIZE, APART).map(({ at, all }) => {
          const { x, y } = placeOn(at, view, SIZE), people = all.reduce((sum, one) => sum + one.people, 0), one = all.length === 1 ? all[0] : null, name = one ? one.name : `${all.length} areas`;
          return (
            <button key={all.map(({ key }) => key).join("|")} type="button" data-supply={one ? supplyOf(one) : "many"} data-lit={all.some(({ key }) => key === lit) || undefined} aria-label={`${name}, ${people} asked`}
              style={{ left: `${(x / SIZE.width) * 100}%`, top: `${(y / SIZE.height) * 100}%`, width: 32 + 22 * Math.min(1, people / most) }}
              onMouseEnter={() => onLit(one?.key ?? "")} onMouseLeave={() => onLit("")} onClick={() => (one ? onPick(one) : setNear(all.map(({ key }) => key)))}><b>{people}</b><span>{name}</span></button>
          );
        })}
      </div>
      {near ? <button type="button" className={css.all} onClick={() => setNear(null)}><Globe2 aria-hidden />All areas</button> : null}
    </div>
  );
}
