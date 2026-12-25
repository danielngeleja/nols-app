"use client";

// The year ring, now in the visitor's hands: how many months, and what rent. The sums are
// the ones the booking makes (api lib/longStay/fees): the fee is a share of the whole lease
// with a ceiling, paid once. The months move on by themselves until the visitor chooses.

import { useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { KeyRound, Lock, Repeat } from "lucide-react";
import useGentleTurn from "@/components/home/useGentleTurn";
import { CENTRE, MONTHS, RING, shades } from "@/components/home/yearRing";
import { arriveRing } from "./ringTravel";
import css from "./long-stays.module.css";

export type Rates = { landlordPercent: number; tenantPercent: number; landlordCapMonths: number; tenantCapMonths: number };

const shillings = (amount: number) => `TSh ${Math.round(amount).toLocaleString("en-US")}`;

export default function MonthPlan({ rates, terms, from, children }: { rates: Rates | null; terms: number[]; from: number; children: ReactNode }) {
  const { root, step, setStep, setHeld } = useGentleTurn<HTMLDivElement>(terms.length, 3500, Math.max(0, terms.indexOf(6)));
  const words = useRef<HTMLElement>(null);
  const ring = useRef<SVGSVGElement>(null);
  const sums = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => arriveRing(ring.current, [words.current, sums.current]), []);
  const months = terms[step] ?? 6;
  const [rent, setRent] = useState(500_000);
  const fee = rates ? Math.min((rent * months * rates.tenantPercent) / 100, rent * rates.tenantCapMonths) : null;

  return (
    <div ref={root} className={css.plan}>
      <header ref={words} className={css.top}>{children}</header>
      <svg ref={ring} style={shades(months)} viewBox="15 0 160 160" fill="none" role="img" aria-label={`${months} months, from ${MONTHS[from]} to ${MONTHS[(from + months - 1) % 12]}`}>
        {RING.map(({ name, d, x, y }, i) => {
          const place = (i - from + 12) % 12;
          return (
            <g key={name} data-stay={place === 0 ? "first" : place < months ? "in" : "out"} style={{ transitionDelay: `${place * 40}ms` }}>
              <path d={d} />
              <text x={x} y={y}>{name}</text>
            </g>
          );
        })}
        <text className={css.count} x={CENTRE.x} y={CENTRE.y + 5}>{months}</text>
        <text className={css.unit} x={CENTRE.x} y={CENTRE.y + 22}>months</text>
      </svg>

      <div ref={sums} className={css.choose}>
        <div className={css.terms} role="group" aria-label="How many months" style={{ "--n": terms.length, "--at": step } as CSSProperties}>
          {terms.map((term, i) => <button key={term} type="button" aria-pressed={term === months} onClick={() => { setHeld(true); setStep(i); }}>{term} months</button>)}
        </div>
        <label className={css.rent}>
          <span>Rent a month <b>{shillings(rent)}</b></span>
          <input type="range" min={200_000} max={3_000_000} step={50_000} value={rent} onPointerDown={() => setHeld(true)} onChange={(event) => { setHeld(true); setRent(Number(event.target.value)); }} aria-valuetext={shillings(rent)} />
        </label>
        <ul className={css.sums}>
          <li><Lock aria-hidden /><span>First month<small>Held until you move in</small></span><b>{shillings(rent)}</b></li>
          <li><KeyRound aria-hidden /><span>Service fee<small>Paid once</small></span><b>{fee === null ? "Shown before you pay" : shillings(fee)}</b></li>
          <li><Repeat aria-hidden /><span>Every later month<small>Straight to your landlord</small></span><b>{shillings(rent)}</b></li>
        </ul>
        <p className={css.note}>An example. Some landlords ask for more months up front or a deposit. Each home shows it before you reserve.</p>
      </div>
    </div>
  );
}
