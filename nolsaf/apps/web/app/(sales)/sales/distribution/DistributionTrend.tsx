"use client";

import { useState } from "react";
import { Activity } from "lucide-react";

export type DistributionDay = { day: string; collectionOpens: number; propertyOpens: number; bookings: number; reservations: number };
type Outcomes = { completed: number; confirmed: number; unfinished: number; cancelled: number };
type Reservations = { requested: number; active: number; closed: number; cancelled: number };

const dateLabel = (day: string) => new Date(`${day}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
const outcomeTone = {
  emerald: "border-emerald-500 bg-emerald-50/60 text-emerald-800",
  teal: "border-teal-500 bg-teal-50/60 text-teal-800",
  amber: "border-amber-500 bg-amber-50/60 text-amber-800",
  rose: "border-rose-400 bg-rose-50/60 text-rose-800",
  slate: "border-slate-400 bg-slate-50 text-slate-700",
} as const;
function OutcomeLine({ label, value, tone }: { label: string; value: number; tone: keyof typeof outcomeTone }) {
  return <div className={`flex items-center justify-between border-0 border-l-[3px] border-solid px-2.5 py-1.5 text-xs ${outcomeTone[tone]}`}><span>{label}</span><strong className="tabular-nums">{value}</strong></div>;
}

export default function DistributionTrend({ days, trend, bookings, stays }: { days: number; trend: DistributionDay[]; bookings: Outcomes; stays: Reservations }) {
  const [showAll, setShowAll] = useState(false);
  const activeDays = trend.filter((day) => day.collectionOpens || day.propertyOpens || day.bookings || day.reservations).reverse();
  const visibleDays = showAll ? activeDays : activeDays.slice(0, 5);
  const largest = Math.max(1, ...activeDays.flatMap((day) => [day.collectionOpens, day.propertyOpens, day.bookings + day.reservations]));
  const bookingTotal = bookings.completed + bookings.confirmed + bookings.unfinished + bookings.cancelled;
  const stayTotal = stays.requested + stays.active + stays.closed + stays.cancelled;
  return <section className="space-y-3">
    <article className="min-w-0 rounded-lg border border-solid border-slate-200 bg-white p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-2"><div><h3 className="m-0 flex items-center gap-2 text-sm font-bold text-slate-950"><Activity className="h-4 w-4 text-[#02665e]" />Active days</h3><p className="m-0 mt-1 text-xs text-slate-500">Opens and booking or reservation starts, by recorded date.</p></div><span className="text-[11px] font-semibold text-slate-400">Last {days} days</span></div>
      {activeDays.length ? <div className="mt-3 divide-y divide-slate-100">{visibleDays.map((day) => <div key={day.day} className="grid gap-2 py-3 sm:grid-cols-[78px_minmax(0,1fr)]"><strong className="text-xs text-slate-700">{dateLabel(day.day)}</strong><div className="space-y-1.5">{[
        { label: "Collection", value: day.collectionOpens, color: "bg-[#087667]" },
        { label: "Properties", value: day.propertyOpens, color: "bg-[#5ab3a4]" },
        { label: "Starts", value: day.bookings + day.reservations, color: "bg-[#d79942]" },
      ].map((item) => <div key={item.label} className="grid grid-cols-[72px_minmax(0,1fr)_24px] items-center gap-2 text-[11px]"><span className="text-slate-500">{item.label}</span><span className="h-1.5 overflow-hidden rounded-full bg-slate-100"><span className={`block h-full rounded-full transition-[width] duration-300 ${item.color}`} style={{ width: `${item.value / largest * 100}%` }} /></span><strong className="text-right tabular-nums text-slate-700">{item.value}</strong></div>)}</div></div>)}</div> : <p className="m-0 mt-4 rounded-md bg-slate-50 px-3 py-4 text-xs text-slate-500">No link activity in this period yet.</p>}
      {activeDays.length > 5 ? <button type="button" onClick={() => setShowAll((value) => !value)} className="mt-2 border-0 bg-transparent p-0 text-xs font-bold text-[#02665e] hover:underline">{showAll ? "Show recent days" : `Show all ${activeDays.length} active days`}</button> : null}
    </article>
    <article className="rounded-lg border border-solid border-slate-200 bg-white p-4 sm:p-5"><h3 className="m-0 text-sm font-bold text-slate-950">Bookings from your shared link</h3><p className="m-0 mt-1 text-xs text-slate-500">Outcomes for bookings connected to a collection visit in this period. Bookings from other channels are shown under each property.</p><div className="mt-3 grid gap-4 md:grid-cols-2"><div><div className="flex items-baseline justify-between pb-1.5"><span className="text-xs font-semibold text-slate-700">Stay bookings</span><strong className="text-base tabular-nums text-slate-950">{bookingTotal}</strong></div><div className="space-y-1"><OutcomeLine label="Completed" value={bookings.completed} tone="emerald" /><OutcomeLine label="Confirmed" value={bookings.confirmed} tone="teal" /><OutcomeLine label="Unfinished" value={bookings.unfinished} tone="amber" /><OutcomeLine label="Cancelled" value={bookings.cancelled} tone="rose" /></div></div><div><div className="flex items-baseline justify-between pb-1.5"><span className="text-xs font-semibold text-slate-700">Long stay reservations</span><strong className="text-base tabular-nums text-slate-950">{stayTotal}</strong></div><div className="space-y-1"><OutcomeLine label="In progress" value={stays.requested} tone="amber" /><OutcomeLine label="Active" value={stays.active} tone="teal" /><OutcomeLine label="Closed" value={stays.closed} tone="slate" /><OutcomeLine label="Cancelled" value={stays.cancelled} tone="rose" /></div></div></div></article>
  </section>;
}
