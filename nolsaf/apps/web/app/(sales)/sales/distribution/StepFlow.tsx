"use client";

import { useEffect, useRef, useState } from "react";
import { Check, ChevronRight, Info, X, type LucideIcon } from "lucide-react";

export type StepState = "done" | "now" | "wait";
export type Step = {
  icon: LucideIcon;
  label: string;
  value: string;
  unit: string;
  /** Heading of the info card. */
  title: string;
  /** Rules on the info card: a bold lead and the rest of the sentence. */
  points: Array<[string, string]>;
  /** The partner's own figures, at the foot of the info card. */
  now: string | null;
};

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
 * Three dependent steps (add, guests book, you earn) shown as one flow, used
 * by NoLSAF picks and Tours. Each link is solid once the step before it has
 * happened: green when both ends are done, amber while the next step is still
 * under way, dashed while it is waiting. The info button on a step opens a
 * card with its full rules and the partner's own figures.
 */
export default function StepFlow({ steps, states }: { steps: Step[]; states: StepState[] }) {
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
