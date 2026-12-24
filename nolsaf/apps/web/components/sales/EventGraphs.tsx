"use client";

/**
 * The graphs of an event, for the admin's overview and the partner's workspace:
 * a band that narrows as people leave, visits over time, and bars that compare.
 */
import { useId, useState, type KeyboardEvent, type PointerEvent } from "react";
import type { LucideIcon } from "lucide-react";
import { axisTop, dayLabel, ribbon, sourceName, type InsightData, type Split } from "@/lib/eventGraphs";
import { eventMoney } from "@/lib/eventStays";
import css from "./event-graphs.module.css";

export const PERIODS = [[30, "30 days"], [90, "90 days"], [0, "All time"]] as const;
export const n = (value: number) => value.toLocaleString("en-US");
export const many = (value: number, one: string, more = `${one}s`) => `${n(value)} ${value === 1 ? one : more}`;
export const money = (list: Array<{ currency: string; amount: number }>) => list.map((m) => eventMoney(m.amount, m.currency)).join(" + ");
const percent = (part: number, of: number) => { const share = (part / Math.max(1, of)) * 100; return `${share > 0 && share < 1 ? "under 1" : Math.round(share)}%`; };

type FlowStep = { label: string; value: number; Icon: LucideIcon; lost?: string };

/** The dark band is as thick as the people who are still there; the pale part is who was lost. */
export function Flow({ steps, name }: { steps: FlowStep[]; name: string }) {
  const most = Math.max(1, ...steps.map((s) => s.value)), some = steps.some((s) => s.value), fill = useId();
  return (
    <div className={css.flow}>
      <svg viewBox="0 0 400 100" preserveAspectRatio="none" aria-hidden>
        <defs><linearGradient id={fill}><stop offset="0" stopColor="#02665e" /><stop offset="1" stopColor="#0b8a7e" /></linearGradient></defs>
        <rect width="400" height="100" rx="0" className={css.lostArea} />
        {some ? <path d={ribbon(steps.map((s) => s.value / most))} fill={`url(#${fill})`} className={css.band} /> : null}
      </svg>
      <ol style={{ gridTemplateColumns: `repeat(${steps.length}, minmax(0, 1fr))` }} aria-label={name}>
        {steps.map(({ label, value, Icon, lost }, i) => (
          <li key={label}>
            <span><Icon aria-hidden />{label}</span><b>{n(value)}</b>
            <small>{i && steps[i - 1].value ? <>{percent(value, steps[i - 1].value)}<span> went on</span></> : null}</small>
            <em>{lost ?? ""}</em>
          </li>
        ))}
      </ol>
    </div>
  );
}

/** Visits over time: NoLSAF's own guests below, the partners' guests on top of them. */
export function Visits({ data, mine = false, over = false }: { data: InsightData; /** The event has finished, so the line ends on a date and not today. */ over?: boolean; /** A partner looks at their own guests only: one colour is enough. */ mine?: boolean }) {
  const { step } = data, line = mine ? data.line.map((p) => ({ ...p, own: p.own + p.partners, partners: 0 })) : data.line;
  const [picked, setPicked] = useState<number | null>(null);
  const total = (i: number) => line[i].own + line[i].partners;
  const top = axisTop(Math.max(...line.map((_, i) => total(i)))), last = Math.max(1, line.length - 1);
  const x = (i: number) => (i / last) * 100, y = (value: number) => 100 - (value / top) * 100;
  const edge = (of: (i: number) => number) => line.map((_, i) => `${x(i)},${y(of(i))}`);
  const own = edge((i) => line[i].own), all = edge(total);
  const at = picked === null ? null : Math.min(picked, line.length - 1);
  const point = (e: PointerEvent<HTMLDivElement>) => { const box = e.currentTarget.getBoundingClientRect(); setPicked(Math.max(0, Math.min(last, Math.round(((e.clientX - box.left) / box.width) * last)))); };
  const press = (e: KeyboardEvent) => {
    const move = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (!move) return;
    e.preventDefault(); setPicked(Math.max(0, Math.min(line.length - 1, (at ?? line.length) + move)));
  };
  const unit = step === 1 ? "" : step === 7 ? "Week from " : "30 days from ";
  const say = (i: number) => `${unit}${dayLabel(line[i].on)}: ${mine ? `${n(line[i].own)} visited` : `${n(line[i].own)} from NoLSAF, ${n(line[i].partners)} from partners`}, ${n(line[i].paid)} paid`;
  return (
    <section className={css.card} aria-label="Visits over time">
      <header><h2>Visits over time</h2><p className={css.key}>{mine ? <span><i data-own />Your guests</span> : <><span><i data-own />From NoLSAF</span><span><i />From partners</span></>}<span><i data-paid />Paid stay</span></p></header>
      <div className={css.plot}>
        <span className={css.top}>{n(top)}</span><span className={css.mid}>{n(top / 2)}</span>
        <div className={css.area} role="img" tabIndex={0} aria-label={at === null ? `Visits from ${dayLabel(data.from)} to ${dayLabel(data.to)}. Use the arrow keys to read each point.` : say(at)}
          onPointerMove={point} onPointerDown={point} onPointerLeave={(e) => { if (e.pointerType === "mouse") setPicked(null); }} onKeyDown={press} onBlur={() => setPicked(null)}>
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
            <path d="M0 0H100M0 50H100" className={css.grid} />
            <polygon points={`${all.join(" ")} ${[...own].reverse().join(" ")}`} className={css.theirs} />
            <polygon points={`0,100 ${own.join(" ")} 100,100`} className={css.ours} />
            <polyline points={all.join(" ")} className={css.theirsLine} /><polyline points={own.join(" ")} className={css.oursLine} />
          </svg>
          {line.map((p, i) => (p.paid ? <i key={p.on} className={css.paid} style={{ left: `${x(i)}%`, bottom: `${100 - y(total(i))}%` }} aria-hidden /> : null))}
          {line.some((p) => p.own || p.partners || p.paid) ? null : <p className={css.empty}><span>No visits in this period</span></p>}
          {at === null ? null : (
            <div className={css.cross} style={{ left: `${x(at)}%` }} aria-hidden>
              <p data-left={x(at) > 55 || undefined}><small>{unit}{dayLabel(line[at].on)}</small><span><i data-own /><b>{n(line[at].own)}</b>{mine ? "Visited" : "NoLSAF"}</span>{mine ? null : <span><i /><b>{n(line[at].partners)}</b>Partners</span>}<span><i data-paid /><b>{n(line[at].paid)}</b>Paid</span></p>
            </div>
          )}
        </div>
        <p className={css.dates} aria-hidden><span>{dayLabel(line[0].on)}</span><span>{dayLabel(line[Math.floor(last / 2)].on)}</span><span>{over ? dayLabel(data.to) : step === 1 ? "Today" : "Now"}</span></p>
      </div>
      <details className={css.table}>
        <summary>See the numbers</summary>
        <div><table>
          <thead><tr><th>{step === 1 ? "Day" : "From"}</th><th>{mine ? "Visited" : "NoLSAF"}</th>{mine ? null : <th>Partners</th>}<th>Paid</th></tr></thead>
          <tbody>{[...line].reverse().filter((p) => p.own || p.partners || p.paid).map((p) => <tr key={p.on}><td>{dayLabel(p.on)}</td><td>{n(p.own)}</td>{mine ? null : <td>{n(p.partners)}</td>}<td>{n(p.paid)}</td></tr>)}</tbody>
        </table></div>
      </details>
    </section>
  );
}

/** One question at a time: which event, which city, which link brought the most people. */
export function Compare({ data, hide = [] }: { data: InsightData; hide?: string[] }) {
  const views = ([["events", "Events", data.events], ["cities", "Cities", data.cities], ["sources", "Links", data.sources.map((s) => ({ ...s, label: sourceName(s.label) }))], ["partners", "Partners", data.partners], ["stays", "Stays", data.stays]] as Array<[string, string, Split[]]>)
    .filter(([key, , rows]) => rows.length && !hide.includes(key));
  const [chosen, setChosen] = useState("");
  const [key, , rows] = views.find(([k]) => k === chosen) ?? views[0] ?? ["", "", []];
  const most = Math.max(1, ...rows.map((r) => r.people)), unit = key === "cities" || key === "stays" ? "viewed" : "visited";
  return (
    <section className={css.card} aria-label="Who brought them">
      <header><h2>What brings people</h2></header>
      {views.length ? <div className={css.tabs} role="group" aria-label="Compare by">{views.map(([k, label]) => <button key={k} type="button" aria-pressed={k === key} onClick={() => setChosen(k)}>{label}</button>)}</div> : <p className={css.none}>Nobody has visited in this period</p>}
      <ol className={css.bars} key={key}>
        {rows.map((r) => (
          <li key={r.key}><p><b>{r.label}</b><span><strong>{n(r.people)}</strong> {unit}{r.paid ? `, ${n(r.paid)} paid` : ""}</span></p><i aria-hidden><u style={{ width: `${(r.people / most) * 100}%` }} /></i></li>
        ))}
      </ol>
    </section>
  );
}
