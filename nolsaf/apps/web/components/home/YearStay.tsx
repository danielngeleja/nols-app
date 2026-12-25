"use client";

// The Long stays picture: a year as a ring of twelve months, with a stay planned on it.
// It shows the three shortest leases an owner can offer (3, 6 and 12 months) in turn, and
// the months fill one after another. Pointing at a month plans six months from there. The
// first month is the darkest, because that is the one NoLSAF holds. It stands inside a
// link, so it holds no buttons of its own.

import { useState } from "react";
import css from "./services-we-run.module.css";
import useGentleTurn from "./useGentleTurn";
import { CENTRE, RING, shades } from "./yearRing";

const PLANS = [{ from: 0, months: 6 }, { from: 0, months: 12 }, { from: 5, months: 3 }];

export default function YearStay() {
  const { root, step, setHeld } = useGentleTurn(PLANS.length, 4500);
  const [chosen, setChosen] = useState<number | null>(null);
  const { from, months } = chosen === null ? PLANS[step] : { from: chosen, months: 6 };

  return (
    <g ref={root} style={shades(months)} onPointerLeave={() => { setHeld(false); setChosen(null); }}>
      {RING.map(({ name, d, x, y }, i) => {
        const place = (i - from + 12) % 12;
        return (
          <g
            key={name}
            className={css.month}
            data-stay={place === 0 ? "first" : place < months ? "in" : "out"}
            style={{ transitionDelay: `${place < months ? place * 45 : 0}ms` }}
            onPointerEnter={(event) => { if (event.pointerType === "mouse") { setHeld(true); setChosen(i); } }}
          >
            <path d={d} />
            <text x={x} y={y}>{name}</text>
          </g>
        );
      })}
      <g key={`${from}-${months}`} className={css.now}>
        <text className={css.stayLength} x={CENTRE.x} y={CENTRE.y + 5}>{months}</text>
        <text className={css.nowRange} x={CENTRE.x} y={CENTRE.y + 23}>months</text>
      </g>
    </g>
  );
}
