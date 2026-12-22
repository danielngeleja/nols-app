"use client";

/** Homes & availability: every monthly home, where it stands, what is let and what it earns. */
import { useCallback, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowUpRight, CalendarDays, ChevronDown, ClipboardCheck, House, MapPin, Search, SlidersHorizontal } from "lucide-react";
import { useOwnerPropertyHref, ownerPropertyRefOrId } from "@/lib/ownerPropertyRefs";
import { HomeInspection } from "./InspectionHistory";
import MonthlyAddonDialog from "./MonthlyAddonDialog";
import RentTermsEditor from "./RentTermsEditor";
import { HomePath, HomePhoto, HomesAtAGlance, quiet, teal, useOwnerHomes, WhoIcon } from "./LongStayHomes";
import { homeProgress, letCount, shortDay, VISIT_CHECKS, type HomeUnit, type MonthlyHome } from "./homeProgress";

const money = (n: number, currency: string | null) => `${currency ?? "TZS"} ${n.toLocaleString("en-US", { maximumFractionDigits: 2 })}`;

function Unit({ unit, home }: { unit: HomeUnit; home: MonthlyHome }) {
  const live = home.stage === "OPEN" || home.stage === "FULL";
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Africa/Dar_es_Salaam" });
  const soon = new Date(`${today}T00:00:00Z`);
  soon.setUTCDate(soon.getUTCDate() + 2); // The earliest move-in the calendar offers.
  const free = !live ? null : !unit.freeFrom ? "No free dates" : unit.freeFrom <= soon.toISOString().slice(0, 10) ? "Free now" : `Free from ${shortDay(unit.freeFrom)}`;
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-1.5 border-0 border-t border-solid border-slate-100 py-3 first:border-t-0">
      <span className="min-w-0 flex-1 basis-40">
        <strong className="block text-[13.5px] font-semibold text-slate-950 [overflow-wrap:anywhere]">{unit.label}</strong>
        <span className="mt-1.5 flex items-center gap-2">
          {unit.total <= 12 ? <span className="flex gap-1" aria-hidden>{Array.from({ length: unit.total }, (_, i) => <span key={i} className={`box-border h-2.5 w-5 rounded-sm border border-solid ${i < unit.let ? "border-[#02665e] bg-[#02665e]" : "border-[#9ccabf] bg-white"}`} />)}</span> : null}
          <span className="text-xs text-slate-600">{unit.total === 1 ? (unit.let ? "Let" : "Not let yet") : `${unit.let} of ${unit.total} let`}</span>
        </span>
      </span>
      <span className="text-right">
        {unit.monthlyRent ? <span className="block text-[13.5px] font-bold tabular-nums text-slate-950">{money(unit.monthlyRent, home.currency)}<span className="text-xs font-normal text-slate-600"> a month</span></span> : null}
        {free ? <span className="block text-xs font-medium text-[#02665e]">{free}</span> : null}
      </span>
    </li>
  );
}

export function HomeCard({ home, account, onManage, onSaved }: { home: MonthlyHome; account: string | null; onManage: () => void; onSaved: () => void }) {
  const progress = homeProgress(home, account);
  const [record, setRecord] = useState(false);
  const [terms, setTerms] = useState(false);
  const closeTerms = useCallback(() => setTerms(false), []);
  const href = useOwnerPropertyHref();
  const router = useRouter();
  const place = Array.from(new Set([home.district, home.regionName].filter(Boolean))).join(", ");
  const visitAhead = home.stage === "INSPECTION" && !["SUBMITTED", "FAILED"].includes(home.inspection.state);
  const editHref = `/owner/properties/add?id=${encodeURIComponent(ownerPropertyRefOrId(home.id))}`;
  const act = progress.action;
  // Terms already on sale open in the editor. A set-up not finished, or locked in review, needs its full page.
  const editable = home.kind === "HOME" ? ["APPROVED", "PENDING"].includes(home.listingStatus) : home.listingStatus === "APPROVED" && ["APPROVED", "PAUSED"].includes(home.addonStatus ?? "");
  const openTerms = () => { if (editable) setTerms(true); else if (home.kind === "ADDON") onManage(); else router.push(editHref); };
  return (
    <li className="border-0 border-t border-solid border-slate-200 px-4 py-5 first:border-t-0 @lg:px-5">
      <div className="flex flex-wrap items-center gap-3">
        <HomePhoto src={home.photo} />
        <div className="min-w-0 flex-1 basis-48">
          <h2 className="m-0 text-base font-semibold leading-tight text-slate-950 [overflow-wrap:anywhere]">{home.title || "Home"}</h2>
          <p className="m-0 mt-1 flex flex-wrap items-center gap-x-1.5 text-[13px] text-slate-600">{place ? <><MapPin className="size-3.5" aria-hidden />{place} · </> : null}{home.kind === "HOME" ? "Monthly only" : "Nightly and monthly"}</p>
        </div>
        <div className="flex items-center gap-2">
          <button type="button" aria-haspopup="dialog" onClick={openTerms} className={quiet}><SlidersHorizontal className="size-4" aria-hidden />Rent and terms</button>
          <Link href={href(home.id, "/availability")} aria-label={`Calendar for ${home.title}`} className={act ? quiet : teal}><CalendarDays className="size-4" aria-hidden />Calendar</Link>
        </div>
      </div>
      <div className="mt-5 grid gap-x-8 gap-y-4 @4xl:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
        <div className="min-w-0">
          <HomePath progress={progress} />
          <div className="mt-4 flex flex-wrap items-center gap-3 rounded-lg bg-[#f5faf8] px-3.5 py-3">
            <WhoIcon who={progress.who} />
            <div className="min-w-0 flex-1 basis-44">
              <p className="m-0 text-[15px] font-semibold leading-snug text-slate-950">{progress.title}</p>
              <p className="m-0 mt-0.5 text-[13px] text-slate-600">{progress.text}</p>
            </div>
            {act?.kind === "support" ? <Link href="/owner/support" className={teal}>{act.label}</Link>
              : act?.kind === "inspection" ? <button type="button" className={progress.who === "You" ? teal : quiet} onClick={() => setRecord(true)}>{act.label}</button>
              : act?.kind === "manage" ? <button type="button" className={teal} onClick={openTerms}>{act.label}</button> : null}
          </div>
          {visitAhead ? (
            <div className="mt-3 flex flex-wrap items-center gap-1.5 text-[13px]">
              <span className="mr-1 font-semibold text-slate-800">Have ready:</span>
              {VISIT_CHECKS.map((item) => <span key={item} className="rounded-md bg-slate-100 px-2 py-1 text-xs font-medium text-slate-700">{item}</span>)}
            </div>
          ) : null}
        </div>
        <ul className="m-0 list-none self-start p-0">{home.units.map((unit) => <Unit key={unit.code ?? "whole"} unit={unit} home={home} />)}</ul>
      </div>
      {home.inspection.ref ? (
        <button type="button" aria-expanded={record} onClick={() => setRecord((v) => !v)} className="mt-3 inline-flex min-h-8 cursor-pointer items-center gap-1.5 border-0 bg-transparent p-0 text-[13px] font-semibold text-[#02665e] hover:underline [font-family:inherit]">
          <ClipboardCheck className="size-4" aria-hidden />Inspection record{home.inspection.validUntil ? ` · good until ${shortDay(home.inspection.validUntil)}` : ""}<ChevronDown className={`size-4 ${record ? "rotate-180" : ""}`} aria-hidden />
        </button>
      ) : null}
      {record && home.inspection.ref ? <div className="mt-2 overflow-hidden rounded-lg border border-solid border-slate-200"><HomeInspection visitRef={home.inspection.ref} onSaved={onSaved} /></div> : null}
      {terms ? <RentTermsEditor home={home} editHref={editHref} onMore={() => { setTerms(false); onManage(); }} onClose={closeTerms} onSaved={() => { setTerms(false); onSaved(); }} /> : null}
    </li>
  );
}

export default function OwnerMonthlyHomes() {
  const { data, error, reload } = useOwnerHomes();
  const [query, setQuery] = useState("");
  const [only, setOnly] = useState<"all" | "you" | "waiting" | "open" | "let">("all");
  const [managing, setManaging] = useState<MonthlyHome | null>(null);
  const homes = data?.homes ?? [];
  const group = (home: MonthlyHome) => {
    const progress = homeProgress(home, data?.account);
    return progress.who === "You" ? "you" : home.stage === "FULL" ? "let" : home.stage === "OPEN" ? "open" : "waiting";
  };
  const tabs = ([["all", "All"], ["you", "Your turn"], ["waiting", "With NoLSAF"], ["open", "Open"], ["let", "Let"]] as const)
    .map(([key, label]) => ({ key, label, count: key === "all" ? homes.length : homes.filter((h) => group(h) === key).length }))
    .filter((tab) => tab.key === "all" || tab.count);
  const picked = tabs.some((tab) => tab.key === only) ? only : "all";
  const visible = homes.filter((h) => (picked === "all" || group(h) === picked) && [h.title, h.district, h.regionName].join(" ").toLowerCase().includes(query.trim().toLowerCase()));
  const totals = homes.map(letCount).reduce((a, b) => ({ let: a.let + b.let, total: a.total + b.total }), { let: 0, total: 0 });
  return (
    <section className="@container my-2 overflow-hidden rounded-xl border border-solid border-slate-200 bg-white">
      <header className="flex flex-wrap items-center justify-between gap-3 border-0 border-b border-solid border-slate-200 px-4 py-4 @lg:px-5">
        <div className="flex items-center gap-3">
          <span className="grid size-10 place-items-center rounded-lg bg-[#e9f4f0] text-[#02665e]"><House className="size-5" aria-hidden /></span>
          <div><h1 className="m-0 text-xl font-bold tracking-tight text-slate-950">Homes &amp; availability</h1>
            {totals.total > 1 ? <p className="m-0 mt-0.5 text-[13px] text-slate-600">{totals.let} of {totals.total} let by the month</p> : null}</div>
        </div>
        <Link href="/owner/properties/approved" className={quiet}>All properties<ArrowUpRight className="size-4" aria-hidden /></Link>
      </header>
      {homes.length > 3 ? (
        <div className="flex flex-wrap items-center justify-between gap-2 border-0 border-b border-solid border-slate-200 px-4 py-3 @lg:px-5">
          <div role="group" aria-label="Show homes" className="flex flex-wrap gap-1.5">{tabs.map((tab) => <button key={tab.key} type="button" aria-pressed={picked === tab.key} onClick={() => setOnly(tab.key)} className="min-h-8 cursor-pointer rounded-md border-0 bg-slate-100 px-3 text-[13px] font-semibold text-slate-700 aria-pressed:bg-[#02665e] aria-pressed:text-white [font-family:inherit]">{tab.label} {tab.count}</button>)}</div>
          <label className="relative w-full @2xl:w-64"><span className="sr-only">Search by home or location</span><Search className="pointer-events-none absolute left-3 top-2.5 size-4 text-slate-500" aria-hidden /><input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Home or location" className="box-border h-9 w-full rounded-md border border-solid border-slate-200 bg-white pl-9 pr-3 text-[13px]" /></label>
        </div>
      ) : null}
      {error && !data ? <p role="alert" className="m-0 flex items-center gap-3 px-5 py-5 text-sm text-red-800">Your homes could not be loaded.<button type="button" onClick={reload} className={quiet}>Try again</button></p>
        : !data ? <div role="status" aria-label="Loading homes" className="space-y-3 p-5"><div className="h-16 animate-pulse rounded-lg bg-slate-100" /><div className="h-24 animate-pulse rounded-lg bg-slate-100" /></div>
        : !homes.length ? <HomesAtAGlance data={data} />
        : !visible.length ? <p className="m-0 px-5 py-6 text-sm text-slate-600">No home matches your search.</p>
        : <ul className="m-0 list-none p-0">{visible.map((home) => <HomeCard key={home.id} home={home} account={data.account} onManage={() => setManaging(home)} onSaved={reload} />)}</ul>}
      {managing ? <MonthlyAddonDialog propertyKey={managing.key} propertyTitle={managing.title} onClose={() => { setManaging(null); reload(); }} /> : null}
    </section>
  );
}
