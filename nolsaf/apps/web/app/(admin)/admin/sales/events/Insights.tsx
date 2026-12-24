"use client";

/**
 * What the events brought, in pictures: the road from the first look to a paid
 * stay and who was lost on the way, visits over time, where people came from,
 * and the owners each campaign brought.
 */
import { useEffect, useId, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { BedDouble, CalendarCheck, Eye, Footprints, Handshake, HousePlus, Loader2, MapPin, RefreshCw, Wallet, type LucideIcon } from "lucide-react";
import apiClient from "@/lib/apiClient";
import { eventMoney } from "@/lib/eventStays";
import { useEvents } from "./EventsWorkspace";
import { axisTop, dayLabel, ribbon, sourceName, type InsightData, type Split } from "./figures";
import css from "./insights.module.css";

const PERIODS = [[30, "30 days"], [90, "90 days"], [0, "All time"]] as const;
const n = (value: number) => value.toLocaleString("en-US");
const many = (value: number, one: string, more = `${one}s`) => `${n(value)} ${value === 1 ? one : more}`;
const money = (list: Array<{ currency: string; amount: number }>) => list.map((m) => eventMoney(m.amount, m.currency)).join(" + ");
const percent = (part: number, of: number) => { const share = (part / Math.max(1, of)) * 100; return `${share > 0 && share < 1 ? "under 1" : Math.round(share)}%`; };

type FlowStep = { label: string; value: number; Icon: LucideIcon; lost?: string };

/** The dark band is as thick as the people who are still there; the pale part is who was lost. */
function Flow({ steps, name }: { steps: FlowStep[]; name: string }) {
  const most = Math.max(1, ...steps.map((s) => s.value)), some = steps.some((s) => s.value), fill = useId();
  return (
    <div className={css.flow}>
      <svg viewBox="0 0 400 100" preserveAspectRatio="none" aria-hidden>
        <defs><linearGradient id={fill}><stop offset="0" stopColor="#02665e" /><stop offset="1" stopColor="#0b8a7e" /></linearGradient></defs>
        <rect width="400" height="100" rx="0" className={css.lostArea} />
        {some ? <path d={ribbon(steps.map((s) => s.value / most))} fill={`url(#${fill})`} className={css.band} /> : null}
      </svg>
      <ol aria-label={name}>
        {steps.map(({ label, value, Icon, lost }, i) => (
          <li key={label}>
            <span><Icon aria-hidden />{label}</span><b>{n(value)}</b>
            <small>{i && steps[i - 1].value ? `${percent(value, steps[i - 1].value)} went on` : ""}</small>
            <em>{lost ?? ""}</em>
          </li>
        ))}
      </ol>
    </div>
  );
}

/** Visits over time: NoLSAF's own guests below, the partners' guests on top of them. */
function Visits({ data }: { data: InsightData }) {
  const { line, step } = data;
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
  const say = (i: number) => `${unit}${dayLabel(line[i].on)}: ${n(line[i].own)} from NoLSAF, ${n(line[i].partners)} from partners, ${n(line[i].paid)} paid`;
  return (
    <section className={css.card} aria-label="Visits over time">
      <header><h2>Visits over time</h2><p className={css.key}><span><i data-own />From NoLSAF</span><span><i />From partners</span><span><i data-paid />Paid stay</span></p></header>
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
              <p data-left={x(at) > 55 || undefined}><small>{unit}{dayLabel(line[at].on)}</small><span><i data-own /><b>{n(line[at].own)}</b>NoLSAF</span><span><i /><b>{n(line[at].partners)}</b>Partners</span><span><i data-paid /><b>{n(line[at].paid)}</b>Paid</span></p>
            </div>
          )}
        </div>
        <p className={css.dates} aria-hidden><span>{dayLabel(line[0].on)}</span><span>{dayLabel(line[Math.floor(last / 2)].on)}</span><span>{step === 1 ? "Today" : "Now"}</span></p>
      </div>
      <details className={css.table}>
        <summary>See the numbers</summary>
        <div><table>
          <thead><tr><th>{step === 1 ? "Day" : "From"}</th><th>NoLSAF</th><th>Partners</th><th>Paid</th></tr></thead>
          <tbody>{[...line].reverse().filter((p) => p.own || p.partners || p.paid).map((p) => <tr key={p.on}><td>{dayLabel(p.on)}</td><td>{n(p.own)}</td><td>{n(p.partners)}</td><td>{n(p.paid)}</td></tr>)}</tbody>
        </table></div>
      </details>
    </section>
  );
}

/** One question at a time: which event, which city, which link brought the most people. */
function Compare({ data, one }: { data: InsightData; one: boolean }) {
  const views = ([["events", "Events", data.events], ["cities", "Cities", data.cities], ["sources", "Links", data.sources.map((s) => ({ ...s, label: sourceName(s.label) }))], ["partners", "Partners", data.partners], ["stays", "Stays", data.stays]] as Array<[string, string, Split[]]>)
    .filter(([key, , rows]) => rows.length && !(one && key === "events"));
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

export default function Insights({ children }: { children?: ReactNode }) {
  const { data: { events } } = useEvents();
  const [days, setDays] = useState<number>(30);
  const [event, setEvent] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [answer, setAnswer] = useState<{ ask: string; data: InsightData | null } | null>(null);
  const [last, setLast] = useState<InsightData | null>(null);
  const ask = `${days}:${event}:${attempt}`, waiting = answer?.ask !== ask, failed = !waiting && !answer?.data;
  useEffect(() => {
    let live = true;
    apiClient.get<InsightData>("/api/admin/sales/events/insights", { params: { days, ...(event ? { event } : {}) } })
      .then(({ data }) => { if (live) { setAnswer({ ask, data }); setLast(data); } })
      .catch(() => { if (live) setAnswer({ ask, data: null }); });
    return () => { live = false; };
  }, [ask, days, event]);

  const shown = events.filter((e) => ["LIVE", "ENDED", "OFF"].includes(e.state));
  const data = failed ? null : last, s = data?.steps, o = data?.owners;
  const owed = s ? [s.waiting ? `${n(s.waiting)} not paid yet` : "", s.cancelled ? `${n(s.cancelled)} cancelled` : ""].filter(Boolean).join(", ") : "";
  return (
    <div className={css.all}>
      <div className={css.filters}>
        <div role="group" aria-label="Period">{PERIODS.map(([value, label]) => <button key={value} type="button" aria-pressed={days === value} onClick={() => setDays(value)}>{label}</button>)}</div>
        <select value={event} onChange={(e) => setEvent(e.target.value)} aria-label="Event"><option value="">All events</option>{shown.map((e) => <option key={e.key} value={e.key}>{e.name}</option>)}</select>
        {waiting && last ? <Loader2 className="h-4 w-4 animate-spin text-[#02665e]" aria-label="Loading" /> : null}
      </div>
      <div className={css.cards} data-waiting={(waiting && last !== null) || undefined}>
        {s && data ? (
          <section className={`${css.card} ${css.wide}`} aria-label="From the first look to a paid stay">
            <header><h2>From the first look to a paid stay</h2>
              <p className={css.totals}><span><b>{money(data.value) || "TSh 0"}</b> paid by guests</span><span><b>{n(data.nights)}</b> {data.nights === 1 ? "night" : "nights"}</span><span><b>{money(data.earned) || "TSh 0"}</b> earned by partners</span></p></header>
            <Flow name="Guests at each step" steps={[
              { label: "Visited", value: s.visited, Icon: Eye },
              { label: "Viewed", value: s.viewed, Icon: BedDouble, lost: s.visited > s.viewed ? `${n(s.visited - s.viewed)} left` : "" },
              { label: "Booked", value: s.booked, Icon: CalendarCheck, lost: s.viewed > s.booked ? `${n(s.viewed - s.booked)} left` : "" },
              { label: "Paid", value: s.paid, Icon: Wallet, lost: owed },
            ]} />
            {data.cut ? <p className={css.note}>Only the newest visits are counted here. Choose a shorter period to see all of them.</p> : null}
          </section>
        ) : (
          <section className={`${css.card} ${css.wide} ${css.state}`} role="status">{failed ? <><RefreshCw aria-hidden /><b>The figures did not load</b><button type="button" onClick={() => setAttempt(attempt + 1)}>Try again</button></> : <><Loader2 className="animate-spin" aria-hidden /><b>Counting</b></>}</section>
        )}
        {data ? <Visits data={data} /> : null}
        {children}
        {data ? <Compare data={data} one={Boolean(event)} /> : null}
        {o ? (
          <section className={css.card} aria-label="Owners the events brought">
            <header><h2>Owners the events brought</h2></header>
            <Flow name="Owners at each step" steps={[
              { label: "Owner page", value: o.opened, Icon: Eye }, { label: "Asked us", value: o.asked, Icon: Handshake },
              { label: "We visited", value: o.visited, Icon: Footprints }, { label: "Joined", value: o.joined, Icon: HousePlus },
            ]} />
            <p className={css.near}><MapPin aria-hidden /><span><b>{many(o.newPlaces, "new place")}</b> from {many(o.newOwners, "owner")} near live events since their pages opened{o.invited ? `. ${many(o.invited, "owner")} invited by you` : ""}</span></p>
          </section>
        ) : null}
      </div>
    </div>
  );
}
