"use client";

import { useCallback, useEffect, useMemo, useState, type CSSProperties } from "react";
import Link from "next/link";
import { ChevronLeft, ChevronRight, KeyRound, Phone, Search } from "lucide-react";
import apiClient from "@/lib/apiClient";
import PageProblem from "@/components/ui/PageProblem";
import { checkoutHref, detailsHref, initialsOf, LEAVE_DAYS, leaveStop, pageList, place, shortDay, type OwnerBooking } from "@/components/owner/bookingRow";
import { easyName, plural, tzs } from "@/components/owner/lineDays";
import { StayWire } from "@/components/owner/StayPath";
import css from "@/components/owner/owner-stay.module.css";
import list from "@/components/owner/owner-bookings.module.css";

const DAY = 86_400_000;
const PAGE = 12;
/** Late in the evening the check-out page also lists who leaves in the next hours. */
const CHECKOUT_OPENS = 7 * 3_600_000;

type Answer = {
  bookingReference: string;
  guestName: string | null;
  guestPhone: string | null;
  roomCode: string | null;
  roomType: string | null;
  checkIn: string;
  checkOut: string;
  createdAt: string;
  validatedAt: string | null;
  ownerBaseAmount: number | null;
  property: { title: string } | null;
};
type Stop = ReturnType<typeof leaveStop>;
type Guest = OwnerBooking & { phone: string | null; stop: Stop };

export default function GuestsInHousePage() {
  const [found, setFound] = useState<Answer[] | null>(null);
  const [expected, setExpected] = useState(0);
  const [problem, setProblem] = useState<unknown>(null);
  const [now, setNow] = useState(() => Date.now());
  const [stop, setStop] = useState<Stop | null>(null);
  const [typed, setTyped] = useState("");
  const [page, setPage] = useState(1);

  const load = useCallback(async (quiet = false) => {
    if (!quiet) setProblem(null);
    try {
      const { data } = await apiClient.get<Answer[]>("/api/owner/bookings/checked-in");
      setFound(data);
      setNow(Date.now());
      setProblem(null);
      // An empty house looks at the door: who should come today?
      if (!data.length) {
        const day = await apiClient.get<{ today: { arriving: number; missed: number } }>("/api/owner/bookings/list", { params: { stage: "waiting" } }).catch(() => null);
        setExpected(day ? day.data.today.arriving + day.data.today.missed : 0);
      }
    } catch (err) {
      // A quiet refresh that fails leaves the guests as they were.
      if (!quiet) setProblem(err ?? true);
    }
  }, []);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    const back = () => { if (document.visibilityState === "visible") void load(true); };
    document.addEventListener("visibilitychange", back);
    return () => document.removeEventListener("visibilitychange", back);
  }, [load]);

  const guests = useMemo<Guest[]>(() => (found ?? []).map((b) => {
    const at = leaveStop(b.checkOut, now);
    return {
      bookingReference: b.bookingReference, group: at === "late" || at === 0 ? "leaving" as const : "staying" as const,
      guestName: b.guestName, home: b.property?.title ?? null, room: b.roomCode ?? b.roomType, rooms: 1,
      checkIn: b.checkIn, checkOut: b.checkOut, share: Number(b.ownerBaseAmount ?? 0), bookedAt: b.createdAt,
      paid: true, paidAt: null, codeAt: b.validatedAt, payout: { state: "none" as const, at: null },
      phone: b.guestPhone, stop: at,
    };
  }).sort((a, b) => Date.parse(a.checkOut) - Date.parse(b.checkOut)), [found, now]);

  const late = guests.some((g) => g.stop === "late");
  const stops: { key: Stop; label: string }[] = [
    ...(late ? [{ key: "late" as const, label: "Late" }] : []),
    ...Array.from({ length: LEAVE_DAYS }, (_, i) => ({ key: i, label: i === 0 ? "Today" : shortDay(new Date(now + i * DAY).toISOString(), now).replace(/ \w+$/, "") })),
    { key: "later", label: "Later" },
  ];
  const q = typed.trim().toLowerCase();
  const shown = guests.filter((g) => (stop === null || g.stop === stop) && (!q || `${g.guestName ?? ""} ${g.home ?? ""} ${g.room ?? ""}`.toLowerCase().includes(q)));
  const pages = Math.max(1, Math.ceil(shown.length / PAGE));
  const at = Math.min(page, pages);
  const homes = new Set(guests.map((g) => g.home)).size;
  const choose = (next: Stop | null) => { setStop((old) => (old === next ? null : next)); setPage(1); };

  return (
    <div className="w-full pb-6">
      <section className={css.card} aria-label="Guests in the house">
        <header className={css.top}>
          <div>
            <h1>Guests in the house</h1>
            <p className={css.soft}>
              {!found ? "Everyone who is checked in and has not left yet."
                : guests.length ? `${plural(guests.length, "stay", "stays")} in ${plural(homes, "home", "homes")}, your share ${tzs(guests.reduce((sum, g) => sum + g.share, 0))}. See the day each one leaves.`
                : "Everyone who is checked in and has not left yet."}
            </p>
          </div>
          <Link href="/owner/bookings/validate" className={css.go}><KeyRound aria-hidden /> Check in a guest</Link>
        </header>

        {problem ? (
          <div className={css.trouble}><PageProblem compact what="guests" title="Your guests did not open" cause={problem} onRetry={() => void load()} /></div>
        ) : !found ? (
          <div className={css.wait} role="status" aria-label="Loading your guests"><i /><i /><i /></div>
        ) : guests.length === 0 ? (
          <div className={css.empty}>
            <EmptyRoom />
            <b>{expected ? `${plural(expected, "guest is", "guests are")} expected now` : "The house is quiet"}</b>
            <p className={css.soft}>{expected ? "Check the booking code at the door and they appear here." : "Guests appear here once you check their booking code."}</p>
            <div className={css.buttons}><Link href="/owner/bookings?tab=waiting" className={css.ghost}>See who is coming</Link></div>
          </div>
        ) : (
          <>
            <div className={css.leave} style={{ "--stops": stops.length } as CSSProperties} role="group" aria-label="Show guests by the day they leave">
              {stops.map((s) => {
                const here = guests.filter((g) => g.stop === s.key);
                return (
                  <button key={s.key} type="button" className={s.key === "late" ? css.late : undefined} data-some={here.length > 0 || undefined} disabled={!here.length} aria-pressed={stop === s.key} onClick={() => choose(s.key)}>
                    <span className={css.faces} aria-hidden>
                      {here.slice(0, here.length > 2 ? 1 : 2).map((g) => <i key={g.bookingReference}>{initialsOf(g.guestName)}</i>)}
                      {here.length > 2 && <i>+{here.length - 1}</i>}
                    </span>
                    <span className={css.dot} aria-hidden />
                    <b>{s.label}</b>
                    <span>{here.length ? plural(here.length, "stay", "stays") : "none"}</span>
                  </button>
                );
              })}
            </div>

            <div className={css.show}>
              <span role="status">
                {stop === null && !q ? "Leaving soonest first" : plural(shown.length, "stay", "stays")}
                {(stop !== null || q) && <> <button type="button" onClick={() => { setStop(null); setTyped(""); setPage(1); }}>Show all</button></>}
              </span>
              {guests.length > 6 && (
                <label className={css.search}><Search aria-hidden /><input type="search" value={typed} maxLength={80} onChange={(e) => { setTyped(e.target.value); setPage(1); }} aria-label="Search guests" placeholder="Guest, home or room" /></label>
              )}
            </div>

            {shown.slice((at - 1) * PAGE, at * PAGE).map((g) => {
              const ready = g.stop === "late" || g.stop === 0 || Date.parse(g.checkOut) - now <= CHECKOUT_OPENS;
              return (
                <div key={g.bookingReference} className={css.row} data-late={g.stop === "late" || undefined}>
                  <span className={css.face} aria-hidden>{initialsOf(g.guestName)}</span>
                  <div className={css.name}><Link href={detailsHref(g)}>{easyName(g.guestName)}</Link><span>{place(g)}</span></div>
                  <StayWire booking={g} now={now} />
                  {g.phone ? <a className={css.call} href={`tel:${g.phone.replace(/[^+\d]/g, "")}`} aria-label={`Call ${easyName(g.guestName)}`} title={g.phone}><Phone aria-hidden /></a> : <span />}
                  {ready
                    ? <Link href={checkoutHref(g)} className={css.go} aria-label={`Check out ${easyName(g.guestName)}`}>Check out</Link>
                    : <Link href={detailsHref(g)} className={css.ghost} aria-label={`Open the stay of ${easyName(g.guestName)}`}>Open stay</Link>}
                </div>
              );
            })}

            {pages > 1 && (
              <div className={list.card} style={{ border: 0, borderRadius: 0 }}>
                <footer className={list.foot}>
                  <p>{(at - 1) * PAGE + 1} to {Math.min(at * PAGE, shown.length)} of {shown.length}</p>
                  <nav className={list.pages} aria-label="Pages">
                    <button type="button" aria-label="Page before" disabled={at <= 1} onClick={() => setPage(at - 1)}><ChevronLeft aria-hidden /></button>
                    {pageList(at, pages).map((p, i) => (p
                      ? <button key={p} type="button" aria-label={`Page ${p}`} aria-current={p === at ? "page" : undefined} onClick={() => setPage(p)}>{p}</button>
                      : <span key={`gap-${i}`} aria-hidden>...</span>))}
                    <button type="button" aria-label="Next page" disabled={at >= pages} onClick={() => setPage(at + 1)}><ChevronRight aria-hidden /></button>
                  </nav>
                </footer>
              </div>
            )}
          </>
        )}
      </section>
    </div>
  );
}

function EmptyRoom() {
  return (
    <svg viewBox="0 0 58 66" aria-hidden>
      <rect x="11" y="3" width="36" height="58" rx="2" fill="#dff2ec" stroke="#02665e" strokeWidth="2.5" />
      <rect x="17" y="10" width="24" height="17" rx="1.5" fill="#a9dcca" />
      <rect x="17" y="33" width="24" height="22" rx="1.5" fill="#a9dcca" />
      <circle cx="42.5" cy="31" r="1.8" fill="#02665e" />
      <path d="M3 62h52" stroke="#02665e" strokeWidth="2.5" strokeLinecap="round" />
    </svg>
  );
}
