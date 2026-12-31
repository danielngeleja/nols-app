"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight, CalendarHeart, Loader2, Plus } from "lucide-react";
import SalesShell from "@/components/SalesShell";
import type { Figures } from "@/components/sales/EventFigures";
import SalesPageHeader from "@/components/sales/SalesPageHeader";
import apiClient from "@/lib/apiClient";
import { eventDays, placesLine, type EventBasics, type ProgrammeShort } from "@/lib/eventStays";
import { daysLeft } from "@/lib/partnerEvent";
import { EMPTY, type Application } from "@/lib/eventApplication";
import ProgrammePitch from "./ProgrammePitch";
import SentEvents, { type SentEvent } from "./SentEvents";
import SuggestEvent from "./SuggestEvent";
import css from "./partner-events.module.css";

type Row = EventBasics & { programme?: ProgrammeShort | null; state: "LIVE" | "ENDED"; url: string; figures: Figures };
type Data = { blocked: string | null; earning: boolean; today: string; events: Row[]; suggested: SentEvent[] };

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
  // Null: closed. EMPTY: a new event, or the draft kept on this device.
  const [applying, setApplying] = useState<Application | null>(null);
  const load = useCallback(async () => {
    setError("");
    try { setData((await apiClient.get<Data>("/api/sales/events")).data); }
    catch (cause: any) { setError(cause?.response?.data?.error || "Could not load events."); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  const close = useCallback(() => setApplying(null), []);

  const programmes = data?.events.filter((e) => e.programme) ?? [], others = data?.events.filter((e) => !e.programme) ?? [];
  const rows = (events: Row[]) => <ul className={css.list}>{events.map((row) => <EventRow key={row.slug} row={row} today={data!.today} />)}</ul>;
  return (
    <SalesShell><div className="w-full min-w-0 space-y-4">
      <SalesPageHeader title="Manage Events" description="Bring guests to a big event, and owners who can host them." icon={CalendarHeart}
        actions={data ? <button type="button" onClick={() => setApplying(EMPTY)} className={`${action} w-full border-slate-300 bg-white text-slate-700 hover:bg-slate-50 sm:w-auto`}><Plus className="h-3.5 w-3.5" />Apply for an event page</button> : undefined} />
      {error ? <p role="alert" className="m-0 rounded-lg border border-solid border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{error}</p> : null}
      {data?.blocked ? <p className="m-0 rounded-lg border border-solid border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">{data.blocked}</p> : null}
      {!data && !error ? <div className="grid min-h-48 place-items-center text-[#02665e]"><Loader2 className="h-6 w-6 animate-spin" aria-label="Loading events" /></div> : null}

      {data && !data.blocked ? <ProgrammePitch /> : null}
      {data ? (
        <section className={css.page} aria-label="Events you can share">
          {data.events.length
            ? <>{programmes.length ? <><h2 className={css.kind}>Programmes<small>Stay and entry together, only at places that joined</small></h2>{rows(programmes)}</> : null}{programmes.length && others.length ? <h2 className={css.kind}>Other events<small>Any stay near the venue</small></h2> : null}{others.length ? rows(others) : null}</>
            : <div className="rounded-lg border border-solid border-slate-200 bg-white px-5 py-8 text-center"><p className="m-0 text-[15px] font-semibold text-slate-900">No events to share yet</p><p className="m-0 mt-1 text-[13px] text-slate-600">Know a marathon, festival or conference guests travel for? Apply for its page.</p></div>}
        </section>
      ) : null}

      {data?.suggested.length ? <SentEvents events={data.suggested} today={data.today} onAgain={setApplying} /> : null}
      {data ? <p className="m-0 text-xs leading-5 text-slate-500">Guests who book within 30 days of opening your link are counted for you. Your own visits while signed in are not. Paid counts paid stays that were not cancelled.{data.earning ? " Earnings follow your referral rate and monthly cap; a stay another partner signed earns only the share NoLSAF sets for that event." : ""}</p> : null}
      {applying && data ? <SuggestEvent from={applying} today={data.today} onClose={close} onSent={() => { setApplying(null); void load(); }} /> : null}
    </div></SalesShell>
  );
}
