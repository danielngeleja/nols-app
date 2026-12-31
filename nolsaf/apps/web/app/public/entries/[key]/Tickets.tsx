"use client";

import { useCallback, useEffect, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { BedDouble, CalendarDays, Check, Flag, PencilLine, Printer, Shirt, Undo2, X } from "lucide-react";
import api from "@/lib/apiClient";
import { TicketBackers } from "@/components/events/Backers";
import type { Backer } from "@/lib/backers";
import PageProblem from "@/components/ui/PageProblem";
import { missingFor, phoneOnly, type Runner } from "@/lib/eventEntry";
import css from "./tickets.module.css";

type Ticket = { code: string; name: string; shirt: string; state: "VALID" | "OWED" | "REFUNDED"; why: string | null; reference: string | null; qr: string | null };
type Answer = {
  event: { title: string; dates: string; organiser: string | null; slug: string | null; calledOff: string | null }; stay: { title: string; area: string; checkIn: string; checkOut: string; cancelled: boolean };
  backers?: Backer[]; mine: boolean; fee: number; shirts: string[]; returnUntil: string | null; nameUntil: string | null; tickets: Ticket[];
};
const money = (n: number) => `TSh ${n.toLocaleString("en-US")}`;
const day = (at: string) => new Date(at).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "Africa/Dar_es_Salaam" });
const WHY: Record<string, string> = { GUEST: "You gave this entry back.", STAY: "It was cancelled with your stay.", FULL: "The last entries had gone when your payment arrived.", CALLED_OFF: "The event will not happen.", CHARGEBACK: "The bank took the payment back." };
/** Twelve letters are read out in threes. */
const spoken = (code: string) => code.replace(/(.{4})(?=.)/g, "$1 ");

export default function Tickets({ link }: { link: string }) {
  const [page, setPage] = useState<Answer | null>(null), [failed, setFailed] = useState<unknown>(null);
  const [doing, setDoing] = useState<{ code: string; what: "name" | "back" } | null>(null);
  const [next, setNext] = useState<Runner>({ name: "", phone: "", emergencyPhone: "", shirt: "" });
  const [wrong, setWrong] = useState(""), [busy, setBusy] = useState(false);
  const base = `/api/public/event-entries/${encodeURIComponent(link)}`;
  const load = useCallback(async () => { setFailed(null); try { setPage((await api.get<Answer>(base)).data); } catch (error) { setFailed(error); } }, [base]);
  useEffect(() => { void load(); }, [load]);

  if (failed && !page) return <main className={`header-offset ${css.page}`}><div className="public-container"><PageProblem what="tickets" cause={failed} back={{ href: "/account/bookings", label: "My stays" }} onRetry={load} /></div></main>;
  if (!page) return <main className={`header-offset ${css.page}`}><div className="public-container"><div className={css.wait} role="status" aria-label="Loading your tickets"><i /><i /></div></div></main>;

  const { event, stay, tickets, mine } = page, valid = tickets.filter((t) => t.state === "VALID").length;
  const start = (code: string, what: "name" | "back", ticket: Ticket) => { setDoing({ code, what }); setWrong(""); setNext({ name: "", phone: "", emergencyPhone: "", shirt: ticket.shirt }); };
  const send = async () => {
    if (!doing || busy) return;
    const lacks = doing.what === "name" ? missingFor(next) : null;
    if (lacks) { setWrong(`We still need ${lacks}.`); return; }
    setBusy(true); setWrong("");
    try {
      const at = `${base}/entries/${doing.code}`;
      await (doing.what === "name" ? api.put(at, next) : api.post(`${at}/return`));
      setDoing(null); await load();
    } catch (error: any) { setWrong(error?.response?.data?.error ?? "That did not work. Check your connection and try again."); }
    setBusy(false);
  };

  return (
    <main className={`header-offset ${css.page}`}><div className="public-container">
      <section className={css.card}>
        <header className={css.head}>
          <div><p>{event.calledOff ? "This event will not happen" : valid ? "You are in" : "No entries now"}</p><h1>{event.title}</h1></div>
          {valid ? <button type="button" onClick={() => window.print()}><Printer aria-hidden />Print</button> : null}
        </header>
        <ol className={css.way}>
          <li data-on={!stay.cancelled || undefined}><i aria-hidden><BedDouble /></i><b>{stay.cancelled ? "Stay cancelled" : day(stay.checkIn)}</b><span>{stay.title}</span></li>
          <li data-on={!event.calledOff || undefined}><i aria-hidden><CalendarDays /></i><b>{event.dates}</b><span>{event.calledOff ?? (event.organiser ? `Organised by ${event.organiser}` : "Event days")}</span></li>
          <li data-on={(valid > 0 && !event.calledOff) || undefined}><i aria-hidden><Flag /></i><b>{valid} {valid === 1 ? "runner" : "runners"}</b><span>Show the ticket when you collect the number</span></li>
        </ol>
        <TicketBackers backers={page.backers ?? []} />
        <ul className={css.tickets}>
          {tickets.map((t, n) => {
            const at = doing?.code === t.code ? doing.what : null;
            return (
              <li key={t.code} className={css.ticket} data-state={t.state}>
                <div className={css.code}>{t.qr ? <Image src={t.qr} alt={`Ticket code ${t.code}`} width={148} height={148} unoptimized /> : <X aria-hidden />}<b>{spoken(t.code)}</b></div>
                <div className={css.who}>
                  <small>Runner {n + 1}</small><h2>{t.name}</h2>
                  <p>{t.state === "VALID" ? <><Shirt aria-hidden />Shirt {t.shirt}</> : <><b>{t.state === "OWED" ? `${money(page.fee)} is coming back.` : t.why === "CHARGEBACK" ? "Not paid." : `${money(page.fee)} was sent back.`}</b> {WHY[t.why ?? ""] ?? ""}{t.reference && t.why !== "CHARGEBACK" ? ` Reference ${t.reference}.` : ""}</>}</p>
                  {mine && t.state === "VALID" && !at && (page.nameUntil || page.returnUntil) ? <div className={css.acts}>
                    {page.nameUntil ? <button type="button" onClick={() => start(t.code, "name", t)}><PencilLine aria-hidden />Another runner</button> : null}
                    {page.returnUntil ? <button type="button" onClick={() => start(t.code, "back", t)}><Undo2 aria-hidden />Give back</button> : null}
                  </div> : null}
                  {at === "name" ? <form className={css.form} onSubmit={(e) => { e.preventDefault(); void send(); }}>
                    <input data-field-focus="" aria-label="New runner's full name" placeholder="New runner's full name" value={next.name} maxLength={120} onChange={(e) => setNext({ ...next, name: e.target.value })} />
                    <input data-field-focus="" type="tel" aria-label="Their phone" placeholder="Their phone" value={next.phone} maxLength={20} onChange={(e) => setNext({ ...next, phone: phoneOnly(e.target.value) })} />
                    <input data-field-focus="" type="tel" aria-label="Someone to call for them" placeholder="Someone to call for them" value={next.emergencyPhone} maxLength={20} onChange={(e) => setNext({ ...next, emergencyPhone: phoneOnly(e.target.value) })} />
                    <div className={css.sizes} role="group" aria-label="Shirt size">{page.shirts.map((size) => <button key={size} type="button" aria-pressed={next.shirt === size} onClick={() => setNext({ ...next, shirt: size })}>{size}</button>)}</div>
                    <p>They get a new code. The old ticket stops working.</p>
                    {wrong ? <p className={css.wrong} role="alert">{wrong}</p> : null}
                    <div className={css.acts}><button type="submit" data-main disabled={busy}><Check aria-hidden />{busy ? "Saving" : "Change the runner"}</button><button type="button" disabled={busy} onClick={() => setDoing(null)}>Not now</button></div>
                  </form> : null}
                  {at === "back" ? <div className={css.form}>
                    <p>{money(page.fee)} comes back the way you paid. {t.name.split(/\s+/)[0]} cannot run with this ticket any more, and your stay does not change.</p>
                    {wrong ? <p className={css.wrong} role="alert">{wrong}</p> : null}
                    <div className={css.acts}><button type="button" data-care disabled={busy} onClick={() => void send()}><Undo2 aria-hidden />{busy ? "Sending" : "Give it back"}</button><button type="button" disabled={busy} onClick={() => setDoing(null)}>Keep it</button></div>
                  </div> : null}
                </div>
              </li>
            );
          })}
        </ul>
        <footer className={css.foot}>
          <p>{valid && !event.calledOff ? [page.returnUntil ? `Entries can be given back until ${page.returnUntil}.` : null, page.nameUntil ? `A runner can be changed until ${page.nameUntil}.` : "Names are closed now."].filter(Boolean).join(" ") : "Entry money goes back the way you paid."}{!mine && valid ? " Sign in with the account that booked to make changes." : ""}</p>
          <nav>{event.slug ? <Link href={`/public/events/${event.slug}`}>The event</Link> : null}<Link href="/account/bookings">My stays</Link></nav>
        </footer>
      </section>
    </div></main>
  );
}
