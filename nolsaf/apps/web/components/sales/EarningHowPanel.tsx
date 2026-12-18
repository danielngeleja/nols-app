"use client";

/**
 * Earnings "How" panel: what you earned (counts up), how it came out of
 * NoLSAF revenue (money-flow bar) and where it is on the way to your wallet
 * (step tracker). Opens and closes smoothly; still on reduced motion.
 */
import { useEffect, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { Check, Clock, X } from "lucide-react";

export type EarningForPanel = {
  type: string;
  status: string;
  source: string;
  grossAmount: number;
  taxAmount: number;
  processingFeeAmount: number;
  refundAmount: number;
  discountAmount: number;
  eligibleNetRevenue: number;
  commissionRate: number;
  commissionAmount: number;
  currency: string;
  description: string | null;
  earnedAt: string;
  eligibleAt: string | null;
  availableAt: string | null;
  paidAt: string | null;
  reversedAt: string | null;
  contract: { contractNumber: string | null } | null;
};

const EASE = [0.2, 0.8, 0.2, 1] as const;

function money(value: number, currency = "TZS") {
  return `${currency === "TZS" ? "TSh" : currency} ${Math.round(Number(value || 0)).toLocaleString("en-US")}`;
}

function shortDate(value: string | null) {
  if (!value) return null;
  return new Date(value).toLocaleDateString("en-GB", { day: "2-digit", month: "short", timeZone: "Africa/Dar_es_Salaam" });
}

function daysLeft(value: string | null) {
  if (!value) return null;
  return Math.ceil((new Date(value).getTime() - Date.now()) / 86_400_000);
}

/** Counts from 0 to `target` after `delay` ms; lands at once on reduced motion. */
function useCountUp(target: number, delay: number, still: boolean) {
  const [value, setValue] = useState(still ? target : 0);
  useEffect(() => {
    if (still) { setValue(target); return; }
    let raf = 0;
    const start = performance.now() + delay;
    const tick = (now: number) => {
      const p = Math.min(1, Math.max(0, (now - start) / 700));
      setValue(target * (1 - Math.pow(1 - p, 3)));
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, delay, still]);
  return value;
}

type StepState = "done" | "now" | "next" | "stopped";
type Step = { title: string; note: string; state: StepState };

function journey(item: EarningForPanel): { steps: Step[]; reached: number } {
  const paid = { title: "Paid", note: shortDate(item.earnedAt) || "", state: "done" as StepState };
  if (item.status === "REVERSED" || item.status === "CANCELLED") {
    return {
      steps: [paid, { title: item.status === "REVERSED" ? "Reversed" : "Cancelled", note: shortDate(item.reversedAt) || "Not payable", state: "stopped" }],
      reached: 1,
    };
  }
  const left = daysLeft(item.eligibleAt);
  const validating = ["PENDING", "VALIDATING"].includes(item.status);
  const approving = ["ELIGIBLE", "APPROVED"].includes(item.status);
  const available = item.status === "AVAILABLE";
  const withdrawn = item.status === "PAID";
  const steps: Step[] = [
    paid,
    {
      title: "Validating",
      note: validating ? (left !== null && left > 0 ? `${left} day${left === 1 ? "" : "s"} left` : "Ending now") : "Complete",
      state: validating ? "now" : "done",
    },
    {
      title: "Approved",
      note: approving ? "NoLSAF is checking" : validating ? "by NoLSAF" : "Complete",
      state: approving ? "now" : validating ? "next" : "done",
    },
    {
      title: withdrawn ? "Withdrawn" : "Withdraw",
      note: withdrawn ? shortDate(item.paidAt) || "Complete" : available ? "Ready now" : shortDate(item.eligibleAt) ? `from ${shortDate(item.eligibleAt)}` : "after approval",
      state: withdrawn ? "done" : available ? "now" : "next",
    },
  ];
  const reached = withdrawn ? 3 : available ? 3 : approving ? 2 : 1;
  return { steps, reached };
}

function StepDot({ state }: { state: StepState }) {
  const base = "relative grid h-6 w-6 place-items-center rounded-full border-2 border-solid box-border";
  if (state === "done") return <span className={`${base} border-[#5DCAA5] bg-[#5DCAA5] text-[#04342C]`}><Check className="h-3.5 w-3.5" strokeWidth={3} aria-hidden /></span>;
  if (state === "stopped") return <span className={`${base} border-rose-300 bg-rose-400 text-white`}><X className="h-3.5 w-3.5" strokeWidth={3} aria-hidden /></span>;
  if (state === "now") {
    return (
      <span className={`${base} border-amber-200 bg-amber-400 text-amber-950`}>
        <span className="ehp-pulse absolute inset-[-2px] rounded-full" aria-hidden />
        <Clock className="h-3.5 w-3.5" strokeWidth={2.5} aria-hidden />
      </span>
    );
  }
  return <span className={`${base} border-[#0F6E56] bg-[#085041]`} />;
}

function PanelBody({ item }: { item: EarningForPanel }) {
  const still = Boolean(useReducedMotion());
  const amount = useCountUp(item.commissionAmount, 550, still);
  const negative = item.commissionAmount < 0;
  const revenue = Math.max(0, item.eligibleNetRevenue);
  const showFlow = revenue > 0 && item.commissionAmount > 0;
  const share = showFlow ? Math.min(100, Math.max(4, (item.commissionAmount / revenue) * 100)) : 0;
  const deductions = item.taxAmount + item.processingFeeAmount + item.refundAmount + item.discountAmount;
  const { steps, reached } = journey(item);
  const railTo = steps.length > 1 ? (reached / (steps.length - 1)) * 100 : 0;
  const stopped = steps.some((s) => s.state === "stopped");
  const t = (delay: number, duration = 0.7) => (still ? { duration: 0 } : { duration, delay, ease: EASE });

  return (
    <div className="box-border rounded-lg bg-[#04342C] px-4 pb-4 pt-3.5 text-[#E1F5EE] sm:px-5">
      <style>{`@keyframes ehp-pulse{0%,100%{box-shadow:0 0 0 0 rgba(251,191,36,.55)}50%{box-shadow:0 0 0 7px rgba(251,191,36,0)}}.ehp-pulse{animation:ehp-pulse 1.6s ease-in-out infinite}@media (prefers-reduced-motion:reduce){.ehp-pulse{animation:none}}`}</style>

      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="m-0 text-[12px] text-[#9FE1CB]">{negative ? "Adjustment" : stopped ? "Was due" : "You earned"}</p>
          <p className={`m-0 text-[28px] font-semibold leading-tight tracking-tight tabular-nums ${negative ? "text-rose-300" : "text-white"}`}>{money(amount, item.currency)}</p>
        </div>
        {revenue > 0 ? (
          <div className="text-right">
            <p className="m-0 text-[12px] text-[#9FE1CB]">{item.commissionRate}% of NoLSAF revenue</p>
            <p className="m-0 text-[15px] font-semibold tabular-nums">{money(revenue, item.currency)}</p>
          </div>
        ) : null}
      </div>

      {showFlow ? (
        <div className="mt-3.5">
          <div className="relative h-9 overflow-hidden rounded-md bg-[#085041]">
            <motion.div className="absolute inset-y-0 left-0 bg-[#0F6E56]" initial={{ width: still ? "100%" : "0%" }} animate={{ width: "100%" }} transition={t(0.12)} />
            <motion.div
              className="absolute inset-y-0 left-0 flex items-center overflow-hidden whitespace-nowrap bg-[#5DCAA5] pl-2.5 text-[12px] font-semibold text-[#04342C]"
              initial={{ width: still ? `${share}%` : "0%" }}
              animate={{ width: `${share}%` }}
              transition={t(0.6)}
            >
              {share >= 12 ? `Your ${item.commissionRate}%` : null}
            </motion.div>
          </div>
          <div className="mt-1.5 flex flex-wrap justify-between gap-x-4 gap-y-0.5 text-[11px] text-[#9FE1CB]">
            <span>
              {deductions > 0
                ? `${money(item.grossAmount, item.currency)} gross, less ${[
                    item.taxAmount > 0 ? `tax ${money(item.taxAmount, item.currency)}` : null,
                    item.processingFeeAmount > 0 ? `fees ${money(item.processingFeeAmount, item.currency)}` : null,
                    item.refundAmount + item.discountAmount > 0 ? `refunds and discounts ${money(item.refundAmount + item.discountAmount, item.currency)}` : null,
                  ].filter(Boolean).join(", ")}`
                : "No tax, fees or refunds taken off"}
            </span>
            <span className="tabular-nums">Your share {money(item.commissionAmount, item.currency)}</span>
          </div>
        </div>
      ) : null}

      <ol className="relative m-0 mt-5 grid list-none p-0" style={{ gridTemplateColumns: `repeat(${steps.length}, minmax(0, 1fr))` }}>
        <span className="absolute top-[11px] h-0.5 bg-[#085041]" style={{ left: `${50 / steps.length}%`, right: `${50 / steps.length}%` }} aria-hidden>
          <motion.span
            className={`block h-full ${stopped ? "bg-rose-400" : "bg-amber-400"}`}
            initial={{ width: still ? `${railTo}%` : "0%" }}
            animate={{ width: `${railTo}%` }}
            transition={t(0.9, 0.8)}
          />
        </span>
        {steps.map((step, i) => (
          <motion.li
            key={step.title}
            className="relative flex flex-col items-center text-center"
            initial={still ? false : { opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={t(0.8 + i * 0.1, 0.3)}
            aria-current={step.state === "now" ? "step" : undefined}
          >
            <StepDot state={step.state} />
            <span className={`mt-1.5 text-[12px] font-semibold ${step.state === "now" ? "text-amber-300" : step.state === "stopped" ? "text-rose-300" : step.state === "done" ? "text-white" : "text-[#9FE1CB]"}`}>{step.title}</span>
            <span className="text-[11px] text-[#9FE1CB]">{step.note}</span>
          </motion.li>
        ))}
      </ol>

      <div className="mt-4 flex flex-wrap justify-between gap-x-4 gap-y-1 border-0 border-t border-solid border-[#0F6E56] pt-2.5 text-[11px] text-[#9FE1CB]">
        {/* Server descriptions can name a record ("paid invoice #3"); partners never see row ids. */}
        <span>{(item.description || item.source).replace(/\s*#\d+/g, "")}</span>
        {item.contract?.contractNumber ? <span>Agreement <span className="font-mono text-[#E1F5EE]">{item.contract.contractNumber}</span></span> : null}
      </div>
    </div>
  );
}

/** Place inside a full-width table cell; animates its own height. */
export default function EarningHowPanel({ item, open }: { item: EarningForPanel; open: boolean }) {
  const still = Boolean(useReducedMotion());
  return (
    <AnimatePresence initial={false}>
      {open ? (
        <motion.div
          key="how"
          initial={{ height: 0, opacity: still ? 1 : 0 }}
          animate={{ height: "auto", opacity: 1 }}
          exit={{ height: 0, opacity: still ? 1 : 0 }}
          transition={still ? { duration: 0 } : { duration: 0.38, ease: EASE }}
          className="overflow-hidden"
        >
          {/* Padding lives inside the animated box so closing never jumps. */}
          <div className="bg-slate-50/70 px-3 pb-3">
            <PanelBody item={item} />
          </div>
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}
