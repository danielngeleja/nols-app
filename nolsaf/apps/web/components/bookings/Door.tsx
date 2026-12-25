"use client";

// A stay as its guest and owner meet at the door. Shared by the bookings list and the record.

import { useState } from "react";
import Link from "next/link";
import { Check, KeyRound, Mail, MessageCircle, Phone, User, X } from "lucide-react";
import { clock, dayWords, doorState, isBad, keysInWords, keysOf, nextStep, stepWords, type Door as DoorFacts, type DoorStay, type GuestStep, type OwnerStep } from "@/lib/bookingDoor";
import { helpMessage, whatsappPhone } from "@/lib/bookingTries";
import css from "./door.module.css";

export type DoorPerson = { name: string | null; phone: string | null; email: string | null };
const SHOWN = 5;

export function Keys({ door }: { door?: DoorFacts | null }) {
  return (
    <span className={css.keys} role="img" aria-label={keysInWords(door)} title={keysInWords(door)}>
      {keysOf(door).map((ok, i) => <i key={i} data-key={ok === null ? "none" : ok ? "ok" : "bad"}>{ok === null ? null : ok ? <Check /> : <X />}</i>)}
    </span>
  );
}

export function Reach({ who, label, words, quiet }: { who: DoorPerson; label: string; words?: string; quiet?: boolean }) {
  if (!who.phone && !who.email) return <span className={css.none}>No phone or email saved</span>;
  const look = quiet ? css.quiet : css.go, text = words ? encodeURIComponent(words) : "";
  return (
    <span className={css.reach}>
      {who.phone ? <a className={look} href={`tel:${who.phone.replace(/[^\d+]/g, "")}`} title={who.phone}><Phone aria-hidden />{label}</a> : null}
      {who.phone ? <a className={css.quiet} href={`https://wa.me/${whatsappPhone(who.phone)}${text ? `?text=${text}` : ""}`} target="_blank" rel="noopener noreferrer" aria-label={`WhatsApp ${who.name ?? ""}`.trim()} title="WhatsApp"><MessageCircle aria-hidden /></a> : null}
      {who.email ? <a className={who.phone ? css.quiet : look} href={`mailto:${who.email}`} aria-label={`Email ${who.name ?? ""}`.trim()} title={who.email}><Mail aria-hidden />{who.phone ? null : "Email"}</a> : null}
    </span>
  );
}

function Lane({ Icon, name, steps, empty }: { Icon: typeof User; name: string; steps: Array<GuestStep | OwnerStep>; empty: string }) {
  const [all, setAll] = useState(false);
  const shown = all ? steps : steps.slice(-SHOWN), hidden = steps.length - shown.length;
  return (
    <div className={css.lane}>
      <p className={css.name}><Icon aria-hidden />{name}</p>
      <ol>
        {hidden ? <li><button type="button" onClick={() => setAll(true)}>{hidden} earlier</button></li> : null}
        {shown.map((step, i) => (
          <li key={`${step.kind}${step.at}${i}`} data-bad={isBad(step) || undefined}>
            <i aria-hidden>{isBad(step) ? <X /> : <Check />}</i>
            <span><b>{stepWords(step)}</b>{step.at ? <time dateTime={step.at}>{dayWords(step.at)}, {clock(step.at)}</time> : null}</span>
          </li>
        ))}
        {steps.length ? null : <li data-none=""><i aria-hidden /><span>{empty}</span></li>}
      </ol>
    </div>
  );
}

export default function Door({ stay, guest, owner, place }: { stay: DoorStay; guest: DoorPerson; owner: DoorPerson; place: string }) {
  const { open, says } = doorState(stay), step = nextStep(stay), who = step?.call === "owner" ? owner : guest;
  const unpaid = stay.status.toUpperCase() === "NEW";
  return (
    <div className={css.story}>
      <div className={css.lanes}>
        <Lane Icon={User} name="Guest" steps={stay.door?.guest ?? []} empty="Nothing saved" />
        <Lane Icon={KeyRound} name={owner.name ? `Owner, ${owner.name}` : "Owner"} steps={stay.door?.owner ?? []} empty={unpaid ? "Nothing to try yet" : "No code tried"} />
      </div>
      <figure className={css.door} data-open={open || undefined} data-need={stay.door?.need ? "" : undefined}>
        <span aria-hidden><i><b /></i></span>
        <figcaption>{says}</figcaption>
      </figure>
      {step ? (
        <div className={css.next}>
          <p>{step.text}</p>
          {step.href ? <Link href={step.href} className={css.go}>{step.label}</Link> : <Reach who={who} label={step.label!} words={unpaid ? helpMessage({ name: guest.name, stay: place, end: "UNPAID" }) : undefined} />}
        </div>
      ) : null}
    </div>
  );
}
