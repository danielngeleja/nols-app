"use client";

import { useMemo, useState } from "react";
import { CalendarSearch, ChevronLeft, ChevronRight, Flag, Goal, Music, Presentation, Search, type LucideIcon } from "lucide-react";
import { EVENT_TYPES, LINE_FROM, SEARCH_FROM, findEvents, findingHref, monthCounts, typesIn, yearsIn, type EventType, type Finding } from "@/lib/eventFinder";
import EventRoad, { type RoadEvent } from "./EventRoad";
import ProgrammeCard from "./ProgrammeCard";
import css from "./finder.module.css";

const ICONS: Record<EventType, LucideIcon> = { runs: Flag, sport: Goal, festivals: Music, fairs: Presentation };
const MONTHS = Array.from({ length: 12 }, (_, n) => { const name = (month: "short" | "long") => new Date(Date.UTC(2027, n, 1)).toLocaleDateString("en-GB", { month, timeZone: "UTC" }); return { short: name("short").slice(0, 3), long: name("long") }; });
/** Cards drawn at once: each one is a picture that moves. */
const PAGE = 12;
const NOTHING: Finding = { q: "", type: null, when: null };
const events = (count: number) => `${count} ${count === 1 ? "event" : "events"}`;

/** The year as the filter: every month says how many events it has. The cards follow what is chosen. */
export default function EventFinder({ events: all, today, asked }: { events: RoadEvent[]; today: string; asked: Finding }) {
  const years = useMemo(() => yearsIn(all), [all]);
  const searching = all.length >= SEARCH_FROM, useful = searching || (all.length >= LINE_FROM && years.length > 0);
  const [finding, setFinding] = useState<Finding>(searching ? asked : { ...NOTHING, when: useful ? asked.when : null });
  const types = useMemo(() => typesIn(all), [all]);
  const [year, setYear] = useState(() => { const wanted = Number(finding.when?.slice(0, 4)); return years.includes(wanted) ? wanted : years[0] ?? Number(today.slice(0, 4)); });
  const [pages, setPages] = useState(1);
  const found = useMemo(() => findEvents(all, finding), [all, finding]);
  // A programme is its own kind of event, so the two never stand on one road.
  const programmes = found.filter((e) => e.programme), others = found.filter((e) => !e.programme);
  const counts = useMemo(() => monthCounts(all, year, finding), [all, year, finding]);

  const choose = (change: Partial<Finding>) => {
    const next = { ...finding, ...change };
    setFinding(next);
    setPages(1);
    // Safari refuses many changes in a short time; the cards still follow.
    try { window.history.replaceState(null, "", findingHref(next)); } catch { /* the address catches up with the next choice */ }
  };
  const turn = (by: number) => {
    const next = years[years.indexOf(year) + by];
    if (!next) return;
    setYear(next);
    if (finding.when) choose({ when: null });
  };
  const chosen = finding.when ? ` in ${MONTHS[Number(finding.when.slice(5)) - 1].long} ${finding.when.slice(0, 4)}` : "";
  const showAll = <button type="button" className={css.all} onClick={() => choose(NOTHING)}>Show all</button>;

  return (
    <>
      {useful ? (
        <section className={css.finder} aria-label="Find an event">
          {searching ? <div className={css.bar}>
            <label className={css.search}><Search aria-hidden /><span className="sr-only">Search events</span><input type="search" value={finding.q} maxLength={80} placeholder="Event, city or country" onChange={(e) => choose({ q: e.target.value })} /></label>
            {types.length > 1 ? (
              <div className={css.types} role="group" aria-label="Type of event">
                <button type="button" aria-pressed={!finding.type} onClick={() => choose({ type: null })}>All</button>
                {types.map((type) => { const Icon = ICONS[type]; return <button key={type} type="button" aria-pressed={finding.type === type} onClick={() => choose({ type: finding.type === type ? null : type })}><Icon aria-hidden />{EVENT_TYPES[type]}</button>; })}
              </div>
            ) : null}
          </div> : null}
          {years.length ? (
            <div className={css.year}>
              <div className={css.which}>
                {years.length > 1 ? <button type="button" aria-label="Year before" disabled={year === years[0]} onClick={() => turn(-1)}><ChevronLeft aria-hidden /></button> : null}
                <b aria-live="polite">{year}</b>
                {years.length > 1 ? <button type="button" aria-label="Next year" disabled={year === years[years.length - 1]} onClick={() => turn(1)}><ChevronRight aria-hidden /></button> : null}
              </div>
              <div className={css.months} role="group" aria-label={`Months of ${year}`}>
                {MONTHS.map(({ short, long }, n) => {
                  const when = `${year}-${String(n + 1).padStart(2, "0")}`, on = finding.when === when;
                  return <button key={short} type="button" aria-pressed={on} aria-label={`${long}, ${events(counts[n])}`} disabled={!counts[n] && !on} onClick={() => choose({ when: on ? null : when })}><span>{counts[n] || ""}</span>{short}</button>;
                })}
              </div>
            </div>
          ) : null}
          <p className={css.sum}><span aria-live="polite">{events(found.length)}{chosen}</span>{found.length && (finding.q || finding.type || finding.when) ? showAll : null}</p>
        </section>
      ) : null}
      {programmes.length ? (
        <section className={css.part} aria-labelledby="programmes">
          <header><h2 id="programmes">Stay and entry together</h2><p>Your bed and your entry in one payment</p></header>
          {programmes.map((event) => <ProgrammeCard key={event.slug} event={event} today={today} />)}
        </section>
      ) : null}
      {programmes.length && others.length ? <header className={css.other}><h2 id="others">Other events</h2><p>Stays near the venue. Entry is with the organiser</p></header> : null}
      {others.length ? <EventRoad key={`${finding.type}${finding.when}`} label={programmes.length ? "others" : undefined} events={others.slice(0, pages * PAGE)} today={today} /> : programmes.length ? null : <div className={css.none}><i><CalendarSearch aria-hidden /></i><b>Nothing here yet</b><span>Try another month or word</span>{showAll}</div>}
      {others.length > pages * PAGE ? <button type="button" className={css.more} onClick={() => setPages(pages + 1)}>Show more events</button> : null}
    </>
  );
}
