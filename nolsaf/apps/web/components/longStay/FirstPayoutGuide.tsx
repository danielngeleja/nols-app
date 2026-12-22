"use client";

/** Payments page before any tenant has paid: what the first month pays this owner, and how it reaches them. */
import { useState, type ReactNode } from "react";
import Link from "next/link";
import { ArrowRight, Banknote, HandCoins, KeyRound, Send } from "lucide-react";
import { HomesAtAGlance, useOwnerHomes, WhoIcon, quiet } from "./LongStayHomes";
import { homeProgress } from "./homeProgress";

const cash = (n: number) => `TZS ${n.toLocaleString("en-US")}`;
const STEPS = [
  { Icon: HandCoins, label: "Tenant pays NoLSAF" }, { Icon: KeyRound, label: "You hand over keys" },
  { Icon: Send, label: "You request payout" }, { Icon: Banknote, label: "Money reaches you" },
];

export default function FirstPayoutGuide({ account }: { account: ReactNode }) {
  const { data, error, reload } = useOwnerHomes();
  const [pick, setPick] = useState("");
  const options = (data?.homes ?? []).filter((h) => h.currency === "TZS").flatMap((home) => home.units.filter((u) => u.firstMonth).map((unit) => ({ id: `${home.id}:${unit.code ?? ""}`, home, unit })));
  const chosen = options.find((o) => o.id === pick) ?? options[0];
  if (error && !data) return <div className="px-5 py-5 text-sm text-slate-700">No payments yet. Your homes could not be loaded. <button type="button" onClick={reload} className={quiet}>Try again</button></div>;
  if (!data) return <div role="status" aria-label="Loading" className="p-5"><div className="h-40 animate-pulse rounded-lg bg-slate-100" /></div>;
  if (!chosen) return <><HomesAtAGlance data={data} /><div className="border-0 border-t border-solid border-slate-200">{account}</div></>;
  const first = chosen.unit.firstMonth!;
  const progress = homeProgress(chosen.home, data.account);
  const share = first.rent ? (first.payout / first.rent) * 100 : 0;
  return (
    <div>
      <div className="grid gap-x-10 gap-y-6 px-4 py-6 @lg:px-5 @4xl:grid-cols-2">
        <div className="min-w-0">
          <p className="m-0 text-sm font-semibold text-slate-700">Your first payout from a new tenant</p>
          <p className="m-0 mt-1 text-3xl font-bold tabular-nums tracking-tight text-slate-950">{cash(first.payout)}</p>
          <div className="mt-4 flex h-3 overflow-hidden rounded-full bg-slate-100" aria-hidden><span className="bg-[#02665e]" style={{ width: `${share}%` }} /><span className="border-0 border-l-2 border-solid border-white bg-amber-400" style={{ width: `${100 - share}%` }} /></div>
          <div className="mt-2 flex flex-wrap justify-between gap-x-4 gap-y-1 text-[13px]">
            <span className="inline-flex items-center gap-1.5 text-slate-700"><span className="size-2 rounded-full bg-[#02665e]" />You {cash(first.payout)}</span>
            <span className="inline-flex items-center gap-1.5 text-slate-700"><span className="size-2 rounded-full bg-amber-400" />NoLSAF {cash(first.commission)}</span>
          </div>
          {first.direct > 0 ? <p className="m-0 mt-4 flex items-center gap-2.5 rounded-lg bg-[#f5faf8] px-3.5 py-3 text-[13px] text-slate-700"><KeyRound className="size-4 shrink-0 text-[#02665e]" aria-hidden /><span>At move-in the tenant also pays you <b className="tabular-nums text-slate-950">{cash(first.direct)}</b> directly, for {first.directMonths} more {first.directMonths === 1 ? "month" : "months"}.</span></p> : null}
          <p className="m-0 mt-3 text-xs text-slate-600">Estimate for {chosen.unit.label === "Whole home" ? chosen.home.title : `${chosen.unit.label}, ${chosen.home.title}`} on a {first.termMonths}-month lease.</p>
          {options.length > 1 ? <label className="mt-3 block text-[13px] font-semibold text-slate-700">Show another home
            <select value={chosen.id} onChange={(event) => setPick(event.target.value)} className="mt-1 box-border block h-9 w-full max-w-sm rounded-md border border-solid border-slate-200 bg-white px-2 text-[13px]">{options.map((o) => <option key={o.id} value={o.id}>{o.home.title} · {o.unit.label}</option>)}</select></label> : null}
        </div>
        <div className="flex min-w-0 flex-col gap-5">
          <ol className="m-0 flex list-none p-0" aria-label="How the money reaches you">
            {STEPS.map(({ Icon, label }, index) => (
              <li key={label} className="relative min-w-0 flex-1 text-center">
                {index ? <span aria-hidden className="absolute right-1/2 top-5 h-0.5 w-full bg-[#cfe5de]" /> : null}
                <span className="relative z-10 mx-auto grid size-10 place-items-center rounded-full bg-[#e9f4f0] text-[#02665e] ring-4 ring-white"><Icon className="size-4.5" aria-hidden /></span>
                <span className="mt-1.5 block px-1 text-xs font-semibold leading-tight text-slate-800">{label}</span>
              </li>
            ))}
          </ol>
          <div className="flex flex-wrap items-center gap-3 rounded-lg border border-solid border-slate-200 px-3.5 py-3">
            <WhoIcon who={progress.who} />
            <div className="min-w-0 flex-1 basis-40"><p className="m-0 text-sm font-semibold text-slate-950">{progress.title}</p><p className="m-0 mt-0.5 text-[13px] text-slate-600">{progress.text}</p></div>
            <Link href="/owner/long-stays/homes" className={quiet}>Open home<ArrowRight className="size-4" aria-hidden /></Link>
          </div>
          <div className="overflow-hidden rounded-lg border border-solid border-slate-200">{account}</div>
        </div>
      </div>
    </div>
  );
}
