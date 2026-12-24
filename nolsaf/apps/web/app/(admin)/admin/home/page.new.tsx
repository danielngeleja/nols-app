"use client";

// Admin home. Built on what the strongest product dashboards share: a written brief
// first, one hero native to the business (here, the map of Tanzania), one money
// number explained by where it came from, and a ranked queue that explains itself.
//
// Every figure names its window. Sources:
// - /api/admin/summary: pending listings, bookings and owner invoices in the last 24h, online now
// - /api/admin/payments/summary, /api/admin/drivers/summary, /api/admin/users/summary
// - /api/admin/performance/highlights?days=30: leaders and bookings per region (map)
// - /api/admin/properties?status=PENDING: the listings waiting, with their region (map dots)
// - /api/admin/finance/overview: revenue by stream, behind the finance code (OTP grant)
// - /api/admin/revenue/series, /api/admin/audits/recent

import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import { AlertTriangle, ArrowRight, Building2, CalendarCheck, FileText, CalendarDays, ChevronRight, Layers, Lock, Truck, TrendingUp, UserRound, Wallet } from "lucide-react";

import { useAdminHomeKpis, useAdminMonitoring, useAdminPerformanceHighlights, useAdminRecentActivities } from "./adminHomeHooks";
import AdminBrief from "./AdminBrief";
import LeadersLine, { type HomeLeader } from "./LeadersLine";
import ActivityThread from "./ActivityThread";
import ActivityPanel, { type RevenueState } from "./ActivityPanel";
import { matchRegion } from "@/lib/tanzaniaActivity";
import { useSocket } from "@/hooks/useSocket";
import { adminRefOrId, useAdminHref } from "@/lib/adminRecordRefs";
import { useAdminNavCounts } from "@/lib/useAdminNavCounts";

const Chart = dynamic(() => import("../../../../components/Chart"), { ssr: false });

type RangeType = "hours" | "months" | "properties";
type Series = { labels: string[]; commission: number[]; subscription: number[] };
type Stream = { key: string; label: string; nolsafRevenue: number; realizedCount: number };
type Revenue = RevenueState;
type RoomInventory = {
  totals: { roomsDeclared: number; propertiesWithRooms: number };
  topSeller: string | null;
  rows: Array<{ type: string; roomNights: number; sellThrough: number | null }>;
};

const tsh = (v: number) => `TSh ${Math.round(Number(v) || 0).toLocaleString()}`;
const humanize = (v: string) => String(v || "").replace(/[.]/g, "_").split(/_+/).filter(Boolean).map((t, i) => (i === 0 ? t.charAt(0).toUpperCase() + t.slice(1).toLowerCase() : t.toLowerCase())).join(" ") || "Activity";
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

function eatStamp() {
  const now = new Date();
  const timeZone = "Africa/Dar_es_Salaam";
  const day = now.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone }).replace(",", "");
  return `${day}, ${now.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone })} EAT`;
}

const QUEUE_ICON: Record<string, typeof Lock> = { listings: Building2, payouts: Wallet, exceptions: AlertTriangle, trips: Truck, longStayRequests: CalendarDays };

/** Small line for one revenue stream; draws a flat baseline when there is nothing yet. */
function MiniLine({ values, color }: { values: number[]; color: string }) {
  const w = 120;
  const h = 22;
  if (values.length < 2) return <span className="block h-[22px]" aria-hidden />;
  const max = Math.max(1, ...values);
  const step = w / (values.length - 1);
  const pts = values.map((v, i) => `${(i * step).toFixed(1)},${(h - 2 - (v / max) * (h - 4)).toFixed(1)}`).join(" ");
  const lastY = h - 2 - (values[values.length - 1] / max) * (h - 4);
  return (
    <svg viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" className="block h-[22px] w-full overflow-visible" aria-hidden>
      <polygon points={`0,${h} ${pts} ${w},${h}`} fill={color} fillOpacity="0.08" />
      <polyline points={pts} fill="none" stroke={color} strokeWidth="1.6" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" className="brief-draw" />
      <circle cx={w} cy={lastY} r="2.2" fill={color} />
    </svg>
  );
}


function parseSeries(json: any): Series {
  if (Array.isArray(json)) {
    return {
      labels: json.map((r: any) => String(r?.label ?? "")),
      commission: json.map((r: any) => Number(r?.commission ?? r?.commission_total ?? 0)),
      subscription: json.map((r: any) => Number(r?.subscription ?? r?.subscription_total ?? 0)),
    };
  }
  return {
    labels: Array.isArray(json?.labels) ? json.labels.map(String) : [],
    commission: Array.isArray(json?.commission) ? json.commission.map((n: any) => Number(n || 0)) : [],
    subscription: Array.isArray(json?.subscription) ? json.subscription.map((n: any) => Number(n || 0)) : [],
  };
}

export default function AdminHomePage() {
  const recordHref = useAdminHref();
  const { socket } = useSocket(undefined, { enabled: true, joinDriverRoom: false });
  const [nonce, setNonce] = useState(0);
  const { monitoring } = useAdminMonitoring(nonce);
  const { activity, failed: activityFailed, refresh: refreshRecentActivities } = useAdminRecentActivities();
  const { driversPending, usersNew, paymentsWaiting, paymentExceptions, payoutsInProgress } = useAdminHomeKpis(nonce);
  const navCounts = useAdminNavCounts();
  const { highlights } = useAdminPerformanceHighlights(30);

  const [stamp, setStamp] = useState<string>("");
  const [pending, setPending] = useState<Array<{ title: string; regionName?: string | null; updatedAt?: string }>>([]);
  const [revenue, setRevenue] = useState<Revenue>({ state: "loading" });
  const [rangeType, setRangeType] = useState<RangeType>("months");
  const [hoursWindow, setHoursWindow] = useState(24);
  const [monthsWindow, setMonthsWindow] = useState(6);
  const [series, setSeries] = useState<Series | null>(null);
  const [hidden, setHidden] = useState<{ c: boolean; s: boolean }>({ c: false, s: false });
  const [rooms, setRooms] = useState<RoomInventory | null>(null);
  const refreshTimer = useRef<number | null>(null);

  // EAT clock, set after mount so server and client HTML match.
  useEffect(() => {
    setStamp(eatStamp());
    const t = window.setInterval(() => setStamp(eatStamp()), 60_000);
    return () => window.clearInterval(t);
  }, []);

  useEffect(() => {
    if (!socket) return;
    const schedule = () => {
      if (refreshTimer.current) window.clearTimeout(refreshTimer.current);
      refreshTimer.current = window.setTimeout(() => { setNonce((n) => n + 1); refreshRecentActivities(); }, 350);
    };
    socket.on("admin:invoice:paid", schedule);
    socket.on("admin:invoice:status", schedule);
    socket.on("admin:property:status", schedule);
    return () => {
      socket.off("admin:invoice:paid", schedule);
      socket.off("admin:invoice:status", schedule);
      socket.off("admin:property:status", schedule);
      if (refreshTimer.current) window.clearTimeout(refreshTimer.current);
    };
  }, [socket, refreshRecentActivities]);

  // Listings waiting for review, with their region, for the map and the queue.
  useEffect(() => {
    (async () => {
      try {
        const res = await fetch("/api/admin/properties?status=PENDING&pageSize=100&includeTotal=false", { credentials: "include" });
        const json = res.ok ? await res.json() : null;
        const items = Array.isArray(json?.items) ? json.items : [];
        setPending(items.map((p: any) => ({ title: String(p.title || "Untitled listing"), regionName: p.regionName ?? null, updatedAt: p.updatedAt })));
      } catch {
        setPending([]);
      }
    })();
  }, [nonce]);

  // Revenue by stream, 30 days. Platform revenue sits behind the finance code; plain
  // fetch so loading the home page never pops the code prompt by itself.
  const loadRevenue = useCallback(async () => {
    // A refresh keeps the last total on screen until the new one arrives.
    setRevenue((now) => (now.state === "ok" ? now : { state: "loading" }));
    try {
      const now = new Date();
      const q = new URLSearchParams({ from: new Date(now.getTime() - 30 * 86_400_000).toISOString(), to: now.toISOString() });
      const res = await fetch(`/api/admin/finance/overview?${q}`, { credentials: "include" });
      if (res.status === 403) {
        const body = await res.json().catch(() => ({}));
        setRevenue(body?.require2fa ? { state: "locked" } : { state: "error" });
        return;
      }
      if (!res.ok) { setRevenue({ state: "error" }); return; }
      const json = await res.json();
      const streams: Stream[] = (Array.isArray(json?.streams) ? json.streams : []).map((s: any) => ({
        key: String(s.key), label: String(s.label), nolsafRevenue: Number(s.nolsafRevenue || 0), realizedCount: Number(s.realizedCount || 0),
      }));
      setRevenue({ state: "ok", total: Number(json?.totals?.nolsafRevenue || 0), streams });
    } catch {
      setRevenue({ state: "error" });
    }
  }, []);
  useEffect(() => { void loadRevenue(); }, [loadRevenue, nonce]);
  useEffect(() => {
    const onGranted = () => void loadRevenue();
    window.addEventListener("finance-grant-granted", onGranted);
    return () => window.removeEventListener("finance-grant-granted", onGranted);
  }, [loadRevenue]);

  // Rooms declared on live listings and the top-selling room type, 30 days.
  // Same source as the dashboard's room inventory panel.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const now = new Date();
        const q = new URLSearchParams({ from: new Date(now.getTime() - 30 * 86_400_000).toISOString(), to: now.toISOString(), region: "ALL" });
        const res = await fetch(`/api/admin/stats/room-inventory?${q}`, { credentials: "include" });
        const json = res.ok ? await res.json() : null;
        if (!cancelled) setRooms(json?.totals ? json : null);
      } catch {
        if (!cancelled) setRooms(null);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [nonce]);

  // Revenue over time.
  useEffect(() => {
    (async () => {
      try {
        if (rangeType === "properties") {
          const res = await fetch(`/api/admin/revenue/properties?top=5`);
          if (!res.ok) throw new Error();
          const json = await res.json();
          const rows = (Array.isArray(json) ? json : []).map((it: any) => ({
            label: String(it.name ?? it.title ?? "Property"),
            commission: Number(it.commission ?? it.commission_total ?? it.commissionAmount ?? 0),
            subscription: Number(it.subscription ?? it.subscription_total ?? it.subscriptionAmount ?? 0),
          })).sort((a: any, b: any) => b.commission + b.subscription - (a.commission + a.subscription)).slice(0, 5);
          setSeries({ labels: rows.map((r: any) => r.label), commission: rows.map((r: any) => r.commission), subscription: rows.map((r: any) => r.subscription) });
          return;
        }
        const now = new Date();
        const interval = rangeType === "hours" ? "hour" : "month";
        const from = rangeType === "hours"
          ? new Date(now.getTime() - (Math.max(1, hoursWindow) - 1) * 3_600_000)
          : new Date(now.getFullYear(), now.getMonth() - (Math.max(1, monthsWindow) - 1), 1);
        const res = await fetch(`/api/admin/revenue/series?${new URLSearchParams({ from: from.toISOString(), to: now.toISOString(), interval })}`);
        if (!res.ok) throw new Error();
        setSeries(parseSeries(await res.json()));
      } catch {
        setSeries({ labels: [], commission: [], subscription: [] });
      }
    })();
  }, [rangeType, hoursWindow, monthsWindow, nonce]);

  // ── The queue: everything waiting on an admin, with why ──
  // Waiting listings, oldest first, with whole days waited (since their last update).
  const waitingListings = useMemo(
    () =>
      pending
        .map((p) => ({ ...p, days: p.updatedAt ? Math.max(0, Math.floor((Date.now() - new Date(p.updatedAt).getTime()) / 86_400_000)) : 0 }))
        .sort((a, b) => b.days - a.days),
    [pending],
  );
  const oldestPending = useMemo(() => {
    const dated = pending.filter((p) => p.updatedAt).sort((a, b) => new Date(a.updatedAt!).getTime() - new Date(b.updatedAt!).getTime());
    if (!dated.length) return null;
    const days = Math.max(0, Math.floor((Date.now() - new Date(dated[0].updatedAt!).getTime()) / 86_400_000));
    return { title: dated[0].title, days };
  }, [pending]);
  const pendingCount = monitoring?.pendingApprovals ?? pending.length;
  const queue = [
    {
      key: "listings", count: pendingCount, label: "Listings to review", href: "/admin/properties/previews",
      why: oldestPending ? `Oldest waiting ${oldestPending.days === 0 ? "since today" : plural(oldestPending.days, "day", "days")}: ${oldestPending.title}` : "New and edited listings",
    },
    { key: "payouts", count: Number(paymentsWaiting ?? 0), label: "Owner payouts to send", href: "/admin/payments", why: payoutsInProgress ? `Approved invoices, money not yet sent. ${plural(payoutsInProgress, "payout is", "payouts are")} already moving through Disbursements` : "Approved invoices, money not yet sent" },
    { key: "exceptions", count: Number(paymentExceptions ?? 0), label: "Payments to match", href: "/admin/payments", why: "Money received with no booking attached" },
    { key: "trips", count: Number(driversPending ?? 0), label: "Driver trips to settle", href: "/admin/drivers", why: "Completed trips not yet paid" },
    { key: "longStayRequests", count: Number(navCounts?.longStayRequests ?? 0), label: "Long stay requests", href: "/admin/long-stay/requests", why: "Sales partners asking to switch long stay on for an owner" },
  ];

  // ── The brief: what waits, one sentence at a time, and two quiet facts ──
  // A queue that was not read stays null, so the brief never says "all clear" by mistake.
  const read: Record<string, boolean> = {
    listings: Boolean(monitoring), payouts: paymentsWaiting != null, exceptions: paymentExceptions != null,
    trips: driversPending != null, longStayRequests: navCounts != null,
  };
  const briefQueues = queue.map((q) => ({ key: q.key, href: q.href, why: q.why, count: read[q.key] === false ? null : q.count }));
  const sold = (rooms?.rows ?? []).filter((r) => r.roomNights > 0).sort((a, b) => b.roomNights - a.roomNights).slice(0, 6);
  const topRoom = rooms?.topSeller ? rooms.rows.find((r) => r.type === rooms.topSeller) : null;
  const roomsFact = {
    href: "/admin#general-reports-page",
    title: rooms ? plural(rooms.totals.roomsDeclared, "room", "rooms") : "Rooms",
    note: !rooms ? "…" : rooms.topSeller ? `${rooms.topSeller} leads, 30 days` : sold.length ? "Sold in 30 days" : "None sold, 30 days",
    hint: rooms
      ? `Declared on ${plural(rooms.totals.propertiesWithRooms, "live property", "live properties")}${topRoom ? `. ${topRoom.type}: ${plural(topRoom.roomNights, "room-night", "room-nights")} in 30 days${topRoom.sellThrough == null ? "" : `, ${topRoom.sellThrough}% of its nights sold`}` : ""}`
      : undefined,
  };
  const topRegion = highlights?.mostBookedRegion && highlights.mostBookedRegion.bookings > 0 ? highlights.mostBookedRegion : null;
  const regionFact = topRegion
    ? { href: `/admin/bookings/insights?region=${encodeURIComponent(topRegion.regionName)}&days=30`, title: matchRegion(topRegion.regionName)?.name ?? humanize(topRegion.regionName), note: `${plural(topRegion.bookings, "booking", "bookings")}, 30 days`, hint: "The region with the most bookings" }
    : { href: "/admin/bookings", title: "Regions", note: highlights ? "No bookings, 30 days" : "…" };
  const hour = Number(new Date().toLocaleString("en-GB", { hour: "2-digit", hour12: false, timeZone: "Africa/Dar_es_Salaam" }));
  const greeting = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";

  const tp = highlights?.topProperty;
  // All bookings in the window, from the per-region rows behind the map.
  const windowBookings = (highlights?.regions ?? []).reduce((n, r) => n + (r.bookings || 0), 0);
  const part = (n: number, of: number) => (n > 0 && of > 0 ? Math.min(100, Math.round((n / of) * 100)) : null);
  const liked = (seen?: { reviews: number; saves: number }) =>
    [seen?.reviews ? plural(seen.reviews, "review", "reviews") : null, seen?.saves ? plural(seen.saves, "save", "saves") : null];
  const say = (...parts: Array<string | null | undefined>) => parts.filter(Boolean).join(", ");
  const bt = highlights?.bestPropertyType;
  const bo = highlights?.bestOwner;
  const bd = highlights?.bestDriver;
  const leaders: HomeLeader[] = [
    {
      key: "property", label: "Top property", icon: Building2, name: tp?.title ?? null, share: tp ? part(tp.bookings, windowBookings) : null, opens: "The first booking opens it",
      detail: tp ? say(plural(tp.bookings, "booking", "bookings"), matchRegion(tp.regionName)?.name ?? humanize(tp.regionName), ...liked(tp.interactionsBreakdown)) : "",
      rule: "Ranked by bookings, then reviews and saves",
      href: tp ? `/admin/bookings/insights?property=${encodeURIComponent(tp.propertyRef ?? adminRefOrId("property", tp.propertyId))}&days=30` : "/admin/properties/previews",
    },
    {
      key: "type", label: "Top type", icon: Layers, name: bt?.type ? humanize(bt.type) : null, share: bt ? part(bt.bookings, windowBookings) : null, opens: "The first booking opens it",
      detail: bt ? say(plural(bt.bookings, "booking", "bookings"), ...liked(bt.interactionsBreakdown)) : "", rule: "Ranked by bookings across all listings",
      href: bt ? `/admin/bookings/insights?type=${encodeURIComponent(bt.type)}&days=30` : "/admin/properties/previews",
    },
    {
      key: "owner", label: "Top owner", icon: UserRound, name: bo?.name ?? null, share: bo ? part(bo.bookings, bo.allBookings ?? 0) : null, opens: "The first invoice opens it",
      detail: bo ? `${plural(bo.bookings, "booking", "bookings")} on approved invoices` : "", rule: "Ranked by what NoLSAF earned on approved invoices",
      href: bo ? recordHref("owner", bo.ownerId) : "/admin/owners",
    },
    {
      key: "driver", label: "Top driver", icon: Truck, name: bd?.name ?? null, share: bd ? part(bd.bookings, bd.allBookings ?? 0) : null, opens: "The first invoice opens it",
      detail: bd ? `${plural(bd.bookings, "trip", "trips")} on approved invoices` : "", rule: "Ranked by what NoLSAF earned on approved invoices",
      href: bd ? recordHref("driver", bd.driverId) : "/admin/drivers",
    },
  ];

  const totalC = series ? series.commission.reduce((s, v) => s + v, 0) : 0;
  const totalS = series ? series.subscription.reduce((s, v) => s + v, 0) : 0;
  const hasSeries = Boolean(series && series.labels.length && totalC + totalS > 0);
  const unit = rangeType === "hours" ? "hour" : rangeType === "months" ? "month" : "property";
  const windowCaption = rangeType === "properties" ? "Top 5 properties by earnings" : rangeType === "hours" ? `Last ${hoursWindow} hours` : `Last ${monthsWindow} months, this month so far included`;
  const peak = useMemo(() => {
    if (!series || !hasSeries) return null;
    let at = 0;
    series.labels.forEach((_, i) => { if (series.commission[i] + series.subscription[i] > series.commission[at] + series.subscription[at]) at = i; });
    return { label: series.labels[at], value: series.commission[at] + series.subscription[at] };
  }, [series, hasSeries]);
  const totalAll = totalC + totalS;
  const avgPer = series && series.labels.length && totalAll > 0 ? totalAll / series.labels.length : 0;
  const perPoint = series ? series.labels.map((_, i) => (series.commission[i] ?? 0) + (series.subscription[i] ?? 0)) : [];
  // Latest point against the one before it, so the strip says which way money is moving.
  const lastPt = perPoint.length ? perPoint[perPoint.length - 1] : 0;
  const prevPt = perPoint.length > 1 ? perPoint[perPoint.length - 2] : 0;
  const trendPct = prevPt > 0 ? Math.round(((lastPt - prevPt) / prevPt) * 100) : null;
  const unitNow = rangeType === "hours" ? "This hour" : "This month so far";
  const unitPrev = rangeType === "hours" ? "the hour before" : "last month";
  const revenueStats: Array<{ key: string; label: string; value: string; dot?: string; note?: ReactNode; visual?: ReactNode }> = [
    {
      key: "c", label: "Commission", value: tsh(totalC), dot: "bg-[#02665e]",
      note: `${totalAll ? Math.round((totalC / totalAll) * 100) : 0}% of revenue`,
      visual: rangeType !== "properties" ? <MiniLine values={series?.commission ?? []} color="#02665e" /> : undefined,
    },
    {
      key: "s", label: "Subscription", value: tsh(totalS), dot: "bg-amber-600",
      note: `${totalAll ? Math.round((totalS / totalAll) * 100) : 0}% of revenue`,
      visual: rangeType !== "properties" ? <MiniLine values={series?.subscription ?? []} color="#d97706" /> : undefined,
    },
    {
      key: "b", label: `Best ${unit}`, value: peak ? tsh(peak.value) : "None yet", note: peak?.label,
      // Every point in the window as a tiny column; the best one is solid.
      visual: rangeType !== "properties" ? (
        <span className="flex h-5 items-end gap-px" aria-hidden>
          {perPoint.slice(-24).map((v, i, all) => <span key={i} className={`brief-rise-bar block flex-1 rounded-[1px] ${peak && v === peak.value ? "bg-[#02665e]" : "bg-[#02665e]/20"}`} style={{ height: `${Math.max(8, (v / Math.max(1, ...all)) * 100)}%`, animationDelay: `${i * 0.02}s` }} />)}
        </span>
      ) : undefined,
    },
    rangeType === "properties"
      ? { key: "p", label: "Commission share", value: `${totalAll ? Math.round((totalC / totalAll) * 100) : 0}%`, note: "of the top 5 properties' revenue",
          visual: <span className="flex h-1.5 overflow-hidden rounded-full bg-amber-500"><span className="brief-grow block h-full bg-[#02665e]" style={{ width: `${totalAll ? (totalC / totalAll) * 100 : 0}%` }} /></span> }
      : {
          key: "t", label: unitNow, value: tsh(lastPt),
          note: trendPct == null
            ? (lastPt > 0 ? `first income after a quiet ${unit}` : `average ${tsh(avgPer)} a ${unit}`)
            : (
              <span className={`inline-flex items-center gap-1 rounded px-1.5 py-px text-[10.5px] font-semibold tabular-nums ${trendPct > 0 ? "bg-emerald-50 text-emerald-700" : trendPct < 0 ? "bg-rose-50 text-rose-700" : "bg-neutral-100 text-neutral-600"}`}>
                {trendPct > 0 ? "▲" : trendPct < 0 ? "▼" : "="} {Math.abs(trendPct)}% vs {unitPrev}
              </span>
            ),
          visual: avgPer ? (
            <span className="block" title={`Average ${tsh(avgPer)} a ${unit}`}>
              <span className="relative block h-1.5 overflow-hidden rounded-full bg-neutral-100"><span className="brief-grow block h-full rounded-full bg-[#02665e]" style={{ width: `${Math.min(100, (lastPt / Math.max(peak?.value ?? 1, 1)) * 100)}%` }} /></span>
              <span className="mt-1 block text-[10px] text-neutral-400">Average {tsh(avgPer)} a {unit}</span>
            </span>
          ) : undefined,
        },
  ];
  // Nothing earned yet: show the road money takes instead of four empty totals.
  const revenueRoad = [
    { key: "bk", label: "Bookings, 30 days", value: windowBookings, icon: CalendarCheck, href: "/admin/bookings", hint: "paid stays create owner invoices" },
    { key: "iv", label: "Owner invoices, 24h", value: Number(monitoring?.invoicesReceived ?? 0), icon: FileText, href: "/admin/payments", hint: "approve them to earn commission" },
    { key: "pw", label: "Approved, not yet paid", value: Number(paymentsWaiting ?? 0), icon: Wallet, href: "/admin/payments", hint: "commission is booked on approval" },
  ];
  // The window's own ticks, built in EAT when the API sends no rows, so an empty chart still reads as time.
  const ghostLabels = useMemo(() => {
    if (rangeType === "properties") return [] as string[];
    if (series && series.labels.length) return series.labels;
    const now = Date.now();
    if (rangeType === "hours") {
      return Array.from({ length: hoursWindow }, (_, i) => new Date(now - (hoursWindow - 1 - i) * 3_600_000).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Africa/Dar_es_Salaam" }));
    }
    const d = new Date();
    return Array.from({ length: monthsWindow }, (_, i) => new Date(d.getFullYear(), d.getMonth() - (monthsWindow - 1 - i), 15).toLocaleDateString("en-GB", { month: "short", timeZone: "Africa/Dar_es_Salaam" }));
  }, [rangeType, series, hoursWindow, monthsWindow]);
  const axisLabels = ghostLabels.filter((_, i, all) => all.length <= 7 || i % Math.ceil(all.length / 6) === 0 || i === all.length - 1);
  const emptyTitle = rangeType === "properties"
    ? "No property has earned commission yet"
    : rangeType === "hours" ? `No income in the last ${hoursWindow} hours` : `No income in the last ${monthsWindow} months yet`;

  const CARD = "min-w-0 overflow-hidden rounded-2xl border border-solid border-neutral-200 bg-white";
  const LABEL = "m-0 text-[11px] font-semibold uppercase tracking-[0.1em] text-neutral-500";

  return (
    <div id="admin-home" className="w-full min-w-0 space-y-4 px-1 pb-5 sm:px-2">
      <style>{`#admin-home, #admin-home * { box-sizing: border-box; }
        @keyframes briefIn { from { opacity: 0; transform: translateY(8px); } to { opacity: 1; transform: none; } }
        @keyframes briefGrow { from { transform: scaleX(0); } }
        @keyframes briefBar { from { transform: scaleY(0); } }
        @keyframes briefDraw { from { stroke-dashoffset: 400; } to { stroke-dashoffset: 0; } }
        #admin-home .brief-draw { stroke-dasharray: 400; animation: briefDraw 1.1s cubic-bezier(.2,.8,.2,1) both; }
        @keyframes briefPop { from { opacity: 0; transform: scale(0.4); } }
        @keyframes briefPulse { 0% { box-shadow: 0 0 0 0 var(--pulse); } 70% { box-shadow: 0 0 0 7px transparent; } 100% { box-shadow: 0 0 0 0 transparent; } }
        #admin-home .brief-card { animation: briefIn .45s cubic-bezier(.2,.8,.2,1) both; }
        #admin-home .brief-grow { transform-origin: left; animation: briefGrow .8s cubic-bezier(.2,.8,.2,1) both; }
        #admin-home .brief-rise-bar { transform-origin: bottom; animation: briefBar .7s cubic-bezier(.2,.8,.2,1) both; }
        #admin-home .brief-pop { animation: briefPop .4s cubic-bezier(.3,1.4,.5,1) both; }
        #admin-home .brief-pulse { animation: briefPulse 2.2s ease-out infinite; }
        @media (prefers-reduced-motion: reduce) { #admin-home .brief-card, #admin-home .brief-grow, #admin-home .brief-rise-bar, #admin-home .brief-pop, #admin-home .brief-pulse, #admin-home .brief-draw { animation: none !important; stroke-dasharray: none; } }`}</style>

      <AdminBrief
        greeting={greeting} stamp={stamp} queues={briefQueues} icons={QUEUE_ICON}
        rooms={roomsFact} bars={sold.map((r) => (r.roomNights / sold[0].roomNights) * 100)} region={regionFact}
        onRefresh={() => { setNonce((n) => n + 1); refreshRecentActivities(); }}
      />

      <ActivityPanel
        days={highlights?.windowDays ?? 30} regions={highlights ? highlights.regions ?? [] : null}
        waiting={waitingListings} waitingCount={pendingCount} waitingHref="/admin/properties/previews"
        revenue={revenue} onRetryRevenue={() => void loadRevenue()}
        counts={[
          { key: "bookings", value: monitoring?.bookings, label: "bookings, 24h", hint: windowBookings ? `The average is ${(windowBookings / (highlights?.windowDays ?? 30)).toFixed(1)} a day` : undefined },
          { key: "invoices", value: monitoring?.invoicesReceived, label: "owner invoices, 24h" },
          { key: "customers", value: usersNew, label: "new customers, 7 days" },
          { key: "online", value: monitoring?.activeSessions, label: "online now", hint: "Signed-in sessions", live: true },
        ]}
      />

      <LeadersLine days={highlights?.windowDays ?? 30} leaders={leaders} ready={Boolean(highlights)} />

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        {/* Revenue over time */}
        <section className={CARD} aria-label="Revenue over time">
          <div className="flex flex-wrap items-center justify-between gap-3 border-0 border-b border-solid border-neutral-100 px-5 pt-3">
            <div className="flex min-w-0 items-center gap-2.5 pb-3">
              <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-[#02665e]/10 text-[#02665e]"><TrendingUp className="h-4 w-4" aria-hidden /></span>
              <div className="min-w-0">
                <p className={LABEL}>Commission and subscriptions</p>
                <p className="m-0 mt-0.5 truncate text-[11px] text-neutral-500">{windowCaption}</p>
              </div>
            </div>
            <nav className="flex gap-5 self-end" role="tablist" aria-label="Revenue range">
              {([["months", "Months"], ["hours", "Hours"], ["properties", "Top properties"]] as const).map(([k, label]) => (
                <button key={k} type="button" role="tab" aria-selected={rangeType === k} onClick={() => setRangeType(k)}
                  className={`-mb-px cursor-pointer border-0 border-b-2 border-solid bg-transparent px-0 pb-2.5 pt-1 text-[13px] font-semibold transition-colors [font-family:inherit] ${rangeType === k ? "border-[#02665e] text-neutral-900" : "border-transparent text-neutral-500 hover:text-neutral-800"}`}>{label}</button>
              ))}
            </nav>
          </div>

          <div className="flex flex-wrap items-end justify-between gap-3 px-5 pt-4">
            <div className="min-w-0">
              <div className="flex flex-wrap items-baseline gap-2">
                <p className={`m-0 text-[30px] font-semibold leading-none tabular-nums tracking-tight ${series && totalAll === 0 ? "text-neutral-300" : "text-neutral-950"}`}>{series ? tsh(totalAll) : "…"}</p>
                {series && rangeType !== "properties" && trendPct != null ? (
                  <span className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-semibold tabular-nums ${trendPct > 0 ? "bg-emerald-50 text-emerald-700" : trendPct < 0 ? "bg-rose-50 text-rose-700" : "bg-neutral-100 text-neutral-600"}`}>
                    {trendPct > 0 ? "▲" : trendPct < 0 ? "▼" : "="} {Math.abs(trendPct)}% vs {unitPrev}
                  </span>
                ) : null}
              </div>
              <div className="mt-2.5 flex flex-wrap gap-1.5">
                {([["c", "Commission", totalC, "#02665e"], ["s", "Subscription", totalS, "#d97706"]] as const).map(([k, label, v, color]) => {
                  const off = hidden[k];
                  return (
                    <button key={k} type="button" aria-pressed={!off} onClick={() => setHidden((h) => ({ ...h, [k]: !h[k] }))} title={off ? `Show ${label.toLowerCase()}` : `Hide ${label.toLowerCase()}`}
                      className={`inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-full border border-solid px-2.5 text-[11.5px] font-medium transition [font-family:inherit] ${off ? "border-neutral-200 bg-white text-neutral-400" : "border-neutral-200 bg-neutral-50 text-neutral-700 hover:border-neutral-300"}`}>
                      <span className="h-2 w-2 rounded-full transition-opacity" style={{ background: color, opacity: off ? 0.3 : 1 }} aria-hidden />
                      <span className={off ? "line-through" : ""}>{label}</span>
                      <span className="font-semibold tabular-nums text-neutral-900">{tsh(v)}</span>
                    </button>
                  );
                })}
              </div>
            </div>
            {rangeType !== "properties" ? (
              <div className="inline-flex rounded-lg border border-solid border-neutral-200 p-0.5" role="group" aria-label="Window">
                {(rangeType === "hours" ? [6, 24, 48] : [3, 6, 12]).map((n) => {
                  const on = rangeType === "hours" ? hoursWindow === n : monthsWindow === n;
                  return (
                    <button key={n} type="button" aria-pressed={on} onClick={() => (rangeType === "hours" ? setHoursWindow(n) : setMonthsWindow(n))}
                      className={`h-7 min-w-9 cursor-pointer rounded-md border-0 px-2 text-xs font-semibold tabular-nums transition [font-family:inherit] ${on ? "bg-[#02665e] text-white" : "bg-transparent text-neutral-500 hover:bg-neutral-50 hover:text-neutral-800"}`}>
                      {n}{rangeType === "hours" ? "h" : "m"}
                    </button>
                  );
                })}
              </div>
            ) : null}
          </div>

          <div className="px-5 pb-5 pt-3">
            <div className="relative h-56">
              {series === null ? (
                <div className="h-full animate-pulse rounded-xl bg-neutral-100" />
              ) : hasSeries ? (
                <div className="brief-card h-full">
                  <Chart
                    type={rangeType === "properties" ? "bar" : "line"}
                    data={{
                      labels: series.labels,
                      datasets: [
                        {
                          label: "Commission", data: series.commission, hidden: hidden.c, borderColor: "#02665e", tension: 0.35, borderWidth: 2.2, pointRadius: 0, pointHoverRadius: 4, pointHoverBackgroundColor: "#02665e", pointHoverBorderColor: "#fff", pointHoverBorderWidth: 2,
                          fill: rangeType !== "properties", borderRadius: 6, maxBarThickness: 36,
                          backgroundColor: rangeType === "properties" ? "rgba(2,102,94,0.8)" : (ctx: any) => {
                            const area = ctx.chart?.chartArea;
                            if (!area) return "rgba(2,102,94,0.08)";
                            const g = ctx.chart.ctx.createLinearGradient(0, area.top, 0, area.bottom);
                            g.addColorStop(0, "rgba(2,102,94,0.22)");
                            g.addColorStop(1, "rgba(2,102,94,0)");
                            return g;
                          },
                        },
                        { label: "Subscription", data: series.subscription, hidden: hidden.s, borderColor: "#d97706", backgroundColor: rangeType === "properties" ? "rgba(217,119,6,0.7)" : "rgba(217,119,6,0.05)", tension: 0.35, borderWidth: 2, borderDash: rangeType === "properties" ? undefined : [5, 4], pointRadius: 0, pointHoverRadius: 4, pointHoverBackgroundColor: "#d97706", pointHoverBorderColor: "#fff", pointHoverBorderWidth: 2, fill: false, borderRadius: 6, maxBarThickness: 36 },
                      ],
                    }}
                    options={{
                      responsive: true,
                      maintainAspectRatio: false,
                      animation: { duration: 900, easing: "easeOutQuart" },
                      interaction: { mode: "index", intersect: false },
                      plugins: {
                        legend: { display: false },
                        tooltip: {
                          backgroundColor: "#0b2420", padding: 10, cornerRadius: 8, boxPadding: 4, usePointStyle: true,
                          titleFont: { weight: 600 }, bodyFont: { size: 12 },
                          callbacks: { label: (c: any) => ` ${c.dataset.label}: ${tsh(Number(c.parsed?.y ?? 0))}` },
                        },
                      },
                      scales: {
                        y: { beginAtZero: true, border: { display: false }, grid: { color: "rgba(15,23,42,0.06)", drawTicks: false }, ticks: { color: "rgba(115,115,115,0.8)", padding: 8, maxTicksLimit: 4, font: { size: 10 }, callback: (v: any) => { const n = Number(v); return n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${Math.round(n / 1e3)}k` : String(n); } } },
                        x: { border: { display: false }, grid: { display: false }, ticks: { color: "rgba(82,82,82,0.8)", autoSkip: true, maxRotation: 0, font: { size: 11 }, callback: (v: any) => { const t = String(series.labels[Number(v)] ?? v); return t.length > 14 ? `${t.slice(0, 13)}…` : t; } } },
                      },
                    }}
                  />
                </div>
              ) : (
                // Nothing earned: a ghost of the chart on the real window, a flat line drawing to "now".
                <div className="flex h-full flex-col">
                  <div className="relative min-h-0 flex-1">
                    <svg viewBox="0 0 600 160" preserveAspectRatio="none" className="absolute inset-0 h-full w-full" aria-hidden>
                      {[30, 70, 110].map((y) => <line key={y} x1="0" x2="600" y1={y} y2={y} stroke="#eef0f0" strokeWidth="1" vectorEffect="non-scaling-stroke" />)}
                      <path d="M0 150 C 120 150, 200 120, 300 118 S 480 70, 600 40" fill="none" stroke="#02665e" strokeOpacity="0.12" strokeWidth="2" strokeDasharray="6 6" vectorEffect="non-scaling-stroke" />
                      <line x1="0" x2="600" y1="150" y2="150" stroke="#02665e" strokeWidth="2" vectorEffect="non-scaling-stroke" className="brief-draw" strokeLinecap="round" />
                    </svg>
                    <span className="absolute bottom-[3px] right-0 flex translate-x-1/2 items-center" aria-hidden>
                      <span className="brief-pulse block h-2.5 w-2.5 rounded-full bg-[#02665e] ring-2 ring-white" style={{ "--pulse": "rgba(2,102,94,0.45)" } as CSSProperties} />
                    </span>
                    <div className="absolute inset-0 grid place-items-center">
                      <div className="brief-card rounded-xl border border-solid border-neutral-200 bg-white/95 px-4 py-3 text-center shadow-[0_10px_30px_-18px_rgba(2,102,94,0.45)]" style={{ animationDelay: ".2s" }}>
                        <p className="m-0 text-sm font-semibold text-neutral-900">{emptyTitle}</p>
                        <p className="m-0 mt-1 max-w-[320px] text-xs leading-5 text-neutral-500">Commission lands when an owner invoice is approved. Subscriptions land when a plan is paid.</p>
                        <Link href="/admin/payments" className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-[#02665e] no-underline hover:underline">Review owner invoices <ArrowRight className="h-3.5 w-3.5" aria-hidden /></Link>
                      </div>
                    </div>
                  </div>
                  {axisLabels.length ? (
                    <div className="mt-2 flex justify-between gap-2 text-[11px] text-neutral-400">
                      {axisLabels.map((t, i) => <span key={i} className={`truncate ${i === axisLabels.length - 1 ? "font-semibold text-[#02665e]" : ""}`}>{i === axisLabels.length - 1 ? "Now" : t}</span>)}
                    </div>
                  ) : null}
                </div>
              )}
            </div>
            {series === null ? (
              <div className="mt-4 h-[84px] animate-pulse rounded-xl bg-neutral-100" />
            ) : totalAll === 0 ? (
              <div className="mt-4 rounded-xl border border-solid border-neutral-200 p-3">
                <p className="m-0 flex items-center gap-1.5 text-[11px] font-semibold text-neutral-500"><TrendingUp className="h-3.5 w-3.5 text-[#02665e]" aria-hidden />How revenue reaches this chart</p>
                <ol className="m-0 mt-2.5 grid list-none grid-cols-1 gap-2 p-0 sm:grid-cols-3">
                  {revenueRoad.map((r, i) => {
                    const Icon = r.icon;
                    const on = r.value > 0;
                    return (
                      <li key={r.key} className="brief-card relative min-w-0" style={{ animationDelay: `${i * 0.08}s` }}>
                        <Link href={r.href} className={`group flex h-full items-center gap-2.5 rounded-lg border border-solid px-2.5 py-2 no-underline transition hover:-translate-y-0.5 hover:no-underline ${on ? "border-emerald-200 bg-emerald-50/50" : "border-neutral-200 bg-neutral-50/60"}`}>
                          <span className={`relative grid h-8 w-8 shrink-0 place-items-center rounded-md ${on ? "bg-[#02665e] text-white" : "bg-white text-neutral-400"}`}>
                            <Icon className="h-4 w-4" aria-hidden />
                            <span className="absolute -left-1 -top-1 grid h-4 w-4 place-items-center rounded-full bg-white text-[9px] font-bold tabular-nums text-neutral-500 ring-1 ring-neutral-200">{i + 1}</span>
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="flex items-baseline gap-1.5"><span className={`text-[17px] font-semibold tabular-nums leading-none ${on ? "text-neutral-950" : "text-neutral-300"}`}>{r.value}</span><span className="truncate text-[11px] font-medium text-neutral-600">{r.label}</span></span>
                            <span className="mt-0.5 block truncate text-[10.5px] text-neutral-400">{r.hint}</span>
                          </span>
                          {i < revenueRoad.length - 1 ? <ChevronRight className="absolute -right-2.5 top-1/2 hidden h-4 w-4 -translate-y-1/2 text-neutral-300 sm:block" aria-hidden /> : null}
                        </Link>
                      </li>
                    );
                  })}
                </ol>
              </div>
            ) : (
              <dl className="m-0 mt-4 grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-solid border-neutral-200 bg-neutral-200 sm:grid-cols-4">
                {revenueStats.map((st, i) => (
                  <div key={st.key} className="brief-card min-w-0 bg-white px-3 py-3 transition-colors hover:bg-neutral-50/70" style={{ animationDelay: `${i * 0.06}s` }}>
                    <dt className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-[0.1em] text-neutral-400">
                      {st.dot ? <span className={`h-2 w-2 rounded-full ${st.dot}`} aria-hidden /> : null}{st.label}
                    </dt>
                    <dd className="m-0 mt-1 truncate text-[15px] font-semibold tabular-nums leading-tight text-neutral-900">{st.value}</dd>
                    {st.note ? <dd className="m-0 mt-0.5 truncate text-[10.5px] text-neutral-500">{st.note}</dd> : null}
                    {st.visual ? <dd className="m-0 mt-2">{st.visual}</dd> : null}
                  </div>
                ))}
              </dl>
            )}
          </div>
        </section>

        {/* Recent activity, grouped by day in EAT */}
        <ActivityThread items={activity} failed={activityFailed} onRetry={refreshRecentActivities} />
      </div>
    </div>
  );
}
