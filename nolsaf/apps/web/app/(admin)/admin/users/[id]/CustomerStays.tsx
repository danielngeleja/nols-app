"use client";

// This customer's stays, or their unpaid tries: when, where, how much, and how
// it stands. A row opens the booking, where the check-in code can be read.

import { useMemo, useState } from "react";
import Link from "next/link";
import { ArrowRight, Ban, BedDouble, CircleAlert, Clock, DoorOpen, KeyRound, LogOut, MapPin, type LucideIcon } from "lucide-react";
import { nightsOf } from "@/lib/bookingDoor";
import { money } from "@/lib/paymentDesk";
import css from "./customer-stays.module.css";

export type CustomerStay = {
  id: number; reference?: string; status: string; attemptState?: string | null; attemptNeedsReview?: boolean; checkIn: string; checkOut: string; totalAmount: number;
  property: { title: string; type: string | null; regionName: string | null; district: string | null } | null; code: { status: string; codeVisible: string | null } | null;
};
const SIZE = 10, ZONE = { timeZone: "Africa/Dar_es_Salaam" } as const;
const ORDERS = [["late", "Latest first"], ["early", "Earliest first"], ["most", "Highest amount"], ["place", "By place"], ["state", "By status"]] as const;
const part = (iso: string, options: Intl.DateTimeFormatOptions) => new Date(iso).toLocaleDateString("en-GB", { ...options, ...ZONE });
/** "DAR-ES-SALAAM" and "GUEST_HOUSE" as people write them. */
const tidy = (words: string | null | undefined) => (words ?? "").trim().toLowerCase().replace(/_/g, " ").replace(/(^|[\s-])\p{L}/gu, (letter) => letter.toUpperCase()).replace(/Dar-Es-Salaam/, "Dar es Salaam").replace(/\bCbd\b/, "CBD");
type State = { text: string; tone: "good" | "calm" | "need" | "off"; Icon: LucideIcon };
export function stayState(stay: CustomerStay): State {
  switch (stay.status) {
    case "CONFIRMED": return { text: "Paid, coming", tone: "good", Icon: BedDouble };
    case "PENDING_CHECKIN": return { text: "At the door", tone: "good", Icon: DoorOpen };
    case "CHECKED_IN": return { text: "Staying now", tone: "good", Icon: DoorOpen };
    case "CHECKED_OUT": return { text: "Stayed", tone: "calm", Icon: LogOut };
    case "CANCELED": return { text: "Cancelled", tone: "off", Icon: Ban };
    case "NEW": break;
    default: return { text: tidy(stay.status), tone: "off", Icon: Clock };
  }
  if (stay.attemptState === "PAYMENT_REVIEW") return { text: "Check the payment", tone: "need", Icon: CircleAlert };
  if (stay.attemptState === "PAYMENT_PROCESSING") return stay.attemptNeedsReview ? { text: "Paying for too long", tone: "need", Icon: CircleAlert } : { text: "Paying now", tone: "calm", Icon: Clock };
  if (stay.attemptState === "EXPIRED_UNPAID") return { text: "Ran out, not paid", tone: "off", Icon: Clock };
  if (stay.attemptState === "ABANDONED") return { text: "Did not start paying", tone: "off", Icon: Clock };
  return { text: "Waiting for payment", tone: "calm", Icon: Clock };
}
const CODE: Record<string, string> = { ACTIVE: "Code ready", USED: "Code used", VOID: "Code closed" };

export default function CustomerStays({ stays }: { stays: CustomerStay[] }) {
  const [order, setOrder] = useState<(typeof ORDERS)[number][0]>("late");
  const [asked, setPage] = useState(1);
  const sorted = useMemo(() => {
    const at = (stay: CustomerStay) => +new Date(stay.checkIn), place = (stay: CustomerStay) => stay.property?.title ?? "";
    const by = { late: (a: CustomerStay, b: CustomerStay) => at(b) - at(a), early: (a: CustomerStay, b: CustomerStay) => at(a) - at(b), most: (a: CustomerStay, b: CustomerStay) => Number(b.totalAmount) - Number(a.totalAmount), place: (a: CustomerStay, b: CustomerStay) => place(a).localeCompare(place(b)), state: (a: CustomerStay, b: CustomerStay) => stayState(a).text.localeCompare(stayState(b).text) }[order];
    return [...stays].sort((a, b) => by(a, b) || at(b) - at(a));
  }, [stays, order]);
  const pages = Math.max(1, Math.ceil(sorted.length / SIZE)), page = Math.min(asked, pages);

  return (
    <div className={css.stays}>
      <div className={css.names}><span>Arrives</span><span>Place</span><span>Stay</span><span>Amount</span><span>Status</span><select value={order} aria-label="Order" onChange={(e) => { setOrder(e.target.value as typeof order); setPage(1); }}>{ORDERS.map(([key, words]) => <option key={key} value={key}>{words}</option>)}</select></div>
      <ul>
        {sorted.slice((page - 1) * SIZE, page * SIZE).map((stay) => {
          const { text, tone, Icon } = stayState(stay), nights = nightsOf(stay), where = [tidy(stay.property?.district), tidy(stay.property?.regionName)].filter(Boolean).join(", "), code = stay.code ? CODE[stay.code.status] ?? "" : "";
          return (
            <li key={stay.id} data-tone={tone}>
              <Link href={`/admin/bookings/${stay.reference ?? stay.id}`}>
                <time dateTime={stay.checkIn}><b>{part(stay.checkIn, { day: "numeric" })}</b><small>{part(stay.checkIn, { month: "short", year: "numeric" })}</small></time>
                <span className={css.place}><b>{stay.property?.title || "Place removed"}</b><small>{where ? <><MapPin aria-hidden />{where}</> : "Area not set"}{stay.property?.type ? <em>{tidy(stay.property.type)}</em> : null}</small></span>
                <span className={css.nights}><b>{nights} {nights === 1 ? "night" : "nights"}</b><small>leaves {part(stay.checkOut, { day: "numeric", month: "short" })}</small></span>
                <b className={css.amount}>{money(Number(stay.totalAmount) || 0)}</b>
                <span className={css.state}><b><Icon aria-hidden />{text}</b>{code ? <small><KeyRound aria-hidden />{code}</small> : null}</span>
                <ArrowRight className={css.go} aria-hidden />
              </Link>
            </li>
          );
        })}
      </ul>
      <nav aria-label="Pages"><span>{(page - 1) * SIZE + 1} to {Math.min(page * SIZE, sorted.length)} of {sorted.length}</span><button type="button" disabled={page === 1} onClick={() => setPage(page - 1)}>Previous</button><b>{page} / {pages}</b><button type="button" disabled={page >= pages} onClick={() => setPage(page + 1)}>Next</button></nav>
    </div>
  );
}
