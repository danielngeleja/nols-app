import { eventMoney } from "@/lib/eventStays";

export type Figures = { opened: number; viewed: number; booked: number; started: number; earned: Array<{ currency: string; amount: number }> };

/** Opened, viewed, booked, earned: one line, because each figure comes out of the one before it. */
export default function EventFigures({ figures, earning }: { figures: Figures; earning: boolean }) {
  const earned = figures.earned.length ? figures.earned.map((e) => eventMoney(e.amount, e.currency)).join(" + ") : null;
  const steps: Array<{ label: string; value: string; on: boolean; hint?: string }> = [
    { label: "Opened", value: figures.opened.toLocaleString("en-US"), on: figures.opened > 0 },
    { label: "Viewed a stay", value: figures.viewed.toLocaleString("en-US"), on: figures.viewed > 0 },
    { label: "Booked", value: figures.booked.toLocaleString("en-US"), on: figures.booked > 0, hint: figures.started ? `${figures.started} started but not paid` : undefined },
    { label: "Earned", value: earned ?? (earning ? "TSh 0" : "Off"), on: Boolean(earned), hint: earning || earned ? undefined : "NoLSAF has not switched referral earnings on" },
  ];
  return (
    <ol className="m-0 flex min-w-0 list-none p-0">
      {steps.map((step, i) => (
        <li key={step.label} title={step.hint} className="relative min-w-0 flex-1 pr-2 pt-3.5">
          {i < steps.length - 1 ? <span aria-hidden className={`absolute left-2 right-0 top-[3px] h-px transition-colors ${steps[i + 1].on ? "bg-[#02665e]" : "bg-slate-200"}`} /> : null}
          <span aria-hidden className={`absolute left-0 top-0 h-[7px] w-[7px] rounded-full ${step.on ? "bg-[#02665e]" : "bg-slate-300"}`} />
          <span className={`block truncate text-[15px] font-bold leading-5 tabular-nums ${step.on ? "text-slate-950" : "text-slate-400"}`}>{step.value}</span>
          <span className="block truncate text-[11px] leading-4 text-slate-500">{step.label}</span>
        </li>
      ))}
    </ol>
  );
}
