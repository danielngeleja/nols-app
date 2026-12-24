"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight, CalendarHeart, Loader2, Plus } from "lucide-react";
import SalesShell from "@/components/SalesShell";
import type { Figures } from "@/components/sales/EventFigures";
import SalesPageHeader from "@/components/sales/SalesPageHeader";
import apiClient from "@/lib/apiClient";
import { eventDays, placesLine, type EventBasics } from "@/lib/eventStays";
import { daysLeft } from "@/lib/partnerEvent";
import SuggestEvent from "./SuggestEvent";
import css from "./partner-events.module.css";

type Row = EventBasics & { state: "LIVE" | "ENDED"; url: string; figures: Figures };
type Suggested = { key: string; name: string; where: string; startsOn: string | null; expected: string | null; status: "WAITING" | "DECLINED"; reason: string | null };
type Data = { blocked: string | null; earning: boolean; today: string; events: Row[]; suggested: Suggested[] };

const action = "box-border inline-flex h-9 cursor-pointer items-center justify-center gap-1.5 rounded-md border border-solid px-3 text-xs font-semibold no-underline [font-family:inherit] disabled:cursor-default disabled:opacity-50";

function EventRow({ row, today }: { row: Row; today: string }) {
  const left = daysLeft(row, today), over = row.state === "ENDED", href = `/sales/events/${row.slug}`, count = (value: number) => value.toLocaleString("en-US");
  return (
    <li>
      <Link href={href} className={css.open}>
        <p>{over ? "Over" : left == null ? "No date" : left > 0 ? <><b>{count(left)}</b>{left === 1 ? "day" : "days"}</> : "On now"}</p>
        <span><strong>{row.name}</strong><span>{placesLine(row.places)}, {eventDays(row)}</span></span>
      </Link>
      <div className={css.counts}><p><b>{count(row.figures.opened)}</b>opened</p><p><b>{count(row.figures.viewed)}</b>viewed</p><p><b>{count(row.figures.booked)}</b>paid</p></div>
      <Link href={href} className={css.enter} aria-label={`${over ? "See the results of" : "Work on"} ${row.name}`}><span>{over ? "Results" : "Open"}</span><ArrowRight aria-hidden /></Link>
    </li>
  );
}

export default function SalesEventsPage() {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState("");
  const [suggesting, setSuggesting] = useState(false);
  const load = useCallback(async () => {
    setError("");
    try { setData((await apiClient.get<Data>("/api/sales/events")).data); }
    catch (cause: any) { setError(cause?.response?.data?.error || "Could not load events."); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  const close = useCallback(() => setSuggesting(false), []);

  return (
    <SalesShell><div className="w-full min-w-0 space-y-4">
      <SalesPageHeader title="Events" description="Bring guests to a big event, and owners who can host them." icon={CalendarHeart}
        actions={data ? <button type="button" onClick={() => setSuggesting(true)} className={`${action} w-full border-slate-300 bg-white text-slate-700 hover:bg-slate-50 sm:w-auto`}><Plus className="h-3.5 w-3.5" />Suggest an event</button> : undefined} />
      {error ? <p role="alert" className="m-0 rounded-lg border border-solid border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{error}</p> : null}
      {data?.blocked ? <p className="m-0 rounded-lg border border-solid border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">{data.blocked}</p> : null}
      {!data && !error ? <div className="grid min-h-48 place-items-center text-[#02665e]"><Loader2 className="h-6 w-6 animate-spin" aria-label="Loading events" /></div> : null}

      {data ? (
        <section className={css.page} aria-label="Events you can share">
          {data.events.length
            ? <ul className={css.list}>{data.events.map((row) => <EventRow key={row.slug} row={row} today={data.today} />)}</ul>
            : <div className="rounded-lg border border-solid border-slate-200 bg-white px-5 py-8 text-center"><p className="m-0 text-[15px] font-semibold text-slate-900">No events to share yet</p><p className="m-0 mt-1 text-[13px] text-slate-600">Know a marathon, festival or conference guests travel for? Suggest it.</p></div>}
        </section>
      ) : null}

      {data?.suggested.length ? (
        <section className="overflow-hidden rounded-lg border border-solid border-slate-200 bg-white">
          <h2 className="m-0 border-0 border-b border-solid border-slate-100 px-4 py-3 text-sm font-bold text-slate-900 sm:px-5">Your suggestions</h2>
          <ul className="m-0 list-none p-0">
            {data.suggested.map((row) => (
              <li key={row.key} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-0 border-t border-solid border-slate-100 px-4 py-3 text-[13px] first:border-t-0 sm:px-5">
                <span className="min-w-0"><strong className="font-semibold text-slate-900">{row.name}</strong><span className="text-slate-600">, {row.where}, {eventDays({ startsOn: row.startsOn, endsOn: row.startsOn, expected: row.expected })}</span></span>
                <span className={row.status === "DECLINED" ? "text-rose-700" : "text-amber-800"}>{row.status === "DECLINED" ? `Not published${row.reason ? `: ${row.reason}` : ""}` : "NoLSAF is checking it"}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {data ? <p className="m-0 text-xs leading-5 text-slate-500">Guests who book within 30 days of opening your link are counted for you. Your own visits while signed in are not. Paid counts paid stays that were not cancelled.{data.earning ? " Earnings follow your referral rate and monthly cap; a stay another partner signed earns only the share NoLSAF sets for that event." : ""}</p> : null}
      {suggesting && data ? <SuggestEvent today={data.today} onClose={close} onSent={() => { setSuggesting(false); void load(); }} /> : null}
    </div></SalesShell>
  );
}
