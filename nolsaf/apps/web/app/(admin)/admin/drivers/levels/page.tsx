"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { io, type Socket } from "socket.io-client";
import { ArrowDown, ArrowUp, ArrowUpDown, Award, Bell, Check, CheckCircle2, ChevronRight, Clock, Gem, Loader2, MessageSquare, Search, Send, Star, Trophy, X } from "lucide-react";
import apiClient from "@/lib/apiClient";
import { useAdminHref, useAdminQueryId } from "@/lib/adminRecordRefs";
import DriversHeader, { DRIVER_MOTION_CSS, DriverPanel, FigureBar, REWARD_TABS, initials, titleCase, vehicleLabel } from "@/components/admin/drivers/DriversHeader";

const api = apiClient;

type DriverWithLevel = {
  id: number;
  name: string;
  email: string;
  phone: string | null;
  suspendedAt: string | null;
  createdAt: string;
  region: string | null;
  district: string | null;
  operationArea?: string | null;
  vehicleType: string;
  plateNumber: string;
  vehiclePlate?: string | null;
  kycStatus?: string | null;
  currentLevel: number;
  levelName: string;
  totalEarnings: number;
  grossRevenue: number;
  nolsafRevenue: number;
  paidEarnings: number;
  totalTrips: number;
  paidTrips: number;
  invoiceCount: number;
  pendingPayouts: number;
  verifiedPayouts: number;
  approvedPayouts: number;
  averageRating: number;
  totalReviews: number;
  goalsCompleted: number;
  lastTripAt: string | null;
  lastPaidAt: string | null;
  levelBenefits: string[];
};

type Summary = { total: number; silver: number; gold: number; diamond: number };
type Rule = { earnings: number; trips: number; rating: number };
type Rules = { gold: Rule; diamond: Rule; benefits: Record<string, string[]> };

type DriverLevelMessage = {
  id: number;
  driverId: number;
  driverName: string;
  driverEmail: string;
  driverPhone: string | null;
  message: string;
  status: "PENDING" | "RESPONDED" | "RESOLVED";
  createdAt: string;
  responses?: Array<{ id: number; message: string; adminName: string; createdAt: string }>;
};

type SortKey = "driver" | "vehicle" | "level" | "progress" | "earnings" | "trips" | "rating" | "lastTrip";

/** Fallback only; the API sends the live rules. */
const DEFAULT_RULES: Rules = {
  gold: { earnings: 500_000, trips: 200, rating: 4.6 },
  diamond: { earnings: 2_000_000, trips: 500, rating: 4.8 },
  benefits: {},
};

const LEVELS = [
  { n: 1, name: "Silver", icon: Star, chip: "bg-slate-100 text-slate-700 ring-slate-200", dot: "bg-slate-400", bar: "bg-slate-400" },
  { n: 2, name: "Gold", icon: Trophy, chip: "bg-amber-50 text-amber-800 ring-amber-200", dot: "bg-amber-400", bar: "bg-amber-400" },
  { n: 3, name: "Diamond", icon: Gem, chip: "bg-violet-50 text-violet-800 ring-violet-200", dot: "bg-violet-500", bar: "bg-violet-500" },
] as const;
const levelOf = (n: number) => LEVELS.find((l) => l.n === n) ?? LEVELS[0];

const REG_TH = "whitespace-nowrap border border-solid border-neutral-200 bg-neutral-100 px-3 py-2.5 text-[13px] font-semibold text-neutral-700";
const REG_TD = "h-11 border border-solid border-neutral-200 px-3 py-1.5 align-middle";
const EAT_TZ = "Africa/Dar_es_Salaam";
const PAGE_SIZE = 15;

const tzs = (n: number | null | undefined) => `TZS ${Math.round(Number(n ?? 0)).toLocaleString()}`;
const short = (n: number) => (n >= 1_000_000 ? `${(n / 1_000_000).toFixed(n % 1_000_000 ? 1 : 0)}M` : n >= 1000 ? `${Math.round(n / 1000)}K` : String(Math.round(n)));
const eatStamp = (iso: string | null | undefined) => {
  const d = new Date(String(iso ?? ""));
  return iso && Number.isFinite(d.getTime())
    ? `${d.toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: EAT_TZ })} EAT`
    : "Not recorded";
};
const eatDay = (iso: string | null | undefined) => {
  const d = new Date(String(iso ?? ""));
  return iso && Number.isFinite(d.getTime()) ? d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: EAT_TZ }) : "Never";
};

/**
 * The level rule is "earnings, OR trips with a high enough rating". Reviews and
 * goals do not move a driver up, so they are not counted here.
 */
function nextStep(d: DriverWithLevel, rules: Rules) {
  if (d.currentLevel >= 3) return { target: null as null | (typeof LEVELS)[number], pct: 100, earnPct: 100, tripPct: 100, ratingOk: true, rule: null as Rule | null, gap: "Top level reached" };
  const target = levelOf(d.currentLevel + 1);
  const rule = d.currentLevel === 1 ? rules.gold : rules.diamond;
  const earned = Number(d.totalEarnings ?? 0);
  const earnPct = Math.min(100, rule.earnings > 0 ? (earned / rule.earnings) * 100 : 0);
  const tripPct = Math.min(100, rule.trips > 0 ? (d.totalTrips / rule.trips) * 100 : 0);
  const ratingOk = Number(d.averageRating ?? 0) >= rule.rating;
  const pct = Math.round(Math.max(earnPct, ratingOk ? tripPct : 0));
  const moneyGap = Math.max(0, rule.earnings - earned);
  const tripGap = Math.max(0, rule.trips - d.totalTrips);
  // Point at whichever way has less left to do.
  const gap = ratingOk && tripPct > earnPct ? `${tripGap.toLocaleString()} more trips` : `${tzs(moneyGap)} more earnings`;
  return { target, pct, earnPct, tripPct, ratingOk, rule, gap };
}

function LevelChip({ n }: { n: number }) {
  const l = levelOf(n);
  const Icon = l.icon;
  return (
    <span className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[12px] font-semibold ring-1 ring-inset ${l.chip}`}>
      <Icon className="h-3 w-3" aria-hidden />{l.name}
    </span>
  );
}

function Bar({ pct, tone = "bg-[#02665e]" }: { pct: number; tone?: string }) {
  return (
    <span className="block h-1.5 overflow-hidden rounded-full bg-neutral-100" aria-hidden>
      <span className={`drv-seg block h-full rounded-full ${tone}`} style={{ width: `${Math.max(0, Math.min(100, pct))}%` }} />
    </span>
  );
}

export default function AdminDriversLevelsPage() {
  const searchParams = useSearchParams();
  const queryDriverId = useAdminQueryId("driver", searchParams?.get("driverId"), "driverId");
  const router = useRouter();
  const pathname = usePathname();
  const recordHref = useAdminHref();

  const [drivers, setDrivers] = useState<DriverWithLevel[]>([]);
  const [summary, setSummary] = useState<Summary>({ total: 0, silver: 0, gold: 0, diamond: 0 });
  const [rules, setRules] = useState<Rules>(DEFAULT_RULES);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [levelFilter, setLevelFilter] = useState<0 | 1 | 2 | 3>(0);
  const [page, setPage] = useState(1);
  const [sortBy, setSortBy] = useState<SortKey>("progress");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");
  const [selected, setSelected] = useState<DriverWithLevel | null>(null);
  const [view, setView] = useState<"drivers" | "messages">("drivers");

  const [messages, setMessages] = useState<DriverLevelMessage[]>([]);
  const [messagesLoading, setMessagesLoading] = useState(false);
  const [selectedMessage, setSelectedMessage] = useState<DriverLevelMessage | null>(null);
  const [responseText, setResponseText] = useState("");
  const [sending, setSending] = useState(false);
  const [msgErr, setMsgErr] = useState<string | null>(null);
  const [messageSearch, setMessageSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"ALL" | "PENDING" | "RESPONDED" | "RESOLVED">("ALL");
  const socketRef = useRef<Socket | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadMessages = useCallback(async () => {
    setMessagesLoading(true);
    try {
      const r = await api.get<{ messages: DriverLevelMessage[] }>("/api/admin/drivers/level-messages");
      setMessages(r.data?.messages ?? []);
    } catch (err: any) {
      if (!err?.response || err.response.status >= 500) console.error("Failed to load messages", err);
      setMessages([]);
    } finally {
      setMessagesLoading(false);
    }
  }, []);

  const loadDrivers = useCallback(async () => {
    setLoading(true);
    try {
      const params: Record<string, unknown> = { page: 1, pageSize: 100 };
      if (search.trim()) params.search = search.trim();
      const r = await api.get<{ drivers: DriverWithLevel[]; summary: Summary; rules?: Rules }>("/api/admin/drivers/levels", { params });
      setDrivers(r.data?.drivers ?? []);
      setSummary(r.data?.summary ?? { total: 0, silver: 0, gold: 0, diamond: 0 });
      if (r.data?.rules) setRules(r.data.rules);
    } catch (err) {
      console.error("Failed to load drivers", err);
      setDrivers([]);
      setSummary({ total: 0, silver: 0, gold: 0, diamond: 0 });
    } finally {
      setLoading(false);
    }
  }, [search]);

  useEffect(() => {
    const id = setTimeout(() => void loadDrivers(), 300);
    return () => clearTimeout(id);
  }, [loadDrivers]);

  useEffect(() => {
    void loadMessages();
  }, [loadMessages]);

  // Live driver messages
  useEffect(() => {
    let socket: Socket | null = null;
    try {
      const socketUrl = process.env.NEXT_PUBLIC_API_URL || (typeof window !== "undefined" ? window.location.origin : "http://localhost:4000");
      socket = io(socketUrl, { transports: ["websocket", "polling"], reconnection: true, reconnectionAttempts: 3, reconnectionDelay: 1000 });
      socket.on("connect", () => socket?.emit("join-admin-room"));
      socket.on("driver-level-message", (data: { driverName: string }) => {
        void loadMessages();
        setNotice(`New message from ${titleCase(data.driverName)}`);
        setTimeout(() => setNotice(null), 5000);
      });
      socketRef.current = socket;
    } catch {
      socketRef.current = null;
    }
    return () => {
      socket?.disconnect();
      socketRef.current = null;
    };
  }, [loadMessages]);

  // Deep link ?driverId=
  useEffect(() => {
    const id = queryDriverId ?? 0;
    if (!Number.isFinite(id) || id <= 0 || !drivers.length) return;
    const found = drivers.find((d) => d.id === id);
    if (found && selected?.id !== id) setSelected(found);
  }, [queryDriverId, drivers, selected]);

  const closeDetails = useCallback(() => {
    setSelected(null);
    const params = new URLSearchParams(searchParams?.toString() || "");
    if (params.has("driverId")) {
      params.delete("driverId");
      const qs = params.toString();
      router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
    }
  }, [pathname, router, searchParams]);

  useEffect(() => {
    if (!selected) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") closeDetails(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [closeDetails, selected]);

  const steps = useMemo(() => new Map(drivers.map((d) => [d.id, nextStep(d, rules)])), [drivers, rules]);

  const filtered = useMemo(() => (levelFilter ? drivers.filter((d) => d.currentLevel === levelFilter) : drivers), [drivers, levelFilter]);

  const sorted = useMemo(() => {
    const read = (d: DriverWithLevel): string | number => {
      switch (sortBy) {
        case "driver": return (d.name || "").toLowerCase();
        case "vehicle": return `${d.vehicleType || ""} ${d.plateNumber || ""}`.toLowerCase();
        case "level": return d.currentLevel * 1000 + (steps.get(d.id)?.pct ?? 0);
        case "progress": return d.currentLevel >= 3 ? -1 : steps.get(d.id)?.pct ?? 0;
        case "earnings": return d.totalEarnings || 0;
        case "trips": return d.totalTrips || 0;
        case "rating": return d.averageRating || 0;
        case "lastTrip": return d.lastTripAt ? new Date(d.lastTripAt).getTime() : 0;
      }
    };
    return [...filtered].sort((a, b) => {
      const av = read(a);
      const bv = read(b);
      const cmp = typeof av === "number" && typeof bv === "number" ? av - bv : String(av).localeCompare(String(bv));
      return sortDir === "asc" ? cmp : -cmp;
    });
  }, [filtered, sortBy, sortDir, steps]);

  useEffect(() => setPage(1), [search, levelFilter, sortBy, sortDir]);

  const pages = Math.max(1, Math.ceil(sorted.length / PAGE_SIZE));
  const safePage = Math.min(page, pages);
  const start = (safePage - 1) * PAGE_SIZE;
  const paged = sorted.slice(start, start + PAGE_SIZE);

  const closest = useMemo(
    () => drivers.filter((d) => d.currentLevel < 3 && !d.suspendedAt).map((d) => ({ d, s: steps.get(d.id)! })).sort((a, b) => b.s.pct - a.s.pct).slice(0, 5),
    [drivers, steps],
  );
  const nearUp = drivers.filter((d) => d.currentLevel < 3 && (steps.get(d.id)?.pct ?? 0) >= 75).length;
  const pending = messages.filter((m) => m.status === "PENDING").length;
  const total = summary.total || drivers.length;
  const pctOf = (n: number) => (total ? (n / total) * 100 : 0);

  function toggleSort(k: SortKey) {
    if (sortBy === k) setSortDir((p) => (p === "asc" ? "desc" : "asc"));
    else {
      setSortBy(k);
      setSortDir(k === "driver" || k === "vehicle" ? "asc" : "desc");
    }
  }

  const SortTh = ({ k, label, align = "left" }: { k: SortKey; label: string; align?: "left" | "center" | "right" }) => (
    <th scope="col" className={`${REG_TH} ${align === "right" ? "text-right" : align === "center" ? "text-center" : "text-left"}`}>
      <button type="button" onClick={() => toggleSort(k)}
        className={`inline-flex cursor-pointer items-center gap-1 border-0 bg-transparent p-0 text-[13px] font-semibold [font-family:inherit] ${sortBy === k ? "text-[#02665e]" : "text-neutral-700 hover:text-[#02665e]"}`}>
        {label}
        {sortBy === k ? (sortDir === "asc" ? <ArrowUp className="h-3 w-3" aria-hidden /> : <ArrowDown className="h-3 w-3" aria-hidden />) : <ArrowUpDown className="h-3 w-3 text-neutral-400" aria-hidden />}
      </button>
    </th>
  );

  async function sendResponse(messageId: number) {
    if (!responseText.trim()) return;
    setSending(true);
    setMsgErr(null);
    try {
      await api.post(`/api/admin/drivers/level-messages/${messageId}/respond`, { message: responseText.trim() });
      setResponseText("");
      await loadMessages();
      setSelectedMessage(null);
    } catch (err) {
      console.error("Failed to send response", err);
      setMsgErr("The reply did not send. Try again.");
    } finally {
      setSending(false);
    }
  }

  async function resolveMessage(messageId: number) {
    setMsgErr(null);
    try {
      await api.post(`/api/admin/drivers/level-messages/${messageId}/resolve`);
      await loadMessages();
      setSelectedMessage(null);
    } catch (err) {
      console.error("Failed to mark as resolved", err);
      setMsgErr("Could not mark it resolved. Try again.");
    }
  }

  const msgCounts = {
    ALL: messages.length,
    PENDING: pending,
    RESPONDED: messages.filter((m) => m.status === "RESPONDED").length,
    RESOLVED: messages.filter((m) => m.status === "RESOLVED").length,
  };
  const shownMessages = messages.filter((m) => {
    const q = messageSearch.trim().toLowerCase();
    const hit = !q || m.driverName.toLowerCase().includes(q) || m.driverEmail.toLowerCase().includes(q) || m.message.toLowerCase().includes(q);
    return hit && (statusFilter === "ALL" || m.status === statusFilter);
  });

  const ruleText = (r: Rule) => `${tzs(r.earnings)} earned, or ${r.trips} trips at ${r.rating.toFixed(1)}+ stars`;

  return (
    <div className="drv w-full min-w-0 space-y-4">
      <style>{DRIVER_MOTION_CSS}</style>

      {notice ? (
        <div className="fixed right-4 top-4 z-50 flex items-center gap-2 rounded-md bg-[#0b2420] px-4 py-3 text-[13px] text-white shadow-lg" role="status">
          <Bell className="h-4 w-4 text-emerald-300" aria-hidden />{notice}
          <button type="button" onClick={() => setNotice(null)} aria-label="Dismiss" className="ml-1 cursor-pointer border-0 bg-transparent p-0 text-white/60 hover:text-white"><X className="h-4 w-4" /></button>
        </div>
      ) : null}

      <DriversHeader
        kicker="Rewards"
        title="Driver levels"
        subtitle="Drivers move up on paid earnings, or on completed trips with a strong rating."
        loading={loading}
        onRefresh={() => { void loadDrivers(); void loadMessages(); }}
        activeHref="/admin/drivers/levels"
        tabs={REWARD_TABS}
        figures={[
          { label: "Silver", value: summary.silver, visual: <FigureBar pct={pctOf(summary.silver)} tone="bg-slate-300" />, icon: <Star className="h-3 w-3" aria-hidden /> },
          { label: "Gold", value: summary.gold, visual: <FigureBar pct={pctOf(summary.gold)} tone="bg-amber-300" />, icon: <Trophy className="h-3 w-3" aria-hidden /> },
          { label: "Diamond", value: summary.diamond, visual: <FigureBar pct={pctOf(summary.diamond)} tone="bg-violet-300" />, icon: <Gem className="h-3 w-3" aria-hidden /> },
          { label: "Close to moving up", value: nearUp, hint: "75% or more of the way" },
        ]}
      />

      {/* Ladder + closest */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_380px]">
        <DriverPanel title="The level ladder" meta={`${total.toLocaleString()} drivers`}>
          <ol className="m-0 grid list-none grid-cols-1 gap-3 p-4 md:grid-cols-3">
            {LEVELS.map((l, i) => {
              const Icon = l.icon;
              const count = l.n === 1 ? summary.silver : l.n === 2 ? summary.gold : summary.diamond;
              const active = levelFilter === l.n;
              const benefits = rules.benefits?.[String(l.n)] ?? [];
              return (
                <li key={l.name} className="relative min-w-0">
                  {i < LEVELS.length - 1 ? <ChevronRight className="absolute -right-[13px] top-1/2 z-10 hidden h-4 w-4 -translate-y-1/2 text-neutral-300 md:block" aria-hidden /> : null}
                  <button type="button" onClick={() => setLevelFilter(active ? 0 : l.n)} aria-pressed={active}
                    className={`flex h-full w-full cursor-pointer flex-col rounded-md border border-solid p-3 text-left [font-family:inherit] transition-colors ${active ? "border-[#02665e] bg-[#02665e]/[0.04]" : "border-neutral-200 bg-white hover:border-neutral-300"}`}>
                    <span className="flex items-center gap-2">
                      <span className={`inline-flex h-8 w-8 items-center justify-center rounded-full ring-1 ring-inset ${l.chip}`}><Icon className="h-4 w-4" aria-hidden /></span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-[14px] font-semibold text-neutral-900">{l.name}</span>
                        <span className="block text-[11.5px] text-neutral-500">{l.n === 1 ? "Every approved driver starts here" : ruleText(l.n === 2 ? rules.gold : rules.diamond)}</span>
                      </span>
                      <span className="text-[22px] font-semibold tabular-nums text-neutral-900">{count}</span>
                    </span>
                    <span className="mt-2.5 block"><Bar pct={pctOf(count)} tone={l.bar} /></span>
                    {benefits.length ? (
                      <ul className="m-0 mt-2.5 list-none space-y-1 p-0">
                        {benefits.slice(0, 3).map((b) => (
                          <li key={b} className="flex items-center gap-1.5 text-[12px] text-neutral-600"><Check className="h-3 w-3 flex-shrink-0 text-[#02665e]" aria-hidden />{b}</li>
                        ))}
                        {benefits.length > 3 ? <li className="text-[11.5px] text-neutral-400">and {benefits.length - 3} more</li> : null}
                      </ul>
                    ) : null}
                  </button>
                </li>
              );
            })}
          </ol>
        </DriverPanel>

        <DriverPanel title="Closest to moving up" meta="Top 5">
          {closest.length === 0 ? (
            <p className="m-0 p-4 text-[13px] text-neutral-500">{loading ? "Loading..." : "No drivers below Diamond yet."}</p>
          ) : (
            <ul className="m-0 list-none divide-y divide-neutral-100 p-0">
              {closest.map(({ d, s }) => (
                <li key={d.id}>
                  <button type="button" onClick={() => setSelected(d)}
                    className="flex w-full cursor-pointer items-center gap-3 border-0 bg-transparent px-4 py-2.5 text-left [font-family:inherit] hover:bg-neutral-50">
                    <span className="inline-flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full bg-[#02665e]/10 text-[11px] font-semibold text-[#02665e]" aria-hidden>{initials(d.name)}</span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center justify-between gap-2">
                        <span className="truncate text-[13px] font-medium text-neutral-900">{titleCase(d.name)}</span>
                        <span className="text-[12px] font-semibold tabular-nums text-neutral-700">{s.pct}%</span>
                      </span>
                      <span className="mt-1 block"><Bar pct={s.pct} tone={s.target?.bar} /></span>
                      <span className="mt-1 block truncate text-[11.5px] text-neutral-500">{s.gap} for {s.target?.name}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </DriverPanel>
      </div>

      {/* View switch */}
      <nav className="flex gap-5 border-0 border-b border-solid border-neutral-200" aria-label="Levels views">
        {([["drivers", "Drivers", drivers.length], ["messages", "Driver messages", pending]] as const).map(([k, label, n]) => (
          <button key={k} type="button" onClick={() => setView(k)} aria-current={view === k ? "page" : undefined}
            className={`-mb-px inline-flex cursor-pointer items-center gap-1.5 border-0 border-b-2 border-solid bg-transparent px-0 py-2.5 text-[13px] font-medium [font-family:inherit] ${view === k ? "border-[#02665e] text-neutral-900" : "border-transparent text-neutral-500 hover:text-neutral-800"}`}>
            {label}
            {n > 0 ? <span className={`rounded px-1.5 text-[11px] font-semibold tabular-nums ${k === "messages" ? "bg-amber-100 text-amber-800" : "bg-neutral-100 text-neutral-600"}`}>{n}</span> : null}
          </button>
        ))}
      </nav>

      {view === "drivers" ? (
        <section className="drv-rise rounded-lg border border-solid border-neutral-200 bg-white">
          <div className="flex flex-wrap items-center gap-2 border-0 border-b border-solid border-neutral-100 p-3">
            <label className="relative min-w-[220px] flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-neutral-400" aria-hidden />
              <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search name, email or phone"
                className="h-9 w-full rounded-md border border-solid border-neutral-200 bg-white pl-9 pr-3 text-[13px] outline-none focus:border-[#02665e]" />
            </label>
            <div className="flex gap-1">
              {([0, 1, 2, 3] as const).map((n) => (
                <button key={n} type="button" onClick={() => setLevelFilter(n)}
                  className={`h-9 cursor-pointer rounded-md border border-solid px-3 text-[12.5px] font-medium [font-family:inherit] ${levelFilter === n ? "border-[#02665e] bg-[#02665e] text-white" : "border-neutral-200 bg-white text-neutral-700 hover:bg-neutral-50"}`}>
                  {n === 0 ? "All" : levelOf(n).name}
                </button>
              ))}
            </div>
          </div>

          {loading && drivers.length === 0 ? (
            <div className="flex items-center justify-center gap-2 p-12 text-[13px] text-neutral-500"><Loader2 className="h-4 w-4 animate-spin" aria-hidden />Loading drivers...</div>
          ) : sorted.length === 0 ? (
            <div className="p-12 text-center text-[13px] text-neutral-500">No drivers{levelFilter ? ` at ${levelOf(levelFilter).name}` : ""}{search ? " match that search" : ""}.</div>
          ) : (
            <>
              <div className={`overflow-x-auto p-3 ${loading ? "opacity-60" : ""}`}>
                <table className="w-full min-w-[1080px] table-fixed border-collapse text-[13px]">
                  <colgroup>
                    <col className="w-[52px]" /><col /><col className="w-[140px]" /><col className="w-[110px]" /><col className="w-[230px]" />
                    <col className="w-[140px]" /><col className="w-[80px]" /><col className="w-[110px]" /><col className="w-[120px]" /><col className="w-[64px]" />
                  </colgroup>
                  <thead>
                    <tr>
                      <th scope="col" className={`${REG_TH} text-center`}>S/N</th>
                      <SortTh k="driver" label="Driver" />
                      <SortTh k="vehicle" label="Vehicle" />
                      <SortTh k="level" label="Level" />
                      <SortTh k="progress" label="Next level" />
                      <SortTh k="earnings" label="Earnings" align="right" />
                      <SortTh k="trips" label="Trips" align="right" />
                      <SortTh k="rating" label="Rating" />
                      <SortTh k="lastTrip" label="Last trip" />
                      <th scope="col" className={`${REG_TH} text-center`}>Open</th>
                    </tr>
                  </thead>
                  <tbody>
                    {paged.map((d, idx) => {
                      const s = steps.get(d.id)!;
                      return (
                        <tr key={d.id} onDoubleClick={() => setSelected(d)} className={`cursor-pointer transition-colors hover:bg-[#02665e]/[0.04] ${idx % 2 ? "bg-neutral-50/70" : "bg-white"}`}>
                          <td className={`${REG_TD} text-center text-[12.5px] font-medium tabular-nums text-neutral-500`}>{start + idx + 1}</td>
                          <td className={REG_TD}>
                            <span className="flex min-w-0 items-center gap-2.5">
                              <span className="inline-flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full bg-[#02665e]/10 text-[11px] font-semibold text-[#02665e]" aria-hidden>{initials(d.name)}</span>
                              <span className="min-w-0">
                                <span className="block truncate font-medium text-neutral-900">{titleCase(d.name)}</span>
                                <span className="block truncate text-[11.5px] text-neutral-500">{d.phone || d.email}</span>
                              </span>
                              {d.suspendedAt ? <span className="ml-auto rounded bg-rose-50 px-1.5 text-[11px] font-semibold text-rose-700">Suspended</span> : null}
                            </span>
                          </td>
                          <td className={REG_TD}>
                            <span className="block truncate text-neutral-800">{vehicleLabel(d.vehicleType) || "Not set"}</span>
                            {d.plateNumber ? <span className="block truncate font-mono text-[11px] text-neutral-500">{d.plateNumber}</span> : null}
                          </td>
                          <td className={REG_TD}><LevelChip n={d.currentLevel} /></td>
                          <td className={REG_TD}>
                            {s.target ? (
                              <span className="block">
                                <span className="flex items-center justify-between text-[11.5px]">
                                  <span className="truncate text-neutral-500">{s.gap}</span>
                                  <span className="ml-2 font-semibold tabular-nums text-neutral-800">{s.pct}%</span>
                                </span>
                                <span className="mt-1 block"><Bar pct={s.pct} tone={s.target.bar} /></span>
                              </span>
                            ) : <span className="inline-flex items-center gap-1 text-[12px] font-medium text-violet-700"><Award className="h-3.5 w-3.5" aria-hidden />Top level</span>}
                          </td>
                          <td className={`${REG_TD} text-right tabular-nums text-neutral-900`}>{tzs(d.totalEarnings)}</td>
                          <td className={`${REG_TD} text-right tabular-nums text-neutral-900`}>{d.totalTrips.toLocaleString()}</td>
                          <td className={REG_TD}>
                            {d.totalReviews > 0 ? (
                              <span className="inline-flex items-center gap-1"><Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" aria-hidden /><span className="font-semibold tabular-nums">{d.averageRating.toFixed(1)}</span><span className="text-[11.5px] text-neutral-400">({d.totalReviews})</span></span>
                            ) : <span className="text-[12px] text-neutral-400">No ratings</span>}
                          </td>
                          <td className={`${REG_TD} whitespace-nowrap text-[12.5px] text-neutral-600`}>{eatDay(d.lastTripAt)}</td>
                          <td className={`${REG_TD} text-center`}>
                            <button type="button" onClick={() => setSelected(d)} aria-label={`Open ${titleCase(d.name)}`}
                              className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-md border border-solid border-neutral-200 bg-white text-neutral-600 hover:border-[#02665e] hover:text-[#02665e]">
                              <ChevronRight className="h-4 w-4" aria-hidden />
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <div className="flex items-center justify-between border-0 border-t border-solid border-neutral-100 px-4 py-2.5">
                <p className="m-0 text-[12.5px] text-neutral-500">{(start + 1).toLocaleString()} to {Math.min(start + PAGE_SIZE, sorted.length).toLocaleString()} of {sorted.length.toLocaleString()} drivers</p>
                <div className="flex items-center gap-2">
                  <button type="button" onClick={() => setPage((p) => Math.max(1, p - 1))} disabled={safePage <= 1}
                    className="h-8 cursor-pointer rounded-md border border-solid border-neutral-200 bg-white px-3 text-[12.5px] font-medium text-neutral-700 [font-family:inherit] hover:bg-neutral-50 disabled:cursor-not-allowed disabled:opacity-50">Previous</button>
                  <span className="text-[12.5px] tabular-nums text-neutral-600">{safePage} of {pages}</span>
                  <button type="button" onClick={() => setPage((p) => Math.min(pages, p + 1))} disabled={safePage >= pages}
                    className="h-8 cursor-pointer rounded-md border border-solid border-neutral-200 bg-white px-3 text-[12.5px] font-medium text-neutral-700 [font-family:inherit] hover:bg-neutral-50 disabled:cursor-not-allowed disabled:opacity-50">Next</button>
                </div>
              </div>
            </>
          )}
        </section>
      ) : (
        <section className="drv-rise grid grid-cols-1 overflow-hidden rounded-lg border border-solid border-neutral-200 bg-white lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
          <div className="min-w-0 border-0 border-solid border-neutral-100 lg:border-r">
            <div className="space-y-2 border-0 border-b border-solid border-neutral-100 p-3">
              <label className="relative block">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-neutral-400" aria-hidden />
                <input value={messageSearch} onChange={(e) => setMessageSearch(e.target.value)} placeholder="Search driver or message"
                  className="h-9 w-full rounded-md border border-solid border-neutral-200 bg-white pl-9 pr-3 text-[13px] outline-none focus:border-[#02665e]" />
              </label>
              <div className="flex gap-4">
                {(["ALL", "PENDING", "RESPONDED", "RESOLVED"] as const).map((k) => (
                  <button key={k} type="button" onClick={() => setStatusFilter(k)}
                    className={`-mb-px inline-flex cursor-pointer items-center gap-1 border-0 border-b-2 border-solid bg-transparent px-0 py-1.5 text-[12.5px] font-medium [font-family:inherit] ${statusFilter === k ? "border-[#02665e] text-neutral-900" : "border-transparent text-neutral-500 hover:text-neutral-800"}`}>
                    {k === "ALL" ? "All" : k === "PENDING" ? "Waiting" : k === "RESPONDED" ? "Replied" : "Resolved"}
                    <span className="text-[11px] tabular-nums text-neutral-400">{msgCounts[k]}</span>
                  </button>
                ))}
              </div>
            </div>
            {messagesLoading ? (
              <div className="flex items-center justify-center gap-2 p-10 text-[13px] text-neutral-500"><Loader2 className="h-4 w-4 animate-spin" aria-hidden />Loading messages...</div>
            ) : shownMessages.length === 0 ? (
              <p className="m-0 p-10 text-center text-[13px] text-neutral-500">No messages here.</p>
            ) : (
              <ul className="m-0 max-h-[560px] list-none divide-y divide-neutral-100 overflow-y-auto p-0">
                {shownMessages.map((m) => (
                  <li key={m.id}>
                    <button type="button" onClick={() => { setSelectedMessage(m); setMsgErr(null); }}
                      className={`flex w-full cursor-pointer gap-3 border-0 px-4 py-3 text-left [font-family:inherit] ${selectedMessage?.id === m.id ? "bg-[#02665e]/[0.06]" : "bg-transparent hover:bg-neutral-50"}`}>
                      <span className="inline-flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full bg-neutral-100 text-[11px] font-semibold text-neutral-600" aria-hidden>{initials(m.driverName)}</span>
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center justify-between gap-2">
                          <span className="truncate text-[13px] font-semibold text-neutral-900">{titleCase(m.driverName)}</span>
                          <span className={`flex-shrink-0 text-[11px] font-semibold ${m.status === "PENDING" ? "text-amber-700" : m.status === "RESPONDED" ? "text-sky-700" : "text-emerald-700"}`}>
                            {m.status === "PENDING" ? "Waiting" : m.status === "RESPONDED" ? "Replied" : "Resolved"}
                          </span>
                        </span>
                        <span className="mt-0.5 block truncate text-[12.5px] text-neutral-600">{m.message}</span>
                        <span className="mt-0.5 block text-[11px] text-neutral-400">{eatStamp(m.createdAt)}{m.responses?.length ? ` · ${m.responses.length} ${m.responses.length === 1 ? "reply" : "replies"}` : ""}</span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="min-w-0 p-4">
            {selectedMessage ? (
              <div className="space-y-3">
                <div className="flex items-center gap-3">
                  <span className="inline-flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-full bg-[#02665e]/10 text-[12px] font-semibold text-[#02665e]" aria-hidden>{initials(selectedMessage.driverName)}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[14px] font-semibold text-neutral-900">{titleCase(selectedMessage.driverName)}</span>
                    <span className="block truncate text-[12px] text-neutral-500">{selectedMessage.driverPhone || selectedMessage.driverEmail}</span>
                  </span>
                  <Link href={recordHref("driver", selectedMessage.driverId)} className="text-[12.5px] font-semibold text-[#02665e] no-underline hover:underline">Driver file</Link>
                </div>
                <div className="rounded-md bg-neutral-50 p-3">
                  <p className="m-0 whitespace-pre-wrap text-[13px] leading-6 text-neutral-800">{selectedMessage.message}</p>
                  <p className="m-0 mt-1 flex items-center gap-1 text-[11px] text-neutral-400"><Clock className="h-3 w-3" aria-hidden />{eatStamp(selectedMessage.createdAt)}</p>
                </div>
                {selectedMessage.responses?.map((r) => (
                  <div key={r.id} className="ml-8 rounded-md border border-solid border-[#02665e]/20 bg-[#02665e]/[0.04] p-3">
                    <p className="m-0 whitespace-pre-wrap text-[13px] leading-6 text-neutral-800">{r.message}</p>
                    <p className="m-0 mt-1 text-[11px] text-neutral-500">{r.adminName} · {eatStamp(r.createdAt)}</p>
                  </div>
                ))}
                <div>
                  <textarea value={responseText} onChange={(e) => setResponseText(e.target.value)} rows={4} placeholder="Write a reply to the driver"
                    className="w-full resize-none rounded-md border border-solid border-neutral-200 p-3 text-[13px] outline-none [font-family:inherit] focus:border-[#02665e]" />
                  {msgErr ? <p className="m-0 mt-1 text-[12px] text-rose-700">{msgErr}</p> : null}
                  <div className="mt-2 flex justify-end gap-2">
                    {selectedMessage.status !== "RESOLVED" ? (
                      <button type="button" onClick={() => void resolveMessage(selectedMessage.id)}
                        className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-md border border-solid border-neutral-200 bg-white px-3 text-[13px] font-semibold text-neutral-700 [font-family:inherit] hover:bg-neutral-50">
                        <CheckCircle2 className="h-4 w-4" aria-hidden />Mark resolved
                      </button>
                    ) : null}
                    <button type="button" onClick={() => void sendResponse(selectedMessage.id)} disabled={!responseText.trim() || sending}
                      className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-md border-0 bg-[#02665e] px-4 text-[13px] font-semibold text-white [font-family:inherit] hover:bg-[#015049] disabled:cursor-not-allowed disabled:opacity-50">
                      {sending ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Send className="h-4 w-4" aria-hidden />}Send reply
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <div className="flex h-full min-h-[240px] flex-col items-center justify-center text-center text-[13px] text-neutral-500">
                <MessageSquare className="mb-2 h-8 w-8 text-neutral-300" aria-hidden />Pick a message to read and reply.
              </div>
            )}
          </div>
        </section>
      )}

      {selected ? (() => {
        const d = selected;
        const s = steps.get(d.id) ?? nextStep(d, rules);
        const nextBenefits = s.target ? rules.benefits?.[String(s.target.n)] ?? [] : [];
        const pipe = [
          { label: "Waiting", n: d.pendingPayouts, tone: "bg-amber-400" },
          { label: "Verified", n: d.verifiedPayouts, tone: "bg-teal-500" },
          { label: "Approved", n: d.approvedPayouts, tone: "bg-sky-500" },
          { label: "Paid", n: d.paidTrips, tone: "bg-[#02665e]" },
        ];
        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-neutral-950/50 p-4" role="dialog" aria-modal="true" onMouseDown={(e) => { if (e.target === e.currentTarget) closeDetails(); }}>
            <div className="drv drv-rise flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-lg border border-solid border-neutral-200 bg-white shadow-2xl">
              <header className="bg-[#0b2420] px-5 pb-4 pt-4 text-white">
                <div className="flex items-start gap-3">
                  <span className="inline-flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-full bg-white/10 text-[14px] font-semibold" aria-hidden>{initials(d.name)}</span>
                  <div className="min-w-0 flex-1">
                    <p className="m-0 text-[12px] font-semibold text-emerald-300/90">Driver level</p>
                    <h2 className="m-0 mt-0.5 truncate text-[18px] font-semibold">{titleCase(d.name)}</h2>
                    <p className="m-0 mt-0.5 truncate text-[12px] text-white/55">{[vehicleLabel(d.vehicleType), d.plateNumber, d.region].filter(Boolean).join(" · ")}</p>
                  </div>
                  <button type="button" onClick={closeDetails} aria-label="Close" className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-md border border-solid border-white/15 bg-transparent text-white/70 hover:bg-white/10 hover:text-white"><X className="h-4 w-4" /></button>
                </div>
                <div className="mt-4 flex items-center gap-2 text-[12px]">
                  {LEVELS.map((l, i) => (
                    <span key={l.name} className="flex flex-1 items-center gap-2">
                      <span className={`inline-flex items-center gap-1 rounded px-2 py-0.5 font-semibold ${l.n === d.currentLevel ? "bg-white text-neutral-900" : l.n < d.currentLevel ? "bg-white/15 text-white" : "bg-transparent text-white/40 ring-1 ring-inset ring-white/15"}`}>
                        {l.n <= d.currentLevel ? <Check className="h-3 w-3" aria-hidden /> : null}{l.name}
                      </span>
                      {i < LEVELS.length - 1 ? (
                        <span className="h-1 flex-1 overflow-hidden rounded-full bg-white/10" aria-hidden>
                          <span className="drv-seg block h-full rounded-full bg-emerald-400" style={{ width: `${l.n < d.currentLevel ? 100 : l.n === d.currentLevel ? s.pct : 0}%` }} />
                        </span>
                      ) : null}
                    </span>
                  ))}
                </div>
              </header>

              <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-5">
                {s.target && s.rule ? (
                  <section>
                    <h3 className="m-0 text-[13.5px] font-semibold text-neutral-900">Two ways to reach {s.target.name}</h3>
                    <p className="m-0 mt-0.5 text-[12px] text-neutral-500">Either one is enough. {s.gap} is the shorter way.</p>
                    <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div className="rounded-md border border-solid border-neutral-200 p-3">
                        <p className="m-0 text-[12px] font-semibold text-neutral-500">Way 1: earnings</p>
                        <p className="m-0 mt-1 text-[15px] font-semibold tabular-nums text-neutral-900">{tzs(d.totalEarnings)} <span className="text-[12px] font-normal text-neutral-400">of {short(s.rule.earnings)}</span></p>
                        <span className="mt-2 block"><Bar pct={s.earnPct} tone={s.target.bar} /></span>
                        <p className="m-0 mt-1.5 text-[11.5px] text-neutral-500">{s.earnPct >= 100 ? "Met" : `${tzs(Math.max(0, s.rule.earnings - d.totalEarnings))} to go`}</p>
                      </div>
                      <div className="rounded-md border border-solid border-neutral-200 p-3">
                        <p className="m-0 text-[12px] font-semibold text-neutral-500">Way 2: trips and rating</p>
                        <p className="m-0 mt-1 text-[15px] font-semibold tabular-nums text-neutral-900">{d.totalTrips.toLocaleString()} trips <span className="text-[12px] font-normal text-neutral-400">of {s.rule.trips}</span></p>
                        <span className="mt-2 block"><Bar pct={s.tripPct} tone={s.target.bar} /></span>
                        <p className={`m-0 mt-1.5 flex items-center gap-1 text-[11.5px] ${s.ratingOk ? "text-emerald-700" : "text-amber-700"}`}>
                          <Star className={`h-3 w-3 ${s.ratingOk ? "fill-emerald-600 text-emerald-600" : "fill-amber-500 text-amber-500"}`} aria-hidden />
                          {d.totalReviews ? `Rated ${d.averageRating.toFixed(1)}` : "No ratings yet"}, needs {s.rule.rating.toFixed(1)}+{s.ratingOk ? ", met" : ""}
                        </p>
                      </div>
                    </div>
                  </section>
                ) : (
                  <section className="flex items-center gap-3 rounded-md bg-violet-50 p-3 text-[13px] text-violet-900">
                    <Gem className="h-5 w-5 text-violet-600" aria-hidden />Diamond is the top level. Nothing more to unlock.
                  </section>
                )}

                <section className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  {[
                    ["Trip fares", tzs(d.grossRevenue)],
                    ["NoLSAF commission", tzs(d.nolsafRevenue)],
                    ["Paid to driver", tzs(d.paidEarnings)],
                    ["Last paid", eatDay(d.lastPaidAt)],
                  ].map(([k, v]) => (
                    <div key={k} className="rounded-md bg-neutral-50 p-3">
                      <p className="m-0 text-[11.5px] text-neutral-500">{k}</p>
                      <p className="m-0 mt-0.5 truncate text-[13.5px] font-semibold tabular-nums text-neutral-900">{v}</p>
                    </div>
                  ))}
                </section>

                <section>
                  <h3 className="m-0 text-[13.5px] font-semibold text-neutral-900">Payouts <span className="text-[12px] font-normal text-neutral-500">{d.invoiceCount} raised</span></h3>
                  <div className="mt-2 flex h-2 overflow-hidden rounded-full bg-neutral-100" aria-hidden>
                    {pipe.map((p) => <span key={p.label} className={`drv-seg block h-full ${p.tone}`} style={{ width: `${d.invoiceCount ? (p.n / d.invoiceCount) * 100 : 0}%` }} />)}
                  </div>
                  <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[12px] text-neutral-600">
                    {pipe.map((p) => <span key={p.label} className="inline-flex items-center gap-1.5"><span className={`h-2 w-2 rounded-full ${p.tone}`} aria-hidden />{p.label} <span className="font-semibold tabular-nums text-neutral-900">{p.n}</span></span>)}
                  </div>
                </section>

                <section className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="rounded-md border border-solid border-neutral-200 p-3">
                    <p className="m-0 flex items-center gap-1.5 text-[12px] font-semibold text-neutral-500"><LevelChip n={d.currentLevel} />has now</p>
                    <ul className="m-0 mt-2 list-none space-y-1 p-0">
                      {d.levelBenefits.map((b) => <li key={b} className="flex items-start gap-1.5 text-[12.5px] text-neutral-700"><Check className="mt-0.5 h-3 w-3 flex-shrink-0 text-[#02665e]" aria-hidden />{b}</li>)}
                    </ul>
                  </div>
                  {s.target ? (
                    <div className="rounded-md border border-dashed border-neutral-300 p-3">
                      <p className="m-0 flex items-center gap-1.5 text-[12px] font-semibold text-neutral-500"><LevelChip n={s.target.n} />unlocks</p>
                      <ul className="m-0 mt-2 list-none space-y-1 p-0">
                        {nextBenefits.filter((b) => !d.levelBenefits.includes(b)).map((b) => <li key={b} className="flex items-start gap-1.5 text-[12.5px] text-neutral-500"><span className={`mt-1.5 h-1.5 w-1.5 flex-shrink-0 rounded-full ${s.target!.dot}`} aria-hidden />{b}</li>)}
                      </ul>
                    </div>
                  ) : null}
                </section>
              </div>

              <footer className="flex items-center justify-between gap-2 border-0 border-t border-solid border-neutral-100 px-5 py-3">
                <span className="text-[12px] text-neutral-500">Last trip {eatDay(d.lastTripAt)} · {d.totalReviews} {d.totalReviews === 1 ? "review" : "reviews"}</span>
                <Link href={recordHref("driver", d.id)} className="inline-flex h-9 items-center gap-1.5 rounded-md bg-[#02665e] px-4 text-[13px] font-semibold text-white no-underline hover:bg-[#015049]">
                  Driver file<ChevronRight className="h-4 w-4" aria-hidden />
                </Link>
              </footer>
            </div>
          </div>
        );
      })() : null}
    </div>
  );
}
