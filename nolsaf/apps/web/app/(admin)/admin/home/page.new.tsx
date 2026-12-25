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
// - /api/admin/revenue/series and /properties (IncomeCard), /api/admin/audits/recent

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, Building2, CalendarDays, Layers, Lock, Truck, UserRound, Wallet } from "lucide-react";

import { useAdminHomeKpis, useAdminMonitoring, useAdminPerformanceHighlights, useAdminRecentActivities } from "./adminHomeHooks";
import AdminBrief from "./AdminBrief";
import LeadersLine, { type HomeLeader } from "./LeadersLine";
import ActivityThread from "./ActivityThread";
import IncomeCard from "./IncomeCard";
import ActivityPanel, { type RevenueState } from "./ActivityPanel";
import { matchRegion } from "@/lib/tanzaniaActivity";
import { useSocket } from "@/hooks/useSocket";
import { adminRefOrId, useAdminHref } from "@/lib/adminRecordRefs";
import { useAdminNavCounts } from "@/lib/useAdminNavCounts";

type Stream = { key: string; label: string; nolsafRevenue: number; realizedCount: number };
type Revenue = RevenueState;
type RoomInventory = {
  totals: { roomsDeclared: number; propertiesWithRooms: number };
  topSeller: string | null;
  rows: Array<{ type: string; roomNights: number; sellThrough: number | null }>;
};

const humanize = (v: string) => String(v || "").replace(/[.]/g, "_").split(/_+/).filter(Boolean).map((t, i) => (i === 0 ? t.charAt(0).toUpperCase() + t.slice(1).toLowerCase() : t.toLowerCase())).join(" ") || "Activity";
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

function eatStamp() {
  const now = new Date();
  const timeZone = "Africa/Dar_es_Salaam";
  const day = now.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone }).replace(",", "");
  return `${day}, ${now.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone })} EAT`;
}

const QUEUE_ICON: Record<string, typeof Lock> = { listings: Building2, payouts: Wallet, exceptions: AlertTriangle, trips: Truck, longStayRequests: CalendarDays };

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
    { key: "payouts", count: Number(paymentsWaiting ?? 0), label: "Owner payouts to send", href: "/admin/payments?view=send", why: payoutsInProgress ? `Approved invoices, money not yet sent. ${plural(payoutsInProgress, "payout is", "payouts are")} already moving through Disbursements` : "Approved invoices, money not yet sent" },
    { key: "exceptions", count: Number(paymentExceptions ?? 0), label: "Payments to match", href: "/admin/payments?view=lost", why: "Money received that did not settle a booking" },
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

  return (
    <div id="admin-home" className="w-full min-w-0 space-y-4 px-1 pb-5 sm:px-2">
      <style>{`#admin-home, #admin-home * { box-sizing: border-box; }`}</style>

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
        {/* Income over time */}
        <IncomeCard nonce={nonce} />

        {/* Recent activity, grouped by day in EAT */}
        <ActivityThread items={activity} failed={activityFailed} onRetry={refreshRecentActivities} />
      </div>
    </div>
  );
}
