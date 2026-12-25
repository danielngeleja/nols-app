"use client";

// Tour payouts: the road that moves an operator's share from a paid booking to
// money in their account. Each stage says who acts next (operator or admin), what is
// sitting there and how long it has waited; the stages double as the list filter.
// Data: /api/admin/tour-revenue/overview (one row per tour booking).

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  ChevronsUpDown,
  Eye,
  Hand,
  Hourglass,
  Search,
  SearchCheck,
  Send,
  ThumbsUp,
  X,
  type LucideIcon,
} from "lucide-react";
import DeskHeader, { DeskNext, DeskTabs } from "@/components/admin/DeskHeader";
import PayoutRoad from "@/components/admin/PayoutRoad";
import apiClient from "@/lib/apiClient";
import { useAdminHref } from "@/lib/adminRecordRefs";

type RevenueStatus = "DRAFT" | "NEW" | "CLAIMED" | "VERIFIED" | "APPROVED" | "DISBURSED" | "REJECTED" | "CANCELLED";

interface TourRevenueRecord {
  id: number;
  bookingId: number;
  bookingCode: string;
  operatorAgentId: number;
  operatorName: string;
  tourTitle: string;
  destination: string;
  numberOfPeople: number;
  grossAmount: number;
  commissionPercent: number;
  commissionAmount: number;
  taxPercent: number;
  taxAmount: number;
  netAmount: number;
  currency: string;
  status: RevenueStatus;
  /** False when no payment from the guest is recorded. */
  guestPaid?: boolean;
  paymentAccess?: { status?: string; expiresAt?: string | null } | null;
  paymentRef: string | null;
  rejectionReason: string | null;
  stageSince?: string | null;
  tripStart?: string | null;
  createdAt: string;
  updatedAt: string;
}

interface RevenueSummary {
  total: number;
  draft: number;
  new: number;
  claimed: number;
  verified: number;
  approved: number;
  disbursed: number;
  rejected: number;
  cancelled?: number;
  totalAmount: number;
  disbursedAmount: number;
}

type Filter = RevenueStatus | "ALL";
type SortKey = "createdAt" | "bookingCode" | "operatorName" | "tourTitle" | "grossAmount" | "commissionAmount" | "netAmount" | "waiting";

// The conveyor. `actor` is who must move the record forward; `staleDays` is when waiting turns amber.
const STAGES: Array<{ key: RevenueStatus; label: string; actor: "operator" | "admin" | "done"; next: string; staleDays: number; Icon: LucideIcon }> = [
  { key: "NEW", label: "Paid, not claimed", actor: "operator", next: "operator claims it", staleDays: 14, Icon: Hourglass },
  { key: "CLAIMED", label: "Claimed", actor: "admin", next: "you check the claim", staleDays: 2, Icon: Hand },
  { key: "VERIFIED", label: "Verified", actor: "admin", next: "you approve it", staleDays: 2, Icon: SearchCheck },
  { key: "APPROVED", label: "Approved", actor: "admin", next: "you send it", staleDays: 3, Icon: ThumbsUp },
  { key: "DISBURSED", label: "Paid out", actor: "done", next: "with the operator", staleDays: Infinity, Icon: Send },
];

const STATE_PILL: Record<RevenueStatus, { label: string; pill: string }> = {
  DRAFT: { label: "Unpaid checkout", pill: "bg-neutral-100 text-neutral-600" },
  NEW: { label: "Not claimed", pill: "bg-sky-50 text-sky-700" },
  CLAIMED: { label: "Claimed", pill: "bg-amber-50 text-amber-700" },
  VERIFIED: { label: "Verified", pill: "bg-amber-50 text-amber-700" },
  APPROVED: { label: "Approved", pill: "bg-emerald-50 text-emerald-700" },
  DISBURSED: { label: "Paid out", pill: "bg-emerald-600 text-white" },
  REJECTED: { label: "Rejected", pill: "bg-rose-50 text-rose-700" },
  CANCELLED: { label: "Booking cancelled", pill: "bg-rose-50 text-rose-700" },
};

function money(value: number, currency = "USD") {
  try {
    return new Intl.NumberFormat("en", { style: "currency", currency, maximumFractionDigits: 0, currencyDisplay: "narrowSymbol" }).format(Math.round(Number(value || 0)));
  } catch {
    return `${currency} ${Math.round(Number(value || 0)).toLocaleString()}`;
  }
}

function daysSince(iso?: string | null) {
  if (!iso) return null;
  const t = new Date(iso).getTime();
  if (!Number.isFinite(t)) return null;
  return Math.max(0, Math.floor((Date.now() - t) / 86_400_000));
}

function ageLabel(days: number | null) {
  if (days == null) return "";
  return days === 0 ? "today" : days === 1 ? "1 day" : `${days} days`;
}

function eatDate(iso?: string | null) {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Africa/Dar_es_Salaam" }) + " EAT";
}

function tokenLeft(expiresAt: string | null | undefined, nowMs: number) {
  const ms = expiresAt ? new Date(expiresAt).getTime() : 0;
  if (!Number.isFinite(ms) || ms <= nowMs) return null;
  const s = Math.floor((ms - nowMs) / 1000);
  return `${Math.floor(s / 3600)}h ${String(Math.floor((s % 3600) / 60)).padStart(2, "0")}m`;
}


export default function AdminTourRevenueOverview() {
  const recordHref = useAdminHref();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [summary, setSummary] = useState<RevenueSummary | null>(null);
  const [revenues, setRevenues] = useState<TourRevenueRecord[]>([]);
  const [currency, setCurrency] = useState("USD");
  const [filter, setFilter] = useState<Filter>("ALL");
  const [query, setQuery] = useState("");
  const [operatorFilter, setOperatorFilter] = useState("");
  const [amountMin, setAmountMin] = useState("");
  const [amountMax, setAmountMax] = useState("");
  const [showFilters, setShowFilters] = useState(false);
  const [sortBy, setSortBy] = useState<SortKey>("createdAt");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");
  const [page, setPage] = useState(1);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const pageSize = 12;

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiClient.get<{ ok: boolean; summary: RevenueSummary; revenues: TourRevenueRecord[]; agentCommissionCurrency?: string }>("/api/admin/tour-revenue/overview");
      if (res.data.ok) {
        setSummary(res.data.summary);
        setRevenues(res.data.revenues);
        setCurrency(res.data.agentCommissionCurrency || res.data.revenues[0]?.currency || "USD");
      }
    } catch (e: any) {
      setError(e?.response?.data?.error || e?.message || "Failed to load tour payouts");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  // Payment-link countdowns only tick while unpaid checkouts are on screen.
  useEffect(() => {
    if (filter !== "DRAFT") return;
    setNowMs(Date.now());
    const id = window.setInterval(() => setNowMs(Date.now()), 30_000);
    return () => window.clearInterval(id);
  }, [filter]);

  // ── Road numbers ──
  const stageStats = useMemo(() => {
    const out = {} as Record<RevenueStatus, { count: number; amount: number; oldest: number | null; stale: number }>;
    (Object.keys(STATE_PILL) as RevenueStatus[]).forEach((k) => { out[k] = { count: 0, amount: 0, oldest: null, stale: 0 }; });
    for (const r of revenues) {
      const s = out[r.status];
      if (!s) continue;
      s.count += 1;
      s.amount += r.status === "DRAFT" ? Number(r.grossAmount || 0) : Number(r.netAmount || 0);
      const age = daysSince(r.stageSince);
      if (age != null) {
        s.oldest = s.oldest == null ? age : Math.max(s.oldest, age);
        const stage = STAGES.find((x) => x.key === r.status);
        if (stage && age > stage.staleDays) s.stale += 1;
      }
    }
    return out;
  }, [revenues]);

  const cancelledLive = revenues.filter((r) => r.status === "CANCELLED").length;

  // Approved to pay the operator, though the guest's own payment was never recorded.
  const noGuestMoney = revenues.filter((r) => r.status === "APPROVED" && r.guestPaid === false);

  // The single most useful next move for an admin.
  const nextMove = (() => {
    const approved = stageStats.APPROVED;
    if (noGuestMoney.length) return { text: `Held: ${noGuestMoney.length} approved ${noGuestMoney.length === 1 ? "payout has" : "payouts have"} no guest payment on record.`, filter: "APPROVED" as Filter, cta: "Check them" };
    if (approved.count) return { text: `Send ${approved.count} approved ${approved.count === 1 ? "payout" : "payouts"} worth ${money(approved.amount, currency)}.`, href: "/admin/disbursements", cta: "Open Disbursements" };
    const verified = stageStats.VERIFIED;
    if (verified.count) return { text: `Approve ${verified.count} verified ${verified.count === 1 ? "claim" : "claims"}${verified.oldest ? `, oldest waiting ${ageLabel(verified.oldest)}` : ""}.`, filter: "VERIFIED" as Filter, cta: "Show them" };
    const claimed = stageStats.CLAIMED;
    if (claimed.count) return { text: `Verify ${claimed.count} new ${claimed.count === 1 ? "claim" : "claims"}${claimed.oldest ? `, oldest waiting ${ageLabel(claimed.oldest)}` : ""}.`, filter: "CLAIMED" as Filter, cta: "Show them" };
    if (stageStats.NEW.count) return { text: `Nothing waits on you. ${stageStats.NEW.count} paid ${stageStats.NEW.count === 1 ? "booking is" : "bookings are"} waiting for the operator to claim.`, filter: "NEW" as Filter, cta: "See them" };
    return { text: "Nothing waits on you. Every payout is either sent or not yet earned.", cta: null };
  })();

  // ── List ──
  const operators = useMemo(() => {
    const map = new Map<number, string>();
    revenues.forEach((r) => { if (r.operatorAgentId) map.set(r.operatorAgentId, r.operatorName); });
    return Array.from(map.entries()).map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name));
  }, [revenues]);

  const filtered = useMemo(() => {
    let rows = filter === "ALL" ? revenues.filter((r) => r.status !== "DRAFT") : revenues.filter((r) => r.status === filter);
    const q = query.trim().toLowerCase();
    if (q) rows = rows.filter((r) => `${r.bookingCode} ${r.operatorName} ${r.tourTitle} ${r.destination} ${r.paymentRef || ""}`.toLowerCase().includes(q));
    if (operatorFilter) rows = rows.filter((r) => String(r.operatorAgentId) === operatorFilter);
    const min = Number(amountMin);
    if (amountMin && Number.isFinite(min)) rows = rows.filter((r) => Number(r.grossAmount || 0) >= min);
    const max = Number(amountMax);
    if (amountMax && Number.isFinite(max)) rows = rows.filter((r) => Number(r.grossAmount || 0) <= max);
    return rows;
  }, [revenues, filter, query, operatorFilter, amountMin, amountMax]);

  const sorted = useMemo(() => {
    const read = (r: TourRevenueRecord): number | string => {
      switch (sortBy) {
        case "bookingCode": return r.bookingCode.toLowerCase();
        case "operatorName": return r.operatorName.toLowerCase();
        case "tourTitle": return r.tourTitle.toLowerCase();
        case "grossAmount": return Number(r.grossAmount || 0);
        case "commissionAmount": return Number(r.commissionAmount || 0);
        case "netAmount": return Number(r.netAmount || 0);
        case "waiting": return daysSince(r.stageSince) ?? -1;
        default: return new Date(r.createdAt).getTime() || 0;
      }
    };
    return [...filtered].sort((a, b) => {
      const av = read(a);
      const bv = read(b);
      const cmp = typeof av === "number" && typeof bv === "number" ? av - bv : String(av).localeCompare(String(bv));
      return sortDir === "asc" ? cmp : -cmp;
    });
  }, [filtered, sortBy, sortDir]);

  useEffect(() => { setPage(1); }, [filter, query, operatorFilter, amountMin, amountMax]);
  const pages = Math.max(1, Math.ceil(sorted.length / pageSize));
  const safePage = Math.min(page, pages);
  const shown = sorted.slice((safePage - 1) * pageSize, safePage * pageSize);

  const totals = filtered.reduce(
    (t, r) => ({ gross: t.gross + Number(r.grossAmount || 0), commission: t.commission + Number(r.commissionAmount || 0), tax: t.tax + Number(r.taxAmount || 0), net: t.net + Number(r.netAmount || 0) }),
    { gross: 0, commission: 0, tax: 0, net: 0 },
  );
  const draftView = filter === "DRAFT";
  const activeChips = [
    operatorFilter ? { key: "op", label: operators.find((o) => String(o.id) === operatorFilter)?.name || "Operator", clear: () => setOperatorFilter("") } : null,
    amountMin ? { key: "min", label: `From ${money(Number(amountMin), currency)}`, clear: () => setAmountMin("") } : null,
    amountMax ? { key: "max", label: `Up to ${money(Number(amountMax), currency)}`, clear: () => setAmountMax("") } : null,
  ].filter(Boolean) as Array<{ key: string; label: string; clear: () => void }>;

  const onSort = (key: SortKey) => {
    if (sortBy === key) { setSortDir((d) => (d === "asc" ? "desc" : "asc")); return; }
    setSortBy(key);
    setSortDir(key === "createdAt" || key === "waiting" || key.endsWith("Amount") ? "desc" : "asc");
  };
  const sortIcon = (key: SortKey) =>
    sortBy !== key ? <ChevronsUpDown className="h-3 w-3 text-neutral-300" /> : sortDir === "asc" ? <ChevronUp className="h-3 w-3 text-emerald-700" /> : <ChevronDown className="h-3 w-3 text-emerald-700" />;
  const pickStage = (key: Filter) => setFilter((cur) => (cur === key ? "ALL" : key));

  return (
    <div id="tour-payouts" className="w-full min-w-0 space-y-4">
      <style>{`#tour-payouts, #tour-payouts * { box-sizing: border-box; }`}</style>

      <DeskHeader title="Tour payouts" busy={loading} onRefresh={() => void load()} links={[{ href: "/admin/disbursements", label: "Disbursements" }, { href: "/admin/agents/tour-bookings", label: "Tour commerce" }]}
        scene={<PayoutRoad barred={noGuestMoney.length > 0} arrived={stageStats.DISBURSED.count > 0} stops={STAGES.map((stage) => {
          const s = stageStats[stage.key];
          return { load: s.count ? money(s.amount, currency) : undefined, Icon: stage.Icon, name: stage.label, need: stage.actor === "admin" && s.count > 0, on: filter === stage.key, onPick: () => pickStage(stage.key),
            value: summary ? String(s.count) : loading ? "..." : "Not read", detail: s.count ? `${stage.actor === "done" ? money(s.amount, currency) : s.oldest != null ? `oldest ${ageLabel(s.oldest)}` : "waiting"}` : stage.next };
        })} />}
        foot={<>
          <DeskTabs label="Off the line" tabs={([["DRAFT", "Unpaid checkouts", stageStats.DRAFT.count], ["REJECTED", "Rejected claims", stageStats.REJECTED.count], ["CANCELLED", "Cancelled bookings", cancelledLive]] as const).map(([key, name, count]) => ({ name, count: summary ? String(count) : "...", on: filter === key, onPick: () => pickStage(key) }))} />
          {summary && nextMove.cta ? <><p data-need={noGuestMoney.length > 0 || undefined} style={{ marginLeft: "auto" }}>{noGuestMoney.length ? <AlertTriangle aria-hidden /> : null}{nextMove.text}</p><span><DeskNext href={"href" in nextMove ? nextMove.href : undefined} onPick={() => { if ("filter" in nextMove && nextMove.filter) setFilter(nextMove.filter); }}>{nextMove.cta}</DeskNext></span></> : summary ? <p style={{ marginLeft: "auto" }}>{nextMove.text}</p> : null}
        </>} />

      {error ? (
        <div role="alert" className="flex items-start gap-2 rounded-xl border border-solid border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" aria-hidden /> {error}
        </div>
      ) : null}

      {cancelledLive > 0 ? (
        <div className="flex items-start gap-2 rounded-xl border border-solid border-rose-200 bg-rose-50/60 px-4 py-3 text-sm text-rose-900">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" aria-hidden />
          <span className="flex-1">
            <span className="font-semibold">{cancelledLive} cancelled or refunded {cancelledLive === 1 ? "booking still has" : "bookings still have"} a payout on record.</span>{" "}
            They are kept off the road so nobody pays them by mistake.
          </span>
          <button type="button" onClick={() => setFilter("CANCELLED")} className="shrink-0 border-0 bg-transparent p-0 text-xs font-semibold text-rose-700 hover:underline">Review</button>
        </div>
      ) : null}

      {/* List */}
      <section className="min-w-0 overflow-hidden rounded-2xl border border-solid border-neutral-200 bg-white">
        <div className="flex flex-col gap-2.5 px-5 pb-3 pt-4 sm:flex-row sm:items-center">
          <p className="m-0 shrink-0 text-[11px] font-semibold uppercase tracking-[0.1em] text-neutral-500">
            {filter === "ALL" ? "All payouts" : STATE_PILL[filter].label}
          </p>
          <div className="relative min-w-0 flex-1 sm:ml-3">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-neutral-400" aria-hidden />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Booking code, operator, tour or receipt"
              aria-label="Search tour payouts"
              className="block h-9 w-full rounded-lg border border-solid border-neutral-200 bg-white pl-9 pr-8 text-xs text-neutral-900 outline-none transition placeholder:text-neutral-400 focus:border-emerald-400 focus:ring-2 focus:ring-emerald-100"
            />
            {query ? <button type="button" onClick={() => setQuery("")} aria-label="Clear search" className="absolute right-1.5 top-1/2 grid h-6 w-6 -translate-y-1/2 cursor-pointer place-items-center rounded border-0 bg-transparent text-neutral-400 hover:bg-neutral-100"><X className="h-3.5 w-3.5" /></button> : null}
          </div>
          <button
            type="button"
            onClick={() => setShowFilters((v) => !v)}
            aria-expanded={showFilters}
            className={`inline-flex h-9 shrink-0 cursor-pointer items-center gap-1.5 rounded-lg border border-solid px-3 text-xs font-semibold ${showFilters || activeChips.length ? "border-emerald-300 bg-emerald-50 text-emerald-800" : "border-neutral-200 bg-white text-neutral-600"}`}
          >
            Filters{activeChips.length ? ` (${activeChips.length})` : ""}
          </button>
          {filter !== "ALL" ? (
            <button type="button" onClick={() => setFilter("ALL")} className="h-9 shrink-0 cursor-pointer rounded-lg border-0 bg-transparent px-2 text-xs font-semibold text-neutral-500 hover:text-neutral-900">Show all</button>
          ) : null}
        </div>

        {showFilters ? (
          <div className="grid grid-cols-1 gap-3 border-0 border-t border-solid border-neutral-100 bg-neutral-50/60 px-5 py-3 sm:grid-cols-3">
            <label className="min-w-0">
              <span className="mb-1 block text-[11px] font-semibold text-neutral-500">Operator</span>
              <select value={operatorFilter} onChange={(e) => setOperatorFilter(e.target.value)} className="block h-9 w-full rounded-lg border border-solid border-neutral-200 bg-white px-2.5 text-xs text-neutral-900 outline-none focus:border-emerald-400">
                <option value="">Every operator</option>
                {operators.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
              </select>
            </label>
            <label className="min-w-0">
              <span className="mb-1 block text-[11px] font-semibold text-neutral-500">Booking at least ({currency})</span>
              <input type="number" min={0} value={amountMin} onChange={(e) => setAmountMin(e.target.value)} placeholder="0" className="block h-9 w-full rounded-lg border border-solid border-neutral-200 bg-white px-2.5 text-xs text-neutral-900 outline-none focus:border-emerald-400" />
            </label>
            <label className="min-w-0">
              <span className="mb-1 block text-[11px] font-semibold text-neutral-500">Booking at most ({currency})</span>
              <input type="number" min={0} value={amountMax} onChange={(e) => setAmountMax(e.target.value)} placeholder="No limit" className="block h-9 w-full rounded-lg border border-solid border-neutral-200 bg-white px-2.5 text-xs text-neutral-900 outline-none focus:border-emerald-400" />
            </label>
          </div>
        ) : null}

        {activeChips.length ? (
          <div className="flex flex-wrap items-center gap-2 border-0 border-t border-solid border-neutral-100 px-5 py-2.5">
            {activeChips.map((c) => (
              <span key={c.key} className="inline-flex items-center gap-1 rounded-full bg-emerald-50 py-0.5 pl-2.5 pr-1 text-[11px] font-semibold text-emerald-800">
                {c.label}
                <button type="button" onClick={c.clear} aria-label={`Remove ${c.label}`} className="grid h-5 w-5 cursor-pointer place-items-center rounded-full border-0 bg-transparent text-emerald-700 hover:bg-emerald-100"><X className="h-3 w-3" /></button>
              </span>
            ))}
          </div>
        ) : null}

        {/* What the rows on screen add up to */}
        <dl className="m-0 grid grid-cols-2 gap-px border-0 border-y border-solid border-neutral-100 bg-neutral-100 lg:grid-cols-4">
          {[
            { label: draftView ? "Would have been paid" : "Travellers paid", value: money(totals.gross, currency), tone: "text-neutral-900" },
            { label: "NoLSAF commission", value: draftView ? "None yet" : money(totals.commission, currency), tone: "text-violet-700" },
            { label: "Tax", value: draftView ? "None yet" : money(totals.tax, currency), tone: "text-neutral-900" },
            { label: "To operators", value: draftView ? "None yet" : money(totals.net, currency), tone: "text-emerald-700" },
          ].map((f) => (
            <div key={f.label} className="min-w-0 bg-white px-5 py-3">
              <dt className="text-[11px] text-neutral-500">{f.label}</dt>
              <dd className={`m-0 mt-0.5 truncate text-base font-bold tabular-nums ${f.tone}`}>{f.value}</dd>
            </div>
          ))}
        </dl>

        <div className="relative overflow-x-auto">
          <table className="w-full min-w-[1050px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-0 border-b border-solid border-neutral-100">
                {([
                  ["bookingCode", "Booking", "left"],
                  ["operatorName", "Operator", "left"],
                  ["tourTitle", "Tour", "left"],
                  ["grossAmount", draftView ? "Would pay" : "Paid", "right"],
                  ["commissionAmount", "NoLSAF", "right"],
                  ["netAmount", "To operator", "right"],
                  ["waiting", draftView ? "Payment link" : "Stage", "left"],
                ] as const).map(([key, label, align]) => (
                  <th key={key} className={`px-3 py-2.5 first:pl-5 ${align === "right" ? "text-right" : ""}`}>
                    <button type="button" onClick={() => onSort(key)} className="inline-flex cursor-pointer items-center gap-1 border-0 bg-transparent p-0 text-[10px] font-bold uppercase tracking-wide text-neutral-400 hover:text-neutral-700">
                      {label} {sortIcon(key)}
                    </button>
                  </th>
                ))}
                <th className="px-3 py-2.5 pr-5"><span className="sr-only">Open</span></th>
              </tr>
            </thead>
            <tbody>
              {loading && revenues.length === 0 ? (
                <tr><td colSpan={8} className="px-5 py-12 text-center text-neutral-500">Loading payouts</td></tr>
              ) : shown.length === 0 ? (
                <tr><td colSpan={8} className="px-5 py-12 text-center text-neutral-500">{query || activeChips.length ? "Nothing matches these filters." : filter === "ALL" ? "No paid tour booking yet." : `Nothing in ${STATE_PILL[filter].label.toLowerCase()}.`}</td></tr>
              ) : (
                shown.map((r) => {
                  const pill = STATE_PILL[r.status] ?? STATE_PILL.NEW;
                  const stage = STAGES.find((s) => s.key === r.status);
                  const age = daysSince(r.stageSince);
                  const stale = stage && age != null && age > stage.staleDays;
                  const isDraft = r.status === "DRAFT";
                  const left = isDraft ? tokenLeft(r.paymentAccess?.expiresAt, nowMs) : null;
                  return (
                    <tr key={r.id} className="border-0 border-b border-solid border-neutral-100 transition hover:bg-emerald-50/40">
                      <td className="px-3 py-3 pl-5">
                        <div className="whitespace-nowrap font-mono text-[11px] font-semibold text-neutral-800">{r.bookingCode}</div>
                        <div className="whitespace-nowrap text-[11px] text-neutral-400">{eatDate(r.createdAt)}</div>
                        {r.paymentRef ? <div className="whitespace-nowrap text-[11px] font-semibold text-emerald-700">Receipt {r.paymentRef}</div> : null}
                      </td>
                      <td className="whitespace-nowrap px-3 py-3 text-neutral-700">{r.operatorName}</td>
                      <td className="px-3 py-3">
                        <div className="max-w-[220px] truncate font-semibold text-neutral-900">{r.tourTitle}</div>
                        <div className="text-[11px] text-neutral-500">{r.destination} · {r.numberOfPeople} {r.numberOfPeople === 1 ? "traveller" : "travellers"}</div>
                      </td>
                      <td className={`whitespace-nowrap px-3 py-3 text-right font-semibold tabular-nums ${isDraft ? "text-neutral-400" : "text-neutral-900"}`}>{money(r.grossAmount, r.currency)}</td>
                      <td className="whitespace-nowrap px-3 py-3 text-right tabular-nums">
                        {isDraft ? <span className="text-neutral-300">None</span> : <><span className="text-violet-700">{money(r.commissionAmount, r.currency)}</span><span className="block text-[10px] text-neutral-400">{Number(r.commissionPercent || 0)}%{r.taxAmount ? ` · tax ${money(r.taxAmount, r.currency)}` : ""}</span></>}
                      </td>
                      <td className="whitespace-nowrap px-3 py-3 text-right font-semibold tabular-nums text-emerald-700">{isDraft ? <span className="font-normal text-neutral-300">None</span> : money(r.netAmount, r.currency)}</td>
                      <td className="px-3 py-3">
                        <span className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-bold ${pill.pill}`}>{pill.label}</span>
                        <div className={`mt-1 text-[11px] ${stale || (r.guestPaid === false && !isDraft) ? "font-semibold text-[#a8400f]" : "text-neutral-500"}`}>
                          {isDraft
                            ? left ? `Link open, ${left} left` : "Payment link expired"
                            : r.status === "REJECTED" ? (r.rejectionReason || "No reason recorded")
                              : r.status === "CANCELLED" ? "Do not pay"
                                : r.status === "DISBURSED" ? (age != null ? `Paid ${ageLabel(age)} ago`.replace("today ago", "today") : "Paid")
                                  : r.guestPaid === false ? "No guest payment on record" : stage ? `${stage.next.charAt(0).toUpperCase()}${stage.next.slice(1)}${age != null ? `, ${ageLabel(age)}` : ""}` : ""}
                        </div>
                      </td>
                      <td className="px-3 py-3 pr-5 text-right">
                        <Link href={recordHref("tour", r.id)} aria-label={`Open ${r.bookingCode}`} title="Open" className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-neutral-400 no-underline transition hover:bg-emerald-50 hover:text-emerald-700">
                          <Eye className="h-4 w-4" aria-hidden />
                        </Link>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {!loading && sorted.length > pageSize ? (
          <div className="flex items-center justify-between gap-2 px-5 py-3 text-xs text-neutral-500">
            <span>Showing <span className="font-bold text-neutral-800">{(safePage - 1) * pageSize + 1} to {Math.min(safePage * pageSize, sorted.length)}</span> of <span className="font-bold text-neutral-800">{sorted.length}</span></span>
            <div className="flex items-center gap-2">
              <button type="button" onClick={() => setPage(Math.max(1, safePage - 1))} aria-disabled={safePage <= 1} className="h-8 cursor-pointer rounded-lg border border-solid border-neutral-200 bg-white px-2.5 font-bold text-neutral-600 hover:bg-neutral-50 aria-disabled:pointer-events-none aria-disabled:opacity-40">Prev</button>
              <span className="tabular-nums">Page {safePage} of {pages}</span>
              <button type="button" onClick={() => setPage(Math.min(pages, safePage + 1))} aria-disabled={safePage >= pages} className="h-8 cursor-pointer rounded-lg border border-solid border-neutral-200 bg-white px-2.5 font-bold text-neutral-600 hover:bg-neutral-50 aria-disabled:pointer-events-none aria-disabled:opacity-40">Next</button>
            </div>
          </div>
        ) : null}
      </section>
    </div>
  );
}
