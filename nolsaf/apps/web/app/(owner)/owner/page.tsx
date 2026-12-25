"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { AlertTriangle, BedDouble, Building2, CalendarCheck, CheckCircle2, ChevronRight, DoorOpen, KeyRound, LogIn, LogOut, PauseCircle, RefreshCw, TrendingUp, Wallet } from "lucide-react";
import apiClient from "@/lib/apiClient";
import { fetchAccountSession } from "@/lib/accountSession";
import { io } from "socket.io-client";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

// Use same-origin requests to leverage Next.js rewrites and avoid CORS
const api = apiClient;

const EAT = "Africa/Dar_es_Salaam";

type AgendaRow = {
  bookingReference: string;
  guestName: string | null;
  propertyTitle: string | null;
  room: string | null;
  at: string;
  overdue?: boolean;
};

/** Each half loads on its own; null means that half could not be loaded. */
type TodaySnapshot = {
  stays: {
    arrivingCount: number;
    departingCount: number;
    stayingCount: number;
    weekArrivals: number;
    arrivals: AgendaRow[];
    departures: AgendaRow[];
    nextArrival: AgendaRow | null;
  } | null;
  money: {
    enabled: boolean;
    readyAmount: number;
    onHoldCount: number;
    onHoldReason: string | null;
    inProgressAmount: number;
  } | null;
};

/** "Tomorrow" or "Friday 5 December", in EAT. */
function relativeEatDay(iso: string, now: number): string {
  const day = (t: number) => new Intl.DateTimeFormat("en-CA", { timeZone: EAT }).format(t);
  if (day(new Date(iso).getTime()) === day(now + 86_400_000)) return "Tomorrow";
  return new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: EAT }).format(new Date(iso));
}

/** "14:00" in EAT, or null when the time is midnight (a date with no set time). */
function eatTime(iso: string): string | null {
  const parts = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: EAT }).format(new Date(iso));
  return parts === "00:00" ? null : parts;
}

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
  const [mounted, setMounted] = useState(false);
  const [overview, setOverview] = useState<any>(null);
  const [loadingOverview, setLoadingOverview] = useState(false);
  const [lastOverviewUpdatedAt, setLastOverviewUpdatedAt] = useState<number | null>(null);
  const [nowTick, setNowTick] = useState(() => Date.now());
  const [today, setToday] = useState<TodaySnapshot | null>(null);
  const [loadingToday, setLoadingToday] = useState(true);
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

  /** Today's arrivals and stays, and where the owner's money stands. Each part fails on its own. */
  const fetchToday = useCallback(async () => {
    setLoadingToday(true);
    const [stays, payouts] = await Promise.allSettled([
      api.get("/api/owner/bookings/today"),
      api.get("/api/owner/payouts/releases"),
    ]);
    if (!aliveRef.current) return;
    const s = stays.status === "fulfilled" ? stays.value.data : null;
    const p = payouts.status === "fulfilled" ? payouts.value.data : null;
    const releases: any[] = Array.isArray(p?.releases) ? p.releases : [];
    const onHold = releases.filter((r) => r.stage === "ON_HOLD");
    setToday({
      stays: s ? {
        arrivingCount: Number(s.arrivingCount ?? 0),
        departingCount: Number(s.departingCount ?? 0),
        stayingCount: Number(s.stayingCount ?? 0),
        weekArrivals: Number(s.weekArrivals ?? 0),
        arrivals: Array.isArray(s.arrivals) ? s.arrivals : [],
        departures: Array.isArray(s.departures) ? s.departures : [],
        nextArrival: s.nextArrival ?? null,
      } : null,
      money: p ? {
        enabled: p.enabled !== false,
        readyAmount: releases.filter((r) => r.stage === "READY").reduce((sum, r) => sum + Number(r.readyAmount ?? r.amount ?? 0), 0),
        onHoldCount: onHold.length,
        onHoldReason: onHold.find((r) => r.reason)?.reason ?? null,
        inProgressAmount: releases.reduce((sum, r) => sum + Number(r.inProgressAmount ?? 0), 0),
      } : null,
    });
    setLoadingToday(false);
  }, []);

  useEffect(() => {
    void fetchToday();
  }, [fetchToday]);

  const fetchOverview = useCallback(async (opts?: { silent?: boolean }) => {
    const now = new Date();
    const from = new Date(now);
    from.setDate(now.getDate() - 13);

    if (!opts?.silent) setLoadingOverview(true);
    try {
      const r = await api.get("/api/owner/reports/overview", {
        params: {
          from: from.toISOString(),
          to: now.toISOString(),
          groupBy: "day",
        },
      })
      if (!aliveRef.current) return;
      setOverview(r.data);
      setLastOverviewUpdatedAt(Date.now());
    } catch {
      if (!aliveRef.current) return;
      if (!opts?.silent) setOverview(null);
    } finally {
      if (!aliveRef.current) return;
      if (!opts?.silent) setLoadingOverview(false);
    }
  }, []);

  useEffect(() => {
    fetchOverview();
  }, [fetchOverview]);

  useEffect(() => {
    const socketUrl = process.env.NEXT_PUBLIC_SOCKET_URL || process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000";
    const socket = io(socketUrl, {
      transports: ["websocket", "polling"],
      reconnection: true,
      reconnectionAttempts: 5,
    });

    const refresh = () => {
      fetchOverview({ silent: true });
      void fetchToday();
    };

    (async () => {
      try {
        const me = await fetchAccountSession();
        const ownerId = Number(me.data?.id || 0);
        if (ownerId) socket.emit("join-owner-room", { ownerId });
      } catch {}
    })();

    socket.on("owner:bookings:updated", refresh);

    const onVis = () => {
      if (document.visibilityState === "visible") refresh();
    };
    const onOnline = () => refresh();
    document.addEventListener("visibilitychange", onVis);
    window.addEventListener("online", onOnline);
    // Opening the tab already reads again, above.
    const poll = window.setInterval(() => { if (!document.hidden) refresh(); }, 60_000);

    return () => {
      window.clearInterval(poll);
      document.removeEventListener("visibilitychange", onVis);
      window.removeEventListener("online", onOnline);
      socket.off("owner:bookings:updated", refresh);
      socket.disconnect();
    };
  }, [fetchOverview, fetchToday]);

  useEffect(() => {
    const id = window.requestAnimationFrame(() => setMounted(true));
    return () => window.cancelAnimationFrame(id);
  }, []);

  useEffect(() => {
    const t = window.setInterval(() => setNowTick(Date.now()), 15000);
    return () => window.clearInterval(t);
  }, []);

  const series = useMemo(() => {
    const s = Array.isArray(overview?.series) ? overview.series : [];
    return s.map((p: any) => ({
      key: String(p.key ?? ""),
      gross: Number(p.gross ?? 0),
      net: Number(p.net ?? 0),
      bookings: Number(p.bookings ?? 0),
    }));
  }, [overview]);

  const kpis = useMemo(() => {
    const k = overview?.kpis;
    return {
      bookings: Number(k?.bookings ?? 0),
      net: Number(k?.net ?? 0),
    };
  }, [overview]);

  const fmtTZS = (n: number) => {
    const num = Number(n || 0);
    return num.toLocaleString(undefined, { maximumFractionDigits: 0 });
  };

  const liveAgeLabel = useMemo(() => {
    if (!lastOverviewUpdatedAt) return null;
    const diffSec = Math.max(0, Math.floor((nowTick - lastOverviewUpdatedAt) / 1000));
    return `${diffSec}s`;
  }, [lastOverviewUpdatedAt, nowTick]);

  const isFreshLiveUpdate = useMemo(() => {
    if (!lastOverviewUpdatedAt) return false;
    return nowTick - lastOverviewUpdatedAt < 15000;
  }, [lastOverviewUpdatedAt, nowTick]);

  // Owners are in Tanzania: greet and date by EAT, whatever the device says.
  const eatHour = Number(new Intl.DateTimeFormat("en-GB", { hour: "numeric", hour12: false, timeZone: EAT }).format(nowTick));
  const greeting = eatHour < 12 ? "Good morning" : eatHour < 17 ? "Good afternoon" : "Good evening";
  const todayLabel = new Intl.DateTimeFormat("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: EAT }).format(nowTick);
  const firstName = ownerName ? ownerName.trim().split(/\s+/)[0] : null;

  const tzs = (n: number) => `TSh ${Math.round(Number(n || 0)).toLocaleString("en-US")}`;
  const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

  const stays = today?.stays ?? null;
  const money = today?.money ?? null;
  const overdue = stays?.departures.filter((d) => d.overdue) ?? [];

  // Clickable status chips, most urgent first. Each opens where it is handled.
  type Chip = { label: string; href: string; tone: "red" | "amber" | "sky" | "green" };
  const chips: Chip[] = [];
  if (overdue.length) chips.push({ label: `${plural(overdue.length, "check-out", "check-outs")} overdue`, href: "/owner/bookings/check-out", tone: "red" });
  if (stays?.arrivingCount) chips.push({ label: `${plural(stays.arrivingCount, "guest arrives", "guests arrive")} today`, href: "/owner/bookings/validate", tone: "sky" });
  const leavingOnTime = (stays?.departingCount ?? 0) - overdue.length;
  if (leavingOnTime > 0) chips.push({ label: `${plural(leavingOnTime, "guest checks", "guests check")} out today`, href: "/owner/bookings/check-out", tone: "amber" });
  if (money?.onHoldCount) chips.push({ label: `${plural(money.onHoldCount, "payout", "payouts")} on hold`, href: "/owner/payouts/in-progress", tone: "amber" });
  if (money?.readyAmount) chips.push({ label: `${tzs(money.readyAmount)} ready to withdraw`, href: "/owner/payouts", tone: "green" });

  // On a quiet day, what is coming: "Friday 5 December" or "Tomorrow".
  const nextArrival = stays?.nextArrival ?? null;
  const nextWhen = nextArrival ? relativeEatDay(nextArrival.at, nowTick) : null;
  if (stays?.weekArrivals && chips.length < 4) {
    chips.push({ label: `${plural(stays.weekArrivals, "arrival", "arrivals")} this week`, href: "/owner/bookings", tone: "green" });
  }

  // The one thing to do next, chosen from what is most time-sensitive.
  const nextAction: { label: string; href: string; icon: typeof DoorOpen } =
    overdue.length ? { label: `Check out ${overdue[0].guestName?.split(/\s+/)[0] ?? "guest"}`, href: "/owner/bookings/check-out", icon: LogOut }
    : stays?.arrivingCount ? { label: "Validate a code", href: "/owner/bookings/validate", icon: KeyRound }
    : stays && stays.departingCount > 0 ? { label: "Check out guests", href: "/owner/bookings/check-out", icon: LogOut }
    : money?.readyAmount ? { label: `Withdraw ${tzs(money.readyAmount)}`, href: "/owner/payouts", icon: Wallet }
    : nextArrival ? { label: "Upcoming bookings", href: "/owner/bookings", icon: CalendarCheck }
    : { label: "Block dates", href: "/owner/properties/availability", icon: CalendarCheck };

  const agenda = [
    ...(stays?.departures.map((d) => ({ ...d, kind: "out" as const })) ?? []),
    ...(stays?.arrivals.map((a) => ({ ...a, kind: "in" as const })) ?? []),
  ];
  const agendaMore = Math.max(0, (stays?.arrivingCount ?? 0) + (stays?.departingCount ?? 0) - agenda.length);

  const figures = [
    {
      label: "Arriving today",
      icon: DoorOpen,
      ready: stays !== null,
      value: stays ? String(stays.arrivingCount) : "",
      note: "",
      hot: Boolean(stays?.arrivingCount),
      href: "/owner/bookings/validate",
    },
    {
      label: "Staying now",
      icon: BedDouble,
      ready: stays !== null,
      value: stays ? String(stays.stayingCount) : "",
      note: stays?.departingCount ? `${stays.departingCount} leaving` : "",
      hot: Boolean(stays?.stayingCount),
      href: "/owner/bookings/checked-in",
    },
    {
      label: "Ready to withdraw",
      icon: Wallet,
      ready: money !== null,
      value: money ? tzs(money.readyAmount) : "",
      note: money?.inProgressAmount ? `+${tzs(money.inProgressAmount)} on its way` : "",
      hot: Boolean(money?.readyAmount),
      href: "/owner/payouts",
    },
    {
      label: "On hold",
      icon: PauseCircle,
      ready: money !== null,
      value: money ? String(money.onHoldCount) : "",
      note: money?.onHoldCount ? money.onHoldReason || "" : "",
      hot: Boolean(money?.onHoldCount),
      href: "/owner/payouts/in-progress",
    },
  ];
  const chipTone: Record<Chip["tone"], string> = {
    red: "bg-rose-400/15 text-rose-200 ring-rose-300/30 hover:bg-rose-400/25",
    amber: "bg-amber-300/15 text-amber-100 ring-amber-200/30 hover:bg-amber-300/25",
    sky: "bg-sky-300/15 text-sky-100 ring-sky-200/30 hover:bg-sky-300/25",
    green: "bg-[#5eead4]/15 text-[#a7f3e4] ring-[#5eead4]/30 hover:bg-[#5eead4]/25",
  };

  return (
    <div className="w-full pb-6 space-y-4">

      {/* ══════════════════════════════════════════════════════════════
          TODAY (greeting, what needs you, the next step, today's guests)
      ══════════════════════════════════════════════════════════════ */}
      <section
        className={`overflow-hidden rounded-md bg-[#012a26] text-white transition-all duration-500 ease-out ${mounted ? "opacity-100 translate-y-0" : "opacity-0 translate-y-3"}`}
      >
        <div className="grid gap-4 p-4 sm:p-5 lg:grid-cols-[minmax(0,1fr)_340px] lg:gap-6">
          {/* Left: who, what needs you, the next step. */}
          <div className="flex min-w-0 flex-col">
            <div className="flex items-center justify-between gap-3">
              <p className="m-0 text-xs font-semibold text-white/55">{todayLabel}</p>
              <div className="flex items-center gap-2">
                {liveAgeLabel && (
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-white/50">
                    <span className={`h-1.5 w-1.5 rounded-full ${isFreshLiveUpdate ? "bg-[#5eead4] animate-pulse" : "bg-white/30"}`} />
                    {isFreshLiveUpdate ? "Live" : `${liveAgeLabel} ago`}
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => { void fetchOverview({ silent: true }); void fetchToday(); }}
                  aria-label="Refresh"
                  title="Refresh"
                  className="grid h-7 w-7 cursor-pointer place-items-center rounded border-0 bg-transparent text-white/60 transition hover:bg-white/[0.08] hover:text-white"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${loadingToday ? "animate-spin" : ""}`} aria-hidden />
                </button>
              </div>
            </div>

            <h1 className="m-0 mt-1 text-2xl font-bold leading-tight tracking-tight">
              {greeting}{firstName ? `, ${firstName}` : ""}
            </h1>

            <div className="mt-2 min-h-[24px]">
              {loadingToday && !today ? (
                <span className="block h-6 w-48 animate-pulse rounded bg-white/10" aria-hidden />
              ) : chips.length ? (
                <div className="flex flex-wrap gap-1.5">
                  {chips.map((chip) => (
                    <Link
                      key={chip.label}
                      href={chip.href}
                      className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-xs font-semibold no-underline ring-1 ring-inset transition ${chipTone[chip.tone]}`}
                    >
                      {chip.tone === "red" && <AlertTriangle className="h-3 w-3" aria-hidden />}
                      {chip.label}
                    </Link>
                  ))}
                </div>
              ) : stays && money ? (
                <p className="m-0 inline-flex items-center gap-1.5 text-sm font-semibold text-[#a7f3e4]">
                  <CheckCircle2 className="h-4 w-4" aria-hidden /> All quiet today
                </p>
              ) : (
                <p className="m-0 text-sm text-white/55">Some details did not load.</p>
              )}
            </div>

            <div className="mt-4 flex flex-wrap items-center gap-2 lg:mt-auto lg:pt-4">
              <Link
                href={nextAction.href}
                className="inline-flex h-9 items-center justify-center gap-1.5 rounded bg-[#5eead4] px-4 text-sm font-bold text-[#012a26] no-underline shadow-[0_6px_16px_-8px_rgba(94,234,212,0.6)] transition hover:bg-[#8ff3e1]"
              >
                <nextAction.icon className="h-4 w-4" aria-hidden /> {nextAction.label}
              </Link>
              <Link
                href="/owner/bookings"
                className="inline-flex h-9 items-center justify-center gap-1 rounded border border-solid border-white/15 bg-white/[0.03] px-3.5 text-sm font-semibold text-white/85 no-underline transition hover:border-white/30 hover:bg-white/[0.07] hover:text-white"
              >
                Bookings <ChevronRight className="h-4 w-4" aria-hidden />
              </Link>
            </div>
          </div>

          {/* Right: today's guests, or the next one. */}
          <div className="flex min-w-0 flex-col rounded border border-solid border-white/10 bg-white/[0.04] p-3">
            <div className="flex items-center justify-between gap-2">
              <p className="m-0 text-[11px] font-bold uppercase tracking-[0.12em] text-white/50">Today</p>
              {stays && <span className="text-[11px] font-semibold text-white/45">{stays.arrivingCount} in · {stays.departingCount} out</span>}
            </div>
            {loadingToday && !today ? (
              <div className="mt-2 space-y-1.5" aria-hidden>
                {[0, 1].map((i) => <div key={i} className="h-10 animate-pulse rounded bg-white/[0.06]" />)}
              </div>
            ) : !stays ? (
              <p className="m-0 mt-2 text-[13px] text-white/55">Could not load.</p>
            ) : agenda.length === 0 ? (
              nextArrival ? (
                <Link href="/owner/bookings" className="mt-1.5 flex items-center gap-2.5 rounded px-1.5 py-1.5 no-underline transition hover:bg-white/[0.06]">
                  <LogIn className="h-4 w-4 shrink-0 text-sky-200" aria-hidden />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold text-white">Next: {nextArrival.guestName ?? "Guest"}</span>
                    <span className="block truncate text-[11px] text-white/50">{nextArrival.propertyTitle ?? "Property"}</span>
                  </span>
                  <span className="shrink-0 text-[11px] font-semibold text-white/70">{nextWhen}</span>
                </Link>
              ) : (
                <div className="flex flex-1 flex-col items-center justify-center gap-2 py-4 text-center">
                  <span className="grid h-9 w-9 place-items-center rounded bg-white/[0.06] text-white/55">
                    <CalendarCheck className="h-4 w-4" aria-hidden />
                  </span>
                  <p className="m-0 text-[13px] text-white/65">No upcoming bookings</p>
                  <Link
                    href="/owner/properties/availability"
                    className="inline-flex h-7 items-center rounded border border-solid border-[#5eead4]/30 px-2.5 text-xs font-semibold text-[#a7f3e4] no-underline transition hover:bg-[#5eead4]/10"
                  >
                    Block dates
                  </Link>
                </div>
              )
            ) : (
              <ul className="m-0 mt-1.5 list-none p-0">
                {agenda.map((row) => {
                  const time = eatTime(row.at);
                  const out = row.kind === "out";
                  return (
                    <li key={`${row.kind}-${row.bookingReference}`}>
                      <Link
                        href={out ? `/owner/bookings/checked-in/${encodeURIComponent(row.bookingReference)}` : "/owner/bookings/validate"}
                        className="flex items-center gap-2.5 rounded px-1.5 py-1.5 no-underline transition hover:bg-white/[0.06]"
                      >
                        {out
                          ? <LogOut className={`h-4 w-4 shrink-0 ${row.overdue ? "text-rose-300" : "text-amber-200"}`} aria-hidden />
                          : <LogIn className="h-4 w-4 shrink-0 text-sky-200" aria-hidden />}
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-semibold text-white">{row.guestName ?? "Guest"}</span>
                          <span className="block truncate text-[11px] text-white/50">{row.propertyTitle ?? "Property"}{row.room ? ` · ${row.room}` : ""}</span>
                        </span>
                        <span className={`shrink-0 text-[11px] font-semibold ${row.overdue ? "text-rose-300" : "text-white/60"}`}>
                          {row.overdue ? "Overdue" : time ?? (out ? "Out" : "In")}
                        </span>
                      </Link>
                    </li>
                  );
                })}
                {agendaMore > 0 && (
                  <li>
                    <Link href="/owner/bookings" className="block px-1.5 pt-1 text-xs font-semibold text-[#a7f3e4] no-underline hover:underline">+{agendaMore} more</Link>
                  </li>
                )}
              </ul>
            )}
          </div>
        </div>

        {/* Four figures. Each opens the page where it is handled. */}
        <div className="grid grid-cols-2 border-0 border-t border-solid border-white/10 lg:grid-cols-4">
          {figures.map((figure, index) => {
            const Icon = figure.icon;
            return (
              <Link
                key={figure.label}
                href={figure.href}
                className={`group min-w-0 border-0 border-solid border-white/10 px-4 py-3 no-underline transition hover:bg-white/[0.04] sm:px-5 ${index % 2 === 1 ? "border-l" : ""} ${index >= 2 ? "border-t lg:border-t-0" : ""} ${index === 2 ? "lg:border-l" : ""}`}
              >
                <span className="flex items-center gap-2 text-[10.5px] font-bold uppercase tracking-[0.12em] text-white/45">
                  <span className={`grid h-6 w-6 shrink-0 place-items-center rounded transition ${figure.hot ? "bg-[#5eead4]/15 text-[#5eead4]" : "bg-white/[0.06] text-white/45 group-hover:text-white/70"}`}>
                    <Icon className="h-3.5 w-3.5" aria-hidden />
                  </span>
                  {figure.label}
                </span>
                {figure.ready ? (
                  <span className="mt-0.5 flex items-baseline gap-2">
                    <span className={`truncate text-lg font-extrabold tabular-nums ${figure.hot ? "text-white" : "text-white/35"}`}>{figure.value}</span>
                    {figure.note && <span className="truncate text-[11px] text-white/50">{figure.note}</span>}
                  </span>
                ) : loadingToday ? (
                  <span className="mt-1.5 block h-5 w-14 animate-pulse rounded bg-white/10" aria-hidden />
                ) : (
                  <span className="mt-0.5 block text-[13px] text-white/40">Could not load</span>
                )}
              </Link>
            );
          })}
        </div>
      </section>

      {/* ══════════════════════════════════════════════════════════════
          QUICK ACTIONS (plain cards, one brand mark per tile, no stripes)
      ══════════════════════════════════════════════════════════════ */}
      <div
        className={`grid grid-cols-2 gap-3 md:grid-cols-4 transition-all duration-700 ease-out delay-100 ${mounted ? "opacity-100 translate-y-0" : "opacity-0 translate-y-4"}`}
      >
        {[
          { href: "/owner/properties/approved", icon: Building2, label: "My properties", hint: "Listings, rooms and prices" },
          { href: "/owner/payouts", icon: Wallet, label: "My Payouts", hint: "Withdraw and track payments" },
          { href: "/owner/properties/availability", icon: CalendarCheck, label: "External bookings", hint: "Block dates booked elsewhere" },
          { href: "/owner/reports/overview", icon: TrendingUp, label: "Reports", hint: "Trends and insights" },
        ].map(({ href, icon: Icon, label, hint }) => (
          <Link
            key={href}
            href={href}
            className="group flex min-w-0 items-center gap-3 rounded-lg border border-solid border-slate-300/80 bg-white p-4 no-underline shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition hover:-translate-y-0.5 hover:border-[#02665e]/40 hover:shadow-[0_14px_32px_-22px_rgba(1,42,38,0.45)]"
          >
            <span className="grid h-11 w-11 shrink-0 place-items-center rounded-md bg-[#012a26] text-[#5eead4] transition group-hover:bg-[#02665e]">
              <Icon className="h-5 w-5" aria-hidden />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-bold text-slate-900">{label}</span>
              <span className="mt-0.5 block truncate text-xs text-slate-500">{hint}</span>
            </span>
            <ChevronRight className="hidden h-4 w-4 shrink-0 text-slate-300 transition group-hover:translate-x-0.5 group-hover:text-[#02665e] sm:block" aria-hidden />
          </Link>
        ))}
      </div>

      {/* ══════════════════════════════════════════════════════════════
          CHARTS (headline figure first, then the 14-day shape)
      ══════════════════════════════════════════════════════════════ */}
      <div
        className={`grid grid-cols-1 gap-4 md:grid-cols-2 transition-all duration-700 ease-out delay-200 ${mounted ? "opacity-100 translate-y-0" : "opacity-0 translate-y-4"}`}
      >
        {[
          {
            key: "net",
            title: "Net revenue",
            figure: `TZS ${fmtTZS(kpis.net)}`,
            empty: !series.some((s: any) => s.net > 0),
            emptyText: "No revenue in the last 14 days yet.",
          },
          {
            key: "bookings",
            title: "Bookings",
            figure: String(kpis.bookings),
            empty: !series.some((s: any) => s.bookings > 0),
            emptyText: "No bookings in the last 14 days yet.",
          },
        ].map((c) => (
          <section key={c.key} className="overflow-hidden rounded-lg border border-solid border-slate-300/80 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04),0_12px_32px_-24px_rgba(15,23,42,0.35)]">
            <div className="flex items-start justify-between gap-3 border-0 border-b border-solid border-slate-200 px-5 py-4">
              <div className="min-w-0">
                <p className="m-0 text-[11px] font-semibold text-slate-500">{c.title} · last 14 days</p>
                <p className="m-0 mt-1 truncate text-2xl font-bold tabular-nums text-slate-900">
                  {loadingOverview ? <span className="text-slate-300">...</span> : c.figure}
                </p>
              </div>
              <Link
                href="/owner/reports/overview"
                className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-solid border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 no-underline transition hover:border-[#02665e]/40 hover:text-[#02665e]"
              >
                Report <ChevronRight className="h-3.5 w-3.5" aria-hidden />
              </Link>
            </div>
            <div className="relative h-52 px-3 pb-3 pt-4">
              {c.empty && !loadingOverview ? (
                <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-2 text-center">
                  <p className="m-0 text-sm font-semibold text-slate-700">{c.emptyText}</p>
                  <Link href="/owner/bookings" className="text-xs font-semibold text-[#02665e] no-underline hover:underline">
                    See your bookings
                  </Link>
                </div>
              ) : null}
              <div className={c.empty && !loadingOverview ? "h-full opacity-30" : "h-full"}>
                <ResponsiveContainer>
                  {c.key === "net" ? (
                    <AreaChart data={series} margin={{ left: 0, right: 8, top: 6, bottom: 0 }}>
                      <defs>
                        <linearGradient id="netFill" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor="#02665e" stopOpacity={0.22} />
                          <stop offset="100%" stopColor="#02665e" stopOpacity={0.01} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid stroke="#eef2f1" vertical={false} />
                      <XAxis dataKey="key" tickFormatter={shortDay} tick={{ fill: "#94a3b8", fontSize: 10 }} axisLine={false} tickLine={false} minTickGap={16} />
                      <YAxis tick={{ fill: "#94a3b8", fontSize: 10 }} axisLine={false} tickLine={false} tickFormatter={(v: number) => `${Math.round(v / 1000)}k`} width={34} />
                      <Tooltip
                        contentStyle={{ backgroundColor: "#fff", border: "1px solid #e2e8f0", borderRadius: 10, fontSize: 12 }}
                        labelStyle={{ color: "#1e293b", fontWeight: 700 }}
                        labelFormatter={(l: any) => shortDay(String(l))}
                        formatter={(value: number) => [`TZS ${fmtTZS(value)}`, "Net"]}
                      />
                      <Area type="monotone" dataKey="net" stroke="#02665e" strokeWidth={2.25} fill="url(#netFill)" dot={false} activeDot={{ r: 4.5, fill: "#02665e" }} />
                    </AreaChart>
                  ) : (
                    <BarChart data={series} margin={{ left: 0, right: 8, top: 6, bottom: 0 }}>
                      <CartesianGrid stroke="#eef2f1" vertical={false} />
                      <XAxis dataKey="key" tickFormatter={shortDay} tick={{ fill: "#94a3b8", fontSize: 10 }} axisLine={false} tickLine={false} minTickGap={16} />
                      <YAxis allowDecimals={false} tick={{ fill: "#94a3b8", fontSize: 10 }} axisLine={false} tickLine={false} width={24} />
                      <Tooltip
                        cursor={{ fill: "rgba(2,102,94,0.06)" }}
                        contentStyle={{ backgroundColor: "#fff", border: "1px solid #e2e8f0", borderRadius: 10, fontSize: 12 }}
                        labelStyle={{ color: "#1e293b", fontWeight: 700 }}
                        labelFormatter={(l: any) => shortDay(String(l))}
                        formatter={(value: number) => [value, "Bookings"]}
                      />
                      <Bar dataKey="bookings" fill="#012a26" radius={[5, 5, 0, 0]} maxBarSize={22} />
                    </BarChart>
                  )}
                </ResponsiveContainer>
              </div>
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}

/** "2026-10-07" -> "07 Oct"; anything else is shown as given. */
function shortDay(key: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(key));
  if (!m) return String(key);
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  return `${m[3]} ${months[Number(m[2]) - 1] ?? ""}`;
}
