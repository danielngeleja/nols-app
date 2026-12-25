"use client";

// Who tried to book: every guest at the point where they stopped, one guest's
// story, and the list behind it. Contacts open one at a time and are recorded.

import { useRef, useState, type CSSProperties } from "react";
import Link from "next/link";
import { BedDouble, ChevronLeft, ChevronRight, CircleAlert, CircleCheck, Clock, CreditCard, DoorOpen, Globe, Loader2, Mail, MessageCircle, Pencil, Phone, Repeat, Wallet, type LucideIcon } from "lucide-react";
import apiClient from "@/lib/apiClient";
import { endInWords, helpMessage, initials, moodOf, needsHelp, triesInWords, whatsappPhone, type BookingTry, type Mood } from "@/lib/bookingTries";
import css from "./tries.module.css";

const POINTS: Array<[string, LucideIcon]> = [["Started", Pencil], ["At payment", CreditCard], ["Paid", CircleCheck], ["Arrived", DoorOpen]];
const METHODS: Record<string, string> = { MNO: "Mobile money", CARD: "Card", BANK: "Bank" };
const SEATS = 6, ROWS = 10;
const FILTERS: Array<[Mood | "all", string]> = [["all", "All"], ["stopped", "Stopped"], ["busy", "Paying"], ["good", "Paid"], ["off", "Cancelled"]];
const tsh = (value: number) => `TSh ${Math.round(value).toLocaleString("en-US")}`;
const when = (iso: string) => new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Africa/Dar_es_Salaam" });
const nights = (n: number) => `${n} ${n === 1 ? "night" : "nights"}`;
/** A guest who paid on a later try is no longer lost. */
const look = (one: BookingTry) => (one.paidLater ? "busy" : moodOf(one.end));
const named = (one: BookingTry) => one.name ?? "Name not given";

function Help({ one }: { one: BookingTry }) {
  const [contact, setContact] = useState<{ phone: string | null; email: string | null } | null>(null);
  const [state, setState] = useState<"" | "busy" | "failed">("");
  const open = async () => {
    setState("busy");
    try { setContact((await apiClient.post("/api/admin/performance/booking-insights/contact", { ref: one.ref })).data); setState(""); }
    catch { setState("failed"); }
  };
  if (!contact) {
    return (
      <>
        <button type="button" className={css.go} disabled={state === "busy"} onClick={() => void open()} title="Opens the phone and email, and records that you did">
          {state === "busy" ? <Loader2 className={css.spin} aria-hidden /> : <Phone aria-hidden />}Help this guest
        </button>
        {state === "failed" ? <span className={css.wrong} role="alert">The contact did not open. Try again.</span> : null}
      </>
    );
  }
  const words = encodeURIComponent(helpMessage(one));
  if (!contact.phone && !contact.email) return <span role="status">No phone or email was saved.</span>;
  return (
    <span className={css.reach} role="status">
      {contact.phone ? <><a href={`tel:${contact.phone.replace(/[^\d+]/g, "")}`}><Phone aria-hidden />{contact.phone}</a><a href={`https://wa.me/${whatsappPhone(contact.phone)}?text=${words}`} target="_blank" rel="noopener noreferrer"><MessageCircle aria-hidden />WhatsApp</a></> : null}
      {contact.email ? <a href={`mailto:${contact.email}?subject=${encodeURIComponent("Your NoLSAF booking")}&body=${words}`} title={contact.email}><Mail aria-hidden />Email</a> : null}
    </span>
  );
}

function Person({ one, showStay }: { one: BookingTry; showStay: boolean }) {
  const mood = moodOf(one.end), End = mood === "good" ? CircleCheck : mood === "busy" ? Clock : CircleAlert;
  return (
    <div className={css.person} key={one.ref}>
      <div className={css.who}>
        <h2>{named(one)}</h2>
        <p>
          <span><BedDouble aria-hidden />{showStay ? `${one.stay}, ` : ""}{nights(one.nights)}</span>
          {one.country ? <span><Globe aria-hidden />{one.country}</span> : null}
          <span><Wallet aria-hidden />{tsh(one.amount)}</span>
          {one.times > 1 ? <span><Repeat aria-hidden />Tried {one.times} times</span> : null}
        </p>
      </div>
      <div className={css.acts}>
        {needsHelp(one) ? <Help key={one.ref} one={one} /> : null}
        {one.end === "CHECK" ? <Link href="/admin/payment-cases" className={css.go}>Check the payment</Link> : null}
        <Link href={`/admin/bookings/${encodeURIComponent(one.ref)}`} className={css.quiet}>Open booking</Link>
      </div>
      <ol className={css.story}>
        <li><Pencil aria-hidden />Started {when(one.createdAt)}</li>
        {one.spot > 0 || one.method ? <li><CreditCard aria-hidden />{one.method ? METHODS[one.method] ?? "Payment" : "No payment method saved"}</li> : null}
        <li data-mood={mood}><End aria-hidden />{endInWords(one)}</li>
        {one.paidLater ? <li data-mood="good"><CircleCheck aria-hidden />Paid on a later try</li> : null}
      </ol>
    </div>
  );
}

export type TriesFigures = { received: number; lost: number; commission: number; nights: number | null; ahead: number | null; before: { tried: number; received: number }; days: number; needsReview: number };

export default function Tries({ line, tries, figures, showStay }: { line: number[]; tries: BookingTry[]; figures: TriesFigures; showStay: boolean }) {
  const first = tries.find(needsHelp) ?? tries[0];
  const [picked, setPicked] = useState<string | null>(null);
  const [filter, setFilter] = useState<Mood | "all">("all");
  const [page, setPage] = useState(1);
  const card = useRef<HTMLElement>(null);
  const one = tries.find((row) => row.ref === picked) ?? first;
  const { said, lost } = triesInWords(line, tries);
  const of = (mood: Mood | "all") => (mood === "all" ? tries : tries.filter((row) => moodOf(row.end) === mood));
  const rows = of(filter), pages = Math.max(1, Math.ceil(rows.length / ROWS)), at = Math.min(page, pages);
  // On a phone guests stand two by two, so the tallest group sets the height.
  const most = Math.max(...POINTS.map((_, spot) => { const seats = Math.min(SEATS, tries.filter((row) => row.spot === spot).length); return seats + ((line[spot] ?? 0) - (line[spot + 1] ?? 0) > seats ? 1 : 0); }));
  const pick = (ref: string) => { setPicked(ref); card.current?.scrollIntoView({ block: "nearest", behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" }); };

  return (
    <>
      <section className={css.card} ref={card} aria-label="Who tried to book">
        <p className={css.said}><b>{said}</b> {lost ? <em>{lost}</em> : null}</p>
        <ol className={css.line} style={{ "--phone": `${Math.ceil(most / 2) * 29 + 12}px` } as CSSProperties}>
          {POINTS.map(([name, Icon], spot) => {
            const here = tries.filter((row) => row.spot === spot), standing = (line[spot] ?? 0) - (line[spot + 1] ?? 0), seats = here.slice(0, SEATS);
            return (
              <li key={name} data-on={line[spot] ? "" : undefined}>
                <div className={css.seats}>
                  {seats.map((row) => <button key={row.ref} type="button" data-mood={look(row)} aria-pressed={row.ref === one?.ref} aria-label={`${named(row)}, ${endInWords(row)}`} title={`${named(row)}, ${endInWords(row)}`} onClick={() => setPicked(row.ref)}>{initials(row.name)}</button>)}
                  {standing > seats.length ? <span>+{(standing - seats.length).toLocaleString("en-US")}</span> : null}
                </div>
                <i aria-hidden><Icon /></i>
                <p><b>{(line[spot] ?? 0).toLocaleString("en-US")}</b>{name}</p>
              </li>
            );
          })}
        </ol>
        {one ? <Person one={one} showStay={showStay} /> : null}
        <footer>
          <span><b>{tsh(figures.received)}</b> received{figures.commission ? `, ${tsh(figures.commission)} NoLSAF commission` : ""}</span>
          {figures.lost ? <span><b>{tsh(figures.lost)}</b> not completed</span> : null}
          {figures.nights ? <span><b>{nights(figures.nights)}</b> typical stay{figures.ahead != null ? `, booked ${figures.ahead} ${figures.ahead === 1 ? "day" : "days"} ahead` : ""}</span> : null}
          <span>{figures.before.tried ? <><b>{figures.before.tried.toLocaleString("en-US")}</b> tried and {figures.before.received.toLocaleString("en-US")} paid in the {figures.days} days before</> : `No tries in the ${figures.days} days before`}</span>
          {figures.needsReview ? <Link href="/admin/payment-cases">{figures.needsReview} {figures.needsReview === 1 ? "payment needs" : "payments need"} a check</Link> : null}
        </footer>
      </section>

      {tries.length > 1 ? (
        <section className={css.card} aria-label="Everyone who tried">
          <div className={css.tabs} role="group" aria-label="Show">
            {FILTERS.map(([key, name]) => { const count = of(key).length; return count || key === "all" ? <button key={key} type="button" aria-pressed={filter === key} onClick={() => { setFilter(key); setPage(1); }}>{name}<small>{count}</small></button> : null; })}
          </div>
          <ul className={css.rows}>
            {rows.slice((at - 1) * ROWS, at * ROWS).map((row) => (
              <li key={row.ref}>
                <button type="button" onClick={() => pick(row.ref)} aria-pressed={row.ref === one?.ref}>
                  <i data-mood={look(row)} aria-hidden>{initials(row.name)}</i>
                  <span><b>{named(row)}</b><small>{[row.country, row.times > 1 ? `tried ${row.times} times` : null].filter(Boolean).join(", ") || when(row.createdAt)}</small></span>
                  <span><b>{showStay ? row.stay : nights(row.nights)}</b><small>{showStay ? `${nights(row.nights)}, ` : ""}{when(row.createdAt)}</small></span>
                  <span>{tsh(row.amount)}</span>
                  <em data-mood={row.paidLater ? "good" : moodOf(row.end)}>{row.paidLater ? "Paid on a later try" : endInWords(row)}</em>
                </button>
              </li>
            ))}
          </ul>
          {pages > 1 || line[0] > tries.length ? (
            <nav className={css.pager} aria-label="Pages">
              <span>{line[0] > tries.length ? `The latest ${tries.length} of ${line[0].toLocaleString("en-US")} tries` : `${(at - 1) * ROWS + 1} to ${Math.min(at * ROWS, rows.length)} of ${rows.length}`}</span>
              {pages > 1 ? <><button type="button" aria-label="Previous page" disabled={at === 1} onClick={() => setPage(at - 1)}><ChevronLeft aria-hidden /></button><b>{at} / {pages}</b><button type="button" aria-label="Next page" disabled={at === pages} onClick={() => setPage(at + 1)}><ChevronRight aria-hidden /></button></> : null}
            </nav>
          ) : null}
        </section>
      ) : null}
    </>
  );
}
