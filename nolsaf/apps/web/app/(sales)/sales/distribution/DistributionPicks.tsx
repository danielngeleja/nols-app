"use client";

import { useEffect, useRef, useState } from "react";
import { Info, Loader2, Plus, Search, Share2, Sparkles, Wallet, X } from "lucide-react";
import apiClient from "@/lib/apiClient";
import type { CollectionSettings } from "./DistributionSettings";

type Result = { slug: string; title: string; type: string | null; rentalMode?: "NIGHTLY" | "LONG_STAY"; place: string | null; photo: string | null };
const money = (value: number) => `TSh ${Math.round(value).toLocaleString("en-US")}`;

/**
 * NoLSAF picks: approved stays and long-stay homes no partner signed, within
 * the partner's lines. Adding one shows it in the public collection; a stay
 * that checks out, or a tenant who moves in, earns a referral.
 */
export default function DistributionPicks({ settings, onChanged }: { settings: CollectionSettings; onChanged: () => void }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Result[]>([]);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState("");
  const [message, setMessage] = useState("");
  const requestId = useRef(0);
  const full = settings.picks >= settings.maxPicks;
  const { referral } = settings;

  useEffect(() => {
    if (!open) return;
    const current = ++requestId.current;
    const timer = window.setTimeout(async () => {
      setLoading(true);
      try {
        const response = await apiClient.get<{ results: Result[] }>("/api/sales/distribution/picks", { params: { q: query.trim() } });
        if (current === requestId.current) setResults(response.data.results);
      } catch (cause: any) {
        if (current === requestId.current) setMessage(cause?.response?.data?.error || "Could not load stays.");
      } finally {
        if (current === requestId.current) setLoading(false);
      }
    }, 300);
    return () => window.clearTimeout(timer);
  }, [open, query, settings.picks]);

  const add = async (slug: string) => {
    setBusy(slug); setMessage("");
    try {
      await apiClient.post("/api/sales/distribution/picks", { slug });
      setResults((rows) => rows.filter((row) => row.slug !== slug));
      onChanged();
    } catch (cause: any) {
      setMessage(cause?.response?.data?.error || "That stay could not be added.");
    } finally {
      setBusy("");
    }
  };

  const earning = referral.enabled && referral.rate != null;
  const used = Math.min(100, (settings.picks / Math.max(1, settings.maxPicks)) * 100);
  const steps = [
    { icon: Plus, title: "Add a stay", text: "Pick approved stays or monthly homes no partner signed." },
    { icon: Share2, title: "Guest books from your link", text: "Opened from your collection, booked or reserved within 30 days." },
    { icon: Wallet, title: earning ? `You earn ${referral.rate}%` : "Counted in your report", text: earning ? "Of NoLSAF's net revenue, after checkout or the tenant's move-in." : "Referral earnings are not switched on yet." },
  ];

  return <section className="rounded-lg border border-solid border-slate-200 bg-white">
    <div className="px-4 py-4 sm:px-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-indigo-50 text-indigo-700"><Sparkles className="h-5 w-5" /></span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="m-0 text-base font-bold text-slate-950">NoLSAF picks</h2>
              {earning
                ? <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-bold text-emerald-800">Earn {referral.rate}%</span>
                : <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-bold text-slate-600">Earning not on yet</span>}
            </div>
            <p className="m-0 mt-0.5 text-xs text-slate-500">Give your collection more to offer with stays NoLSAF signed directly.</p>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-3">
          <div className="w-28">
            <div className="flex items-baseline justify-between text-[11px] text-slate-500"><span>Picks</span><span className="font-bold tabular-nums text-slate-900">{settings.picks}/{settings.maxPicks}</span></div>
            <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-slate-100"><div className={`h-full rounded-full transition-[width] duration-300 ${full ? "bg-amber-500" : "bg-indigo-500"}`} style={{ width: `${used}%` }} /></div>
          </div>
          <button type="button" onClick={() => setOpen((value) => !value)} className={`inline-flex h-9 items-center gap-1.5 rounded-md border border-solid px-3.5 text-xs font-bold [font-family:inherit] ${open ? "border-slate-200 bg-white text-slate-700 hover:bg-slate-50" : "border-[#02665e] bg-[#02665e] text-white hover:bg-[#014d47]"}`}>
            {open ? <X className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}{open ? "Close" : "Add stays"}
          </button>
        </div>
      </div>

      <ol className="m-0 mt-4 grid list-none gap-2 p-0 sm:grid-cols-3">
        {steps.map((step, index) => <li key={step.title} className="flex items-start gap-2.5 rounded-lg border border-solid border-slate-100 bg-slate-50/70 px-3 py-2.5">
          <span className={`grid h-7 w-7 shrink-0 place-items-center rounded-full text-[11px] font-bold ${index === 2 && earning ? "bg-emerald-100 text-emerald-800" : "bg-white text-indigo-700 ring-1 ring-indigo-100"}`}>
            <step.icon className="h-3.5 w-3.5" />
          </span>
          <span className="min-w-0">
            <span className="block text-xs font-bold text-slate-900">{index + 1}. {step.title}</span>
            <span className="mt-0.5 block text-[11px] leading-4 text-slate-500">{step.text}</span>
          </span>
        </li>)}
      </ol>

      {earning ? <p className="m-0 mt-2.5 flex items-center gap-1.5 text-[11px] text-slate-500"><Info className="h-3.5 w-3.5 shrink-0 text-slate-400" />Above {money(referral.monthlyCap)} in a month, earnings wait for a NoLSAF review before release.</p> : null}
    </div>
    {open ? <div className="border-0 border-t border-solid border-slate-100 px-4 py-3 sm:px-5">
      <label className="relative block max-w-sm">
        <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
        <span className="sr-only">Search stays</span>
        <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search by name or place" className="box-border h-9 w-full rounded-md border border-solid border-slate-200 bg-white pl-8 pr-2 text-xs outline-none focus:border-[#02665e]" />
      </label>
      {full ? <p className="m-0 mt-2 text-xs text-amber-800">You have added {settings.maxPicks} picks. Remove one to add another.</p> : null}
      {message ? <p role="alert" className="m-0 mt-2 text-xs text-rose-700">{message}</p> : null}
      {loading ? <div className="grid h-20 place-items-center text-[#02665e]"><Loader2 className="h-5 w-5 animate-spin" /></div>
        : results.length ? <ul className="m-0 mt-3 list-none divide-y divide-slate-100 p-0">{results.map((row) => <li key={row.slug} className="flex items-center gap-3 py-2.5">
          {row.photo ? <img src={row.photo} alt="" className="h-10 w-14 shrink-0 rounded object-cover" /> : <span className="h-10 w-14 shrink-0 rounded bg-slate-100" />}
          <div className="min-w-0 flex-1">
            <p className="m-0 truncate text-sm font-semibold text-slate-950">{row.title}</p>
            <p className="m-0 truncate text-[11px] text-slate-500">{[row.rentalMode === "LONG_STAY" ? "Monthly rental" : row.type, row.place].filter(Boolean).join(" · ") || "Tanzania"}</p>
          </div>
          <button type="button" disabled={full || !!busy} onClick={() => void add(row.slug)} className="inline-flex h-7 shrink-0 items-center gap-1 rounded-md border border-solid border-slate-200 bg-white px-2 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40">
            {busy === row.slug ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}Add
          </button>
        </li>)}</ul>
        : <p className="m-0 mt-3 text-xs text-slate-500">{query.trim() ? "No stays match that search." : "No stays are available to add right now."}</p>}
    </div> : null}
  </section>;
}
