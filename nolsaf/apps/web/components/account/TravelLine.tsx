"use client";
/* eslint-disable @next/next/no-img-element -- photos already come sized from the image host */

import { useState } from "react";
import Link from "next/link";
import { ArrowRight, CalendarCheck, Car, CircleCheck, Compass, CreditCard, Heart, Home, MapPin, RotateCcw, Search, Star, Users, type LucideIcon } from "lucide-react";
import MoneyLine, { type Stop } from "@/components/owner-payouts/MoneyLine";
import pay from "@/components/owner-payouts/owner-payouts.module.css";
import { CardLead, Go } from "./AccountCard";
import { ago, datesOf, dayOf, leadOf, leftOf, type Kind, type StopKey, type Travel, type Trip } from "./travel";
import css from "./account-card.module.css";

const ICONS: Record<Kind, LucideIcon> = { stay: Home, ride: Car, group: Users, tour: Compass };
const TITLES: Record<StopKey, string> = { saved: "Places you saved", owed: "Waiting for your payment", ahead: "Coming up", now: "Travelling now", done: "Finished trips" };
const SHOWN = 4;

function about(trip: Trip, stop: StopKey): string {
  const away = trip.from ? dayOf(trip.from) - dayOf(Date.now()) : 0;
  return stop === "saved" ? "Saved, not booked yet" : stop === "owed" ? (trip.until ? `${leftOf(trip.until)} left` : "Deposit to pay") : stop === "now" ? "Now"
    : stop === "done" ? ago((trip.to || trip.from)!) : trip.moving ? "Being moved" : away > 1 ? `In ${away} days` : away === 1 ? "Tomorrow" : away === 0 ? "Today" : "Not checked in yet";
}

function Row({ trip, stop }: { trip: Trip; stop: StopKey }) {
  const Icon = ICONS[trip.kind];
  const [href, word] = stop === "owed" ? [trip.href, "Pay"] : stop === "saved" ? [trip.href, "See it"] : trip.moving ? [trip.href, "See options"] : trip.rate ? [`${trip.href}#rate`, "Rate it"] : [trip.href, "Open"];
  return (
    <li>
      {trip.photo ? <img src={trip.photo} alt="" loading="lazy" /> : <i aria-hidden><Icon /></i>}
      <p><b>{trip.title}</b><span>{datesOf(trip) || about(trip, stop)}</span></p>
      {trip.from ? <em data-warm={stop === "owed" || trip.moving || undefined}>{about(trip, stop)}</em> : null}
      {stop === "done" && trip.place ? <Link href={trip.place}><RotateCcw aria-hidden />Book again</Link> : null}
      <Link href={href} data-main={stop === "owed" || undefined}>{trip.rate ? <Star aria-hidden /> : null}{word}<ArrowRight aria-hidden /></Link>
    </li>
  );
}

/** Every trip on one line, from a place they like to a trip they finished. Touch a stop to see what stands there. */
export default function TravelLine({ travel }: { travel: Travel }) {
  const lead = leadOf(travel), [open, setOpen] = useState<StopKey | null | undefined>(undefined), [all, setAll] = useState(false);
  const count = (key: StopKey) => (key === "saved" ? travel.savedTotal : travel[key].length);
  // Before anybody touches it, the line opens where something is going on.
  const first = (["owed", "now", "ahead", "done", "saved"] as const).find((key) => count(key));
  const picked = open === undefined ? first ?? null : open, shown = picked && count(picked) ? picked : null, rows = shown ? travel[shown] : [];
  const stop = (key: StopKey, label: string, Icon: LucideIcon, more: Partial<Stop<StopKey>> = {}): Stop<StopKey> => ({ key, label, Icon, amount: count(key), count: count(key), ...more });
  const stops = [stop("saved", "Saved", Heart), stop("owed", "To pay", CreditCard, { held: true }), stop("ahead", "Coming up", CalendarCheck, { strong: true }), stop("now", "Travelling now", MapPin, { strong: true }), stop("done", "Finished", CircleCheck)];
  return (
    <>
      <CardLead label={lead.label} big={lead.big} says={lead.says}>
        {lead.again ? <Go href={lead.again}><RotateCcw aria-hidden />Book it again</Go> : null}
        <Go href={lead.href} main>{lead.button === "Find a place" ? <Search aria-hidden /> : lead.button === "Pay now" ? <CreditCard aria-hidden /> : null}{lead.button}</Go>
      </CardLead>
      <MoneyLine stops={stops} open={shown} onOpen={(key) => { setOpen(key); setAll(false); }} label="Your trips, step by step" />
      {shown ? (
        <section className={pay.part}>
          <div className={pay.partTop}><h2>{TITLES[shown]}</h2>{shown === "saved" ? <Link href="/account/saved">All saved places</Link> : null}</div>
          <ul className={css.trips}>{(all ? rows : rows.slice(0, SHOWN)).map((trip, n) => <Row key={`${trip.href}-${n}`} trip={trip} stop={shown} />)}</ul>
          {!all && rows.length > SHOWN ? <button type="button" className={pay.more} onClick={() => setAll(true)}>Show {rows.length - SHOWN} more</button> : null}
        </section>
      ) : null}
    </>
  );
}
