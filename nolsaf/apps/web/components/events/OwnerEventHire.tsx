"use client";

import { Suspense, useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ArrowRight, Building2, CalendarCheck2, CalendarDays, ChevronDown, FileText, Inbox, LayoutDashboard, ListChecks, LockKeyhole, PartyPopper, RefreshCw, ShieldCheck, Wallet } from "lucide-react";
import apiClient from "@/lib/apiClient";
import { resolveOwnerPropertyRef } from "@/lib/ownerPropertyRefs";
import { Lead } from "@/components/account-security/parts";
import MoneyLine from "@/components/owner-payouts/MoneyLine";
import pay from "@/components/owner-payouts/owner-payouts.module.css";
import PageProblem from "@/components/ui/PageProblem";
import ApprovedEventVenues, { type EventVenue } from "./ApprovedEventVenues";
import EventRequestDesk from "./EventRequestDesk";
import type { Booking } from "./EventHireWorkspace";
import { tsh } from "./eventHireTypes";
import OwnerEventCalendar from "./OwnerEventCalendar";
import { OwnerBookingBody, OwnerBookingRow, problemOf } from "./OwnerBooking";
import { briefOf, slotOf } from "./OwnerRequest";
import { BOOKING_STOPS, bookingStanding, bookingStop, depositSays, moneyStop, type BookingStop, type MoneyStop } from "./ownerEvents";
import css from "./hired-events.module.css";

const TABS = [
  { key: "overview", label: "Overview", Icon: LayoutDashboard }, { key: "requests", label: "Requests", Icon: ListChecks }, { key: "bookings", label: "Bookings", Icon: FileText },
  { key: "calendar", label: "Calendar", Icon: CalendarDays }, { key: "payments", label: "Payments & deposits", Icon: Wallet }, { key: "venues", label: "Venues", Icon: Building2 },
] as const;
type Tab = (typeof TABS)[number]["key"];
type Summary = { enabled: boolean; paymentsEnabled: boolean; statuses: Record<string, number>; pendingRequests: number; earningsHeld?: number; depositHeld: number; settlementPending: number; settled: number };
const BASE = "/api/owner/event-hire", BOOKING = /^ebk_[A-Za-z0-9_-]{32}$/;
const MONEY: { key: MoneyStop; label: string; title: string; Icon: typeof Wallet }[] = [
  { key: "held", label: "Held for now", title: "Paid by clients, held until the event is done", Icon: PartyPopper },
  { key: "checking", label: "Checked and sent", title: "NoLSAF is checking and sending these", Icon: ShieldCheck },
  { key: "paid", label: "Paid to you", title: "Paid to you", Icon: Wallet },
];

export default function OwnerEventHire() {
  return <Suspense fallback={<div className={pay.card}><Waiting /></div>}><Pages /></Suspense>;
}
const Waiting = () => <div className={pay.wait} role="status" aria-label="Loading your events"><i /><i /><i /></div>;

function Pages() {
  const params = useSearchParams(), tab: Tab = TABS.find(({ key }) => key === params.get("tab"))?.key ?? "overview", venue = params.get("venue") || "", linked = params.get("eventBooking");
  const [summary, setSummary] = useState<Summary | null>(null), [bookings, setBookings] = useState<Booking[]>([]), [upcoming, setUpcoming] = useState<Booking[]>([]), [more, setMore] = useState(false), [page, setPage] = useState(1);
  const [venues, setVenues] = useState<EventVenue[]>([]), [moreVenues, setMoreVenues] = useState(false), [venuesWait, setVenuesWait] = useState(true), [venuesProblem, setVenuesProblem] = useState<unknown>(null);
  const [loading, setLoading] = useState(true), [problem, setProblem] = useState<unknown>(null), [error, setError] = useState(""), [notice, setNotice] = useState("");
  const [selected, setSelected] = useState<Booking | null>(null), [busy, setBusy] = useState(""), [propertyId, setPropertyId] = useState<number>();
  const [stop, setStop] = useState<BookingStop | "all" | null>(null), [money, setMoney] = useState<MoneyStop | null>(null), [now, setNow] = useState(() => Date.now());
  const tabRow = useRef<HTMLElement>(null), asked = useRef(0), opened = useRef(0);

  useEffect(() => { const tick = window.setInterval(() => setNow(Date.now()), 60_000); return () => window.clearInterval(tick); }, []);
  // On a phone the row is wider than the screen, so the open page is brought into view.
  useEffect(() => {
    const row = tabRow.current, at = row?.querySelector<HTMLElement>("[aria-current]");
    if (row && at) row.scrollLeft = at.offsetLeft - row.offsetLeft - (row.clientWidth - at.offsetWidth) / 2;
  }, [tab]);

  const load = useCallback(async () => {
    const mine = ++asked.current, only = venue ? { venue } : {};
    setLoading(true); setProblem(null);
    try {
      const [a, b, c] = await Promise.all([apiClient.get(`${BASE}/workspace`, { params: only }), apiClient.get(`${BASE}/bookings`, { params: { page: 1, ...only } }), apiClient.get(`${BASE}/bookings`, { params: { upcoming: "true", ...only } })]);
      if (mine !== asked.current) return;
      setSummary(a.data); setBookings(b.data.bookings); setMore(b.data.hasMore); setPage(1); setUpcoming(c.data.bookings); setNow(Date.now());
    } catch (cause) { if (mine === asked.current) setProblem(cause || new Error("failed")); } finally { if (mine === asked.current) setLoading(false); }
  }, [venue]);
  const loadVenues = useCallback(async () => {
    setVenuesWait(true); setVenuesProblem(null);
    try { const { data } = await apiClient.get(`${BASE}/approved`); setVenues(data.items); setMoreVenues(Boolean(data.hasMore)); } catch (cause) { setVenuesProblem(cause || new Error("failed")); } finally { setVenuesWait(false); }
  }, []);
  useEffect(() => { setSummary(null); setBookings([]); setUpcoming([]); void load(); }, [load]);
  useEffect(() => { void loadVenues(); }, [loadVenues]);
  useEffect(() => { const again = () => { void load(); void loadVenues(); }; window.addEventListener("event-hire-refresh", again); return () => window.removeEventListener("event-hire-refresh", again); }, [load, loadVenues]);
  useEffect(() => {
    let active = true;
    setPropertyId(undefined);
    if (venue) void resolveOwnerPropertyRef(venue).then((id) => { if (active && id) setPropertyId(id); });
    return () => { active = false; };
  }, [venue]);

  const open = useCallback(async (ref: string) => {
    const mine = ++opened.current;
    setBusy(ref); setError("");
    try { const { data } = await apiClient.get(`${BASE}/bookings/${encodeURIComponent(ref)}`); if (mine === opened.current) setSelected(data); }
    catch (cause) { if (mine === opened.current) setError(problemOf(cause)); } finally { if (mine === opened.current) setBusy(""); }
  }, []);
  useEffect(() => { if (linked && BOOKING.test(linked)) { setStop("all"); void open(linked); } }, [linked, open]);

  // Next keeps useSearchParams in step with native history on the same page.
  const go = (next: Tab, extra: Record<string, string> = {}, at = venue) => {
    const search = `?${new URLSearchParams({ tab: next, ...(at ? { venue: at } : {}), ...extra })}`;
    if (search === window.location.search) return;
    opened.current++; setSelected(null); setBusy(""); setError(""); setNotice("");
    window.history.pushState(null, "", search);
  };
  const close = () => { opened.current++; setSelected(null); setBusy(""); setError(""); setNotice(""); };
  const reload = async () => { if (selected) await open(selected.reference); await load(); };
  const act = async (action: "COMPLETE" | "REQUEST_CANCEL", note?: string) => {
    if (!selected || busy) return false;
    setBusy(selected.reference); setError(""); setNotice("");
    try {
      await apiClient.post(`${BASE}/bookings/${selected.reference}/act`, { version: selected.version, action, ...(note ? { note } : {}) });
      setNotice(action === "COMPLETE" ? "Thank you. Your payout is prepared once the client confirms and the 48 hours pass." : "Sent. NoLSAF will review this booking, and your money waits until then.");
      setStop("all");
      await reload();
      return true;
    } catch (cause) { setError(problemOf(cause)); return false; } finally { setBusy(""); }
  };
  const loadMore = async () => {
    const mine = asked.current;
    setBusy("more"); setError("");
    try {
      const { data } = await apiClient.get(`${BASE}/bookings`, { params: { page: page + 1, ...(venue ? { venue } : {}) } });
      if (mine !== asked.current) return;
      setBookings((all) => [...all, ...data.bookings.filter((b: Booking) => !all.some((old) => old.reference === b.reference))]); setPage(page + 1); setMore(data.hasMore);
    } catch (cause) { setError(problemOf(cause)); } finally { setBusy(""); }
  };

  const said = (error || notice) ? <p className={css.said2} data-bad={error ? "" : undefined} role={error ? "alert" : "status"}>{error || notice}</p> : null;
  const row = (b: Booking, extra?: { state?: ReactNode; under?: string }) => {
    const isOpen = selected?.reference === b.reference, seen = isOpen ? selected : b;
    return <OwnerBookingRow key={b.reference} row={seen} now={now} open={isOpen} opening={!isOpen && busy === b.reference} busy={Boolean(busy)} onToggle={() => (isOpen ? close() : void open(b.reference))} {...extra}>
      {isOpen && <>{said}<OwnerBookingBody booking={selected} base={BASE} now={now} busy={Boolean(busy)} onAct={act} onReload={reload} /></>}
    </OwnerBookingRow>;
  };
  const olderButton = more && <button type="button" className={pay.more} disabled={Boolean(busy)} onClick={() => void loadMore()}>{busy === "more" ? "Loading" : "Show older bookings"}</button>;
  const asc = (a: Booking, b: Booking) => Date.parse(a.startsAt) - Date.parse(b.startsAt);

  const overview = () => {
    const next = upcoming[0], due = bookings.filter((b) => bookingStop(b, now) === "confirm"), booked = summary?.statuses.CONFIRMED ?? 0;
    return <>
      {due.length ? <Lead warm label={due.length > 1 ? `${due.length} events wait for your yes` : "Waiting for your yes"} big="Did it take place?" says={`${due[0].propertyTitle}, ${slotOf(due[0])}. ${briefOf(due[0])}.`}><button type="button" className={pay.go} onClick={() => go("bookings", { eventBooking: due[0].reference })}>Confirm it<ArrowRight aria-hidden /></button></Lead>
        : next ? <Lead label="Your next event" big={bookingStanding(next, now)} says={`${next.propertyTitle}, ${slotOf(next)}. ${briefOf(next)}.`}><button type="button" className={pay.go} onClick={() => go("bookings", { eventBooking: next.reference })}>Open it<ArrowRight aria-hidden /></button></Lead>
          : <Lead label="Your next event" big="None yet" says="When a client books and pays, the day shows here."><button type="button" className={pay.ghost} onClick={() => go("calendar")}><CalendarDays aria-hidden />Open the calendar</button></Lead>}
      <MoneyLine label="From a request to your money" open={null} onOpen={(key) => { if (key) go(key === "requests" ? "requests" : key === "booked" ? "bookings" : "payments"); }} stops={[
        { key: "requests", label: "Open requests", Icon: Inbox, amount: summary?.pendingRequests ?? 0, count: summary?.pendingRequests ?? 0, held: true },
        { key: "booked", label: "Booked events", Icon: CalendarCheck2, amount: booked, count: booked, strong: true },
        { key: "wait", label: "TSh on its way", Icon: ShieldCheck, amount: (summary?.earningsHeld ?? 0) + (summary?.settlementPending ?? 0), count: (summary?.earningsHeld ?? 0) + (summary?.settlementPending ?? 0), tone: "moving" },
        { key: "paid", label: "TSh paid to you", Icon: Wallet, amount: summary?.settled ?? 0, count: summary?.settled ?? 0 },
      ]} />
      {upcoming.length > 1 && <section className={pay.part} aria-label="Coming up"><div className={pay.partTop}><h2>After that</h2><button type="button" className={css.link} onClick={() => go("bookings")}>All bookings<ArrowRight aria-hidden /></button></div><ul className={css.list}>{upcoming.slice(1).map((b) => row(b))}</ul></section>}
    </>;
  };

  const booked = () => {
    const at = (key: BookingStop) => bookings.filter((b) => bookingStop(b, now) === key), first = BOOKING_STOPS.find(({ key }) => key === "confirm" && at(key).length)?.key ?? BOOKING_STOPS.find(({ key }) => at(key).length)?.key;
    const here = stop === "all" ? null : stop && at(stop).length ? stop : first ?? null, shown = here ? at(here) : bookings;
    return <>
      {bookings.length > 0 && <div className={css.first}><MoneyLine label="Your bookings, step by step" open={here} onOpen={(key) => { setStop(key ?? "all"); close(); }}
        stops={BOOKING_STOPS.map(({ key, label, Icon }) => ({ key, label, Icon, amount: at(key).length, count: at(key).length, held: key === "confirm", strong: key === "paid", tone: key === "checks" ? "moving" as const : key === "closed" ? "idle" as const : undefined }))} /></div>}
      <section className={bookings.length ? pay.part : undefined} aria-label="Bookings">
        {bookings.length > 0 && <div className={pay.partTop}><h2>{here ? BOOKING_STOPS.find(({ key }) => key === here)!.title : "Every booking"}</h2>{more && <span>The latest {bookings.length}</span>}</div>}
        {!selected && said}
        <ul className={css.list}>{selected && !shown.some((b) => b.reference === selected.reference) && row(selected)}{(here === "coming" ? [...shown].sort(asc) : shown).map((b) => row(b))}</ul>
        {!bookings.length && !selected && <p className={pay.none}>No bookings yet. A request becomes a booking once you say yes and the client pays.</p>}
        {olderButton}
      </section>
    </>;
  };

  const payments = () => {
    const at = (key: MoneyStop) => bookings.filter((b) => moneyStop(b) === key), sums: Record<MoneyStop, number> = { held: summary?.earningsHeld ?? 0, checking: summary?.settlementPending ?? 0, paid: summary?.settled ?? 0 };
    const here = money && at(money).length ? money : null, shown = here ? at(here) : bookings.filter((b) => moneyStop(b)), coming = sums.held + sums.checking;
    return <>
      <Lead label={coming ? "Coming to you" : "Paid to you"} big={tsh(coming || sums.paid)} says={summary?.depositHeld ? `NoLSAF also holds ${tsh(summary.depositHeld)} of clients' deposits. It goes back to them unless there is damage.` : "Your share of each event, after the NoLSAF fee."}><Link className={pay.ghost} href="/owner/payouts/account"><Wallet aria-hidden />Where I am paid</Link></Lead>
      <MoneyLine label="Your event money, in TSh" open={here} onOpen={(key) => { setMoney(key); close(); }} stops={MONEY.map(({ key, label, Icon }) => ({ key, label, Icon, amount: sums[key], count: Math.max(sums[key], at(key).length), strong: key === "paid", tone: key === "checking" ? "moving" as const : undefined }))} />
      <section className={pay.part} aria-label="Money by event">
        <div className={pay.partTop}><h2>{here ? MONEY.find(({ key }) => key === here)!.title : "Money by event"}</h2></div>
        {!selected && said}
        <ul className={css.list}>{shown.map((b) => {
          const key = moneyStop(b)!, step = MONEY.findIndex((one) => one.key === key), at = bookingStop(b, now);
          // Once the event is over, "held" is no longer the news: what it waits for is.
          const text = key === "paid" ? "Paid to you" : at === "coming" ? "Held until the event" : bookingStanding(b, now);
          return row(b, { under: b.deposit ? `${depositSays(b)}, ${tsh(b.deposit)}` : "No deposit", state: <span className={pay.track} data-tone={key === "paid" ? "done" : at === "confirm" ? "held" : at === "checks" ? "moving" : undefined}><i className={pay.dots} aria-hidden>{MONEY.map((one, i) => <i key={one.key} data-done={i < step || key === "paid" || undefined} data-now={(i === step && key !== "paid") || undefined} />)}</i><b>{text}</b></span> });
        })}</ul>
        {!shown.length && <p className={pay.none}>No event has been paid for yet.</p>}
        {olderButton}
      </section>
    </>;
  };

  const needsSummary = tab === "overview" || tab === "bookings" || tab === "payments";
  return (
    <div className={pay.card}>
      <header className={pay.top}>
        <div className={css.head}>
          <div><h1>Hired events</h1><p>Clients ask for a day, you say yes, NoLSAF collects the money.</p></div>
          <div className={css.tools}>
            {venues.length > 0 && tab !== "venues" && <label className={css.pick}><Building2 aria-hidden /><select aria-label="Show one venue" value={venue} onChange={(e) => go(tab, {}, e.target.value)}><option value="">All event venues</option>{venues.map((v) => <option key={v.ref} value={v.ref}>{v.title}</option>)}</select><ChevronDown aria-hidden /></label>}
            <button type="button" className={css.again} onClick={() => window.dispatchEvent(new Event("event-hire-refresh"))} disabled={loading || Boolean(busy)} aria-label="Refresh hired events" title="Refresh"><RefreshCw className={loading ? pay.spin : undefined} aria-hidden /></button>
          </div>
        </div>
        <nav ref={tabRow} className={css.tabs} aria-label="Hired events pages">{TABS.map(({ key, label, Icon }) => <button key={key} type="button" aria-current={tab === key ? "page" : undefined} onClick={() => go(key)}><Icon aria-hidden />{label}{key === "requests" && Boolean(summary?.pendingRequests) && <small title="Open requests">{summary?.pendingRequests}</small>}</button>)}</nav>
      </header>
      {summary && !summary.enabled && <p className={pay.stale}>New event requests are not open yet. You can still see your venues and past events.</p>}
      {needsSummary && problem && summary ? <p className={pay.stale} role="alert">This may be out of date.<button type="button" onClick={() => void load()}>Try again</button></p> : null}
      {needsSummary && !summary ? (loading ? <Waiting /> : <PageProblem what="page" title="Your hired events did not open" cause={problem} onRetry={load} compact />)
        : tab === "overview" ? overview() : tab === "bookings" ? booked() : tab === "payments" ? payments()
          : tab === "requests" ? <EventRequestDesk audience="owner" propertyId={propertyId} embedded paymentsEnabled={Boolean(summary?.paymentsEnabled)} requestRef={params.get("ref") ?? undefined} />
            : tab === "calendar" ? <OwnerEventCalendar key={venue} base={BASE} venue={venue} venues={venues} onBooking={(ref) => go("bookings", { eventBooking: ref })} onRequest={(ref) => go("requests", { ref })} />
              : <ApprovedEventVenues items={venues} loading={venuesWait} hasMore={moreVenues} problem={venuesProblem} onRetry={loadVenues} onManage={(ref) => go("overview", {}, ref)} />}
      <p className={css.foot}>All times are East Africa Time (EAT).{venue && tab !== "venues" ? <Link className={css.link} href={`/owner/properties/${encodeURIComponent(venue)}/events`}><LockKeyhole aria-hidden />Rules and prices of this venue</Link> : null}</p>
    </div>
  );
}
