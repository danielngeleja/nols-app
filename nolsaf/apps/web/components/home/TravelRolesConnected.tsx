"use client";

// Home section: NoLSAF in the middle, powering the four people a trip depends on.
//
// The lights tell the trip from end to end: the traveller's goes in to NoLSAF,
// NoLSAF beats and sends one out to the driver, the owner and the operator, and
// theirs come back through it to the traveller. Nobody is joined to anybody
// else directly. Touching NoLSAF stops and starts the lights; visitors who
// prefer reduced motion see the still picture.

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowRight, Building2, Car, Compass, Users } from "lucide-react";
import BrandMark from "@/components/BrandMark";
import css from "./travel-roles.module.css";

const ROLES = [
  { key: "traveller", label: "Travellers", Icon: Users, href: "/public/properties", desc: "Verified stays, rides and tours in one trip", cta: "Find a stay" },
  { key: "driver", label: "Drivers", Icon: Car, href: "/account/register?role=driver", desc: "Airport runs and planned trips, clear pay", cta: "Drive with us" },
  { key: "owner", label: "Property owners", Icon: Building2, href: "/account/register?role=owner", desc: "Verified guests and easy bookings", cta: "List a property" },
  { key: "operator", label: "Tour operators", Icon: Compass, href: "/careers?role=agent", desc: "Sell your packages to travellers", cta: "Become an operator" },
] as const;

type Lines = Record<(typeof ROLES)[number]["key"], string>;

// Every line starts at NoLSAF. The traveller's light travels its line the other way.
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
      {ROLES.map(({ key }) => <circle key={key} className={css.light} data-role={key} r={4.5} style={{ offsetPath: `path("${lines[key]}")` }} />)}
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
        {ROLES.map(({ key, label, Icon, href, desc, cta }) => (
          <Link key={key} href={href} className={css.role} data-role={key}>
            <span className={css.icon}><Icon size={21} strokeWidth={1.9} aria-hidden /></span>
            <span className={css.words}>
              <b>{label}</b>
              <span className={css.desc}>{desc}</span>
              <span className={css.go}>{cta} <ArrowRight size={14} aria-hidden /></span>
            </span>
          </Link>
        ))}

        <div className={css.middle}>
          <Wires className={css.wide} lines={WIDE} width={300} height={176} />
          <Wires className={css.tall} lines={TALL} width={300} height={88} />
          <button type="button" className={css.hub} aria-label="NoLSAF, moving lights" aria-pressed={flowing} title={flowing ? "Stop the lights" : "Start the lights"} onClick={() => setFlowing((on) => !on)}>
            <BrandMark size={32} />
          </button>
        </div>
      </div>
    </section>
  );
}
