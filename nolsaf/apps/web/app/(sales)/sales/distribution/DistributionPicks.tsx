"use client";

import { useEffect, useRef, useState } from "react";
import { Loader2, Plus, Search, Sparkles } from "lucide-react";
import apiClient from "@/lib/apiClient";
import type { CollectionSettings } from "./DistributionSettings";

type Result = { slug: string; title: string; type: string | null; place: string | null; photo: string | null };
const money = (value: number) => `TSh ${Math.round(value).toLocaleString("en-US")}`;

/**
 * NoLSAF picks: approved stays no partner signed. Adding one shows it in the
 * partner's public collection; a checked-out stay booked from it earns a referral.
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

  return <section className="rounded-lg border border-solid border-slate-200 bg-white">
    <div className="flex flex-wrap items-start justify-between gap-3 px-4 py-4 sm:px-5">
      <div className="flex min-w-0 gap-3">
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-indigo-50 text-indigo-700"><Sparkles className="h-4.5 w-4.5" /></span>
        <div className="min-w-0">
          <h2 className="m-0 text-base font-bold text-slate-950">NoLSAF picks</h2>
          <p className="m-0 mt-1 text-xs leading-5 text-slate-600">
            Add approved stays that no partner signed, so your collection has more to offer.
            {referral.enabled && referral.rate != null
              ? ` When a guest opens one from your collection, books within 30 days and checks out, you earn ${referral.rate}% of NoLSAF's net revenue on that stay.`
              : " Referral earnings on picks are not switched on yet. Bookings from them are still counted in your report."}
          </p>
          {referral.enabled ? <p className="m-0 mt-1 text-[11px] leading-4 text-slate-500">Referral earnings above {money(referral.monthlyCap)} in a month wait for NoLSAF review before they are released.</p> : null}
        </div>
      </div>
      <div className="flex items-center gap-2">
        <span className="text-xs font-semibold tabular-nums text-slate-600">{settings.picks} of {settings.maxPicks} added</span>
        <button type="button" onClick={() => setOpen((value) => !value)} className="inline-flex h-8 items-center gap-1 rounded-md border border-solid border-[#02665e] bg-[#02665e] px-3 text-xs font-bold text-white hover:bg-[#014d47]">
          <Plus className="h-3.5 w-3.5" />{open ? "Close" : "Add stays"}
        </button>
      </div>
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
            <p className="m-0 truncate text-[11px] text-slate-500">{[row.type, row.place].filter(Boolean).join(" · ") || "Tanzania"}</p>
          </div>
          <button type="button" disabled={full || !!busy} onClick={() => void add(row.slug)} className="inline-flex h-7 shrink-0 items-center gap-1 rounded-md border border-solid border-slate-200 bg-white px-2 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40">
            {busy === row.slug ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}Add
          </button>
        </li>)}</ul>
        : <p className="m-0 mt-3 text-xs text-slate-500">{query.trim() ? "No stays match that search." : "No stays are available to add right now."}</p>}
    </div> : null}
  </section>;
}
