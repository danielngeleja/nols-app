"use client";

import { useMemo, useState, type CSSProperties } from "react";
import { ArrowRight, BadgeCheck, CalendarClock, Check, ChevronRight, Compass, Eye, Route, UserRoundCheck, X } from "lucide-react";
import { REST_KEY, flowBands, foldRoads } from "@/lib/nolscopeFlow";
import { Pager } from "@/components/admin/reports/NoLSAFReportsFrame";
import EstimatePopup from "./EstimatePopup";
import type { Opening } from "./NolScopeDesk";
import { MONTHS, WORDS, count, country, day, many, table, usd, type Counted, type Recent, type TableKey, type Usage } from "./model";
import css from "./nolscope.module.css";

export type Narrow = { country: string | null; place: string | null };
const ROW = 40, SHOWN = 8;
const share = (part: number, whole: number) => (whole ? Math.round((part / whole) * 100) : 0);

/** A short list of bars on one scale. */
function Bars({ title, rows }: { title: string; rows: Array<{ label: string; count: number }> }) {
  const most = Math.max(1, ...rows.map((row) => row.count)), all = rows.reduce((sum, row) => sum + row.count, 0);
  return (
    <div className={css.bars}>
      <h3>{title}</h3>
      <ul>{rows.map((row) => <li key={row.label} data-none={!row.count || undefined} title={`${row.label}: ${many(row.count, "estimate")}, ${share(row.count, all)}%`}><span>{row.label}</span><b>{count(row.count)}</b><i><em style={{ width: `${(row.count / most) * 100}%` }} /></i></li>)}</ul>
    </div>
  );
}
const named = (rows: Counted[]) => rows.map((row) => ({ label: WORDS[row.key] ?? country(row.key), count: row.count }));

export default function UsageView({ data, busy, narrow, onNarrow, onPage, onRates }: { data: Usage; busy: boolean; narrow: Narrow; onNarrow: (next: Partial<Narrow>) => void; onPage: (page: number) => void; onRates: (opening: Opening) => void }) {
  const [over, setOver] = useState<Narrow>({ country: null, place: null });
  const [opened, setOpened] = useState<Recent | null>(null);
  const [step, setStep] = useState<number | null>(null);
  const { steps, needs } = data;
  const placeName = (code: string) => data.places.find((one) => one.code === code)?.name ?? code;

  const flow = useMemo(() => {
    // A chosen row always stays in the picture, even when it is far down the list.
    const front = (codes: string[], picked: string | null) => (picked && codes.indexOf(picked) >= SHOWN - 1 ? [picked, ...codes.filter((code) => code !== picked)] : codes);
    const folded = foldRoads(data.roads, front(data.countries.map((one) => one.code), narrow.country), front(data.places.map((one) => one.code), narrow.place), SHOWN);
    return { ...folded, ...flowBands(folded.left, folded.right, folded.roads, ROW, ROW - 8) };
  }, [data, narrow]);
  const lit = { country: over.country ?? narrow.country, place: over.place ?? narrow.place }, some = Boolean(lit.country || lit.place);
  const isLit = (road: { country: string; place: string }) => (!lit.country || road.country === lit.country) && (!lit.place || road.place === lit.place);
  const rest = (side: "country" | "place") => (side === "country" ? data.countries.length - SHOWN + 1 : data.places.length - SHOWN + 1);

  const peak = Math.max(1, ...data.line.map((one) => one.count)), busiest = data.months.indexOf(Math.max(...data.months)), monthMost = Math.max(1, ...data.months);
  const at = step === null ? null : data.line[step];
  const change = steps.earlier === null ? null : steps.earlier ? Math.round(((steps.estimates - steps.earlier) / steps.earlier) * 100) : null;
  const olds = (Object.entries(needs.old) as Array<[TableKey, number]>).filter(([, much]) => much > 0);
  const calm = !needs.fares.length && !needs.visas.length && !olds.length;
  const road = [
    { Icon: Compass, label: "Trips priced", value: steps.estimates }, { Icon: Eye, label: "Report opened later", value: steps.opened },
    { Icon: UserRoundCheck, label: "Have an account", value: steps.account }, { Icon: Check, label: "Booked and paid", value: steps.booked },
  ];

  return (
    <>
      <section className={css.card} aria-busy={busy}>
        <div className={css.top}>
          <p className={css.big}><b>{count(steps.estimates)}</b><span>{steps.estimates === 1 ? "trip priced" : "trips priced"}</span>{change !== null && <em data-down={change < 0 || undefined}>{change > 0 ? "+" : ""}{change}%</em>}</p>
          <dl>
            <div><dt>People</dt><dd>{count(steps.people)}</dd></div><div><dt>Countries</dt><dd>{count(steps.countries)}</dd></div><div><dt>Typical trip</dt><dd>{usd(steps.trip)}</dd></div>
          </dl>
          <div className={css.time} role="img" aria-label={`Estimates over time, ${many(steps.estimates, "estimate")} in all`} onMouseLeave={() => setStep(null)}>
            <div>{data.line.map((one, i) => <span key={one.day} data-on={step === i || undefined} onMouseEnter={() => setStep(i)}><i style={{ height: `${one.count ? Math.max(8, (one.count / peak) * 100) : 0}%` }} /></span>)}</div>
            <p>{at ? <b>{at.days > 1 ? `${at.days} days from ${day(at.day)}` : day(at.day)}: {count(at.count)}</b> : <><span>{day(data.line[0].day)}</span><span>Today</span></>}</p>
          </div>
        </div>
        {(narrow.country || narrow.place) && (
          <p className={css.narrow}>Only
            {narrow.country && <button type="button" onClick={() => onNarrow({ country: null })} aria-label={`Show all countries, not only ${country(narrow.country)}`}>{country(narrow.country)}<X aria-hidden /></button>}
            {narrow.place && <button type="button" onClick={() => onNarrow({ place: null })} aria-label={`Show all places, not only ${placeName(narrow.place)}`}>{placeName(narrow.place)}<X aria-hidden /></button>}
          </p>
        )}
        {flow.bands.length ? (
          <div className={css.flow} style={{ "--row": `${ROW}px` } as CSSProperties}>
            <h2>Passport</h2><h2>Wants to visit</h2>
            <ul>{flow.left.map((code) => {
              const one = data.countries.find((row) => row.code === code);
              return <li key={code}>{one
                ? <button type="button" aria-pressed={narrow.country === code} onClick={() => onNarrow({ country: narrow.country === code ? null : code })} onMouseEnter={() => setOver({ country: code, place: null })} onMouseLeave={() => setOver({ country: null, place: null })} title={`${many(one.people, "person", "people")}, typical trip ${usd(one.trip)}${one.booked ? `, ${count(one.booked)} booked` : ""}`}><i>{code === "XX" ? "?" : code}</i><span>{country(code)}</span><b>{count(one.count)}</b></button>
                : <p><i>+</i><span>{many(rest("country"), "more country", "more countries")}</span></p>}</li>;
            })}</ul>
            <svg viewBox={`0 0 100 ${flow.height}`} style={{ height: flow.height }} preserveAspectRatio="none" aria-hidden>
              {flow.bands.map((band) => <path key={`${band.country}|${band.place}`} d={band.d} data-lit={some ? (isLit(band) ? "yes" : "no") : undefined}><title>{`${band.country === REST_KEY ? "Other countries" : country(band.country)} to ${band.place === REST_KEY ? "other places" : placeName(band.place)}: ${band.count}`}</title></path>)}
            </svg>
            <ul>{flow.right.map((code) => {
              const one = data.places.find((row) => row.code === code);
              return <li key={code}>{one
                ? <button type="button" aria-pressed={narrow.place === code} onClick={() => onNarrow({ place: narrow.place === code ? null : code })} onMouseEnter={() => setOver({ country: null, place: code })} onMouseLeave={() => setOver({ country: null, place: null })}><b>{count(one.count)}</b><span>{placeName(code)}</span>{one.nights && <small>{many(one.nights, "night")}</small>}</button>
                : <p><b>+</b><span>{many(rest("place"), "more place")}</span></p>}</li>;
            })}</ul>
          </div>
        ) : <p className={css.empty}><Compass aria-hidden />Nobody priced a trip in this time.</p>}
        <ol className={css.road}>
          {road.map(({ Icon, label, value }, i) => <li key={label} data-none={!value || undefined}><i><Icon aria-hidden /></i><p><b>{count(value)}</b>{i > 0 && <em>{share(value, steps.estimates)}%</em>}<span>{label}</span></p></li>)}
        </ol>
        {data.capped && <p className={css.small}>Read from the newest 5,000 estimates.</p>}
      </section>

      {steps.estimates > 0 && (
        <section className={`${css.card} ${css.how}`}>
          <div className={css.year}>
            <h3>Month they travel</h3>
            <ol>{data.months.map((value, i) => <li key={MONTHS[i]} data-top={(i === busiest && value > 0) || undefined} title={`${MONTHS[i]}: ${many(value, "trip")}`}><b>{value || ""}</b><i style={{ height: `${value ? Math.max(4, (value / monthMost) * 74) : 2}px` }} /><span>{MONTHS[i]}</span></li>)}</ol>
          </div>
          <Bars title="Who comes" rows={named(data.parties)} />
          <Bars title="How soon" rows={named(data.ahead)} />
          <Bars title="Stay style" rows={named(data.tiers)} />
          <Bars title="Home" rows={named(data.homes.filter((one) => one.count || one.key !== "XX"))} />
          <Bars title={data.activities.length ? "Added to the trip" : "Browsing from"} rows={data.activities.length ? data.activities.map((one) => ({ label: one.name, count: one.count })) : data.seenFrom.length ? named(data.seenFrom) : [{ label: "Not recorded yet", count: 0 }]} />
          {data.from.web + data.from.app > 0 && <Bars title="Made on" rows={[{ label: "Website", count: data.from.web }, { label: "Phone app", count: data.from.app }]} />}
          {data.activities.length > 0 && data.seenFrom.length > 0 && <Bars title="Browsing from" rows={named(data.seenFrom)} />}
        </section>
      )}

      <section className={`${css.card} ${css.needs}`} data-calm={calm || undefined}>
        {calm ? <p><Check aria-hidden />Every price travellers asked for is there, and every rate was checked in the last 6 months.</p> : (
          <ul>
            {needs.fares.map((one) => <li key={`${one.from}${one.to}`}><button type="button" onClick={() => onRates({ key: "fares", start: { fromLocation: one.from, toLocation: one.to } })}><i><Route aria-hidden /></i><span><b>{one.from} to {one.to}</b>No fare, asked {many(one.count, "time")}</span><em>Add fare<ArrowRight aria-hidden /></em></button></li>)}
            {needs.visas.map((one) => <li key={one.code}><button type="button" onClick={() => onRates({ key: "visas", start: { nationality: one.code } })}><i><BadgeCheck aria-hidden /></i><span><b>{country(one.code)}</b>No visa price, asked {many(one.count, "time")}</span><em>Add visa<ArrowRight aria-hidden /></em></button></li>)}
            {olds.map(([key, much]) => <li key={key}><button type="button" onClick={() => onRates({ key, old: true })}><i><CalendarClock aria-hidden /></i><span><b>{table(key)?.label}</b>{much} not checked for 6 months</span><em>Check<ArrowRight aria-hidden /></em></button></li>)}
          </ul>
        )}
      </section>

      {data.found > 0 && (
        <section className={`${css.card} ${css.list}`}>
          <header><h2>Estimates</h2><p>{count(data.found)}</p></header>
          <ul>
            {data.recent.map((one) => (
              <li key={one.reference}>
                <button type="button" onClick={() => setOpened(one)}>
                  <i className={css.flag}>{one.country === "XX" ? "?" : one.country}</i>
                  <span className={css.who}><b>{country(one.country)}</b><small>{many(one.people, "person", "people")}{one.children ? `, ${many(one.children, "child", "children")}` : ""}</small></span>
                  <span className={css.stops}>{one.stops.map((stop, i) => <span key={i}>{stop.name}{stop.days ? <small>{stop.days}</small> : null}</span>)}</span>
                  <span className={css.date}><b>{day(one.start)}</b><small>{WORDS[one.tier] ?? one.tier}</small></span>
                  <span className={css.sum}><b>{usd(one.total)}</b><small>{one.booked ? <em>Booked</em> : day(one.at)}</small></span>
                  <ChevronRight aria-hidden />
                </button>
              </li>
            ))}
          </ul>
          <Pager page={data.page} total={data.found} name="Estimates" onPage={onPage} />
        </section>
      )}
      {opened && <EstimatePopup estimate={opened} onClose={() => setOpened(null)} />}
    </>
  );
}
