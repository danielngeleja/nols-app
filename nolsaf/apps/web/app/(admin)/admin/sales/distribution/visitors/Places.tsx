"use client";

/** The regions the sharing comes from, on the map of Tanzania. */
import { useState } from "react";
import { CalendarCheck, Eye, MapPin, MousePointerClick, Users } from "lucide-react";
import { COUNTRY_DOTS, MAP_H, MAP_W, mapX, mapY, matchRegion } from "@/lib/tanzaniaActivity";
import { n, type RegionRow } from "../model";
import Road from "../Road";
import css from "./visitors.module.css";

export default function Places({ regions }: { regions: RegionRow[] }) {
  const [chosen, setChosen] = useState<string | null>(null);
  const rows = [...regions].sort((a, b) => b.collectionOpens - a.collectionOpens || b.partners - a.partners), most = Math.max(1, ...rows.map((r) => r.collectionOpens));
  const picked = rows.find((r) => r.region === chosen), sum = (of: (r: RegionRow) => number) => (picked ? of(picked) : rows.reduce((total, r) => total + of(r), 0));
  return (
    <section className={css.card} aria-label="The regions of the partners who share">
      <header><h2>Where the sharing starts</h2>{picked ? <button type="button" onClick={() => setChosen(null)}>Show all</button> : null}</header>
      <div className={css.places}>
        <svg viewBox={`0 0 ${MAP_W} ${MAP_H}`} aria-hidden>
          <path d={COUNTRY_DOTS} />
          {rows.map((r) => { const at = matchRegion(r.region); if (!at) return null; const on = r.region === chosen, x = mapX(at.lon), y = mapY(at.lat), size = 5 + Math.sqrt(r.collectionOpens / most) * 10;
            return <g key={r.region} data-on={on || undefined} data-dim={(chosen !== null && !on) || undefined} onClick={() => setChosen(on ? null : r.region)}>{r.collectionOpens ? <circle className={css.wave} cx={x} cy={y} r={size} /> : null}<circle data-quiet={!r.collectionOpens || undefined} cx={x} cy={y} r={r.collectionOpens ? size : 4} /></g>; })}
        </svg>
        {rows.length ? <ul>{rows.map((r) => <li key={r.region}><button type="button" aria-pressed={r.region === chosen} onClick={() => setChosen(r.region === chosen ? null : r.region)}>
          <span><b>{r.region}</b><small>{n(r.sharing)} of {n(r.partners)} sharing</small></span><strong>{n(r.collectionOpens)}</strong><i aria-hidden><u style={{ width: `${(r.collectionOpens / most) * 100}%` }} /></i>
        </button></li>)}</ul> : <p><MapPin aria-hidden />Regions light up as partners join</p>}
      </div>
      <p className={css.what}>{picked ? picked.region : "All regions"}</p>
      <Road name={`What came from ${picked ? picked.region : "all regions"}`} steps={[{ Icon: Users, value: sum((r) => r.sharing), label: "sharing" }, { Icon: MousePointerClick, value: sum((r) => r.collectionOpens), label: "opened" }, { Icon: Eye, value: sum((r) => r.propertyOpens + (r.tourOpens ?? 0)), label: "looked" }, { Icon: CalendarCheck, value: sum((r) => r.starts), label: "booked" }]} />
      {rows.length ? <p className={css.note}>By the region of the partner, not of the guest.</p> : null}
    </section>
  );
}
