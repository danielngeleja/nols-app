"use client";

// While the Long stays page opens: a wave runs through the twelve months, with the NoLSAF
// mark in the middle. The page then takes this ring over (ringTravel). Somebody who comes
// from outside gets the same first screen as everywhere else.

import { useLayoutEffect, useRef, useState } from "react";
import BrandMark from "@/components/BrandMark";
import LoadingScreen from "@/components/LoadingScreen";
import { hasClientNavigated } from "@/components/RouteProgress";
import useConnection from "@/components/useConnection";
import { RING } from "@/components/home/yearRing";
import { leaveRing } from "./ringTravel";
import css from "./loading.module.css";

const SAYS = ["We visit each home first", "You get a real lease", "We hold your first month"];

function OpeningRing() {
  const ring = useRef<HTMLDivElement>(null);
  const net = useConnection();

  useLayoutEffect(() => {
    const here = ring.current;
    return () => leaveRing(here);
  }, []);

  return (
    <main className={`header-offset ${css.opening}`} data-net={net}>
      <div className={`nls-load-appear ${css.inside}`}>
        <div ref={ring} className={css.ring} aria-hidden>
          <svg viewBox="15 0 160 160" fill="none">
            {RING.map(({ name, d, x, y }, i) => {
              const turn = { animationDelay: `${(i * 0.2 - 2.4).toFixed(1)}s` };
              return <g key={name}><path d={d} style={turn} /><text x={x} y={y} style={turn}>{name}</text></g>;
            })}
          </svg>
          <BrandMark size={46} className={css.mark} />
        </div>
        <p className={css.title} role="status" aria-live="polite">{net === "off" ? "No internet. We go on when it is back." : net === "slow" ? "Slow internet. Almost there." : "Opening long stays"}</p>
        {net === "on"
          ? <p className={css.says} aria-hidden>{SAYS.map((says, i) => <span key={says} style={{ animationDelay: `${i * 2.4}s` }}>{says}</span>)}</p>
          : <a href="/public/long-stays" className={css.again}>Try again</a>}
      </div>
    </main>
  );
}

export default function Loading() {
  const [navigated] = useState(hasClientNavigated);
  return navigated ? <OpeningRing /> : <LoadingScreen label="Loading long stays" />;
}
