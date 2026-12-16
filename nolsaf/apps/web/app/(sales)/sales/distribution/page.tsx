"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ArrowRight, BarChart3, Check, Clipboard, ExternalLink, Globe2, Loader2, MessageCircle, RefreshCw, TrendingUp } from "lucide-react";
import SalesShell from "@/components/SalesShell";
import SalesPageHeader from "@/components/sales/SalesPageHeader";
import apiClient from "@/lib/apiClient";

type Outcomes = { completed: number; confirmed: number; unfinished: number; cancelled: number };
type Reservations = { requested: number; active: number; closed: number; cancelled: number };
type Row = { id: number; ref: string; title: string; place: string | null; opens: number; referredBookings: Outcomes; allBookings: number; referredReservations: Reservations; allReservations: number };
type Data = { url: string; days: number; summary: Outcomes & { properties: number; portfolioOpens: number; visitorSessions: number; propertyOpens: number; referredBookings: number; referredReservations: number; tenancy: Reservations }; sources: Array<{ source: string; opens: number }>; properties: Row[] };
const number = (value: number) => Number(value || 0).toLocaleString("en-US");

export default function SalesDistributionPage() {
  const [days, setDays] = useState<7 | 30 | 90>(30);
  const [data, setData] = useState<Data | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  const load = useCallback(async () => {
    setLoading(true); setError("");
    try { const response = await apiClient.get<Data>("/api/sales/distribution", { params: { days } }); setData(response.data); }
    catch (cause: any) { setError(cause?.response?.data?.error || "Could not load distribution performance."); }
    finally { setLoading(false); }
  }, [days]);
  useEffect(() => { void load(); }, [load]);

  const links = useMemo(() => data ? {
    main: data.url,
    instagram: `${data.url}?channel=instagram`,
    whatsapp: `${data.url}?channel=whatsapp`,
    facebook: `${data.url}?channel=facebook`,
  } : null, [data]);
  const copy = async (value: string) => {
    try { await navigator.clipboard.writeText(value); setCopied(true); window.setTimeout(() => setCopied(false), 2500); }
    catch { setError("Could not copy. Select and copy the link shown below."); }
  };
  const max = Math.max(1, data?.summary.portfolioOpens || 0);
  const funnel = data ? [
    { label: "Portfolio opens", value: data.summary.portfolioOpens, color: "bg-[#0d7668]" },
    { label: "Property opens", value: data.summary.propertyOpens, color: "bg-[#1c9c84]" },
    { label: "Bookings created", value: data.summary.referredBookings, color: "bg-[#d0a34d]" },
    { label: "Completed stays", value: data.summary.completed, color: "bg-[#0b4c42]" },
  ] : [];

  return <SalesShell><div className="w-full min-w-0 space-y-5">
    <SalesPageHeader icon={Globe2} title="Distribution" description="Share one collection of your approved properties and see what visitors do next." actions={<button type="button" onClick={() => void load()} disabled={loading} className="inline-flex h-10 items-center gap-2 rounded-lg border border-solid border-slate-300 bg-white px-3 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"><RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} /> Refresh</button>} />
    {error ? <p role="alert" className="m-0 rounded-lg border border-solid border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{error}</p> : null}
    {loading && !data ? <div className="grid min-h-64 place-items-center text-[#02665e]"><Loader2 className="h-6 w-6 animate-spin" /></div> : null}
    {data && links ? <>
      <section className="relative overflow-hidden rounded-xl bg-[#073d37] p-5 text-white sm:p-6">
        <div className="pointer-events-none absolute -right-8 -top-24 h-64 w-64 rounded-full bg-emerald-300/10 blur-2xl" />
        <div className="relative flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
          <div className="min-w-0"><p className="m-0 text-[11px] font-bold uppercase tracking-[0.17em] text-emerald-200">Your public collection</p><h2 className="m-0 mt-2 text-xl font-bold tracking-tight sm:text-2xl">One link. Every approved property.</h2><p className="m-0 mt-2 max-w-xl text-sm leading-6 text-emerald-50/75">Visitors browse your NoLSAF collection and book directly with NoLSAF. Your link stays the same as your portfolio grows.</p><p className="m-0 mt-4 break-all rounded-md border border-white/15 bg-black/10 px-3 py-2 font-mono text-xs text-emerald-50/85">{links.main}</p></div>
          <div className="flex shrink-0 flex-wrap gap-2"><button type="button" onClick={() => void copy(links.instagram)} className="inline-flex h-10 items-center gap-2 rounded-md border-0 bg-white px-4 text-sm font-bold text-[#073d37] hover:bg-emerald-50">{copied ? <Check className="h-4 w-4" /> : <Clipboard className="h-4 w-4" />}{copied ? "Copied" : "Copy for Instagram"}</button><a href={`https://wa.me/?text=${encodeURIComponent(`Explore these NoLSAF stays: ${links.whatsapp}`)}`} target="_blank" rel="noopener noreferrer" className="inline-flex h-10 items-center gap-2 rounded-md border border-solid border-white/30 bg-white/10 px-4 text-sm font-semibold text-white no-underline hover:bg-white/20"><MessageCircle className="h-4 w-4" /> WhatsApp</a><a href={links.main} target="_blank" rel="noopener noreferrer" className="inline-grid h-10 w-10 place-items-center rounded-md border border-solid border-white/30 text-white hover:bg-white/20" aria-label="Open public collection"><ExternalLink className="h-4 w-4" /></a></div>
        </div>
      </section>

      <div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="m-0 text-lg font-bold text-slate-950">Distribution performance</h2><p className="m-0 mt-0.5 text-xs text-slate-500">Anonymous visits and bookings from your portfolio link. Booking status changes update these totals.</p></div><div className="inline-flex rounded-lg border border-solid border-slate-200 bg-white p-1" role="group" aria-label="Reporting period">{([7, 30, 90] as const).map((n) => <button key={n} type="button" onClick={() => setDays(n)} aria-pressed={days === n} className={`h-8 rounded-md border-0 px-3 text-xs font-bold ${days === n ? "bg-[#02665e] text-white" : "bg-transparent text-slate-500 hover:text-slate-900"}`}>{n} days</button>)}</div></div>
      <section className="grid overflow-hidden rounded-xl border border-solid border-slate-200 bg-slate-200 sm:grid-cols-2 lg:grid-cols-4" aria-label="Distribution figures">
        {[
          { label: "Collection opens", value: data.summary.portfolioOpens, note: `${number(data.summary.visitorSessions)} new browser sessions` },
          { label: "Property opens", value: data.summary.propertyOpens, note: "From your collection" },
          { label: "Bookings created", value: data.summary.referredBookings, note: "From your collection" },
          { label: "Completed stays", value: data.summary.completed, note: "Guests checked out" },
        ].map((item) => <div key={item.label} className="min-w-0 bg-white p-4"><p className="m-0 text-xs font-medium text-slate-500">{item.label}</p><p className="m-0 mt-1 text-2xl font-bold tabular-nums text-slate-950">{number(item.value)}</p><p className="m-0 mt-1 text-xs text-slate-500">{item.note}</p></div>)}
      </section>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-xs"><span className="font-semibold text-slate-500">Opens by link:</span>{data.sources.length ? data.sources.map((item) => <span key={item.source} className="inline-flex items-center gap-1.5 rounded-md border border-solid border-slate-200 bg-white px-2.5 py-1 text-slate-700"><span className="capitalize">{item.source}</span><strong className="tabular-nums text-slate-950">{number(item.opens)}</strong></span>) : <span className="text-slate-500">No opens in this period</span>}</div>
      <section className="grid gap-4 lg:grid-cols-[minmax(0,1.4fr)_minmax(280px,1fr)]">
        <article className="rounded-xl border border-solid border-slate-200 bg-white p-5"><div className="flex items-center gap-2"><BarChart3 className="h-4 w-4 text-[#02665e]" /><h3 className="m-0 text-sm font-bold text-slate-900">From opening to stay</h3></div><div className="mt-5 space-y-4">{funnel.map((item) => <div key={item.label}><div className="mb-1.5 flex justify-between gap-3 text-xs"><span className="text-slate-600">{item.label}</span><strong className="tabular-nums text-slate-900">{number(item.value)}</strong></div><div className="h-2 overflow-hidden rounded-full bg-slate-100"><div className={`h-full rounded-full transition-[width] duration-500 ${item.color}`} style={{ width: `${Math.max(item.value ? 2 : 0, Math.min(100, (item.value / max) * 100))}%` }} /></div></div>)}</div><p className="m-0 mt-5 text-xs leading-5 text-slate-500">Property opens can exceed collection opens when a visitor explores several listings.</p></article>
        <article className="rounded-xl border border-solid border-slate-200 bg-white p-5"><div className="flex items-center gap-2"><TrendingUp className="h-4 w-4 text-[#02665e]" /><h3 className="m-0 text-sm font-bold text-slate-900">Stay booking outcomes</h3></div><div className="mt-4 divide-y divide-slate-100">{[
          ["Completed stays", data.summary.completed, "Checked out"], ["Confirmed stays", data.summary.confirmed, "Confirmed or checked in"], ["Unfinished bookings", data.summary.unfinished, "Created, awaiting confirmation"], ["Cancelled or expired", data.summary.cancelled, "Did not complete"],
        ].map(([label, value, note]) => <div key={String(label)} className="flex items-center justify-between gap-3 py-3"><div><p className="m-0 text-sm font-semibold text-slate-800">{label}</p><p className="m-0 text-xs text-slate-500">{note}</p></div><strong className="text-lg tabular-nums text-slate-950">{number(Number(value))}</strong></div>)}</div></article>
      </section>
      <section className="rounded-xl border border-solid border-slate-200 bg-white px-5 py-4"><div className="flex flex-wrap items-center justify-between gap-3"><div><h3 className="m-0 text-sm font-bold text-slate-900">Long stay reservations</h3><p className="m-0 mt-1 text-xs text-slate-500">Tracked separately from short stay bookings.</p></div><strong className="text-xl tabular-nums text-[#02665e]">{number(data.summary.referredReservations)} <span className="text-xs font-medium text-slate-500">from your link</span></strong></div><div className="mt-3 flex flex-wrap gap-x-5 gap-y-2 border-0 border-t border-solid border-slate-100 pt-3 text-xs text-slate-600"><span>In progress <strong className="text-slate-900">{number(data.summary.tenancy.requested)}</strong></span><span>Active <strong className="text-slate-900">{number(data.summary.tenancy.active)}</strong></span><span>Closed <strong className="text-slate-900">{number(data.summary.tenancy.closed)}</strong></span><span>Cancelled <strong className="text-slate-900">{number(data.summary.tenancy.cancelled)}</strong></span></div></section>
      <section className="overflow-hidden rounded-xl border border-solid border-slate-200 bg-white"><div className="flex flex-wrap items-baseline justify-between gap-3 px-5 py-4"><div><h2 className="m-0 text-base font-bold text-slate-950">Your approved properties</h2><p className="m-0 mt-1 text-xs text-slate-500">Portfolio-link activity and total bookings across all channels are shown separately.</p></div><span className="text-xs font-semibold text-slate-500">{data.summary.properties} live</span></div><div className="divide-y divide-slate-100 border-0 border-t border-solid border-slate-100">{data.properties.length ? data.properties.map((p) => <div key={p.id} className="grid gap-3 px-5 py-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center"><div className="min-w-0"><p className="m-0 truncate text-sm font-bold text-slate-900">{p.title}</p><p className="m-0 mt-0.5 text-xs text-slate-500">{p.place || "Location not recorded"}</p></div><div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs"><span><strong className="text-sm tabular-nums text-slate-900">{number(p.opens)}</strong> <span className="text-slate-500">opens</span></span><span><strong className="text-sm tabular-nums text-slate-900">{number(Object.values(p.referredBookings).reduce((a, b) => a + b, 0))}</strong> <span className="text-slate-500">link bookings</span></span><span><strong className="text-sm tabular-nums text-slate-900">{number(p.allBookings)}</strong> <span className="text-slate-500">all bookings</span></span><Link href={`/sales/properties/${p.ref}`} className="inline-flex items-center gap-1 font-semibold text-[#02665e] no-underline hover:underline">Details <ArrowRight className="h-3.5 w-3.5" /></Link></div></div>) : <p className="m-0 px-5 py-8 text-sm text-slate-500">Approved attributed properties will appear here as they become active.</p>}</div></section>
      {data.properties.length ? <section className="overflow-hidden rounded-xl border border-solid border-slate-200 bg-white"><div className="px-5 py-4"><h2 className="m-0 text-base font-bold text-slate-950">Conversion by property</h2><p className="m-0 mt-1 text-xs text-slate-500">Current outcomes for bookings and reservations created through your link.</p></div><div className="divide-y divide-slate-100 border-0 border-t border-solid border-slate-100">{data.properties.map((p) => <div key={p.id} className="px-5 py-3"><p className="m-0 truncate text-sm font-semibold text-slate-900">{p.title}</p><div className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-xs text-slate-600"><span>Completed stays <strong className="text-slate-900">{number(p.referredBookings.completed)}</strong></span><span>Confirmed <strong className="text-slate-900">{number(p.referredBookings.confirmed)}</strong></span><span>Unfinished <strong className="text-slate-900">{number(p.referredBookings.unfinished)}</strong></span><span>Cancelled <strong className="text-slate-900">{number(p.referredBookings.cancelled)}</strong></span><span>Long stay reservations <strong className="text-slate-900">{number(Object.values(p.referredReservations).reduce((a, b) => a + b, 0))}</strong></span></div></div>)}</div></section> : null}
      <p className="m-0 text-xs leading-5 text-slate-500">Counts reflect visits recorded from your link. A booking or reservation is attributed only if the visitor opens an actively attributed property and creates it within 30 days. These reporting counts never change commission or payment.</p>
    </> : null}
  </div></SalesShell>;
}
