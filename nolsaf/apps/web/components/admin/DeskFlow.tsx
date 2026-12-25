"use client";

// The figures of a desk as one smooth line. How high the line stands at a stop is
// the figure itself, so a drop, a climb or a pile of waiting work can be seen
// before it is read. A light runs along it the way the work goes.

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import css from "./desk-flow.module.css";

export type FlowStop = {
  name: string; value: string; detail: string; Icon: LucideIcon;
  /** 0 to 1: how high the line stands here. */
  level: number;
  need?: boolean; on?: boolean; onPick?: () => void;
};
/** Something that stands on the line, from 0 at the first stop to 1 at the last. */
export type FlowRider = { key: string; at: number; node: ReactNode };

const H = 78, TOP = 20, BOTTOM = 60;
const yOf = (level: number) => BOTTOM - Math.min(1, Math.max(0, level)) * (BOTTOM - TOP);
const ease = (t: number) => 3 * t * t - 2 * t * t * t;

/** The words under each stop. A stop with `onPick` filters the list, picture and all. */
export function FlowWords({ stops }: { stops: Array<Omit<FlowStop, "level">> }) {
  return (
    <ul className={css.words}>
      {stops.map(({ name, value, detail, need, on, onPick }) => {
        const words = <><b>{value}</b><span>{name}</span><small title={detail}>{detail}</small></>;
        return <li key={name} data-need={need || undefined}>{onPick ? <button type="button" aria-pressed={Boolean(on)} onClick={onPick}>{words}</button> : <div>{words}</div>}</li>;
      })}
    </ul>
  );
}

export default function DeskFlow({ label, stops, riders = [] }: { label: string; stops: FlowStop[]; riders?: FlowRider[] }) {
  const box = useRef<HTMLDivElement>(null), [wide, setWide] = useState(1000), id = useId();
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const watch = new ResizeObserver(([entry]) => setWide(Math.max(200, Math.round(entry.contentRect.width))));
    watch.observe(el);
    return () => watch.disconnect();
  }, []);

  const each = wide / stops.length, xOf = (i: number) => each * (i + 0.5), ys = stops.map((stop) => yOf(stop.level));
  // Each bend leaves and arrives level, so the line never overshoots a figure.
  const bends = ys.slice(1).map((y, i) => ` C${xOf(i) + each / 2} ${ys[i]} ${xOf(i) + each / 2} ${y} ${xOf(i + 1)} ${y}`).join("");
  const line = `M0 ${ys[0]} H${xOf(0)}${bends} H${wide}`;
  const place = (at: number) => { const whole = Math.min(0.9999, Math.max(0, at)) * (stops.length - 1), i = Math.floor(whole), t = whole - i, bend = 1.5 * t * (1 - t) + t * t * t; return { left: xOf(i) + each * bend, top: ys[i] + (ys[i + 1] - ys[i]) * ease(t) }; };
  return (
    <div className={css.flow} role="group" aria-label={label}>
      <div className={css.plot} ref={box} style={{ height: H }}>
        <svg width={wide} height={H} viewBox={`0 0 ${wide} ${H}`} aria-hidden>
          <defs>
            <linearGradient id={`${id}l`}><stop offset="0" stopColor="#7fcfb9" /><stop offset=".45" stopColor="#02665e" /><stop offset="1" stopColor="#4a9fb8" /></linearGradient>
            <linearGradient id={`${id}f`} x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="#8fd3c1" stopOpacity=".42" /><stop offset="1" stopColor="#8fd3c1" stopOpacity="0" /></linearGradient>
          </defs>
          <path d={`${line} V${H} H0Z`} fill={`url(#${id}f)`} />
          <path className={css.line} d={line} stroke={`url(#${id}l)`} />
          <path className={css.light} d={line} pathLength={100} />
        </svg>
        {stops.map(({ name, Icon, need, on }, i) => <i key={name} className={css.stop} data-need={need || undefined} data-on={on || undefined} style={{ left: `${((i + 0.5) / stops.length) * 100}%`, top: ys[i] }} aria-hidden><Icon /></i>)}
        {riders.map(({ key, at, node }) => <span key={key} className={css.rider} style={place(at)}>{node}</span>)}
      </div>
      <FlowWords stops={stops} />
    </div>
  );
}
