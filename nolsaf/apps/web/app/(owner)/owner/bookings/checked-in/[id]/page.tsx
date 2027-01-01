"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { ArrowLeft, BedDouble, CalendarPlus, Car, Check, CircleSlash, Copy, FileText, Globe2, HandHeart, KeyRound, LogOut, Phone, UserRound, Wallet } from "lucide-react";
import apiClient from "@/lib/apiClient";
import GuestCodeRequestDialog from "@/components/owner-bookings/GuestCodeRequestDialog";
import CannotHost from "@/components/owner-bookings/CannotHost";
import PageProblem from "@/components/ui/PageProblem";
import { checkoutHref, daysAway, groupOf, initialsOf, shortDay, standing, type OwnerBooking } from "@/components/owner/bookingRow";
import { easyName, plural, tzs } from "@/components/owner/lineDays";
import { StaySteps, StayWire } from "@/components/owner/StayPath";
import css from "@/components/owner/owner-stay.module.css";

type Booking = {
  bookingReference: string;
  status: string;
  guestName: string | null;
  guestPhone: string | null;
  nationality: string | null;
  sex: string | null;
  ageGroup: string | null;
  roomType?: string | null;
  roomCode: string | null;
  roomsQty: number | null;
  includeTransport: boolean | null;
  checkIn: string;
  checkOut: string;
  createdAt: string;
  ownerBaseAmount: number | null;
  /** Booked for a sponsored event the owner gives a part to. */
  event?: { title: string; price: number; percent: number; gives: number; receives: number } | null;
  property: { title: string } | null;
};
type Invoice = { exists: boolean; invoiceReference: string | null };

export default function OwnerStayPage() {
  const params = useParams<{ id: string }>();
  const id = String(params?.id ?? "");
  const router = useRouter();
  const [booking, setBooking] = useState<Booking | null>(null);
  /** The same booking as the list shows it: how far the stay and its money are. */
  const [row, setRow] = useState<OwnerBooking | null>(null);
  const [invoice, setInvoice] = useState<Invoice | null>(null);
  const [problem, setProblem] = useState<unknown>(null);
  const [now, setNow] = useState(() => Date.now());
  const [lost, setLost] = useState(false);
  const [cannot, setCannot] = useState(false);
  const [copied, setCopied] = useState(false);

  const load = useCallback(async (alive: () => boolean = () => true) => {
    setProblem(null);
    try {
      const { data } = await apiClient.get<Booking>(`/api/owner/bookings/${encodeURIComponent(id)}`);
      if (!alive()) return;
      setBooking(data);
      setNow(Date.now());
      // An old link with a row number moves to the reference.
      if (/^\d+$/.test(id)) router.replace(`/owner/bookings/checked-in/${encodeURIComponent(data.bookingReference)}`);
      const [list, claim] = await Promise.all([
        apiClient.get<{ items: OwnerBooking[] }>("/api/owner/bookings/list", { params: { q: data.bookingReference } }).catch(() => null),
        apiClient.get<Invoice>(`/api/owner/invoices/for-booking/${encodeURIComponent(data.bookingReference)}`).catch(() => null),
      ]);
      if (!alive()) return;
      setRow(list?.data.items.find((b) => b.bookingReference === data.bookingReference) ?? null);
      setInvoice(claim?.data ?? null);
    } catch (err) {
      if (alive()) setProblem(err ?? true);
    }
  }, [id, router]);
  useEffect(() => {
    let here = true;
    void load(() => here);
    return () => { here = false; };
  }, [load]);

  if (problem) return <PageProblem what="booking" cause={problem} back={{ href: "/owner/bookings", label: "Bookings" }} onRetry={() => void load()} />;
  if (!booking) return <div className="w-full pb-6"><div className={css.card} role="status" aria-label="Loading the booking"><div className={css.wait}><i /><i /><i /></div></div></div>;

  const group = row?.group ?? groupOf(booking.status, booking.checkIn, booking.checkOut, now);
  const share = Number(booking.ownerBaseAmount ?? 0);
  const name = easyName(booking.guestName ?? row?.guestName);
  // Enough to draw the stay when the list did not answer; the money is left out then.
  const stay: OwnerBooking | null = row ?? (group && {
    bookingReference: booking.bookingReference, group, guestName: name, home: booking.property?.title ?? null, room: booking.roomCode,
    rooms: booking.roomsQty ?? 1, checkIn: booking.checkIn, checkOut: booking.checkOut, share, bookedAt: booking.createdAt,
    paid: true, paidAt: null, codeAt: null, payout: { state: "none", at: null },
  });
  const inside = group === "staying" || group === "leaving";
  const atDoor = group === "arriving" || group === "missed";
  const care = group === "missed" || group === "passed" || row?.payout.state === "hold";
  const room = easyName(booking.roomCode ?? booking.roomType, "");
  const rooms = booking.roomsQty ?? 1;
  const about = [booking.sex, booking.ageGroup].filter(Boolean).map((w) => easyName(w)).join(", ");

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(booking.bookingReference);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch { /* The reference can still be read and selected. */ }
  };

  return (
    <div className="w-full pb-6">
      <article className={css.card}>
        <div className={css.lineTop}><Link href="/owner/bookings" className={css.back}><ArrowLeft aria-hidden /> All bookings</Link></div>
        <header className={css.guest}>
          <div className={css.id}>
            <span className={css.face} aria-hidden>{initialsOf(name)}</span>
            <div>
              <h1>{name}</h1>
              <p className={css.soft}>{easyName(booking.property?.title, "Your home")}</p>
            </div>
          </div>
          {group !== "cancelled" && share > 0 && <div className={css.share}><span className={css.soft}>Your share</span><b>{tzs(share)}</b></div>}
        </header>

        <div className={css.road}>
          <p className={`${css.stand} ${care ? css.warn : ""}`}>
            {!stay ? "The guest has not paid yet, so this is not a confirmed booking."
              : !row && (inside || group === "left") ? (inside ? "In the house now." : "The stay is finished.")
              : standing(stay, now)}
          </p>
          {stay ? <StayWire booking={stay} now={now} /> : <p>{shortDay(booking.checkIn, now)} to {shortDay(booking.checkOut, now)}, {plural(Math.max(1, daysAway(booking.checkOut, now) - daysAway(booking.checkIn, now)), "night", "nights")}</p>}
        </div>

        {row && <div className={css.stepsBox}><StaySteps booking={row} now={now} /></div>}

        <ul className={css.facts}>
          {group !== "cancelled" && booking.event && <li><HandHeart aria-hidden />{booking.event.title}: your price {tzs(booking.event.price)}, you give {booking.event.percent}% ({tzs(booking.event.gives)}), you receive {tzs(booking.event.receives)}</li>}
          {booking.guestPhone && <li><Phone aria-hidden /><a href={`tel:${booking.guestPhone.replace(/[^+\d]/g, "")}`}>{booking.guestPhone}</a></li>}
          {(room || rooms > 1) && <li><BedDouble aria-hidden />{[room, rooms > 1 && plural(rooms, "room", "rooms")].filter(Boolean).join(", ")}</li>}
          {booking.nationality && <li><Globe2 aria-hidden />{booking.nationality}</li>}
          {about && <li><UserRound aria-hidden />{about}</li>}
          {booking.includeTransport && <li><Car aria-hidden />Coming with a NoLSAF ride</li>}
          {!row && <li><CalendarPlus aria-hidden />Booked {shortDay(booking.createdAt, now)}</li>}
        </ul>

        <footer className={css.end}>
          <button type="button" className={css.ref} onClick={() => void copy()} aria-label="Copy the booking reference">
            {copied ? <Check aria-hidden /> : <Copy aria-hidden />}<span aria-live="polite">{copied ? "Copied" : booking.bookingReference}</span>
          </button>
          <div className={css.buttons}>
            {(atDoor || group === "coming") && <button type="button" className={css.ghost} onClick={() => setCannot(true)}><CircleSlash aria-hidden /> I cannot host them</button>}
            {(atDoor || group === "coming") && <button type="button" className={css.ghost} onClick={() => setLost(true)}><KeyRound aria-hidden /> Guest lost the code</button>}
            {atDoor && <Link href="/owner/bookings/validate" className={css.go}>Check in {name.split(" ")[0]}</Link>}
            {inside && invoice && (invoice.exists
              ? invoice.invoiceReference && <Link href={`/owner/invoices/${encodeURIComponent(invoice.invoiceReference)}`} className={css.ghost}><FileText aria-hidden /> Statement</Link>
              : <Link href={`/owner/invoices/new?booking=${encodeURIComponent(booking.bookingReference)}`} className={css.ghost}><FileText aria-hidden /> Create the invoice</Link>)}
            {(inside || group === "left") && <Link href="/owner/payouts/in-progress" className={group === "leaving" ? css.ghost : css.go}><Wallet aria-hidden /> Follow the payout</Link>}
            {group === "leaving" && <Link href={checkoutHref(booking)} className={css.go}><LogOut aria-hidden /> Check out</Link>}
          </div>
        </footer>
      </article>
      <CannotHost open={cannot} onClose={() => setCannot(false)} reference={booking.bookingReference} guest={name} />
      <GuestCodeRequestDialog
        open={lost}
        onClose={() => setLost(false)}
        preset={{ bookingReference: booking.bookingReference, guestName: name, property: booking.property?.title ?? null, checkIn: booking.checkIn }}
      />
    </div>
  );
}
