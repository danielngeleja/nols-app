"use client";

import { useEffect, useRef, useState } from "react";
import { Compass, Info, Loader2, Plus, Search, Share2, Trash2, Wallet, X } from "lucide-react";
import apiClient from "@/lib/apiClient";
import type { CollectionSettings } from "./DistributionSettings";

export type TourRow = {
  key: string; title: string; operator: string; destination: string | null; duration: string | null; photo: string | null;
  pricePerPerson: number; currency: string; minPax: number; maxPax: number; href: string;
  opens?: number; bookings?: { total: number; completed: number; confirmed: number; unfinished: number; cancelled: number };
};
export type ToursData = { sells: boolean; max: number; items: TourRow[] };

const money = (value: number, currency: string) => `${currency === "TZS" ? "TSh" : currency} ${value.toLocaleString("en-US", { maximumFractionDigits: currency === "TZS" ? 0 : 2 })}`;

/**
 * Tours: NoLSAF signs the operators, partners with the Tours line sell their
 * packages from the collection. The guest pays the listed price on NoLSAF; a
 * completed tour earns the partner the same referral rate as a stay pick.
 */
export default function DistributionTours({ tours, settings, onChanged }: { tours: ToursData; settings: CollectionSettings; onChanged: () => void }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<TourRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState("");
  const [message, setMessage] = useState("");
  const requestId = useRef(0);
  const count = tours.items.length;
  const full = count >= tours.max;
  const { referral } = settings;
  const earning = referral.enabled && referral.rate != null;

  useEffect(() => {
    if (!open) return;
    const current = ++requestId.current;
    const timer = window.setTimeout(async () => {
      setLoading(true); setMessage("");
      try {
        const response = await apiClient.get<{ results: TourRow[] }>("/api/sales/distribution/tours/catalogue", { params: { q: query.trim() } });
        if (current === requestId.current) setResults(response.data.results);
      } catch (cause: any) {
        if (current === requestId.current) setMessage(cause?.response?.data?.error || "Could not load tours.");
      } finally {
        if (current === requestId.current) setLoading(false);
      }
    }, 300);
    return () => window.clearTimeout(timer);
  }, [open, query, count]);

  const change = async (key: string, action: "add" | "remove") => {
    setBusy(key); setMessage("");
    try {
      await apiClient.post(action === "add" ? "/api/sales/distribution/tours" : "/api/sales/distribution/tours/remove", { key });
      if (action === "add") setResults((rows) => rows.filter((row) => row.key !== key));
      onChanged();
    } catch (cause: any) {
      setMessage(cause?.response?.data?.error || (action === "add" ? "That tour could not be added." : "That tour could not be removed."));
    } finally {
      setBusy("");
    }
  };

  const steps = [
    { icon: Plus, title: "Add a tour", text: "Packages from operators NoLSAF signed and approved." },
    { icon: Share2, title: "Guest books from your link", text: "Opened from your collection, booked within 30 days." },
    { icon: Wallet, title: earning ? `You earn ${referral.rate}%` : "Counted in your report", text: earning ? "Of NoLSAF's net tour commission, once the tour is completed." : "Referral earnings are not switched on yet." },
  ];

  return <section className="rounded-lg border border-solid border-slate-200 bg-white">
    <div className="px-4 py-4 sm:px-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-amber-50 text-amber-700"><Compass className="h-5 w-5" /></span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="m-0 text-base font-bold text-slate-950">Tours</h2>
              {earning
                ? <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-bold text-emerald-800">Earn {referral.rate}%</span>
                : <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-bold text-slate-600">Earning not on yet</span>}
            </div>
            <p className="m-0 mt-0.5 text-xs text-slate-500">Sell trips with your stays. NoLSAF signs the operators; you bring the guests.</p>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-3">
          <div className="w-28">
            <div className="flex items-baseline justify-between text-[11px] text-slate-500"><span>Tours</span><span className="font-bold tabular-nums text-slate-900">{count}/{tours.max}</span></div>
            <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-slate-100"><div className={`h-full rounded-full transition-[width] duration-300 ${full ? "bg-amber-500" : "bg-amber-400"}`} style={{ width: `${Math.min(100, (count / Math.max(1, tours.max)) * 100)}%` }} /></div>
          </div>
          <button type="button" onClick={() => setOpen((value) => !value)} className={`inline-flex h-9 items-center gap-1.5 rounded-md border border-solid px-3.5 text-xs font-bold [font-family:inherit] ${open ? "border-slate-200 bg-white text-slate-700 hover:bg-slate-50" : "border-[#02665e] bg-[#02665e] text-white hover:bg-[#014d47]"}`}>
            {open ? <X className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}{open ? "Close" : "Add tours"}
          </button>
        </div>
      </div>

      <ol className="m-0 mt-4 grid list-none gap-2 p-0 sm:grid-cols-3">
        {steps.map((step, index) => <li key={step.title} className="flex items-start gap-2.5 rounded-lg border border-solid border-slate-100 bg-slate-50/70 px-3 py-2.5">
          <span className={`grid h-7 w-7 shrink-0 place-items-center rounded-full ${index === 2 && earning ? "bg-emerald-100 text-emerald-800" : "bg-white text-amber-700 ring-1 ring-amber-100"}`}><step.icon className="h-3.5 w-3.5" /></span>
          <span className="min-w-0"><span className="block text-xs font-bold text-slate-900">{index + 1}. {step.title}</span><span className="mt-0.5 block text-[11px] leading-4 text-slate-500">{step.text}</span></span>
        </li>)}
      </ol>
      <p className="m-0 mt-2.5 flex items-center gap-1.5 text-[11px] text-slate-500"><Info className="h-3.5 w-3.5 shrink-0 text-slate-400" />The operator sees a normal booking and is never told who sent the guest. A tour sent through an Agency Desk link earns there instead, never twice.</p>
    </div>

    {open ? <div className="border-0 border-t border-solid border-slate-100 px-4 py-3 sm:px-5">
      <label className="relative block max-w-sm">
        <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
        <span className="sr-only">Search tours</span>
        <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search by tour, operator or destination" className="box-border h-9 w-full rounded-md border border-solid border-slate-200 bg-white pl-8 pr-2 text-xs outline-none focus:border-[#02665e]" />
      </label>
      {full ? <p className="m-0 mt-2 text-xs text-amber-800">You have {tours.max} tours. Remove one to add another.</p> : null}
      {message ? <p role="alert" className="m-0 mt-2 text-xs text-rose-700">{message}</p> : null}
      {loading ? <div className="grid h-20 place-items-center text-[#02665e]"><Loader2 className="h-5 w-5 animate-spin" /></div>
        : results.length ? <ul className="m-0 mt-3 list-none divide-y divide-slate-100 p-0">{results.map((row) => <li key={row.key} className="flex items-center gap-3 py-2.5">
          {row.photo ? <img src={row.photo} alt="" className="h-10 w-14 shrink-0 rounded object-cover" /> : <span className="grid h-10 w-14 shrink-0 place-items-center rounded bg-slate-100 text-slate-400"><Compass className="h-4 w-4" /></span>}
          <div className="min-w-0 flex-1">
            <p className="m-0 truncate text-sm font-semibold text-slate-950">{row.title}</p>
            <p className="m-0 truncate text-[11px] text-slate-500">{[row.operator, row.destination, row.duration].filter(Boolean).join(" · ")}</p>
          </div>
          <span className="hidden shrink-0 text-right text-[11px] tabular-nums text-slate-600 sm:block">{money(row.pricePerPerson, row.currency)}<span className="block text-[10px] text-slate-400">per person</span></span>
          <button type="button" disabled={full || !!busy} onClick={() => void change(row.key, "add")} className="inline-flex h-7 shrink-0 items-center gap-1 rounded-md border border-solid border-slate-200 bg-white px-2 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40">
            {busy === row.key ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}Add
          </button>
        </li>)}</ul>
        : <p className="m-0 mt-3 text-xs text-slate-500">{query.trim() ? "No tours match that search." : "No more tours are available to add right now."}</p>}
    </div> : null}

    {count ? <div className="overflow-x-auto border-0 border-t border-solid border-slate-100">
      <table className="w-full min-w-[640px] table-fixed border-collapse text-left text-[12.5px]">
        <colgroup><col /><col className="w-[8.5rem]" /><col className="w-[5rem]" /><col className="w-[9rem]" /><col className="w-[6rem]" /></colgroup>
        <thead><tr className="bg-slate-50 text-[11px] text-slate-500">
          <th className="py-2 pl-4 pr-3 font-semibold sm:pl-5">Tour in your collection</th>
          <th className="px-3 py-2 text-right font-semibold">Guest pays</th>
          <th className="px-3 py-2 text-right font-semibold">Opens</th>
          <th className="px-3 py-2 text-right font-semibold">Bookings</th>
          <th className="py-2 pl-3 pr-4 font-semibold sm:pr-5"><span className="sr-only">Remove</span></th>
        </tr></thead>
        <tbody>{tours.items.map((row) => <tr key={row.key} className="border-0 border-t border-solid border-slate-100">
          <td className="py-2.5 pl-4 pr-3 sm:pl-5"><p className="m-0 truncate font-semibold text-slate-950">{row.title}</p><p className="m-0 truncate text-[11px] text-slate-500">{[row.operator, row.destination, row.duration].filter(Boolean).join(" · ")}</p></td>
          <td className="px-3 py-2.5 text-right tabular-nums text-slate-800">{money(row.pricePerPerson, row.currency)}<span className="block text-[10px] text-slate-400">per person</span></td>
          <td className="px-3 py-2.5 text-right tabular-nums text-slate-800">{(row.opens || 0).toLocaleString("en-US")}</td>
          <td className="px-3 py-2.5 text-right tabular-nums text-slate-800">{row.bookings?.total || 0}{row.bookings?.total ? <span className="block text-[10px] text-slate-500">{row.bookings.completed} completed{row.bookings.cancelled ? `, ${row.bookings.cancelled} cancelled` : ""}</span> : null}</td>
          <td className="py-2.5 pl-3 pr-4 text-right sm:pr-5"><button type="button" disabled={!!busy} onClick={() => void change(row.key, "remove")} aria-label={`Remove ${row.title}`} title="Remove from your collection" className="inline-flex h-7 items-center gap-1 rounded-md border border-solid border-slate-200 bg-white px-2 text-[11px] font-semibold text-slate-600 hover:border-rose-200 hover:text-rose-700 disabled:opacity-40">{busy === row.key ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />}Remove</button></td>
        </tr>)}</tbody>
      </table>
    </div> : null}
  </section>;
}
