"use client";

import { CircleCheck, Eye, MousePointerClick, Radio, ShoppingBag, type LucideIcon } from "lucide-react";

type Outcomes = { completed: number; confirmed: number; unfinished: number; cancelled: number };
export type JourneySummary = Outcomes & {
  partners: number; liveCollections: number; paused: number; sharingPartners: number; collectionOpens: number; visitorSessions: number;
  propertyOpens: number; referredBookings: number; referredReservations: number;
  tenancy: { requested: number; active: number; closed: number; cancelled: number };
  tourOpens?: number; tourBookings?: number; tour?: Outcomes;
};

const n = (value: number) => Number(value || 0).toLocaleString("en-US");
const pct = (part: number, whole: number) => (whole > 0 ? `${Math.round(part / whole * 100)}%` : null);
const LINE_COLOR = { stays: "#02665e", long: "#5eb3a7", tours: "#e0a33a" };

/**
 * The whole network as one journey: live links, opens, what guests looked at,
 * what they booked (split by line) and what finished. Conversion sits on the
 * connectors, so the numbers read as one flow rather than separate boxes.
 */
export default function NetworkJourney({ s }: { s: JourneySummary }) {
  const tourBookings = s.tourBookings || 0;
  const booked = s.referredBookings + s.referredReservations + tourBookings;
  const viewed = s.propertyOpens + (s.tourOpens || 0);
  const done = s.completed + s.tenancy.active + s.tenancy.closed + (s.tour?.completed || 0);
  const split = [
    { key: "stays", label: "Stays", value: s.referredBookings, color: LINE_COLOR.stays },
    { key: "long", label: "Long", value: s.referredReservations, color: LINE_COLOR.long },
    { key: "tours", label: "Tours", value: tourBookings, color: LINE_COLOR.tours },
  ];

  const steps: Array<{ icon: LucideIcon; label: string; value: number; sub: string | null; rate: string | null }> = [
    { icon: Radio, label: "Live links", value: s.liveCollections, sub: `of ${n(s.partners)}`, rate: null },
    { icon: MousePointerClick, label: "Opens", value: s.collectionOpens, sub: `${n(s.sharingPartners)} sharing`, rate: null },
    { icon: Eye, label: "Viewed", value: viewed, sub: null, rate: pct(viewed, s.collectionOpens) },
    { icon: ShoppingBag, label: "Booked", value: booked, sub: null, rate: pct(booked, s.visitorSessions) },
    { icon: CircleCheck, label: "Done", value: done, sub: null, rate: pct(done, booked) },
  ];

  return <section aria-label="Network journey" className="rounded-lg border border-solid border-neutral-200 bg-white p-4 sm:p-5">
    <ol className="m-0 grid list-none grid-cols-2 gap-4 p-0 sm:flex sm:items-stretch sm:gap-0">
      {steps.map((step, i) => {
        const Icon = step.icon;
        const active = step.value > 0;
        return <li key={step.label} className="flex min-w-0 items-center sm:flex-1">
          {i > 0 ? <div aria-hidden className="relative mx-1 hidden h-px w-full max-w-16 flex-1 sm:block">
            <span className={`absolute inset-x-0 top-0 h-px ${active ? "bg-[#02665e]" : "border-0 border-t border-dashed border-neutral-300"}`} />
            {step.rate ? <span className="absolute left-1/2 top-0 -translate-x-1/2 -translate-y-1/2 rounded-full border border-solid border-emerald-200 bg-white px-1.5 text-[10px] font-bold tabular-nums text-[#02665e]">{step.rate}</span> : null}
          </div> : null}
          <div className="min-w-0 flex-1 sm:flex-none">
            <div className="flex items-center gap-1.5">
              <span className={`grid h-6 w-6 place-items-center rounded-md ${active ? "bg-[#02665e]/10 text-[#02665e]" : "bg-neutral-100 text-neutral-400"}`}><Icon className="h-3.5 w-3.5" /></span>
              <span className="text-[11px] font-semibold text-neutral-500">{step.label}</span>
            </div>
            <p className={`m-0 mt-1.5 text-2xl font-bold tabular-nums leading-7 ${active ? "text-neutral-950" : "text-neutral-300"}`}>{n(step.value)}</p>
            {step.label === "Booked" ? <div className="mt-1.5 w-28">
              <div className="flex h-1.5 overflow-hidden rounded-full bg-neutral-100">{booked ? split.map((p) => <span key={p.key} style={{ width: `${p.value / booked * 100}%`, background: p.color }} />) : null}</div>
              <p className="m-0 mt-1 flex gap-2 text-[10px] text-neutral-500">{split.map((p) => <span key={p.key} className="inline-flex items-center gap-0.5"><span className="h-1.5 w-1.5 rounded-full" style={{ background: p.color }} />{n(p.value)}</span>)}</p>
            </div> : step.sub ? <p className="m-0 mt-0.5 text-[11px] text-neutral-500">{step.sub}{step.label === "Live links" && s.paused ? <span className="ml-1 text-rose-600">· {n(s.paused)} paused</span> : null}</p> : null}
          </div>
        </li>;
      })}
    </ol>
  </section>;
}
