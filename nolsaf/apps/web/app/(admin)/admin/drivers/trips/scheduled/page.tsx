"use client";

import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import apiClient from "@/lib/apiClient";
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  BadgeDollarSign,
  Ban,
  Car,
  Calendar,
  CheckCircle2,
  Clock,
  Eye,
  ListFilter,
  Loader2,
  RefreshCw,
  Search,
  ShieldCheck,
  Star,
  Timer,
  Trophy,
  UserCheck,
  UserMinus,
  X,
} from "lucide-react";
import TableRow from "@/components/TableRow";
import { useSocket } from "@/hooks/useSocket";
import { useAdminHref } from "@/lib/adminRecordRefs";
import DriversHeader, { DRIVER_MOTION_CSS, FigureBar } from "@/components/admin/drivers/DriversHeader";

// Use same-origin for HTTP calls so Next.js rewrites proxy to the API
const api = apiClient;
function authify() {}

type ScheduledTripRow = {
  id: number;
  tripCode: string;
  passenger: { id: number; name: string | null; email: string | null; phone: string | null } | null;
  driver: { id: number; name: string | null; email: string | null; phone: string | null } | null;
  pickup: string;
  dropoff: string;
  scheduledAt: string;
  vehicleType: string | null;
  amount: number;
  currency: string;
  status: string;
  paymentStatus: string;
  stage: string;
  claimWindowHours: number;
  claimOpensAt: string;
  canClaimNow: boolean;
  claimCount: number;
  claimLimit: number;
  claimsRemaining: number;
  createdAt: string;
  notes?: string | null;
};

type ScheduledTripClaim = {
  id: number;
  status: string;
  createdAt: string;
  reviewedAt: string | null;
  driver: {
    id: number;
    name: string | null;
    email: string | null;
    phone: string | null;
    isVipDriver: boolean | null;
  };
  reviewer: { id: number; name: string | null; email: string | null } | null;
  recommendation?: { recommended: boolean; score: number; reasons?: string[] } | null;
};

type ScheduledTripDetailsResponse = {
  booking: {
    id: number;
    tripCode: string;
    scheduledAt: string;
    vehicleType: string | null;
    amount: number;
    currency: string;
    status: string;
    paymentStatus: string;
    pickup: { address: string | null; ward: string | null; district: string | null; region: string | null };
    dropoff: { address: string | null; ward: string | null; district: string | null; region: string | null };
    passenger: { id: number; name: string | null; email: string | null; phone: string | null } | null;
    driver: { id: number; name: string | null; email: string | null; phone: string | null } | null;
    property: { id: number; title: string | null; regionName: string | null; district: string | null; ward: string | null } | null;
    createdAt: string;
  };
  assignmentAudit: {
    assignedAt: string;
    assignedBy: { id: number; name: string | null; email: string | null } | null;
    kind?: string | null;
    reason: string | null;
    claimId: number | null;
    driverId: number | null;
  } | null;
  assignmentAudits: Array<{
    assignedAt: string;
    assignedBy: { id: number; name: string | null; email: string | null } | null;
    kind?: string | null;
    reason: string | null;
    claimId: number | null;
    driverId: number | null;
  }>;
  claims: ScheduledTripClaim[];
};

function formatDateTime(v: string) {
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return v;
  return d.toLocaleString();
}

function formatDuration(ms: number) {
  if (!Number.isFinite(ms)) return "";
  const clamped = Math.max(0, Math.floor(ms));
  const totalSeconds = Math.floor(clamped / 1000);
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  if (days > 0) return `${days}d ${hours}h`;
  if (hours > 0) return `${hours}h ${minutes}m`;
  return `${minutes}m`;
}

type ClaimStatusVariant = "assigned" | "open" | "waiting" | "expired" | "unknown";

function claimTimingLabel(row: ScheduledTripRow): { text: string; variant: ClaimStatusVariant } {
  const now = Date.now();
  const opensAt = new Date(row.claimOpensAt).getTime();
  const scheduledAt = new Date(row.scheduledAt).getTime();
  if (!Number.isFinite(opensAt) || !Number.isFinite(scheduledAt)) return { text: "Unknown", variant: "unknown" };
  if (row.driver != null) return { text: "Assigned", variant: "assigned" };
  if (now < opensAt) return { text: `Opens in ${formatDuration(opensAt - now)}`, variant: "waiting" };
  if (now >= opensAt && now <= scheduledAt) return { text: "Claims open", variant: "open" };
  return { text: "Expired", variant: "expired" };
}

const CLAIM_STATUS_STYLES: Record<ClaimStatusVariant, string> = {
  assigned: "bg-green-100 text-green-800",
  open: "bg-emerald-100 text-emerald-800 ring-1 ring-emerald-200",
  waiting: "bg-slate-100 text-slate-700",
  expired: "bg-rose-100 text-rose-800",
  unknown: "bg-gray-100 text-gray-500",
};

function compactPreviewText(input: string, headWords = 2) {
  const text = (input ?? "").trim();
  if (!text) return "";

  const words = text.split(/\s+/).filter(Boolean);
  if (words.length <= headWords + 1) return text;

  const head = words.slice(0, headWords).join(" ");

  // Prefer a human-readable last word (skip trailing airport/city codes like "(DAR)").
  let tailIndex = words.length - 1;
  while (tailIndex > 0 && /^\([A-Z0-9]{2,6}\)$/.test(words[tailIndex])) {
    tailIndex -= 1;
  }
  const tail = words[tailIndex];

  if (!tail || head === tail) return head;
  return `${head}…${tail}`;
}

function compactLocation(loc: { address: string | null; ward: string | null; district: string | null; region: string | null }) {
  if (loc.address) return loc.address;
  const parts = [loc.ward, loc.district, loc.region].filter(Boolean);
  return parts.length ? parts.join(", ") : "N/A";
}

/* ---------------- Shared look for the scheduled trips page ---------------- */

const EAT_TZ = "Africa/Dar_es_Salaam";
/* Register table, same as Driver trips. */
const REG_TH = "whitespace-nowrap border border-solid border-neutral-200 bg-neutral-100 px-3 py-2.5 text-[13px] font-semibold text-neutral-700";
const REG_TD = "border border-solid border-neutral-200 px-3 py-2 align-middle";
const eatDay = (iso: string, year = false) => {
  const d = new Date(iso);
  return Number.isFinite(d.getTime()) ? d.toLocaleDateString("en-GB", { day: "numeric", month: "short", ...(year ? { year: "numeric" } : {}), timeZone: EAT_TZ }) : "";
};
const eatClock = (iso: string) => {
  const d = new Date(iso);
  return Number.isFinite(d.getTime()) ? d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: EAT_TZ }) : "";
};
const eatStamp = (iso: string | null | undefined) => (iso ? `${eatDay(iso)}, ${eatClock(iso)} EAT` : "");

/** Title-cases shouted words, keeps short codes (CBD) and mixed-case names (NoLSAF). */
function smartWords(s: string) {
  return s.split(/\s+/).filter(Boolean).map((w) => {
    const letters = w.replace(/[^A-Za-z]/g, "");
    if (!letters || letters !== letters.toUpperCase() || letters.length <= 3) return w;
    return w.charAt(0) + w.slice(1).toLowerCase();
  }).join(" ");
}

/** "NoLSAF VILLA - KIVUKONI - ILALA" becomes place "NoLSAF Villa", area "Kivukoni, Ilala". */
function splitPlace(input: string | null | undefined): { place: string; area: string } {
  const cleaned = String(input ?? "").replace(/\([^)]*\)/g, " ").replace(/\s+/g, " ").trim();
  const parts = cleaned.split(/\s+-\s+|\s*,\s*/).map((p) => smartWords(p.trim())).filter(Boolean);
  return parts.length ? { place: parts[0], area: parts.slice(1).join(", ") } : { place: "", area: "" };
}

const nameCase = (s: string | null | undefined) => String(s ?? "").toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
const initialsOf = (s: string | null | undefined) => String(s ?? "").split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]?.toUpperCase()).join("") || "?";
const vehicleName = (v: string | null | undefined) => {
  const s = String(v ?? "").toUpperCase();
  if (!s) return "";
  if (s === "XL") return "XL";
  return nameCase(s === "VEHICLE" ? "Car or van" : s);
};

/** The claim score from the API tops out at 75 (reliability 45, rating 10, area 8, experience 5, fairness 5, speed 2). */
const CLAIM_SCORE_MAX = 75;
function claimPct(score: number | null | undefined) {
  if (score == null || !Number.isFinite(score) || score < 0) return null;
  return Math.max(0, Math.min(100, Math.round((score / CLAIM_SCORE_MAX) * 100)));
}

function ScoreRing({ pct, size = 52, label }: { pct: number | null; size?: number; label?: string }) {
  const stroke = size >= 50 ? 5 : 4;
  const r = (size - stroke) / 2 - 1;
  const c = 2 * Math.PI * r;
  const color = pct == null ? "#d4d4d4" : pct >= 75 ? "#059669" : pct >= 55 ? "#d97706" : "#e11d48";
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img" aria-label={label ?? (pct == null ? "No score" : `Match ${pct} out of 100`)} className="flex-shrink-0">
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="#f0f0f0" strokeWidth={stroke} />
      {pct != null ? (
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={color} strokeWidth={stroke} strokeLinecap="round"
          strokeDasharray={`${(pct / 100) * c} ${c}`} transform={`rotate(-90 ${size / 2} ${size / 2})`} style={{ transition: "stroke-dasharray .7s cubic-bezier(.2,.8,.2,1)" }} />
      ) : null}
      <text x="50%" y="50%" dominantBaseline="central" textAnchor="middle" fontSize={size >= 50 ? 14 : 11} fontWeight={700} fill={pct == null ? "#a3a3a3" : "#171717"}>{pct == null ? "-" : pct}</text>
    </svg>
  );
}

/** Where a trip is in its claim window, for the list and the popup. */
function windowState(row: ScheduledTripRow, now: number) {
  const created = new Date(row.createdAt).getTime();
  const opens = new Date(row.claimOpensAt).getTime();
  const pickup = new Date(row.scheduledAt).getTime();
  const clamp = (n: number) => Math.max(0, Math.min(100, n));
  if (row.driver) return { kind: "assigned" as const, label: "Driver awarded", pct: 100, tone: "bg-sky-500", text: "text-sky-700" };
  if (!Number.isFinite(opens) || !Number.isFinite(pickup)) return { kind: "unknown" as const, label: "Window unknown", pct: 0, tone: "bg-neutral-300", text: "text-neutral-500" };
  if (now < opens) {
    const pct = Number.isFinite(created) && opens > created ? clamp(((now - created) / (opens - created)) * 100) : 0;
    return { kind: "waiting" as const, label: `Opens in ${formatDuration(opens - now)}`, pct, tone: "bg-neutral-400", text: "text-neutral-600" };
  }
  if (now <= pickup) {
    const pct = pickup > opens ? clamp(((now - opens) / (pickup - opens)) * 100) : 100;
    return { kind: "open" as const, label: `Open, ${formatDuration(pickup - now)} left`, pct, tone: "bg-emerald-500", text: "text-emerald-700" };
  }
  return { kind: "expired" as const, label: "Pickup passed, no driver", pct: 100, tone: "bg-rose-500", text: "text-rose-700" };
}

/** Filled dots for claims taken out of the claim limit. */
function ClaimSlots({ count, limit }: { count: number; limit: number }) {
  const shown = Math.max(1, Math.min(limit || 1, 8));
  return (
    <span className="inline-flex items-center gap-2">
      <span className="inline-flex gap-[3px]" aria-hidden>
        {Array.from({ length: shown }).map((_, i) => (
          <span key={i} className={`h-2.5 w-2.5 rounded-full ${i < count ? "bg-[#02665e]" : "border border-solid border-neutral-300 bg-white"}`} />
        ))}
      </span>
      <span className="text-[12px] tabular-nums text-neutral-600"><strong className="font-semibold text-neutral-900">{count}</strong>/{limit}</span>
    </span>
  );
}

/** Trip summary used at the top of the action popups. */
function TripStrip({ row }: { row: ScheduledTripRow | null }) {
  if (!row) return null;
  const from = splitPlace(row.pickup);
  const to = splitPlace(row.dropoff);
  return (
    <div className="mt-3 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-lg border border-solid border-white/10 bg-white/[0.04] px-3.5 py-2.5">
      <div className="min-w-0">
        <p className="m-0 flex min-w-0 items-center gap-2 text-[13px] font-semibold text-white">
          <span className="h-2 w-2 flex-shrink-0 rounded-full bg-emerald-400" aria-hidden />
          <span className="truncate">{from.place || "Pickup"}</span>
          <span className="flex-shrink-0 text-white/35">to</span>
          <span className="h-2 w-2 flex-shrink-0 rounded-[2px] bg-orange-400" aria-hidden />
          <span className="truncate">{to.place || "Drop-off"}</span>
        </p>
        <p className="m-0 mt-0.5 truncate text-[11.5px] text-white/50">
          Pickup {eatStamp(row.scheduledAt)}{row.driver ? ` · Driver ${nameCase(row.driver.name)}` : " · No driver yet"}
        </p>
      </div>
      <div className="text-right">
        <p className="m-0 text-[10.5px] text-white/45">Fare</p>
        <p className="m-0 text-[15px] font-semibold tabular-nums text-white">{row.currency || "TZS"} {Number(row.amount || 0).toLocaleString()}</p>
      </div>
    </div>
  );
}

type EligibleDriver = {
  id: number; name: string; email: string; phone: string | null;
  area?: string | null; vehicleType?: string | null; vip?: boolean; online?: boolean;
  completedTrips?: number; rating?: number | null; activeTrips?: number;
};

const DIRECT_PICKS = ["No claims came in", "Claimant dropped out", "Urgent pickup", "Customer asked for this driver", "Other"];

/** Assign any eligible driver straight away, without waiting for a claim. */
function DirectAssign({ bookingId, onDone, onClose }: { bookingId: number; onDone: () => void; onClose?: () => void }) {
  const [q, setQ] = useState("");
  const [items, setItems] = useState<EligibleDriver[]>([]);
  const [loading, setLoading] = useState(true);
  const [pick, setPick] = useState<EligibleDriver | null>(null);
  const [reason, setReason] = useState("");
  const [chip, setChip] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    setLoading(true);
    const t = window.setTimeout(async () => {
      try {
        const r = await api.get<{ items: EligibleDriver[] }>(`/api/admin/drivers/trips/${bookingId}/eligible-drivers`, { params: { q: q.trim() || undefined, pageSize: 8 } });
        if (live) setItems(r.data?.items ?? []);
      } catch {
        if (live) setItems([]);
      } finally {
        if (live) setLoading(false);
      }
    }, 250);
    return () => { live = false; window.clearTimeout(t); };
  }, [q, bookingId]);

  const submit = async () => {
    if (!pick || !reason.trim()) return;
    setBusy(true);
    setErr(null);
    try {
      await api.post(`/api/admin/drivers/trips/${bookingId}/assign`, { driverId: pick.id, reason: reason.trim() });
      onDone();
    } catch (e: any) {
      setErr(e?.response?.data?.error || "Could not assign this driver");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="border-0 border-t border-solid border-neutral-100 bg-neutral-50/60 px-4 py-3.5">
      <div className="flex items-center justify-between gap-3">
        <p className="m-0 text-[13px] font-semibold text-neutral-900">Assign a driver directly</p>
        {onClose ? <button type="button" onClick={onClose} className="cursor-pointer border-0 bg-transparent p-0 text-[12px] font-medium text-neutral-500 [font-family:inherit] hover:text-neutral-800">Hide</button> : null}
      </div>
      <p className="m-0 mt-0.5 text-[12px] text-neutral-500">Only drivers who can take this trip are listed. Online drivers first.</p>
      <div className="relative mt-2.5">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-neutral-400" aria-hidden />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by name or phone" aria-label="Search drivers"
          className="h-9 w-full rounded-md border border-solid border-neutral-200 bg-white pl-9 pr-9 text-[13px] text-neutral-900 outline-none [font-family:inherit] placeholder:text-neutral-400 focus:border-[#02665e] focus:ring-2 focus:ring-[#02665e]/15" />
        {loading ? <Loader2 className="absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin text-neutral-400" /> : null}
      </div>
      <ul className="m-0 mt-2 max-h-[15rem] list-none space-y-1.5 overflow-y-auto p-0">
        {!loading && items.length === 0 ? (
          <li className="rounded-md border border-dashed border-neutral-300 bg-white px-3 py-4 text-center text-[12.5px] text-neutral-500">{q ? "No eligible driver matches that search." : "No eligible driver for this area and vehicle right now."}</li>
        ) : items.map((d) => {
          const on = pick?.id === d.id;
          return (
            <li key={d.id}>
              <button type="button" aria-pressed={on} onClick={() => { setPick(d); setErr(null); }}
                className={`flex w-full cursor-pointer items-center gap-3 rounded-md border border-solid px-3 py-2 text-left [font-family:inherit] transition-colors ${on ? "border-[#02665e] bg-[#02665e]/[0.05] ring-1 ring-[#02665e]" : "border-neutral-200 bg-white hover:border-neutral-300"}`}>
                <span className="relative flex-shrink-0">
                  <span className={`inline-flex h-8 w-8 items-center justify-center rounded-full text-[11.5px] font-semibold ${on ? "bg-[#02665e] text-white" : "bg-[#02665e]/10 text-[#02665e]"}`}>{initialsOf(d.name)}</span>
                  <span className={`absolute bottom-0 right-0 h-2.5 w-2.5 rounded-full border-2 border-solid border-white ${d.online ? "bg-emerald-500" : "bg-neutral-300"}`} aria-hidden />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-1.5">
                    <span className="truncate text-[13px] font-semibold text-neutral-900">{nameCase(d.name)}</span>
                    {d.vip ? <span className="rounded bg-amber-100 px-1 text-[10.5px] font-bold text-amber-800">VIP</span> : null}
                  </span>
                  <span className="block truncate text-[11.5px] text-neutral-500">{[d.area ? nameCase(d.area) : "", d.vehicleType ? vehicleName(d.vehicleType) : ""].filter(Boolean).join(" · ") || d.phone || ""}</span>
                </span>
                <span className="flex flex-shrink-0 flex-col items-end text-[11.5px] tabular-nums">
                  <span className="inline-flex items-center gap-1.5 text-neutral-700">
                    {d.completedTrips ?? 0} trips
                    <span className="inline-flex items-center gap-0.5"><Star className={`h-3 w-3 ${d.rating != null ? "fill-amber-400 text-amber-400" : "text-neutral-300"}`} aria-hidden />{d.rating != null ? d.rating.toFixed(1) : "New"}</span>
                  </span>
                  {(d.activeTrips ?? 0) > 0 ? <span className="font-medium text-amber-700">On {d.activeTrips} trip{d.activeTrips === 1 ? "" : "s"}</span> : <span className={d.online ? "text-emerald-700" : "text-neutral-400"}>{d.online ? "Free now" : "Offline"}</span>}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      {pick ? (
        <div className="mt-3">
          <div className="flex flex-wrap gap-1.5">
            {DIRECT_PICKS.map((p) => {
              const on = chip === p;
              return (
                <button key={p} type="button" aria-pressed={on} onClick={() => { setChip(p); setReason(p === "Other" ? "" : p); setErr(null); }}
                  className={`inline-flex h-7 cursor-pointer items-center rounded-full border border-solid px-2.5 text-[12px] font-medium [font-family:inherit] ${on ? "border-[#02665e] bg-[#02665e] text-white" : "border-neutral-200 bg-white text-neutral-700 hover:border-neutral-300"}`}>{p}</button>
              );
            })}
          </div>
          <textarea value={reason} onChange={(e) => { setReason(e.target.value); setChip(null); setErr(null); }} rows={2} placeholder={`Why give it to ${nameCase(pick.name)}?`}
            className="mt-2 block w-full resize-none rounded-md border border-solid border-neutral-200 bg-white px-3 py-2 text-[13px] text-neutral-900 outline-none [font-family:inherit] placeholder:text-neutral-400 focus:border-[#02665e] focus:ring-2 focus:ring-[#02665e]/15" />
          {err ? <p className="m-0 mt-1.5 text-[12px] font-medium text-rose-600">{err}</p> : null}
          <div className="mt-2 flex items-center justify-end gap-2">
            <button type="button" onClick={() => setPick(null)} className="inline-flex h-8 cursor-pointer items-center rounded-md border border-solid border-neutral-200 bg-white px-3 text-[12.5px] font-medium text-neutral-700 [font-family:inherit] hover:bg-neutral-50">Change</button>
            <button type="button" onClick={submit} disabled={busy || !reason.trim()}
              className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md border-0 bg-[#02665e] px-3.5 text-[12.5px] font-semibold text-white [font-family:inherit] hover:bg-[#015049] disabled:cursor-not-allowed disabled:opacity-40">
              {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <UserCheck className="h-3.5 w-3.5" />}Assign {nameCase(pick.name).split(" ")[0]}
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export default function AdminScheduledTripsPage() {
  const recordHref = useAdminHref();
  const [stage, setStage] = useState<"waiting" | "claim_open" | "assigned" | "in_progress" | "completed" | "all" | "driver_left">("waiting");
  const [vehicleType, setVehicleType] = useState<string>("");
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [vehicleFilterOpen, setVehicleFilterOpen] = useState(false);
  const [list, setList] = useState<ScheduledTripRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const pageSize = 30;

  const [expandedId, setExpandedId] = useState<number | null>(null);
  const [directOpen, setDirectOpen] = useState(false);
  useEffect(() => { setDirectOpen(false); }, [expandedId]);
  const [detailsById, setDetailsById] = useState<Record<number, ScheduledTripDetailsResponse | undefined>>({});
  const [detailsLoadingId, setDetailsLoadingId] = useState<number | null>(null);
  const [awardBusyClaimId, setAwardBusyClaimId] = useState<number | null>(null);
  const [reassignBusyClaimId, setReassignBusyClaimId] = useState<number | null>(null);
  const [unassignBusyBookingId, setUnassignBusyBookingId] = useState<number | null>(null);
  const [driverDeletedBanner, setDriverDeletedBanner] = useState<{ driverName: string; tripCount: number } | null>(null);

  // Debounce search input → search (500 ms)
  useEffect(() => {
    const t = window.setTimeout(() => {
      setSearch(searchInput.trim());
      setPage(1);
    }, 500);
    return () => window.clearTimeout(t);
  }, [searchInput]);

  const { socket } = useSocket();

  // Reason modal (unassign)
  const [reasonMounted, setReasonMounted] = useState(false);
  const [reasonOpen, setReasonOpen] = useState(false);
  const [reasonBookingId, setReasonBookingId] = useState<number | null>(null);
  const [reasonText, setReasonText] = useState("");
  const [reasonError, setReasonError] = useState<string | null>(null);
  const [reasonSelectedPick, setReasonSelectedPick] = useState<string | null>(null);
  const [reasonMode, setReasonMode] = useState<"unassign" | "cancel">("unassign");
  const reasonTextareaRef = useRef<HTMLTextAreaElement | null>(null);

  // Award / reassign modal (replaces window.prompt)
  const [actionModalMounted, setActionModalMounted] = useState(false);
  const [actionModalOpen, setActionModalOpen] = useState(false);
  const [actionModalKind, setActionModalKind] = useState<"award" | "reassign" | null>(null);
  const [actionModalBookingId, setActionModalBookingId] = useState<number | null>(null);
  const [actionModalClaimId, setActionModalClaimId] = useState<number | null>(null);
  const [actionModalText, setActionModalText] = useState("");
  const [actionModalError, setActionModalError] = useState<string | null>(null);
  const [actionModalPick, setActionModalPick] = useState<string | null>(null);
  const actionModalTextareaRef = useRef<HTMLTextAreaElement | null>(null);

  const [sort, setSort] = useState<{ key: "trip" | "when" | "route" | "vehicle" | "claims" | "amount" | "status"; dir: "asc" | "desc" }>(
    { key: "when", dir: "asc" }
  );

  const pages = Math.max(1, Math.ceil(total / pageSize));

  const toggleSort = useCallback(
    (key: "trip" | "when" | "route" | "vehicle" | "claims" | "amount" | "status") => {
      setSort((prev) => {
        if (prev.key === key) {
          return { key, dir: prev.dir === "asc" ? "desc" : "asc" };
        }
        return { key, dir: "asc" };
      });
    },
    []
  );

  const SortIcon = useCallback(
    ({ columnKey }: { columnKey: "trip" | "when" | "route" | "vehicle" | "claims" | "amount" | "status" }) => {
      if (sort.key !== columnKey) return <ArrowUpDown className="h-3.5 w-3.5 text-gray-400" aria-hidden />;
      return sort.dir === "asc" ? (
        <ArrowUp className="h-3.5 w-3.5 text-gray-600" aria-hidden />
      ) : (
        <ArrowDown className="h-3.5 w-3.5 text-gray-600" aria-hidden />
      );
    },
    [sort.dir, sort.key]
  );

  const sortedList = useMemo(() => {
    const dirMul = sort.dir === "asc" ? 1 : -1;
    const safeStr = (v: unknown) => (v == null ? "" : String(v)).toLowerCase();
    const safeNum = (v: unknown) => {
      const n = typeof v === "number" ? v : Number(v);
      return Number.isFinite(n) ? n : 0;
    };
    const safeTime = (v: unknown) => {
      const t = new Date(String(v ?? "")).getTime();
      return Number.isFinite(t) ? t : 0;
    };

    const cmp = (a: ScheduledTripRow, b: ScheduledTripRow) => {
      switch (sort.key) {
        case "trip": {
          const av = safeStr(a.tripCode || a.id);
          const bv = safeStr(b.tripCode || b.id);
          return av.localeCompare(bv) * dirMul;
        }
        case "when":
          return (safeTime(a.scheduledAt) - safeTime(b.scheduledAt)) * dirMul;
        case "route": {
          const av = safeStr(`${a.pickup} ${a.dropoff}`);
          const bv = safeStr(`${b.pickup} ${b.dropoff}`);
          return av.localeCompare(bv) * dirMul;
        }
        case "vehicle": {
          const av = safeStr(a.vehicleType);
          const bv = safeStr(b.vehicleType);
          return av.localeCompare(bv) * dirMul;
        }
        case "claims": {
          const av = safeNum(a.claimCount);
          const bv = safeNum(b.claimCount);
          if (av !== bv) return (av - bv) * dirMul;
          return (safeNum(a.claimLimit) - safeNum(b.claimLimit)) * dirMul;
        }
        case "amount":
          return (safeNum(a.amount) - safeNum(b.amount)) * dirMul;
        case "status": {
          const ORDER: ClaimStatusVariant[] = ["open", "waiting", "assigned", "expired", "unknown"];
          const ai = ORDER.indexOf(claimTimingLabel(a).variant);
          const bi = ORDER.indexOf(claimTimingLabel(b).variant);
          return (ai - bi) * dirMul;
        }
        default:
          return 0;
      }
    };

    return [...list].sort((a, b) => {
      const r = cmp(a, b);
      return r !== 0 ? r : a.id - b.id;
    });
  }, [list, sort.dir, sort.key]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params: any = {
        page,
        pageSize,
        stage,
        paymentStatus: "PAID",
      };
      if (vehicleType) params.vehicleType = vehicleType;
      if (search) params.q = search;

      const r = await api.get<{ items: ScheduledTripRow[]; total: number }>("/api/admin/drivers/trips/scheduled", { params });
      setList(r.data?.items ?? []);
      setTotal(r.data?.total ?? 0);

      // If expanded item no longer exists (e.g., assigned), close it.
      if (expandedId != null && !(r.data?.items ?? []).some((x) => x.id === expandedId)) {
        setExpandedId(null);
      }
    } catch (err) {
      console.error("Failed to load scheduled trips", err);
      setList([]);
      setTotal(0);
    } finally {
      setLoading(false);
    }
  }, [expandedId, page, pageSize, search, stage, vehicleType]);

  // How many trips sit in each stage; drives the header figures and the pipeline.
  const [stageCounts, setStageCounts] = useState<Record<string, number> | null>(null);
  const loadCounts = useCallback(async () => {
    const keys = ["waiting", "claim_open", "assigned", "in_progress", "completed", "driver_left", "all"];
    const res = await Promise.allSettled(
      keys.map((k) => api.get<{ total: number }>("/api/admin/drivers/trips/scheduled", {
        params: { page: 1, pageSize: 1, stage: k, paymentStatus: "PAID", ...(vehicleType ? { vehicleType } : {}) },
      }))
    );
    const next: Record<string, number> = {};
    keys.forEach((k, i) => { const r = res[i]; next[k] = r.status === "fulfilled" ? Number(r.value.data?.total ?? 0) : 0; });
    setStageCounts(next);
  }, [vehicleType]);
  useEffect(() => { void loadCounts(); }, [loadCounts]);

  // Countdowns tick every 30 seconds.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 30000);
    return () => window.clearInterval(t);
  }, []);

  // Listen for real-time driver account deletions
  useEffect(() => {
    if (!socket) return;
    const handler = (payload: { driverName?: string; unassignedTripIds?: number[] }) => {
      const count = payload?.unassignedTripIds?.length ?? 0;
      if (count > 0) {
        setDriverDeletedBanner({ driverName: payload.driverName ?? 'A driver', tripCount: count });
        load();
      }
    };
    socket.on('driver:account:deleted', handler);
    return () => { socket.off('driver:account:deleted', handler); };
  }, [socket, load]);

  // Keep dependency list accurate after switching to stage.

  const loadDetails = useCallback(async (id: number) => {
    setDetailsLoadingId(id);
    try {
      const r = await api.get<ScheduledTripDetailsResponse>(`/api/admin/drivers/trips/scheduled/${id}`);
      setDetailsById((prev) => ({ ...prev, [id]: r.data }));
    } catch (err) {
      console.error("Failed to load scheduled trip details", err);
      setDetailsById((prev) => ({ ...prev, [id]: undefined }));
    } finally {
      setDetailsLoadingId(null);
    }
  }, []);

  const openActionModal = useCallback((kind: "award" | "reassign", bookingId: number, claimId: number) => {
    setActionModalKind(kind);
    setActionModalBookingId(bookingId);
    setActionModalClaimId(claimId);
    setActionModalText("");
    setActionModalError(null);
    setActionModalPick(null);
    setActionModalMounted(true);
    requestAnimationFrame(() => {
      setActionModalOpen(true);
      window.setTimeout(() => actionModalTextareaRef.current?.focus(), 0);
    });
  }, []);

  const closeActionModal = useCallback(() => {
    setActionModalOpen(false);
    window.setTimeout(() => {
      setActionModalMounted(false);
      setActionModalKind(null);
      setActionModalBookingId(null);
      setActionModalClaimId(null);
      setActionModalText("");
      setActionModalError(null);
      setActionModalPick(null);
    }, 200);
  }, []);

  const submitActionModal = useCallback(async () => {
    if (!actionModalBookingId || !actionModalClaimId || !actionModalKind) return;
    const reason = actionModalText.trim();
    if (!reason) {
      setActionModalError("Reason is required");
      return;
    }
    if (actionModalKind === "award") {
      setAwardBusyClaimId(actionModalClaimId);
    } else {
      setReassignBusyClaimId(actionModalClaimId);
    }
    try {
      const endpoint = actionModalKind === "award"
        ? `/api/admin/drivers/trips/scheduled/${actionModalBookingId}/award`
        : `/api/admin/drivers/trips/scheduled/${actionModalBookingId}/reassign`;
      await api.post(endpoint, { claimId: actionModalClaimId, reason });
      closeActionModal();
      await Promise.all([load(), loadDetails(actionModalBookingId), loadCounts()]);
    } catch (err: any) {
      const msg = err?.response?.data?.error || (actionModalKind === "award" ? "Failed to award claim" : "Failed to reassign");
      setActionModalError(msg);
    } finally {
      setAwardBusyClaimId(null);
      setReassignBusyClaimId(null);
    }
  }, [actionModalBookingId, actionModalClaimId, actionModalKind, actionModalText, closeActionModal, load, loadDetails, loadCounts]);

  const award = useCallback(
    (bookingId: number, claimId: number) => openActionModal("award", bookingId, claimId),
    [openActionModal]
  );

  const reassign = useCallback(
    (bookingId: number, claimId: number) => openActionModal("reassign", bookingId, claimId),
    [openActionModal]
  );

  const awardQuickPicks = useMemo(() => [
    "Best claim score",
    "VIP driver",
    "Requested by customer",
    "Strong on-time record",
    "Nearest available",
    "Other",
  ], []);

  const reassignQuickPicks = useMemo(() => [
    "Driver unavailable",
    "Better qualified driver",
    "Customer requested change",
    "Vehicle upgrade needed",
    "Driver location change",
    "Other",
  ], []);

  const unassignQuickPicks = useMemo(
    () => [
      "Driver unavailable",
      "Vehicle issue",
      "Customer requested change",
      "Wrong assignment",
      "Duplicate booking",
      "Other",
    ],
    []
  );

  const openUnassignModal = useCallback((bookingId: number, mode: "unassign" | "cancel" = "unassign") => {
    setReasonMode(mode);
    setReasonBookingId(bookingId);
    setReasonText("");
    setReasonError(null);
    setReasonSelectedPick(null);
    setReasonMounted(true);
    requestAnimationFrame(() => {
      setReasonOpen(true);
      window.setTimeout(() => reasonTextareaRef.current?.focus(), 0);
    });
  }, []);

  const closeUnassignModal = useCallback(() => {
    setReasonOpen(false);
    window.setTimeout(() => {
      setReasonMounted(false);
      setReasonBookingId(null);
      setReasonText("");
      setReasonError(null);
      setReasonSelectedPick(null);
    }, 200);
  }, []);

  const applyUnassignPick = useCallback((pick: string) => {
    setReasonSelectedPick(pick);
    if (pick === "Other") {
      setReasonText("");
    } else {
      setReasonText(pick);
    }
    if (reasonError) setReasonError(null);
    window.setTimeout(() => reasonTextareaRef.current?.focus(), 0);
  }, [reasonError]);

  const submitUnassign = useCallback(async () => {
    if (!reasonBookingId) return;
    const reason = reasonText.trim();
    if (!reason) {
      setReasonError("Reason is required");
      return;
    }

    if (reasonMode === "cancel" && reason.length < 40) {
      setReasonError("Give at least 40 characters so the cancellation is clear later.");
      return;
    }

    setUnassignBusyBookingId(reasonBookingId);
    try {
      if (reasonMode === "cancel") {
        await api.post(`/api/admin/drivers/trips/${reasonBookingId}/cancel`, { reason });
      } else {
        await api.post(`/api/admin/drivers/trips/scheduled/${reasonBookingId}/unassign`, { reason });
      }
      closeUnassignModal();
      await Promise.all([load(), loadDetails(reasonBookingId), loadCounts()]);
    } catch (err: any) {
      console.error("Failed to unassign driver", err);
      setReasonError(err?.response?.data?.error || (reasonMode === "cancel" ? "Failed to cancel the trip" : "Failed to unassign"));
    } finally {
      setUnassignBusyBookingId(null);
    }
  }, [closeUnassignModal, load, loadDetails, loadCounts, reasonBookingId, reasonText, reasonMode]);

  useEffect(() => {
    authify();
    load();
  }, [load]);

  const vehicles = useMemo(() => ["", "BODA", "BAJAJI", "CAR", "XL", "PREMIUM"], []);
  const pipeline = useMemo(() => ([
    { value: "waiting", label: "Waiting", hint: "Window not open", Icon: Clock },
    { value: "claim_open", label: "Claims open", hint: "Drivers can claim", Icon: Timer },
    { value: "assigned", label: "Awarded", hint: "Driver chosen", Icon: UserCheck },
    { value: "in_progress", label: "On the road", hint: "Trip started", Icon: Calendar },
    { value: "completed", label: "Completed", hint: "Trip done", Icon: CheckCircle2 },
  ] as const), []);

  const refreshAll = () => { void load(); void loadCounts(); if (expandedId) void loadDetails(expandedId); };
  const openReview = (id: number) => { setExpandedId(id); if (!detailsById[id]) void loadDetails(id); };
  const closeReview = () => setExpandedId(null);

  // Esc closes the review popup when no action popup is on top of it.
  useEffect(() => {
    if (expandedId == null) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape" && !actionModalOpen && !reasonOpen) setExpandedId(null); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [expandedId, actionModalOpen, reasonOpen]);

  const counts = stageCounts ?? {};
  const pipeTotal = pipeline.reduce((n, p) => n + (counts[p.value] ?? 0), 0);
  const reviewRow = expandedId != null ? list.find((r) => r.id === expandedId) ?? null : null;
  const actionRow = actionModalBookingId != null ? list.find((r) => r.id === actionModalBookingId) ?? null : null;
  const reasonRow = reasonBookingId != null ? list.find((r) => r.id === reasonBookingId) ?? null : null;

  const SortHead = ({ k, label, align = "left" }: { k: "trip" | "when" | "route" | "vehicle" | "claims" | "amount" | "status"; label: string; align?: "left" | "right" }) => (
    <th scope="col" className={`${REG_TH} ${align === "right" ? "text-right" : "text-left"}`}>
      <button type="button" onClick={() => toggleSort(k)} aria-label={`Sort by ${label}`}
        className="inline-flex cursor-pointer items-center gap-1 border-0 bg-transparent p-0 text-[13px] font-semibold text-neutral-700 [font-family:inherit] hover:text-[#02665e]">
        {label}<SortIcon columnKey={k} />
      </button>
    </th>
  );

  return (
    <div className="drv w-full min-w-0 space-y-4">
      <style>{DRIVER_MOTION_CSS}</style>

      {driverDeletedBanner ? (
        <div className="drv-rise flex items-start gap-3 rounded-lg border border-solid border-orange-200 bg-orange-50 px-4 py-3">
          <AlertTriangle className="mt-0.5 h-4 w-4 flex-shrink-0 text-orange-600" aria-hidden />
          <p className="m-0 min-w-0 flex-1 text-[13px] text-orange-900">
            <strong className="font-semibold">{driverDeletedBanner.driverName} deleted their account.</strong>{" "}
            {driverDeletedBanner.tripCount} trip{driverDeletedBanner.tripCount !== 1 ? "s" : ""} went back to the pool and need a new driver.{" "}
            <button type="button" onClick={() => { setStage("driver_left"); setPage(1); setDriverDeletedBanner(null); }}
              className="cursor-pointer border-0 bg-transparent p-0 text-[13px] font-semibold text-orange-800 underline [font-family:inherit]">Show them</button>
          </p>
          <button type="button" onClick={() => setDriverDeletedBanner(null)} aria-label="Dismiss"
            className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded border-0 bg-transparent text-orange-700/70 hover:text-orange-900"><X className="h-4 w-4" /></button>
        </div>
      ) : null}

      <DriversHeader
        title="Scheduled trips"
        subtitle={
          <>
            Paid trips booked ahead. Drivers claim them once the window opens, then you award one.{" "}
            <Link href="/admin/drivers/trips" className="font-medium text-emerald-300 no-underline hover:text-emerald-200">Back to driver trips</Link>
          </>
        }
        loading={stageCounts == null}
        onRefresh={refreshAll}
        activeHref="/admin/drivers/trips/scheduled"
        figures={[
          {
            label: "Needs a decision",
            icon: <Trophy className="h-3.5 w-3.5 text-emerald-300/80" aria-hidden />,
            value: counts.claim_open ?? 0,
            warn: (counts.claim_open ?? 0) > 0,
            visual: (counts.claim_open ?? 0) > 0 ? (
              <button type="button" onClick={() => { setStage("claim_open"); setPage(1); }}
                className="cursor-pointer rounded border-0 bg-amber-400/15 px-1.5 py-0.5 text-[11px] font-semibold text-amber-200 [font-family:inherit] hover:bg-amber-400/25">Review claims</button>
            ) : <span className="inline-flex items-center gap-1 text-[11px] text-emerald-300/80"><CheckCircle2 className="h-3 w-3" aria-hidden />Nothing open</span>,
          },
          {
            label: "Coming up",
            icon: <Clock className="h-3.5 w-3.5 text-emerald-300/80" aria-hidden />,
            value: counts.waiting ?? 0,
            hint: "Window not open yet",
          },
          {
            label: "Awarded",
            icon: <UserCheck className="h-3.5 w-3.5 text-emerald-300/80" aria-hidden />,
            value: counts.assigned ?? 0,
            visual: <FigureBar pct={pipeTotal ? (((counts.assigned ?? 0) + (counts.in_progress ?? 0) + (counts.completed ?? 0)) / pipeTotal) * 100 : 0} />,
            hint: "Share with a driver",
          },
          {
            label: "Driver left",
            icon: <UserMinus className={`h-3.5 w-3.5 ${(counts.driver_left ?? 0) > 0 ? "text-amber-300" : "text-emerald-300/80"}`} aria-hidden />,
            value: counts.driver_left ?? 0,
            warn: (counts.driver_left ?? 0) > 0,
            visual: (counts.driver_left ?? 0) > 0 ? (
              <button type="button" onClick={() => { setStage("driver_left"); setPage(1); }}
                className="cursor-pointer rounded border-0 bg-amber-400/15 px-1.5 py-0.5 text-[11px] font-semibold text-amber-200 [font-family:inherit] hover:bg-amber-400/25">Show them</button>
            ) : <span className="inline-flex items-center gap-1 text-[11px] text-emerald-300/80"><CheckCircle2 className="h-3 w-3" aria-hidden />All covered</span>,
          },
        ]}
      />

      {/* Pipeline: the stage filter, drawn as the trip's journey */}
      <section className="drv-rise rounded-lg border border-solid border-neutral-200 bg-white p-3" aria-label="Stages">
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-[repeat(5,minmax(0,1fr))_auto]">
          {pipeline.map((p, i) => {
            const n = counts[p.value] ?? 0;
            const on = stage === p.value;
            const share = pipeTotal ? Math.round((n / pipeTotal) * 100) : 0;
            const hot = p.value === "claim_open" && n > 0;
            return (
              <button key={p.value} type="button" aria-pressed={on} onClick={() => { setStage(p.value); setPage(1); }}
                className={`relative cursor-pointer rounded-md border border-solid px-3 py-2.5 text-left [font-family:inherit] transition-colors ${on ? "border-[#02665e] bg-[#02665e]/[0.05] ring-1 ring-[#02665e]" : "border-neutral-200 bg-white hover:border-neutral-300 hover:bg-neutral-50"}`}>
                <span className="flex items-center justify-between gap-2">
                  <span className={`inline-flex items-center gap-1.5 text-[12px] font-medium ${on ? "text-[#02665e]" : "text-neutral-500"}`}>
                    <p.Icon className="h-3.5 w-3.5" aria-hidden />{p.label}
                  </span>
                  {hot ? <span className="relative inline-flex h-2 w-2"><span className="absolute inset-0 animate-ping rounded-full bg-amber-400/70 motion-reduce:animate-none" /><span className="relative h-2 w-2 rounded-full bg-amber-500" /></span> : null}
                  {i < pipeline.length - 1 ? <span className="pointer-events-none absolute -right-[7px] top-1/2 z-[1] hidden h-3 w-3 -translate-y-1/2 rotate-45 border-0 border-r border-t border-solid border-neutral-300 bg-white lg:block" aria-hidden /> : null}
                </span>
                <span className="mt-1 block text-[22px] font-semibold leading-none tabular-nums text-neutral-900">{stageCounts ? n.toLocaleString() : <span className="inline-block h-5 w-8 animate-pulse rounded bg-neutral-100 align-middle" />}</span>
                <span className="mt-2 block h-1 overflow-hidden rounded-full bg-neutral-100" aria-hidden>
                  <span className={`drv-seg block h-full rounded-full ${on ? "bg-[#02665e]" : hot ? "bg-amber-400" : "bg-neutral-300"}`} style={{ width: `${share}%` }} />
                </span>
                <span className="mt-1 block text-[11px] text-neutral-400">{p.hint}</span>
              </button>
            );
          })}
          <div className="col-span-2 flex gap-2 sm:col-span-3 lg:col-span-1 lg:flex-col">
            {([
              { value: "driver_left", label: "Driver left", Icon: UserMinus, n: counts.driver_left ?? 0, warn: true },
              { value: "all", label: "All trips", Icon: ListFilter, n: counts.all ?? 0, warn: false },
            ] as const).map((x) => {
              const on = stage === x.value;
              const alert = x.warn && x.n > 0;
              return (
                <button key={x.value} type="button" aria-pressed={on} onClick={() => { setStage(x.value); setPage(1); }}
                  className={`flex flex-1 cursor-pointer items-center justify-between gap-3 rounded-md border border-solid px-3 py-2 text-left [font-family:inherit] transition-colors ${on ? "border-[#02665e] bg-[#02665e]/[0.05] ring-1 ring-[#02665e]" : alert ? "border-orange-200 bg-orange-50 hover:bg-orange-100/60" : "border-neutral-200 bg-white hover:bg-neutral-50"}`}>
                  <span className={`inline-flex items-center gap-1.5 whitespace-nowrap text-[12px] font-medium ${alert && !on ? "text-orange-800" : on ? "text-[#02665e]" : "text-neutral-600"}`}><x.Icon className="h-3.5 w-3.5" aria-hidden />{x.label}</span>
                  <span className={`text-[15px] font-semibold tabular-nums ${alert && !on ? "text-orange-700" : "text-neutral-900"}`}>{stageCounts ? x.n : "-"}</span>
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* Trip list */}
      <section className="drv-rise min-w-0 overflow-hidden rounded-lg border border-solid border-neutral-200 bg-white">
        <div className="flex flex-col gap-2.5 border-0 border-b border-solid border-neutral-200 px-4 py-3 sm:flex-row sm:items-center">
          <div className="relative min-w-0 flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-neutral-400" aria-hidden />
            <input type="text" value={searchInput} onChange={(e) => setSearchInput(e.target.value)} placeholder="Search trip code, passenger or address" aria-label="Search trips"
              className="h-9 w-full rounded-md border border-solid border-neutral-200 bg-white pl-9 pr-9 text-[13px] text-neutral-900 outline-none [font-family:inherit] placeholder:text-neutral-400 focus:border-[#02665e] focus:ring-2 focus:ring-[#02665e]/15" />
            {searchInput ? (
              <button type="button" onClick={() => setSearchInput("")} aria-label="Clear search"
                className="absolute right-2 top-1/2 inline-flex h-6 w-6 -translate-y-1/2 cursor-pointer items-center justify-center rounded border-0 bg-transparent text-neutral-400 hover:text-neutral-700"><X className="h-3.5 w-3.5" /></button>
            ) : null}
          </div>
          <div className="inline-flex h-9 flex-shrink-0 items-center overflow-x-auto rounded-md border border-solid border-neutral-200 bg-neutral-50 p-0.5" role="group" aria-label="Vehicle">
            {vehicles.map((v) => {
              const on = vehicleType === v;
              return (
                <button key={v || "all"} type="button" aria-pressed={on} onClick={() => { setVehicleType(v); setPage(1); }}
                  className={`h-full flex-shrink-0 cursor-pointer rounded border-0 px-2.5 text-[12.5px] font-medium [font-family:inherit] transition-colors ${on ? "bg-white text-neutral-900 shadow-sm" : "bg-transparent text-neutral-500 hover:text-neutral-800"}`}>
                  {v ? vehicleName(v) : "All vehicles"}
                </button>
              );
            })}
          </div>
        </div>

        {loading && list.length === 0 ? (
          <div className="py-2">{[0, 1, 2, 3].map((i) => <div key={i} className="mx-4 my-3 h-12 animate-pulse rounded bg-neutral-100" />)}</div>
        ) : list.length === 0 ? (
          <div className="flex flex-col items-center gap-2 px-6 py-14 text-center">
            <span className="inline-flex h-12 w-12 items-center justify-center rounded-full bg-[#02665e]/10 text-[#02665e]"><Calendar className="h-5 w-5" aria-hidden /></span>
            <p className="m-0 text-[13.5px] font-semibold text-neutral-800">
              {stage === "claim_open" ? "No trip is waiting for a decision" : stage === "driver_left" ? "No trip lost its driver" : stage === "waiting" ? "Nothing coming up" : "No scheduled trips here"}
            </p>
            <p className="m-0 max-w-sm text-[12.5px] text-neutral-500">
              {search ? "Nothing matches that search." : "Paid trips booked ahead show up here. Drivers can claim them once their window opens."}
            </p>
            {stage !== "all" ? (
              <button type="button" onClick={() => { setStage("all"); setPage(1); }}
                className="mt-1 cursor-pointer border-0 bg-transparent p-0 text-[12.5px] font-semibold text-[#02665e] underline [font-family:inherit]">See all scheduled trips</button>
            ) : null}
          </div>
        ) : (
          <div className={loading ? "opacity-60 transition-opacity" : "transition-opacity"}>
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full min-w-[1080px] border-collapse text-[13px]">
                <thead>
                  <tr>
                    <th scope="col" className={`${REG_TH} w-[52px] text-center`}>S/N</th>
                    <SortHead k="when" label="Pickup" />
                    <SortHead k="route" label="Route" />
                    <th scope="col" className={`${REG_TH} text-left`}>Passenger</th>
                    <SortHead k="vehicle" label="Vehicle" />
                    <SortHead k="claims" label="Claims" />
                    <SortHead k="status" label="Claim window" />
                    <SortHead k="amount" label="Fare" align="right" />
                    <th scope="col" className={`${REG_TH} text-center`}>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {sortedList.map((row, idx) => {
                    const from = splitPlace(row.pickup);
                    const to = splitPlace(row.dropoff);
                    const w = windowState(row, now);
                    const left = row.notes?.includes("[DRIVER_DELETED]");
                    const d = new Date(row.scheduledAt);
                    const away = d.getTime() - now;
                    return (
                      <tr key={row.id}
                        onDoubleClick={(e) => { if ((e.target as HTMLElement).closest("button, a")) return; openReview(row.id); }}
                        onMouseDown={(e) => { if (e.detail > 1) e.preventDefault(); }}
                        title="Double-click to review"
                        className={`cursor-pointer align-middle transition-colors hover:bg-[#02665e]/[0.04] ${idx % 2 ? "bg-neutral-50/70" : "bg-white"}`}>
                        <td className={`${REG_TD} text-center text-[12.5px] font-medium tabular-nums text-neutral-500`}>{(page - 1) * pageSize + idx + 1}</td>
                        <td className={`${REG_TD} whitespace-nowrap`}>
                          <span className="flex items-center gap-3">
                            <span className="flex w-11 flex-shrink-0 flex-col items-center overflow-hidden rounded-md border border-solid border-neutral-200 bg-white text-center">
                              <span className="w-full bg-[#02665e] py-px text-[10px] font-semibold text-white">{d.toLocaleDateString("en-GB", { month: "short", timeZone: EAT_TZ })}</span>
                              <span className="py-0.5 text-[16px] font-bold leading-tight tabular-nums text-neutral-900">{d.toLocaleDateString("en-GB", { day: "numeric", timeZone: EAT_TZ })}</span>
                            </span>
                            <span>
                              <span className="block text-[13px] font-semibold tabular-nums text-neutral-900">{eatClock(row.scheduledAt)} <span className="text-[11px] font-normal text-neutral-400">EAT</span></span>
                              <span className={`block text-[11.5px] ${away < 0 && !row.driver ? "font-medium text-rose-600" : "text-neutral-500"}`}>{away >= 0 ? `in ${formatDuration(away)}` : `${formatDuration(-away)} ago`}</span>
                            </span>
                          </span>
                        </td>
                        <td className={REG_TD}>
                          <span className="grid max-w-[340px] gap-1">
                            <span className="flex min-w-0 items-center gap-2" title={row.pickup}>
                              <span className="h-2 w-2 flex-shrink-0 rounded-full bg-emerald-500" aria-hidden />
                              <span className="truncate text-neutral-900">{from.place || "Pickup"}</span>
                              {from.area ? <span className="truncate text-[12px] text-neutral-400">{from.area}</span> : null}
                            </span>
                            <span className="flex min-w-0 items-center gap-2" title={row.dropoff}>
                              <span className="h-2 w-2 flex-shrink-0 rounded-[2px] bg-orange-500" aria-hidden />
                              <span className="truncate text-neutral-900">{to.place || "Drop-off"}</span>
                              {to.area ? <span className="truncate text-[12px] text-neutral-400">{to.area}</span> : null}
                            </span>
                          </span>
                        </td>
                        <td className={REG_TD}>
                          <span className="flex min-w-0 items-center gap-2">
                            <span className="inline-flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full bg-neutral-100 text-[11px] font-semibold text-neutral-600" aria-hidden>{initialsOf(row.passenger?.name)}</span>
                            <span className="max-w-[140px] truncate text-neutral-800">{row.passenger?.name ? nameCase(row.passenger.name) : "Not recorded"}</span>
                          </span>
                        </td>
                        <td className={`${REG_TD} whitespace-nowrap`}>
                          {row.vehicleType ? <span className="inline-flex items-center gap-1.5 rounded-md bg-neutral-100 px-2 py-1 text-[12px] font-medium text-neutral-700"><Car className="h-3.5 w-3.5 text-neutral-500" aria-hidden />{vehicleName(row.vehicleType)}</span> : <span className="text-[12px] text-neutral-400">Any</span>}
                        </td>
                        <td className={`${REG_TD} whitespace-nowrap`}><ClaimSlots count={row.claimCount} limit={row.claimLimit} /></td>
                        <td className={REG_TD}>
                          {w.kind === "assigned" && row.driver ? (
                            <span className="flex min-w-0 items-center gap-2">
                              <span className="inline-flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full bg-[#02665e]/10 text-[11px] font-semibold text-[#02665e]" aria-hidden>{initialsOf(row.driver.name)}</span>
                              <span className="min-w-0">
                                <Link href={recordHref("driver", row.driver.id)} className="block max-w-[150px] truncate font-medium text-neutral-900 no-underline hover:text-[#02665e]">{nameCase(row.driver.name)}</Link>
                                <span className="block text-[11.5px] text-sky-700">Awarded</span>
                              </span>
                            </span>
                          ) : (
                            <span className="block w-[170px]">
                              <span className={`flex items-center gap-1.5 text-[12px] font-medium ${w.text}`}>
                                {w.kind === "open" ? <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-500" aria-hidden /> : null}{w.label}
                              </span>
                              <span className="mt-1 block h-1.5 overflow-hidden rounded-full bg-neutral-100" aria-hidden>
                                <span className={`drv-seg block h-full rounded-full ${w.tone}`} style={{ width: `${w.pct}%` }} />
                              </span>
                              {left ? <span className="mt-1 inline-flex items-center gap-1 text-[11px] font-semibold text-orange-700"><UserMinus className="h-3 w-3" aria-hidden />Driver left</span> : null}
                            </span>
                          )}
                        </td>
                        <td className={`${REG_TD} whitespace-nowrap text-right`}>
                          <span className="block text-[14px] font-semibold tabular-nums text-neutral-900"><span className="text-[11px] font-medium text-neutral-400">{row.currency || "TZS"}</span> {Number(row.amount || 0).toLocaleString()}</span>
                          <span className="mt-0.5 inline-block rounded bg-emerald-50 px-1.5 py-px text-[11px] font-semibold text-emerald-700">Paid</span>
                        </td>
                        <td className={`${REG_TD} whitespace-nowrap text-center`}>
                          <button type="button" onClick={() => openReview(row.id)}
                            className={`inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md px-3 text-[12.5px] font-semibold [font-family:inherit] transition-colors ${w.kind === "open" && row.claimCount > 0 ? "border-0 bg-[#02665e] text-white hover:bg-[#015049]" : "border border-solid border-neutral-200 bg-white text-neutral-700 hover:bg-neutral-50"}`}>
                            {w.kind === "open" && row.claimCount > 0 ? <><Trophy className="h-3.5 w-3.5" aria-hidden />Award</> : <><Eye className="h-3.5 w-3.5" aria-hidden />Review</>}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Phone list */}
            <ul className="m-0 list-none divide-y divide-neutral-100 p-0 md:hidden">
              {sortedList.map((row) => {
                const from = splitPlace(row.pickup);
                const to = splitPlace(row.dropoff);
                const w = windowState(row, now);
                return (
                  <li key={row.id}>
                    <button type="button" onClick={() => openReview(row.id)} className="block w-full cursor-pointer border-0 bg-transparent px-4 py-3.5 text-left [font-family:inherit]">
                      <span className="flex items-center justify-between gap-3">
                        <span className="text-[12.5px] font-semibold text-neutral-900">{eatDay(row.scheduledAt)}, {eatClock(row.scheduledAt)} EAT</span>
                        <span className="text-[13px] font-semibold tabular-nums text-neutral-900">{row.currency || "TZS"} {Number(row.amount || 0).toLocaleString()}</span>
                      </span>
                      <span className="mt-1.5 block truncate text-[13px] text-neutral-800">{from.place || "Pickup"} <span className="text-neutral-400">to</span> {to.place || "Drop-off"}</span>
                      <span className="mt-2 flex items-center justify-between gap-3">
                        <ClaimSlots count={row.claimCount} limit={row.claimLimit} />
                        <span className={`text-[12px] font-medium ${w.text}`}>{w.kind === "assigned" ? nameCase(row.driver?.name) : w.label}</span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>

            {pages > 1 ? (
              <div className="flex flex-col items-center justify-between gap-3 border-0 border-t border-solid border-neutral-200 px-4 py-3 sm:flex-row">
                <p className="m-0 text-[12.5px] text-neutral-500">{((page - 1) * pageSize + 1).toLocaleString()} to {Math.min(page * pageSize, total).toLocaleString()} of {total.toLocaleString()} trips</p>
                <div className="flex gap-2">
                  {[
                    { l: "Previous", d: page <= 1, go: () => setPage((p) => Math.max(1, p - 1)) },
                    { l: "Next", d: page >= pages, go: () => setPage((p) => Math.min(pages, p + 1)) },
                  ].map((b) => (
                    <button key={b.l} type="button" onClick={b.go} disabled={b.d}
                      className="h-8 cursor-pointer rounded-md border border-solid border-neutral-200 bg-white px-3 text-[12.5px] font-medium text-neutral-700 [font-family:inherit] hover:bg-neutral-50 disabled:cursor-not-allowed disabled:opacity-50">{b.l}</button>
                  ))}
                </div>
              </div>
            ) : null}
          </div>
        )}
      </section>

      {/* Review popup */}
      {expandedId != null ? (() => {
        const details = detailsById[expandedId];
        const busyLoading = detailsLoadingId === expandedId;
        const row = reviewRow;
        const b = details?.booking;
        const from = splitPlace(row?.pickup ?? (b ? compactLocation(b.pickup) : ""));
        const to = splitPlace(row?.dropoff ?? (b ? compactLocation(b.dropoff) : ""));
        const claims = [...(details?.claims ?? [])].sort((x, y) => (y.recommendation?.score ?? -1000) - (x.recommendation?.score ?? -1000));
        const pendingClaims = claims.filter((c) => c.status === "PENDING" && (c.recommendation?.score ?? 0) > -999);
        const best = pendingClaims[0] ?? null;
        const nameById = new Map<number, string>();
        for (const c of details?.claims ?? []) if (c.driver?.id) nameById.set(c.driver.id, nameCase(c.driver.name || c.driver.email || "a driver"));
        const driver = b?.driver ?? row?.driver ?? null;
        if (driver?.id) nameById.set(driver.id, nameCase(driver.name || driver.email || "the driver"));
        const driverName = driver ? nameCase(driver.name || driver.email || "the driver") : "";
        const bookingStatus = String(b?.status ?? row?.status ?? "").toUpperCase();
        const locked = ["IN_PROGRESS", "COMPLETED", "CANCELED", "CANCELLED"].includes(bookingStatus);

        const tBooked = new Date(row?.createdAt ?? b?.createdAt ?? "").getTime();
        const tOpensRaw = new Date(row?.claimOpensAt ?? "").getTime();
        const tPickup = new Date(row?.scheduledAt ?? b?.scheduledAt ?? "").getTime();
        const openedAtBooking = Number.isFinite(tOpensRaw) && Number.isFinite(tBooked) && tOpensRaw <= tBooked;
        const tOpens = openedAtBooking ? tBooked : tOpensRaw;
        const tAwarded = driver && details?.assignmentAudit?.assignedAt ? new Date(details.assignmentAudit.assignedAt).getTime() : NaN;

        // One honest reading of where the trip stands.
        const state = (() => {
          if (bookingStatus === "CANCELED" || bookingStatus === "CANCELLED") return { kind: "cancelled", label: "Cancelled", tone: "text-rose-300" };
          if (bookingStatus === "COMPLETED") return { kind: "completed", label: "Completed", tone: "text-emerald-300" };
          if (bookingStatus === "IN_PROGRESS") return { kind: "moving", label: "On the road", tone: "text-emerald-300" };
          if (driver && now > tPickup) return { kind: "overdue", label: `Pickup was ${formatDuration(now - tPickup)} ago, not started`, tone: "text-amber-300" };
          if (driver) return { kind: "awarded", label: `Driver awarded, pickup in ${formatDuration(tPickup - now)}`, tone: "text-sky-300" };
          if (now > tPickup) return { kind: "missed", label: "Pickup passed with no driver", tone: "text-rose-300" };
          if (now < tOpens) return { kind: "waiting", label: `Claims open in ${formatDuration(tOpens - now)}`, tone: "text-white/70" };
          return { kind: "open", label: `Claims open, ${formatDuration(tPickup - now)} to pickup`, tone: "text-emerald-300" };
        })();
        const active = !["cancelled", "completed", "moving"].includes(state.kind);

        // Timeline from booking to pickup.
        const span = Number.isFinite(tBooked) && Number.isFinite(tPickup) && tPickup > tBooked ? tPickup - tBooked : 0;
        const at = (t: number) => (span && Number.isFinite(t) ? Math.max(0, Math.min(100, ((t - tBooked) / span) * 100)) : 0);
        const marks = [
          { key: "booked", t: tBooked, label: openedAtBooking ? "Booked, claims open at once" : "Booked", dot: "bg-white" },
          ...(!openedAtBooking && Number.isFinite(tOpens) ? [{ key: "open", t: tOpens, label: "Claims open", dot: "bg-emerald-400" }] : []),
          ...(Number.isFinite(tAwarded) ? [{ key: "awarded", t: tAwarded, label: "Driver awarded", dot: "bg-sky-400" }] : []),
          { key: "pickup", t: tPickup, label: "Pickup", dot: "bg-orange-400" },
        ];
        const fillTo = at(Math.min(now, tPickup));

        const nextStep = (() => {
          const call = driver?.phone ? <a href={`tel:${driver.phone}`} className="inline-flex h-8 items-center gap-1.5 rounded-md border border-solid border-neutral-200 bg-white px-3 text-[12.5px] font-medium text-neutral-700 no-underline hover:bg-neutral-50">Call {driverName.split(" ")[0]}</a> : null;
          if (!b) return null;
          switch (state.kind) {
            case "cancelled": return { tone: "border-rose-200 bg-rose-50/70", text: "This trip was cancelled. Nothing more to do here.", actions: null };
            case "completed": return { tone: "border-emerald-200 bg-emerald-50/70", text: `Completed${driverName ? ` by ${driverName}` : ""}. The driver payout is handled from Driver trips.`, actions: <Link href="/admin/drivers/trips" className="inline-flex h-8 items-center rounded-md border border-solid border-neutral-200 bg-white px-3 text-[12.5px] font-medium text-neutral-700 no-underline hover:bg-neutral-50">Open driver trips</Link> };
            case "moving": return { tone: "border-emerald-200 bg-emerald-50/70", text: `On the road now with ${driverName}.`, actions: call };
            case "overdue": return {
              tone: "border-amber-200 bg-amber-50/80",
              text: `Pickup was ${formatDuration(now - tPickup)} ago and ${driverName} has not started the trip. Check with them, or take them off so someone else can go.`,
              actions: <>{call}<button type="button" onClick={() => openUnassignModal(b.id)} className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md border-0 bg-amber-600 px-3 text-[12.5px] font-semibold text-white [font-family:inherit] hover:bg-amber-700"><UserMinus className="h-3.5 w-3.5" aria-hidden />Remove driver</button></>,
            };
            case "awarded": return { tone: "border-sky-200 bg-sky-50/70", text: `All set. ${driverName} picks up in ${formatDuration(tPickup - now)}.`, actions: call };
            default: {
              if (best) return {
                tone: "border-emerald-200 bg-emerald-50/70",
                text: `${pendingClaims.length} driver${pendingClaims.length === 1 ? "" : "s"} claimed this trip. ${nameCase(best.driver?.name || "The top claim")} is the best match${claimPct(best.recommendation?.score) != null ? ` at ${claimPct(best.recommendation?.score)}/100` : ""}.`,
                actions: <>
                  <button type="button" onClick={() => award(b.id, best.id)} className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md border-0 bg-[#02665e] px-3 text-[12.5px] font-semibold text-white [font-family:inherit] hover:bg-[#015049]"><Trophy className="h-3.5 w-3.5" aria-hidden />Award {nameCase(best.driver?.name || "").split(" ")[0] || "best match"}</button>
                  <button type="button" onClick={() => setDirectOpen(true)} className="inline-flex h-8 cursor-pointer items-center rounded-md border border-solid border-neutral-200 bg-white px-3 text-[12.5px] font-medium text-neutral-700 [font-family:inherit] hover:bg-neutral-50">Someone else</button>
                </>,
              };
              const msg = state.kind === "missed" ? "Pickup passed and nobody has the trip. Assign a driver now or cancel it."
                : state.kind === "waiting" ? `Claims open in ${formatDuration(tOpens - now)}. You do not have to wait: you can assign a driver now.`
                : "No driver has claimed this trip yet. Assign one directly below, or wait for claims.";
              return {
                tone: state.kind === "missed" ? "border-rose-200 bg-rose-50/70" : "border-amber-200 bg-amber-50/70",
                text: msg,
                actions: <button type="button" onClick={() => setDirectOpen(true)} className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md border-0 bg-[#02665e] px-3 text-[12.5px] font-semibold text-white [font-family:inherit] hover:bg-[#015049]"><UserCheck className="h-3.5 w-3.5" aria-hidden />Assign a driver</button>,
              };
            }
          }
        })();
        const showDirect = Boolean(b) && !driver && active && (directOpen || claims.length === 0);

        return (
          <div className="drv fixed inset-0 z-[80]" role="dialog" aria-modal="true" aria-label="Review scheduled trip">
            <div className="absolute inset-0 bg-neutral-950/55" onClick={closeReview} />
            <div className="pointer-events-none absolute inset-0 flex items-end justify-center sm:items-center sm:p-6">
              <div className="drv-rise pointer-events-auto flex w-full max-w-[980px] flex-col overflow-hidden rounded-t-xl bg-white shadow-2xl sm:rounded-xl" style={{ maxHeight: "min(94svh, 920px)" }}>
                <header className="flex-shrink-0 bg-[#0b2420] px-5 pb-4 pt-4 text-white sm:px-6">
                  <div className="flex items-start gap-3">
                    <div className="min-w-0 flex-1">
                      <p className="m-0 text-[12px] font-semibold text-emerald-300/90">Scheduled trip</p>
                      <h2 className="m-0 mt-1 truncate text-[19px] font-bold tracking-tight">{from.place || "Pickup"} <span className="font-normal text-white/40">to</span> {to.place || "Drop-off"}</h2>
                      <p className="m-0 mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12.5px] text-white/60">
                        <span className={`inline-flex items-center gap-1.5 font-semibold ${state.tone}`}>
                          <span className={`h-1.5 w-1.5 rounded-full bg-current ${state.kind === "open" || state.kind === "moving" ? "animate-pulse" : ""}`} aria-hidden />{state.label}
                        </span>
                        {Number.isFinite(tPickup) ? <span>Pickup {eatStamp(new Date(tPickup).toISOString())}</span> : null}
                        {(row?.tripCode || b?.tripCode) ? <span className="max-w-[220px] truncate font-mono text-[11.5px] text-white/40" title={row?.tripCode || b?.tripCode}>{row?.tripCode || b?.tripCode}</span> : null}
                      </p>
                    </div>
                    <div className="hidden flex-shrink-0 text-right sm:block">
                      <p className="m-0 text-[11.5px] text-white/50">Fare</p>
                      <p className="m-0 mt-0.5 text-[20px] font-semibold tabular-nums leading-none">{(row?.currency || b?.currency || "TZS")} {Number(row?.amount ?? b?.amount ?? 0).toLocaleString()}</p>
                      <p className="m-0 mt-1 text-[11.5px] font-medium text-emerald-300">Paid</p>
                    </div>
                    <button type="button" onClick={() => void loadDetails(expandedId)} aria-label="Refresh" title="Refresh"
                      className="inline-flex h-8 w-8 flex-shrink-0 cursor-pointer items-center justify-center rounded-md border border-solid border-white/15 bg-transparent text-white/70 hover:bg-white/10 hover:text-white">
                      <RefreshCw className={`h-3.5 w-3.5 ${busyLoading ? "animate-spin" : ""}`} />
                    </button>
                    <button type="button" onClick={closeReview} aria-label="Close"
                      className="inline-flex h-8 w-8 flex-shrink-0 cursor-pointer items-center justify-center rounded-md border border-solid border-white/15 bg-transparent text-white/70 hover:bg-white/10 hover:text-white"><X className="h-4 w-4" /></button>
                  </div>

                  {/* Timeline */}
                  {span ? (
                    <div className="mt-4">
                      <div className="relative mx-1.5 h-7">
                        <span className="absolute left-0 right-0 top-1/2 h-[3px] -translate-y-1/2 rounded-full bg-white/10" aria-hidden />
                        <span className="drv-seg absolute left-0 top-1/2 h-[3px] -translate-y-1/2 rounded-full bg-emerald-400/80" style={{ width: `${fillTo}%` }} aria-hidden />
                        {marks.map((m) => (
                          <span key={m.key} className={`absolute top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full ring-[3px] ring-[#0b2420] ${m.dot}`} style={{ left: `${at(m.t)}%` }} title={`${m.label}: ${eatStamp(new Date(m.t).toISOString())}`} aria-hidden />
                        ))}
                        {now > tBooked && now < tPickup ? (
                          <span className="absolute -top-1 flex -translate-x-1/2 flex-col items-center" style={{ left: `${at(now)}%` }}>
                            <span className="rounded bg-white px-1 text-[9.5px] font-bold leading-[14px] text-[#0b2420]">Now</span>
                          </span>
                        ) : null}
                      </div>
                      <ul className="m-0 mt-2 flex list-none flex-wrap gap-x-4 gap-y-1 p-0 text-[11.5px] text-white/55">
                        {marks.map((m) => (
                          <li key={m.key} className="inline-flex items-center gap-1.5">
                            <span className={`h-2 w-2 rounded-full ${m.dot}`} aria-hidden />
                            <span className="text-white/80">{m.label}</span> {eatStamp(new Date(m.t).toISOString())}
                          </li>
                        ))}
                        {now > tPickup ? <li className="inline-flex items-center gap-1.5 text-white/45">Now is {formatDuration(now - tPickup)} past pickup</li> : null}
                      </ul>
                    </div>
                  ) : null}
                </header>

                <div className="min-h-0 flex-1 overflow-y-auto bg-neutral-50">
                  {busyLoading && !details ? (
                    <div className="space-y-3 p-5">{[0, 1, 2].map((i) => <div key={i} className="h-20 animate-pulse rounded-lg bg-neutral-100" />)}</div>
                  ) : !details || !b ? (
                    <div className="flex flex-col items-center gap-2 px-6 py-14 text-center">
                      <AlertTriangle className="h-6 w-6 text-neutral-300" aria-hidden />
                      <p className="m-0 text-[13px] font-semibold text-neutral-700">The trip did not load</p>
                      <button type="button" onClick={() => void loadDetails(expandedId)} className="cursor-pointer border-0 bg-transparent p-0 text-[13px] font-semibold text-[#02665e] underline [font-family:inherit]">Try again</button>
                    </div>
                  ) : (
                    <div className="space-y-3 p-4 sm:p-5">
                      {nextStep ? (
                        <section className={`flex flex-col gap-3 rounded-lg border border-solid px-4 py-3 sm:flex-row sm:items-center ${nextStep.tone}`}>
                          <div className="min-w-0 flex-1">
                            <p className="m-0 text-[11.5px] font-semibold text-neutral-500">Next step</p>
                            <p className="m-0 mt-0.5 text-[13.5px] font-medium text-neutral-900">{nextStep.text}</p>
                          </div>
                          {nextStep.actions ? <div className="flex flex-shrink-0 flex-wrap gap-2">{nextStep.actions}</div> : null}
                        </section>
                      ) : null}

                      <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_300px]">
                        {/* Claims + direct assign */}
                        <section className="min-w-0 self-start overflow-hidden rounded-lg border border-solid border-neutral-200 bg-white">
                          <header className="flex items-center gap-3 border-0 border-b border-solid border-neutral-100 px-4 py-3">
                            <h3 className="m-0 flex-1 text-[14px] font-semibold text-neutral-900">Claims</h3>
                            {row ? <ClaimSlots count={row.claimCount} limit={row.claimLimit} /> : <span className="text-[12px] text-neutral-500">{claims.length}</span>}
                          </header>
                          {claims.length === 0 ? (
                            <p className="m-0 flex items-center gap-2 px-4 py-3.5 text-[12.5px] text-neutral-500">
                              <Timer className="h-4 w-4 flex-shrink-0 text-neutral-400" aria-hidden />
                              {driver ? `No claims. ${driverName} was given the trip directly.` : state.kind === "waiting" ? "Drivers can claim once the window opens." : "No driver has claimed this trip."}
                            </p>
                          ) : (
                            <ol className="m-0 list-none p-0">
                              {claims.map((c, i) => {
                                const pct = claimPct(c.recommendation?.score);
                                const ineligible = (c.recommendation?.score ?? 0) <= -999;
                                const canAward = !driver && active && c.status === "PENDING" && (awardBusyClaimId == null || awardBusyClaimId === c.id);
                                const canReassign = Boolean(driver) && c.driver?.id != null && c.driver.id !== driver?.id && !locked && (reassignBusyClaimId == null || reassignBusyClaimId === c.id);
                                const isCurrent = driver?.id != null && c.driver?.id === driver.id;
                                return (
                                  <li key={c.id} className={`flex gap-3 border-0 border-t border-solid border-neutral-100 px-4 py-3.5 first:border-t-0 ${c.recommendation?.recommended ? "bg-emerald-50/40" : ""}`}>
                                    <span className="w-5 flex-shrink-0 pt-3 text-center text-[12px] font-semibold tabular-nums text-neutral-400">{i + 1}</span>
                                    <ScoreRing pct={ineligible ? null : pct} label={ineligible ? "Not eligible" : undefined} />
                                    <div className="min-w-0 flex-1">
                                      <div className="flex flex-wrap items-center gap-1.5">
                                        {c.driver?.id ? (
                                          <Link href={recordHref("driver", c.driver.id)} className="truncate text-[14px] font-semibold text-neutral-900 no-underline hover:text-[#02665e]">{nameCase(c.driver.name || c.driver.email || "Driver")}</Link>
                                        ) : <span className="text-[14px] font-semibold text-neutral-900">Driver</span>}
                                        {c.recommendation?.recommended ? <span className="inline-flex items-center gap-1 rounded bg-emerald-100 px-1.5 text-[11px] font-bold text-emerald-800"><Trophy className="h-3 w-3" aria-hidden />Best match</span> : null}
                                        {c.driver?.isVipDriver ? <span className="rounded bg-amber-100 px-1.5 text-[11px] font-bold text-amber-800">VIP</span> : null}
                                        {isCurrent ? <span className="rounded bg-sky-100 px-1.5 text-[11px] font-bold text-sky-800">Driving it</span> : null}
                                      </div>
                                      <p className="m-0 mt-0.5 text-[12px] text-neutral-500">
                                        Claimed {eatStamp(c.createdAt)}{c.driver?.phone ? ` · ${c.driver.phone}` : ""}
                                        {c.status !== "PENDING" ? ` · ${nameCase(String(c.status).replace(/_/g, " "))}` : ""}
                                      </p>
                                      {(c.recommendation?.reasons ?? []).length ? (
                                        <div className="mt-1.5 flex flex-wrap gap-1">
                                          {(c.recommendation?.reasons ?? []).map((r) => (
                                            <span key={r} className={`rounded px-1.5 py-px text-[11px] font-medium ${ineligible ? "bg-rose-50 text-rose-700" : "bg-neutral-100 text-neutral-600"}`}>{r}</span>
                                          ))}
                                        </div>
                                      ) : null}
                                    </div>
                                    <div className="flex flex-shrink-0 flex-col items-end justify-center gap-1.5">
                                      {canAward ? (
                                        <button type="button" onClick={() => award(b.id, c.id)} disabled={awardBusyClaimId === c.id}
                                          className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md border-0 bg-[#02665e] px-3 text-[12.5px] font-semibold text-white [font-family:inherit] hover:bg-[#015049] disabled:opacity-50">
                                          <Trophy className="h-3.5 w-3.5" aria-hidden />Award
                                        </button>
                                      ) : null}
                                      {canReassign ? (
                                        <button type="button" onClick={() => reassign(b.id, c.id)} disabled={reassignBusyClaimId === c.id}
                                          className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md border border-solid border-neutral-200 bg-white px-3 text-[12.5px] font-medium text-neutral-700 [font-family:inherit] hover:bg-neutral-50 disabled:opacity-50">
                                          <UserCheck className="h-3.5 w-3.5" aria-hidden />Give it to them
                                        </button>
                                      ) : null}
                                    </div>
                                  </li>
                                );
                              })}
                            </ol>
                          )}
                          {showDirect ? (
                            <DirectAssign bookingId={b.id}
                              onClose={claims.length ? () => setDirectOpen(false) : undefined}
                              onDone={() => { setDirectOpen(false); void load(); void loadCounts(); void loadDetails(b.id); }} />
                          ) : !driver && active ? (
                            <button type="button" onClick={() => setDirectOpen(true)}
                              className="block w-full cursor-pointer border-0 border-t border-solid border-neutral-100 bg-transparent px-4 py-2.5 text-left text-[12.5px] font-medium text-[#02665e] [font-family:inherit] hover:bg-neutral-50">
                              + Assign someone who did not claim
                            </button>
                          ) : null}
                          {claims.length ? <p className="m-0 border-0 border-t border-solid border-neutral-100 px-4 py-2 text-[11.5px] text-neutral-400">Match score out of 100: reliability, rating, service area, experience, recent workload and how fast they claimed.</p> : null}
                        </section>

                        {/* Side column */}
                        <div className="space-y-3">
                          <section className="overflow-hidden rounded-lg border border-solid border-neutral-200 bg-white">
                            <p className="m-0 border-0 border-b border-solid border-neutral-100 px-4 py-2.5 text-[13px] font-semibold text-neutral-900">Driver</p>
                            <div className="px-4 py-3">
                              {driver ? (
                                <>
                                  <div className="flex items-center gap-3">
                                    <span className="inline-flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-full bg-[#02665e] text-[12.5px] font-semibold text-white">{initialsOf(driver.name)}</span>
                                    <div className="min-w-0">
                                      <Link href={recordHref("driver", driver.id)} className="block truncate text-[14px] font-semibold text-neutral-900 no-underline hover:text-[#02665e]">{driverName}</Link>
                                      {driver.phone ? <a href={`tel:${driver.phone}`} className="text-[12px] text-neutral-500 no-underline hover:text-[#02665e]">{driver.phone}</a> : null}
                                    </div>
                                  </div>
                                  {details.assignmentAudit ? (
                                    <p className="m-0 mt-2 text-[12px] text-neutral-500">
                                      Awarded {eatStamp(details.assignmentAudit.assignedAt)}{details.assignmentAudit.assignedBy?.name ? ` by ${nameCase(details.assignmentAudit.assignedBy.name)}` : ""}
                                    </p>
                                  ) : null}
                                  {details.assignmentAudit?.reason ? <p className="m-0 mt-1.5 rounded-md bg-neutral-50 px-2.5 py-1.5 text-[12.5px] text-neutral-700">{details.assignmentAudit.reason}</p> : null}
                                  <div className="mt-3 grid grid-cols-2 gap-2">
                                    <Link href={recordHref("driver", driver.id)} className="inline-flex h-8 items-center justify-center gap-1.5 rounded-md border border-solid border-neutral-200 bg-white px-2 text-[12.5px] font-medium text-neutral-700 no-underline hover:bg-neutral-50">
                                      <Eye className="h-3.5 w-3.5" aria-hidden />Driver file
                                    </Link>
                                    <Link href={recordHref("driver", driver.id, { base: "/admin/drivers/audit" })} className="inline-flex h-8 items-center justify-center gap-1.5 rounded-md border border-solid border-neutral-200 bg-white px-2 text-[12.5px] font-medium text-neutral-700 no-underline hover:bg-neutral-50">
                                      <ShieldCheck className="h-3.5 w-3.5" aria-hidden />Assignments
                                    </Link>
                                    {!locked ? (
                                      <button type="button" disabled={unassignBusyBookingId === b.id} onClick={() => openUnassignModal(b.id)}
                                        className="col-span-2 inline-flex h-8 cursor-pointer items-center justify-center gap-1.5 rounded-md border border-solid border-neutral-200 bg-white px-2 text-[12.5px] font-medium text-amber-800 [font-family:inherit] hover:border-amber-200 hover:bg-amber-50 disabled:opacity-50">
                                        <UserMinus className="h-3.5 w-3.5" aria-hidden />Remove driver
                                      </button>
                                    ) : null}
                                  </div>
                                </>
                              ) : (
                                <div className="flex items-center gap-3">
                                  <span className="inline-flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-full border border-dashed border-amber-300 bg-amber-50 text-amber-600"><UserCheck className="h-4 w-4" aria-hidden /></span>
                                  <div>
                                    <p className="m-0 text-[14px] font-semibold text-amber-700">No driver yet</p>
                                    <p className="m-0 text-[12px] text-neutral-500">{best ? "Award a claim or assign directly." : "Assign directly or wait for claims."}</p>
                                  </div>
                                </div>
                              )}
                            </div>
                          </section>

                          <section className="overflow-hidden rounded-lg border border-solid border-neutral-200 bg-white">
                            <p className="m-0 border-0 border-b border-solid border-neutral-100 px-4 py-2.5 text-[13px] font-semibold text-neutral-900">Trip</p>
                            <dl className="m-0 space-y-2.5 px-4 py-3 text-[12.5px]">
                              <div>
                                <dt className="flex items-center gap-1.5 text-[11.5px] text-neutral-500"><span className="h-2 w-2 rounded-full bg-emerald-500" aria-hidden />Pickup</dt>
                                <dd className="m-0 mt-0.5 text-neutral-900">{smartWords(compactLocation(b.pickup))}</dd>
                              </div>
                              <div>
                                <dt className="flex items-center gap-1.5 text-[11.5px] text-neutral-500"><span className="h-2 w-2 rounded-[2px] bg-orange-500" aria-hidden />Drop-off</dt>
                                <dd className="m-0 mt-0.5 text-neutral-900">{smartWords(compactLocation(b.dropoff))}</dd>
                                {b.property?.title ? <dd className="m-0 text-[12px] text-neutral-500">Stay: {smartWords(b.property.title)}</dd> : null}
                              </div>
                              <div className="grid grid-cols-2 gap-2 border-0 border-t border-solid border-neutral-100 pt-2.5">
                                <div className="min-w-0">
                                  <dt className="text-[11.5px] text-neutral-500">Passenger</dt>
                                  <dd className="m-0 mt-0.5 truncate text-neutral-900">{b.passenger?.name ? nameCase(b.passenger.name) : "Not recorded"}</dd>
                                  {b.passenger?.phone ? <dd className="m-0"><a href={`tel:${b.passenger.phone}`} className="text-[12px] text-neutral-500 no-underline hover:text-[#02665e]">{b.passenger.phone}</a></dd> : null}
                                </div>
                                <div>
                                  <dt className="text-[11.5px] text-neutral-500">Vehicle</dt>
                                  <dd className="m-0 mt-0.5 text-neutral-900">{vehicleName(b.vehicleType) || "Any"}</dd>
                                </div>
                              </div>
                            </dl>
                          </section>

                          <section className="overflow-hidden rounded-lg border border-solid border-neutral-200 bg-white">
                            <p className="m-0 border-0 border-b border-solid border-neutral-100 px-4 py-2.5 text-[13px] font-semibold text-neutral-900">History</p>
                            {(details.assignmentAudits?.length ?? 0) === 0 ? (
                              <p className="m-0 px-4 py-3 text-[12.5px] text-neutral-500">No driver has been awarded or removed yet.</p>
                            ) : (
                              <ol className="m-0 list-none px-4 py-3">
                                {[...details.assignmentAudits].sort((x, y) => new Date(x.assignedAt).getTime() - new Date(y.assignedAt).getTime()).map((a, i, arr) => {
                                  const k = String(a.kind ?? "").toUpperCase();
                                  const who = a.driverId ? nameById.get(a.driverId) ?? "a driver" : "a driver";
                                  const title = k === "UNASSIGN" ? "Driver removed" : k === "REASSIGN" ? `Moved to ${who}` : k === "DRIVER_ACCEPT" ? `${who} took it` : `Awarded to ${who}`;
                                  const dot = k === "UNASSIGN" ? "bg-amber-400" : k === "REASSIGN" ? "bg-sky-500" : "bg-emerald-500";
                                  return (
                                    <li key={`${a.assignedAt}-${i}`} className="relative pb-3 pl-5 last:pb-0">
                                      {i < arr.length - 1 ? <span className="absolute bottom-0 left-[3.5px] top-3 w-px bg-neutral-200" aria-hidden /> : null}
                                      <span className={`absolute left-0 top-[5px] h-2 w-2 rounded-full ${dot}`} aria-hidden />
                                      <p className="m-0 text-[12.5px] font-medium text-neutral-900">{title}</p>
                                      <p className="m-0 text-[11.5px] text-neutral-500">{eatStamp(a.assignedAt)}{a.assignedBy?.name ? `, ${nameCase(a.assignedBy.name)}` : ""}</p>
                                      {a.reason ? <p className="m-0 mt-0.5 text-[12px] text-neutral-600">{a.reason}</p> : null}
                                    </li>
                                  );
                                })}
                              </ol>
                            )}
                          </section>
                        </div>
                      </div>
                    </div>
                  )}
                </div>

                <footer className="flex flex-shrink-0 items-center gap-2 border-0 border-t border-solid border-neutral-200 bg-white px-4 py-3 pb-[calc(env(safe-area-inset-bottom)+0.75rem)] sm:px-5 sm:pb-3">
                  {b && active ? (
                    <button type="button" onClick={() => openUnassignModal(b.id, "cancel")}
                      className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-md border border-solid border-neutral-200 bg-white px-3 text-[13px] font-medium text-rose-700 [font-family:inherit] hover:border-rose-200 hover:bg-rose-50">
                      <Ban className="h-4 w-4" aria-hidden />Cancel trip
                    </button>
                  ) : null}
                  <span className="flex-1" />
                  <button type="button" onClick={closeReview}
                    className="inline-flex h-9 cursor-pointer items-center rounded-md border border-solid border-neutral-200 bg-white px-4 text-[13px] font-medium text-neutral-700 [font-family:inherit] hover:bg-neutral-50">Close</button>
                </footer>
              </div>
            </div>
          </div>
        );
      })() : null}

      {/* Award / give to another driver popup */}
      {actionModalMounted ? (() => {
        const isAward = actionModalKind === "award";
        const claim = actionModalBookingId != null ? detailsById[actionModalBookingId]?.claims.find((c) => c.id === actionModalClaimId) : undefined;
        const who = claim?.driver ? nameCase(claim.driver.name || claim.driver.email || "this driver") : "this driver";
        const pct = claimPct(claim?.recommendation?.score);
        const busy = isAward ? awardBusyClaimId === actionModalClaimId : reassignBusyClaimId === actionModalClaimId;
        const ok = Boolean(actionModalText.trim());
        const current = actionRow?.driver?.name ? nameCase(actionRow.driver.name) : "";
        return (
          <div className={`drv fixed inset-0 z-[95] ${actionModalOpen ? "" : "pointer-events-none"}`} role="dialog" aria-modal="true" aria-label={isAward ? "Award driver" : "Give trip to another driver"}>
            <div className={`absolute inset-0 bg-neutral-950/55 transition-opacity duration-200 ${actionModalOpen ? "opacity-100" : "opacity-0"}`} onClick={closeActionModal} />
            <div className="pointer-events-none absolute inset-0 flex items-end justify-center sm:items-center sm:p-6">
              <div className={`pointer-events-auto flex w-full max-w-[600px] flex-col overflow-hidden rounded-t-xl bg-white shadow-2xl transition-all duration-200 sm:rounded-xl ${actionModalOpen ? "translate-y-0 opacity-100" : "translate-y-3 opacity-0"}`} style={{ maxHeight: "min(94svh, 780px)" }}>
                <header className="flex-shrink-0 bg-[#0b2420] px-5 pb-4 pt-4 text-white">
                  <div className="flex items-start gap-3">
                    <span className="inline-flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-lg bg-emerald-400/15 text-emerald-300" aria-hidden>{isAward ? <Trophy className="h-[18px] w-[18px]" /> : <UserCheck className="h-[18px] w-[18px]" />}</span>
                    <div className="min-w-0 flex-1">
                      <p className="m-0 text-[12px] font-semibold text-emerald-300/90">{isAward ? "Award the trip" : "Give to another driver"}</p>
                      <h2 className="m-0 mt-0.5 truncate text-[18px] font-bold tracking-tight">{isAward ? `Give this trip to ${who}` : `Move it from ${current || "the current driver"} to ${who}`}</h2>
                    </div>
                    <button type="button" onClick={closeActionModal} aria-label="Close"
                      className="inline-flex h-8 w-8 flex-shrink-0 cursor-pointer items-center justify-center rounded-md border border-solid border-white/15 bg-transparent text-white/70 hover:bg-white/10 hover:text-white"><X className="h-4 w-4" /></button>
                  </div>
                  <TripStrip row={actionRow} />
                </header>
                <div className="min-h-0 flex-1 space-y-4 overflow-y-auto bg-neutral-50 p-4 sm:p-5">
                  {claim ? (
                    <section className="flex items-center gap-3 rounded-lg border border-solid border-neutral-200 bg-white px-4 py-3">
                      <ScoreRing pct={pct} size={46} />
                      <div className="min-w-0 flex-1">
                        <p className="m-0 flex flex-wrap items-center gap-1.5 text-[14px] font-semibold text-neutral-900">
                          {who}
                          {claim.recommendation?.recommended ? <span className="rounded bg-emerald-100 px-1.5 text-[11px] font-bold text-emerald-800">Best match</span> : null}
                          {claim.driver?.isVipDriver ? <span className="rounded bg-amber-100 px-1.5 text-[11px] font-bold text-amber-800">VIP</span> : null}
                        </p>
                        <p className="m-0 text-[12px] text-neutral-500">{(claim.recommendation?.reasons ?? []).join(", ") || `Claimed ${eatStamp(claim.createdAt)}`}</p>
                      </div>
                    </section>
                  ) : null}
                  <section className={`rounded-lg border border-solid px-4 py-3 ${isAward ? "border-emerald-200 bg-emerald-50/60" : "border-amber-200 bg-amber-50/60"}`}>
                    <p className={`m-0 text-[12.5px] font-semibold ${isAward ? "text-emerald-900" : "text-amber-900"}`}>What happens</p>
                    <ul className="m-0 mt-1.5 list-none space-y-1 p-0 text-[12.5px] text-neutral-700">
                      {(isAward
                        ? [`${who} becomes the driver for this trip.`, "The other claims are closed.", "Your reason is kept in the trip's history."]
                        : [`${current || "The current driver"} comes off the trip.`, `${who} takes it over.`, "Your reason is kept in the trip's history."]
                      ).map((e) => <li key={e} className="flex items-start gap-2"><span className={`mt-[7px] h-1.5 w-1.5 flex-shrink-0 rounded-full ${isAward ? "bg-emerald-500" : "bg-amber-400"}`} aria-hidden />{e}</li>)}
                    </ul>
                  </section>
                  <section>
                    <p className="m-0 text-[12.5px] font-semibold text-neutral-800">Reason</p>
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {(isAward ? awardQuickPicks : reassignQuickPicks).map((pick) => {
                        const on = actionModalPick === pick;
                        return (
                          <button key={pick} type="button" aria-pressed={on}
                            onClick={() => { setActionModalPick(pick); setActionModalText(pick === "Other" ? "" : pick); if (actionModalError) setActionModalError(null); window.setTimeout(() => actionModalTextareaRef.current?.focus(), 0); }}
                            className={`inline-flex h-8 cursor-pointer items-center gap-1 rounded-full border border-solid px-3 text-[12.5px] font-medium [font-family:inherit] transition-colors ${on ? "border-[#02665e] bg-[#02665e] text-white" : "border-neutral-200 bg-white text-neutral-700 hover:border-neutral-300"}`}>
                            {on ? <CheckCircle2 className="h-3 w-3" aria-hidden /> : null}{pick}
                          </button>
                        );
                      })}
                    </div>
                    <textarea ref={actionModalTextareaRef} value={actionModalText} rows={3}
                      onChange={(e) => { setActionModalText(e.target.value); if (actionModalPick) setActionModalPick(null); if (actionModalError) setActionModalError(null); }}
                      placeholder={isAward ? "Why this driver?" : "Why move the trip?"}
                      className={`mt-2.5 block w-full resize-none rounded-md border border-solid bg-white px-3 py-2.5 text-[13px] leading-5 text-neutral-900 outline-none [font-family:inherit] placeholder:text-neutral-400 focus:border-[#02665e] focus:ring-2 focus:ring-[#02665e]/15 ${actionModalError ? "border-rose-300" : "border-neutral-200"}`} />
                    {actionModalError ? <p className="m-0 mt-1.5 text-[12px] font-medium text-rose-600">{actionModalError}</p> : null}
                  </section>
                </div>
                <footer className="flex flex-shrink-0 items-center gap-3 border-0 border-t border-solid border-neutral-200 bg-white px-4 py-3 pb-[calc(env(safe-area-inset-bottom)+0.75rem)] sm:pb-3">
                  <p className="m-0 min-w-0 flex-1 text-[12.5px] text-neutral-500">{ok ? "Ready." : "Pick or write a reason to continue."}</p>
                  <button type="button" onClick={closeActionModal} className="inline-flex h-9 cursor-pointer items-center rounded-md border border-solid border-neutral-200 bg-white px-3.5 text-[13px] font-medium text-neutral-700 [font-family:inherit] hover:bg-neutral-50">Back</button>
                  <button type="button" onClick={submitActionModal} disabled={!ok || busy}
                    className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-md border-0 bg-[#02665e] px-4 text-[13px] font-semibold text-white [font-family:inherit] hover:bg-[#015049] disabled:cursor-not-allowed disabled:opacity-40">
                    {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : isAward ? <Trophy className="h-4 w-4" /> : <UserCheck className="h-4 w-4" />}
                    {isAward ? "Award trip" : "Move trip"}
                  </button>
                </footer>
              </div>
            </div>
          </div>
        );
      })() : null}

      {/* Remove driver popup */}
      {reasonMounted ? (() => {
        const busy = unassignBusyBookingId === reasonBookingId;
        const cancelling = reasonMode === "cancel";
        const len = reasonText.trim().length;
        const ok = Boolean(reasonBookingId) && (cancelling ? len >= 40 : len > 0);
        const current = reasonRow?.driver?.name ? nameCase(reasonRow.driver.name) : "the driver";
        const picks = cancelling ? ["Customer cancelled the trip", "Booking was a duplicate", "No driver available for this pickup", "Stay was cancelled"] : unassignQuickPicks;
        const effects = cancelling
          ? ["The trip is marked cancelled for good and can no longer be awarded.", reasonRow?.driver ? `${current} will not drive it.` : "No driver is affected.", "Your reason is saved in the trip notes and audit log.", "Any refund is handled from the booking, not here."]
          : [`${nameCase(current)} comes off this trip.`, "The trip goes back to the pool, so another claim can be awarded.", "Your reason is kept in the trip's history."];
        return (
          <div className={`drv fixed inset-0 z-[95] ${reasonOpen ? "" : "pointer-events-none"}`} role="dialog" aria-modal="true" aria-label={cancelling ? "Cancel trip" : "Remove driver"}>
            <div className={`absolute inset-0 bg-neutral-950/55 transition-opacity duration-200 ${reasonOpen ? "opacity-100" : "opacity-0"}`} onClick={closeUnassignModal} />
            <div className="pointer-events-none absolute inset-0 flex items-end justify-center sm:items-center sm:p-6">
              <div className={`pointer-events-auto flex w-full max-w-[600px] flex-col overflow-hidden rounded-t-xl bg-white shadow-2xl transition-all duration-200 sm:rounded-xl ${reasonOpen ? "translate-y-0 opacity-100" : "translate-y-3 opacity-0"}`} style={{ maxHeight: "min(94svh, 760px)" }}>
                <header className="flex-shrink-0 bg-[#0b2420] px-5 pb-4 pt-4 text-white">
                  <div className="flex items-start gap-3">
                    <span className={`inline-flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-lg ${cancelling ? "bg-rose-400/15 text-rose-300" : "bg-amber-400/15 text-amber-300"}`} aria-hidden>{cancelling ? <Ban className="h-[18px] w-[18px]" /> : <UserMinus className="h-[18px] w-[18px]" />}</span>
                    <div className="min-w-0 flex-1">
                      <p className={`m-0 text-[12px] font-semibold ${cancelling ? "text-rose-300" : "text-amber-300"}`}>{cancelling ? "Cancel trip" : "Remove driver"}</p>
                      <h2 className="m-0 mt-0.5 truncate text-[18px] font-bold tracking-tight">{cancelling ? "Stop this trip for good" : `Take ${current} off this trip`}</h2>
                    </div>
                    <button type="button" onClick={closeUnassignModal} aria-label="Close"
                      className="inline-flex h-8 w-8 flex-shrink-0 cursor-pointer items-center justify-center rounded-md border border-solid border-white/15 bg-transparent text-white/70 hover:bg-white/10 hover:text-white"><X className="h-4 w-4" /></button>
                  </div>
                  <TripStrip row={reasonRow} />
                </header>
                <div className="min-h-0 flex-1 space-y-4 overflow-y-auto bg-neutral-50 p-4 sm:p-5">
                  <section className={`rounded-lg border border-solid px-4 py-3 ${cancelling ? "border-rose-200 bg-rose-50/60" : "border-amber-200 bg-amber-50/60"}`}>
                    <p className={`m-0 text-[12.5px] font-semibold ${cancelling ? "text-rose-900" : "text-amber-900"}`}>What happens</p>
                    <ul className="m-0 mt-1.5 list-none space-y-1 p-0 text-[12.5px] text-neutral-700">
                      {effects.map((e) => (
                        <li key={e} className="flex items-start gap-2"><span className={`mt-[7px] h-1.5 w-1.5 flex-shrink-0 rounded-full ${cancelling ? "bg-rose-400" : "bg-amber-400"}`} aria-hidden />{e}</li>
                      ))}
                    </ul>
                  </section>
                  <section>
                    <div className="flex items-center justify-between">
                      <p className="m-0 text-[12.5px] font-semibold text-neutral-800">Reason</p>
                      {reasonText || reasonSelectedPick ? (
                        <button type="button" disabled={busy} onClick={() => { setReasonText(""); setReasonSelectedPick(null); if (reasonError) setReasonError(null); window.setTimeout(() => reasonTextareaRef.current?.focus(), 0); }}
                          className="cursor-pointer border-0 bg-transparent p-0 text-[12px] font-medium text-neutral-500 [font-family:inherit] hover:text-neutral-800">Clear</button>
                      ) : null}
                    </div>
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {picks.map((pick) => {
                        const on = reasonSelectedPick === pick;
                        return (
                          <button key={pick} type="button" aria-pressed={on} disabled={busy} onClick={() => applyUnassignPick(pick)}
                            className={`inline-flex h-8 cursor-pointer items-center gap-1 rounded-full border border-solid px-3 text-[12.5px] font-medium [font-family:inherit] transition-colors disabled:opacity-50 ${on ? "border-[#02665e] bg-[#02665e] text-white" : "border-neutral-200 bg-white text-neutral-700 hover:border-neutral-300"}`}>
                            {on ? <CheckCircle2 className="h-3 w-3" aria-hidden /> : null}{pick}
                          </button>
                        );
                      })}
                    </div>
                    <textarea ref={reasonTextareaRef} value={reasonText} rows={3}
                      onChange={(e) => { setReasonText(e.target.value); if (reasonSelectedPick) setReasonSelectedPick(null); if (reasonError) setReasonError(null); }}
                      placeholder={cancelling ? "Explain why this trip is being cancelled (at least 40 characters)" : "Why is this driver coming off the trip?"}
                      className={`mt-2.5 block w-full resize-none rounded-md border border-solid bg-white px-3 py-2.5 text-[13px] leading-5 text-neutral-900 outline-none [font-family:inherit] placeholder:text-neutral-400 focus:border-[#02665e] focus:ring-2 focus:ring-[#02665e]/15 ${reasonError ? "border-rose-300" : "border-neutral-200"}`} />
                    {cancelling ? (
                      <div className="mt-2 flex items-center gap-2">
                        <span className="h-1 flex-1 overflow-hidden rounded-full bg-neutral-200"><span className={`block h-full rounded-full transition-all ${len >= 40 ? "bg-emerald-500" : "bg-rose-400"}`} style={{ width: `${Math.min(100, (len / 40) * 100)}%` }} /></span>
                        <span className={`text-[11.5px] tabular-nums ${len >= 40 ? "text-emerald-700" : "text-neutral-500"}`}>{len >= 40 ? "Enough detail" : `${40 - len} more characters`}</span>
                      </div>
                    ) : null}
                    {reasonError ? <p className="m-0 mt-1.5 text-[12px] font-medium text-rose-600">{reasonError}</p> : null}
                  </section>
                </div>
                <footer className="flex flex-shrink-0 items-center gap-3 border-0 border-t border-solid border-neutral-200 bg-white px-4 py-3 pb-[calc(env(safe-area-inset-bottom)+0.75rem)] sm:pb-3">
                  <p className="m-0 min-w-0 flex-1 text-[12.5px] text-neutral-500">{ok ? "Ready." : cancelling ? "Give a full reason to cancel." : "Pick or write a reason to continue."}</p>
                  <button type="button" onClick={closeUnassignModal} className="inline-flex h-9 cursor-pointer items-center rounded-md border border-solid border-neutral-200 bg-white px-3.5 text-[13px] font-medium text-neutral-700 [font-family:inherit] hover:bg-neutral-50">{cancelling ? "Keep the trip" : "Back"}</button>
                  <button type="button" onClick={submitUnassign} disabled={!ok || busy}
                    className={`inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-md border-0 px-4 text-[13px] font-semibold text-white [font-family:inherit] disabled:cursor-not-allowed disabled:opacity-40 ${cancelling ? "bg-rose-600 hover:bg-rose-700" : "bg-[#02665e] hover:bg-[#015049]"}`}>
                    {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : cancelling ? <Ban className="h-4 w-4" /> : <UserMinus className="h-4 w-4" />}{cancelling ? "Cancel trip" : "Remove driver"}
                  </button>
                </footer>
              </div>
            </div>
          </div>
        );
      })() : null}
    </div>
  );
}
