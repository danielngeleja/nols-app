"use client";

// The Tour packages picture: one sample day as an arch, from morning on the left to
// evening on the right. Each activity is a part of the arch in the colour of its time
// range; the open one swells and shows its name and time under the arch. It moves to
// the next activity every few seconds while it is on the screen, and waits while
// somebody points at it. It stands inside a link, so it holds no buttons of its own.

import { Binoculars, Coffee, Sunset, Utensils } from "lucide-react";
import css from "./services-we-run.module.css";
import useGentleTurn from "./useGentleTurn";

// `share` is the part of the arch, close to the length of the activity but never too thin to see.
const DAY = [
  { part: "dawn", Icon: Coffee, name: "Breakfast", range: "07:00-08:00", share: 1.3 },
  { part: "morning", Icon: Binoculars, name: "Game drive", range: "09:00-12:30", share: 3.1 },
  { part: "midday", Icon: Utensils, name: "Bush lunch", range: "13:00-14:00", share: 1.3 },
  { part: "evening", Icon: Sunset, name: "Sundowner", range: "17:00-18:30", share: 1.8 },
];

const X = 95, Y = 122, RADIUS = 82;
const point = (degrees: number) => {
  const angle = (degrees * Math.PI) / 180;
  return `${(X - RADIUS * Math.cos(angle)).toFixed(1)} ${(Y - RADIUS * Math.sin(angle)).toFixed(1)}`;
};
const TOTAL = DAY.reduce((sum, { share }) => sum + share, 0);
const ARCS = DAY.map(({ share }, i) => {
  const from = (DAY.slice(0, i).reduce((sum, stop) => sum + stop.share, 0) / TOTAL) * 180;
  return `M${point(from + 1.5)} A${RADIUS} ${RADIUS} 0 0 1 ${point(from + (share / TOTAL) * 180 - 1.5)}`;
});

export default function SunDay() {
  const { root, step: open, setStep: setOpen, setHeld } = useGentleTurn(DAY.length, 3500, 1);
  const { part, Icon, name, range } = DAY[open];
  return (
    <g ref={root} onPointerLeave={() => setHeld(false)}>
      <path className={css.ground} d="M4 134 H186" />
      {DAY.map((stop, i) => (
        <path
          key={stop.part}
          className={css.arc}
          data-part={stop.part}
          data-open={i === open}
          d={ARCS[i]}
          onPointerEnter={(event) => { if (event.pointerType === "mouse") { setHeld(true); setOpen(i); } }}
        />
      ))}
      <g key={part} className={css.now} data-part={part}>
        <Icon className={css.nowIcon} x={X - 13} y={62} width={26} height={26} strokeWidth={1.9} />
        <text className={css.nowName} x={X} y={107}>{name}</text>
        <text className={css.nowRange} x={X} y={124}>{range}</text>
      </g>
    </g>
  );
}
