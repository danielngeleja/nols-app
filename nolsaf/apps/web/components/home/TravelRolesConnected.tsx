"use client";

// Home section: NoLSAF in the middle, powering the four people a trip depends on.
//
// It tells the trip from end to end. A question travels as a green dot: from the
// traveller in to NoLSAF, then out to the driver, the owner and the operator. Each
// answers with an envelope in their own colour, and NoLSAF sends the traveller one
// message for all three. Nobody is joined to anybody else directly. Touching NoLSAF
// stops and starts it; visitors who prefer reduced motion see the still picture.

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowRight, Building2, Car, Compass, Users } from "lucide-react";
import BrandMark from "@/components/BrandMark";
import css from "./travel-roles.module.css";

const ROLES = [
  { key: "traveller", label: "Travellers", Icon: Users, href: "/public/properties", desc: "Verified stays, rides and tours in a single click", cta: "Find a stay", said: "Your trip is ready" },
  { key: "driver", label: "Drivers", Icon: Car, href: "/account/register?role=driver", desc: "Airport runs and planned trips, clear pay", cta: "Drive with us", said: "Car is ready" },
  { key: "owner", label: "Property owners", Icon: Building2, href: "/account/register?role=owner", desc: "Verified guests and easy bookings", cta: "List a property", said: "Room is ready" },
  { key: "operator", label: "Tour operators", Icon: Compass, href: "/careers?role=agent", desc: "Sell your packages to travellers", cta: "Become an operator", said: "Tour is ready" },
] as const;

type Lines = Record<(typeof ROLES)[number]["key"], string>;

// Every line starts at NoLSAF, so whatever comes in travels its line backwards.
const WIDE: Lines = {
  traveller: "M114 88 H98 Q82 88 82 72 V60 Q82 44 66 44 H0",
  driver: "M114 88 H98 Q82 88 82 104 V116 Q82 132 66 132 H0",
  owner: "M186 88 H202 Q218 88 218 72 V60 Q218 44 234 44 H300",
  operator: "M186 88 H202 Q218 88 218 104 V116 Q218 132 234 132 H300",
};
const TALL: Lines = {
  traveller: "M114 44 H86 Q70 44 70 28 V0",
  driver: "M114 44 H86 Q70 44 70 60 V88",
  owner: "M186 44 H214 Q230 44 230 28 V0",
  operator: "M186 44 H214 Q230 44 230 60 V88",
};

function Wires({ lines, width, height, className }: { lines: Lines; width: number; height: number; className: string }) {
  return (
    <svg className={className} viewBox={`0 0 ${width} ${height}`} style={{ width, height }} fill="none" aria-hidden>
      {ROLES.map(({ key }) => <path key={key} className={css.wire} data-role={key} d={lines[key]} />)}
      {ROLES.map(({ key }) => {
        const road = { offsetPath: `path("${lines[key]}")` };
        return (
          <React.Fragment key={key}>
            <circle className={css.ask} data-role={key} r={4.5} style={road} />
            <g className={css.answer} data-role={key} style={road}>
              <rect x={-13} y={-9.5} width={26} height={19} rx={4} />
              <path d={key === "traveller" ? "M-6 0 L-2 4 L6 -4" : "M-12 -6.5 L0 2 L12 -6.5"} />
            </g>
          </React.Fragment>
        );
      })}
    </svg>
  );
}

export default function TravelRolesConnected() {
  const [flowing, setFlowing] = useState(true);
  const [seen, setSeen] = useState(false);
  const root = useRef<HTMLElement>(null);

  // Off the screen, nothing moves.
  useEffect(() => {
    if (!root.current || typeof IntersectionObserver === "undefined") return setSeen(true);
    const watcher = new IntersectionObserver(([entry]) => setSeen(entry.isIntersecting));
    watcher.observe(root.current);
    return () => watcher.disconnect();
  }, []);

  return (
    <section ref={root} className={css.roles} data-flow={flowing ? "on" : "off"} data-seen={seen} aria-labelledby="roles-title">
      <h2 id="roles-title" className={css.title}>
        Everyone your trip depends on, <span>connected.</span>
      </h2>

      <div className={css.map}>
        {ROLES.map(({ key, label, Icon, href, desc, cta, said }) => (
          <Link key={key} href={href} className={css.role} data-role={key}>
            <span className={css.icon}><Icon size={21} strokeWidth={1.9} aria-hidden /></span>
            <span className={css.words}>
              <b>{label}</b>
              <span className={css.lines}>
                <span className={css.desc}>{desc}</span>
                <span className={css.go}>{cta} <ArrowRight size={14} aria-hidden /></span>
                <span className={css.said} aria-hidden>{said}</span>
              </span>
            </span>
          </Link>
        ))}

        <div className={css.middle}>
          <Wires className={css.wide} lines={WIDE} width={300} height={176} />
          <Wires className={css.tall} lines={TALL} width={300} height={88} />
          <button type="button" className={css.hub} aria-label="NoLSAF, moving messages" aria-pressed={flowing} title={flowing ? "Stop the messages" : "Start the messages"} onClick={() => setFlowing((on) => !on)}>
            <BrandMark size={32} />
          </button>
        </div>
      </div>
    </section>
  );
}
