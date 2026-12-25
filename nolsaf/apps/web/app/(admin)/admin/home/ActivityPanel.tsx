"use client";

import Link from "next/link";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ArrowRight, Lock } from "lucide-react";
import { COUNTRY_DOTS, MAP_H, MAP_W, flowBands, mapX, mapY, placeActivity, type WaitingListing } from "@/lib/tanzaniaActivity";
import styles from "./activity-panel.module.css";

export type RevenueStream = { key: string; label: string; nolsafRevenue: number };
export type RevenueState = { state: "loading" } | { state: "locked" } | { state: "error" } | { state: "ok"; total: number; streams: RevenueStream[] };
type Count = { key: string; value: number | null | undefined; label: string; hint?: string; live?: boolean };
type Row = { key: string; name: string; count: number | null; href: string; note: string; points: Array<{ lon: number; lat: number }>; waiting?: boolean };

/** Names only, for the shape shown before the finance code is given. */
const STREAMS = ["Accommodation", "Tours", "Transport", "Group stay", "Subscriptions", "Long stay", "Event hire"];
const ROW = 30;
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const tsh = (value: number) => `TSh ${Math.round(value).toLocaleString("en-US")}`;
const useIsoLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

/** The map wired to its regions, the money as streams into one total, and four counts. */
export default function ActivityPanel({ days, regions, waiting, waitingCount, waitingHref, revenue, onRetryRevenue, counts }: {
  days: number; regions: Array<{ regionName: string; bookings: number }> | null; waiting: WaitingListing[]; waitingCount: number; waitingHref: string;
  revenue: RevenueState; onRetryRevenue: () => void; counts: Count[];
}) {
  return (
    <section className={styles.panel} aria-label={`Activity and revenue, last ${days} days`}>
      <div className={styles.halves}>
        <Places days={days} regions={regions} waiting={waiting} waitingCount={waitingCount} waitingHref={waitingHref} />
        <Money days={days} revenue={revenue} onRetry={onRetryRevenue} />
      </div>
      <dl className={styles.counts}>
        {counts.map((count) => (
          <div key={count.key} title={count.hint}>
            <dd data-quiet={count.value ? undefined : ""}>{count.value ?? "…"}</dd>
            <dt>{count.label}{count.live && count.value ? <i aria-hidden /> : null}</dt>
          </div>
        ))}
      </dl>
    </section>
  );
}

function Places({ days, regions, waiting, waitingCount, waitingHref }: {
  days: number; regions: Array<{ regionName: string; bookings: number }> | null; waiting: WaitingListing[]; waitingCount: number; waitingHref: string;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState<string | null>(null);
  const [resting, setResting] = useState(false);
  const [wires, setWires] = useState<string[]>([]);

  const { rows, more } = useMemo(() => {
    const { ranked, elsewhere, total, waitingAt } = placeActivity(regions ?? [], waiting);
    const list: Row[] = ranked.slice(0, 5).map(({ region, bookings, rawName }) => ({
      key: region.key, name: region.name, count: bookings, points: [region],
      href: `/admin/bookings/insights?region=${encodeURIComponent(rawName)}&days=${days}`,
      note: `${plural(bookings, "booking", "bookings")}, ${Math.round((bookings / total) * 100)}% of all`,
    }));
    const rest = total - list.reduce((sum, row) => sum + (row.count ?? 0), 0);
    if (waitingCount > 0) {
      const named = waiting.slice(0, 2).map((item) => `${item.title}, ${item.days === 0 ? "today" : plural(item.days, "day", "days")}`);
      list.push({
        key: "waiting", name: `${waitingCount} to review`, count: null, points: waitingAt, href: waitingHref, waiting: true,
        note: named.length ? `${named.join(". ")}${waitingCount > named.length ? `. And ${waitingCount - named.length} more` : ""}` : "Open the listings that wait",
      });
    }
    return { rows: list, more: rest > 0 ? `${plural(rest, "booking", "bookings")} in other places${elsewhere ? `, ${elsewhere} with no known region` : ""}` : "" };
  }, [regions, waiting, waitingCount, waitingHref, days]);

  const now = rows.find((row) => row.key === active) ?? rows[0] ?? null;
  const nowKey = now?.key ?? "";
  const order = rows.map((row) => row.key).join();
  const top = Math.max(1, ...rows.map((row) => row.count ?? 0));

  // Rests while the admin points at it, and for people who prefer less movement.
  useEffect(() => {
    const keys = order.split(",");
    if (resting || keys.length < 2 || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const timer = window.setTimeout(() => setActive(keys[(keys.indexOf(nowKey) + 1) % keys.length]), 3600);
    return () => window.clearTimeout(timer);
  }, [order, nowKey, resting]);

  // The wire is measured from the page, so it holds at every width.
  useIsoLayoutEffect(() => {
    const area = box.current;
    if (!area) return;
    const draw = () => {
      const frame = area.getBoundingClientRect();
      const row = area.querySelector<HTMLElement>(`[data-row="${nowKey}"]`)?.getBoundingClientRect();
      if (!row) return setWires([]);
      const x2 = row.left - frame.left, y2 = row.top + row.height / 2 - frame.top;
      setWires([...area.querySelectorAll<SVGCircleElement>(`[data-spot="${nowKey}"]`)].map((spot) => {
        const at = spot.getBoundingClientRect();
        const x1 = at.right - frame.left, y1 = at.top + at.height / 2 - frame.top;
        const bend = Math.max(16, (x2 - x1) * 0.45);
        return `M${x1.toFixed(1)} ${y1.toFixed(1)}C${(x1 + bend).toFixed(1)} ${y1.toFixed(1)} ${(x2 - bend).toFixed(1)} ${y2.toFixed(1)} ${x2.toFixed(1)} ${y2.toFixed(1)}`;
      }));
    };
    draw();
    const observer = new ResizeObserver(draw);
    observer.observe(area);
    return () => observer.disconnect();
  }, [nowKey, order]);

  const rest = { onPointerEnter: () => setResting(true), onPointerLeave: () => setResting(false), onFocus: () => setResting(true), onBlur: () => setResting(false) };
  return (
    <div className={styles.half}>
      <h2>Where guests book <span>{days} days</span></h2>
      <div className={styles.places} ref={box} {...rest}>
        <svg viewBox={`0 0 ${MAP_W} ${MAP_H}`} className={styles.map} aria-hidden>
          <path d={COUNTRY_DOTS} />
          {rows.flatMap((row) => row.points.map((point, i) => (
            <circle
              key={`${row.key}-${i}`} data-spot={row.key} data-waiting={row.waiting || undefined} data-now={row.key === nowKey || undefined}
              cx={mapX(point.lon) + (row.waiting ? 5 : 0)} cy={mapY(point.lat) - (row.waiting ? 5 : 0)} r={row.waiting ? 4.5 : 4 + Math.sqrt((row.count ?? 0) / top) * 8}
              onPointerEnter={() => setActive(row.key)}
            />
          )))}
        </svg>
        {rows.length ? (
          <ul>
            {rows.map((row) => (
              <li key={row.key}>
                <Link href={row.href} data-row={row.key} data-waiting={row.waiting || undefined} data-now={row.key === nowKey || undefined} title={row.note} onPointerEnter={() => setActive(row.key)} onFocus={() => setActive(row.key)}>
                  <span>{row.name}</span>{row.count != null ? <b>{row.count}</b> : <ArrowRight aria-hidden />}
                </Link>
              </li>
            ))}
          </ul>
        ) : <p className={styles.quiet}>{regions ? "No bookings yet" : "Reading the map"}</p>}
        <svg className={styles.wires} data-waiting={now?.waiting || undefined} aria-hidden>
          {wires.map((wire, i) => <path key={`${nowKey}-${i}`} d={wire} pathLength={1} />)}
        </svg>
      </div>
      <p className={styles.note}>{now ? now.note : ""}{more && !now?.waiting ? <span>{more}</span> : null}</p>
    </div>
  );
}

function Money({ days, revenue, onRetry }: { days: number; revenue: RevenueState; onRetry: () => void }) {
  const open = revenue.state === "ok";
  const streams = open ? revenue.streams : STREAMS.map((label) => ({ key: label, label, nolsafRevenue: 0 }));
  const bands = flowBands(streams.map((stream) => stream.nolsafRevenue), ROW, 46);
  const height = streams.length * ROW;
  return (
    <div className={styles.half}>
      <h2>What NoLSAF earned <span>{days} days</span></h2>
      <div className={styles.flow} data-open={open || undefined} style={{ height }}>
        <ul>
          {streams.map((stream, i) => (
            <li key={stream.label} style={{ height: ROW }} data-quiet={open && !stream.nolsafRevenue ? "" : undefined} title={open ? `${stream.label}: ${tsh(stream.nolsafRevenue)}` : undefined}>
              <span>{stream.label}</span>{open && stream.nolsafRevenue ? <b>{bands[i].share}%</b> : null}
            </li>
          ))}
        </ul>
        <svg viewBox={`0 0 100 ${height}`} preserveAspectRatio="none" style={{ height }} aria-hidden>
          {/* Dry streams first, so none is drawn across a green one. */}
          {bands.map((band, i) => ({ band, i })).sort((a, b) => Number(a.band.width > 0) - Number(b.band.width > 0)).map(({ band, i }) => {
            const d = `M0 ${band.from}C55 ${band.from} 45 ${band.to} 100 ${band.to}`;
            return (
              <g key={streams[i].label}>
                <path d={d} data-earned={band.width ? "" : undefined} style={{ strokeWidth: band.width || 2, strokeOpacity: band.width ? Math.max(0.35, 1 - i * 0.13) : 1 }} />
                {band.width ? <path d={d} className={styles.light} style={{ animationDelay: `-${i * 0.5}s` }} /> : null}
              </g>
            );
          })}
        </svg>
        <div className={styles.end}>
          {revenue.state === "ok" ? (
            <Link href="/admin/finance" title="Open finance"><b>{tsh(revenue.total)}</b><span>{revenue.total > 0 ? "Open finance" : "Nothing earned yet"} <ArrowRight aria-hidden /></span></Link>
          ) : revenue.state === "locked" ? (
            <button type="button" onClick={() => window.dispatchEvent(new CustomEvent("finance-grant-required"))} title="The total stays hidden until you give your finance code">
              <i><Lock aria-hidden /></i><span><b>Unlock</b>Finance code</span>
            </button>
          ) : revenue.state === "error" ? (
            <button type="button" onClick={onRetry}><span><b>Not loaded</b>Try again</span></button>
          ) : <span className={styles.quiet}>Reading</span>}
        </div>
      </div>
    </div>
  );
}
