"use client";

/**
 * NoLSAF's own income, from all seven sources, as one running line. Every
 * month or hour of the window stands on it, the quiet ones too; the one touched
 * is explained once underneath. Properties are the same story by place.
 */
import { useEffect, useRef, useState, type MouseEvent } from "react";
import Link from "next/link";
import { ArrowRight, RefreshCw, TrendingUp } from "lucide-react";
import { incomeNote, incomePoints, incomeStarts, shortMoney, type IncomePoint, type IncomeRange, type IncomeRow } from "@/lib/incomeLine";
import { SOURCE_ICONS } from "@/components/admin/reports/sourceIcons";
import { SOURCES, totalOf } from "@/lib/reportMoney";
import css from "./income-card.module.css";

type View = IncomeRange | "properties";
const VIEWS: Array<[View, string]> = [["months", "Months"], ["hours", "Hours"], ["properties", "Properties"]];
const WINDOWS: Record<IncomeRange, number[]> = { months: [3, 6, 12], hours: [6, 24, 48] };
const money = (value: number) => Math.round(value).toLocaleString("en-US");

/** Months open on this one; hours on the last that earned, as most hours are quiet. */
const opening = (range: IncomeRange, points: IncomePoint[]) => {
  const earned = range === "hours" ? points.map((p) => p.total > 0).lastIndexOf(true) : -1;
  return earned < 0 ? points.length - 1 : earned;
};

async function read(path: string, signal: AbortSignal): Promise<IncomeRow[]> {
  const res = await fetch(`/api/admin/revenue/${path}`, { credentials: "include", signal });
  const body = res.ok ? await res.json() : null;
  if (!Array.isArray(body)) throw new Error("income not read");
  return body;
}
/** A tour or a trip belongs to no listed property. */
const OF_PLACES = SOURCES.filter(({ key }) => key !== "tours" && key !== "transport");

export default function IncomeCard({ nonce }: { nonce: number }) {
  const [view, setView] = useState<View>("months");
  const [span, setSpan] = useState<Record<IncomeRange, number>>({ months: 6, hours: 24 });
  const [again, setAgain] = useState(0);
  const [data, setData] = useState<{ key: string; points: IncomePoint[] } | null>(null);
  const [failed, setFailed] = useState("");
  const [picked, setPicked] = useState<number | null>(null);
  const size = view === "properties" ? 5 : span[view];
  const key = `${view}-${size}`;

  useEffect(() => {
    const stop = new AbortController();
    (async () => {
      try {
        if (view === "properties") {
          const rows = await read(`properties?top=${size}`, stop.signal);
          setData({ key, points: rows.map((row) => ({ ...row, total: totalOf(row.income), short: row.label || "Property", long: row.label || "Property" })).filter((row) => row.total > 0) });
        } else {
          const now = new Date(), starts = incomeStarts(view, size, now);
          const rows = await read(`series?${new URLSearchParams({ from: starts[0].toISOString(), to: now.toISOString(), interval: view === "hours" ? "hour" : "month" })}`, stop.signal);
          setData({ key, points: incomePoints(view, starts, rows) });
        }
        setFailed("");
      } catch { if (!stop.signal.aborted) setFailed(key); }
    })();
    return () => stop.abort();
  }, [view, size, key, nonce, again]);

  // Figures of another view are never shown under this one.
  const points = data?.key === key ? data.points : null;
  const total = points?.reduce((sum, p) => sum + p.total, 0) ?? 0;
  const at = !points?.length ? 0 : picked !== null && picked < points.length ? picked : view === "properties" ? 0 : opening(view, points);
  const one = points?.[at];
  const choose = (next: View) => { setView(next); setPicked(null); };
  const window = view === "properties" ? "the properties that earned most, all time" : `last ${size} ${view}`;
  const note = !one ? "" : view === "properties" ? `${Math.round((one.total / total) * 100)}% of these ${points!.length === 1 ? "earnings" : `${points!.length} properties`}` : incomeNote(view, points!, at);

  return (
    <section className={css.card} aria-label="NoLSAF income">
      <header>
        <div className={css.sum}><i aria-hidden><TrendingUp /></i><p><b>{points ? `TSh ${money(total)}` : "TSh ..."}</b><span>NoLSAF income, {window}</span></p></div>
        <nav aria-label="Income view">
          <div role="group" aria-label="Show by">{VIEWS.map(([k, label]) => <button key={k} type="button" aria-pressed={view === k} onClick={() => choose(k)}>{label}</button>)}</div>
          {view === "properties" ? null : <div role="group" aria-label={`How many ${view}`}>{WINDOWS[view].map((n) => <button key={n} type="button" aria-pressed={size === n} aria-label={`${n} ${view}`} onClick={() => { setSpan({ ...span, [view]: n }); setPicked(null); }}>{n}</button>)}</div>}
        </nav>
      </header>

      {!points ? (failed === key
        ? <div className={css.rest} role="alert"><RefreshCw aria-hidden /><b>The income did not load</b><button type="button" onClick={() => { setFailed(""); setAgain((n) => n + 1); }}>Try again</button></div>
        : <div className={css.wait} role="status" aria-label="Loading income"><i /></div>)
        : view === "properties" ? (points.length ? <Places points={points} at={at} onPick={setPicked} /> : <div className={css.rest}><TrendingUp aria-hidden /><b>No property has earned yet</b></div>)
        : <Line key={key} points={points} at={at} onPick={setPicked} range={view} />}

      {points && total > 0 && one ? (
        <footer>
          <p aria-live="polite"><b>{one.short}, TSh {money(one.total)}</b><span>{note}</span></p>
          <ul>{(view === "properties" ? OF_PLACES : SOURCES).map(({ key: name, label }) => {
            const Icon = SOURCE_ICONS[name], value = one.income[name];
            return <li key={name} data-none={value > 0 ? undefined : ""}><i aria-hidden><Icon /></i><b>{money(value)}</b><span>{label}</span></li>;
          })}</ul>
        </footer>
      ) : points && total === 0 && view !== "properties" ? <footer className={css.none}><p><b>No income in the last {size} {view}</b><span>It shows here once any of the seven sources earns</span></p><Link href="/admin/bookings">See bookings<ArrowRight aria-hidden /></Link></footer> : null}
    </section>
  );
}

/** Drawn in real pixels, so the words keep their size on a phone. */
function Line({ points, at, onPick, range }: { points: IncomePoint[]; at: number; onPick: (i: number) => void; range: IncomeRange }) {
  const box = useRef<HTMLDivElement>(null);
  const [{ w, h }, setBox] = useState({ w: 0, h: 0 });
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const seen = new ResizeObserver(([entry]) => setBox({ w: Math.round(entry.contentRect.width), h: Math.round(entry.contentRect.height) }));
    seen.observe(el);
    return () => seen.disconnect();
  }, []);

  const last = points.length - 1, side = 30, floor = h - 42, top = 34;
  const gap = last ? (w - side * 2) / last : 0, most = Math.max(...points.map((p) => p.total)), few = points.length <= 12;
  const x = (i: number) => side + i * gap, y = (i: number) => (most ? floor - (points[i].total / most) * (floor - top) : floor);
  const best = most ? points.findIndex((p) => p.total === most) : -1;
  // Flat at every step, so the curve never dips under a zero or over the best one.
  const line = points.reduce((d, _, i) => (i ? `${d}C${x(i - 1) + gap / 2} ${y(i - 1)} ${x(i) - gap / 2} ${y(i)} ${x(i)} ${y(i)}` : `M${x(0)} ${y(0)}`), "");
  const every = Math.max(1, Math.ceil((range === "months" ? 36 : 46) / Math.max(1, gap)));
  const named = (i: number) => i === at || (i % every === last % every && Math.abs(i - at) >= every);
  const worth = (i: number) => points[i].total > 0 && (i === at || (i === best && (gap * Math.abs(i - at) > 46)) || (few && gap >= 46));
  const pick = (e: MouseEvent) => { const left = box.current?.getBoundingClientRect().left ?? 0; onPick(Math.max(0, Math.min(last, Math.round((e.clientX - left - side) / Math.max(1, gap))))); };

  return (
    <div className={css.line} ref={box}>
      <input type="range" min={0} max={last} value={at} onChange={(e) => onPick(Number(e.target.value))} aria-label={range === "months" ? "Month" : "Hour"} aria-valuetext={`${points[at].long}, TSh ${money(points[at].total)}`} />
      {w > 0 ? (
        <svg width={w} height={h} onClick={pick} aria-hidden>
          <path d={`M${side} ${floor}H${x(last)}`} className={css.floor} />
          {most ? <><path d={`${line}V${floor}H${side}Z`} className={css.under} /><path d={line} className={css.run} /><path d={line} className={css.light} pathLength={1} /><path d={`M${x(at)} ${y(at)}V${floor}`} className={css.drop} /></> : <path d={`M${side} ${floor}H${x(last)}`} className={css.light} pathLength={1} />}
          <circle cx={x(last)} cy={y(last)} r={11} className={css.now} />
          {points.map((p, i) => (few || i === at || i === last || p.total ? <circle key={p.label} cx={x(i)} cy={y(i)} r={i === at ? 6.5 : p.total ? 5 : 3.5} data-at={i === at || undefined} data-some={p.total > 0 || undefined} className={css.stop} /> : null))}
          {points.map((p, i) => (worth(i) ? <text key={p.label} x={x(i)} y={y(i) - 14} className={css.worth}>{shortMoney(p.total)}</text> : null))}
          {points.map((p, i) => (named(i) ? <text key={p.label} x={x(i)} y={h - 18} data-at={i === at || undefined}>{p.short}</text> : null))}
          {at === last || last % every === 0 || named(last) ? <text x={x(last)} y={h - 3} className={css.soft}>{range === "months" ? "so far" : "now"}</text> : null}
        </svg>
      ) : null}
    </div>
  );
}

function Places({ points, at, onPick }: { points: IncomePoint[]; at: number; onPick: (i: number) => void }) {
  return (
    <ol className={css.places}>{points.map((p, i) => (
      <li key={i}><button type="button" aria-pressed={i === at} onClick={() => onPick(i)}>
        <i aria-hidden>{i + 1}</i><span>{p.short}</span><b>TSh {money(p.total)}</b>
        <em aria-hidden style={{ width: `${Math.max(2, (p.total / points[0].total) * 100)}%` }} />
      </button></li>
    ))}</ol>
  );
}
