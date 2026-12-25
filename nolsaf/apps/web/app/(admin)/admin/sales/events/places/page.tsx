"use client";

import { ArrowRight, HousePlus } from "lucide-react";
import { eventDays } from "@/lib/eventStays";
import { DaysLeft, Quiet, useEvents } from "../EventsWorkspace";
import css from "../events-admin.module.css";

const share = (part: number, of: number) => `${Math.min(100, (part / Math.max(1, of)) * 100)}%`;

/** Places ready against the goal in every city, the emptiest event first. */
export default function PlacesToSleepPage() {
  const { data, coverage, invite } = useEvents();
  if (!coverage || coverage === "failed") return <Quiet title="" />;
  const rows = data.events.filter((e) => coverage.wanted[e.key]).map((event) => {
    const cities = event.places.filter((p) => coverage.wanted[event.key][p.slug]).map((p) => ({ ...p, ...coverage.wanted[event.key][p.slug] }));
    return { event, cities, full: cities.reduce((all, c) => all + Math.min(1, c.ready / Math.max(1, c.wanted)), 0) / Math.max(1, cities.length) };
  }).sort((a, b) => a.full - b.full || (a.event.startsOn ?? "9999").localeCompare(b.event.startsOn ?? "9999"));
  if (!rows.length) return <Quiet icon={<HousePlus />} title="No live event needs places yet" />;
  return (
    <ul className={css.rows} aria-label="Places to sleep by event">
      {rows.map(({ event, cities }) => (
        <li key={event.key}>
          <DaysLeft startsOn={event.startsOn} />
          <div className="min-w-0"><h2 className="m-0 text-[15px] font-bold leading-5 text-neutral-900">{event.name}</h2><p className="m-0 text-[13px] leading-5 text-neutral-600">{eventDays(event)}</p></div>
          <ol className={css.goals}>
            {cities.map((c) => (
              <li key={c.slug}><button type="button" onClick={() => invite(event.key, c.slug)}>
                <span><b>{c.region}</b><em>{c.ready} of {c.wanted}</em></span>
                <i aria-hidden><u style={{ width: share(c.ready, c.wanted) }} /><u data-coming style={{ width: share(Math.min(c.coming, Math.max(0, c.wanted - c.ready)), c.wanted) }} /></i>
                {c.coming ? <small>{c.coming} on the way</small> : null}
              </button></li>
            ))}
          </ol>
          <div className={css.act}><button type="button" onClick={() => invite(event.key, null)} className="inline-flex h-9 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border-0 bg-[#02665e] px-3.5 text-xs font-semibold text-white [font-family:inherit] hover:bg-[#01534c]">Invite owners<ArrowRight className="h-3.5 w-3.5" /></button></div>
        </li>
      ))}
    </ul>
  );
}
