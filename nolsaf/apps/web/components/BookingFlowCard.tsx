"use client";

// Homepage "How it works": the booking drawn as a key. Its round head is the
// search, its collar the payment, the booking code is engraved on it, and its
// two teeth open the ride and the room. Nothing moves by itself; pointing at or
// touching a step lights its own part of the key.

import React, { useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { ArrowRight, Car, CreditCard, DoorOpen, Search } from "lucide-react";
import css from "./booking-key.module.css";

const STEPS = [
  { title: "Choose", text: "Search by place, price or type" },
  { title: "Pay", text: "Mobile money, bank or card" },
  { title: "Get your code", text: "It arrives instantly" },
  { title: "Ride", text: "Driver and vehicle matched first" },
  { title: "Walk in", text: "Show your code at the door" },
] as const;

const SAMPLE_CODE = "BK-7Q2KX9";

const PAYMENT_GROUPS = [
  {
    label: "Mobile money",
    logos: [
      { src: "/assets/M-pesa.png", alt: "M-Pesa" },
      { src: "/assets/airtel_money.png", alt: "Airtel Money" },
      { src: "/assets/mix%20by%20yas.png", alt: "Mixx by Yas" },
      { src: "/assets/halopesa.png", alt: "Halopesa" },
    ],
  },
  {
    label: "Bank",
    logos: [
      { src: "/assets/NoLSAF_CRDB.png", alt: "CRDB Bank" },
      { src: "/assets/NoLSAF_NMB.png", alt: "NMB Bank" },
    ],
  },
  {
    label: "Card",
    logos: [
      { src: "/assets/visa_card.png", alt: "Visa" },
      { src: "/assets/Mastercard_Logo.png", alt: "Mastercard" },
    ],
  },
] as const;

const icon = (Icon: typeof Car, x: number, y: number, size: number) => (
  <Icon className={css.icon} x={x - size / 2} y={y - size / 2} width={size} height={size} strokeWidth={2} />
);

/** The props of one step's part of the key; null is the shaft, which belongs to all of them. */
type KeyProps = { part: (step: number | null) => { "data-lit": boolean } };

/** Laptop: the key lies down. The five parts stand at 10, 30, 50, 70 and 90 per cent of the width. */
function KeyLying({ part }: KeyProps) {
  return (
    <svg className={css.lying} viewBox="0 0 1472 130" fill="none" aria-hidden>
      <path className={css.metal} {...part(null)} d="M190 46 H1408 L1424 61 L1408 76 H190 Z" />
      <g {...part(0)} transform="translate(147 61)"><circle className={css.metal} r={58} /><circle className={css.hole} r={39} />{icon(Search, 0, 0, 34)}</g>
      <g {...part(1)} transform="translate(442 61)"><rect className={css.metal} x={-30} y={-30} width={60} height={60} rx={9} />{icon(CreditCard, 0, 0, 32)}</g>
      <g {...part(2)} transform="translate(736 61)"><rect className={css.plate} x={-96} y={-27} width={192} height={54} rx={9} /><text className={css.code} y={8.5}>{SAMPLE_CODE}</text></g>
      <g {...part(3)} transform="translate(1030 61)"><path className={css.metal} d="M-33 -15 H33 V47 L23 57 H13 V66 H-13 V57 H-23 L-33 47 Z" />{icon(Car, 0, 28, 34)}</g>
      <g {...part(4)} transform="translate(1325 61)"><path className={css.metal} d="M-33 -15 H33 V66 H12 V57 H-12 V66 H-33 Z" />{icon(DoorOpen, 0, 28, 34)}</g>
    </svg>
  );
}

/** Phone: the key stands up, one part to each 76px row. */
function KeyStanding({ part }: KeyProps) {
  return (
    <svg className={css.standing} viewBox="0 0 108 380" fill="none" aria-hidden>
      <path className={css.metal} {...part(null)} d="M38 68 H62 V365 L50 377 L38 365 Z" />
      <g {...part(0)}><circle className={css.metal} cx={50} cy={38} r={36} /><circle className={css.hole} cx={50} cy={38} r={24} />{icon(Search, 50, 38, 21)}</g>
      <g {...part(1)}><rect className={css.metal} x={28} y={92} width={44} height={44} rx={8} />{icon(CreditCard, 50, 114, 22)}</g>
      <g {...part(2)}><rect className={css.plate} x={5} y={173} width={90} height={34} rx={7} /><text className={css.code} data-small x={50} y={194.5}>{SAMPLE_CODE}</text></g>
      <g {...part(3)}><path className={css.metal} d="M50 246 H88 L96 254 V259 H102 V273 H96 V278 L88 286 H50 Z" />{icon(Car, 74, 266, 24)}</g>
      <g {...part(4)}><path className={css.metal} d="M50 322 H102 V336 H95 V348 H102 V362 H50 Z" />{icon(DoorOpen, 74, 342, 24)}</g>
    </svg>
  );
}

export default function BookingFlowCard() {
  const [chosen, setChosen] = useState<number | null>(null);
  const [pointed, setPointed] = useState<number | null>(null);
  const lit = pointed ?? chosen;
  const part: KeyProps["part"] = (step) => ({ "data-lit": lit === null || lit === step });

  return (
    <section aria-labelledby="how-booking-works-heading" className={css.card}>
      <div className={css.top}>
        <h2 id="how-booking-works-heading">Book once. <span>Your code opens the rest.</span></h2>
        <Link href="/public/properties" className={css.start}>Start booking <ArrowRight size={16} aria-hidden /></Link>
      </div>

      <div className={css.key}>
        <KeyLying part={part} />
        <KeyStanding part={part} />
        <ol className={css.steps}>
          {STEPS.map(({ title, text }, i) => (
            <li key={title}>
              <button
                type="button"
                aria-pressed={chosen === i}
                onClick={() => setChosen(chosen === i ? null : i)}
                onPointerEnter={(event) => { if (event.pointerType === "mouse") setPointed(i); }}
                onPointerLeave={() => setPointed(null)}
              >
                <b>{title}</b>
                {text}
              </button>
            </li>
          ))}
        </ol>
      </div>

      <div className={css.pay}>
        <b>Pay with</b>
        {PAYMENT_GROUPS.map((group) => (
          <div key={group.label} className={css.group}>
            <span>{group.label}</span>
            {group.logos.map((logo) => (
              <span key={logo.alt} title={logo.alt} className={css.logo}>
                {/* Fixed box + fill: logos of any shape fit without next/image aspect warnings */}
                <span><Image src={logo.src} alt={logo.alt} fill sizes="28px" className="object-contain" /></span>
              </span>
            ))}
          </div>
        ))}
      </div>
    </section>
  );
}
