"use client";

// The guest's hired venues on one line, from asking the owner to getting the deposit back.
// Requests keep their own list and checkout (EventRequestDesk), and a paid event keeps its own record
// (BookingDetails). This page puts both at their stop and says what is next.

import { useCallback, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { CalendarCheck, CalendarPlus, ChevronDown, CircleCheck, CircleSlash, CreditCard, Hourglass, Search, Wallet, type LucideIcon } from "lucide-react";
import apiClient from "@/lib/apiClient";
import AccountCard, { CardLead, Fold, Go } from "@/components/account/AccountCard";
import { day, dayOf, leftOf } from "@/components/account/travel";
import BookingTypeNav from "@/components/longStay/BookingTypeNav";
import MoneyLine, { type Stop } from "@/components/owner-payouts/MoneyLine";
import PageProblem from "@/components/ui/PageProblem";
import pay from "@/components/owner-payouts/owner-payouts.module.css";
import card from "@/components/account/account-card.module.css";
import shared from "@/components/account/account.module.css";
import EventRefundAccount from "./EventRefundAccount";
import EventRequestDesk, { type RequestRow } from "./EventRequestDesk";
import EventRequestForm from "./EventRequestForm";
import { BookingDetails, text, type Booking } from "./EventHireWorkspace";
import { requestDeadline } from "./eventRequestTiming";
import { EVENT_TYPES, tsh } from "./eventHireTypes";
import work from "./event-workspace.module.css";

const BASE = "/api/customer/event-hire";
type Key = "asked" | "pay" | "booked" | "over" | "closed";
type Money = { enabled: boolean; depositHeld: number; settlementPending: number; settled: number };
const STOPS: Array<{ key: Key; label: string; title: string; Icon: LucideIcon }> = [
  { key: "asked", label: "With the venue", title: "Waiting for the venue", Icon: Hourglass },
  { key: "pay", label: "To pay", title: "Waiting for your payment", Icon: CreditCard },
  { key: "booked", label: "Booked", title: "Booked and paid", Icon: CalendarCheck },
  { key: "over", label: "Finished", title: "Finished events", Icon: CircleCheck },
  { key: "closed", label: "Not booked", title: "Closed without a booking", Icon: CircleSlash },
];
const REQUEST_AT: Record<string, Key> = { WAITING_OWNER: "asked", OWNER_CONFIRMED: "asked", READY_TO_PAY: "pay", PAYMENT_PENDING: "pay", DECLINED: "closed", CANCELLED: "closed", EXPIRED: "closed" };
const time = (iso: string) => Date.parse(iso);
const when = (iso: string) => `${day(iso)}, ${new Date(iso).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Africa/Dar_es_Salaam" })} EAT`;
const problem = (error: any): string => error?.response?.data?.error || "That did not work. Please try again.";
const same = (a: { startsAt: string; endsAt: string; propertyTitle?: string }, b: typeof a) => time(a.startsAt) === time(b.startsAt) && time(a.endsAt) === time(b.endsAt) && a.propertyTitle === b.propertyTitle;

/** Paid events only. While a payment is still being made, its request stands on the line instead. */
const bookingAt = (b: Booking, now: number): Key | null =>
  b.status === "PAYMENT_REVIEW" ? "pay" : b.status === "CONFIRMED" ? (time(b.endsAt) > now ? "booked" : "over") : b.status === "COMPLETED" || (b.status === "CANCELLED" && b.paidAt) ? "over" : null;
const claimOf = (b: Booking) => b.claims.find((claim) => claim.status !== "RESOLVED" && !claim.clientResponse);
const toConfirm = (b: Booking, now: number) => b.status === "CONFIRMED" && time(b.endsAt) <= now && !b.clientCompletedAt && !b.cancellationRequestedAt;

export default function MyEvents() {
  const params = useSearchParams();
  const tab = params.get("tab"), linkedRequest = params.get("ref") ?? undefined, linkedBooking = params.get("eventBooking");
  const [requests, setRequests] = useState<RequestRow[] | null | undefined>(undefined);
  const [bookings, setBookings] = useState<Booking[] | null>(null);
  const [money, setMoney] = useState<Money | null>(null);
  const [failed, setFailed] = useState<unknown>(null);
  const [now, setNow] = useState(Date.now);
  const [picked, setPicked] = useState<Key | null | undefined>(undefined);
  const [asking, setAsking] = useState(false);
  const [wanted, setWanted] = useState(linkedRequest);
  const [record, setRecord] = useState<Booking | null>(null);
  const [busy, setBusy] = useState("");
  const [note, setNote] = useState<{ text: string; bad?: boolean } | null>(null);

  const load = useCallback(async () => {
    try {
      const rows: Booking[] = [];
      for (let page = 1; page <= 10; page += 1) {
        const { data } = await apiClient.get(`${BASE}/bookings`, { params: { page } });
        rows.push(...data.bookings);
        if (!data.hasMore) break;
      }
      setBookings(rows);
      setFailed(null);
    } catch (error) {
      setFailed(error);
    }
    apiClient.get<Money>(`${BASE}/workspace`).then((r) => setMoney(r.data)).catch(() => undefined);
  }, []);
  useEffect(() => { void load(); }, [load]);
  // A request that moved on may have become a booking.
  const seen = useRef<string | null>(null);
  const takeRequests = useCallback((rows: RequestRow[] | null) => {
    setRequests(rows);
    const now = rows?.map((row) => `${row.reference}${row.version}`).join() ?? "";
    if (seen.current !== null && seen.current !== now) void load();
    seen.current = now;
  }, [load]);
  useEffect(() => { const timer = window.setInterval(() => setNow(Date.now()), 30_000); return () => window.clearInterval(timer); }, []);

  const open = useCallback(async (reference: string) => {
    setBusy(reference);
    try {
      const { data } = await apiClient.get<Booking>(`${BASE}/bookings/${encodeURIComponent(reference)}`);
      setRecord(data);
    } catch (error) {
      setNote({ text: problem(error), bad: true });
    } finally {
      setBusy("");
    }
  }, []);
  useEffect(() => { if (linkedBooking && /^ebk_[A-Za-z0-9_-]{32}$/.test(linkedBooking)) void open(linkedBooking); }, [linkedBooking, open]);
  // A link followed on this same page, such as "Open your request" after sending one.
  useEffect(() => { setWanted(linkedRequest); setPicked(undefined); setAsking(false); }, [linkedRequest, tab]);

  const act = async (action: string, more: Record<string, unknown> = {}) => {
    if (!record) return;
    setBusy(record.reference);
    setNote(null);
    try {
      await apiClient.post(`${BASE}/bookings/${record.reference}/act`, { version: record.version, action, ...more });
      setNote({ text: action === "COMPLETE" ? "Thank you, the event is confirmed as finished." : "Sent to NoLSAF for review." });
      await Promise.all([open(record.reference), load()]);
    } catch (error) {
      setNote({ text: problem(error), bad: true });
    } finally {
      setBusy("");
    }
  };

  const loading = requests === undefined || (!bookings && !failed), broken = requests === null || Boolean(failed && !bookings);
  const paid = (bookings ?? []).filter((b) => bookingAt(b, now));
  const stopOf = (row: RequestRow): Key | null => {
    const at = REQUEST_AT[row.status] ?? null;
    // A paid event that was cancelled closes its request too, and the event is the one to keep.
    return at === "closed" && paid.some((b) => same(b, row)) ? null : at;
  };
  const asks = requests ?? [];
  const count = (key: Key) => asks.filter((row) => stopOf(row) === key).length + paid.filter((b) => bookingAt(b, now) === key).length;
  const payable = asks.filter((row) => row.canPay && (requestDeadline(row)?.at ?? 0) > now).sort((a, b) => requestDeadline(a)!.at - requestDeadline(b)!.at)[0];
  const claimed = paid.find((b) => claimOf(b)), confirm = paid.find((b) => toConfirm(b, now));
  const next = paid.filter((b) => bookingAt(b, now) === "booked").sort((a, b) => time(a.startsAt) - time(b.startsAt))[0];
  const waiting = asks.filter((row) => stopOf(row) === "asked").sort((a, b) => (requestDeadline(a)?.at ?? 0) - (requestDeadline(b)?.at ?? 0))[0];
  const linked = asks.find((row) => row.reference === wanted), linkedPaid = paid.find((b) => b.reference === (record?.reference ?? linkedBooking));
  const firstStop = (keys: Key[]) => keys.find((key) => count(key));
  const natural = (linked && stopOf(linked)) || (linkedPaid && bookingAt(linkedPaid, now)) || (tab === "bookings" ? firstStop(["booked", "over"]) : undefined)
    || (payable ? "pay" : claimed || confirm ? "over" : firstStop(["booked", "asked", "pay", "over", "closed"])) || null;
  const at = picked === undefined ? natural : picked;
  const here = paid.filter((b) => bookingAt(b, now) === at).sort((a, b) => (at === "over" ? time(b.startsAt) - time(a.startsAt) : time(a.startsAt) - time(b.startsAt)));

  const show = (key: Key, reference?: string) => {
    setAsking(false);
    setPicked(key);
    // Asked for again after it was closed, the same request opens again.
    if (reference) { setWanted(undefined); window.setTimeout(() => setWanted(reference)); }
  };
  const openPaid = (b: Booking) => { show(bookingAt(b, now)!); void open(b.reference); };
  const quiet = !payable && !claimed && !confirm && !next;
  const ask = <button type="button" className={quiet && !asking ? pay.go : pay.ghost} aria-expanded={asking} onClick={() => setAsking(!asking)}><CalendarPlus aria-hidden />{asking ? "Close the form" : "Ask for a date"}</button>;
  const browse = <Go href="/public/properties?rental=events"><Search aria-hidden />See venues</Go>;
  const lead = () => {
    if (payable) return <CardLead label="The venue is held for" big={leftOf(requestDeadline(payable)!.at, now)} says={[{ text: `${payable.propertyTitle || "Your venue"}, ${when(payable.startsAt)}. Pay before the time runs out.`, warm: true }]}>{ask}<button type="button" className={pay.go} onClick={() => show("pay", payable.reference)}><CreditCard aria-hidden />Review and pay</button></CardLead>;
    if (claimed) { const due = time(claimOf(claimed)!.responseDueAt); return <CardLead label="Left to answer the damage claim" big={due > now ? leftOf(due, now) : "Time is up"} says={[{ text: `${claimed.propertyTitle} asks for ${tsh(claimOf(claimed)!.requestedAmount)} from your deposit.`, warm: true }]}><button type="button" className={pay.go} onClick={() => openPaid(claimed)}>Read and answer</button></CardLead>; }
    if (confirm) return <CardLead label="Your event is over" big={confirm.propertyTitle} says={[{ text: "Confirm it finished, so your deposit can be settled.", warm: true }]}>{ask}<button type="button" className={pay.go} onClick={() => openPaid(confirm)}>Confirm it</button></CardLead>;
    if (next) { const away = dayOf(next.startsAt) - dayOf(now); return <CardLead label="Your next event" big={away > 1 ? `In ${away} days` : away === 1 ? "Tomorrow" : away === 0 ? "Today" : "On now"} says={[{ text: `${next.propertyTitle}, ${when(next.startsAt)}.` }]}>{ask}<button type="button" className={pay.go} onClick={() => openPaid(next)}>Open my event</button></CardLead>; }
    if (waiting) { const until = requestDeadline(waiting)?.at ?? 0; return <CardLead label="Left for the venue to answer" big={until > now ? leftOf(until, now) : "Any time now"} says={[{ text: `${waiting.propertyTitle || "Your venue"}, ${when(waiting.startsAt)}. Nothing is charged while you wait.` }]}>{browse}{ask}</CardLead>; }
    return <CardLead label="Your next event" big="What are you planning?" says={[{ text: "Ask a venue for your date. You pay only after the owner says yes." }]}>{browse}{ask}</CardLead>;
  };

  const sums = money ? [money.depositHeld && `${tsh(money.depositHeld)} held`, money.settlementPending && `${tsh(money.settlementPending)} coming back`, money.settled && `${tsh(money.settled)} sent back`].filter(Boolean) : [];
  const hasStops = !loading && !broken && (asks.length > 0 || paid.length > 0);
  return (
    <div className={shared.page}>
      <AccountCard title="My stays" says={<p>Venues you hire for a day.</p>} side={<BookingTypeNav current="events" />}>
        {loading ? <div className={pay.wait} role="status" aria-label="Loading your events"><i /><i /></div>
          : broken ? <PageProblem what="page" title="Your events did not open" cause={failed ?? undefined} onRetry={() => { window.dispatchEvent(new Event("event-hire-refresh")); return load(); }} compact />
            : lead()}
        {!loading && !broken && money && !money.enabled ? <p className={pay.stale}>New venue requests are not open yet. What you already have stays here.</p> : null}
        {asking && !loading && !broken ? <section className={`${pay.part} ${card.inside}`} aria-label="Ask for a date"><EventRequestForm open onCreated={async () => { window.dispatchEvent(new Event("event-hire-refresh")); }} /></section> : null}
        {hasStops ? (
          <MoneyLine label="Your events, step by step" open={at} onOpen={(key) => { setPicked(key); setRecord(null); setNote(null); }}
            stops={STOPS.map(({ key, label, Icon }): Stop<Key> => ({ key, label, Icon, amount: count(key), count: count(key), strong: key === "booked", held: key === "pay" ? Boolean(payable) : key === "over" && Boolean(claimed || confirm) }))} />
        ) : null}
        <section className={pay.part} hidden={!hasStops} aria-label="Events">
          <div className={pay.partTop}><h2>{STOPS.find(({ key }) => key === at)?.title ?? "Touch a stop to see its events"}</h2></div>
          {note ? <p className={note.bad ? pay.stale : card.good} role={note.bad ? "alert" : "status"}>{note.text}</p> : null}
          {here.length ? (
            <ul className={pay.rows}>
              {here.map((b) => <PaidRow key={b.reference} b={b} now={now} busy={busy === b.reference} record={record?.reference === b.reference ? record : null} onOpen={() => (record?.reference === b.reference ? setRecord(null) : void open(b.reference))} onAct={act} onReload={() => open(b.reference)} />)}
            </ul>
          ) : null}
          <div className={card.inside}><EventRequestDesk audience="customer" embedded requestRef={wanted} show={(row) => stopOf(row) === at} onRows={takeRequests} /></div>
        </section>
        {!loading && !broken && (paid.length || tab === "payments") ? <Fold Icon={Wallet} title="Deposits and refunds" note={sums.join(", ") || "Where your money comes back"} open={tab === "payments"}><div className={`${card.inside} ${work.workspace}`}><EventRefundAccount open /></div></Fold> : null}
      </AccountCard>
    </div>
  );
}

/** What a paid event is waiting for, in a few words. */
function standing(b: Booking, now: number): { text: string; warm?: boolean } {
  if (b.status === "PAYMENT_REVIEW") return { text: "NoLSAF is checking your payment" };
  if (b.status === "CANCELLED") return { text: "Cancelled" };
  if (claimOf(b)) return { text: `Answer the claim by ${when(claimOf(b)!.responseDueAt)}`, warm: true };
  if (b.cancellationRequestedAt) return { text: "NoLSAF is reviewing it" };
  if (toConfirm(b, now)) return { text: "Confirm the event finished", warm: true };
  return { text: b.status === "COMPLETED" ? "Finished" : time(b.endsAt) <= now ? "Waiting for the venue to confirm" : "Booked and paid" };
}

function PaidRow({ b, now, busy, record, onOpen, onAct, onReload }: {
  b: Booking; now: number; busy: boolean; record: Booking | null; onOpen: () => void; onAct: (action: string, more?: Record<string, unknown>) => Promise<void>; onReload: () => Promise<void>;
}) {
  const { text: words, warm } = standing(b, now), kind = EVENT_TYPES.find((one) => one.key === b.eventType)?.label ?? "Event";
  const refunds = b.transfers.filter((one) => one.kind.includes("REFUND"));
  return (
    <li className={pay.row}>
      <div className={pay.what}><b>{b.propertyTitle}</b><span>{kind} · {when(b.startsAt)} · {b.people} {b.people === 1 ? "guest" : "guests"}</span></div>
      <div className={pay.where}>
        <div className={pay.track} data-tone={warm ? "held" : b.status === "CANCELLED" ? "off" : "done"}><b>{words}</b></div>
        {refunds.length ? refunds.map((one) => <p key={one.reference}>{text(one.kind)} {tsh(one.amount)}: {text(one.status).toLowerCase()}</p>) : b.deposit > 0 ? <p>{tsh(b.deposit)} deposit: {text(b.depositStatus).replace(/^./, (c) => c.toLowerCase())}</p> : null}
      </div>
      <div className={pay.much}><b>{tsh(b.total)}</b><button type="button" className={card.act} aria-expanded={Boolean(record)} disabled={busy} onClick={onOpen}>{record ? "Close" : busy ? "Opening" : "Open"}<ChevronDown aria-hidden /></button></div>
      {record ? <div className={`${work.workspace} ${card.record}`} data-event-audience="customer"><BookingDetails key={record.reference} booking={record} audience="customer" base={BASE} busy={busy} onAction={onAct} onReload={onReload} /></div> : null}
    </li>
  );
}
