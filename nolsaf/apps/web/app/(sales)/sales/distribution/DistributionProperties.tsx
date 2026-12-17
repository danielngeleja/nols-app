"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ArrowRight, ChevronDown, Copy, Eye, EyeOff, MessageCircle, Pin, PinOff, Search, X } from "lucide-react";
import apiClient from "@/lib/apiClient";

type Outcomes = { completed: number; confirmed: number; unfinished: number; cancelled: number };
type Reservations = { requested: number; active: number; closed: number; cancelled: number };
export type DistributionProperty = { ref: string; slug: string; pinned: boolean; hidden: boolean; title: string; place: string | null; rentalMode: "NIGHTLY" | "LONG_STAY"; pick?: boolean; earningStatus: "ACTIVE" | "VERIFIED" | "PICK"; opens: number; referredBookings: Outcomes; allBookings: number; referredReservations: Reservations; allReservations: number };
const number = (value: number) => value.toLocaleString("en-US");
const linkedCount = (row: DistributionProperty) => row.rentalMode === "LONG_STAY" ? Object.values(row.referredReservations).reduce((sum, value) => sum + value, 0) : Object.values(row.referredBookings).reduce((sum, value) => sum + value, 0);

/** Pin, hide or share one stay. Pins lead the public collection; hidden stays still earn as usual. */
function StayActions({ row, url, maxPinned, pinnedCount, onChanged }: { row: DistributionProperty; url: string; maxPinned: number; pinnedCount: number; onChanged: () => void }) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const stayLink = (channel: string) => `${url}${url.includes("?") ? "&" : "?"}stay=${encodeURIComponent(row.slug)}&channel=${channel}`;
  const change = async (body: { pinned?: boolean; hidden?: boolean }) => {
    setBusy(true); setMessage("");
    try { await apiClient.put(`/api/sales/distribution/items/${encodeURIComponent(row.ref)}`, body); onChanged(); }
    catch (cause: any) { setMessage(cause?.response?.data?.error || "That did not save."); }
    finally { setBusy(false); }
  };
  const copy = async () => {
    try { await navigator.clipboard.writeText(stayLink("copy")); setMessage("Link copied"); window.setTimeout(() => setMessage(""), 1800); }
    catch { setMessage("Could not copy"); }
  };
  const removePick = async () => {
    setBusy(true); setMessage("");
    try { await apiClient.delete(`/api/sales/distribution/picks/${encodeURIComponent(row.ref)}`); onChanged(); }
    catch (cause: any) { setMessage(cause?.response?.data?.error || "That did not save."); }
    finally { setBusy(false); }
  };
  const pinFull = !row.pinned && pinnedCount >= maxPinned;
  const button = "inline-flex h-7 items-center gap-1 rounded-md border border-solid border-slate-200 bg-white px-2 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40";
  return <div className="flex flex-wrap items-center gap-1.5">
    <button type="button" disabled={busy || row.hidden || pinFull} title={pinFull ? `You can pin up to ${maxPinned} stays` : undefined} onClick={() => void change({ pinned: !row.pinned })} className={button}>{row.pinned ? <PinOff className="h-3.5 w-3.5" /> : <Pin className="h-3.5 w-3.5" />}{row.pinned ? "Unpin" : "Pin to top"}</button>
    {row.pick
      ? <button type="button" disabled={busy} onClick={() => void removePick()} className={button}><X className="h-3.5 w-3.5" />Remove pick</button>
      : <button type="button" disabled={busy} onClick={() => void change({ hidden: !row.hidden })} className={button}>{row.hidden ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}{row.hidden ? "Show in collection" : "Hide"}</button>}
    {!row.hidden ? <><button type="button" onClick={() => void copy()} className={button}><Copy className="h-3.5 w-3.5" />Copy stay link</button>
    <a href={`https://wa.me/?text=${encodeURIComponent(`${row.title} on NoLSAF: ${stayLink("whatsapp")}`)}`} target="_blank" rel="noopener noreferrer" className={`${button} no-underline`}><MessageCircle className="h-3.5 w-3.5" />WhatsApp</a></> : null}
    {message ? <span className="text-[11px] font-semibold text-[#02665e]" role="status">{message}</span> : null}
  </div>;
}

export default function DistributionProperties({ rows, url, maxPinned, onChanged }: { rows: DistributionProperty[]; url: string; maxPinned: number; onChanged: () => void }) {
  const pinnedCount = rows.filter((row) => row.pinned).length;
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<"opens" | "starts" | "name">("opens");
  const [page, setPage] = useState(1);
  useEffect(() => { setPage(1); }, [query, sort, rows.length]);
  const filtered = useMemo(() => rows.filter((row) => `${row.title} ${row.place || ""}`.toLowerCase().includes(query.trim().toLowerCase())).sort((a, b) => sort === "opens" ? b.opens - a.opens || a.title.localeCompare(b.title) : sort === "starts" ? linkedCount(b) - linkedCount(a) || a.title.localeCompare(b.title) : a.title.localeCompare(b.title)), [rows, query, sort]);
  const pages = Math.max(1, Math.ceil(filtered.length / 10));
  const visible = filtered.slice((page - 1) * 10, page * 10);
  const maxOpens = rows.reduce((highest, row) => Math.max(highest, row.opens), 1);

  return <section className="overflow-hidden rounded-lg border border-solid border-slate-200 bg-white">
    <div className="flex flex-wrap items-end justify-between gap-3 px-4 py-4 sm:px-5"><div><h2 className="m-0 text-base font-bold text-slate-950">Property performance</h2><p className="m-0 mt-1 text-xs text-slate-500">{rows.length} approved {rows.length === 1 ? "property" : "properties"} · Link activity and booking outcomes in one place</p></div>{rows.length > 5 ? <div className="flex flex-wrap gap-2"><label className="relative"><Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" /><span className="sr-only">Search properties</span><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Find a property" className="h-9 w-44 rounded-md border border-solid border-slate-200 bg-white pl-8 pr-2 text-xs outline-none focus:border-[#02665e]" /></label><select aria-label="Sort properties" value={sort} onChange={(event) => setSort(event.target.value as typeof sort)} className="h-9 rounded-md border border-solid border-slate-200 bg-white px-2 text-xs font-semibold text-slate-700"><option value="opens">Most opened</option><option value="starts">Most bookings</option><option value="name">Name</option></select></div> : null}</div>
    {visible.length ? <div className="divide-y divide-slate-100 border-0 border-t border-solid border-slate-100">{visible.map((row) => {
      const isLongStay = row.rentalMode === "LONG_STAY";
      const linked = linkedCount(row);
      const all = isLongStay ? row.allReservations : row.allBookings;
      return <details key={row.ref} className={`group ${row.hidden ? "bg-slate-50/60" : ""}`}><summary className="cursor-pointer list-none px-4 py-3.5 transition hover:bg-slate-50 [&::-webkit-details-marker]:hidden sm:px-5"><div className="grid items-center gap-3 lg:grid-cols-[minmax(220px,1.5fr)_minmax(0,1.2fr)_24px]"><div className="min-w-0"><div className="flex flex-wrap items-center gap-2"><span className="truncate text-sm font-bold text-slate-950">{row.title}</span><span className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${row.earningStatus === "ACTIVE" ? "bg-emerald-50 text-emerald-800" : row.earningStatus === "PICK" ? "bg-indigo-50 text-indigo-800" : "bg-amber-50 text-amber-800"}`}>{row.earningStatus === "ACTIVE" ? "Earning active" : row.earningStatus === "PICK" ? "NoLSAF pick" : "Verified"}</span>{row.pinned ? <span className="rounded bg-amber-50 px-1.5 py-0.5 text-[10px] font-bold text-amber-800">Pinned</span> : null}{row.hidden ? <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-600">Hidden from collection</span> : null}</div><p className="m-0 mt-0.5 text-[11px] text-slate-500">{row.place || "Tanzania"} · {isLongStay ? "Long stay" : "Short stay"}</p></div><div className="grid grid-cols-3 gap-2 text-center lg:text-right"><div><strong className="block text-sm tabular-nums text-slate-950">{number(row.opens)}</strong><span className="text-[10px] text-slate-500">Opens</span></div><div><strong className="block text-sm tabular-nums text-slate-950">{number(linked)}</strong><span className="text-[10px] text-slate-500">From link</span></div><div><strong className="block text-sm tabular-nums text-slate-950">{number(all)}</strong><span className="text-[10px] text-slate-500">All channels</span></div></div><ChevronDown className="hidden h-4 w-4 text-slate-400 transition group-open:rotate-180 lg:block" /></div><div className="mt-2 h-1 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-[#0d8776] transition-[width] duration-300" style={{ width: `${Math.max(row.opens ? 2 : 0, row.opens / maxOpens * 100)}%` }} /></div></summary><div className="flex flex-wrap items-center justify-between gap-3 border-0 border-t border-solid border-slate-100 bg-slate-50/70 px-4 py-3 text-xs sm:px-5"><div className="flex flex-wrap gap-x-4 gap-y-1 text-slate-600">{isLongStay ? <><span>In progress <b className="text-slate-900">{row.referredReservations.requested}</b></span><span>Active <b className="text-slate-900">{row.referredReservations.active}</b></span><span>Closed <b className="text-slate-900">{row.referredReservations.closed}</b></span><span>Cancelled <b className="text-slate-900">{row.referredReservations.cancelled}</b></span></> : <><span>Completed <b className="text-slate-900">{row.referredBookings.completed}</b></span><span>Confirmed <b className="text-slate-900">{row.referredBookings.confirmed}</b></span><span>Unfinished <b className="text-slate-900">{row.referredBookings.unfinished}</b></span><span>Cancelled <b className="text-slate-900">{row.referredBookings.cancelled}</b></span></>}</div>{row.pick ? <a href={`/public/properties/${row.slug}`} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-bold text-[#02665e] no-underline hover:underline">View stay <ArrowRight className="h-3.5 w-3.5" /></a> : <Link href={`/sales/properties/${row.ref}`} className="inline-flex items-center gap-1 font-bold text-[#02665e] no-underline hover:underline">Property details <ArrowRight className="h-3.5 w-3.5" /></Link>}<div className="basis-full"><StayActions row={row} url={url} maxPinned={maxPinned} pinnedCount={pinnedCount} onChanged={onChanged} /></div></div></details>;
    })}</div> : <p className="m-0 border-0 border-t border-solid border-slate-100 px-5 py-8 text-sm text-slate-500">{rows.length ? "No properties match that search." : "Approved properties linked to your account will appear here."}</p>}
    {pages > 1 ? <div className="flex items-center justify-between border-0 border-t border-solid border-slate-100 px-4 py-3 text-xs text-slate-500 sm:px-5"><span>Showing {(page - 1) * 10 + 1}–{Math.min(page * 10, filtered.length)} of {filtered.length}</span><div className="flex gap-2"><button type="button" onClick={() => setPage((value) => Math.max(1, value - 1))} disabled={page === 1} className="rounded-md border border-solid border-slate-200 bg-white px-2.5 py-1.5 font-semibold text-slate-700 disabled:opacity-40">Previous</button><button type="button" onClick={() => setPage((value) => Math.min(pages, value + 1))} disabled={page === pages} className="rounded-md border border-solid border-slate-200 bg-white px-2.5 py-1.5 font-semibold text-slate-700 disabled:opacity-40">Next</button></div></div> : null}
  </section>;
}
