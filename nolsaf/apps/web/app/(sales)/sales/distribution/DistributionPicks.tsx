"use client";

import { useEffect, useRef, useState } from "react";
import { Loader2, Plus, Search, Share2, Sparkles, Wallet, X } from "lucide-react";
import apiClient from "@/lib/apiClient";
import type { CollectionSettings } from "./DistributionSettings";
import type { DistributionProperty } from "./DistributionProperties";
import StepFlow, { type Step, type StepState } from "./StepFlow";

type Result = { slug: string; title: string; type: string | null; rentalMode?: "NIGHTLY" | "LONG_STAY"; monthly?: boolean; place: string | null; photo: string | null };
const money = (value: number) => `TSh ${Math.round(value).toLocaleString("en-US")}`;

/**
 * NoLSAF picks: approved stays and long-stay homes no partner signed, within
 * the partner's lines. Adding one shows it in the public collection; a stay
 * that checks out, or a tenant who moves in, earns a referral.
 */
export default function DistributionPicks({ settings, picks, days, onChanged }: { settings: CollectionSettings; picks: DistributionProperty[]; days: number; onChanged: () => void }) {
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

  const earning = referral.enabled && (referral.lines?.STAYS !== false || referral.lines?.LONG_STAY !== false) && referral.rate != null;
  // The three steps depend on each other: a guest can only book a pick that is
  // in the collection, and an earning only follows a checkout or a move-in.
  const sum = (pick: (p: DistributionProperty) => number) => picks.reduce((n, p) => n + pick(p), 0);
  const opens = sum((p) => p.opens || 0);
  const stays = sum((p) => p.referredBookings.completed + p.referredBookings.confirmed + p.referredBookings.unfinished + p.referredBookings.cancelled);
  const homes = sum((p) => p.referredReservations.requested + p.referredReservations.active + p.referredReservations.closed + p.referredReservations.cancelled);
  const booked = stays + homes;
  const finished = sum((p) => p.referredBookings.completed + p.referredReservations.active + p.referredReservations.closed);
  const upcoming = sum((p) => p.referredBookings.confirmed + p.referredReservations.requested);
  const earned = Number(settings.picksEarnedTzs || 0);
  const period = `Last ${days} days`;
  const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;
  const states: StepState[] = [
    settings.picks ? "done" : "now",
    !settings.picks ? "wait" : booked ? "done" : "now",
    !booked ? "wait" : earned > 0 && !upcoming ? "done" : "now",
  ];
  const steps: Step[] = [
    {
      icon: Plus, label: "Add stays", value: String(settings.picks), unit: `/ ${settings.maxPicks}`, title: "Adding NoLSAF picks",
      points: [
        ["Stays NoLSAF signed directly.", "Approved stays and monthly homes that no sales partner signed, within the lines on your contract."],
        [`Up to ${settings.maxPicks} picks.`, "Stays you signed yourself show in your collection anyway and don't use a place."],
        ["Well rated only.", "A stay with published reviews must average at least 3.5 to be added."],
        ["Never your own.", "A property you own can't be a pick."],
      ],
      now: `Now: ${settings.picks} of ${settings.maxPicks} picks in your collection.`,
    },
    {
      icon: Share2, label: "Guests book", value: String(booked), unit: `of ${plural(opens, "open")}`, title: "How a booking counts for you",
      points: [
        ["An open", "counts when someone opens a pick from your collection link."],
        ["A booking counts", "when that visitor books the stay, or reserves the monthly home, within 30 days of first opening your collection."],
        ["Your own stays don't count.", "A stay you book for yourself is not counted."],
        ["Earned once.", "If an Agency Desk link or a driver referral is on the booking, it earns there instead."],
      ],
      now: `${period}: ${plural(opens, "open")}, ${plural(booked, "booking")}${homes ? ` (${plural(homes, "monthly home")})` : ""}, ${finished} completed.`,
    },
    {
      icon: Wallet, label: "You earn", value: earning ? money(earned) : "Not on yet", unit: earning && upcoming ? `${plural(upcoming, "stay")} to complete` : "", title: "How you earn from picks",
      points: earning ? [
        [`${referral.rate}% of NoLSAF's net revenue`, "on the stay, after tax. Never a share of what the guest pays the owner."],
        ["A stay earns after checkout.", "It is ready to withdraw at least 3 days later."],
        ["A monthly home earns at move-in", "on NoLSAF's fees for the first month, and is ready to withdraw 14 days later."],
        ["Reversed", "if the booking is cancelled or refunded."],
        ["Monthly cap.", `Above ${money(referral.monthlyCap)} in a month, across picks and tours, earnings wait for a NoLSAF review before release.`],
      ] : [
        ["Not switched on yet.", "NoLSAF has not turned on collection earnings for your contract. Opens and bookings are still counted, so your record is ready when it is."],
      ],
      now: earning ? `${period}: ${money(earned)} earned${upcoming ? `, ${plural(upcoming, "stay")} still to complete` : ""}.` : null,
    },
  ];

  return <section className="rounded-lg border border-solid border-slate-200 bg-white">
    <div className="px-4 py-4 sm:px-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-indigo-50 text-indigo-700"><Sparkles className="h-[18px] w-[18px]" /></span>
          <h2 className="m-0 text-base font-bold text-slate-950">NoLSAF picks</h2>
          {earning
            ? <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-bold text-emerald-800">Earn {referral.rate}%</span>
            : <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-bold text-slate-600">Earning not on yet</span>}
        </div>
        <button type="button" onClick={() => setOpen((value) => !value)} className={`inline-flex h-9 shrink-0 items-center gap-1.5 rounded-md border border-solid px-3.5 text-xs font-bold [font-family:inherit] ${open ? "border-slate-200 bg-white text-slate-700 hover:bg-slate-50" : "border-[#02665e] bg-[#02665e] text-white hover:bg-[#014d47]"}`}>
          {open ? <X className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}{open ? "Close" : "Add stays"}
        </button>
      </div>
      <StepFlow steps={steps} states={states} />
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
            <p className="m-0 truncate text-[11px] text-slate-500">{[row.rentalMode === "LONG_STAY" ? "Monthly rental" : row.monthly ? `${row.type || "Stay"}, also monthly` : row.type, row.place].filter(Boolean).join(" · ") || "Tanzania"}</p>
          </div>
          <button type="button" disabled={full || !!busy} onClick={() => void add(row.slug)} className="inline-flex h-7 shrink-0 items-center gap-1 rounded-md border border-solid border-slate-200 bg-white px-2 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40">
            {busy === row.slug ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}Add
          </button>
        </li>)}</ul>
        : <p className="m-0 mt-3 text-xs text-slate-500">{query.trim() ? "No stays match that search." : "No stays are available to add right now."}</p>}
    </div> : null}
  </section>;
}
