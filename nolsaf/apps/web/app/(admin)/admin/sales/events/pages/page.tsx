"use client";

import { useState } from "react";
import Link from "next/link";
import { CalendarRange, ChevronDown, ExternalLink, Flag, HandHeart, Loader2, Lock, Repeat } from "lucide-react";
import EventFigures from "@/components/sales/EventFigures";
import { eventDays } from "@/lib/eventStays";
import CityRing from "../CityRing";
import { DaysLeft, useEvents } from "../EventsWorkspace";
import { stageLabel, STAGES } from "../model";
import css from "../events-admin.module.css";

const TONE: Record<string, string> = { PROPOSED: "text-amber-800", LIVE: "text-[#02665e]" };
const NOW = ["PROPOSED", "DRAFT", "LIVE"];

export default function EventPagesPage() {
  const { data, coverage: counted, repeating, openEvent, repeat } = useEvents();
  const coverage = counted === "failed" ? null : counted;
  const [stage, setStage] = useState("");
  const [brought, setBrought] = useState("");
  const events = data.events.filter((e) => !e.programme), programmes = data.events.filter((e) => e.programme && NOW.includes(e.state)).length;
  const stages = STAGES.map(([key, label]) => ({ key, label, count: events.filter((e) => e.state === key).length })).filter((s) => s.count);
  const shown = events.filter((e) => (stage ? e.state === stage : NOW.includes(e.state) || !events.some((x) => NOW.includes(x.state))))
    .sort((a, b) => Number(b.state === "PROPOSED") - Number(a.state === "PROPOSED") || (a.startsOn ?? "9999").localeCompare(b.startsOn ?? "9999"));

  const elsewhere = programmes ? <Link href="/admin/sales/events/programmes" className="mb-3 flex items-center gap-2.5 rounded-lg border border-solid border-[#a9cfc3] bg-[#eef8f5] px-4 py-2.5 text-[13px] font-semibold text-[#063f3a] no-underline hover:border-[#02665e]"><HandHeart className="h-4 w-4 text-[#02665e]" aria-hidden /><span className="min-w-0 flex-1">{programmes === 1 ? "1 event is a programme" : `${programmes} events are programmes`} and {programmes === 1 ? "is" : "are"} run on their own page</span><span className="text-[#02665e]">Open</span></Link> : null;
  if (!events.length && elsewhere) return elsewhere;
  if (!events.length) return <div className={css.quiet}><i aria-hidden><CalendarRange /></i><b>No event has a page yet</b></div>;
  return (
    <section aria-label="Event pages">
      {elsewhere}
      {stages.length > 1 ? (
        <div role="group" aria-label="Show events by stage" className="mb-2.5 flex flex-wrap gap-x-5 gap-y-1">
          {[{ key: "", label: "Current", count: 0 }, ...stages].map((s) => <button key={s.key} type="button" aria-pressed={stage === s.key} onClick={() => setStage(s.key)} className={`cursor-pointer border-0 border-b-2 border-solid bg-transparent px-0 pb-1 text-[13px] font-semibold [font-family:inherit] ${stage === s.key ? "border-[#02665e] text-[#02665e]" : "border-transparent text-neutral-600 hover:text-neutral-900"}`}>{s.label}{s.count ? ` ${s.count}` : ""}</button>)}
        </div>
      ) : null}
      <ul className={css.rows}>
        {shown.map((event) => {
          const reads = event.figures?.opened || event.own?.opened || event.state === "LIVE", open = brought === event.key;
          return (
            <li key={event.key}>
              <DaysLeft startsOn={event.startsOn} over={event.state === "ENDED"} />
              <div className="min-w-0">
                <h2 className="m-0 text-[15px] font-bold leading-5 text-neutral-900">{event.name}</h2>
                <p className="m-0 text-[13px] leading-5 text-neutral-600">{eventDays(event)} <span className={`font-semibold ${TONE[event.state] ?? "text-neutral-700"}`}>{stageLabel(event.state)}</span>{event.suggestedBy ? ` by ${event.suggestedBy}` : ""}</p>
                {reads ? <button type="button" className={css.more} aria-expanded={open} onClick={() => setBrought(open ? "" : event.key)}>What it brought<ChevronDown aria-hidden /></button> : null}
              </div>
              <ol className={css.rings}>{event.places.map((p) => <CityRing key={p.slug} place={p} rooms={coverage?.rooms[event.key]?.[p.slug]} asked={coverage?.asked[event.key]?.[p.slug]} stays={coverage?.coverage[event.key]?.[p.slug] ?? (coverage || !NOW.includes(event.state) ? null : undefined)} />)}</ol>
              <div className={css.act}>
                {event.state === "LIVE" ? <a href={event.url} target="_blank" rel="noopener noreferrer" aria-label={`Open the page of ${event.name}`} title="Open page" className="grid h-9 w-9 place-items-center rounded-md border border-solid border-neutral-300 bg-white text-neutral-700 hover:bg-neutral-50"><ExternalLink className="h-3.5 w-3.5" /></a> : null}
                {event.state === "ENDED" ? <Link href={`/admin/sales/events/results/${event.key}`} className="inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-md border border-solid border-[#02665e] bg-white px-3.5 text-xs font-semibold text-[#02665e] no-underline hover:bg-[#eaf6f2] hover:no-underline"><Flag className="h-3.5 w-3.5" />Result</Link> : null}
                {event.state === "ENDED" ? <button type="button" disabled={Boolean(repeating)} onClick={() => repeat(event.key)} className="inline-flex h-9 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-solid border-[#02665e] bg-white px-3.5 text-xs font-semibold text-[#02665e] [font-family:inherit] hover:bg-[#eaf6f2]">{repeating === event.key ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Repeat className="h-3.5 w-3.5" />}Plan the next</button> : null}
                <button type="button" onClick={() => openEvent(event.key)} className="h-9 cursor-pointer rounded-md border-0 bg-[#02665e] px-4 text-xs font-semibold text-white [font-family:inherit] hover:bg-[#01534c]">{event.state === "PROPOSED" ? "Review" : event.state === "DRAFT" ? "Continue" : "Manage"}</button>
              </div>
              {reads && open ? <div className={css.brought}><EventFigures figures={event.figures!} own={event.own} earning={data.earning} /></div> : null}
            </li>
          );
        })}
      </ul>
      <p className="m-0 mt-3 flex items-center gap-1.5 text-xs text-neutral-600"><Lock className="h-3 w-3" />Only administrators can change events</p>
    </section>
  );
}
