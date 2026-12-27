"use client";

// Bookings: who needs an admin comes first. A row opens in place and shows how
// the guest and the owner met at the door.

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import RelocationQueue from "./RelocationQueue";
import { Ban, BedDouble, Calendar, ChevronDown, ChevronLeft, ChevronRight, CircleAlert, CircleCheck, Clock, DoorOpen, Search, Wallet, X, type LucideIcon } from "lucide-react";
import DatePicker from "@/components/ui/DatePicker";
import PageProblem from "@/components/ui/PageProblem";
import Door, { Keys, type DoorPerson } from "@/components/bookings/Door";
import apiClient from "@/lib/apiClient";
import Pulse, { type Moment } from "@/components/bookings/Pulse";
import { useSocket } from "@/hooks/useSocket";
import { dayWords, doorInWords, type Door as DoorFacts } from "@/lib/bookingDoor";
import css from "./bookings.module.css";

type Row = {
  id: number; reference: string; status: string; checkIn: string; checkOut: string; totalAmount: number | string;
  guestName?: string | null; guestPhone?: string | null; attemptState?: string | null; door?: DoorFacts;
  property?: { title: string; city?: string | null; regionName?: string | null; owner?: DoorPerson | null } | null;
  user?: DoorPerson | null;
};
type Tab = "NEEDS" | "CHECKED_IN" | "CONFIRMED" | "CHECKED_OUT" | "DRAFT" | "CANCELED" | "ANY";
type Sort = "new" | "arrival" | "leaving";
const TABS: Array<[Tab, string]> = [["NEEDS", "Needs you"], ["CHECKED_IN", "In the room"], ["CONFIRMED", "Waiting"], ["CHECKED_OUT", "Left"], ["DRAFT", "Not paid"], ["CANCELED", "Cancelled"], ["ANY", "All"]];
const EMPTY: Record<Tab, string> = { NEEDS: "Nothing needs you now", CHECKED_IN: "Nobody is in a room now", CONFIRMED: "Nobody is waiting to arrive", CHECKED_OUT: "Nobody has left yet", DRAFT: "Everyone paid", CANCELED: "Nothing was cancelled", ANY: "No bookings yet" };
const SIZE = 15;
/** What matters first in each tab, until the admin picks an order. */
const usual = (tab: Tab): Sort => (tab === "CONFIRMED" ? "arrival" : tab === "CHECKED_IN" ? "leaving" : "new");
const countOf = (counts: Record<string, number>, tab: Tab) => { const n = (key: string) => Number(counts[key]) || 0; return tab === "CHECKED_IN" ? n("CHECKED_IN") + n("PENDING_CHECKIN") : tab === "ANY" ? ["CONFIRMED", "CHECKED_IN", "PENDING_CHECKIN", "CHECKED_OUT", "CANCELED", "DRAFT"].reduce((sum, key) => sum + n(key), 0) : n(tab); };
const iconOf = (row: Row): LucideIcon => (row.door?.need ? CircleAlert : row.status === "CHECKED_IN" ? BedDouble : row.status === "CHECKED_OUT" ? DoorOpen : row.status === "NEW" ? Wallet : row.status.startsWith("CANCEL") ? Ban : Clock);
const tsh = (value: number | string) => `TSh ${Math.round(Number(value) || 0).toLocaleString("en-US")}`;

function BookingRow({ row, open, onToggle }: { row: Row; open: boolean; onToggle: () => void }) {
  const Icon = iconOf(row), name = row.guestName || row.user?.name || "Guest not named", place = row.property?.title ?? "Property removed";
  const guest = { name: row.guestName || row.user?.name || null, phone: row.guestPhone || row.user?.phone || null, email: row.user?.email || null };
  const off = row.status === "NEW" || row.status.startsWith("CANCEL");
  return (
    <li data-open={open || undefined}>
      <button type="button" className={css.row} aria-expanded={open} onClick={onToggle}>
        <i className={css.icon} data-look={row.door?.need ? "need" : off ? "off" : undefined} aria-hidden><Icon /></i>
        <b className={css.guest}>{name}</b>
        <span className={css.place}>{place}</span>
        <span className={css.stay}>{dayWords(row.checkIn)} to {dayWords(row.checkOut)}</span>
        <span className={css.money}>{tsh(row.totalAmount)}</span>
        <b className={css.now} data-look={row.door?.need ? "need" : undefined}>{doorInWords(row)}</b>
        <span className={css.tries}><Keys door={row.door} /></span>
        <ChevronDown className={css.turn} aria-hidden />
      </button>
      {open ? (
        <div className={css.opened}>
          <Door stay={row} guest={guest} owner={row.property?.owner ?? { name: null, phone: null, email: null }} place={place} />
          <Link href={`/admin/bookings/${encodeURIComponent(row.reference)}`} className={css.full}>Full record<ChevronRight aria-hidden /></Link>
        </div>
      ) : null}
    </li>
  );
}

export default function AdminBookingsPage() {
  const [tab, setTab] = useState<Tab | null>(null);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [typed, setTyped] = useState("");
  const [q, setQ] = useState("");
  const [dates, setDates] = useState<string[]>([]);
  const [picking, setPicking] = useState(false);
  const [moment, setMoment] = useState<Moment | null>(null);
  const [beat, setBeat] = useState(0);
  const [chosen, setChosen] = useState<Sort | null>(null);
  const [page, setPage] = useState(1);
  const [data, setData] = useState<{ rows: Row[]; total: number } | null>(null);
  const [failed, setFailed] = useState<unknown>(null);
  const [busy, setBusy] = useState(true);
  const [open, setOpen] = useState<number | null>(null);
  const asked = useRef(0);
  const { socket } = useSocket("admin-bookings", { enabled: true, joinDriverRoom: false });
  const sort = chosen ?? (tab ? usual(tab) : "new");
  const [from, to] = [dates[0], dates[dates.length - 1]];

  const loadCounts = useCallback(async () => {
    try { const { data: got } = await apiClient.get("/api/admin/bookings/counts"); setCounts(got ?? {}); return (got ?? {}) as Record<string, number>; } catch { return null; }
  }, []);
  const load = useCallback(async () => {
    if (!tab) return;
    const mine = ++asked.current;
    setBusy(true);
    try {
      const { data: got } = await apiClient.get("/api/admin/bookings", { params: { status: tab, q: q || undefined, start: from, end: to, when: moment ?? undefined, sort, page, pageSize: SIZE, door: 1 } });
      if (mine !== asked.current) return;
      setData({ rows: got?.items ?? [], total: Number(got?.total) || 0 }); setFailed(null);
      // The last one on this page was settled: step back instead of showing an empty page.
      if (page > 1 && !got?.items?.length) setPage(page - 1);
    } catch (cause) { if (mine === asked.current) setFailed(cause); }
    finally { if (mine === asked.current) setBusy(false); }
  }, [tab, q, from, to, moment, sort, page]);

  // The address bar keeps the tab. Without one, the page opens on whoever needs help.
  useEffect(() => {
    const kept = new URLSearchParams(window.location.search).get("filter"), known = kept === "all" ? "ANY" : TABS.find(([key]) => key === kept)?.[0];
    if (known) setTab(known);
    void loadCounts().then((got) => { if (!known) setTab(got && countOf(got, "NEEDS") > 0 ? "NEEDS" : "ANY"); });
  }, [loadCounts]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => { const wait = setTimeout(() => { setQ(typed.trim()); setPage(1); }, 300); return () => clearTimeout(wait); }, [typed]);
  useEffect(() => {
    if (!socket) return;
    const refresh = () => { void load(); void loadCounts(); setBeat((n) => n + 1); }, events = ["admin:code:generated", "admin:code:voided", "booking.changed"];
    events.forEach((name) => socket.on(name, refresh));
    return () => events.forEach((name) => socket.off(name, refresh));
  }, [socket, load, loadCounts]);

  const go = (next: Tab) => {
    setTab(next); setPage(1); setOpen(null); setChosen(null); setMoment(null); setData(null);
    const url = new URL(window.location.href); url.searchParams.set("filter", next === "ANY" ? "all" : next); url.searchParams.delete("cols"); window.history.replaceState({}, "", url.toString());
  };
  const see = (next: Moment) => { if (moment === next) { go("ANY"); return; } go(next === "leaving" ? "CHECKED_IN" : "CONFIRMED"); setTyped(""); setQ(""); setDates([]); setMoment(next); };
  const pages = Math.max(1, Math.ceil((data?.total ?? 0) / SIZE)), narrowed = Boolean(q || from || moment);
  const clear = () => { setTyped(""); setQ(""); setDates([]); setMoment(null); setPage(1); };

  return (
    <div className={css.page}>
      <header className={css.head}>
        <h1>Bookings</h1>
        <Pulse chosen={moment} onChoose={see} beat={beat} />
        <Link href="/admin/payment-cases">Waiting for a code<ChevronRight aria-hidden /></Link>
      </header>

      <RelocationQueue />
      <section className={css.card} aria-label="Bookings">
        <div className={css.bar}>
        <div className={css.tabs} role="group" aria-label="Show">
          {TABS.map(([key, name]) => { const count = countOf(counts, key); return <button key={key} type="button" aria-pressed={tab === key} data-need={key === "NEEDS" && count ? "" : undefined} onClick={() => go(key)}>{name}<small>{count.toLocaleString("en-US")}</small></button>; })}
        </div>
        <div className={css.tools}>
        <label className={css.search}><Search aria-hidden /><input value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="Guest, place, phone or code" aria-label="Search bookings" />{typed ? <button type="button" aria-label="Clear search" onClick={() => setTyped("")}><X aria-hidden /></button> : null}</label>
        <span className={css.date} data-on={from ? "" : undefined}>
          <button type="button" onClick={() => setPicking(true)}><Calendar aria-hidden />{from ? (from === to ? dayWords(from) : `${dayWords(from)} to ${dayWords(to)}`) : "Any date"}</button>
          {from ? <button type="button" aria-label="Clear dates" onClick={() => { setDates([]); setPage(1); }}><X aria-hidden /></button> : null}
        </span>
        <select value={sort} aria-label="Order" onChange={(e) => { setChosen(e.target.value as Sort); setPage(1); }}><option value="new">Newest first</option><option value="arrival">Arriving first</option><option value="leaving">Leaving first</option></select>
        </div>
        </div>
        {failed && !data ? <PageProblem what="bookings" title="The bookings did not open" cause={failed} onRetry={load} compact />
          : !data ? <ul className={css.rows} aria-busy="true" aria-label="Loading bookings">{[0, 1, 2, 3, 4].map((n) => <li key={n} className={css.wait}><i /><span /><span /></li>)}</ul>
          : data.rows.length ? (
            <>
            <div className={css.names} aria-hidden><span className={css.first}>Guest</span><span>Place</span><span>Stay</span><span className={css.money}>Amount</span><span>Now</span><span>Code tries</span></div>
            <ul className={css.rows} aria-busy={busy} data-busy={busy || undefined}>
              {data.rows.map((row) => <BookingRow key={row.id} row={row} open={open === row.id} onToggle={() => setOpen(open === row.id ? null : row.id)} />)}
            </ul>
            </>
          ) : (
            <div className={css.empty}><CircleCheck aria-hidden /><b>{narrowed ? "No booking matches" : EMPTY[tab ?? "ANY"]}</b>{narrowed ? <button type="button" onClick={clear}>Clear the search</button> : tab === "NEEDS" ? <button type="button" onClick={() => go("ANY")}>See all bookings</button> : null}</div>
          )}
        {data && pages > 1 ? (
          <nav className={css.pager} aria-label="Pages">
            <span>{(page - 1) * SIZE + 1} to {Math.min(page * SIZE, data.total)} of {data.total.toLocaleString("en-US")}</span>
            <button type="button" aria-label="Previous page" disabled={page === 1} onClick={() => { setPage(page - 1); setOpen(null); }}><ChevronLeft aria-hidden /></button><b>{page} / {pages}</b><button type="button" aria-label="Next page" disabled={page >= pages} onClick={() => { setPage(page + 1); setOpen(null); }}><ChevronRight aria-hidden /></button>
          </nav>
        ) : null}
      </section>

      {picking ? (
        <div className={css.picker} role="dialog" aria-modal="true" aria-label="Choose dates" onKeyDown={(e) => { if (e.key === "Escape") setPicking(false); }}>
          <button type="button" aria-label="Close" onClick={() => setPicking(false)} />
          <div><DatePicker selected={dates.length > 1 ? dates : dates[0]} onSelectAction={(picked) => { setDates((Array.isArray(picked) ? [...picked].sort() : [picked]).filter(Boolean)); setPage(1); }} onCloseAction={() => setPicking(false)} allowPast showBookingCounts /></div>
        </div>
      ) : null}
    </div>
  );
}
