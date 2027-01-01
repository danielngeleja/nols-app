"use client";

// One visit as a line that climbs towards a booking and falls when they turn
// back: how far they got, how long it took, and where it stopped.

import { useState } from "react";
import { eatTime } from "../../disbursements/_components/payoutWords";
import { lasted, stepIcon, stepSays, type Visit } from "./steps";
import { useWidth } from "./useWidth";
import css from "./market.module.css";

const LEVELS = ["Around", "Looked", "Opened", "Details", "Payment", "Paid"], HIGH = 216, TOP = 16, FOOT = 26, SIDE = 64;
const LEVEL: Partial<Record<Visit["steps"][number]["step"], number>> = { SEARCH: 1, LONG_STAYS: 1, TOURS: 1, EVENTS: 1, GROUP_STAYS: 1, COST: 1, HOUSE: 2, TOUR: 2, EVENT: 2, DETAILS: 3, SENT: 3, PAY: 4, TRY: 4, PAID: 5 };
const time = (at: string) => new Date(at).getTime();

export default function Journey({ steps }: { steps: Visit["steps"] }) {
  const [box, width] = useWidth(), [picked, setPicked] = useState<number | null>(null);
  let level = 0;
  // Trouble happens where they already stood.
  const points = steps.map((step, n) => { level = step.step === "TROUBLE" ? level : LEVEL[step.step] ?? 0; return { ...step, level, stayed: steps[n + 1] ? time(steps[n + 1].at) - time(step.at) : 0 }; });
  const last = points[points.length - 1], far = Math.max(...points.map((one) => one.level)), longest = points.reduce((a, b) => b.stayed > a.stayed ? b : a), all = time(last.at) - time(points[0].at);
  const verdict = last.step === "PAID" || far === 5 ? "They paid." : last.step === "TROUBLE" ? `Stopped: ${stepSays(last).toLowerCase()}.` : last.step === "SENT" ? `${stepSays(last)}.` : last.level < far ? `Got as far as ${LEVELS[far].toLowerCase()}, then turned back.` : "Was still at the furthest point when last seen.";
  // A long wait is wider than a short one, but never so wide that the rest is lost.
  const weight = points.map(({ stayed }, n) => n === points.length - 1 ? 1 : 1 + Math.log2(1 + stayed / 60_000)), whole = weight.reduce((a, b) => a + b, 0), plot = Math.max(0, width - SIDE - 12);
  let gone = 0;
  const xs = weight.map((one) => { const x = SIDE + gone / whole * plot; gone += one; return x; }), end = SIDE + plot, y = (n: number) => TOP + HIGH - n / 5 * HIGH;
  const now = picked ?? points.length - 1, shown = points[now], Icon = stepIcon(shown.step), tight = plot / points.length < 24;
  const line = points.map((one, n) => `${n ? `V${y(one.level)}` : `M${xs[0]} ${y(one.level)}`}H${xs[n + 1] ?? end}`).join("");
  return (
    <div className={css.journey}>
      <dl className={css.figures}><div><dt>Got as far as</dt><dd>{LEVELS[far]}</dd></div><div><dt>On NoLSAF</dt><dd>{lasted(all)}</dd></div>{longest.stayed ? <div><dt>Longest stop</dt><dd>{lasted(longest.stayed)}</dd></div> : null}</dl>
      <p className={css.verdict} data-kind={far === 5 ? "paid" : last.step === "TROUBLE" ? "stuck" : last.level < far ? "left" : undefined}>{verdict}</p>
      <div ref={box} className={css.climb} style={{ height: TOP + HIGH + FOOT }}>
        {width ? <>
          <svg width={width} height={TOP + HIGH + FOOT} aria-hidden>
            {LEVELS.map((name, n) => <g key={name}><line className={css.grid} x1={SIDE} x2={end} y1={y(n)} y2={y(n)} /><text x={0} y={y(n) + 4}>{name}</text></g>)}
            <path className={css.area} d={`${line}V${y(0)}H${SIDE}Z`} /><path className={css.line} d={line} />
            {/* Turning back is drawn in the colour of leaving. */}
            {points.map((one, n) => n && one.level < points[n - 1].level ? <line key={n} className={css.fall} x1={xs[n]} x2={xs[n]} y1={y(points[n - 1].level)} y2={y(one.level)} /> : null)}
            <line className={css.pick} x1={xs[now]} x2={xs[now]} y1={TOP} y2={TOP + HIGH} />
            <text x={SIDE} y={TOP + HIGH + 20}>{eatTime(points[0].at)}</text>{all >= 60_000 ? <text x={end} y={TOP + HIGH + 20} textAnchor="end">{eatTime(last.at)}</text> : null}
          </svg>
          {points.map((one, n) => <button key={n} type="button" className={css.dot} data-tight={tight || undefined} data-trouble={one.step === "TROUBLE" || undefined} aria-pressed={now === n} aria-label={`${stepSays(one)}, ${eatTime(one.at)}`} style={{ left: xs[n], top: y(one.level) }} onClick={() => setPicked(n)} onPointerEnter={() => setPicked(n)} onFocus={() => setPicked(n)} />)}
        </> : null}
      </div>
      <p className={css.at} data-trouble={shown.step === "TROUBLE" || undefined} role="status"><i aria-hidden><Icon /></i><span><b>{stepSays(shown)}</b>{now < points.length - 1 ? `Stayed ${lasted(shown.stayed)}` : "Last step"}</span><time dateTime={shown.at}>{eatTime(shown.at)}</time></p>
    </div>
  );
}
