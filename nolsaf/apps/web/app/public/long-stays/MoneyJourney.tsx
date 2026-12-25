"use client";

// Five steps from choosing to the keys, and where the first month's rent is at each one.
// It moves on by itself while it is on the screen; touching a step stops on it.

import { FileCheck2, House, KeyRound, Lock, MessageCircleReply, Search, UserRound, WalletCards, type LucideIcon } from "lucide-react";
import useGentleTurn from "@/components/home/useGentleTurn";
import css from "./long-stays.module.css";

const STEPS: { Icon: LucideIcon; name: string; note: string; holder: 0 | 1 | 2 }[] = [
  { Icon: Search, name: "Choose a home", note: "Pick your months and a move-in date up to 60 days ahead.", holder: 0 },
  { Icon: MessageCircleReply, name: "Landlord answers", note: "Within 24 hours.", holder: 0 },
  { Icon: FileCheck2, name: "Accept the lease", note: "Confirm your ID, read it and accept it on NoLSAF.", holder: 0 },
  { Icon: WalletCards, name: "Pay by card", note: "The first month and the service fee, within 48 hours.", holder: 1 },
  { Icon: KeyRound, name: "Get the keys", note: "Walk through first, then pay the landlord the rest.", holder: 2 },
];
const HOLDERS: [LucideIcon, string][] = [[UserRound, "You"], [Lock, "NoLSAF"], [House, "Landlord"]];

export default function MoneyJourney() {
  const { root, step, setStep, setHeld } = useGentleTurn<HTMLDivElement>(STEPS.length, 4000);
  const { holder } = STEPS[step];

  return (
    <div ref={root} onPointerEnter={(event) => { if (event.pointerType === "mouse") setHeld(true); }} onPointerLeave={(event) => { if (event.pointerType === "mouse") setHeld(false); }}>
      <ol className={css.steps}>
        {STEPS.map(({ Icon, name, note }, i) => (
          <li key={name} data-state={i < step ? "done" : i === step ? "now" : "next"}>
            <button type="button" aria-current={i === step ? "step" : undefined} onClick={() => { setHeld(true); setStep(i); }}>
              <i><Icon aria-hidden /></i>
              <span><b>{name}</b><small>{note}</small></span>
            </button>
          </li>
        ))}
      </ol>
      <div className={css.purse}>
        <p>Your first month is with</p>
        <div className={css.track} data-holder={holder}>
          {HOLDERS.map(([Icon, name], i) => <span key={name} data-on={i === holder}><Icon aria-hidden />{name}</span>)}
        </div>
      </div>
    </div>
  );
}
