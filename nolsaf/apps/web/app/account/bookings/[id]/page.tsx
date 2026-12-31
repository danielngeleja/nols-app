"use client";
/* eslint-disable @next/next/no-img-element -- photos already come sized from the image host */

// One stay, from the guest's side: where it is now, how to get in, who to call, and what to do when it goes wrong.

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { ArrowLeft, ArrowRight, BedDouble, CalendarCheck, Check, Copy, FileText, Home, KeyRound, Mail, MapPin, Navigation, Phone, RotateCcw, Ticket } from "lucide-react";
import apiClient from "@/lib/apiClient";
import PreferencesPrompt from "@/app/account/karibu/PreferencesPrompt";
import RateStayCard, { type StayReviewInfo } from "@/components/account/RateStayCard";
import StayMove, { StayHelp, useMove } from "@/components/account/StayMove";
import PageProblem from "@/components/ui/PageProblem";
import shared from "@/components/account/account.module.css";
import css from "./booking.module.css";

type BookingDetail = {
  id: number;
  bookingReference: string;
  status: string;
  checkIn: string;
  checkOut: string;
  totalAmount: number;
  currency?: string;
  roomType?: string;
  roomCode?: string | null;
  rooms?: number;
  /** How the stay is sold: by the room, the entire place, or separate units. */
  bookingStyle?: "ROOM" | "ENTIRE" | "UNITS";
  notes?: string;
  isPaid: boolean;
  bookingCode?: string | null;
  codeStatus?: string | null;
  photo?: string | null;
  propertySlug?: string | null;
  /** Set when NoLSAF moved this stay here from another place. */
  movedFrom?: { title: string; at: string | null; back?: number; backSent?: boolean } | null;
  event?: { title: string; entries: number; amount: number; tickets: string | null } | null;
  createdAt: string;
  property: {
    id: number;
    title: string;
    type?: string;
    regionName?: string;
    district?: string;
    city?: string;
    ward?: string | null;
    street?: string | null;
    latitude?: number | string | null;
    longitude?: number | string | null;
    owner?: { id: number; name: string; email?: string; phone?: string };
  };
  code?: { code: string; status: string } | null;
  invoices?: Array<{ invoiceNumber?: string; receiptNumber?: string; status?: string }>;
  review?: StayReviewInfo;
};

const EAT = "Africa/Dar_es_Salaam";
const said = (iso: string, how: Intl.DateTimeFormatOptions) => new Date(iso).toLocaleDateString("en-GB", { timeZone: EAT, ...how });
/** Whole days since 1970 for the Tanzania date of a moment. */
const dayOf = (at: string | number) => Math.round(Date.parse(new Intl.DateTimeFormat("en-CA", { timeZone: EAT }).format(new Date(at))) / 86_400_000);
const tidy = (v?: string | null) => String(v || "").replace(/[-_]+/g, " ").trim().toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
const many = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`;
const joined = (parts: Array<string | null | undefined>) => parts.map(tidy).filter(Boolean).filter((p, i, all) => all.indexOf(p) === i).join(", ");

export default function BookingDetailPage() {
  const params = useParams(), router = useRouter(), id = String(params?.id ?? "");
  const [booking, setBooking] = useState<BookingDetail | null>(null), [problem, setProblem] = useState<unknown>(null);
  const [copied, setCopied] = useState(false), [qrUrl, setQrUrl] = useState("");

  const load = useCallback(async () => {
    try {
      const { data } = await apiClient.get<BookingDetail>(`/api/customer/bookings/${encodeURIComponent(id)}`);
      setBooking(data);
      setProblem(null);
      if (/^\d+$/.test(id) && data.bookingReference) router.replace(`/account/bookings/${encodeURIComponent(data.bookingReference)}`);
    } catch (cause) { setProblem(cause ?? true); }
  }, [id, router]);
  useEffect(() => { if (id) void load(); }, [id, load]);
  const reload = useCallback(() => void load(), [load]);

  const s = String(booking?.status ?? "").toUpperCase();
  const code = booking?.code?.code || booking?.bookingCode || null, codeWorks = (booking?.code?.status || booking?.codeStatus) === "ACTIVE";
  const now = Date.now(), today = dayOf(now), starts = booking ? dayOf(booking.checkIn) : 0, ends = booking ? dayOf(booking.checkOut) : 0;
  const cancelled = s.includes("CANCEL"), inside = s === "CHECKED_IN", over = !!booking && (s === "CHECKED_OUT" || s === "COMPLETED" || (!inside && today > ends));
  const open = !!booking && !cancelled && !over;
  // Only a stay that has not begun can still move.
  const hook = useMove(open && !inside ? booking.bookingReference : null, reload);

  useEffect(() => {
    if (!code || !open) return;
    let here = true;
    void import("qrcode").then((QR: any) => QR.default.toDataURL(code, { width: 320, margin: 1, color: { dark: "#0a2622", light: "#ffffff" } })).then((url: string) => { if (here) setQrUrl(url); }).catch(() => null);
    return () => { here = false; };
  }, [code, open]);

  if (problem && !booking) return <PageProblem what="booking" cause={problem} back={{ href: "/account/bookings", label: "My stays" }} onRetry={reload} />;
  if (!booking) return <div className={css.wait} role="status" aria-label="Loading your stay"><i /><i /><i /></div>;

  const { property } = booking, nights = Math.max(1, ends - starts), invoice = booking.invoices?.[0], paid = Boolean(booking.isPaid) || /paid/i.test(String(invoice?.status || ""));
  const away = starts - today, amount = Number(booking.totalAmount) || 0, reviewed = Boolean(booking.review?.mine), moving = hook.move && hook.move.stage !== "NONE";
  const words = cancelled ? "This stay was cancelled" : over ? "Your stay is finished" : inside ? (today >= ends ? "You check out today" : `Night ${Math.min(nights, today - starts + 1)} of ${nights}`) : away > 1 ? `In ${away} days` : away === 1 ? "Tomorrow" : away === 0 ? "Today is the day" : "We were expecting you";
  const path = cancelled ? [] : [["Booked", true], ["Paid", paid], ["Checked in", inside || s === "CHECKED_OUT" || s === "COMPLETED"], ["Checked out", s === "CHECKED_OUT" || s === "COMPLETED"], ["Rated", reviewed]] as Array<[string, boolean]>;
  const at = path.findIndex(([, done]) => !done);
  const rooms = booking.bookingStyle === "ENTIRE" ? "Entire place" : booking.rooms ? many(booking.rooms, booking.bookingStyle === "UNITS" ? "whole unit" : "room") : null;
  const lat = Number(property.latitude), lng = Number(property.longitude), pinned = property.latitude != null && property.longitude != null && Number.isFinite(lat) && Number.isFinite(lng);
  const address = joined([property.street, property.ward, property.district, property.regionName]), owner = property.owner;
  const receipt = `/account/bookings/${encodeURIComponent(booking.bookingReference)}/receipt`;
  const cancelHref = codeWorks && now < Date.parse(booking.checkIn) ? `/account/cancellations?stay=${encodeURIComponent(booking.bookingReference)}` : null;
  const copy = async () => { try { await navigator.clipboard.writeText(code!); setCopied(true); window.setTimeout(() => setCopied(false), 2000); } catch { /* It can still be read out. */ } };

  return (
    <div className={shared.page}>
      <section className={`${shared.hero} ${css.top}`}>
        <div className={css.photo}>{booking.photo ? <img src={booking.photo} alt="" /> : <Home aria-hidden />}</div>
        <div className={css.main}>
          <Link href="/account/bookings" className={css.back}><ArrowLeft aria-hidden />My stays</Link>
          <h1>{property.title}</h1>
          <p>{[tidy(property.type), joined([property.city, property.district, property.regionName])].filter(Boolean).join(", ")}</p>
          <div className={css.dates}>
            <div><span>Check-in</span><b>{said(booking.checkIn, { day: "numeric", month: "short" })}</b><span>{said(booking.checkIn, { weekday: "long" })}</span></div>
            <i>{many(nights, "night")}</i>
            <div><span>Check-out</span><b>{said(booking.checkOut, { day: "numeric", month: "short" })}</b><span>{said(booking.checkOut, { weekday: "long" })}</span></div>
          </div>
        </div>
        <strong className={css.when} data-care={cancelled || (!inside && !over && away < 0) || undefined}>{words}</strong>
        {path.length ? <ol className={css.path} aria-label="Your stay so far">{path.map(([label, done], n) => <li key={label} data-state={done ? "done" : n === at ? "now" : undefined}><i>{done ? <Check aria-hidden /> : null}</i>{label}</li>)}</ol> : null}
      </section>

      <StayMove hook={hook} />

      <div className={shared.two}>
        <div className={shared.stack}>
          {booking.movedFrom ? (
            <section className={css.moved}>
              <p><s>{booking.movedFrom.title}</s><ArrowRight aria-label="moved to" /><b>{property.title}</b></p>
              <p>NoLSAF moved your stay{booking.movedFrom.at ? ` on ${said(booking.movedFrom.at, { day: "numeric", month: "long" })}` : ""}. Same dates, and nothing more to pay.{codeWorks ? " Your old code no longer works." : ""}</p>
              {booking.movedFrom.back ? <p><b>TZS {Math.round(booking.movedFrom.back).toLocaleString("en-US")} {booking.movedFrom.backSent ? "was sent back to you" : "is coming back to you"}</b>, because your new place costs less.</p> : null}
            </section>
          ) : null}

          {booking.event?.tickets ? (
            <section className={shared.card}>
              <div className={css.line}><Ticket aria-hidden /><div><b>{booking.event.title}</b><span>{many(booking.event.entries, "ticket")}, one for each runner</span></div><Link className={shared.go} href={booking.event.tickets}>Open tickets</Link></div>
            </section>
          ) : null}

          {booking.review && (booking.review.state || booking.review.mine) ? <RateStayCard bookingReference={booking.bookingReference} propertyTitle={property.title} info={booking.review} /> : null}

          {pinned || address || owner ? (
            <section className={shared.card} aria-labelledby="there">
              <header className={shared.cardHead}><h2 id="there">{over || cancelled ? "The place" : "Getting there"}</h2></header>
              {pinned || address ? (
                <div className={css.line}><MapPin aria-hidden /><div><b>{address || property.title}</b>{pinned && open ? <span>The exact spot, for guests who paid</span> : null}</div>
                  {pinned ? <a className={open ? shared.go : shared.quiet} href={`https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}`} target="_blank" rel="noopener noreferrer"><Navigation aria-hidden />Directions</a> : null}</div>
              ) : null}
              {owner ? (
                <div className={css.line}><span className={css.face} aria-hidden>{(owner.name || "H").charAt(0).toUpperCase()}</span><div><b>{owner.name}</b><span>Your host{owner.phone ? `, ${owner.phone}` : ""}</span></div>
                  <span className={css.reach}>{owner.phone ? <a className={shared.quiet} href={`tel:${owner.phone}`}><Phone aria-hidden />Call</a> : null}{owner.email ? <a className={shared.quiet} href={`mailto:${owner.email}`} aria-label="Email the host"><Mail aria-hidden /></a> : null}</span></div>
              ) : null}
            </section>
          ) : null}

          {booking.notes ? <section className={shared.card}><header className={shared.cardHead}><h2>Your notes</h2></header><p className={css.notes}>{booking.notes}</p></section> : null}
          {open && !inside && !moving ? <StayHelp hook={hook} cancelHref={cancelHref} /> : null}
          {paid && open ? <PreferencesPrompt /> : null}
        </div>

        <aside className={shared.stack}>
          {open && code ? (
            <section className={`${shared.card} ${css.pass}`} aria-labelledby="pass">
              <h2 id="pass"><KeyRound aria-hidden />{inside ? "Your stay code" : "Show this when you arrive"}</h2>
              {qrUrl ? <img src={qrUrl} alt="Your check-in code as a QR" /> : <div className={css.noQr} aria-hidden />}
              <div className={css.code}><b>{code}</b><button type="button" onClick={() => void copy()} aria-label="Copy the code">{copied ? <Check aria-hidden /> : <Copy aria-hidden />}<span aria-live="polite">{copied ? "Copied" : "Copy"}</span></button></div>
              <p>Do not share it with anyone but your host.</p>
            </section>
          ) : null}
          <section className={shared.card} aria-label="Booking and payment">
            <div className={css.paid}><div><b>TZS {amount.toLocaleString("en-US")}</b><span>{nights > 1 ? `About ${Math.round(amount / nights).toLocaleString("en-US")} a night` : "For one night"}</span></div><span className={paid ? shared.good : shared.care}>{paid ? <Check aria-hidden /> : null}{paid ? "Paid" : "Not paid yet"}</span></div>
            <ul className={css.facts}>
              {booking.roomType || booking.roomCode || rooms ? <li><BedDouble aria-hidden />{[tidy(booking.roomType || booking.roomCode), rooms].filter(Boolean).join(", ")}</li> : null}
              <li><CalendarCheck aria-hidden />Booked {said(booking.createdAt, { day: "numeric", month: "short", year: "numeric" })}</li>
              {invoice?.receiptNumber || invoice?.invoiceNumber ? <li><FileText aria-hidden />{invoice.receiptNumber || invoice.invoiceNumber}</li> : null}
            </ul>
            <div className={css.end}>
              {code ? <Link className={shared.quiet} href={receipt}><FileText aria-hidden />Receipt</Link> : null}
              {!open && booking.propertySlug ? <Link className={shared.go} href={`/public/properties/${encodeURIComponent(booking.propertySlug)}`}><RotateCcw aria-hidden />Book again</Link> : null}
            </div>
          </section>
        </aside>
      </div>
    </div>
  );
}
