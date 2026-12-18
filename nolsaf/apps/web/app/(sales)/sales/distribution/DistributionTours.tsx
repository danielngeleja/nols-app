"use client";

import { useEffect, useRef, useState } from "react";
import { Check, ChevronRight, Compass, Info, Loader2, Plus, Search, Share2, Trash2, Wallet, X } from "lucide-react";
import apiClient from "@/lib/apiClient";
import type { CollectionSettings } from "./DistributionSettings";

export type TourRow = {
  key: string; title: string; operator: string; destination: string | null; duration: string | null; photo: string | null;
  pricePerPerson: number; currency: string; minPax: number; maxPax: number; href: string;
  opens?: number; bookings?: { total: number; completed: number; confirmed: number; unfinished: number; cancelled: number };
};
export type ToursData = { sells: boolean; max: number; items: TourRow[]; earnedTzs?: number };

type StepState = "done" | "now" | "wait";
type Step = { icon: typeof Plus; label: string; value: string; unit: string; title: string; points: Array<[string, string]>; now: string | null };

const money = (value: number, currency: string) => `${currency === "TZS" ? "TSh" : currency} ${value.toLocaleString("en-US", { maximumFractionDigits: currency === "TZS" ? 0 : 2 })}`;

/**
 * Tours: NoLSAF signs the operators, partners with the Tours line sell their
 * packages from the collection. The guest pays the listed price on NoLSAF; a
 * completed tour earns the partner the same referral rate as a stay pick.
 */
export default function DistributionTours({ tours, settings, days, onChanged }: { tours: ToursData; settings: CollectionSettings; days: number; onChanged: () => void }) {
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

  // The three steps depend on each other: a guest can only book a tour that is
  // in the collection, and an earning only follows a completed booking.
  const opens = tours.items.reduce((n, t) => n + (t.opens || 0), 0);
  const booked = tours.items.reduce((n, t) => n + (t.bookings?.total || 0), 0);
  const completed = tours.items.reduce((n, t) => n + (t.bookings?.completed || 0), 0);
  const upcoming = tours.items.reduce((n, t) => n + (t.bookings?.confirmed || 0), 0);
  const earned = Number(tours.earnedTzs || 0);
  const period = `Last ${days} days`;
  const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;
  const states: StepState[] = [
    count ? "done" : "now",
    !count ? "wait" : booked ? "done" : "now",
    !booked ? "wait" : earned > 0 && !upcoming ? "done" : "now",
  ];
  const steps: Step[] = [
    {
      icon: Plus, label: "Add tours", value: String(count), unit: `/ ${tours.max}`, title: "Adding tours to your collection",
      points: [
        ["Signed operators only.", "Every tour listed comes from an operator NoLSAF has signed, with a package NoLSAF approved."],
        [`Up to ${tours.max} tours.`, "Remove one at any time to make room for another."],
        ["Kept up to date for you.", "If an operator withdraws a package or NoLSAF pauses them, it leaves your collection and returns if the package comes back."],
        ["The normal price.", "Guests pay the operator's listed price on NoLSAF. You never set or change it."],
      ],
      now: `Now: ${count} of ${tours.max} tours in your collection.`,
    },
    {
      icon: Share2, label: "Guests book", value: String(booked), unit: `of ${plural(opens, "open")}`, title: "How a booking counts for you",
      points: [
        ["An open", "counts when someone opens a tour from your collection link."],
        ["A booking counts", "when that visitor books the same tour within 30 days of first opening your collection, while the tour is still in it."],
        ["Your own trips don't count.", "A tour you book for yourself is not counted."],
        ["Private to you.", "The operator sees a normal booking and is never told who sent the guest."],
      ],
      now: `${period}: ${plural(opens, "open")}, ${booked} booked, ${completed} completed.`,
    },
    {
      icon: Wallet, label: "You earn", value: earning ? money(earned, "TZS") : "Not on yet", unit: earning && upcoming ? `${plural(upcoming, "tour")} to complete` : "", title: "How you earn from tours",
      points: earning ? [
        [`${referral.rate}% of NoLSAF's net commission`, "on the tour, after VAT. Never a share of the tour price."],
        ["Counted when the tour is completed", "and paid. It is ready to withdraw 3 days later."],
        ["Reversed", "if the tour is cancelled or refunded."],
        ["Earned once.", "A tour booked through an Agency Desk link earns there instead, and nothing is paid when you are the operator or the traveller."],
        ["Monthly cap.", `Tours share the ${money(referral.monthlyCap, "TZS")} monthly cap with your other collection earnings. Anything above it is held for review.`],
      ] : [
        ["Not switched on yet.", "NoLSAF has not turned on collection earnings for your contract. Opens and bookings are still counted, so your record is ready when it is."],
      ],
      now: earning ? `${period}: ${money(earned, "TZS")} earned${upcoming ? `, ${plural(upcoming, "tour")} still to complete` : ""}.` : null,
    },
  ];

  return <section className="rounded-lg border border-solid border-slate-200 bg-white">
    <div className="px-4 py-4 sm:px-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-amber-50 text-amber-700"><Compass className="h-[18px] w-[18px]" /></span>
          <h2 className="m-0 text-base font-bold text-slate-950">Tours</h2>
          {earning
            ? <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-bold text-emerald-800">Earn {referral.rate}%</span>
            : <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-bold text-slate-600">Earning not on yet</span>}
        </div>
        <button type="button" onClick={() => setOpen((value) => !value)} className={`inline-flex h-9 shrink-0 items-center gap-1.5 rounded-md border border-solid px-3.5 text-xs font-bold [font-family:inherit] ${open ? "border-slate-200 bg-white text-slate-700 hover:bg-slate-50" : "border-[#02665e] bg-[#02665e] text-white hover:bg-[#014d47]"}`}>
          {open ? <X className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}{open ? "Close" : "Add tours"}
        </button>
      </div>
      <TourFlow steps={steps} states={states} />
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

const TILE: Record<StepState, string> = {
  done: "border-emerald-200 bg-emerald-50/70",
  now: "border-[#99d5cc] bg-[#f0faf8]",
  wait: "border-slate-200 bg-slate-50 opacity-60",
};
const BADGE: Record<StepState, string> = {
  done: "bg-emerald-600 text-white",
  now: "bg-[#02665e] text-white",
  wait: "bg-white text-slate-400 ring-1 ring-slate-200",
};

/**
 * The three tour steps as one flow. Each link is solid once the step before it
 * has happened: green when both ends are done, amber while the next step is
 * still under way, dashed while it is waiting. The info button on a step opens
 * a card with its full rules and the partner's own figures.
 */
function TourFlow({ steps, states }: { steps: Step[]; states: StepState[] }) {
  const [info, setInfo] = useState<number | null>(null);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (info == null) return;
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") setInfo(null); };
    const onDown = (event: MouseEvent) => { if (ref.current && !ref.current.contains(event.target as Node)) setInfo(null); };
    document.addEventListener("keydown", onKey);
    document.addEventListener("mousedown", onDown);
    return () => { document.removeEventListener("keydown", onKey); document.removeEventListener("mousedown", onDown); };
  }, [info]);

  const link = (from: StepState, to: StepState) => from !== "done" ? "wait" : to === "done" ? "done" : "now";
  const active = info == null ? null : steps[info];

  return <div ref={ref} className="mt-3.5">
    <ol className="m-0 grid list-none gap-0 p-0 sm:grid-cols-[minmax(0,1fr)_1.75rem_minmax(0,1fr)_1.75rem_minmax(0,1fr)]">
      {steps.map((step, index) => {
        const state = states[index];
        const Icon = state === "done" ? Check : step.icon;
        const tile = <li key={step.label} className={`relative flex items-center gap-2.5 rounded-lg border border-solid px-3 py-2.5 transition-colors ${TILE[state]} ${info === index ? "ring-2 ring-[#02665e]/25" : ""}`}>
          <span className={`grid h-7 w-7 shrink-0 place-items-center rounded-full ${BADGE[state]}`}><Icon className="h-3.5 w-3.5" /></span>
          <span className="min-w-0 flex-1">
            <span className="block text-[11px] text-slate-500">{step.label}</span>
            <span className="block truncate text-[15px] font-bold tabular-nums text-slate-950">{step.value}{step.unit ? <span className="ml-1 text-[11px] font-medium text-slate-500">{step.unit}</span> : null}</span>
          </span>
          <button type="button" onClick={() => setInfo((current) => current === index ? null : index)} aria-expanded={info === index} aria-label={`About ${step.label.toLowerCase()}`}
            className={`grid h-7 w-7 shrink-0 place-items-center rounded-full border-0 bg-transparent [font-family:inherit] hover:bg-white/80 ${info === index ? "text-[#02665e]" : "text-slate-400 hover:text-slate-600"}`}>
            <Info className="h-4 w-4" />
          </button>
        </li>;
        if (index === steps.length - 1) return tile;
        const kind = link(state, states[index + 1]);
        return [tile, <li key={`${step.label}-link`} aria-hidden="true" className="relative flex h-4 items-center justify-center sm:h-auto">
          <span className={`absolute left-1/2 top-0 h-full w-0.5 -translate-x-1/2 sm:left-0 sm:top-1/2 sm:h-0.5 sm:w-full sm:-translate-y-1/2 sm:translate-x-0 ${kind === "done" ? "bg-emerald-500" : kind === "now" ? "bg-amber-400" : "bg-[repeating-linear-gradient(180deg,#cbd5e1_0_4px,transparent_4px_8px)] sm:bg-[repeating-linear-gradient(90deg,#cbd5e1_0_4px,transparent_4px_8px)]"}`} />
          <span className={`relative hidden h-[18px] w-[18px] place-items-center rounded-full sm:grid ${kind === "done" ? "bg-emerald-500 text-white" : kind === "now" ? "bg-amber-400 text-white" : "border border-solid border-slate-300 bg-white text-slate-400"}`}><ChevronRight className="h-3 w-3" /></span>
        </li>];
      })}
    </ol>

    {active && info != null ? <div role="dialog" aria-label={active.title} className="relative mt-2.5 rounded-xl bg-[#0b2420] px-4 py-3.5 text-[#cfe3de]">
      <span aria-hidden="true" className="absolute -top-1.5 hidden h-3 w-3 rotate-45 bg-[#0b2420] sm:block" style={{ left: `${[12, 50, 88][info]}%` }} />
      <div className="flex items-start justify-between gap-3">
        <p className="m-0 text-[13px] font-bold text-white">{active.title}</p>
        <button type="button" onClick={() => setInfo(null)} aria-label="Close" className="-mr-1 -mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-full border-0 bg-transparent text-[#9fd3c7] [font-family:inherit] hover:bg-white/10"><X className="h-4 w-4" /></button>
      </div>
      <ol className="m-0 mt-1.5 list-none space-y-2 p-0">
        {active.points.map(([lead, rest], index) => <li key={lead} className="flex gap-2.5 text-[11.5px] leading-[1.5]">
          <span className="mt-px grid h-[18px] w-[18px] shrink-0 place-items-center rounded-full bg-[#12342f] text-[10px] font-bold text-amber-300">{index + 1}</span>
          <span><b className="font-semibold text-white">{lead}</b> {rest}</span>
        </li>)}
      </ol>
      {active.now ? <p className="m-0 mt-3 rounded-lg bg-[#12342f] px-3 py-2 text-[11.5px] text-[#cfe3de]">{active.now}</p> : null}
    </div> : null}
  </div>;
}
