"use client";

/** The channels around the link they carry: the bigger the circle, the more guests came that way. */
import { useState, type CSSProperties } from "react";
import { CalendarCheck, Eye, Globe, MousePointerClick } from "lucide-react";
import { sourceName } from "@/lib/eventGraphs";
import { CHANNEL } from "../channels";
import { n, type SourceRow } from "../model";
import Road from "../Road";
import css from "./visitors.module.css";

const USUAL = ["whatsapp", "instagram", "facebook", "tiktok", "qr", "search"];
const looked = (r: SourceRow) => r.propertyOpens + (r.tourOpens ?? 0), booked = (r: SourceRow) => r.bookings + r.reservations + (r.tourBookings ?? 0);

export default function Orbit({ sources }: { sources: SourceRow[] }) {
  const [chosen, setChosen] = useState<string | null>(null);
  const quiet = USUAL.filter((s) => !sources.some((r) => r.source === s)).slice(0, Math.max(0, 6 - sources.length));
  const rows: SourceRow[] = [...sources, ...quiet.map((source) => ({ source, opens: 0, propertyOpens: 0, bookings: 0, reservations: 0 }))];
  const all = rows.reduce((sum, r) => sum + r.opens, 0), most = Math.max(1, ...rows.map((r) => r.opens));
  const picked = rows.find((r) => r.source === chosen), sum = (of: (r: SourceRow) => number) => (picked ? of(picked) : rows.reduce((total, r) => total + of(r), 0));
  // Busy and quiet channels take turns around the circle, so the big ones are not side by side.
  const half = Math.ceil(rows.length / 2), turns = rows.map((_, i) => rows[i % 2 ? half + (i - 1) / 2 : i / 2]);
  const spots = turns.map((row, i) => { const angle = -Math.PI / 2 + Math.PI / rows.length + (i / rows.length) * 2 * Math.PI; return { row, x: 50 + Math.cos(angle) * 38, y: 48 + Math.sin(angle) * 36 }; });
  return (
    <section className={css.card} aria-label="The channels guests came from">
      <header><h2>What carries the links</h2>{picked ? <button type="button" onClick={() => setChosen(null)}>Show all</button> : null}</header>
      <div className={css.orbit} data-chosen={chosen !== null || undefined}>
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
          <ellipse cx="50" cy="48" rx="38" ry="36" />
          {spots.map(({ row, x, y }) => <g key={row.source} data-quiet={!row.opens || undefined} data-on={row.source === chosen || undefined}><path d={`M${x} ${y}L50 48`} style={{ strokeWidth: row.opens ? 2 + (row.opens / most) * 10 : 1 }} />{row.opens ? <path d={`M${x} ${y}L50 48`} className={css.light} /> : null}</g>)}
        </svg>
        <p className={css.hub} style={{ "--share": `${picked && all ? Math.round((picked.opens / all) * 100) : all ? 100 : 0}%` } as CSSProperties}><span><b>{picked ? `${all ? Math.round((picked.opens / all) * 100) : 0}%` : n(all)}</b>{picked ? "of all" : "opened"}</span></p>
        {spots.map(({ row, x, y }, i) => {
          const Icon = CHANNEL[row.source] ?? Globe, size = row.opens ? 44 + Math.sqrt(row.opens / most) * 28 : 38;
          return <button key={row.source} type="button" aria-pressed={chosen === row.source} data-quiet={!row.opens || undefined} onClick={() => setChosen(chosen === row.source ? null : row.source)} aria-label={`${sourceName(row.source)}: opened ${n(row.opens)} times, ${n(booked(row))} booked`} style={{ left: `${x}%`, top: `${y}%`, "--size": `${size}px`, animationDelay: `${i * 60}ms` } as CSSProperties}>
            <i aria-hidden><Icon />{row.opens ? <b>{n(row.opens)}</b> : null}</i><span>{sourceName(row.source)}</span>
          </button>;
        })}
      </div>
      <p className={css.what}>{picked ? sourceName(picked.source) : "All channels"}</p>
      <Road name={`What guests did from ${picked ? sourceName(picked.source) : "all channels"}`} steps={[{ Icon: picked ? CHANNEL[picked.source] ?? Globe : Globe, value: null, label: picked ? sourceName(picked.source) : "All channels", reached: sum((r) => r.opens) > 0 }, { Icon: MousePointerClick, value: sum((r) => r.opens), label: "opened" }, { Icon: Eye, value: sum(looked), label: "looked" }, { Icon: CalendarCheck, value: sum(booked), label: "booked" }]} />
      {sources.length ? <p className={css.note}>By the first way each guest came. Not known: the link showed no origin.</p> : null}
    </section>
  );
}
