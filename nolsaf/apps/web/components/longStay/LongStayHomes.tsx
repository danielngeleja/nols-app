"use client";

/** Shared pieces for the owner's long-stay pages: each home's path from listed to let. */
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight, Check, Clock3, Hand, House, KeyRound, Search, ShieldCheck, Sparkles } from "lucide-react";
import apiClient from "@/lib/apiClient";
import { HOME_STEPS, homeProgress, letCount, type HomeProgress, type MonthlyHome } from "./homeProgress";

export const teal = "box-border inline-flex min-h-9 cursor-pointer items-center justify-center gap-1.5 rounded-md border-0 bg-[#02665e] px-3.5 text-[13px] font-semibold text-white no-underline transition hover:bg-[#014e47] hover:text-white hover:no-underline focus-visible:outline-teal-700 [font-family:inherit]";
export const quiet = "box-border inline-flex min-h-9 cursor-pointer items-center justify-center gap-1.5 rounded-md border border-solid border-slate-200 bg-white px-3 text-[13px] font-semibold text-slate-700 no-underline transition hover:border-[#02665e] hover:text-[#02665e] hover:no-underline focus-visible:outline-teal-700 [font-family:inherit]";

export type OwnerHomes = { homes: MonthlyHome[]; bookingsOpen: boolean; account: string | null };

export function useOwnerHomes(enabled = true) {
  const [data, setData] = useState<OwnerHomes | null>(null);
  const [error, setError] = useState(false);
  const [version, setVersion] = useState(0);
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    setError(false);
    apiClient.get<OwnerHomes>("/api/owner/long-stay/homes", { signal: controller.signal })
      .then((response) => { if (!controller.signal.aborted) setData(response.data); })
      .catch(() => { if (!controller.signal.aborted) setError(true); });
    return () => controller.abort();
  }, [enabled, version]);
  return { data, error, reload: useCallback(() => setVersion((v) => v + 1), []) };
}

export function HomePhoto({ src, className = "size-16" }: { src: string | null; className?: string }) {
  const [failed, setFailed] = useState(false);
  return (
    <span className={`grid shrink-0 place-items-center overflow-hidden rounded-lg bg-[#e9f4f0] text-[#02665e] ${className}`}>
      {src && !failed
        // eslint-disable-next-line @next/next/no-img-element
        ? <img src={src} alt="" loading="lazy" onError={() => setFailed(true)} className="h-full w-full object-cover" />
        : <House className="size-6" aria-hidden />}
    </span>
  );
}

const STEP_ICON = [House, ShieldCheck, Search, KeyRound];

/** Listed, Inspected, Open to tenants, Let: one connected line. */
export function HomePath({ progress }: { progress: HomeProgress }) {
  return (
    <ol className="m-0 flex list-none p-0" aria-label="Where this home stands">
      {HOME_STEPS.map((label, index) => {
        const Icon = STEP_ICON[index];
        const done = index < progress.at;
        const now = index === progress.at;
        const yours = now && progress.who === "You";
        return (
          <li key={label} aria-current={now ? "step" : undefined} className="relative min-w-0 flex-1 text-center">
            {index > 0 ? <span aria-hidden className={`absolute right-1/2 top-[15px] h-0.5 w-full ${done || now ? "bg-[#02665e]" : "bg-slate-200"}`} /> : null}
            <span className={`relative z-10 mx-auto box-border grid size-8 place-items-center rounded-full border-2 border-solid ring-4 ring-white ${done ? "border-[#02665e] bg-[#02665e] text-white" : yours ? "border-amber-500 bg-amber-50 text-amber-700" : now ? "border-[#02665e] bg-white text-[#02665e]" : "border-slate-200 bg-white text-slate-400"}`}>
              {done ? <Check className="size-4" strokeWidth={3} aria-hidden /> : <Icon className="size-4" aria-hidden />}
            </span>
            <span className={`mt-1.5 block px-0.5 text-[11.5px] leading-tight ${now ? "font-bold text-slate-950" : done ? "font-semibold text-[#02665e]" : "font-medium text-slate-500"}`}>{label}{done ? <span className="sr-only"> done</span> : null}</span>
          </li>
        );
      })}
    </ol>
  );
}

export function WhoIcon({ who }: { who: HomeProgress["who"] }) {
  const Icon = who === "You" ? Hand : who === "Done" ? Check : who === "Tenant" ? Sparkles : Clock3;
  return <span className={`grid size-9 shrink-0 place-items-center rounded-lg ${who === "You" ? "bg-amber-50 text-amber-700" : "bg-[#e9f4f0] text-[#02665e]"}`}><Icon className="size-4.5" aria-hidden /></span>;
}

/** Homes in a few lines each, for pages that are not about homes. The owner's own turn comes first. */
export function HomesAtAGlance({ data }: { data: OwnerHomes }) {
  if (!data.homes.length) {
    return (
      <div className="flex flex-wrap items-center gap-3 px-4 py-5 @lg:px-5">
        <span className="grid size-10 place-items-center rounded-lg bg-[#e9f4f0] text-[#02665e]"><House className="size-5" aria-hidden /></span>
        <div className="min-w-0 flex-1 basis-52"><p className="m-0 text-sm font-semibold text-slate-950">Rent one of your homes by the month</p><p className="m-0 mt-0.5 text-[13px] text-slate-600">Add monthly rent to a listing to start.</p></div>
        <Link href="/owner/properties/approved" className={teal}>Choose a home<ArrowRight className="size-4" aria-hidden /></Link>
      </div>
    );
  }
  const rows = data.homes.map((home) => ({ home, progress: homeProgress(home, data.account) }))
    .sort((a, b) => Number(b.progress.who === "You") - Number(a.progress.who === "You"));
  return (
    <ul className="m-0 list-none p-0">
      {rows.slice(0, 3).map(({ home, progress }) => (
        <li key={home.id} className="border-0 border-t border-solid border-slate-100 first:border-t-0">
          <div className="grid items-center gap-x-6 gap-y-4 px-4 py-4 @lg:px-5 @3xl:grid-cols-[minmax(0,1fr)_minmax(20rem,1.1fr)_9.5rem]">
            <div className="flex min-w-0 items-center gap-3">
              <HomePhoto src={home.photo} className="size-14" />
              <div className="min-w-0">
                <p className="m-0 truncate text-[13px] text-slate-600">{home.title}{letCount(home).total > 1 ? ` · ${letCount(home).total} units` : ""}</p>
                <p className="m-0 text-[15px] font-semibold leading-snug text-slate-950">{progress.title}</p>
                <p className="m-0 mt-0.5 text-[13px] text-slate-600">{progress.text}</p>
              </div>
            </div>
            <HomePath progress={progress} />
            <Link href="/owner/long-stays/homes" className={`${progress.who === "You" ? teal : quiet} justify-self-start @3xl:justify-self-end`}>{progress.who === "You" ? progress.action?.label ?? "Open" : "Open home"}<ArrowRight className="size-4" aria-hidden /></Link>
          </div>
        </li>
      ))}
      {rows.length > 3 ? <li className="border-0 border-t border-solid border-slate-100 px-5 py-3"><Link href="/owner/long-stays/homes" className="text-[13px] font-semibold text-[#02665e]">See all {rows.length} homes</Link></li> : null}
    </ul>
  );
}
