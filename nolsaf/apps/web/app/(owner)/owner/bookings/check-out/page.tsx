"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { CheckCircle2, History, Phone, Search } from "lucide-react";
import apiClient from "@/lib/apiClient";
import PageProblem from "@/components/ui/PageProblem";
import CheckoutDialog from "@/components/owner/CheckoutDialog";
import { detailsHref, DUE_WORDS, dueStop, dueWords, initialsOf, place, type Due, type OwnerBooking } from "@/components/owner/bookingRow";
import { easyName, plural } from "@/components/owner/lineDays";
import { StayWire } from "@/components/owner/StayPath";
import css from "@/components/owner/owner-stay.module.css";
import out from "@/components/owner/check-out.module.css";

type Answer = {
  bookingReference: string;
  guestName: string | null;
  guestPhone: string | null;
  roomCode: string | null;
  checkIn: string;
  checkOut: string;
  createdAt: string;
  validatedAt: string | null;
  ownerBaseAmount: number | null;
  property: { title: string; nrmsActivatedAt?: string | null } | null;
};
type Guest = OwnerBooking & { phone: string | null; desk: boolean };

const guestOf = (b: Answer): Guest => ({
  bookingReference: b.bookingReference, group: "leaving", guestName: b.guestName, home: b.property?.title ?? null, room: b.roomCode ?? null, rooms: 1,
  checkIn: b.checkIn, checkOut: b.checkOut, share: Number(b.ownerBaseAmount ?? 0), bookedAt: b.createdAt,
  paid: true, paidAt: null, codeAt: b.validatedAt, payout: { state: "none", at: null },
  phone: b.guestPhone, desk: Boolean(b.property?.nrmsActivatedAt),
});

export default function DeparturesPage() {
  const router = useRouter();
  const asked = useSearchParams()?.get("stay") ?? null;
  const [found, setFound] = useState<Answer[] | null>(null);
  const [problem, setProblem] = useState<unknown>(null);
  const [now, setNow] = useState(() => Date.now());
  const [stop, setStop] = useState<Due | null>(null);
  const [typed, setTyped] = useState("");
  const [open, setOpen] = useState<Guest | null>(null);
  const [gone, setGone] = useState<Guest | null>(null);
  const opened = useRef(false);

  const load = useCallback(async (quiet = false) => {
    if (!quiet) setProblem(null);
    try {
      const { data } = await apiClient.get<Answer[]>("/api/owner/bookings/for-checkout");
      setFound(data);
      setNow(Date.now());
      setProblem(null);
      // A link from another page names the guest who is leaving.
      const named = opened.current ? undefined : data.find((b) => b.bookingReference === asked);
      opened.current = true;
      if (named && !named.property?.nrmsActivatedAt) setOpen(guestOf(named));
    } catch (err) {
      // A quiet refresh that fails leaves the guests as they were.
      if (!quiet) setProblem(err ?? true);
    }
  }, [asked]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    const back = () => { if (document.visibilityState === "visible") void load(true); };
    const tick = window.setInterval(() => setNow(Date.now()), 60_000);
    document.addEventListener("visibilitychange", back);
    return () => { window.clearInterval(tick); document.removeEventListener("visibilitychange", back); };
  }, [load]);

  const shut = useCallback(() => {
    setOpen(null);
    if (asked) router.replace("/owner/bookings/check-out", { scroll: false });
  }, [asked, router]);
  const done = () => {
    if (!open) return;
    const left = open;
    setGone(left);
    setFound((old) => old?.filter((b) => b.bookingReference !== left.bookingReference) ?? null);
    window.dispatchEvent(new Event("nols:checkout-changed"));
    shut();
    void load(true);
  };

  const guests = useMemo(() => (found ?? []).map(guestOf).sort((a, b) => Date.parse(a.checkOut) - Date.parse(b.checkOut)), [found]);
  const on = (due: Due) => guests.filter((g) => dueStop(g.checkOut, now) === due);
  const late = on("late").length;
  const q = typed.trim().toLowerCase();
  // A stop that emptied while it was chosen lets everyone back in.
  const chosen = stop && on(stop).length ? stop : null;
  const shown = guests.filter((g) => (!chosen || dueStop(g.checkOut, now) === chosen) && (!q || `${g.guestName ?? ""} ${g.home ?? ""} ${g.phone ?? ""}`.toLowerCase().includes(q)));

  return (
    <div className="w-full pb-6">
      <section className={css.card} aria-label="Departures">
        <header className={css.top}>
          <div>
            <h1>Departures</h1>
            <p className={css.soft}>
              {!found || !guests.length ? "Guests appear here on the day they leave."
                : `${plural(guests.length, "guest", "guests")} to check out${late ? `, ${late} past the time` : ""}. Confirm each one once they have gone.`}
            </p>
          </div>
          <Link href="/owner/bookings/checked-out" className={css.ghost}><History aria-hidden /> Check-out history</Link>
        </header>

        {gone && (
          <p className={out.gone} role="status">
            <CheckCircle2 aria-hidden /> {easyName(gone.guestName)} is checked out.
            <Link href={detailsHref(gone)}>See the stay and its payout</Link>
          </p>
        )}

        {problem ? (
          <div className={css.trouble}><PageProblem compact what="guests" title="Departures did not open" cause={problem} onRetry={() => void load()} /></div>
        ) : !found ? (
          <div className={css.wait} role="status" aria-label="Loading departures"><i /><i /><i /></div>
        ) : guests.length === 0 ? (
          <div className={css.empty}>
            <Suitcase />
            <b>{gone ? "Everyone due today has left" : "Nobody leaves today"}</b>
            <p className={css.soft}>The next guest shows here on their last day.</p>
            <div className={css.buttons}><Link href="/owner/bookings/checked-in" className={css.ghost}>See guests in the house</Link></div>
          </div>
        ) : (
          <>
            <div className={css.leave} style={{ "--stops": 3 } as CSSProperties} role="group" aria-label="Show guests by when they leave">
              {(["late", "soon", "today"] as const).map((due) => {
                const here = on(due);
                return (
                  <button key={due} type="button" className={due === "late" ? css.late : undefined} data-some={here.length > 0 || undefined} disabled={!here.length} aria-pressed={chosen === due} onClick={() => setStop((old) => (old === due ? null : due))}>
                    <span className={css.faces} aria-hidden>
                      {here.slice(0, here.length > 3 ? 2 : 3).map((g) => <i key={g.bookingReference}>{initialsOf(g.guestName)}</i>)}
                      {here.length > 3 && <i>+{here.length - 2}</i>}
                    </span>
                    <span className={css.dot} aria-hidden />
                    <b>{DUE_WORDS[due]}</b>
                    <span>{here.length ? plural(here.length, "guest", "guests") : "none"}</span>
                  </button>
                );
              })}
            </div>

            {(guests.length > 6 || chosen || q) && (
              <div className={css.show}>
                <span role="status">
                  {chosen || q ? plural(shown.length, "guest", "guests") : "Leaving soonest first"}
                  {(chosen || q) && <> <button type="button" onClick={() => { setStop(null); setTyped(""); }}>Show all</button></>}
                </span>
                {guests.length > 6 && (
                  <label className={css.search}><Search aria-hidden /><input type="search" value={typed} maxLength={80} onChange={(e) => setTyped(e.target.value)} aria-label="Search departures" placeholder="Guest, home or phone" /></label>
                )}
              </div>
            )}

            {shown.map((g) => (
              <div key={g.bookingReference} className={css.row} data-late={dueStop(g.checkOut, now) === "late" || undefined}>
                <span className={css.face} aria-hidden>{initialsOf(g.guestName)}</span>
                <div className={css.name}><Link href={detailsHref(g)}>{easyName(g.guestName)}</Link><span>{place(g)}</span></div>
                <StayWire booking={dueStop(g.checkOut, now) === "late" ? g : { ...g, group: "staying" }} now={now} says={dueWords(g.checkOut, now)} />
                {g.phone ? <a className={css.call} href={`tel:${g.phone.replace(/[^+\d]/g, "")}`} aria-label={`Call ${easyName(g.guestName)}`} title={g.phone}><Phone aria-hidden /></a> : <span />}
                {g.desk
                  ? <Link href="/owner/nrms" className={css.ghost} aria-label={`Check out ${easyName(g.guestName)} at the front desk`}>Front desk</Link>
                  : <button type="button" className={css.go} aria-label={`Check out ${easyName(g.guestName)}`} onClick={() => setOpen(g)}>Check out</button>}
              </div>
            ))}
          </>
        )}
      </section>
      {open && <CheckoutDialog key={open.bookingReference} stay={open} onClose={shut} onDone={done} />}
    </div>
  );
}

function Suitcase() {
  return (
    <svg viewBox="0 0 58 66" aria-hidden>
      <path d="M21 20v-9a3 3 0 0 1 3-3h10a3 3 0 0 1 3 3v9" fill="none" stroke="#02665e" strokeWidth="2.5" />
      <rect x="9" y="20" width="40" height="36" rx="4" fill="#dff2ec" stroke="#02665e" strokeWidth="2.5" />
      <path d="M19 21v34M39 21v34" stroke="#a9dcca" strokeWidth="4" />
      <path d="M17 57v4M41 57v4" stroke="#02665e" strokeWidth="2.5" strokeLinecap="round" />
    </svg>
  );
}
