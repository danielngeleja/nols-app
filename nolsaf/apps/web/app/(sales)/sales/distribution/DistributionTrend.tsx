"use client";

import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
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
  const hasActivity = trend.some((day) => day.collectionOpens || day.propertyOpens || day.bookings || day.reservations);
  const bookingTotal = bookings.completed + bookings.confirmed + bookings.unfinished + bookings.cancelled;
  const stayTotal = stays.requested + stays.active + stays.closed + stays.cancelled;
  return <section className="grid gap-3 xl:grid-cols-[minmax(0,1.65fr)_minmax(280px,0.8fr)]">
    <article className="min-w-0 rounded-lg border border-solid border-slate-200 bg-white p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-2"><div><h3 className="m-0 flex items-center gap-2 text-sm font-bold text-slate-950"><Activity className="h-4 w-4 text-[#02665e]" />Activity over time</h3><p className="m-0 mt-1 text-xs text-slate-500">Recorded collection and property opens, with bookings started.</p></div><span className="text-[11px] font-semibold text-slate-400">Last {days} days</span></div>
      <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-[11px] font-semibold text-slate-600"><span className="inline-flex items-center gap-1.5"><i className="h-2 w-2 rounded-full bg-[#087667]" />Collection</span><span className="inline-flex items-center gap-1.5"><i className="h-2 w-2 rounded-full bg-[#5ab3a4]" />Properties</span><span className="inline-flex items-center gap-1.5"><i className="h-2 w-2 rounded-full bg-[#d79942]" />Bookings & reservations</span></div>
      {hasActivity ? <div className="mt-4 h-48 w-full sm:h-52"><ResponsiveContainer width="100%" height="100%"><AreaChart data={trend.map((day) => ({ ...day, starts: day.bookings + day.reservations }))} margin={{ top: 5, right: 5, left: -22, bottom: 0 }}><CartesianGrid strokeDasharray="4 4" vertical={false} stroke="#e8eeeb" /><XAxis dataKey="day" axisLine={false} tickLine={false} tickFormatter={dateLabel} interval={Math.max(0, Math.floor(days / 6))} tick={{ fill: "#64748b", fontSize: 10 }} /><YAxis allowDecimals={false} axisLine={false} tickLine={false} tick={{ fill: "#94a3b8", fontSize: 10 }} /><Tooltip labelFormatter={(value) => dateLabel(String(value))} formatter={(value, name) => [Number(value).toLocaleString("en-US"), name]} contentStyle={{ borderRadius: 8, borderColor: "#dce6e1", fontSize: 12 }} /><Area type="monotone" dataKey="collectionOpens" name="Collection opens" stroke="#087667" fill="#087667" fillOpacity={0.08} strokeWidth={2} dot={false} /><Area type="monotone" dataKey="propertyOpens" name="Property opens" stroke="#5ab3a4" fill="#5ab3a4" fillOpacity={0.04} strokeWidth={2} dot={false} /><Area type="monotone" dataKey="starts" name="Bookings started" stroke="#d79942" fill="#d79942" fillOpacity={0.04} strokeWidth={2} dot={false} /></AreaChart></ResponsiveContainer></div> : <div className="mt-4 grid h-32 place-items-center rounded-md bg-slate-50 text-center text-xs text-slate-500">No link activity in this period yet.</div>}
    </article>
    <article className="rounded-lg border border-solid border-slate-200 bg-white p-4 sm:p-5"><h3 className="m-0 text-sm font-bold text-slate-950">Booking outcomes</h3><p className="m-0 mt-1 text-xs text-slate-500">Current status of bookings created in this period.</p><div className="mt-4 flex items-baseline justify-between pb-1.5"><span className="text-xs font-semibold text-slate-700">Stay bookings</span><strong className="text-base tabular-nums text-slate-950">{bookingTotal}</strong></div><div className="space-y-1"><OutcomeLine label="Completed" value={bookings.completed} tone="emerald" /><OutcomeLine label="Confirmed" value={bookings.confirmed} tone="teal" /><OutcomeLine label="Unfinished" value={bookings.unfinished} tone="amber" /><OutcomeLine label="Cancelled" value={bookings.cancelled} tone="rose" /></div><div className="mt-4 flex items-baseline justify-between pb-1.5"><span className="text-xs font-semibold text-slate-700">Long stay reservations</span><strong className="text-base tabular-nums text-slate-950">{stayTotal}</strong></div><div className="space-y-1"><OutcomeLine label="In progress" value={stays.requested} tone="amber" /><OutcomeLine label="Active" value={stays.active} tone="teal" /><OutcomeLine label="Closed" value={stays.closed} tone="slate" /><OutcomeLine label="Cancelled" value={stays.cancelled} tone="rose" /></div></article>
  </section>;
}
