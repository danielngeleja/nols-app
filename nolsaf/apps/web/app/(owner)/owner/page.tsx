"use client";
import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import Link from "next/link";
import { BedDouble, Building2, CalendarCheck, CalendarX2, ChevronRight, DoorOpen, History, KeyRound, Landmark, LockKeyhole, LogOut, PauseCircle, RefreshCw, TrendingUp, Wallet, type LucideIcon } from "lucide-react";
import apiClient from "@/lib/apiClient";
import { fetchAccountSession } from "@/lib/accountSession";
import { io } from "socket.io-client";
import StayLine, { type LinePick } from "@/components/owner/StayLine";
import { dayParts, easyName, plural, toneOf, tzs, type LineData, type StayTone } from "@/components/owner/lineDays";
import css from "@/components/owner/owner-home.module.css";

// Use same-origin requests to leverage Next.js rewrites and avoid CORS
const api = apiClient;

const EAT = "Africa/Dar_es_Salaam";

type AgendaRow = {
  bookingReference: string;
  guestName: string | null;
  propertyTitle: string | null;
  at: string;
  overdue?: boolean;
};

type Stays = {
  arrivingCount: number;
  departingCount: number;
  stayingCount: number;
  arrivals: AgendaRow[];
  departures: AgendaRow[];
  nextArrival: AgendaRow | null;
};

type Money = {
  readyAmount: number;
  movingAmount: number;
  onHoldCount: number;
  onHoldReason: string | null;
  /** The next money that opens for withdrawal, when some is still waiting. */
  opens: { amount: number; at: string } | null;
};

/** Payouts already asked for that have not reached the owner yet. */
const MOVING = ["PROCESSING", "SENDING", "UNDER_REVIEW"];

function readMoney(data: any): Money {
  const releases: any[] = Array.isArray(data?.releases) ? data.releases : [];
  const onHold = releases.filter((r) => r.stage === "ON_HOLD");
  const waiting = releases
    .filter((r) => r.stage === "UNLOCKING" && r.releaseAt && Number(r.amount) > 0)
    .sort((a, b) => new Date(a.releaseAt).getTime() - new Date(b.releaseAt).getTime())[0];
  return {
    readyAmount: releases.filter((r) => r.stage === "READY").reduce((sum, r) => sum + Number(r.readyAmount ?? r.amount ?? 0), 0),
    movingAmount: releases.reduce((sum, r) => sum + (Number(r.inProgressAmount ?? 0) || (MOVING.includes(r.stage) ? Number(r.amount ?? 0) : 0)), 0),
    onHoldCount: onHold.length,
    onHoldReason: onHold.find((r) => r.reason)?.reason ?? null,
    opens: waiting ? { amount: Number(waiting.amount), at: String(waiting.releaseAt) } : null,
  };
}

const eatDay = (at: number) => new Intl.DateTimeFormat("en-CA", { timeZone: EAT }).format(at);

/** "today", "tomorrow" or "in 10 days", counted in Tanzania days. */
function inDays(iso: string, now: number): string {
  const days = Math.round((Date.parse(eatDay(new Date(iso).getTime())) - Date.parse(eatDay(now))) / 86_400_000);
  return days <= 0 ? "today" : days === 1 ? "tomorrow" : `in ${days} days`;
}

const eatMoment = (iso: string) =>
  `${new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: EAT }).format(new Date(iso))} EAT`;

/** "Asha, Musa and 2 more" */
function names(rows: AgendaRow[], count: number): string {
  const shown = rows.slice(0, 3).map((r) => easyName(r.guestName));
  const rest = Math.max(0, count - shown.length);
  if (rest) shown.push(`${rest} more`);
  return shown.length > 1 ? `${shown.slice(0, -1).join(", ")} and ${shown[shown.length - 1]}` : shown[0] ?? "";
}

/** The mark a touched stay wears in the message bar. */
const STAY_MARK: Record<StayTone, LucideIcon> = { arriving: DoorOpen, leaving: LogOut, staying: BedDouble, coming: CalendarCheck, missed: KeyRound, left: History, blocked: LockKeyhole };

type Stop = { id: string; icon: LucideIcon; value: string; label: string; on: boolean; hold?: boolean; words: string; href: string; open: string };

function readOwnerName(): string | null {
  if (typeof window === "undefined") return null;
  // Try several common localStorage keys that might store the owner's name
  const tryKeys = ["ownerName", "name", "fullName", "displayName", "userName", "user"];
  for (const k of tryKeys) {
    try {
      const v = localStorage.getItem(k);
      if (!v) continue;
      // if value looks like JSON, attempt to parse and extract a name field
      if (v.trim().startsWith("{") || v.trim().startsWith("[")) {
        try {
          const obj = JSON.parse(v);
          if (obj?.name) return String(obj.name);
          if (obj?.fullName) return String(obj.fullName);
          if (obj?.displayName) return String(obj.displayName);
          if (obj?.firstName || obj?.lastName) return `${obj.firstName ?? ""} ${obj.lastName ?? ""}`.trim();
        } catch (e) {
          // ignore parse error
        }
      } else {
        return v;
      }
    } catch (e) {
      // ignore
    }
  }
  return null;
}

export default function OwnerPage() {
  const [ownerName, setOwnerName] = useState<string | null>(null);
  const [nowTick, setNowTick] = useState(() => Date.now());
  // Each part loads on its own. Null after loading means that part could not be loaded.
  const [stays, setStays] = useState<Stays | null>(null);
  const [money, setMoney] = useState<Money | null>(null);
  const [line, setLine] = useState<LineData | null>(null);
  const [loading, setLoading] = useState(true);
  const [ready, setReady] = useState(false);
  const [pick, setPick] = useState<LinePick | null>(null);
  const [stopId, setStopId] = useState<string | null>(null);
  const aliveRef = useRef(true);

  // One owner of the "still mounted" flag. It must be set back on every mount:
  // React runs effects, cleans them up and runs them again in development, and
  // a flag only ever cleared left every result dropped (all tiles "Not available").
  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
    };
  }, []);

  useEffect(() => {
    const n = readOwnerName();
    if (n) setOwnerName(n);
    // The signed-in account is the real source; the local copy only fills the gap.
    (async () => {
      try {
        const me = await fetchAccountSession();
        const name = me.data?.fullName || me.data?.name;
        if (name && aliveRef.current) setOwnerName(String(name));
      } catch {}
    })();
  }, []);

  /** Today, the calendar line and the money. A part that fails keeps what it last showed. */
  const refresh = useCallback(async () => {
    setLoading(true);
    const [today, days, payouts] = await Promise.allSettled([
      api.get("/api/owner/bookings/today"),
      api.get("/api/owner/bookings/line"),
      api.get("/api/owner/payouts/releases"),
    ]);
    if (!aliveRef.current) return;
    if (today.status === "fulfilled") {
      const s = today.value.data;
      setStays({
        arrivingCount: Number(s?.arrivingCount ?? 0),
        departingCount: Number(s?.departingCount ?? 0),
        stayingCount: Number(s?.stayingCount ?? 0),
        arrivals: Array.isArray(s?.arrivals) ? s.arrivals : [],
        departures: Array.isArray(s?.departures) ? s.departures : [],
        nextArrival: s?.nextArrival ?? null,
      });
    }
    if (days.status === "fulfilled" && Array.isArray(days.value.data?.properties)) setLine(days.value.data);
    if (payouts.status === "fulfilled") setMoney(readMoney(payouts.value.data));
    setNowTick(Date.now());
    setLoading(false);
    setReady(true);
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    const socketUrl = process.env.NEXT_PUBLIC_SOCKET_URL || process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000";
    const socket = io(socketUrl, {
      transports: ["websocket", "polling"],
      reconnection: true,
      reconnectionAttempts: 5,
    });
    const again = () => void refresh();

    (async () => {
      try {
        const me = await fetchAccountSession();
        const ownerId = Number(me.data?.id || 0);
        if (ownerId) socket.emit("join-owner-room", { ownerId });
      } catch {}
    })();

    socket.on("owner:bookings:updated", again);

    const onVis = () => {
      if (document.visibilityState === "visible") again();
    };
    document.addEventListener("visibilitychange", onVis);
    window.addEventListener("online", again);
    // Opening the tab already reads again, above.
    const poll = window.setInterval(() => { if (!document.hidden) again(); }, 60_000);

    return () => {
      window.clearInterval(poll);
      document.removeEventListener("visibilitychange", onVis);
      window.removeEventListener("online", again);
      socket.off("owner:bookings:updated", again);
      socket.disconnect();
    };
  }, [refresh]);

  // Owners are in Tanzania: greet and date by EAT, whatever the device says.
  const eatHour = Number(new Intl.DateTimeFormat("en-GB", { hour: "numeric", hourCycle: "h23", timeZone: EAT }).format(nowTick));
  const greeting = eatHour < 12 ? "Good morning" : eatHour < 17 ? "Good afternoon" : "Good evening";
  const todayLabel = new Intl.DateTimeFormat("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: EAT }).format(nowTick);
  const firstName = ownerName ? easyName(ownerName).split(" ")[0] : null;

  const overdue = stays?.departures.filter((d) => d.overdue) ?? [];
  const next = stays?.nextArrival ?? null;

  // What the day holds, most urgent first.
  const parts: string[] = [];
  if (stays?.departingCount) parts.push(`${plural(stays.departingCount, "guest checks", "guests check")} out today`);
  if (stays?.arrivingCount) parts.push(`${plural(stays.arrivingCount, "guest arrives", "guests arrive")} today`);
  if (overdue.length) parts[0] = `${plural(overdue.length, "guest is", "guests are")} late to check out`;
  const day = !ready ? "" : !stays ? "" : parts.length
    ? `${parts.join(", and ")}.`
    : money?.readyAmount ? `Quiet today, and ${tzs(money.readyAmount)} is ready for you.`
    : next ? `Quiet today. Your next guest comes ${inDays(next.at, nowTick)}.`
    : "Quiet today. No guest is booked yet.";

  // The one thing to do next, chosen from what is most time-sensitive.
  const nextAction: { label: string; href: string; icon: LucideIcon } =
    overdue.length ? { label: `Check out ${easyName(overdue[0].guestName).split(" ")[0]}`, href: "/owner/bookings/check-out", icon: LogOut }
    : stays?.arrivingCount ? { label: "Check a code", href: "/owner/bookings/validate", icon: KeyRound }
    : stays && stays.departingCount > 0 ? { label: "Check out guests", href: "/owner/bookings/check-out", icon: LogOut }
    : money?.readyAmount ? { label: `Withdraw ${tzs(money.readyAmount)}`, href: "/owner/payouts", icon: Wallet }
    : next ? { label: "See your bookings", href: "/owner/bookings", icon: CalendarCheck }
    : { label: "Block dates", href: "/owner/properties/availability", icon: CalendarX2 };

  // From a booking to the owner's pocket. "-" where a part could not be loaded.
  const missing = "This did not load. Try again in a moment.";
  const stops: Stop[] = [
    {
      id: "coming", icon: CalendarCheck, label: "Coming in 14 days", value: line ? String(line.comingCount) : "-", on: Boolean(line?.comingCount),
      words: !line ? missing : next
        ? `${line.comingCount ? "Next is" : "Nobody comes in the next 14 days. After that,"} ${easyName(next.guestName)}, ${inDays(next.at, nowTick)}, at ${easyName(next.propertyTitle, "your home")}.`
        : "No guest is booked yet. Keep your prices and free dates up to date so guests can find you.",
      href: "/owner/bookings", open: "Open bookings",
    },
    {
      id: "arriving", icon: DoorOpen, label: "Arriving today", value: stays ? String(stays.arrivingCount) : "-", on: Boolean(stays?.arrivingCount),
      words: !stays ? missing : stays.arrivingCount ? `${names(stays.arrivals, stays.arrivingCount)}. Ask each guest for the booking code.` : "Nobody arrives today.",
      href: "/owner/bookings/validate", open: "Check a code",
    },
    {
      id: "staying", icon: BedDouble, label: "Staying now", value: stays ? String(stays.stayingCount) : "-", on: Boolean(stays?.stayingCount),
      words: !stays ? missing
        : overdue.length ? `${names(overdue, overdue.length)} should have checked out already.`
        : stays.departingCount ? `${names(stays.departures, stays.departingCount)} ${stays.departingCount === 1 ? "checks" : "check"} out today.`
        : stays.stayingCount ? "Nobody has to check out today." : "No guest is staying now.",
      href: stays?.departingCount ? "/owner/bookings/check-out" : "/owner/bookings/checked-in", open: stays?.departingCount ? "Check out" : "See guests",
    },
    ...(money?.onHoldCount ? [{
      id: "hold", icon: PauseCircle, label: "On hold", value: String(money.onHoldCount), on: true, hold: true,
      words: money.onHoldReason || "Our payments team is looking at this payout.",
      href: "/owner/payouts/in-progress", open: "See why",
    }] : []),
    {
      id: "ready", icon: Wallet, label: "Ready to withdraw", value: money ? tzs(money.readyAmount) : "-", on: Boolean(money?.readyAmount),
      words: !money ? missing
        : money.readyAmount ? "This money is yours to withdraw now."
        : money.opens ? `${tzs(money.opens.amount)} opens for withdrawal ${eatMoment(money.opens.at)}.`
        : "Nothing to withdraw yet. Money comes here after you check a guest's code.",
      href: "/owner/payouts", open: money?.readyAmount ? "Withdraw" : "Open payouts",
    },
    {
      id: "moving", icon: Landmark, label: "On its way", value: money ? tzs(money.movingAmount) : "-", on: Boolean(money?.movingAmount),
      words: !money ? missing : money.movingAmount ? "We are sending this to your account." : "No payout is moving now.",
      href: "/owner/payouts/in-progress", open: "Follow it",
    },
  ];
  // Until the owner touches one, show the stop that matters most today.
  const first = stays?.departingCount ? "staying" : stays?.arrivingCount ? "arriving" : money?.onHoldCount ? "hold" : money?.readyAmount ? "ready" : "coming";
  const stop = stops.find((s) => s.id === (stopId ?? first)) ?? stops[0];
  const lit = stops.reduce((far, s, i) => (s.on ? i : far), 0) / (stops.length - 1);

  // Where a touched stay is handled.
  const staysLink = (() => {
    const stay = pick?.stay;
    if (!stay || !line) return null;
    if (stay.kind === "blocked") return { href: "/owner/properties/availability", open: "Open dates" };
    const tone = toneOf(stay, line.today);
    if (tone === "arriving" || tone === "missed") return { href: "/owner/bookings/validate", open: "Check a code" };
    if ((tone === "staying" || tone === "leaving") && stay.bookingReference) return { href: `/owner/bookings/checked-in/${encodeURIComponent(stay.bookingReference)}`, open: "Open stay" };
    return tone === "coming" ? { href: "/owner/bookings", open: "Open bookings" } : { href: "/owner/bookings/checked-out", open: "Past stays" };
  })();
  const touched = pick?.stay && line ? { ...pick.stay, tone: toneOf(pick.stay, line.today) } : null;
  const Mark = touched ? STAY_MARK[touched.tone] : pick ? (pick.money ? Wallet : BedDouble) : stop.icon;
  const mark = touched?.tone ?? (!pick && (stop.hold || (stop.id === "staying" && overdue.length)) ? "leaving" : undefined);
  const date = (d: number) => { const p = dayParts(line!.firstDay, d); return `${p.date} ${p.month}`; };
  const link = pick ? staysLink : { href: stop.href, open: stop.open };

  return (
    <div className="w-full pb-6">
      <section className={css.card} aria-label="Your day">
        <div className={css.top}>
          <div className={css.say}>
            <p className={css.date}>
              {todayLabel}
              <button type="button" onClick={() => void refresh()} aria-label="Refresh" title="Refresh">
                <RefreshCw className={loading ? css.spin : undefined} aria-hidden />
              </button>
            </p>
            <h1 className={css.big}>
              {greeting}{firstName ? `, ${firstName}` : ""}. <span>{day || (ready ? "Some details did not load." : "")}</span>
            </h1>
          </div>
          {stays && (
            <Link href={nextAction.href} className={css.go}>
              <nextAction.icon aria-hidden /> {nextAction.label}
            </Link>
          )}
        </div>

        {line ? (
          <StayLine line={line} picked={pick?.key ?? null} onPick={(p) => setPick((old) => (old?.key === p.key ? null : p))} />
        ) : !ready ? (
          <div className={css.wait} role="status" aria-label="Loading your days"><i /><i /><i /></div>
        ) : (
          <div className={css.failed}>
            Your calendar did not load. <button type="button" onClick={() => void refresh()}>Try again</button>
          </div>
        )}

        <div className={css.road} style={{ "--stops": stops.length } as CSSProperties}>
          <div className={css.rail} aria-hidden><i style={{ width: `${lit * 100}%` }} /></div>
          {stops.map((s) => (
            <button
              key={s.id}
              type="button"
              className={css.stop}
              data-on={s.on || undefined}
              data-hold={s.hold || undefined}
              aria-pressed={!pick && s.id === stop.id}
              onClick={() => { setPick(null); setStopId(s.id); }}
            >
              <i><s.icon aria-hidden /></i>
              <b>{ready ? s.value : "..."}</b>
              <span>{s.label}</span>
            </button>
          ))}
        </div>
        <div className={css.tell} data-tone={mark} aria-live="polite">
          <i data-tone={mark} aria-hidden><Mark /></i>
          <p>
            <b>{ready ? pick?.title ?? stop.words : "Reading your bookings and payouts"}</b>
            {ready && pick && <span>{pick.place}</span>}
          </p>
          {ready && touched && (
            <span className={css.span} data-tone={mark}>
              {date(touched.from)}<i>{plural(Math.max(1, touched.to - touched.from), "night", "nights")}</i>{date(Math.max(touched.to, touched.from + 1))}
            </span>
          )}
          {ready && link && <Link href={link.href}>{link.open}<ChevronRight aria-hidden /></Link>}
        </div>

        <nav className={css.tools} aria-label="Quick links">
          <Link href="/owner/properties/approved"><Building2 aria-hidden /> My properties</Link>
          <Link href="/owner/properties/availability"><CalendarX2 aria-hidden /> Block dates</Link>
          <Link href="/owner/payouts"><Wallet aria-hidden /> My payouts</Link>
          <Link href="/owner/reports/overview"><TrendingUp aria-hidden /> Reports</Link>
        </nav>
      </section>
    </div>
  );
}
