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
// - /api/admin/revenue/series, /api/admin/audits

import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import { Activity, AlertTriangle, ArrowRight, BedDouble, Bell, Building2, CalendarCheck, Compass, FileText, KeyRound, Radio, Repeat, ShieldCheck, UserPlus, Users, CalendarDays, CheckCircle2, ChevronLeft, ChevronRight, Heart, Layers, Lock, MapPin, RefreshCw, ShieldAlert, Star, Trophy, Truck, TrendingUp, UserCog, UserRound, Wallet } from "lucide-react";

import { useAdminHomeKpis, useAdminMonitoring, useAdminPerformanceHighlights, useAdminRecentActivities } from "./adminHomeHooks";
import TanzaniaMap, { matchRegion, type PendingListing } from "./TanzaniaMap";
import { useSocket } from "@/hooks/useSocket";
import { adminRefOrId, useAdminHref } from "@/lib/adminRecordRefs";
import { useAdminNavCounts } from "@/lib/useAdminNavCounts";

const Chart = dynamic(() => import("../../../../components/Chart"), { ssr: false });

type RangeType = "hours" | "months" | "properties";
type Series = { labels: string[]; commission: number[]; subscription: number[] };
type Stream = { key: string; label: string; nolsafRevenue: number; realizedCount: number };
type Revenue = { state: "loading" } | { state: "locked" } | { state: "error" } | { state: "ok"; total: number; streams: Stream[] };
type RoomInventory = {
  totals: { roomsDeclared: number; propertiesWithRooms: number };
  topSeller: string | null;
  rows: Array<{ type: string; roomNights: number; sellThrough: number | null }>;
};

const tsh = (v: number) => `TSh ${Math.round(Number(v) || 0).toLocaleString()}`;
const humanize = (v: string) => String(v || "").replace(/[.]/g, "_").split(/_+/).filter(Boolean).map((t, i) => (i === 0 ? t.charAt(0).toUpperCase() + t.slice(1).toLowerCase() : t.toLowerCase())).join(" ") || "Activity";
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

function eatStamp() {
  return new Date().toLocaleString("en-GB", { weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit", timeZone: "Africa/Dar_es_Salaam" }) + " EAT";
}

/** Icon for a revenue stream, read from its label. */
function streamIcon(label: string) {
  const l = label.toLowerCase();
  if (l.includes("tour")) return Compass;
  if (l.includes("transport") || l.includes("driver")) return Truck;
  if (l.includes("group")) return Users;
  if (l.includes("subscri")) return Repeat;
  return BedDouble;
}

const QUEUE_ICON: Record<string, typeof Lock> = { listings: Building2, payouts: Wallet, exceptions: AlertTriangle, trips: Truck, longStayRequests: CalendarDays };

/** Ring showing how many queues are empty. */
function QueueRing({ done, total }: { done: number; total: number }) {
  const r = 22;
  const c = 2 * Math.PI * r;
  const pct = total ? done / total : 1;
  const clear = done === total;
  return (
    <span className="relative grid h-14 w-14 shrink-0 place-items-center" aria-hidden>
      <svg viewBox="0 0 56 56" className="absolute inset-0 h-full w-full -rotate-90">
        <circle cx="28" cy="28" r={r} fill="none" stroke="#f1f5f4" strokeWidth="5" />
        <circle cx="28" cy="28" r={r} fill="none" stroke={clear ? "#10b981" : "#f59e0b"} strokeWidth="5" strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - pct)} className="brief-ring" style={{ "--ring": `${c}` } as CSSProperties} />
      </svg>
      {clear ? <CheckCircle2 className="brief-pop h-5 w-5 text-emerald-600" style={{ animationDelay: ".5s" }} /> : <span className="text-[12px] font-bold tabular-nums text-neutral-800">{done}/{total}</span>}
    </span>
  );
}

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

function relTime(iso?: string | null) {
  if (!iso) return "";
  const sec = Math.round((Date.now() - new Date(iso).getTime()) / 1000);
  if (!Number.isFinite(sec)) return "";
  if (sec < 45) return "just now";
  if (sec < 3600) return `${Math.round(sec / 60)}m ago`;
  if (sec < 86400) return `${Math.round(sec / 3600)}h ago`;
  if (sec < 7 * 86400) return `${Math.round(sec / 86400)}d ago`;
  return new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "Africa/Dar_es_Salaam" });
}

function auditDetail(details: unknown) {
  let d: any = details;
  if (typeof d === "string") { try { d = JSON.parse(d); } catch { return d.slice(0, 80); } }
  if (!d || typeof d !== "object") return "";
  const status = d.toStatus ?? d.status ?? d.result ?? "";
  const now = status ? `, now ${humanize(String(status)).toLowerCase()}` : "";
  if (d.propertyId) return `Property${now}`;
  if (d.invoiceId) return `Invoice${now}`;
  if (d.bookingId) return `Booking${now}`;
  if (typeof d.reason === "string") return d.reason.slice(0, 80);
  return "";
}

function auditKind(action: unknown) {
  const a = String(action ?? "").toUpperCase();
  if (a.includes("REJECT") || a.includes("SUSPEND") || a.includes("FAIL")) return { icon: ShieldAlert, tone: "bg-rose-50 text-rose-600" };
  if (a.includes("IMPERSONAT")) return { icon: UserCog, tone: "bg-violet-50 text-violet-600" };
  if (a.includes("NOTIFY") || a.includes("NOTIFICATION") || a.includes("MESSAGE")) return { icon: Bell, tone: "bg-sky-50 text-sky-600" };
  if (a.startsWith("INVOICE_") || a.includes("PAYMENT") || a.includes("PAYOUT")) return { icon: Wallet, tone: "bg-amber-50 text-amber-700" };
  if (a.startsWith("PROPERTY_") || a.includes("APPROVE")) return { icon: Building2, tone: "bg-emerald-50 text-emerald-700" };
  return { icon: Activity, tone: "bg-neutral-100 text-neutral-500" };
}

const eatDay = (iso: string | number | Date) => new Date(iso).toLocaleDateString("en-CA", { timeZone: "Africa/Dar_es_Salaam" });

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
  const { monitoring } = useAdminMonitoring();
  const { recentActivities, refresh: refreshRecentActivities } = useAdminRecentActivities();
  const { driversPending, usersNew, paymentsWaiting, paymentExceptions, payoutsInProgress } = useAdminHomeKpis();
  const navCounts = useAdminNavCounts();
  const { highlights } = useAdminPerformanceHighlights(30);

  const [stamp, setStamp] = useState<string>("");
  const [pending, setPending] = useState<Array<PendingListing & { updatedAt?: string }>>([]);
  const [revenue, setRevenue] = useState<Revenue>({ state: "loading" });
  const [region, setRegion] = useState<string | null>(null);
  const [rangeType, setRangeType] = useState<RangeType>("months");
  const [hoursWindow, setHoursWindow] = useState(24);
  const [monthsWindow, setMonthsWindow] = useState(6);
  const [series, setSeries] = useState<Series | null>(null);
  const [hidden, setHidden] = useState<{ c: boolean; s: boolean }>({ c: false, s: false });
  const [rooms, setRooms] = useState<RoomInventory | null>(null);
  const [nonce, setNonce] = useState(0);
  const refreshTimer = useRef<number | null>(null);
  const briefRail = useRef<HTMLDivElement | null>(null);
  const [briefScroll, setBriefScroll] = useState({ overflow: false, start: true, end: true });

  const updateBriefScroll = useCallback(() => {
    const rail = briefRail.current;
    if (!rail) return;
    const overflow = rail.scrollWidth > rail.clientWidth + 2;
    const next = {
      overflow,
      start: rail.scrollLeft <= 2,
      end: rail.scrollLeft + rail.clientWidth >= rail.scrollWidth - 2,
    };
    setBriefScroll((current) => current.overflow === next.overflow && current.start === next.start && current.end === next.end ? current : next);
  }, []);

  const scrollBrief = (direction: -1 | 1) => {
    const rail = briefRail.current;
    if (!rail) return;
    rail.scrollBy({ left: direction * rail.clientWidth * 0.8, behavior: "smooth" });
  };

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
    setRevenue({ state: "loading" });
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
    { key: "payouts", count: Number(paymentsWaiting ?? 0), label: "Owner payouts to send", href: "/admin/payments", why: "Approved invoices, money not yet sent" },
    { key: "exceptions", count: Number(paymentExceptions ?? 0), label: "Payments to match", href: "/admin/payments", why: "Money received with no booking attached" },
    { key: "trips", count: Number(driversPending ?? 0), label: "Driver trips to settle", href: "/admin/drivers", why: "Completed trips not yet paid" },
    { key: "longStayRequests", count: Number(navCounts?.longStayRequests ?? 0), label: "Long stay requests", href: "/admin/long-stay/requests", why: "Sales partners asking to switch long stay on for an owner" },
  ];
  const live = queue.filter((q) => q.count > 0).sort((a, b) => b.count - a.count);
  const clear = queue.filter((q) => q.count === 0);
  const queueReady = Boolean(monitoring) && paymentsWaiting != null;

  // ── The brief: four fixed cells, none repeating the map below ──
  // Only the first cell carries colour (amber: something waits on you, green: clear),
  // so colour always means "act or relax". The other three are plain facts, each
  // linked to where it is explained.
  type BriefCard = { key: string; label: string; value: string; caption: string; tone: "amber" | "green" | "plain"; href: string; icon: typeof Lock; visual?: ReactNode };
  const brief = useMemo<BriefCard[] | null>(() => {
    if (!monitoring) return null;
    const META: Record<string, [string, string, typeof Lock]> = {
      listings: ["listing to review", "listings to review", Building2],
      payouts: ["owner payout to send", "owner payouts to send", Wallet],
      exceptions: ["payment to match", "payments to match", AlertTriangle],
      trips: ["driver trip to settle", "driver trips to settle", Truck],
      longStayRequests: ["long stay request", "long stay requests", CalendarDays],
    };
    const waiting = live.reduce((sum, q) => sum + q.count, 0);
    const first = live[0];
    // A queue row without wording here still renders (generic words), never crashes the page.
    const meta = first ? META[first.key] ?? ["item waiting", "items waiting", AlertTriangle] as [string, string, typeof Lock] : null;
    const needs: BriefCard = first && meta
      ? {
          key: "needs", label: "Needs you", value: `${waiting} waiting`,
          caption: `${plural(first.count, meta[0], meta[1])}${live.length > 1 ? `, and ${live.length - 1} more ${live.length === 2 ? "kind" : "kinds"}` : ""}`,
          tone: "amber", href: first.href, icon: meta[2],
          // One segment per waiting queue, sized by how much it holds.
          visual: (
            <span className="brief-track flex h-1.5 gap-0.5" aria-hidden>
              {live.map((q, i) => <span key={q.key} title={`${q.label}: ${q.count}`} className={`brief-grow block h-full rounded-full ${i === 0 ? "bg-amber-500" : i === 1 ? "bg-amber-400" : "bg-amber-300"}`} style={{ flexGrow: q.count, animationDelay: `${0.15 + i * 0.08}s` }} />)}
            </span>
          ),
        }
      : {
          key: "needs", label: "Needs you", value: "All clear", caption: `all ${clear.length} queues are empty`, tone: "green", href: "/admin/properties/previews", icon: CheckCircle2,
          visual: (
            <span className="flex items-center gap-1" aria-hidden>
              {clear.map((q, i) => <span key={q.key} title={q.label} className="brief-pop h-1.5 flex-1 rounded-full bg-emerald-400" style={{ animationDelay: `${0.15 + i * 0.07}s` }} />)}
            </span>
          ),
        };

    const roomsHref = "/admin#general-reports-page";
    const t = rooms?.totals;
    const roomsCard: BriefCard = {
      key: "rooms", label: "Room inventory", tone: "plain", href: roomsHref, icon: BedDouble,
      value: t ? plural(t.roomsDeclared, "room", "rooms") : "…",
      caption: t ? `declared on ${plural(t.propertiesWithRooms, "live property", "live properties")}` : "rooms on live listings",
      // Room-nights sold per room type in 30 days, so the stock reads against demand.
      visual: rooms && rooms.rows.some((r) => r.roomNights > 0) ? (() => {
        const rows = [...rooms.rows].sort((a, b) => b.roomNights - a.roomNights).slice(0, 8);
        const max = Math.max(1, ...rows.map((r) => r.roomNights));
        return (
          <span className="flex h-5 items-end gap-[3px]" aria-hidden>
            {rows.map((r, i) => <span key={r.type} title={`${r.type}: ${plural(r.roomNights, "room-night", "room-nights")} in 30 days`} className="brief-rise-bar block w-2.5 rounded-sm bg-[#02665e]/70" style={{ height: `${Math.max(12, (r.roomNights / max) * 100)}%`, animationDelay: `${0.15 + i * 0.05}s` }} />)}
          </span>
        );
      })() : undefined,
    };
    const topRow = rooms?.topSeller ? rooms.rows.find((r) => r.type === rooms.topSeller) : null;
    const sellerCard: BriefCard = {
      key: "seller", label: "Top room type, 30 days", tone: "plain", href: roomsHref, icon: TrendingUp,
      value: rooms ? (topRow?.type ?? "No sales yet") : "…",
      caption: topRow
        ? `${topRow.sellThrough == null ? "" : `${topRow.sellThrough}% sell-through, `}${plural(topRow.roomNights, "room-night", "room-nights")}`
        : "no rooms occupied in 30 days",
      visual: topRow?.sellThrough != null ? (
        <span className="brief-track block h-1.5 overflow-hidden rounded-full bg-neutral-100" aria-hidden title={`${topRow.sellThrough}% of available nights sold`}>
          <span className="brief-grow block h-full rounded-full bg-[#02665e]" style={{ width: `${Math.max(3, Math.min(100, topRow.sellThrough))}%` }} />
        </span>
      ) : undefined,
    };
    const top = highlights?.mostBookedRegion;
    const regionRows = (highlights?.regions ?? []).filter((r) => r.bookings > 0);
    const regionTotal = regionRows.reduce((n, r) => n + r.bookings, 0);
    const regionShare = top && regionTotal ? Math.round((top.bookings / regionTotal) * 100) : null;
    const regionCard: BriefCard = top && top.bookings > 0
      // Opens the region's booking insights: funnel, districts, types and seasons.
      ? {
          key: "region", label: "Leading region, 30 days", value: matchRegion(top.regionName)?.name ?? humanize(top.regionName),
          caption: `${plural(top.bookings, "booking", "bookings")}${regionShare != null && regionRows.length > 1 ? `, ${regionShare}% of all` : ""}`,
          tone: "plain", href: `/admin/bookings/insights?region=${encodeURIComponent(top.regionName)}&days=30`, icon: MapPin,
          // Every region with bookings as one bar; the leader is solid.
          visual: regionRows.length > 1 ? (
            <span className="brief-track flex h-1.5 gap-0.5" aria-hidden>
              {regionRows.slice(0, 8).map((r, i) => <span key={r.regionName} title={`${matchRegion(r.regionName)?.name ?? humanize(r.regionName)}: ${r.bookings}`} className={`brief-grow block h-full rounded-full ${i === 0 ? "bg-[#02665e]" : "bg-[#02665e]/25"}`} style={{ flexGrow: r.bookings, animationDelay: `${0.15 + i * 0.05}s` }} />)}
            </span>
          ) : undefined,
        }
      : { key: "region", label: "Leading region, 30 days", value: "No bookings yet", caption: "across Tanzania", tone: "plain", href: "/admin/bookings", icon: MapPin };

    return [needs, roomsCard, sellerCard, regionCard];
  }, [monitoring, live, clear, highlights, rooms]);
  useEffect(() => {
    const rail = briefRail.current;
    if (!rail) return;
    updateBriefScroll();
    const observer = new ResizeObserver(updateBriefScroll);
    observer.observe(rail);
    return () => observer.disconnect();
  }, [brief?.length, updateBriefScroll]);
  const CARD_TONE = {
    amber: { box: "border-amber-200 bg-amber-50 hover:bg-amber-100/70", icon: "bg-amber-100 text-amber-700", value: "text-amber-950", caption: "text-amber-800/80" },
    green: { box: "border-emerald-200 bg-emerald-50/70 hover:bg-emerald-50", icon: "bg-emerald-100 text-emerald-700", value: "text-emerald-950", caption: "text-emerald-800/80" },
    plain: { box: "border-neutral-200 bg-white hover:bg-neutral-50", icon: "bg-[#02665e]/10 text-[#02665e]", value: "text-neutral-950", caption: "text-neutral-500" },
  } as const;
  const hour = Number(new Date().toLocaleString("en-GB", { hour: "2-digit", hour12: false, timeZone: "Africa/Dar_es_Salaam" }));
  const greeting = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";

  const tp = highlights?.topProperty;
  // All bookings in the window, from the per-region rows behind the map.
  const windowBookings = (highlights?.regions ?? []).reduce((n, r) => n + (r.bookings || 0), 0);
  const shareOf = (n?: number | null) => (n && windowBookings ? Math.min(100, Math.round((n / windowBookings) * 100)) : null);
  type Leader = {
    label: string; icon: typeof Lock; value: string | null | undefined; sub: string | null; meta: string | null; rule: string; href: string;
    share?: number | null; place?: string | null; reviews?: number; saves?: number; unlock: string;
  };
  const leaders: Leader[] = [
    {
      label: "Top property", icon: Building2, value: tp?.title,
      share: shareOf(tp?.bookings), place: tp?.regionName ? (matchRegion(tp.regionName)?.name ?? humanize(tp.regionName)) : null,
      reviews: tp?.interactionsBreakdown?.reviews, saves: tp?.interactionsBreakdown?.saves, unlock: "first booking",
      sub: tp ? `${plural(tp.bookings, "booking", "bookings")} · ${humanize(tp.type || "").toLowerCase()}` : null,
      meta: tp?.interactionsBreakdown && tp.interactions > 0 ? `${plural(tp.interactionsBreakdown.reviews, "review", "reviews")}, ${plural(tp.interactionsBreakdown.saves, "save", "saves")}` : null,
      rule: "Ranked by bookings, then reviews and saves",
      // Opens the booking insights for this listing (tries, received, how each ended).
      href: tp?.propertyId
        ? `/admin/bookings/insights?property=${encodeURIComponent(tp.propertyRef ?? adminRefOrId("property", tp.propertyId))}&days=30`
        : "/admin/properties/previews",
    },
    {
      label: "Top type", icon: Layers, value: highlights?.bestPropertyType?.type ? humanize(highlights.bestPropertyType.type) : null,
      share: shareOf(highlights?.bestPropertyType?.bookings), reviews: highlights?.bestPropertyType?.interactionsBreakdown?.reviews, saves: highlights?.bestPropertyType?.interactionsBreakdown?.saves, unlock: "first booking",
      sub: highlights?.bestPropertyType ? plural(highlights.bestPropertyType.bookings, "booking", "bookings") : null,
      meta: highlights?.bestPropertyType && highlights.bestPropertyType.interactions > 0 ? plural(highlights.bestPropertyType.interactions, "review or save", "reviews and saves") : null,
      rule: "Ranked by bookings across all listings",
      href: highlights?.bestPropertyType?.type
        ? `/admin/bookings/insights?type=${encodeURIComponent(highlights.bestPropertyType.type)}&days=30`
        : "/admin/properties/previews",
    },
    {
      label: "Top owner", icon: UserRound, value: highlights?.bestOwner?.name, unlock: "first approved owner invoice",
      sub: highlights?.bestOwner ? `${tsh(highlights.bestOwner.nolsRevenue)} commission` : null,
      meta: highlights?.bestOwner ? plural(highlights.bestOwner.bookings, "booking", "bookings") : null,
      rule: "Ranked by commission on approved invoices",
      href: highlights?.bestOwner?.ownerId ? recordHref("owner", highlights.bestOwner.ownerId) : "/admin/owners",
    },
    {
      label: "Top driver", icon: Truck, value: highlights?.bestDriver?.name, unlock: "first approved driver invoice",
      sub: highlights?.bestDriver ? `${tsh(highlights.bestDriver.nolsRevenue)} commission` : null,
      meta: highlights?.bestDriver ? plural(highlights.bestDriver.bookings, "trip", "trips") : null,
      rule: "Ranked by commission on approved invoices",
      href: highlights?.bestDriver?.driverId ? recordHref("driver", highlights.bestDriver.driverId) : "/admin/drivers",
    },
  ];
  const rankedLeaders = leaders.filter((leader) => Boolean(leader.value));
  const waitingForBookings = leaders.filter((leader) => !leader.value && (leader.label === "Top property" || leader.label === "Top type"));
  const waitingForInvoices = leaders.filter((leader) => !leader.value && (leader.label === "Top owner" || leader.label === "Top driver"));
  const leaderColumns = rankedLeaders.length >= 4 ? "lg:grid-cols-4" : rankedLeaders.length === 3 ? "lg:grid-cols-3" : rankedLeaders.length === 2 ? "lg:grid-cols-2" : "lg:grid-cols-1";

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

  const activityDays = useMemo(() => {
    const today = eatDay(Date.now());
    const yesterday = eatDay(Date.now() - 86_400_000);
    const groups: Array<{ key: string; label: string; items: any[] }> = [];
    (recentActivities ?? []).slice(0, 6).forEach((a: any) => {
      const key = a.createdAt ? eatDay(a.createdAt) : "unknown";
      let g = groups.find((x) => x.key === key);
      if (!g) {
        const label = key === today ? "Today" : key === yesterday ? "Yesterday" : a.createdAt ? new Date(a.createdAt).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "Africa/Dar_es_Salaam" }) : "Undated";
        g = { key, label, items: [] };
        groups.push(g);
      }
      g.items.push(a);
    });
    return groups;
  }, [recentActivities]);
  const CARD = "min-w-0 overflow-hidden rounded-2xl border border-solid border-neutral-200 bg-white";
  const LABEL = "m-0 text-[11px] font-semibold uppercase tracking-[0.1em] text-neutral-500";

  return (
    <div id="admin-home" className="w-full min-w-0 space-y-5 px-3 py-5 sm:px-4">
      <style>{`#admin-home, #admin-home * { box-sizing: border-box; } #admin-home .brief-rail { scrollbar-width: none; } #admin-home .brief-rail::-webkit-scrollbar { display: none; }
        @keyframes briefIn { from { opacity: 0; transform: translateY(8px); } to { opacity: 1; transform: none; } }
        @keyframes briefGrow { from { transform: scaleX(0); } }
        @keyframes briefBar { from { transform: scaleY(0); } }
        @keyframes briefDraw { from { stroke-dashoffset: 400; } to { stroke-dashoffset: 0; } }
        #admin-home .brief-draw { stroke-dasharray: 400; animation: briefDraw 1.1s cubic-bezier(.2,.8,.2,1) both; }
        @keyframes briefRing { from { stroke-dashoffset: var(--ring); } }
        #admin-home .brief-ring { animation: briefRing 1s .1s cubic-bezier(.2,.8,.2,1) both; }
        @keyframes briefShimmer { from { background-position: 200% 0; } to { background-position: -200% 0; } }
        #admin-home .brief-shimmer { background: linear-gradient(90deg,#eef0f0 0%,#e2e6e5 40%,#eef0f0 80%); background-size: 200% 100%; animation: briefShimmer 2.4s linear infinite; }
        @keyframes briefPop { from { opacity: 0; transform: scale(0.4); } }
        @keyframes briefPulse { 0% { box-shadow: 0 0 0 0 var(--pulse); } 70% { box-shadow: 0 0 0 7px transparent; } 100% { box-shadow: 0 0 0 0 transparent; } }
        #admin-home .brief-card { animation: briefIn .45s cubic-bezier(.2,.8,.2,1) both; }
        #admin-home .brief-grow { transform-origin: left; animation: briefGrow .8s cubic-bezier(.2,.8,.2,1) both; }
        #admin-home .brief-rise-bar { transform-origin: bottom; animation: briefBar .7s cubic-bezier(.2,.8,.2,1) both; }
        #admin-home .brief-pop { animation: briefPop .4s cubic-bezier(.3,1.4,.5,1) both; }
        #admin-home .brief-pulse { animation: briefPulse 2.2s ease-out infinite; }
        @media (prefers-reduced-motion: reduce) { #admin-home .brief-card, #admin-home .brief-grow, #admin-home .brief-rise-bar, #admin-home .brief-pop, #admin-home .brief-pulse, #admin-home .brief-draw, #admin-home .brief-ring, #admin-home .brief-shimmer { animation: none !important; stroke-dasharray: none; } }`}</style>

      {/* The brief */}
      <header className="px-1">
        <div className="flex items-center justify-between gap-3">
          <p className="m-0 flex flex-wrap items-center gap-x-2 text-xs font-medium text-neutral-500">
            {stamp ? <><span className="font-semibold text-[#02665e]">{greeting}</span><span aria-hidden className="text-neutral-300">·</span><span>{stamp}</span></> : " "}
          </p>
          <button type="button" onClick={() => { setNonce((n) => n + 1); refreshRecentActivities(); }} aria-label="Refresh" title="Refresh" className="grid h-8 w-8 shrink-0 cursor-pointer place-items-center rounded-lg border border-solid border-neutral-200 bg-white text-neutral-600 hover:bg-neutral-50">
            <RefreshCw className="h-3.5 w-3.5" aria-hidden />
          </button>
        </div>
        <div className="mt-3 flex min-h-7 items-center justify-between gap-3">
          <p className="m-0 text-[11px] font-semibold uppercase tracking-[0.1em] text-neutral-500">At a glance</p>
          {briefScroll.overflow ? (
            <div className="flex items-center gap-1" aria-label="Overview navigation">
              <button type="button" onClick={() => scrollBrief(-1)} disabled={briefScroll.start} aria-label="Previous overview cards" className="grid h-7 w-7 cursor-pointer place-items-center rounded-lg border border-solid border-neutral-200 bg-white text-neutral-600 hover:bg-neutral-50 disabled:cursor-default disabled:opacity-40"><ChevronLeft className="h-4 w-4" aria-hidden /></button>
              <button type="button" onClick={() => scrollBrief(1)} disabled={briefScroll.end} aria-label="Next overview cards" className="grid h-7 w-7 cursor-pointer place-items-center rounded-lg border border-solid border-neutral-200 bg-white text-neutral-600 hover:bg-neutral-50 disabled:cursor-default disabled:opacity-40"><ChevronRight className="h-4 w-4" aria-hidden /></button>
            </div>
          ) : null}
        </div>
        <div ref={briefRail} onScroll={updateBriefScroll} aria-label="Admin overview" className="brief-rail mt-2 flex snap-x snap-mandatory gap-2.5 overflow-x-auto overscroll-x-contain scroll-smooth pb-0.5">
          {brief
            ? brief.map((c, i) => {
                const t = CARD_TONE[c.tone];
                return (
                  <Link key={c.key} href={c.href} style={{ animationDelay: `${i * 0.07}s` }} className={`brief-card group relative flex min-h-[96px] w-[78%] shrink-0 snap-start items-start gap-3 overflow-hidden rounded-xl border border-solid px-3.5 py-3 no-underline transition duration-200 hover:-translate-y-0.5 hover:no-underline hover:shadow-[0_8px_20px_-12px_rgba(2,102,94,0.35)] sm:w-[46%] lg:w-[calc(25%_-_0.46875rem)] ${t.box}`}>
                    <span
                      className={`relative grid h-9 w-9 shrink-0 place-items-center rounded-lg transition-transform duration-200 group-hover:scale-110 ${t.icon} ${c.tone === "amber" ? "brief-pulse" : ""}`}
                      style={c.tone === "amber" ? ({ "--pulse": "rgba(245,158,11,0.45)" } as CSSProperties) : undefined}
                    >
                      <c.icon className="h-[18px] w-[18px]" aria-hidden />
                      {c.tone === "green" ? <span aria-hidden className="absolute -right-0.5 -top-0.5 h-2 w-2 rounded-full bg-emerald-500 ring-2 ring-white" /> : null}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center justify-between gap-2">
                        <span className={`block truncate text-[11px] font-medium ${t.caption}`}>{c.label}</span>
                        <ArrowRight className="h-3.5 w-3.5 shrink-0 text-neutral-300 transition group-hover:translate-x-0.5 group-hover:text-neutral-600" aria-hidden />
                      </span>
                      <span className={`mt-0.5 block truncate text-[17px] font-semibold tabular-nums leading-snug tracking-tight ${t.value}`}>{c.value}</span>
                      <span className={`block truncate text-xs leading-snug ${t.caption}`} title={c.caption}>{c.caption}</span>
                      {c.visual ? <span className="mt-2 block">{c.visual}</span> : null}
                    </span>
                  </Link>
                );
              })
            : Array.from({ length: 4 }).map((_, i) => <div key={i} className="h-[96px] w-[78%] shrink-0 animate-pulse rounded-xl bg-neutral-100 sm:w-[46%] lg:w-[calc(25%_-_0.46875rem)]" />)}
        </div>
      </header>

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
        {/* Hero: the map */}
        <section className={`${CARD} p-5`} aria-label="Activity across Tanzania">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <p className={LABEL}>Across Tanzania, last {highlights?.windowDays ?? 30} days</p>
            <p className="m-0 flex items-center gap-3 text-[11px] text-neutral-500">
              <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full border-[1.5px] border-solid border-neutral-500 bg-white" /> Bookings, sized by count</span>
              <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-amber-600" /> Waiting for review</span>
            </p>
          </div>
          <div className="mx-auto mt-2 max-w-[560px]">
            <TanzaniaMap regions={highlights?.regions ?? []} pending={pending} selected={region} onSelect={setRegion} />
          </div>
          {(() => {
            // 24h bookings read against the 30-day daily average from the map rows.
            const days = highlights?.windowDays ?? 30;
            const avgDay = windowBookings / days;
            const today = Number(monitoring?.bookings ?? 0);
            const cmpMax = Math.max(today, avgDay, 0.0001);
            const cells: Array<{ key: string; label: string; value: number | undefined; note: string; icon: typeof Lock; tile: string; live?: boolean; extra?: ReactNode }> = [
              {
                key: "bookings", label: "Bookings", value: monitoring?.bookings, note: "last 24 hours", icon: CalendarCheck, tile: "bg-[#02665e]/10 text-[#02665e]",
                extra: windowBookings > 0 ? (
                  <span className="mt-2 block space-y-1" aria-label={`Today ${today}, daily average ${avgDay.toFixed(1)}`}>
                    <span className="flex items-center gap-1.5 text-[10px] text-neutral-500"><span className="w-12 shrink-0">Today</span><span className="block h-1 flex-1 overflow-hidden rounded-full bg-neutral-100"><span className="brief-grow block h-full rounded-full bg-[#02665e]" style={{ width: `${(today / cmpMax) * 100}%` }} /></span></span>
                    <span className="flex items-center gap-1.5 text-[10px] text-neutral-500"><span className="w-12 shrink-0">Average</span><span className="block h-1 flex-1 overflow-hidden rounded-full bg-neutral-100"><span className="brief-grow block h-full rounded-full bg-neutral-400" style={{ width: `${(avgDay / cmpMax) * 100}%`, animationDelay: ".1s" }} /></span><span className="tabular-nums">{avgDay < 10 ? avgDay.toFixed(1) : Math.round(avgDay)}/day</span></span>
                  </span>
                ) : null,
              },
              { key: "invoices", label: "Owner invoices", value: monitoring?.invoicesReceived, note: "last 24 hours", icon: FileText, tile: "bg-amber-50 text-amber-700" },
              {
                key: "customers", label: "New customers", value: usersNew ?? undefined, note: "last 7 days", icon: UserPlus, tile: "bg-sky-50 text-sky-700",
                extra: Number(usersNew) > 0 ? <span className="mt-2 block text-[10px] text-neutral-500">About <span className="font-semibold tabular-nums text-neutral-700">{(Number(usersNew) / 7).toFixed(1)}</span> a day</span> : null,
              },
              { key: "online", label: "Online now", value: monitoring?.activeSessions, note: "signed-in sessions", icon: Radio, tile: "bg-emerald-50 text-emerald-700", live: true },
            ];
            return (
              <dl className="m-0 mt-4 grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-solid border-neutral-100 bg-neutral-100 sm:grid-cols-4">
                {cells.map((f, i) => {
                  const Icon = f.icon;
                  const on = Number(f.value) > 0;
                  return (
                    <div key={f.key} className="brief-card group min-w-0 bg-white px-3 py-3 transition-colors hover:bg-neutral-50/70" style={{ animationDelay: `${0.05 + i * 0.06}s` }}>
                      <dt className="flex items-center gap-2 text-[11px] text-neutral-500">
                        <span className={`relative grid h-6 w-6 shrink-0 place-items-center rounded-md transition-transform duration-200 group-hover:scale-110 ${f.tile}`}>
                          <Icon className="h-3.5 w-3.5" aria-hidden />
                          {f.live && on ? <span aria-hidden className="brief-pulse absolute -right-0.5 -top-0.5 h-2 w-2 rounded-full bg-emerald-500 ring-2 ring-white" style={{ "--pulse": "rgba(16,185,129,0.5)" } as CSSProperties} /> : null}
                        </span>
                        <span className="truncate">{f.label}</span>
                      </dt>
                      <dd className={`m-0 mt-1.5 text-xl font-semibold tabular-nums leading-none ${on ? "text-neutral-950" : "text-neutral-300"}`}>{f.value ?? "…"}</dd>
                      <dd className="m-0 mt-1 text-[10px] text-neutral-400">{f.note}</dd>
                      {f.extra ? <dd className="m-0">{f.extra}</dd> : null}
                    </div>
                  );
                })}
              </dl>
            );
          })()}
        </section>

        <div className="min-w-0 space-y-5">
          {/* Money: one number, and where it came from */}
          <section className={`${CARD} p-5`} aria-label="Revenue, last 30 days">
            <div className="flex items-center justify-between gap-2">
              <p className={LABEL}>NoLSAF revenue, last 30 days</p>
              {revenue.state === "locked" ? <span className="inline-flex items-center gap-1 rounded-full bg-neutral-100 px-2 py-0.5 text-[10px] font-bold text-neutral-500"><Lock className="h-3 w-3" aria-hidden /> Locked</span> : null}
            </div>
            {revenue.state === "ok" ? (
              <>
                <p className="m-0 mt-1 text-[32px] font-semibold tabular-nums leading-tight tracking-tight text-neutral-950">{tsh(revenue.total)}</p>
                {revenue.total > 0 ? (
                  <span className="mt-3 flex h-2 gap-0.5 overflow-hidden rounded-full" aria-hidden>
                    {revenue.streams.filter((s) => s.nolsafRevenue > 0).map((s, i) => <span key={s.key} title={`${s.label}: ${tsh(s.nolsafRevenue)}`} className="brief-grow block h-full" style={{ flexGrow: s.nolsafRevenue, background: ["#02665e", "#0e9488", "#d97706", "#0284c7", "#7c3aed"][i % 5], animationDelay: `${i * 0.08}s` }} />)}
                  </span>
                ) : null}
                <ul className="m-0 mt-4 list-none space-y-2 p-0">
                  {revenue.streams.map((s, i) => {
                    const max = Math.max(1, ...revenue.streams.map((x) => x.nolsafRevenue));
                    const share = revenue.total > 0 ? Math.round((s.nolsafRevenue / revenue.total) * 100) : 0;
                    const Icon = streamIcon(s.label);
                    return (
                      <li key={s.key} className="brief-card grid grid-cols-[minmax(0,118px)_minmax(0,1fr)_auto] items-center gap-3 text-xs" style={{ animationDelay: `${0.05 + i * 0.05}s` }}>
                        <span className={`flex min-w-0 items-center gap-2 ${s.nolsafRevenue ? "font-medium text-neutral-800" : "text-neutral-400"}`}>
                          <span className={`grid h-6 w-6 shrink-0 place-items-center rounded-md ${s.nolsafRevenue ? "bg-[#02665e]/10 text-[#02665e]" : "bg-neutral-100 text-neutral-400"}`}><Icon className="h-3.5 w-3.5" aria-hidden /></span>
                          <span className="truncate">{s.label}</span>
                        </span>
                        <span className="block h-2 overflow-hidden rounded-full bg-neutral-100">
                          <span className="brief-grow block h-full rounded-full bg-[#02665e]" style={{ width: `${(s.nolsafRevenue / max) * 100}%`, animationDelay: `${0.1 + i * 0.05}s` }} />
                        </span>
                        <span className="min-w-[88px] text-right tabular-nums">
                          {s.nolsafRevenue ? <><span className="font-semibold text-neutral-900">{share}%</span><span className="block text-[10px] text-neutral-400">{tsh(s.nolsafRevenue)}</span></> : <span className="text-neutral-400">none</span>}
                        </span>
                      </li>
                    );
                  })}
                </ul>
                <p className="m-0 mt-3 text-[11px] text-neutral-400">Realised revenue in TSh, by stream. <Link href="/admin/finance" className="font-semibold text-[#02665e] no-underline hover:underline">Open finance</Link></p>
              </>
            ) : revenue.state === "locked" ? (
              <div className="mt-1">
                {/* The shape of what unlocks: real stream names, values masked, no invented proportions */}
                <div className="flex items-center gap-3">
                  <span className="relative grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-[#0b2420] text-emerald-300">
                    <ShieldCheck className="h-5 w-5" aria-hidden />
                    <span aria-hidden className="brief-pulse absolute inset-0 rounded-xl" style={{ "--pulse": "rgba(2,102,94,0.35)" } as CSSProperties} />
                  </span>
                  <p className="m-0 flex items-center gap-2 text-[30px] font-semibold leading-tight tracking-tight text-neutral-300">
                    TSh <span className="brief-shimmer inline-block h-6 w-32 rounded-md" aria-hidden />
                    <span className="sr-only">Hidden</span>
                  </p>
                </div>
                <ul className="m-0 mt-4 list-none space-y-2 p-0" aria-hidden>
                  {["Accommodation", "Tours", "Transport", "Group stay", "Subscriptions"].map((label, i) => {
                    const Icon = streamIcon(label);
                    return (
                      <li key={label} className="grid grid-cols-[minmax(0,118px)_minmax(0,1fr)_40px] items-center gap-3 text-xs">
                        <span className="flex min-w-0 items-center gap-2 text-neutral-500">
                          <span className="grid h-6 w-6 shrink-0 place-items-center rounded-md bg-neutral-100 text-neutral-400"><Icon className="h-3.5 w-3.5" /></span>
                          <span className="truncate">{label}</span>
                        </span>
                        <span className="brief-shimmer block h-2 rounded-full" style={{ animationDelay: `${i * 0.15}s` }} />
                        <span className="text-right text-neutral-300">••%</span>
                      </li>
                    );
                  })}
                </ul>
                <button
                  type="button"
                  onClick={() => window.dispatchEvent(new CustomEvent("finance-grant-required"))}
                  className="group mt-5 inline-flex h-11 w-full cursor-pointer items-center justify-center gap-2 rounded-xl border-0 bg-[#0b2420] text-sm font-semibold text-white transition hover:bg-[#12342f]"
                >
                  <KeyRound className="h-4 w-4 text-emerald-300 transition-transform duration-300 group-hover:-rotate-45" aria-hidden /> Unlock with your finance code
                  <ArrowRight className="h-4 w-4 text-white/50 transition group-hover:translate-x-0.5 group-hover:text-white" aria-hidden />
                </button>
                <p className="m-0 mt-2 flex items-center justify-center gap-1.5 text-center text-[11px] text-neutral-400"><Lock className="h-3 w-3" aria-hidden />Totals stay hidden until you verify. It lasts for this session.</p>
              </div>
            ) : revenue.state === "error" ? (
              <p className="m-0 mt-3 text-sm text-neutral-500">Revenue did not load. <button type="button" onClick={() => void loadRevenue()} className="cursor-pointer border-0 bg-transparent p-0 font-semibold text-[#02665e] hover:underline">Try again</button></p>
            ) : (
              <div className="mt-3 space-y-2"><div className="h-9 w-48 animate-pulse rounded bg-neutral-100" /><div className="h-24 animate-pulse rounded-xl bg-neutral-100" /></div>
            )}
          </section>

          {/* Queue: the actual work, oldest first, with how long each item has waited */}
          <section className={`${CARD} p-5`} aria-label="Your queue">
            <div className="flex items-center gap-3">
              {queueReady ? <QueueRing done={clear.length} total={queue.length} /> : null}
              <div className="min-w-0 flex-1">
                <p className={LABEL}>Your queue</p>
                {queueReady ? (
                  <p className={`m-0 mt-0.5 text-[15px] font-semibold leading-snug ${live.length ? "text-amber-800" : "text-emerald-800"}`}>
                    {live.length ? `${live.reduce((n, q) => n + q.count, 0)} waiting in ${plural(live.length, "queue", "queues")}` : "All clear, nothing waits on you"}
                  </p>
                ) : null}
                {queueReady ? <p className="m-0 mt-0.5 text-[11px] text-neutral-500">{clear.length} of {queue.length} queues empty</p> : null}
              </div>
            </div>

            {!queueReady ? (
              <div className="mt-3 h-24 animate-pulse rounded-xl bg-neutral-100" />
            ) : (
              <div className="mt-3 space-y-4">
                {live.map((q) =>
                  q.key === "listings" && waitingListings.length ? (
                    <div key={q.key}>
                      <p className="m-0 mb-1.5 flex items-center justify-between text-xs font-semibold text-neutral-800">
                        <span className="inline-flex items-center gap-1.5"><Building2 className="h-3.5 w-3.5 text-amber-600" aria-hidden /> Listings to review</span>
                        <Link href={q.href} className="font-semibold text-[#02665e] no-underline hover:underline">Review all {q.count}</Link>
                      </p>
                      <ul className="m-0 list-none overflow-hidden rounded-xl border border-solid border-neutral-200 p-0">
                        {waitingListings.slice(0, 3).map((w, i) => (
                          <li key={i} className="flex items-center gap-3 border-0 border-t border-solid border-neutral-100 px-3 py-2.5 first:border-t-0">
                            <span className="min-w-0 flex-1">
                              <span className="block truncate text-[13px] font-semibold text-neutral-900">{w.title}</span>
                              <span className="block truncate text-[11px] text-neutral-500">{matchRegion(w.regionName)?.name ?? (w.regionName ? humanize(w.regionName) : "Region not set")}</span>
                            </span>
                            <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold tabular-nums ${w.days > 14 ? "bg-rose-50 text-rose-700" : w.days > 3 ? "bg-amber-50 text-amber-700" : "bg-neutral-100 text-neutral-600"}`}>
                              {w.days === 0 ? "Today" : `${w.days}d waiting`}
                            </span>
                          </li>
                        ))}
                      </ul>
                      {q.count > 3 ? <p className="m-0 mt-1.5 text-[11px] text-neutral-400">and {q.count - 3} more</p> : null}
                    </div>
                  ) : (
                    <Link key={q.key} href={q.href} className="brief-card group flex items-center gap-3 rounded-xl border border-solid border-amber-200 bg-amber-50/60 px-3 py-2.5 no-underline transition hover:-translate-y-0.5 hover:bg-amber-50 hover:no-underline">
                      {(() => { const QIcon = QUEUE_ICON[q.key] ?? AlertTriangle; return <span className="brief-pulse grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-amber-100 text-amber-700" style={{ "--pulse": "rgba(245,158,11,0.4)" } as CSSProperties}><QIcon className="h-4 w-4" aria-hidden /></span>; })()}
                      <span className="shrink-0 text-xl font-bold tabular-nums text-amber-700">{q.count}</span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-[13px] font-semibold text-neutral-900">{q.label}</span>
                        <span className="block truncate text-[11px] text-neutral-500">{q.why}</span>
                      </span>
                      <ArrowRight className="h-4 w-4 shrink-0 text-amber-400 transition group-hover:translate-x-0.5" aria-hidden />
                    </Link>
                  ),
                )}

                {clear.length ? (
                  <ul className="m-0 grid list-none grid-cols-1 gap-1.5 p-0 sm:grid-cols-2">
                    {clear.map((q, i) => {
                      const QIcon = QUEUE_ICON[q.key] ?? CheckCircle2;
                      return (
                        <li key={q.key} className="brief-card min-w-0" style={{ animationDelay: `${0.15 + i * 0.06}s` }}>
                          <Link href={q.href} title={q.why} className="group flex items-center gap-2.5 rounded-lg border border-solid border-neutral-100 bg-neutral-50/60 px-2.5 py-2 no-underline transition hover:border-emerald-200 hover:bg-emerald-50/50 hover:no-underline">
                            <span className="grid h-7 w-7 shrink-0 place-items-center rounded-md bg-white text-neutral-500 ring-1 ring-neutral-200 transition group-hover:text-[#02665e]"><QIcon className="h-3.5 w-3.5" aria-hidden /></span>
                            <span className="min-w-0 flex-1 truncate text-[12px] font-medium text-neutral-700">{q.label}</span>
                            <CheckCircle2 className="brief-pop h-4 w-4 shrink-0 text-emerald-500" style={{ animationDelay: `${0.35 + i * 0.06}s` }} aria-label="Clear" />
                          </Link>
                        </li>
                      );
                    })}
                  </ul>
                ) : null}
                {payoutsInProgress ? <p className="m-0 text-[11px] text-neutral-400">{plural(payoutsInProgress, "payout is", "payouts are")} already moving through Disbursements.</p> : null}
              </div>
            )}
          </section>
        </div>
      </div>

      {/* Leaders: give real results room; keep unranked categories compact. */}
      <section className={`${CARD} p-4 sm:p-5`} aria-label={`Leaders, last ${highlights?.windowDays ?? 30} days`}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className={LABEL}>Performance · last {highlights?.windowDays ?? 30} days</p>
            <h2 className="m-0 mt-0.5 text-lg font-semibold leading-tight text-neutral-950">Leaders</h2>
          </div>
          <Link href="/admin/analytics" className="inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs font-semibold text-[#02665e] no-underline hover:bg-emerald-50 hover:no-underline">View analytics <ChevronRight className="h-3.5 w-3.5" aria-hidden /></Link>
        </div>
        {rankedLeaders.length ? (
          <ul className={`m-0 mt-4 grid list-none grid-cols-1 gap-2.5 p-0 sm:grid-cols-2 ${leaderColumns}`}>
            {rankedLeaders.map((leader, i) => {
              const Icon = leader.icon;
              const counts = leader.reviews != null || leader.saves != null;
              return (
                <li key={leader.label} className="brief-card min-w-0" style={{ animationDelay: `${0.1 + i * 0.07}s` }}>
                  <Link href={leader.href} title={leader.rule} className="group flex h-full min-h-[112px] items-start gap-3 rounded-xl border border-solid border-neutral-200 bg-white p-3.5 no-underline transition duration-200 hover:-translate-y-0.5 hover:border-emerald-200 hover:no-underline hover:shadow-[0_8px_20px_-12px_rgba(2,102,94,0.35)]">
                    <span className="relative grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-emerald-100 text-[#02665e] transition-transform duration-200 group-hover:scale-110">
                      <Icon className="h-[18px] w-[18px]" aria-hidden />
                      <span aria-hidden className="brief-pop absolute -right-1.5 -top-1.5 grid h-[18px] w-[18px] place-items-center rounded-full bg-amber-400 text-white ring-2 ring-white" style={{ animationDelay: `${0.35 + i * 0.07}s` }}><Trophy className="h-2.5 w-2.5" /></span>
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center justify-between gap-2">
                        <span className="block text-[11px] font-semibold uppercase tracking-wide text-neutral-500">{leader.label}</span>
                        <ArrowRight className="h-4 w-4 shrink-0 text-neutral-400 transition group-hover:translate-x-0.5 group-hover:text-[#02665e]" aria-hidden />
                      </span>
                      <span className="mt-1 line-clamp-2 block break-words text-base font-semibold leading-snug text-neutral-950" title={leader.value || undefined}>{leader.value}</span>
                      <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs leading-snug text-neutral-600">
                        <span>{leader.sub}</span>
                        {leader.place ? <span className="inline-flex items-center gap-0.5 text-neutral-500"><MapPin className="h-3 w-3" aria-hidden />{leader.place}</span> : null}
                      </span>
                      {leader.share != null ? (
                        <span className="mt-2.5 block">
                          <span className="flex items-center justify-between text-[11px] text-neutral-500"><span>Share of all bookings</span><span className="font-semibold tabular-nums text-neutral-900">{leader.share}%</span></span>
                          <span className="mt-1 block h-1.5 overflow-hidden rounded-full bg-neutral-100" aria-hidden><span className="brief-grow block h-full rounded-full bg-[#02665e]" style={{ width: `${Math.max(3, leader.share)}%`, animationDelay: `${0.25 + i * 0.07}s` }} /></span>
                        </span>
                      ) : null}
                      {counts ? (
                        <span className="mt-2 flex items-center gap-1.5">
                          <span className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-medium tabular-nums ${leader.reviews ? "bg-amber-50 text-amber-800" : "bg-neutral-100 text-neutral-500"}`}><Star className="h-3 w-3" aria-hidden />{plural(leader.reviews ?? 0, "review", "reviews")}</span>
                          <span className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-medium tabular-nums ${leader.saves ? "bg-rose-50 text-rose-700" : "bg-neutral-100 text-neutral-500"}`}><Heart className="h-3 w-3" aria-hidden />{plural(leader.saves ?? 0, "save", "saves")}</span>
                        </span>
                      ) : leader.meta ? <span className="mt-1 block text-[11px] text-neutral-500">{leader.meta}</span> : null}
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        ) : (
          <div className="mt-4 rounded-xl border border-dashed border-neutral-200 bg-neutral-50 px-4 py-5 text-sm text-neutral-600">Rankings will appear as bookings and approved invoices come in.</div>
        )}
        {rankedLeaders.length && (waitingForBookings.length || waitingForInvoices.length) ? (
          <ul className="m-0 mt-3 flex list-none flex-wrap gap-2 border-0 border-t border-solid border-neutral-100 p-0 pt-3">
            {[...waitingForBookings, ...waitingForInvoices].map((leader) => {
              const Icon = leader.icon;
              return (
                <li key={leader.label} className="inline-flex items-center gap-2 rounded-lg border border-dashed border-neutral-200 bg-neutral-50 px-2.5 py-1.5 text-[11.5px] text-neutral-500">
                  <span className="relative grid h-6 w-6 place-items-center rounded-md bg-white text-neutral-400"><Icon className="h-3.5 w-3.5" aria-hidden /><Lock className="absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 text-neutral-400" aria-hidden /></span>
                  <span><span className="font-semibold text-neutral-700">{leader.label}</span> unlocks with the {leader.unlock}</span>
                </li>
              );
            })}
          </ul>
        ) : null}
      </section>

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
        <section className={`${CARD} self-start`} aria-label="Recent activity">
          <div className="flex items-center justify-between gap-3 px-5 pb-2 pt-4">
            <p className={LABEL}>Recent activity</p>
            <Link href="/admin/management/audit-log" className="inline-flex items-center gap-1 text-xs font-semibold text-[#02665e] no-underline hover:underline">Audit log <ChevronRight className="h-3.5 w-3.5" aria-hidden /></Link>
          </div>
          {recentActivities === null ? (
            <ul className="m-0 list-none space-y-3 px-5 pb-5 pt-1">{Array.from({ length: 5 }).map((_, i) => <li key={i} className="h-9 animate-pulse rounded-lg bg-neutral-100" />)}</ul>
          ) : recentActivities.length === 0 ? (
            <p className="m-0 px-5 pb-6 pt-2 text-sm text-neutral-400">No recorded activity yet.</p>
          ) : (
            <div className="px-5 pb-5 pt-1">
              {activityDays.map((day) => (
                <div key={day.key} className="mt-2 first:mt-0">
                  <p className="m-0 mb-1 text-[10px] font-bold uppercase tracking-[0.12em] text-neutral-400">{day.label}</p>
                  <ol className="m-0 list-none p-0">
                    {day.items.map((a: any, i: number) => {
                      const kind = auditKind(a.action);
                      const Icon = kind.icon;
                      const detail = auditDetail(a.details);
                      return (
                        <li key={a.id ?? `${a.action}-${i}`} className="flex items-center gap-3 rounded-lg py-2">
                          <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-lg ${kind.tone}`}><Icon className="h-4 w-4" aria-hidden /></span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-[13px] font-semibold text-neutral-900">{humanize(String(a.action || ""))}</span>
                            {detail ? <span className="block truncate text-[11px] text-neutral-500">{detail}</span> : null}
                          </span>
                          <time className="shrink-0 text-[11px] tabular-nums text-neutral-400" title={a.createdAt ? `${relTime(a.createdAt)}, ${new Date(a.createdAt).toLocaleString("en-GB", { timeZone: "Africa/Dar_es_Salaam" })} EAT` : undefined}>
                            {a.createdAt ? new Date(a.createdAt).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Africa/Dar_es_Salaam" }) : ""}
                          </time>
                        </li>
                      );
                    })}
                  </ol>
                </div>
              ))}
              <p className="m-0 mt-2 text-[10px] text-neutral-400">Times in EAT</p>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
