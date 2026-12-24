"use client";

/** The heartbeat of the links: first visits rise above the line, people who came back hang below it. */
import { useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from "react";
import { dayLabel } from "@/lib/eventGraphs";
import { n, type People } from "./model";
import css from "./distribution.module.css";

export default function Pulse({ people: { line, step } }: { people: People }) {
  const [picked, setPicked] = useState<number | null>(null);
  // One scale for both sides, and the line sits where it leaves no empty half.
  const up = Math.max(0, ...line.map((d) => d.fresh)), down = Math.max(0, ...line.map((d) => d.back)), most = Math.max(1, up + down), last = line.length - 1, at = picked === null ? null : Math.min(picked, last);
  const sum = (key: "fresh" | "back" | "paid") => (at === null ? line.reduce((total, d) => total + d[key], 0) : line[at][key]);
  const when = at === null ? "" : `${step === 7 ? "Week from " : ""}${dayLabel(line[at].on)}`;
  const point = (e: PointerEvent<HTMLDivElement>) => { const box = e.currentTarget.getBoundingClientRect(); setPicked(Math.max(0, Math.min(last, Math.floor(((e.clientX - box.left) / box.width) * line.length)))); };
  const press = (e: KeyboardEvent) => { const move = { ArrowLeft: -1, ArrowRight: 1 }[e.key]; if (!move) return; e.preventDefault(); setPicked(Math.max(0, Math.min(last, (at ?? line.length) + move))); };
  return (
    <section className={css.card} aria-label="Pulse of the links">
      <header><h2>Pulse</h2><p className={css.now} aria-live="polite">{when ? <em>{when}</em> : null}<span><i data-is="fresh" /><b>{n(sum("fresh"))}</b> first time</span><span><i data-is="back" /><b>{n(sum("back"))}</b> came back</span><span><i data-is="paid" /><b>{n(sum("paid"))}</b> paid</span></p></header>
      <div className={css.pulse} style={{ "--base": up + down ? `${10 + (up / most) * 86}%` : "55%" } as CSSProperties} role="group" tabIndex={0} aria-label="Visitors by day. Use the arrow keys to read each one." onPointerMove={point} onPointerDown={point} onPointerLeave={(e) => { if (e.pointerType === "mouse") setPicked(null); }} onKeyDown={press} onBlur={() => setPicked(null)}>
        {line.map((d, i) => (
          <div key={d.on} aria-hidden data-on={i === at || undefined} style={{ "--up": d.fresh / most, "--down": d.back / most, animationDelay: `${i * 18}ms` } as CSSProperties}>
            <i data-is="fresh">{d.paid ? <u /> : null}</i><i data-is="back" />
          </div>
        ))}
      </div>
      <p className={css.dates} aria-hidden><span>{dayLabel(line[0].on)}</span><span>{step === 7 ? "This week" : "Today"}</span></p>
    </section>
  );
}
