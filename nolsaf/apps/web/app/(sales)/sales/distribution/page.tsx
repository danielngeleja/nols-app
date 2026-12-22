"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Globe2, Loader2, RefreshCw } from "lucide-react";
import SalesShell from "@/components/SalesShell";
import apiClient from "@/lib/apiClient";
import SalesDistributionShare from "./SalesDistributionShare";
import DistributionTrend, { type DistributionDay } from "./DistributionTrend";
import DistributionProperties, { type DistributionProperty } from "./DistributionProperties";
import DistributionSources, { type DistributionSource } from "./DistributionSources";
import DistributionSettings, { type CollectionSettings } from "./DistributionSettings";
import DistributionPicks from "./DistributionPicks";
import DistributionTours, { type ToursData } from "./DistributionTours";

type Outcomes = { completed: number; confirmed: number; unfinished: number; cancelled: number };
type Reservations = { requested: number; active: number; closed: number; cancelled: number };
type Line = { line: "STAYS" | "LONG_STAY" | "TOURS"; label: string };
type Data = { lines?: Line[]; tours?: ToursData; url: string; collection: CollectionSettings; days: number; summary: Outcomes & { tourBookings?: number; tourOpens?: number; properties: number; portfolioOpens: number; visitorSessions: number; propertyOpens: number; referredBookings: number; referredReservations: number; tenancy: Reservations }; sources: DistributionSource[]; trend: DistributionDay[]; properties: DistributionProperty[] };
const number = (value: number) => Number(value || 0).toLocaleString("en-US");

export default function SalesDistributionPage() {
  const [days, setDays] = useState<7 | 30 | 90>(30);
  const [data, setData] = useState<Data | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const requestId = useRef(0);
  const load = useCallback(async () => {
    const currentRequest = ++requestId.current;
    setLoading(true); setError("");
    try { const response = await apiClient.get<Data>("/api/sales/distribution", { params: { days } }); if (currentRequest === requestId.current) setData(response.data); }
    catch (cause: any) { if (currentRequest === requestId.current) setError(cause?.response?.data?.error || "Could not load distribution performance."); }
    finally { if (currentRequest === requestId.current) setLoading(false); }
  }, [days]);
  useEffect(() => { void load(); }, [load]);


  return <SalesShell><div className="w-full min-w-0 space-y-4">
    <header className="rounded-lg border border-solid border-slate-200 bg-white px-4 py-3.5 sm:px-5"><div className="flex items-center justify-between gap-3"><div className="flex min-w-0 items-center gap-3"><span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-[#02665e]/10 text-[#02665e]"><Globe2 className="h-4.5 w-4.5" /></span><div className="min-w-0"><p className="m-0 text-[10px] font-semibold text-[#02665e]">Sales workspace</p><h1 className="m-0 text-xl font-bold leading-tight tracking-tight text-slate-950">Distribution</h1></div></div><button type="button" onClick={() => void load()} disabled={loading} aria-label="Refresh distribution" title="Refresh distribution" className="grid h-9 w-9 shrink-0 place-items-center rounded-md border border-solid border-slate-200 bg-white text-slate-600 transition hover:bg-emerald-50 hover:text-[#02665e] disabled:opacity-50"><RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} /></button></div><p className="m-0 mt-2 text-[12px] leading-5 text-slate-600">Share what you sell from one link and follow the activity from it.</p>{data?.lines?.length ? <p className="m-0 mt-2 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500">You sell{data.lines.map((l) => <span key={l.line} className="rounded-[4px] bg-[#02665e]/10 px-1.5 py-0.5 font-semibold text-[#02665e]">{l.label}</span>)}<span className="text-slate-400">Set by NoLSAF</span></p> : null}</header>
    {error ? <p role="alert" className="m-0 rounded-lg border border-solid border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{error}</p> : null}
    {loading && !data ? <div className="grid min-h-64 place-items-center text-[#02665e]"><Loader2 className="h-6 w-6 animate-spin" /></div> : null}
    {data ? <>
      <SalesDistributionShare url={data.url} />
      <DistributionSettings settings={data.collection} url={data.url} heading={!data.tours?.sells || !data.tours.items.length ? "Explore your next stay" : data.properties.length ? "Stays and tours, picked for you" : "Explore your next trip"} onChanged={() => void load()} />
      {!data.lines || data.lines.some((l) => l.line !== "TOURS") ? <DistributionPicks settings={data.collection} picks={data.properties.filter((p) => p.pick)} days={data.days} onChanged={() => void load()} /> : null}
      {data.tours?.sells ? <DistributionTours tours={data.tours} settings={data.collection} days={data.days} onChanged={() => void load()} /> : null}

      <div><div className="flex items-center justify-between gap-2"><h2 className="m-0 min-w-0 text-[15px] font-bold text-slate-950 sm:text-lg">Distribution performance</h2><div className="inline-flex shrink-0 rounded-md border border-solid border-slate-200 bg-white p-0.5" role="group" aria-label="Reporting period">{([7, 30, 90] as const).map((n) => <button key={n} type="button" onClick={() => setDays(n)} aria-pressed={days === n} className={`h-7 rounded border-0 px-2 text-[11px] font-bold ${days === n ? "bg-[#02665e] text-white" : "bg-transparent text-slate-500 hover:text-slate-900"}`}>{n}d</button>)}</div></div><p className="m-0 mt-1 text-[11px] leading-4 text-slate-500">Link visits and booking activity for the selected period.</p></div>
      <section className={`grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-solid border-slate-200 bg-slate-200 ${data.tours?.sells ? "lg:grid-cols-5" : "lg:grid-cols-4"}`} aria-label="Distribution figures">
        {[
          { label: "Collection opens", value: data.summary.portfolioOpens, note: `${number(data.summary.visitorSessions)} new ${data.summary.visitorSessions === 1 ? "browser session" : "browser sessions"}` },
          { label: "Property opens", value: data.summary.propertyOpens, note: "From your collection" },
          { label: "Stay bookings", value: data.summary.referredBookings, note: "Created from your link" },
          { label: "Completed stays", value: data.summary.completed, note: "Guests checked out" },
          ...(data.tours?.sells ? [{ label: "Tour bookings", value: data.summary.tourBookings || 0, note: `${number(data.summary.tourOpens || 0)} tour ${data.summary.tourOpens === 1 ? "open" : "opens"}` }] : []),
        ].map((item) => <div key={item.label} className="min-w-0 bg-white px-3 py-2.5"><p className="m-0 text-[11px] font-medium text-slate-500">{item.label}</p><p className="m-0 mt-0.5 text-xl font-bold tabular-nums text-slate-950">{number(item.value)}</p><p className="m-0 mt-0.5 text-[10px] leading-4 text-slate-500">{item.note}</p></div>)}
      </section>
      <DistributionSources rows={data.sources} />
      <DistributionTrend days={data.days} trend={data.trend} bookings={data.summary} stays={data.summary.tenancy} />
      <DistributionProperties rows={data.properties} url={data.url} maxPinned={data.collection.maxPinned} onChanged={() => void load()} />
      <p className="m-0 text-xs leading-5 text-slate-500">Counts reflect recorded link visits. A booking or reservation is counted only when a visitor opens a verified or active property, one of your NoLSAF picks, or one of your tours from this collection and creates it within 30 days. Reopening within 30 minutes, your own visits while signed in, and link previews are not counted. Days follow East Africa Time. Reporting never changes the guest's price or payment.</p>
    </> : null}
  </div></SalesShell>;
}
