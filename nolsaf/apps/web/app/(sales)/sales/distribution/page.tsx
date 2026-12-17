"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Globe2, Loader2, RefreshCw } from "lucide-react";
import SalesShell from "@/components/SalesShell";
import SalesPageHeader from "@/components/sales/SalesPageHeader";
import apiClient from "@/lib/apiClient";
import SalesDistributionShare from "./SalesDistributionShare";
import DistributionTrend, { type DistributionDay } from "./DistributionTrend";
import DistributionProperties, { type DistributionProperty } from "./DistributionProperties";

type Outcomes = { completed: number; confirmed: number; unfinished: number; cancelled: number };
type Reservations = { requested: number; active: number; closed: number; cancelled: number };
type Data = { url: string; days: number; summary: Outcomes & { properties: number; portfolioOpens: number; visitorSessions: number; propertyOpens: number; referredBookings: number; referredReservations: number; tenancy: Reservations }; sources: Array<{ source: string; opens: number }>; trend: DistributionDay[]; properties: DistributionProperty[] };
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
    <SalesPageHeader icon={Globe2} title="Distribution" description="Share one collection of your approved properties and see what visitors do next." actions={<button type="button" onClick={() => void load()} disabled={loading} className="inline-flex h-10 items-center gap-2 rounded-lg border border-solid border-slate-300 bg-white px-3 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"><RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} /> Refresh</button>} />
    {error ? <p role="alert" className="m-0 rounded-lg border border-solid border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{error}</p> : null}
    {loading && !data ? <div className="grid min-h-64 place-items-center text-[#02665e]"><Loader2 className="h-6 w-6 animate-spin" /></div> : null}
    {data ? <>
      <SalesDistributionShare url={data.url} />

      <div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="m-0 text-lg font-bold text-slate-950">Distribution performance</h2><p className="m-0 mt-0.5 text-xs text-slate-500">Anonymous visits and bookings from your portfolio link. Booking status changes update these totals.</p></div><div className="inline-flex rounded-lg border border-solid border-slate-200 bg-white p-1" role="group" aria-label="Reporting period">{([7, 30, 90] as const).map((n) => <button key={n} type="button" onClick={() => setDays(n)} aria-pressed={days === n} className={`h-8 rounded-md border-0 px-3 text-xs font-bold ${days === n ? "bg-[#02665e] text-white" : "bg-transparent text-slate-500 hover:text-slate-900"}`}>{n} days</button>)}</div></div>
      <section className="grid overflow-hidden rounded-xl border border-solid border-slate-200 bg-slate-200 sm:grid-cols-2 lg:grid-cols-4" aria-label="Distribution figures">
        {[
          { label: "Collection opens", value: data.summary.portfolioOpens, note: `${number(data.summary.visitorSessions)} new browser sessions` },
          { label: "Property opens", value: data.summary.propertyOpens, note: "From your collection" },
          { label: "Stay bookings", value: data.summary.referredBookings, note: "Created from your link" },
          { label: "Completed stays", value: data.summary.completed, note: "Guests checked out" },
        ].map((item) => <div key={item.label} className="min-w-0 bg-white px-3 py-3"><p className="m-0 text-[11px] font-medium text-slate-500">{item.label}</p><p className="m-0 mt-0.5 text-xl font-bold tabular-nums text-slate-950">{number(item.value)}</p><p className="m-0 mt-0.5 text-[11px] text-slate-500">{item.note}</p></div>)}
      </section>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-xs"><span className="font-semibold text-slate-500">Opens by link:</span>{data.sources.length ? data.sources.map((item) => <span key={item.source} className="inline-flex items-center gap-1.5 rounded-md border border-solid border-slate-200 bg-white px-2.5 py-1 text-slate-700"><span className="capitalize">{item.source}</span><strong className="tabular-nums text-slate-950">{number(item.opens)}</strong></span>) : <span className="text-slate-500">No opens in this period</span>}</div>
      <DistributionTrend days={data.days} trend={data.trend} bookings={data.summary} stays={data.summary.tenancy} />
      <DistributionProperties rows={data.properties} />
      <p className="m-0 text-xs leading-5 text-slate-500">Counts reflect recorded link visits. A booking or reservation is counted only when a visitor opens a verified or active property from this collection and creates it within 30 days. Reporting never changes commission or payment.</p>
    </> : null}
  </div></SalesShell>;
}
