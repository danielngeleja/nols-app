"use client";

import { useMemo, useState } from "react";
import { ArrowRight, CalendarDays, Compass, ExternalLink, Loader2, Pencil, Plus, Trash2, Undo2 } from "lucide-react";
import { eventDays } from "@/lib/eventStays";
import { isoCountries } from "@/lib/isoCountries";
import { setListed } from "../ComingDialog";
import { DaysLeft, useEvents } from "../EventsWorkspace";
import { isOver, type Starter } from "../model";
import css from "../events-admin.module.css";
import own from "../coming.module.css";

/** NoLSAF's own list of events that are coming and have no page yet. */
export default function ComingNextPage() {
  const { data, starters, start, list, reload } = useEvents();
  const countryName = useMemo(() => new Map(isoCountries().map((c) => [c.code, c.name])), []);
  const [busy, setBusy] = useState(""), [problem, setProblem] = useState(""), [showGone, setShowGone] = useState(false);
  const dropped = data.dropped ?? [];
  const move = async (id: string, work: () => Promise<unknown>) => {
    setBusy(id); setProblem("");
    try { await work(); reload(); } catch (cause: any) { setProblem(cause?.response?.data?.error || "It was not changed. Try again."); }
    setBusy("");
  };
  const remove = (s: Starter) => move(s.id, async () => { await setListed(s, false); setShowGone(true); });
  const add = <button type="button" className={own.add} onClick={() => list()}><Plus aria-hidden />Add to the list</button>;

  return (
    <section aria-label="Coming next">
      {starters.length ? <div className={own.top}><p><b>{starters.length}</b> {starters.length === 1 ? "event has" : "events have"} no page yet. Only NoLSAF staff see this list</p>{add}</div> : null}
      {problem ? <p role="alert" className={own.problem}>{problem}</p> : null}
      {starters.length ? (
        <ul className={css.rows}>
          {starters.map((s) => {
            const over = isOver(s, data.today);
            return (
              <li key={s.id}>
                <DaysLeft startsOn={s.startsOn} over={over} />
                <div className="min-w-0">
                  <h2 className="m-0 text-[15px] font-bold leading-5 text-neutral-900">{s.name}</h2>
                  <p className={own.about}>{eventDays({ startsOn: s.startsOn ?? null, endsOn: s.endsOn ?? null, expected: s.expected ?? null })}{s.officialUrl.startsWith("https://") ? <a href={s.officialUrl} target="_blank" rel="noreferrer">Website<ExternalLink aria-hidden /></a> : null}</p>
                  {s.note ? <p className={own.about}>{s.note}</p> : null}
                </div>
                <ol className={css.cities}>{s.places.map(([code, region, venue], i) => <li key={`${region}${i}`} title={venue || undefined} className={data.openCountries.includes(code) ? css.sells : ""}><i aria-hidden /><b>{region}</b><small>{countryName.get(code)}</small></li>)}</ol>
                <div className={css.act}>
                  <button type="button" className={own.icon} aria-label={`Remove ${s.name}`} title="Remove" disabled={Boolean(busy)} onClick={() => void remove(s)}>{busy === s.id ? <Loader2 className="animate-spin" aria-hidden /> : <Trash2 aria-hidden />}</button>
                  {over ? null : <button type="button" className={own.icon} aria-label={`Change ${s.name}`} title="Change" onClick={() => list(s)}><Pencil aria-hidden /></button>}
                  {over ? <button type="button" className={own.start} onClick={() => list(s)}><CalendarDays aria-hidden />Set the next dates</button> : <button type="button" className={own.start} onClick={() => start(s)}>Start page<ArrowRight aria-hidden /></button>}
                </div>
              </li>
            );
          })}
        </ul>
      ) : <div className={css.quiet}><i aria-hidden><Compass /></i><b>Which event is coming next?</b>{add}</div>}
      {dropped.length ? (
        <details className={own.gone} open={showGone} onToggle={(e) => setShowGone(e.currentTarget.open)}>
          <summary>Removed ({dropped.length})</summary>
          <ul>{dropped.map((d) => <li key={d.key}>{d.name}<button type="button" disabled={Boolean(busy)} onClick={() => void move(d.key, () => setListed({ id: d.key, key: d.key, name: d.name, officialUrl: "", places: [] }, true))}><Undo2 aria-hidden />Put back</button></li>)}</ul>
        </details>
      ) : null}
    </section>
  );
}
