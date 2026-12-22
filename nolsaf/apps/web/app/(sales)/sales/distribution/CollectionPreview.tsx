"use client";

import Image from "next/image";
import { ArrowUpRight, EyeOff } from "lucide-react";

/** The top of the guest page (app/public/sales-partner/[code]), as it will look with the settings on screen. */
export default function CollectionPreview({ name, heading, note, open, url }: { name: string; heading: string; note: string; open: boolean; url: string }) {
  return <div className="flex min-w-0 flex-col">
    <div className="mb-2 flex items-center justify-between gap-3">
      <p className="m-0 text-xs font-semibold text-slate-700">What guests see</p>
      <a href={url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-xs font-semibold text-[#02665e] no-underline hover:underline">Open page<ArrowUpRight className="h-3.5 w-3.5" aria-hidden /></a>
    </div>
    <div className="flex flex-1 flex-col overflow-hidden rounded-xl border border-solid border-slate-200 bg-[#f6f4ef]">
      {open ? <>
        <div className="relative m-2 overflow-hidden rounded-[10px] bg-[#073f35] px-5 pb-6 pt-4 text-white">
          <span aria-hidden className="pointer-events-none absolute -right-14 -top-20 h-44 w-44 rounded-full border border-solid border-white/10" />
          <span className="relative inline-flex items-center gap-1.5 text-xs font-bold"><Image src="/assets/NoLS2025-04.png" alt="" width={18} height={18} className="h-[18px] w-[18px] object-contain brightness-0 invert" />NoLSAF</span>
          <p className="relative m-0 mt-5 break-words text-[11px] font-semibold text-emerald-200">Shared by {name}</p>
          <p className="relative m-0 mt-1 text-xl font-bold leading-tight tracking-tight">{heading}</p>
          {note.trim() ? <p className="relative m-0 mt-3 whitespace-pre-line break-words border-0 border-l-2 border-solid border-emerald-200/50 pl-3 text-[13px] italic leading-5 text-emerald-50">{note.trim()}</p> : null}
        </div>
        <div aria-hidden className="grid grid-cols-3 gap-2 px-2 pb-3">{[0, 1, 2].map((n) => <div key={n} className="overflow-hidden rounded-lg bg-white"><div className="h-12 bg-stone-200" /><div className="mx-2 mt-2 h-1.5 w-3/4 rounded bg-stone-200" /><div className="mx-2 mb-2.5 mt-1.5 h-1.5 w-1/2 rounded bg-stone-100" /></div>)}</div>
      </> : <div className="grid min-h-52 flex-1 place-items-center px-6 text-center"><div><EyeOff className="mx-auto h-6 w-6 text-stone-500" aria-hidden /><p className="m-0 mt-2 text-base font-bold text-slate-950">Stays are unavailable</p><p className="m-0 mt-1 text-xs text-stone-600">Guests who open your link see this.</p></div></div>}
    </div>
  </div>;
}
