"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { AFRICA_NATIONALITY_OPTIONS } from "@nolsaf/shared";
import { BedDouble, ChevronLeft, ChevronRight, LayoutGrid, Loader2, Phone, Plus, Search, X } from "lucide-react";
import apiClient from "@/lib/apiClient";
import DatePicker from "@/components/ui/DatePicker";
import PageProblem from "@/components/ui/PageProblem";
import { dayParts, plural } from "./lineDays";
import { addDays, dayName, groupsOf, nightsBetween, nightsWords, SOURCES, sourceWords, stayLabel, takenOn, touch, typedMoney, type Board, type BoardRoom, type BoardStay, type Choice } from "./boardDays";
import { useRoomsLive } from "./useRoomsLive";
import shared from "./owner-stay.module.css";
import css from "./room-board.module.css";

type Form = { source: string; who: string; phone: string; country: string; paid: string; paidVia: string; note: string };
const EMPTY: Form = { source: "", who: "", phone: "", country: "", paid: "", paidVia: "", note: "" };
type Open = { room: string; stay: BoardStay };
const same = (a: BoardStay, b: BoardStay) => a === b || (a.show.id ? a.show.id === b.show.id : Boolean(a.show.bookingReference) && a.show.bookingReference === b.show.bookingReference);
const saidBy = (e: any) => { const d = e?.response?.data; return String(d?.message || (d?.error && !/^[A-Z_]+$/.test(d.error) ? d.error : "") || "That did not save. Check your connection and try again."); };

/** The owner's rooms: a line for each room, a square for each night. Touching free nights holds them. */
export default function RoomBoard({ home: asked }: { home?: string }) {
  const params = useSearchParams();
  const wantRoom = params?.get("roomName") ?? null;
  const [home, setHome] = useState<string | null>(asked ?? null);
  const [from, setFrom] = useState<string | null>(null);
  const [data, setData] = useState<Board | null>(null);
  const [problem, setProblem] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const [group, setGroup] = useState<string | null>(null);
  const [find, setFind] = useState("");
  const [choice, setChoice] = useState<Choice | null>(null);
  const [end, setEnd] = useState<string | null>(null);
  const [open, setOpen] = useState<Open | null>(null);
  const [change, setChange] = useState<{ start: string; end: string } | null>(null);
  const [sure, setSure] = useState(false);
  const [form, setForm] = useState<Form>(EMPTY);
  const [saving, setSaving] = useState(false);
  const [trouble, setTrouble] = useState<string | null>(null);
  const [done, setDone] = useState<{ id: number | null; room: string; words: string } | null>(null);
  const [picking, setPicking] = useState<"in" | "out" | null>(null);
  const turn = useRef(0), working = useRef(false), panel = useRef<HTMLDivElement>(null), arrived = useRef(false);

  const load = useCallback(async () => {
    const mine = ++turn.current;
    setBusy(true);
    try {
      const res = await apiClient.get<Board>("/api/owner/availability/board", { params: { ...(home ? { home } : {}), ...(from ? { from } : {}) } });
      if (mine !== turn.current) return;
      setData(res.data);
      setProblem(null);
    } catch (e) {
      if (mine === turn.current) setProblem(e);
    } finally {
      if (mine === turn.current) setBusy(false);
    }
  }, [home, from]);
  useEffect(() => { void load(); }, [load]);

  useRoomsLive(data?.home?.id, () => void load());

  const clear = useCallback(() => { setChoice(null); setEnd(null); setOpen(null); setChange(null); setSure(false); setTrouble(null); setDone(null); setForm(EMPTY); }, []);

  const rooms = useMemo(() => data?.home?.rooms ?? [], [data]);
  const groups = useMemo(() => groupsOf(rooms), [rooms]);
  const shown = groups.find((g) => g.key === group) ?? groups[0];

  // The floor plan sends the owner here for one room.
  useEffect(() => {
    if (arrived.current || !wantRoom || !rooms.length) return;
    arrived.current = true;
    const room = rooms.find((r) => r.planName.toLowerCase() === wantRoom.toLowerCase());
    if (!room) return;
    const night = Array.from({ length: data!.nights }, (_, n) => n).find((n) => !takenOn(room, n));
    setGroup(groups.find((g) => g.rooms.includes(room))?.key ?? null);
    if (night !== undefined) setChoice({ room: room.planName, first: night, last: null });
  }, [wantRoom, rooms, groups, data]);

  // Bring what just opened into view, without moving the page when it is already there.
  const opened = choice ? `${choice.room}${choice.last !== null}` : open ? `${open.room}${open.stay.from}${Boolean(change)}` : done ? "done" : "";
  useEffect(() => { if (opened) panel.current?.scrollIntoView({ block: "nearest", behavior: "smooth" }); }, [opened]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") { if (picking) setPicking(null); else if (!working.current) clear(); } };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [picking, clear]);

  if (!data) {
    return (
      <section className={shared.card} aria-label="Rooms and dates">
        {problem
          ? <div className={shared.trouble}><PageProblem compact what="home" title="Your rooms did not open" cause={problem} back={{ href: "/owner/properties/availability", label: "My rooms" }} onRetry={() => void load()} /></div>
          : <div className={css.wait} role="status" aria-label="Loading your rooms">{Array.from({ length: 6 }, (_, i) => <i key={i} />)}</div>}
      </section>
    );
  }
  if (!data.home) {
    return (
      <section className={shared.card} aria-label="Rooms and dates">
        <div className={css.none}><BedDouble aria-hidden /><b>No home is live yet</b><p className={shared.soft}>Your rooms appear here once a home is approved.</p><Link href="/owner/properties/add" className={shared.go}>Add a home</Link></div>
      </section>
    );
  }

  const { today, nights } = data, view = data.home, first = data.from;
  const at = (n: number) => addDays(first, n);
  const now = data.homes.find((h) => h.ref === view.ref) ?? { rooms: 1, free: 0, place: "" };
  const homes = find.trim() ? data.homes.filter((h) => `${h.title} ${h.place}`.toLowerCase().includes(find.trim().toLowerCase())) : data.homes;
  const span = change ?? (choice && choice.last !== null ? { start: at(choice.first), end: end ?? at(choice.last + 1) } : null);
  const count = span ? nightsBetween(span.start, span.end) : 0;
  const edit = (more: Partial<Form>) => { setForm((f) => ({ ...f, ...more })); setTrouble(null); };

  const goHome = (ref: string) => {
    if (ref === view.ref) return;
    clear(); setGroup(null); setHome(ref);
    window.history.replaceState(null, "", `/owner/properties/${encodeURIComponent(ref)}/availability`);
  };
  const move = (day: string) => { clear(); setFrom(day <= today ? null : day); };
  const press = (room: BoardRoom, night: number) => {
    const next = touch(choice, room, night);
    setOpen(null); setChange(null); setSure(false); setTrouble(null); setDone(null); setEnd(null);
    if (choice?.room !== next.room) setForm(EMPTY);
    setChoice(next);
  };
  const look = (room: BoardRoom, stay: BoardStay) => { const again = open && open.room === room.planName && same(open.stay, stay); clear(); if (!again) setOpen({ room: room.planName, stay }); };

  const run = async (job: () => Promise<void>) => {
    if (working.current) return;
    working.current = true; setSaving(true); setTrouble(null);
    try { await job(); } catch (e) { setTrouble(saidBy(e)); void load(); } finally { working.current = false; setSaving(false); }
  };
  const save = () => {
    if (!span) return;
    const paid = typedMoney(form.paid);
    if (!form.source) return setTrouble("Choose where the guest is from.");
    if (paid === undefined) return setTrouble("Write the amount in numbers only.");
    const rest = form.source === "NOT_FOR_SALE";
    const body = {
      startDate: span.start, endDate: span.end, source: form.source, notes: form.note.trim() || null,
      guestName: rest ? null : form.who.trim() || null, guestPhone: rest ? null : form.phone.trim() || null, nationality: rest ? null : form.country || null,
      amountPaid: rest ? null : paid, paidVia: rest ? null : form.paidVia || null, currency: open?.stay.show.currency || view.currency,
    };
    const where = change ? open!.room : choice!.room, name = change ? stayLabel(open!.stay) : rooms.find((r) => r.planName === where)?.name ?? where, words = `${name}, ${dayName(span.start, today)} to ${dayName(span.end, today)}`;
    void run(async () => {
      let made: number | null = null;
      if (change) await apiClient.put(`/api/owner/availability/blocks/${open!.stay.show.id}`, body);
      else {
        const res = await apiClient.post<{ block?: { id?: number } }>("/api/owner/availability/blocks", { propertyId: view.id, roomCode: rooms.find((r) => r.planName === where)?.holdCode ?? null, bedsBlocked: 1, ...body });
        made = res.data?.block?.id ?? null;
      }
      clear();
      setDone({ id: made, room: where, words: `${words} ${change ? "is saved" : "is held"}` });
      await load();
    });
  };
  const free = (block: number, words: string, where: string) => void run(async () => {
    await apiClient.delete(`/api/owner/availability/blocks/${block}`);
    clear(); setDone({ id: null, room: where, words }); await load();
  });
  const startChange = () => {
    const s = open!.stay.show;
    setForm({ source: s.source ?? "OTHER", who: s.who ?? "", phone: s.phone ?? "", country: s.country ?? "", paid: s.paid == null ? "" : String(s.paid), paidVia: s.paidVia ?? "", note: s.note ?? "" });
    setChange({ start: s.start!, end: s.end! }); setSure(false); setTrouble(null);
  };
  const setDay = (day: string) => {
    setTrouble(null); setPicking(null);
    if (!span) return;
    if (picking === "in") setChange((c) => (c ? { start: day, end: c.end > day ? c.end : addDays(day, 1) } : c));
    else if (change) setChange({ ...change, end: day });
    else setEnd(day);
  };

  const dayButton = (which: "in" | "out", day: string) =>
    which === "in" && !change
      ? <span>In {dayName(day, today)}</span>
      : <button type="button" className={css.day} onClick={() => setPicking(which)} aria-label={`${which === "in" ? "Arrival" : "Leaving"} day, ${dayName(day, today)}. Change it`}>{which === "in" ? "In" : "Out"} {dayName(day, today)}</button>;

  const formBody = span && (
    <div className={css.hold}>
      <div>
        <b>{change ? stayLabel(open!.stay) : rooms.find((r) => r.planName === choice!.room)?.name}, {nightsWords(count)}</b>
        <div className={css.span}><u /><u /></div>
        <div className={css.ends}>{dayButton("in", span.start)}{dayButton("out", span.end)}</div>
        <p className={shared.soft}>{change ? "Travellers see the new dates as soon as you save." : "These nights close on NoLSAF as soon as you hold them."}</p>
      </div>
      <form onSubmit={(e) => { e.preventDefault(); save(); }}>
        <p className={css.ask}>Where is the guest from?</p>
        <div className={css.chips} role="group" aria-label="Where the guest is from">
          {(SOURCES.some(([k]) => k === form.source) || !form.source ? SOURCES : [...SOURCES, [form.source, sourceWords(form.source)] as const]).map(([key, label]) => (
            <button key={key} type="button" aria-pressed={form.source === key} onClick={() => edit({ source: key })}>{label}</button>
          ))}
        </div>
        {form.source === "NOT_FOR_SALE"
          ? <input value={form.note} maxLength={300} onChange={(e) => edit({ note: e.target.value })} aria-label="Reason" placeholder="Why? Repairs, family, resting (optional)" />
          : <>
              <div className={css.pair}>
                <input value={form.who} maxLength={160} onChange={(e) => edit({ who: e.target.value })} aria-label="Guest name" placeholder="Guest name (optional)" autoComplete="off" />
                <input value={form.phone} maxLength={40} onChange={(e) => edit({ phone: e.target.value })} aria-label="Guest phone" placeholder="Phone (optional)" inputMode="tel" autoComplete="off" />
              </div>
              <details className={css.more} open={Boolean(change && (form.paid || form.country || form.note)) || undefined}>
                <summary>Add money, country or a note</summary>
                <div className={css.pair}>
                  <input value={form.paid} onChange={(e) => edit({ paid: e.target.value })} aria-label={`Amount paid, ${view.currency}`} placeholder={`Amount paid, ${view.currency}`} inputMode="decimal" autoComplete="off" />
                  <span className={css.chips} role="group" aria-label="Paid with">{[["CASH", "Cash"], ["MOBILE", "Mobile"]].map(([k, l]) => <button key={k} type="button" aria-pressed={form.paidVia === k} onClick={() => edit({ paidVia: form.paidVia === k ? "" : k })}>{l}</button>)}</span>
                </div>
                <div className={css.pair}>
                  <select value={form.country} onChange={(e) => edit({ country: e.target.value })} aria-label="Guest country">
                    <option value="">Country</option>
                    {form.country && !AFRICA_NATIONALITY_OPTIONS.some((o) => o.value === form.country) && <option value={form.country}>{form.country}</option>}
                    {AFRICA_NATIONALITY_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                  </select>
                  <input value={form.note} maxLength={300} onChange={(e) => edit({ note: e.target.value })} aria-label="Note" placeholder="Note for yourself" />
                </div>
              </details>
            </>}
        {trouble && <p className={css.bad} role="alert">{trouble}</p>}
        <div className={css.do}>
          <button type="button" className={css.plain} disabled={saving} onClick={() => (change ? (setChange(null), setTrouble(null)) : clear())}>Cancel</button>
          <button type="submit" className={shared.go} disabled={saving}>{saving && <Loader2 className={css.spin} aria-hidden />}{change ? "Save changes" : `Hold ${nightsWords(count)}`}</button>
        </div>
      </form>
    </div>
  );

  const details = open && !change && (() => {
    const { stay } = open, s = stay.show, n = stay.to - stay.from, type = rooms.find((r) => r.planName === open.room)?.type ?? "";
    const words = s.by === "nolsaf" ? (s.here ? "Staying now, booked on NoLSAF" : "Booked on NoLSAF")
      : s.by === "nrms" ? "Looked after in NRMS" : s.by === "calendar" ? "Comes from your connected calendar. Change it there and it changes here."
      : s.by === "group" ? "Rooms kept for a paid NoLSAF group" : s.by === "lease" ? "A monthly guest lives here. The dates follow the lease." : "Held by you";
    const link = s.by === "nolsaf" ? (s.here && s.bookingReference ? { href: `/owner/bookings/checked-in/${encodeURIComponent(s.bookingReference)}`, label: "Open stay" } : stay.from <= 0 && first === today ? { href: "/owner/bookings/validate", label: "Check in" } : { href: "/owner/bookings", label: "Open bookings" })
      : s.by === "nrms" ? { href: "/owner/nrms/reservations", label: "Open NRMS" } : s.by === "group" ? { href: "/owner/group-stays", label: "Open Group stays" } : s.by === "lease" ? { href: "/owner/long-stays", label: "Open Long stays" } : null;
    return (
      <div className={css.tell}>
        <div>
          <b>{stayLabel(stay)}</b>
          <p className={shared.soft}>{dayName(at(stay.from), today)} to {dayName(at(stay.to), today)}, {nightsWords(n)}. {words}</p>
          {s.by === "nolsaf" && !stay.roomSet && !s.here && <p className={shared.soft}>They booked a {type} room. You choose which one at the door.</p>}
          {(s.phone || s.paid != null || s.note || (s.rooms ?? 1) > 1) && <p className={css.extra}>
            {s.phone && <a href={`tel:${s.phone.replace(/[^+\d]/g, "")}`}><Phone aria-hidden />{s.phone}</a>}
            {s.paid != null && <span>Paid {s.currency ?? view.currency} {s.paid.toLocaleString("en-US")}</span>}
            {(s.rooms ?? 1) > 1 && <span>Covers {plural(s.rooms!, "room", "rooms")}</span>}
            {s.note && <span>{s.note}</span>}
          </p>}
          {trouble && <p className={css.bad} role="alert">{trouble}</p>}
        </div>
        <div className={css.do}>
          <button type="button" className={css.plain} onClick={clear}>Close</button>
          {link && <Link href={link.href} className={shared.ghost}>{link.label}</Link>}
          {s.by === "you" && s.id && <>
            <button type="button" className={shared.ghost} disabled={saving} onClick={startChange}>Change</button>
            <button type="button" className={sure ? css.yes : shared.ghost} disabled={saving} onClick={() => (sure ? free(s.id!, "These nights are open for travellers again", open.room) : setSure(true))}>{saving && <Loader2 className={css.spin} aria-hidden />}{sure ? "Yes, open them" : "Open these nights"}</button>
          </>}
        </div>
      </div>
    );
  })();

  const under = (room: string) => {
    const mine = choice?.room === room || open?.room === room || done?.room === room;
    if (!mine) return null;
    return (
      <div className={css.under} ref={panel} aria-live="polite">
        {formBody || details || (choice && choice.last === null
          ? <div className={css.tell}><div><b>{rooms.find((r) => r.planName === room)?.name} from {dayName(at(choice.first), today)}</b><p className={shared.soft}>Now touch the last night they sleep.</p></div>
              <div className={css.do}><button type="button" className={css.plain} onClick={clear}>Cancel</button><button type="button" className={shared.ghost} onClick={() => setChoice({ ...choice, last: choice.first })}>Only this night</button></div></div>
          : done && <div className={css.tell}><div><b>{done.words}.</b>{trouble && <p className={css.bad} role="alert">{trouble}</p>}</div>
              <div className={css.do}>{done.id && <button type="button" className={shared.ghost} disabled={saving} onClick={() => free(done.id!, "Undone. These nights are open again", done.room)}>Undo</button>}<button type="button" className={css.plain} onClick={clear}>Close</button></div></div>)}
      </div>
    );
  };

  const floors = rooms.some((r) => r.floor);
  // Long names ("3-bedroom apartment 1") are said once above their rooms, so each row only needs its number.
  const titled = rooms.length > 1 && rooms.some((r) => r.name.length > 11);
  const cells = Array.from({ length: nights }, (_, n) => n);
  return (
    <section className={`${shared.card} ${css.board}`} aria-label="Rooms and dates" aria-busy={busy}>
      <header className={shared.top}>
        <div>
          <h1>{now.rooms > 1 ? `${now.free} of ${now.rooms} rooms free tonight` : now.free ? "Your home is free tonight" : "Your home is taken tonight"}</h1>
          <p className={shared.soft}>{data.homes.length > 1 ? view.title : `${view.title}${now.place ? `, ${now.place}` : ""}`}. Touch free nights to hold them for a guest from elsewhere.</p>
        </div>
        <div className={css.move}>
          {first !== today && <button type="button" className={css.plain} onClick={() => move(today)}>Today</button>}
          <button type="button" aria-label="Earlier nights" disabled={first === today} onClick={() => move(addDays(first, -nights))}><ChevronLeft aria-hidden /></button>
          <span>{dayName(first, today).slice(4)} to {dayName(at(nights - 1), today).slice(4)}</span>
          <button type="button" aria-label="Later nights" onClick={() => move(addDays(first, nights))}><ChevronRight aria-hidden /></button>
          <Link href={`/owner/properties/${encodeURIComponent(view.ref)}/layout`} aria-label="Floor plan" title="Floor plan"><LayoutGrid aria-hidden /></Link>
        </div>
      </header>

      {data.homes.length > 1 && (
        <div className={css.homes}>
          {data.homes.length > 6 && <label className={shared.search}><Search aria-hidden /><input type="search" value={find} maxLength={60} onChange={(e) => setFind(e.target.value)} aria-label="Search your homes" placeholder="Find a home" /></label>}
          {homes.map((h) => (
            <button key={h.ref} type="button" aria-pressed={h.ref === view.ref} onClick={() => goHome(h.ref)} title={h.place || undefined}>
              <b>{h.title}</b><span>{h.rooms > 1 ? `${h.free} of ${h.rooms} free tonight` : h.free ? "Free tonight" : "Taken tonight"}</span>
              <i aria-hidden><i style={{ width: `${(h.free / Math.max(1, h.rooms)) * 100}%` }} /></i>
            </button>
          ))}
          {!homes.length && <p className={shared.soft}>No home with that name.</p>}
        </div>
      )}

      <div className={css.key}>
        <span><i data-is="booked" />On NoLSAF</span>{rooms.some((r) => r.stays.some((s) => s.show.by === "nrms")) && <span><i data-is="nrms" />In NRMS</span>}<span><i data-is="held" />Held by you</span><span><i />Free</span>
        {groups.length > 1 && <div className={css.tabs} role="group" aria-label="Rooms to show">{groups.map((g) => <button key={g.key} type="button" aria-pressed={g === shown} onClick={() => { clear(); setGroup(g.key); }}>{g.label}<small>{g.rooms.length}</small></button>)}</div>}
      </div>
      {Boolean(problem) && <p className={css.stale} role="alert">These rooms may be out of date. <button type="button" onClick={() => void load()}>Try again</button></p>}
      {view.waiting.length > 0 && <ul className={css.waiting}>{view.waiting.map((w, i) => <li key={i}><b>{stayLabel(w)}</b> {w.show.by === "you" || w.show.by === "calendar" ? "holds" : "needs"} {plural(w.rooms, "room", "rooms")} not named yet, {dayName(at(w.from), today)} to {dayName(at(w.to), today)}{w.show.by === "you" && w.show.id ? <button type="button" disabled={saving} onClick={() => { clear(); setOpen({ room: shown.rooms[0].planName, stay: { ...w, roomSet: false } }); }}>Open</button> : null}</li>)}</ul>}

      <div className={css.scroll}>
        <div className={css.days}>
          <span />
          {cells.map((n) => { const d = dayParts(first, n); return <span key={n} data-now={at(n) === today || undefined} data-new={d.date === 1 || undefined}>{d.date === 1 ? d.month : d.weekday}<b>{d.date}</b></span>; })}
        </div>
        {shown.rooms.map((room, i) => (
          <div key={room.planName} className={i > 0 && shown.rooms[i - 1].type !== room.type ? css.next : undefined}>
            {titled && shown.rooms[i - 1]?.type !== room.type && <div className={css.type}><h2>{room.type}<small>{shown.rooms.filter((r) => r.type === room.type).length}</small></h2></div>}
            <div className={css.row}>
              <span className={css.name} title={room.name}>{titled && room.name.startsWith(`${room.type} `) ? `No. ${room.name.slice(room.type.length + 1)}` : room.name}{floors && <small>{room.floor ? `Floor ${room.floor}` : "Ground"}</small>}</span>
              {cells.map((n) => {
                const on = choice?.room === room.planName && n >= choice.first && n <= (choice.last ?? choice.first);
                const taken = takenOn(room, n);
                return <button key={n} type="button" className={css.night} style={{ gridColumn: n + 2 }} data-on={on ? (choice!.last === null ? "one" : n === choice!.first ? (n === choice!.last ? "one" : "first") : n === choice!.last ? "last" : "mid") : undefined} disabled={taken || saving} aria-hidden={taken || undefined} aria-pressed={on} onClick={() => press(room, n)} aria-label={`${room.name}, night of ${dayName(at(n), today)}, free`}>{!taken && <span>{!on && <Plus size={16} aria-hidden />}</span>}</button>;
              })}
              {choice?.room === room.planName && choice.first < nights && <span className={css.count} style={{ gridColumn: `${choice.first + 2} / ${Math.min(choice.last ?? choice.first, nights - 1) + 3}` }} aria-hidden>{nightsWords(count)}</span>}
              {room.stays.map((s, i) => {
                const a = Math.max(0, s.from), b = Math.min(nights, s.to);
                return <button key={i} type="button" className={css.stay} data-is={s.kind} data-by={s.show.by} data-cut={`${s.from < 0 ? "l" : ""}${s.to > nights ? "r" : ""}`} data-open={(open?.room === room.planName && same(open.stay, s)) || undefined} style={{ gridColumn: `${a + 2} / ${b + 2}` }} onClick={() => look(room, s)} aria-label={`${room.name}, ${stayLabel(s)}, ${dayName(at(s.from), today)} to ${dayName(at(s.to), today)}`}>{stayLabel(s)}</button>;
              })}
            </div>
            {under(room.planName)}
          </div>
        ))}
      </div>

      {picking && span && createPortal(
        <div className={css.cover} onClick={() => setPicking(null)}>
          <div role="dialog" aria-modal="true" aria-label={picking === "in" ? "Arrival day" : "Leaving day"} onClick={(e) => e.stopPropagation()}>
            <button type="button" onClick={() => setPicking(null)} aria-label="Close"><X aria-hidden /></button>
            <DatePicker selected={picking === "in" ? span.start : span.end} allowRange={false} minDate={picking === "in" ? today : addDays(span.start < today ? today : span.start, 1)} onSelectAction={(d) => { const day = Array.isArray(d) ? d[0] : d; if (day) setDay(day); }} onCloseAction={() => setPicking(null)} />
          </div>
        </div>, document.body)}
    </section>
  );
}
