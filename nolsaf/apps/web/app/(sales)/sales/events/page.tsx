"use client";

import { useCallback, useEffect, useState } from "react";
import { CalendarHeart, Check, Copy, ExternalLink, Loader2, Plus, Share2 } from "lucide-react";
import SalesShell from "@/components/SalesShell";
import EventFigures, { type Figures } from "@/components/sales/EventFigures";
import SalesPageHeader from "@/components/sales/SalesPageHeader";
import apiClient from "@/lib/apiClient";
import { eventDays, placesLine, type EventBasics } from "@/lib/eventStays";
import SuggestEvent from "./SuggestEvent";

type Row = EventBasics & { state: "LIVE" | "ENDED"; url: string; figures: Figures };
type Suggested = { key: string; name: string; where: string; startsOn: string | null; expected: string | null; status: "WAITING" | "DECLINED"; reason: string | null };
type Data = { blocked: string | null; earning: boolean; today: string; events: Row[]; suggested: Suggested[] };

const action = "box-border inline-flex h-9 cursor-pointer items-center justify-center gap-1.5 rounded-md border border-solid px-3 text-xs font-semibold no-underline [font-family:inherit] disabled:cursor-default disabled:opacity-50";

function daysToGo(row: Row, today: string): string {
  if (row.state === "ENDED") return "Over";
  if (!row.startsOn) return "Upcoming";
  const days = Math.round((Date.parse(row.startsOn) - Date.parse(today)) / 86_400_000);
  return days > 1 ? `${days} days to go` : days === 1 ? "Tomorrow" : "Now";
}

function EventRow({ row, today, earning, blocked }: { row: Row; today: string; earning: boolean; blocked: boolean }) {
  const [copied, setCopied] = useState(false);
  const [city, setCity] = useState("");
  const cities = row.places.filter((p) => p.open);
  const link = (channel: string) => `${row.url}${city ? `&city=${city}` : ""}&channel=${channel}`;
  const copy = async () => {
    try { await navigator.clipboard.writeText(link("copy")); setCopied(true); window.setTimeout(() => setCopied(false), 1800); } catch { /* The link can still be opened and copied from the address bar. */ }
  };
  const share = async () => {
    const named = cities.find((p) => p.slug === city);
    const text = `Stays${named ? ` in ${named.region}` : ""} for ${row.name}`;
    if (typeof navigator.share === "function") { try { await navigator.share({ title: text, text, url: link("other") }); } catch { /* Cancelled. */ } return; }
    window.open(`https://wa.me/?text=${encodeURIComponent(`${text}: ${link("whatsapp")}`)}`, "_blank", "noopener,noreferrer");
  };
  const over = row.state === "ENDED";
  return (
    <li className="grid items-center gap-x-6 gap-y-3 border-0 border-t border-solid border-slate-100 px-4 py-3.5 first:border-t-0 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1.3fr)_auto] sm:px-5">
      <div className="min-w-0">
        <p className="m-0 flex flex-wrap items-center gap-x-2 gap-y-0.5"><strong className="text-[15px] font-semibold text-slate-950">{row.name}</strong><span className={`text-xs font-semibold ${over ? "text-slate-500" : "text-[#02665e]"}`}>{daysToGo(row, today)}</span></p>
        <p className="m-0 mt-0.5 text-[13px] leading-5 text-slate-600">{placesLine(row.places)}, {eventDays(row)}</p>
        {!over && cities.length > 1 ? (
          <label className="mt-1.5 inline-flex items-center gap-1.5 text-xs text-slate-600">My link opens<select value={city} onChange={(e) => setCity(e.target.value)} className="box-border !h-8 !w-auto rounded-md border border-solid border-slate-300 bg-white !py-0 !pl-2 !pr-8 !text-xs !leading-7 font-semibold text-slate-800 [font-family:inherit]"><option value="">the whole event</option>{cities.map((p) => <option key={p.slug} value={p.slug}>{p.region}</option>)}</select></label>
        ) : null}
      </div>
      <EventFigures figures={row.figures} earning={earning} mine />
      {over ? null : (
        <div className="flex gap-2">
          <button type="button" disabled={blocked} onClick={() => void copy()} className={`${action} flex-1 border-[#02665e] bg-[#02665e] text-white hover:bg-[#01534c]`}>{copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}{copied ? "Copied" : "Copy my link"}</button>
          <button type="button" disabled={blocked} onClick={() => void share()} className={`${action} border-slate-300 bg-white text-slate-700 hover:bg-slate-50`}><Share2 className="h-3.5 w-3.5" />Share</button>
          <a href={link("copy")} target="_blank" rel="noopener noreferrer" aria-label={`Open the page for ${row.name}`} title="Open the page" className={`${action} w-9 border-slate-300 bg-white !px-0 text-slate-700 hover:bg-slate-50`}><ExternalLink className="h-3.5 w-3.5" /></a>
        </div>
      )}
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
      <SalesPageHeader title="Events" description="Share stays near a big event with your own link. Guests who book within 30 days are counted for you." icon={CalendarHeart}
        actions={data ? <button type="button" onClick={() => setSuggesting(true)} className={`${action} w-full border-slate-300 bg-white text-slate-700 hover:bg-slate-50 sm:w-auto`}><Plus className="h-3.5 w-3.5" />Suggest an event</button> : undefined} />
      {error ? <p role="alert" className="m-0 rounded-lg border border-solid border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{error}</p> : null}
      {data?.blocked ? <p className="m-0 rounded-lg border border-solid border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">{data.blocked}</p> : null}
      {!data && !error ? <div className="grid min-h-48 place-items-center text-[#02665e]"><Loader2 className="h-6 w-6 animate-spin" aria-label="Loading events" /></div> : null}

      {data ? (
        <section className="overflow-hidden rounded-lg border border-solid border-slate-200 bg-white" aria-label="Events you can share">
          {data.events.length
            ? <ul className="m-0 list-none p-0">{data.events.map((row) => <EventRow key={row.slug} row={row} today={data.today} earning={data.earning} blocked={Boolean(data.blocked)} />)}</ul>
            : <div className="px-5 py-8 text-center"><p className="m-0 text-[15px] font-semibold text-slate-900">No events to share yet</p><p className="m-0 mt-1 text-[13px] text-slate-600">Know a marathon, festival or conference guests travel for? Suggest it.</p></div>}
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
      {data ? <p className="m-0 text-xs leading-5 text-slate-500">Your own visits while signed in and link previews are not counted. Booked counts paid stays that were not cancelled.{data.earning ? " Earnings follow your referral rate and monthly cap; a stay another partner signed earns only the share NoLSAF sets for that event." : ""}</p> : null}
      {suggesting && data ? <SuggestEvent today={data.today} onClose={close} onSent={() => { setSuggesting(false); void load(); }} /> : null}
    </div></SalesShell>
  );
}
