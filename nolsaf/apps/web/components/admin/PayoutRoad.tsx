"use client";

// Tour payouts as a safari road. A jeep stands wherever money is waiting and
// carries the real amount; the barrier before the operator's camp stays down
// while an approved payout has no guest payment on record. The API
// refuses to verify, approve or send such a payout (lib/tourGuestPayment.ts).

import type { CSSProperties } from "react";
import { FlowWords, type FlowStop } from "./DeskFlow";
import css from "./payout-road.module.css";

export type RoadStop = Omit<FlowStop, "level"> & { /** The money standing here, when any waits. */ load?: string };

const at = (percent: number) => ({ left: `${percent}%` }) as CSSProperties;
const Tree = ({ x, small }: { x: number; small?: boolean }) => (
  <svg className={css.tree} style={at(x)} data-small={small || undefined} viewBox="0 0 40 32"><path d="M20 32V12M20 18l-7-7M20 15l7-6" /><ellipse cx="20" cy="7" rx="19" ry="6" /></svg>
);

/** The last stop is the operator's camp; the barrier stands just before it. */
export default function PayoutRoad({ stops, barred, arrived }: { stops: RoadStop[]; barred: boolean; arrived: boolean }) {
  const middle = (i: number) => ((i + 0.5) / stops.length) * 100, last = stops.length - 1;
  return (
    <div className={css.road}>
      <div className={css.scene} aria-hidden>
        <i className={css.sun} />
        <svg className={css.hills} viewBox="0 0 680 104" preserveAspectRatio="none">
          <path d="M0 74Q70 38 150 62T320 52T480 60T680 40V92H0Z" fill="#eaf7f2" /><path d="M0 84Q110 60 230 78T450 72T680 66V92H0Z" fill="#d5ece4" />
        </svg>
        <Tree x={19.5} /><Tree x={41} small /><Tree x={61} /><Tree x={97} small />
        <i className={css.track} />
        {stops.map(({ name, Icon, load, need }, i) => i === last ? null : load ? (
          <span key={name} className={css.jeep} data-need={need || undefined} style={{ ...at(middle(i)), "--late": `${i * 0.12}s` } as CSSProperties}>
            <b>{load}</b>
            <svg viewBox="392 57 56 36">
              <g className={css.cabin}><path className={css.paint} d="M396 84V66q0-3 3-3h27l9 10h12q4 0 4 4v7Z" transform="translate(-3 0)" /><path d="M398 66h9v7h-9ZM410 66h11l6 7h-17Z" fill="#fff" fillOpacity=".88" /><path d="M394 60h30" stroke="#063f3a" strokeWidth="2.5" strokeLinecap="round" /></g>
              {[406, 435].map((x) => <g key={x} className={css.wheel}><circle cx={x} cy="85" r="7" fill="#063f3a" /><path d={`M${x} 81v8M${x - 4} 85h8`} stroke="#cfe2dc" /></g>)}
            </svg>
          </span>
        ) : <span key={name} className={css.sign} style={at(middle(i))}><Icon /></span>)}
        <svg className={css.barrier} data-down={barred || undefined} style={at((middle(last - 1) + middle(last)) / 2)} viewBox="0 0 52 54"><rect x="42" y="24" width="7" height="30" rx="2" fill="#063f3a" /><g><path d="M4 32H45" stroke="#fff" strokeWidth="6" strokeLinecap="round" /><path d="M4 32H45" className={css.bands} /></g></svg>
        <svg className={css.camp} style={at(middle(last))} viewBox="0 0 48 46"><path d="M2 44 24 16 46 44Z" fill="#02665e" /><path d="M16 44l8-17 8 17Z" fill={arrived ? "#f9d9bd" : "#f3faf7"} /><path d="M24 16V3" stroke="#02665e" strokeWidth="2" /><path className={css.flag} d="M25 3h13l-3 4 3 4H25Z" fill="#c2622e" /></svg>
      </div>
      <FlowWords stops={stops} />
    </div>
  );
}
