"use client";

// People on NoLSAF, read like a market: a candle for each stretch of time, and
// under it who paid (up) and who left (down). Choosing a road beside it changes the chart.

import { useMemo, useState, type PointerEvent } from "react";
import { LANES, SENT, STOPS, TROUBLE_KEYS, TROUBLES, type Market as Data, type Group } from "./steps";
import { useWidth } from "./useWidth";
import css from "./market.module.css";

const AXIS = 50, TOP = 14, HIGH = 268, GAP = 26, LOW = 104, FOOT = 24, TALL = TOP + HIGH + GAP + LOW + FOOT;
const number = (n: number) => n.toLocaleString("en-US");
const sum = (rows: Group[], keep: (row: Group) => boolean) => rows.reduce((total, row) => keep(row) ? total + row.visits : total, 0);
const clock = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Africa/Dar_es_Salaam" }), day = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "Africa/Dar_es_Salaam" });
const DAY = 86_400_000;

/** What ended the visits at one stop, the most common first. */
export function causes(rows: Group[], stop: number): Array<{ trouble: number; says: string; visits: number }> {
  const ended = rows.filter((row) => row.reached === stop && !row.here && row.trouble !== SENT);
  return [0, ...TROUBLE_KEYS.map((_, n) => n + 1)].map((trouble) => ({ trouble, says: trouble ? TROUBLES[TROUBLE_KEYS[trouble - 1]].says : "Left on their own", visits: sum(ended, (row) => row.trouble === trouble) })).filter(({ visits }) => visits).sort((a, b) => b.visits - a.visits);
}

/** Round numbers to read the height by: 0, 5, 10 and so on. */
function ticks(low: number, high: number): number[] {
  const rough = Math.max(1, (high - low) / 4), ten = 10 ** Math.floor(Math.log10(rough)), step = Math.max(1, ([1, 2, 5, 10].find((n) => n * ten >= rough) ?? 10) * ten), out: number[] = [];
  for (let n = Math.ceil(low / step) * step; n <= high; n += step) out.push(n);
  return out;
}

export function Chart({ data, rows, live }: { data: Data; /** Of the road on show. */ rows: Group[]; live: boolean }) {
  const [box, width] = useWidth(), [at, setAt] = useState<{ n: number; y: number } | null>(null);
  const view = useMemo(() => {
    const plot = width - AXIS;
    if (plot < 80 || !data.candles.length) return null;
    // On a narrow screen neighbours become one candle, as a shorter scale would.
    const join = data.line ? 1 : Math.max(1, Math.ceil(data.candles.length * 7 / plot)), size = data.size * join;
    const bars = Array.from({ length: Math.ceil(data.candles.length / join) }, (_, n) => {
      const part = data.candles.slice(n * join, (n + 1) * join), end = part[part.length - 1];
      return { time: part[0][0], until: end[0] + data.size, start: part[0][1], high: Math.max(...part.map((one) => one[2])), low: Math.min(...part.map((one) => one[3])), end: end[4], paid: 0, left: 0, stuck: 0, sent: 0 };
    });
    for (const row of rows) {
      const bar = bars[Math.floor((row.slot - bars[0].time) / size)];
      if (bar && !row.here) bar[row.reached === 5 ? "paid" : row.trouble === SENT ? "sent" : row.trouble ? "stuck" : "left"] += row.visits;
    }
    // The newest candle stands at the right edge. Early in the day there is room before it.
    const step = plot / Math.max(bars.length, data.line ? 2 : 30), x = (n: number) => plot - (bars.length - n - .5) * step;
    const most = Math.max(4, ...bars.map(({ high }) => high)), least = Math.min(...bars.map(({ low }) => low)), floor = least > most * .5 ? Math.floor(least * .9) : 0, roof = most + Math.max(1, (most - floor) * .08);
    const y = (n: number) => TOP + HIGH - (n - floor) / (roof - floor) * HIGH;
    const up = Math.max(1, ...bars.map(({ paid }) => paid)), down = Math.max(1, ...bars.map(({ left, stuck }) => left + stuck)), one = (LOW - 2) / (up + down), zero = TOP + HIGH + GAP + up * one;
    const every = Math.max(1, Math.ceil(86 / step)), line = bars.map(({ end }, n) => `${x(n).toFixed(1)} ${y(end).toFixed(1)}`).join("L");
    return { plot, bars, step, x, y, ticks: ticks(floor, most), one, zero, every, line, up, down, floor, roof };
  }, [data, rows, width]);

  const last = view?.bars[view.bars.length - 1], chosen = at && view?.bars[at.n] ? view.bars[at.n] : null, shown = chosen ?? last;
  const when = (time: number) => data.size >= DAY ? day.format(time) : data.size >= 3_600_000 ? `${day.format(time)}, ${clock.format(time)}` : clock.format(time);
  const move = (event: PointerEvent<HTMLDivElement>) => {
    if (!view) return;
    const place = event.currentTarget.getBoundingClientRect(), n = Math.round(view.bars.length - .5 - (view.plot - (event.clientX - place.left)) / view.step);
    setAt(n >= 0 && n < view.bars.length ? { n, y: event.clientY - place.top } : null);
  };
  const total = (kind: "paid" | "left" | "stuck" | "sent") => chosen ? chosen[kind] : view?.bars.reduce((all, bar) => all + bar[kind], 0) ?? 0;
  const tag = last && view ? view.y(last.end) : 0, body = view ? Math.max(2, Math.min(15, view.step * .66)) : 0;
  return (
    <div className={css.chart}>
      <div className={css.read}>
        <p><b>{last ? number(shown!.end) : 0}</b>{data.line ? "visits" : chosen ? "people" : live ? "tracked now" : "at the end"}{chosen ? <span>{when(chosen.time)}{data.line ? "" : ` to ${clock.format(chosen.until)}`}</span> : null}</p>
        {shown && !data.line ? <dl><div><dt>Start</dt><dd>{number(chosen ? shown.start : view!.bars[0].start)}</dd></div><div><dt>High</dt><dd>{number(chosen ? shown.high : Math.max(...view!.bars.map(({ high }) => high)))}</dd></div><div><dt>Low</dt><dd>{number(chosen ? shown.low : Math.min(...view!.bars.map(({ low }) => low)))}</dd></div></dl> : null}
        <ul><li data-kind="paid"><b>{number(total("paid"))}</b>paid</li>{total("sent") ? <li data-kind="sent"><b>{number(total("sent"))}</b>request or trip cost done</li> : null}<li data-kind="left"><b>{number(total("left"))}</b>left</li><li data-kind="stuck"><b>{number(total("stuck"))}</b>stopped by a problem</li></ul>
      </div>
      <div ref={box} className={css.plot} style={{ height: TALL }} onPointerMove={move} onPointerDown={move} onPointerLeave={() => setAt(null)}>
        {view && last ? (
          <svg width={width} height={TALL} role="img" aria-label={`${last.end} ${data.line ? "visits on the last day" : "people now"}, ${total("paid")} paid, ${total("left") + total("stuck")} left`}>
            {view.ticks.map((n) => <g key={n}><line className={css.grid} x1={0} x2={view.plot} y1={view.y(n)} y2={view.y(n)} /><text x={view.plot + 9} y={view.y(n) + 4}>{number(n)}</text></g>)}
            {view.bars.map((bar, n) => (view.bars.length - 1 - n) % view.every === 0 ? <g key={bar.time}><line className={css.grid} x1={view.x(n)} x2={view.x(n)} y1={TOP} y2={TALL - FOOT} /><text x={Math.min(Math.max(view.x(n), 30), view.plot - 4)} y={TALL - 6} textAnchor="middle">{data.size >= 3_600_000 ? day.format(bar.time) : clock.format(bar.time)}</text></g> : null)}
            {data.line ? <><path className={css.area} d={`M${view.x(0)} ${view.y(view.floor)}L${view.line}L${view.x(view.bars.length - 1)} ${view.y(view.floor)}Z`} /><path className={css.line} d={`M${view.line}`} /></> : view.bars.map((bar, n) => {
              const head = view.y(Math.max(bar.start, bar.end)), foot = view.y(Math.min(bar.start, bar.end));
              return <g key={bar.time} className={css.candle} data-way={bar.end < bar.start ? "down" : bar.end > bar.start ? "up" : undefined}><line x1={view.x(n)} x2={view.x(n)} y1={view.y(bar.high)} y2={view.y(bar.low)} /><rect x={view.x(n) - body / 2} y={head} width={body} height={Math.max(2, foot - head)} rx={body > 6 ? 1.5 : 0} /></g>;
            })}
            <line className={css.zero} x1={0} x2={view.plot} y1={view.zero} y2={view.zero} />
            {view.bars.map((bar, n) => <g key={bar.time}>
              {bar.paid ? <rect data-kind="paid" x={view.x(n) - body / 2} y={view.zero - bar.paid * view.one} width={body} height={bar.paid * view.one} /> : null}
              {bar.left ? <rect data-kind="left" x={view.x(n) - body / 2} y={view.zero} width={body} height={bar.left * view.one} /> : null}
              {bar.stuck ? <rect data-kind="stuck" x={view.x(n) - body / 2} y={view.zero + bar.left * view.one} width={body} height={bar.stuck * view.one} /> : null}
            </g>)}
            <text x={view.plot + 9} y={view.zero - 6}>Paid</text><text x={view.plot + 9} y={view.zero + 15}>Left</text>
            {live ? <line className={css.now} x1={0} x2={view.plot} y1={tag} y2={tag} /> : null}
            {live && !data.line ? <circle className={css.beat} cx={view.x(view.bars.length - 1)} cy={tag} r={4} /> : null}
            <g className={css.tag}><rect x={view.plot + 3} y={tag - 11} width={AXIS - 5} height={22} rx={4} /><text x={view.plot + AXIS / 2} y={tag + 4.5} textAnchor="middle">{number(last.end)}</text></g>
            {at && chosen ? <g className={css.cross}><line x1={view.x(at.n)} x2={view.x(at.n)} y1={TOP} y2={TALL - FOOT} />{at.y > TOP && at.y < TOP + HIGH ? <><line x1={0} x2={view.plot} y1={at.y} y2={at.y} /><rect x={view.plot + 3} y={at.y - 10} width={AXIS - 5} height={20} rx={4} /><text x={view.plot + AXIS / 2} y={at.y + 4} textAnchor="middle">{number(Math.max(0, Math.round(view.floor + (TOP + HIGH - at.y) / HIGH * (view.roof - view.floor))))}</text></> : null}</g> : null}
          </svg>
        ) : null}
      </div>
    </div>
  );
}

function Spark({ data, rows, stop }: { data: Data; rows: Group[]; stop: number }) {
  const points = 24, from = data.candles[0]?.[0] ?? 0, span = Math.max(1, (data.candles[data.candles.length - 1]?.[0] ?? 0) + data.size - from), counts = Array<number>(points).fill(0);
  for (const row of rows) if (row.reached >= stop) { const n = Math.floor((row.slot - from) / span * points); if (n >= 0 && n < points) counts[n] += row.visits; }
  const high = Math.max(1, ...counts);
  return <svg className={css.spark} viewBox="0 0 92 24" aria-hidden><path d={`M${counts.map((n, i) => `${(i * 4).toFixed(0)} ${(22 - n / high * 20).toFixed(1)}`).join("L")}`} /></svg>;
}

/** The roads, as a market lists its pairs, and how far the chosen one brings people. */
export function Watch({ data, rows, lane, stop, onLane, onStop }: { data: Data; rows: Group[]; lane: number; stop: number | null; onLane: (lane: number) => void; onStop: (stop: number) => void }) {
  const lanes = LANES.map((_, n) => n).filter((one) => one < 5 || sum(data.rows, (row) => row.lane === one));
  return (
    <div className={css.watch}>
      <ul aria-label="Roads">{lanes.map((one) => {
        const mine = (row: Group) => !one || row.lane === one, visits = sum(data.rows, mine), paid = sum(data.rows, (row) => mine(row) && row.reached === 5), { Icon } = LANES[one];
        return <li key={one}><button type="button" aria-pressed={lane === one} onClick={() => onLane(one)}><Icon aria-hidden /><span>{one ? LANES[one].name : "All visits"}</span><b>{number(visits)}</b><em data-some={paid ? "" : undefined}>{one === 6 ? `${number(sum(data.rows, (row) => mine(row) && row.trouble === SENT))} got it` : visits ? (paid / visits * 100).toFixed(paid && paid / visits < .1 ? 1 : 0) + "% paid" : "0% paid"}</em></button></li>;
      })}</ul>
      <ul aria-label="Stops">{STOPS.map((name, n) => {
        const here = sum(rows, (row) => row.reached >= n), left = sum(rows, (row) => row.reached === n && !row.here && row.trouble !== SENT), stuck = sum(rows, (row) => row.reached === n && !row.here && row.trouble > 0 && row.trouble !== SENT);
        const inside = <><span>{name}</span><Spark data={data} rows={rows} stop={n} /><b>{number(here)}</b><em data-left={left ? stuck * 2 > left ? "stuck" : "left" : undefined}>{n === 5 ? "" : left ? `${number(left)} left` : "0 left"}</em></>;
        return <li key={name}>{n < 5 ? <button type="button" aria-pressed={stop === n} disabled={!left} onClick={() => onStop(n)}>{inside}</button> : <div>{inside}</div>}</li>;
      })}</ul>
    </div>
  );
}
