"use client";

export type DistributionSource = { source: string; opens: number; propertyOpens: number; bookings: number; reservations: number };
const names: Record<string, string> = { instagram: "Instagram", whatsapp: "WhatsApp", facebook: "Facebook", tiktok: "TikTok", website: "Website", search: "Search", copy: "Copied link", direct: "Direct / unknown", other: "Other" };

export default function DistributionSources({ rows }: { rows: DistributionSource[] }) {
  const largest = rows.reduce((max, row) => Math.max(max, row.opens), 1);
  return <section className="overflow-hidden rounded-lg border border-solid border-slate-200 bg-white p-4 sm:p-5"><div><h3 className="m-0 text-sm font-bold text-slate-950">Where visitors came from</h3><p className="m-0 mt-1 text-xs text-slate-500">Source of the visitor&apos;s first collection open. Untagged visits without a usable referrer appear as Direct / unknown.</p></div>
    {rows.length ? <div className="mt-4 divide-y divide-slate-100">{rows.map((row) => <div key={row.source} className="grid gap-2 py-3 sm:grid-cols-[minmax(120px,1fr)_minmax(180px,1.3fr)_minmax(210px,1.2fr)] sm:items-center"><div className="min-w-0"><p className="m-0 truncate text-xs font-bold text-slate-900">{names[row.source] || row.source}</p><div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-[#087667]" style={{ width: `${row.opens / largest * 100}%` }} /></div></div><div className="grid grid-cols-2 gap-2 text-[11px]"><span className="text-slate-500"><b className="text-slate-950">{row.opens}</b> collection opens</span><span className="text-slate-500"><b className="text-slate-950">{row.propertyOpens}</b> property opens</span></div><div className="grid grid-cols-2 gap-2 text-[11px]"><span className="text-slate-500"><b className="text-slate-950">{row.bookings}</b> stay bookings</span><span className="text-slate-500"><b className="text-slate-950">{row.reservations}</b> reservations</span></div></div>)}</div> : <p className="m-0 mt-3 rounded-md bg-slate-50 px-3 py-3 text-xs text-slate-500">Source figures will appear after someone opens a collection link.</p>}
  </section>;
}
