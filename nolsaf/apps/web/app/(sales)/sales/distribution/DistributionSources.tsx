"use client";

import { useState } from "react";

export type DistributionSource = { source: string; opens: number; propertyOpens: number; bookings: number; reservations: number };

const names: Record<string, string> = { instagram: "Instagram", whatsapp: "WhatsApp", facebook: "Facebook", tiktok: "TikTok", website: "Website", search: "Search", copy: "Copied link", qr: "QR code", direct: "Direct / unknown", other: "Other" };
const colors: Record<string, string> = { instagram: "#c05a91", whatsapp: "#159a75", facebook: "#4771bd", tiktok: "#263544", website: "#398eac", search: "#d29a43", copy: "#7e70b2", qr: "#a4703a", direct: "#0b7066", other: "#8a99a9" };
const radius = 51;
const circumference = 2 * Math.PI * radius;
const number = (value: number) => value.toLocaleString("en-US");
const plural = (value: number, word: string) => `${number(value)} ${word}${value === 1 ? "" : "s"}`;

export default function DistributionSources({ rows }: { rows: DistributionSource[] }) {
  const [selected, setSelected] = useState<string | null>(null);
  const total = rows.reduce((sum, row) => sum + row.opens, 0);
  const active = rows.find((row) => row.source === selected) || null;
  let offset = 0;

  return <section className="rounded-lg border border-solid border-slate-200 bg-white px-4 py-4 sm:px-5" aria-labelledby="distribution-sources-title">
    <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1"><h3 id="distribution-sources-title" className="m-0 text-sm font-bold text-slate-950">Where visitors came from</h3><span className="text-[11px] text-slate-500">Share of collection opens</span></div>
    {rows.length ? <div className="mt-3 grid items-center gap-4 md:grid-cols-[170px_minmax(0,1fr)] lg:gap-6">
      <div className="relative mx-auto grid h-[156px] w-[156px] place-items-center" aria-label={`${number(total)} collection opens by source`}>
        <svg viewBox="0 0 128 128" className="h-full w-full -rotate-90" aria-hidden="true">
          <circle cx="64" cy="64" r={radius} fill="none" stroke="#edf2f3" strokeWidth="13" />
          {total > 0 ? rows.map((row) => {
            const length = row.opens / total * circumference;
            const start = offset;
            offset += length;
            return <circle key={row.source} cx="64" cy="64" r={radius} fill="none" stroke={colors[row.source] || colors.other} strokeWidth={active && active.source !== row.source ? 10 : 13} strokeDasharray={`${length} ${circumference - length}`} strokeDashoffset={-start} className="transition-all duration-300" opacity={active && active.source !== row.source ? 0.28 : 1} />;
          }) : null}
        </svg>
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center"><strong className="text-2xl font-bold tabular-nums leading-none text-slate-950">{number(active?.opens ?? total)}</strong><span className="mt-1 max-w-[90px] text-[10px] leading-3 text-slate-500">{active ? names[active.source] || active.source : "collection opens"}</span>{active && total > 0 ? <span className="mt-1 text-[10px] font-bold text-[#0b7066]">{Math.round(active.opens / total * 100)}%</span> : null}</div>
      </div>
      <div className="min-w-0 divide-y divide-slate-100 border-y border-solid border-x-0 border-slate-100">
        {rows.map((row) => {
          const color = colors[row.source] || colors.other;
          const share = total ? Math.round(row.opens / total * 100) : 0;
          return <button key={row.source} type="button" onClick={() => setSelected(selected === row.source ? null : row.source)} aria-pressed={selected === row.source} className={`box-border block w-full border-0 bg-transparent px-2 py-2.5 text-left [font-family:inherit] transition-colors hover:bg-slate-50 ${selected === row.source ? "bg-slate-50" : ""}`}>
            <span className="flex items-center gap-2">
              <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: color }} />
              <span className="min-w-0 flex-1 truncate text-[13px] font-semibold text-slate-900">{names[row.source] || row.source}</span>
              <span className="shrink-0 text-[13px] font-bold tabular-nums text-slate-950">{number(row.opens)}</span>
              <span className="w-9 shrink-0 text-right text-[11px] font-medium tabular-nums text-slate-400">{share}%</span>
            </span>
            <span className="mt-1.5 ml-[18px] block h-1 overflow-hidden rounded-full bg-slate-100"><span className="block h-full rounded-full transition-[width] duration-300" style={{ width: `${share}%`, backgroundColor: color }} /></span>
            <span className="mt-1 ml-[18px] block text-[11px] text-slate-500">{plural(row.propertyOpens, "property view")} · {plural(row.bookings, "booking")} · {plural(row.reservations, "reservation")}</span>
          </button>;
        })}
      </div>
    </div> : <p className="m-0 mt-3 rounded-md bg-slate-50 px-3 py-3 text-xs text-slate-500">Source figures will appear after someone opens a collection link.</p>}
    {rows.length ? <p className="m-0 mt-3 text-[11px] leading-4 text-slate-500">Based on each visitor&apos;s first collection source. Visits without a tagged link or usable referrer appear as Direct / unknown.</p> : null}
  </section>;
}
