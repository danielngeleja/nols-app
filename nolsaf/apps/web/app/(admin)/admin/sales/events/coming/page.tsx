"use client";

import { useMemo } from "react";
import { ArrowRight, Check } from "lucide-react";
import { eventDays } from "@/lib/eventStays";
import { isoCountries } from "@/lib/isoCountries";
import { DaysLeft, useEvents } from "../EventsWorkspace";
import css from "../events-admin.module.css";

/** Events we know of that nobody has started a page for. */
export default function ComingNextPage() {
  const { data, starters, start } = useEvents();
  const countryName = useMemo(() => new Map(isoCountries().map((c) => [c.code, c.name])), []);
  if (!starters.length) return <div className={css.quiet}><i aria-hidden><Check /></i><b>Every event we know of has a page</b></div>;
  return (
    <section aria-label="Coming next">
      <ul className={css.rows}>
        {starters.map((s) => (
          <li key={s.id}>
            <DaysLeft startsOn={s.startsOn} />
            <div className="min-w-0"><h2 className="m-0 text-[15px] font-bold leading-5 text-neutral-900">{s.name}</h2><p className="m-0 text-[13px] leading-5 text-neutral-600">{eventDays({ startsOn: s.startsOn ?? null, endsOn: s.endsOn ?? null, expected: s.expected })}</p></div>
            <ol className={css.cities}>{s.places.map(([code, region]) => <li key={region} className={data.openCountries.includes(code) ? css.sells : ""}><i aria-hidden /><b>{region}</b><small>{countryName.get(code)}</small></li>)}</ol>
            <div className={css.act}><button type="button" onClick={() => start(s)} className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-md border border-solid border-[#02665e] bg-white px-3.5 text-xs font-semibold text-[#02665e] [font-family:inherit] hover:bg-[#02665e] hover:text-white">Start page<ArrowRight className="h-3.5 w-3.5" /></button></div>
          </li>
        ))}
      </ul>
      <p className="m-0 mt-3 text-xs text-neutral-600">From news reports in December 2026. Starting one fills in a draft for you to check.</p>
    </section>
  );
}
