"use client";

/**
 * The electricity terms a guest must accept before paying for a stay where
 * they pay for some or all of the electricity (lib/electricityRule.ts).
 *
 * A daily meter shows what is included and what the guest tops up with LUKU,
 * and a switch records the agreement. Motion is decorative only and switches
 * off for guests who ask their device to reduce motion.
 */
import { useEffect, useId, useState } from "react";
import { useReducedMotion } from "framer-motion";
import { Check, Wallet, Zap } from "lucide-react";
import { electricityConsent, electricityEstimate, type ElectricityRule } from "@/lib/electricityRule";

const STRIPES = "repeating-linear-gradient(-45deg, #fde8c4 0 8px, #fff6e5 8px 16px)";

export default function ElectricityAgreement({ rule, accepted, onChange }: {
  rule: ElectricityRule;
  accepted: boolean;
  onChange: (accepted: boolean) => void;
}) {
  const reduce = useReducedMotion();
  const id = useId();
  const limited = rule.mode === "LIMITED";
  const units = limited ? rule.freeUnitsPerDay : null;
  const estimate = electricityEstimate(rule);
  // The included share of the bar is illustrative: it shows the order (free first, then top up).
  const includedWidth = limited ? 58 : 0;

  const [filled, setFilled] = useState(Boolean(reduce));
  const [count, setCount] = useState(reduce ? units ?? 0 : 0);
  useEffect(() => {
    if (reduce) { setFilled(true); setCount(units ?? 0); return; }
    const start = window.setTimeout(() => setFilled(true), 150);
    if (!units) return () => window.clearTimeout(start);
    let n = 0;
    const step = Math.max(40, Math.round(1000 / units));
    const timer = window.setInterval(() => {
      n += 1;
      setCount(n);
      if (n >= units) window.clearInterval(timer);
    }, step);
    return () => { window.clearTimeout(start); window.clearInterval(timer); };
  }, [reduce, units]);

  const animate = !reduce;

  return (
    <section
      aria-labelledby={`${id}-title`}
      className={`overflow-hidden rounded-2xl border-[1.5px] border-solid bg-white transition-colors duration-300 ${accepted ? "border-emerald-500" : "border-amber-300"}`}
    >
      <style>{`
        @keyframes ea-flick{0%,86%,100%{transform:scale(1)}88%{transform:scale(1.18) rotate(-8deg)}91%{transform:scale(.95)}94%{transform:scale(1.12) rotate(6deg)}}
        @keyframes ea-slide{to{background-position:22.6px 0}}
        @keyframes ea-nudge{0%,100%{transform:translateX(0)}50%{transform:translateX(-4px)}}
      `}</style>

      <div className="flex items-center gap-3 px-4 pb-1 pt-4">
        <span
          aria-hidden
          className={`grid h-11 w-11 flex-none place-items-center rounded-xl transition-colors duration-300 ${accepted ? "bg-emerald-50 text-emerald-700" : "bg-amber-100 text-amber-600"}`}
          style={animate && !accepted ? { animation: "ea-flick 2.6s infinite" } : undefined}
        >
          <Zap className="h-5 w-5" />
        </span>
        <div className="min-w-0">
          <p id={`${id}-title`} className="m-0 text-[15px] font-bold text-slate-900">Electricity for this stay</p>
          <p className="m-0 mt-0.5 text-[12.5px] text-slate-500">
            {limited
              ? `${units ?? "Some"} units free every day, LUKU top up after that`
              : "Not included: you buy LUKU tokens for your stay"}
          </p>
        </div>
      </div>

      <div className="mx-4 mt-3">
        <div className="mb-1.5 flex justify-between text-[11.5px] text-slate-500">
          <span>Each day of your stay</span>
          {limited && units ? <span className="font-semibold tabular-nums text-emerald-700">{count} units included</span> : <span className="font-semibold text-amber-700">All electricity is yours to buy</span>}
        </div>
        <div
          className="relative h-3.5 overflow-hidden rounded-full"
          style={{ backgroundImage: STRIPES, animation: animate ? "ea-slide 1.2s linear infinite" : undefined }}
          aria-hidden
        >
          {limited ? (
            <div
              className="absolute inset-y-0 left-0 rounded-full bg-emerald-600"
              style={{ width: filled ? `${includedWidth}%` : "0%", transition: animate ? "width 1.1s cubic-bezier(.2,.8,.2,1)" : undefined }}
            />
          ) : null}
        </div>
        <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[12px] text-slate-700">
          {limited ? <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-emerald-600" aria-hidden />First {units ?? "set"} units included</span> : null}
          <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-amber-500" aria-hidden />{limited ? "Extra: you buy LUKU" : "You buy LUKU tokens"}</span>
        </div>
      </div>

      {estimate ? (
        <p className="mx-4 mb-0 mt-3 inline-flex items-center gap-1.5 rounded-full bg-sky-50 px-3 py-1 text-[12.5px] text-sky-900">
          <Wallet className="h-3.5 w-3.5" aria-hidden />Typical {limited ? "extra" : "cost"}: {estimate.replace(/^About/, "about")}
        </p>
      ) : null}

      <label
        className={`mt-3.5 flex cursor-pointer items-center gap-3 border-0 border-t border-solid px-4 py-3 transition-colors duration-300 ${accepted ? "border-emerald-100 bg-emerald-50/70" : "border-amber-100 bg-amber-50/70"}`}
      >
        <input
          type="checkbox"
          role="switch"
          aria-checked={accepted}
          checked={accepted}
          onChange={(event) => onChange(event.target.checked)}
          className="peer sr-only"
        />
        <span
          aria-hidden
          className={`relative h-[26px] w-[46px] flex-none rounded-full transition-colors duration-300 peer-focus-visible:ring-2 peer-focus-visible:ring-[#02665e] peer-focus-visible:ring-offset-2 ${accepted ? "bg-[#02665e]" : "bg-slate-200 ring-[1.5px] ring-inset ring-slate-300"}`}
        >
          <span
            className={`absolute top-[3px] grid h-5 w-5 place-items-center rounded-full bg-white shadow ${accepted ? "left-[23px] text-[#02665e]" : "left-[3px] text-transparent"}`}
            style={{ transition: animate ? "left .3s cubic-bezier(.3,1.4,.5,1), color .2s" : undefined }}
          >
            <Check className="h-3 w-3" strokeWidth={3.5} />
          </span>
        </span>
        <span className="min-w-0 flex-1">
          <span className={`block text-[13.5px] font-bold transition-colors ${accepted ? "text-emerald-800" : "text-slate-900"}`}>
            {accepted ? "Agreed, you can pay now" : "I agree to the electricity terms"}
          </span>
          <span className="mt-0.5 block text-[12px] leading-5 text-slate-500">{electricityConsent(rule)}</span>
        </span>
        {!accepted ? (
          <span className="hidden flex-none text-[11px] font-semibold text-amber-700 sm:block" style={animate ? { animation: "ea-nudge 1.6s ease-in-out infinite" } : undefined}>
            Tap to agree
          </span>
        ) : null}
      </label>
    </section>
  );
}
