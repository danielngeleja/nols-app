"use client";
import { useEffect, useRef, useState, useMemo, useCallback } from "react";
import Link from "next/link";
import {
  Calendar,
  Search,
  X,
  Truck,
  ArrowUp,
  ArrowDown,
  ArrowUpDown,
  UserCheck,
  Navigation,
  CheckCircle2,
  Route,
  Flag,
  HelpCircle,
  UserPlus,
  UserMinus,
  Ban,
  RotateCw,
  Loader2,
  Eye,
  FileText,
  Printer,
  Download,
  AlertTriangle,
  Car,
  Check,
  MapPin,
  Star,
} from "lucide-react";
import type { ReactNode, MouseEvent as ReactMouseEvent } from "react";
import DriversHeader, { DriverPanel, DRIVER_MOTION_CSS, FigureBar, Sparkline, initials, titleCase, vehicleLabel } from "@/components/admin/drivers/DriversHeader";
import { PayoutSplit, RouteLine, TripHealth, TripJourney, TripTimeline, tripFacts } from "@/components/admin/drivers/TripVisuals";
import { payoutFacts, printDriverPayoutReceipt } from "@/components/admin/drivers/printDriverPayoutReceipt";
import { useAdminHref } from "@/lib/adminRecordRefs";
import DatePicker from "@/components/ui/DatePicker";
import apiClient from "@/lib/apiClient";
import Chart from "@/components/Chart";
import type { ChartData } from "chart.js";

// Use same-origin for HTTP calls so Next.js rewrites proxy to the API
const api = apiClient;
function authify() {}

type TripRow = {
  id: number;
  tripCode: string;
  driver: { id: number; name: string; email: string; phone: string | null } | null;
  pickup: string;
  dropoff: string;
  scheduledAt: string;
  amount: number;
  vehicleType?: string | null;
  paymentStatus?: string | null;
  paymentMethod?: string | null;
  paymentRef?: string | null;
  invoiceId?: number | null;
  status: string;
  createdAt: string;
};

type DriverOption = {
  id: number;
  name: string;
  email: string;
  phone: string | null;
  area?: string | null;
  vehicleType?: string | null;
  vip?: boolean;
  online?: boolean;
  completedTrips?: number;
  rating?: number | null;
  activeTrips?: number;
};

type TripDetailsResponse = {
  trip: {
    id: number;
    tripCode: string;
    status: string;
    scheduledAt: string;
    pickupTime: string | null;
    dropoffTime: string | null;
    pickup: string;
    dropoff: string;
    vehicleType: string | null;
    amount: number;
    currency: string;
    paymentStatus: string | null;
    paymentMethod: string | null;
    paymentRef: string | null;
    notes: string | null;
    createdAt: string | null;
    updatedAt: string | null;
    user: { id: number; name: string; email: string; phone: string | null } | null;
    driver: { id: number; name: string; email: string; phone: string | null } | null;
    payout:
      | {
          id: number;
          status: "PENDING" | "APPROVED" | "PAID" | string;
          currency: string;
          grossAmount: number | null;
          commissionPercent: number | null;
          commissionAmount: number | null;
          netPaid: number | null;
          approvedAt: string | null;
          paidAt: string | null;
          paymentMethod: string | null;
          paymentRef: string | null;
          createdAt: string | null;
          updatedAt: string | null;
        }
      | null;
  };
  assignmentAudits: Array<{
    id: number;
    action: string;
    actorId: number | null;
    actorName?: string | null;
    kind?: string | null;
    createdAt: string | null;
    reason: string | null;
  }>;
};

type CommissionAckPayload = {
  error: "commission_ack_required";
  message?: string;
  currency: string;
  grossAmount: number;
  commissionPercent: number;
  commissionAmount: number;
  netPaid: number;
};

function round2(n: number) {
  return Math.round((Number(n) || 0) * 100) / 100;
}

function pillClasses(kind: "neutral" | "blue" | "green" | "amber") {
  switch (kind) {
    case "blue":
      return "bg-blue-50 text-blue-700 border-blue-200";
    case "green":
      return "bg-emerald-50 text-emerald-700 border-emerald-200";
    case "amber":
      return "bg-amber-50 text-amber-700 border-amber-200";
    default:
      return "bg-gray-50 text-gray-700 border-gray-200";
  }
}

function titleCaseIfAllCaps(input: string) {
  const s = String(input ?? "").trim();
  if (!s) return "";
  // Only title-case strings that are mostly uppercase (common for location segments)
  const letters = s.replace(/[^A-Za-z]/g, "");
  if (letters && letters === letters.toUpperCase()) {
    return s
      .toLowerCase()
      .split(/\s+/)
      .filter(Boolean)
      .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
      .join(" ");
  }
  return s;
}

const EAT = "Africa/Dar_es_Salaam";
function eatDate(iso: string, withYear = true) {
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return "";
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "short", ...(withYear ? { year: "numeric" } : {}), timeZone: EAT });
}
function eatTime(iso: string) {
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return "";
  return d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: EAT });
}

/** Readable place: title-cases all-caps text and drops bracketed notes. */
function placeName(input: string) {
  return titleCaseIfAllCaps(String(input ?? "").replace(/\([^)]*\)/g, " ").replace(/\s+/g, " ").trim());
}

/** Title-cases shouted words but keeps short codes (CBD) and mixed-case names (NoLSAF) as written. */
function smartCase(s: string) {
  return s.split(/\s+/).filter(Boolean).map((w) => {
    const letters = w.replace(/[^A-Za-z]/g, "");
    if (!letters || letters !== letters.toUpperCase() || letters.length <= 3) return w;
    return w.charAt(0) + w.slice(1).toLowerCase();
  }).join(" ");
}

/** Splits "NoLSAF VILLA - KIVUKONI - ILALA CBD" into the place and the area around it. */
function placeParts(input: string): { place: string; area: string } {
  const cleaned = String(input ?? "").replace(/\([^)]*\)/g, " ").replace(/\s+/g, " ").trim();
  const parts = cleaned.split(/\s+-\s+|\s*,\s*/).map((p) => smartCase(p.trim())).filter(Boolean);
  if (parts.length === 0) return { place: "", area: "" };
  return { place: parts[0], area: parts.slice(1).join(", ") };
}

/** One plain label per trip status; `track` shows the step icons for trips in motion. */
function tripStatus(statusRaw: string, hasDriver: boolean): { label: string; text: string; dot: string; track: boolean; bg: string } {
  const base = tripStatusBase(statusRaw, hasDriver);
  const bg = base.text.includes("rose") ? "bg-rose-50" : base.text.includes("amber") ? "bg-amber-50" : base.text.includes("emerald") ? "bg-emerald-50" : base.text.includes("sky") ? "bg-sky-50" : "bg-neutral-100";
  return { ...base, bg };
}

function tripStatusBase(statusRaw: string, hasDriver: boolean): { label: string; text: string; dot: string; track: boolean } {
  const s = String(statusRaw ?? "").toUpperCase().trim();
  if (s === "PAYMENT_PENDING" || s === "PENDING_PAYMENT" || s === "AWAITING_PAYMENT") return { label: "Awaiting payment", text: "text-amber-700", dot: "bg-amber-400", track: false };
  if (s === "PENDING_ADMIN_ASSIGNMENT") return { label: "Needs takeover", text: "text-rose-700", dot: "bg-rose-500", track: false };
  if (s === "PENDING_ASSIGNMENT") return { label: "Waiting for a driver", text: "text-amber-700", dot: "bg-amber-400", track: false };
  if (s === "COMPLETED") return { label: "Completed", text: "text-emerald-700", dot: "bg-emerald-500", track: false };
  if (s === "CANCELED" || s === "CANCELLED") return { label: "Cancelled", text: "text-rose-600", dot: "bg-rose-400", track: false };
  if (s === "PENDING") return hasDriver
    ? { label: "Driver assigned", text: "text-sky-700", dot: "bg-sky-500", track: true }
    : { label: "Pending", text: "text-neutral-600", dot: "bg-neutral-300", track: false };
  if (["ASSIGNED", "ACCEPTED", "CONFIRMED"].includes(s)) return { label: "Driver confirmed", text: "text-sky-700", dot: "bg-sky-500", track: true };
  if (["ARRIVED_PICKUP", "PICKED_UP", "IN_TRANSIT", "IN_PROGRESS", "ARRIVED_DESTINATION", "DROPPED_OFF", "DROPOFF"].includes(s))
    return { label: "On the road", text: "text-emerald-700", dot: "bg-emerald-500 animate-pulse", track: true };
  return { label: titleCase(s.replace(/_/g, " ")) || "Unknown", text: "text-neutral-600", dot: "bg-neutral-300", track: false };
}

/* Register table: grey header band, every cell boxed, one line per row. */
const REG_TH = "whitespace-nowrap border border-solid border-neutral-200 bg-neutral-100 px-3 py-2.5 text-[13px] font-semibold text-neutral-700";
const REG_TD = "h-11 border border-solid border-neutral-200 px-3 py-1.5 align-middle";

/** "18d ago", "in 3h", "in 25m": short enough to sit beside a date on one line. */
function shortRel(ms: number) {
  const m = Math.max(1, Math.round(Math.abs(ms) / 60000));
  const v = m < 60 ? `${m}m` : m < 48 * 60 ? `${Math.round(m / 60)}h` : `${Math.round(m / 1440)}d`;
  return ms >= 0 ? `in ${v}` : `${v} ago`;
}

/** Five thin segments for the driver's progress, sized for a table row. */
function RowSteps({ status, hasDriver }: { status: string; hasDriver: boolean }) {
  const p = toDriverProgress(status, hasDriver);
  if (p.kind !== "progress" || p.current < 0) return null;
  const names = ["Assigned", "On the way to pickup", "Picked up", "On the way to drop-off", "Dropped off"];
  return (
    <span className="inline-flex gap-[3px]" title={`Step ${p.current + 1} of 5: ${names[Math.min(4, p.current)]}`} aria-label={`Step ${p.current + 1} of 5`}>
      {names.map((n, i) => (
        <span key={n} className={`h-[5px] w-2.5 rounded-full ${i < p.current ? "bg-sky-500" : i === p.current ? "bg-sky-500 animate-pulse motion-reduce:animate-none" : "bg-neutral-200"}`} />
      ))}
    </span>
  );
}

function IconAction({ label, onClick, disabled, tone = "neutral", children }: { label: string; onClick: () => void; disabled?: boolean; tone?: "neutral" | "amber" | "rose"; children: ReactNode }) {
  const hover = tone === "rose" ? "hover:bg-rose-50 hover:text-rose-700" : tone === "amber" ? "hover:bg-amber-50 hover:text-amber-800" : "hover:bg-neutral-100 hover:text-neutral-900";
  return (
    <button type="button" onClick={onClick} disabled={disabled} title={label} aria-label={label}
      className={`inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-md border-0 bg-transparent text-neutral-400 transition-colors disabled:opacity-50 ${hover}`}>
      {children}
    </button>
  );
}

/** Trip summary shown at the top of the assign, remove and cancel popups. */
function ActionTripStrip({ trip }: { trip: TripRow | null }) {
  if (!trip) return null;
  const from = placeParts(trip.pickup);
  const to = placeParts(trip.dropoff);
  const iso = trip.scheduledAt || trip.createdAt;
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
          {iso ? `Pickup ${eatDate(iso)}, ${eatTime(iso)} EAT` : ""}
          {trip.driver ? ` · Driver ${titleCase(trip.driver.name)}` : " · No driver yet"}
        </p>
      </div>
      <div className="text-right">
        <p className="m-0 text-[10.5px] text-white/45">Fare</p>
        <p className="m-0 text-[15px] font-semibold tabular-nums text-white">TZS {Number(trip.amount || 0).toLocaleString()}</p>
      </div>
    </div>
  );
}

/** Three-step progress for the action popups. */
function FlowSteps({ steps, tone = "brand" }: { steps: Array<{ label: string; done: boolean }>; tone?: "brand" | "rose" | "amber" }) {
  const current = steps.findIndex((s) => !s.done);
  const doneBg = tone === "rose" ? "bg-rose-600" : tone === "amber" ? "bg-amber-500" : "bg-[#02665e]";
  const lineBg = tone === "rose" ? "bg-rose-300" : tone === "amber" ? "bg-amber-300" : "bg-[#02665e]/40";
  return (
    <ol className="m-0 flex list-none items-center gap-2 p-0" aria-label="Steps">
      {steps.map((s, i) => {
        const state = s.done ? "done" : i === current ? "current" : "next";
        return (
          <li key={s.label} className="flex min-w-0 flex-1 items-center gap-2">
            <span className={`inline-flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-full text-[11px] font-bold ${state === "done" ? `${doneBg} text-white` : state === "current" ? "border-2 border-solid border-neutral-800 bg-white text-neutral-900" : "border border-solid border-neutral-300 bg-white text-neutral-400"}`}>
              {state === "done" ? <Check className="h-3.5 w-3.5" strokeWidth={3} /> : i + 1}
            </span>
            <span className={`truncate text-[12.5px] font-medium ${state === "next" ? "text-neutral-400" : "text-neutral-800"}`}>{s.label}</span>
            {i < steps.length - 1 ? <span className={`h-px min-w-[12px] flex-1 ${s.done ? lineBg : "bg-neutral-200"}`} aria-hidden /> : null}
          </li>
        );
      })}
    </ol>
  );
}

const AUTO_DISPATCH_WARN_MS = 5 * 60 * 1000;
const AUTO_DISPATCH_TAKEOVER_MS = 10 * 60 * 1000;
const AUTO_DISPATCH_LOOKAHEAD_MS = 20 * 60 * 1000;

type DriverStepState = "upcoming" | "current" | "completed";
type DriverProgress =
  | { kind: "progress"; current: number }
  | { kind: "canceled" }
  | { kind: "completed" }
  | { kind: "unknown"; label: string };

function toDriverProgress(statusRaw: string, hasDriver: boolean): DriverProgress {
  const status = String(statusRaw ?? "").toUpperCase().trim();
  if (!hasDriver && status === "PENDING") return { kind: "progress", current: -1 };
  if (status === "CANCELED" || status === "CANCELLED") return { kind: "canceled" };
  if (status === "COMPLETED") return { kind: "completed" };

  // Prefer driver-step style statuses where available.
  if (status === "ASSIGNED") return { kind: "progress", current: 0 };
  if (status === "ACCEPTED" || status === "CONFIRMED") return { kind: "progress", current: 1 };
  if (status === "ARRIVED_PICKUP") return { kind: "progress", current: 2 };
  if (status === "PICKED_UP") return { kind: "progress", current: 3 };
  if (status === "IN_TRANSIT" || status === "IN_PROGRESS") return { kind: "progress", current: 3 };
  if (status === "ARRIVED_DESTINATION" || status === "DROPPED_OFF" || status === "DROPOFF") return { kind: "progress", current: 4 };

  if (status === "PENDING") return { kind: "progress", current: hasDriver ? 0 : -1 };
  return { kind: "unknown", label: status || "UNKNOWN" };
}

function StatusStepIcons({ status, hasDriver }: { status: string; hasDriver: boolean }) {
  const steps = [
    { label: "Assigned", Icon: UserCheck },
    { label: "On the way to pickup", Icon: Navigation },
    { label: "Pickup confirmed", Icon: CheckCircle2 },
    { label: "En route to destination", Icon: Route },
    { label: "Drop off", Icon: Flag },
  ] as const;

  const progress = toDriverProgress(status, hasDriver);

  if (progress.kind === "canceled") {
    return (
      <div className="inline-flex items-center" title="Cancelled">
        <Ban className="h-4 w-4 text-red-600" />
      </div>
    );
  }

  if (progress.kind === "completed") {
    return (
      <div className="inline-flex items-center" title="Completed">
        <CheckCircle2 className="h-4 w-4 text-emerald-600" />
      </div>
    );
  }

  if (progress.kind === "unknown") {
    return (
      <div className="inline-flex items-center" title={progress.label}>
        <HelpCircle className="h-4 w-4 text-gray-500" />
      </div>
    );
  }

  const current = progress.current;
  return (
    <div className="inline-flex items-center gap-1.5" aria-label="Trip progress">
      {!hasDriver ? (
        <span title="Unassigned" className="inline-flex items-center">
          <HelpCircle className="h-4 w-4 text-gray-400" />
        </span>
      ) : null}
      {steps.map((s, idx) => {
        let state: DriverStepState = "upcoming";
        if (current >= 0 && idx < current) state = "completed";
        else if (idx === current) state = "current";

        const cls =
          state === "completed"
            ? "text-emerald-600"
            : state === "current"
              ? "text-blue-700"
              : "text-gray-300";

        const Icon = s.Icon;
        return (
          <span key={s.label} title={s.label} className="inline-flex items-center">
            <Icon className={`h-4 w-4 ${cls}`} />
          </span>
        );
      })}
    </div>
  );
}

type TripStats = {
  date: string;
  count: number;
  completed: number;
  amount: number;
};

type TripStatsResponse = {
  stats: TripStats[];
  period: string;
  startDate: string;
  endDate: string;
};

export default function AdminDriversTripsPage() {
  const [status, setStatus] = useState<string>("");
  const [assignment, setAssignment] = useState<"all" | "assigned" | "unassigned">("all");
  const [date, setDate] = useState<string | string[]>("");
  const [q, setQ] = useState("");
  const [list, setList] = useState<TripRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [kpiCounts, setKpiCounts] = useState<{ total: number; inProgress: number; completed: number; pending: number } | null>(null);
  const [kpisLoading, setKpisLoading] = useState(true);
  type SortKey = "tripCode" | "driver" | "pickup" | "dropoff" | "vehicleType" | "createdAt" | "amount" | "status";
  const [sortKey, setSortKey] = useState<SortKey | null>(null);
  const [sortDir, setSortDir] = useState<"asc" | "desc">("asc");
  const pageSize = 30;
  const searchRef = useRef<HTMLInputElement | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const recordHref = useAdminHref();

  // Search waits for a pause in typing instead of fetching on every key.
  const [qInput, setQInput] = useState("");
  // A link from another page can open one trip by its code: ?q=CODE.
  useEffect(() => {
    const code = new URLSearchParams(window.location.search).get("q")?.trim();
    if (code) { setQInput(code); setQ(code); }
  }, []);
  useEffect(() => {
    const t = window.setTimeout(() => {
      const next = qInput.trim();
      setQ((prev) => {
        if (prev !== next) setPage(1);
        return next;
      });
    }, 300);
    return () => window.clearTimeout(t);
  }, [qInput]);

  const nowMs = Date.now();

  const getEscalation = useCallback(
    (trip: TripRow) => {
      const status = String(trip?.status ?? "").toUpperCase().trim();
      const isTakeover = status === "PENDING_ADMIN_ASSIGNMENT";
      const hasDriver = Boolean(trip?.driver);

      const createdMs = trip?.createdAt ? new Date(trip.createdAt).getTime() : NaN;
      const scheduledMs = trip?.scheduledAt ? new Date(trip.scheduledAt).getTime() : NaN;
      const ageMs = Number.isFinite(createdMs) ? Math.max(0, nowMs - createdMs) : null;
      const withinLookahead =
        Number.isFinite(scheduledMs) && scheduledMs <= nowMs + AUTO_DISPATCH_LOOKAHEAD_MS;
      const paid = String(trip?.paymentStatus ?? "").toUpperCase().trim() === "PAID";

      const warnWindow =
        !isTakeover &&
        !hasDriver &&
        paid &&
        withinLookahead &&
        typeof ageMs === "number" &&
        ageMs >= AUTO_DISPATCH_WARN_MS &&
        ageMs < AUTO_DISPATCH_TAKEOVER_MS;

      const overdue =
        !isTakeover &&
        !hasDriver &&
        paid &&
        withinLookahead &&
        typeof ageMs === "number" &&
        ageMs >= AUTO_DISPATCH_TAKEOVER_MS;

      return { isTakeover, warnWindow, overdue };
    },
    [nowMs]
  );
  
  // Histogram state
  const [histogramPeriod, setHistogramPeriod] = useState<string>("30d");
  const [histogramData, setHistogramData] = useState<TripStatsResponse | null>(null);
  const [histogramLoading, setHistogramLoading] = useState(false);

  // Assign modal
  const [assignOpen, setAssignOpen] = useState(false);
  const [assignTrip, setAssignTrip] = useState<TripRow | null>(null);
  const [driverQuery, setDriverQuery] = useState("");
  const [driverResults, setDriverResults] = useState<DriverOption[]>([]);
  const [driverLoading, setDriverLoading] = useState(false);
  const [selectedDriver, setSelectedDriver] = useState<DriverOption | null>(null);
  const [assignReason, setAssignReason] = useState("");
  const [assignMounted, setAssignMounted] = useState(false);
  const [assignError, setAssignError] = useState<string | null>(null);
  const [assignSelectedPick, setAssignSelectedPick] = useState<string | null>(null);
  const assignReasonRef = useRef<HTMLTextAreaElement | null>(null);
  const [actionBusy, setActionBusy] = useState(false);

  // Trip Details drawer
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [detailsMounted, setDetailsMounted] = useState(false);
  const [detailsTripId, setDetailsTripId] = useState<number | null>(null);
  const [detailsLoading, setDetailsLoading] = useState(false);
  const [detailsData, setDetailsData] = useState<TripDetailsResponse | null>(null);

  // Driver payout receipt modal
  const [receiptOpen, setReceiptOpen] = useState(false);
  const [receiptData, setReceiptData] = useState<TripDetailsResponse | null>(null);
  const [receiptLoading, setReceiptLoading] = useState(false);
  const [receiptPrinting, setReceiptPrinting] = useState(false);
  const [receiptErr, setReceiptErr] = useState<string | null>(null);

  // Payout acknowledgement modal
  const [commissionMounted, setCommissionMounted] = useState(false);
  const [commissionOpen, setCommissionOpen] = useState(false);
  const [commissionPayload, setCommissionPayload] = useState<CommissionAckPayload | null>(null);
  const [commissionAck, setCommissionAck] = useState(false);
  const [commissionBusy, setCommissionBusy] = useState(false);
  const [commissionError, setCommissionError] = useState<string | null>(null);
  const [payoutError, setPayoutError] = useState<string | null>(null);
  const [payoutBusy, setPayoutBusy] = useState(false);

  // Reason modal (unassign/cancel)
  const [reasonMounted, setReasonMounted] = useState(false);
  const [reasonOpen, setReasonOpen] = useState(false);
  const [reasonKind, setReasonKind] = useState<"unassign" | "cancel">("unassign");
  const [reasonTrip, setReasonTrip] = useState<TripRow | null>(null);
  const [reasonText, setReasonText] = useState("");
  const [reasonError, setReasonError] = useState<string | null>(null);
  const [reasonSelectedPick, setReasonSelectedPick] = useState<string | null>(null);
  const reasonTextareaRef = useRef<HTMLTextAreaElement | null>(null);

  const reasonQuickPicks = useMemo(() => {
    return reasonKind === "cancel"
      ? [
          "Customer canceled",
          "No drivers available",
          "Incorrect booking details",
          "Payment issue",
          "Duplicate booking",
          "Safety concern",
          "Other",
        ]
      : [
          "Driver unavailable",
          "Vehicle issue",
          "Customer requested change",
          "Wrong assignment",
          "Duplicate booking",
          "Other",
        ];
  }, [reasonKind]);

  const applyReasonPick = (pick: string) => {
    setReasonSelectedPick(pick);
    if (pick === "Other") {
      setReasonText("");
    } else {
      setReasonText(reasonKind === "cancel" ? `${pick} - ` : pick);
    }
    if (reasonError) setReasonError(null);
    window.setTimeout(() => reasonTextareaRef.current?.focus(), 0);
  };

  const loadKpis = useCallback(async () => {
    setKpisLoading(true);
    {
      try {
        const [rTotal, rInProgress, rCompleted, rPending] = await Promise.allSettled([
          api.get<{ total: number }>("/api/admin/drivers/trips", { params: { page: 1, pageSize: 1 } }),
          api.get<{ total: number }>("/api/admin/drivers/trips", { params: { page: 1, pageSize: 1, status: "IN_PROGRESS" } }),
          api.get<{ total: number }>("/api/admin/drivers/trips", { params: { page: 1, pageSize: 1, status: "COMPLETED" } }),
          api.get<{ total: number }>("/api/admin/drivers/trips", { params: { page: 1, pageSize: 1, status: "PENDING_ASSIGNMENT" } }),
        ]);
        setKpiCounts({
          total: rTotal.status === "fulfilled" ? (rTotal.value.data?.total ?? 0) : 0,
          inProgress: rInProgress.status === "fulfilled" ? (rInProgress.value.data?.total ?? 0) : 0,
          completed: rCompleted.status === "fulfilled" ? (rCompleted.value.data?.total ?? 0) : 0,
          pending: rPending.status === "fulfilled" ? (rPending.value.data?.total ?? 0) : 0,
        });
      } catch {
        // best-effort
      } finally {
        setKpisLoading(false);
      }
    }
  }, []);

  useEffect(() => { void loadKpis(); }, [loadKpis]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params: any = {
        page,
        pageSize,
      };
      if (status) params.status = status;
      if (assignment) params.assignment = assignment;
      if (date) {
        if (Array.isArray(date)) {
          params.start = date[0];
          params.end = date[1];
        } else {
          params.date = date;
        }
      }
      if (q) params.q = q;

      const r = await api.get<{ items: TripRow[]; total: number }>("/api/admin/drivers/trips", { params });
      setList(r.data?.items ?? []);
      setTotal(r.data?.total ?? 0);
    } catch (err) {
      console.error("Failed to load trips", err);
      setList([]);
      setTotal(0);
    } finally {
      setLoading(false);
    }
  }, [assignment, date, page, pageSize, q, status]);

  const loadHistogram = useCallback(async () => {
    setHistogramLoading(true);
    try {
      const r = await api.get<TripStatsResponse>("/api/admin/drivers/trips/stats", {
        params: { period: histogramPeriod },
      });
      setHistogramData(r.data);
    } catch (err) {
      console.error("Failed to load trip statistics", err);
      setHistogramData(null);
    } finally {
      setHistogramLoading(false);
    }
  }, [histogramPeriod]);

  useEffect(() => {
    authify();
    load();
  }, [load]);

  useEffect(() => {
    authify();
    loadHistogram();
  }, [loadHistogram]);

  const fetchDrivers = useCallback(async (term: string) => {
    setDriverLoading(true);
    try {
      const url = assignTrip?.id
        ? `/api/admin/drivers/trips/${assignTrip.id}/eligible-drivers`
        : "/api/admin/drivers";
      const r = await api.get<{ items: any[] }>(url, {
        params: { q: term, page: 1, pageSize: 10 },
      });
      const items = Array.isArray(r.data?.items) ? r.data.items : [];
      const mapped: DriverOption[] = items
        .map((d: any) => ({
          id: Number(d.id),
          name: String(d.name || ""),
          email: String(d.email || ""),
          phone: d.phone ?? null,
        }))
        .filter((d: DriverOption) => Number.isFinite(d.id) && d.id > 0);
      setDriverResults(mapped);
    } catch (err) {
      console.error("Failed to load drivers", err);
      setDriverResults([]);
    } finally {
      setDriverLoading(false);
    }
  }, [assignTrip?.id]);

  useEffect(() => {
    if (!assignOpen) return;
    const t = setTimeout(() => {
      void fetchDrivers(driverQuery.trim());
    }, 250);
    return () => clearTimeout(t);
  }, [assignOpen, driverQuery, fetchDrivers]);

  const assignQuickPicks = useMemo(
    () => [
      "Closest driver",
      "Driver already nearby",
      "Customer requested this driver",
      "Replacement driver",
      "Best availability",
      "Other",
    ],
    []
  );

  const applyAssignPick = (pick: string) => {
    setAssignSelectedPick(pick);
    setAssignReason(pick === "Other" ? "" : pick);
    if (assignError) setAssignError(null);
    window.setTimeout(() => assignReasonRef.current?.focus(), 0);
  };

  const openAssign = (trip: TripRow) => {
    setAssignTrip(trip);
    setAssignMounted(true);
    requestAnimationFrame(() => {
      setAssignOpen(true);
      window.setTimeout(() => assignReasonRef.current?.focus(), 0);
    });
    setDriverQuery("");
    setDriverResults([]);
    setSelectedDriver(null);
    setAssignReason("");
    setAssignSelectedPick(null);
    setAssignError(null);
  };

  const closeAssign = () => {
    setAssignOpen(false);
    window.setTimeout(() => {
      setAssignMounted(false);
      setAssignTrip(null);
      setDriverQuery("");
      setDriverResults([]);
      setSelectedDriver(null);
      setAssignReason("");
      setAssignSelectedPick(null);
      setAssignError(null);
    }, 200);
  };

  const submitAssign = async () => {
    if (!assignTrip) return;
    if (!selectedDriver) {
      setAssignError("Select a driver");
      return;
    }
    const reason = assignReason.trim();
    if (!reason) {
      setAssignError("Reason is required");
      return;
    }
    setActionBusy(true);
    try {
      await api.post(`/api/admin/drivers/trips/${assignTrip.id}/assign`, {
        driverId: selectedDriver.id,
        reason,
      });
      closeAssign();
      await load();
      if (detailsMounted && detailsTripId === assignTrip.id) {
        await refreshDetails();
      }
    } catch (err: any) {
      console.error("Assign failed", err);
      setAssignError(err?.response?.data?.error || "Failed to assign");
    } finally {
      setActionBusy(false);
    }
  };

  const openDetails = async (trip: TripRow) => {
    setDetailsTripId(trip.id);
    setDetailsMounted(true);
    requestAnimationFrame(() => setDetailsOpen(true));
  };

  // Esc closes the trip popup when nothing is open on top of it.
  useEffect(() => {
    if (!detailsOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || reasonOpen || assignOpen || receiptOpen || commissionOpen) return;
      closeDetails();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [detailsOpen, reasonOpen, assignOpen, receiptOpen, commissionOpen]);

  const closeDetails = () => {
    setDetailsOpen(false);
    setCommissionOpen(false);
    window.setTimeout(() => {
      setDetailsMounted(false);
      setDetailsTripId(null);
      setDetailsData(null);
      setCommissionMounted(false);
      setCommissionPayload(null);
      setCommissionAck(false);
      setCommissionError(null);
      setPayoutError(null);
      setPayoutBusy(false);
    }, 220);
  };

  const handoffDetailsToAssign = (trip: TripRow) => {
    closeDetails();
    window.setTimeout(() => {
      openAssign(trip);
    }, 220);
  };

  const openCommissionModal = (payload: CommissionAckPayload) => {
    setCommissionPayload(payload);
    setCommissionAck(false);
    setCommissionError(null);
    setCommissionMounted(true);
    requestAnimationFrame(() => setCommissionOpen(true));
  };

  const closeCommissionModal = () => {
    setCommissionOpen(false);
    window.setTimeout(() => {
      setCommissionMounted(false);
      setCommissionPayload(null);
      setCommissionAck(false);
      setCommissionError(null);
    }, 200);
  };

  // Payout used to also accept "pay" here (manual "mark paid"); that action
  // was retired — trips are paid exclusively through the AzamPay
  // Disbursement queue once approved. See the "Send via AzamPay disbursement
  // instead" link shown below when a trip's payout is APPROVED.
  const submitPayoutAction = async (action: "approve", acknowledgeCommission: boolean) => {
    if (!detailsMounted || !detailsTripId) return;
    setPayoutError(null);
    setPayoutBusy(true);
    try {
      await api.post(`/api/admin/drivers/trips/${detailsTripId}/payout/approve`, {
        acknowledgeCommission,
      });
      await refreshDetails();
      await load();
      return { ok: true } as const;
    } catch (err: any) {
      const data = err?.response?.data;
      if (data?.error === "commission_ack_required") {
        const payload: CommissionAckPayload = {
          error: "commission_ack_required",
          message: typeof data?.message === "string" ? data.message : undefined,
          currency: String(data?.currency || detailsData?.trip?.currency || "TZS"),
          grossAmount: Number(data?.grossAmount ?? 0),
          commissionPercent: Number(data?.commissionPercent ?? 10),
          commissionAmount: Number(data?.commissionAmount ?? 0),
          netPaid: Number(data?.netPaid ?? 0),
        };
        openCommissionModal(payload);
        return { ok: false, needsAck: true } as const;
      }
      const msg = String(data?.error || data?.message || err?.message || "Failed");
      setPayoutError(msg);
      return { ok: false, needsAck: false } as const;
    } finally {
      setPayoutBusy(false);
    }
  };

  const refreshDetails = useCallback(async () => {
    if (!detailsMounted || !detailsTripId) return;
    setDetailsLoading(true);
    try {
      const r = await api.get<TripDetailsResponse>(`/api/admin/drivers/trips/${detailsTripId}`);
      setDetailsData(r.data);
    } catch (err) {
      console.error("Failed to load trip details", err);
      setDetailsData(null);
    } finally {
      setDetailsLoading(false);
    }
  }, [detailsMounted, detailsTripId]);

  useEffect(() => {
    void refreshDetails();
  }, [refreshDetails]);

  const openReceipt = async (trip: TripRow) => {
    setReceiptOpen(true);
    setReceiptLoading(true);
    setReceiptData(null);
    setReceiptErr(null);
    try {
      const r = await api.get<TripDetailsResponse>(`/api/admin/drivers/trips/${trip.id}`);
      setReceiptData(r.data);
    } catch {
      // show error state
    } finally {
      setReceiptLoading(false);
    }
  };

  const printReceipt = async () => {
    const t = receiptData?.trip;
    if (!t || receiptPrinting) return;
    setReceiptErr(null);
    setReceiptPrinting(true);
    try {
      const err = await printDriverPayoutReceipt(t);
      if (err) setReceiptErr(err);
    } finally {
      setReceiptPrinting(false);
    }
  };

  const openReasonModal = (kind: "unassign" | "cancel", trip: TripRow) => {
    setReasonKind(kind);
    setReasonTrip(trip);
    setReasonText("");
    setReasonError(null);
    setReasonSelectedPick(null);
    setReasonMounted(true);
    requestAnimationFrame(() => {
      setReasonOpen(true);
      window.setTimeout(() => reasonTextareaRef.current?.focus(), 0);
    });
  };

  const closeReasonModal = () => {
    setReasonOpen(false);
    window.setTimeout(() => {
      setReasonMounted(false);
      setReasonTrip(null);
      setReasonText("");
      setReasonError(null);
      setReasonSelectedPick(null);
    }, 200);
  };

  const submitReasonModal = async () => {
    if (!reasonTrip) return;
    const reason = reasonText.trim();
    if (!reason) {
      setReasonError("Reason is required");
      return;
    }
    if (reasonKind === "cancel") {
      const minLen = 40;
      if (reason.length < minLen) {
        setReasonError(`Please provide a detailed cancel reason (min ${minLen} characters).`);
        return;
      }
    }
    setActionBusy(true);
    try {
      const endpoint = reasonKind === "unassign" ? "unassign" : "cancel";
      await api.post(`/api/admin/drivers/trips/${reasonTrip.id}/${endpoint}`, { reason });
      closeReasonModal();
      await load();
      if (detailsMounted && detailsTripId === reasonTrip.id) {
        await refreshDetails();
      }
    } catch (err: any) {
      console.error(`${reasonKind} failed`, err);
      setReasonError(err?.response?.data?.error || `Failed to ${reasonKind}`);
    } finally {
      setActionBusy(false);
    }
  };

  const pages = Math.max(1, Math.ceil(total / pageSize));

  // Prepare histogram chart data
  const histogramChartData = useMemo<ChartData<"bar">>(() => {
    if (!histogramData || histogramData.stats.length === 0) {
      return {
        labels: [],
        datasets: [],
      };
    }

    const labels = histogramData.stats.map((s) => {
      const d = new Date(s.date);
      return histogramPeriod === "year" 
        ? d.toLocaleDateString("en-US", { month: "short" })
        : d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
    });
    
    return {
      labels,
      datasets: [
        {
          label: "All trips",
          data: histogramData.stats.map((s) => s.count),
          backgroundColor: "rgba(2, 102, 94, 0.18)",
          hoverBackgroundColor: "rgba(2, 102, 94, 0.28)",
          borderWidth: 0,
          borderRadius: 3,
          maxBarThickness: 22,
        },
        {
          label: "Completed",
          data: histogramData.stats.map((s) => s.completed),
          backgroundColor: "#02665e",
          hoverBackgroundColor: "#015049",
          borderWidth: 0,
          borderRadius: 3,
          maxBarThickness: 22,
        },
      ],
    };
  }, [histogramData, histogramPeriod]);

  const toggleSort = (key: SortKey) => {
    setSortKey((prev) => {
      if (prev !== key) {
        setSortDir("asc");
        return key;
      }
      setSortDir((d) => (d === "asc" ? "desc" : "asc"));
      return prev;
    });
  };

  const sortedList = useMemo(() => {
    if (!sortKey) return list;
    const dir = sortDir === "asc" ? 1 : -1;
    const copy = [...list];
    const cmpStr = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" });

    copy.sort((a, b) => {
      switch (sortKey) {
        case "tripCode":
          return dir * cmpStr(String(a.tripCode ?? ""), String(b.tripCode ?? ""));
        case "driver": {
          const aHas = Boolean(a.driver?.name);
          const bHas = Boolean(b.driver?.name);
          if (aHas !== bHas) return dir * (aHas ? -1 : 1);
          return dir * cmpStr(String(a.driver?.name ?? ""), String(b.driver?.name ?? ""));
        }
        case "pickup":
          return dir * cmpStr(String(a.pickup ?? ""), String(b.pickup ?? ""));
        case "dropoff":
          return dir * cmpStr(String(a.dropoff ?? ""), String(b.dropoff ?? ""));
        case "vehicleType":
          return dir * cmpStr(String(a.vehicleType ?? ""), String(b.vehicleType ?? ""));
        case "createdAt": {
          const aDate = a.scheduledAt || a.createdAt;
          const bDate = b.scheduledAt || b.createdAt;
          return dir * (new Date(aDate).getTime() - new Date(bDate).getTime());
        }
        case "amount":
          return dir * ((a.amount ?? 0) - (b.amount ?? 0));
        case "status":
          return dir * cmpStr(String(a.status ?? ""), String(b.status ?? ""));
        default:
          return 0;
      }
    });
    return copy;
  }, [list, sortKey, sortDir]);

  const SortIcon = ({ active }: { active: boolean }) => {
    if (!active) return <ArrowUpDown className="h-3 w-3 text-neutral-300" />;
    return sortDir === "asc" ? (
      <ArrowUp className="h-3 w-3 text-[#02665e]" />
    ) : (
      <ArrowDown className="h-3 w-3 text-[#02665e]" />
    );
  };

  const SortableTh = ({ label, k, align = "center" }: { label: string; k: SortKey; align?: "left" | "center" | "right" }) => {
    const active = sortKey === k;
    return (
      <th
        className={`${REG_TH} ${align === "right" ? "text-right" : align === "left" ? "text-left" : "text-center"} select-none`}
        scope="col"
        aria-sort={active ? (sortDir === "asc" ? "ascending" : "descending") : undefined}
      >
        <button
          type="button"
          onClick={() => toggleSort(k)}
          className={`inline-flex cursor-pointer items-center gap-1 text-[13px] font-semibold [font-family:inherit] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#02665e]/30 focus-visible:ring-offset-2 focus-visible:ring-offset-neutral-100 !bg-transparent !border-0 !shadow-none !p-0 !m-0 !rounded-none ${active ? "text-[#02665e]" : "text-neutral-700 hover:text-neutral-950"} ${
            align === "right" ? "justify-end w-full" : align === "center" ? "justify-center w-full" : ""
          }`}
          aria-label={`Sort by ${label}`}
          title={`Sort by ${label}`}
        >
          <span>{label}</span>
          <SortIcon active={active} />
        </button>
      </th>
    );
  };

  const statusTabs: Array<{ v: string; l: string }> = [
    { v: "", l: "All" },
    { v: "PENDING_ASSIGNMENT", l: "Waiting for a driver" },
    { v: "PENDING_ADMIN_ASSIGNMENT", l: "Needs takeover" },
    { v: "PENDING", l: "Pending" },
    { v: "CONFIRMED", l: "Confirmed" },
    { v: "IN_PROGRESS", l: "On the road" },
    { v: "COMPLETED", l: "Completed" },
    { v: "CANCELED", l: "Cancelled" },
  ];

  const dateLabel = (() => {
    const day = (s: string) => {
      const d = new Date(`${s}T00:00:00`);
      return Number.isFinite(d.getTime()) ? d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : s;
    };
    if (!date || (Array.isArray(date) && date.length === 0)) return "";
    if (Array.isArray(date)) return date[1] && date[1] !== date[0] ? `${day(date[0])} to ${day(date[1])}` : day(date[0]);
    return day(date);
  })();

  const escalationChip = (trip: TripRow) => {
    const esc = getEscalation(trip);
    const label = esc.isTakeover ? "Admin takeover" : esc.overdue ? "Overdue" : esc.warnWindow ? "5 min unassigned" : "";
    if (!label) return null;
    const hint = esc.isTakeover ? "10+ minutes unassigned: admin takeover required" : esc.overdue ? "10+ minutes unassigned: pending escalation" : "5+ minutes unassigned: get ready to assign";
    return (
      <span title={hint} className={`inline-flex items-center gap-1 rounded px-1.5 py-px text-[11px] font-semibold ${esc.isTakeover || esc.overdue ? "bg-rose-50 text-rose-700" : "bg-amber-50 text-amber-800"}`}>
        <AlertTriangle className="h-3 w-3" aria-hidden />
        {label}
      </span>
    );
  };

  const isOpenTrip = (t: TripRow) => t.status !== "CANCELED" && t.status !== "COMPLETED";

  const actionButtons = (trip: TripRow) => (
    <div className="inline-flex items-center gap-1">
      {!trip.driver && isOpenTrip(trip) ? (
        <button type="button" onClick={() => openAssign(trip)} disabled={actionBusy} title="Assign driver" aria-label="Assign driver"
          className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md border-0 bg-[#02665e] px-2.5 text-[12.5px] font-semibold text-white [font-family:inherit] transition-colors hover:bg-[#015049] disabled:opacity-50">
          <UserPlus className="h-3.5 w-3.5" aria-hidden /> Assign
        </button>
      ) : null}
      <IconAction label="Trip details" onClick={() => openDetails(trip)}><Eye className="h-4 w-4" /></IconAction>
      <IconAction label="Driver payout receipt" onClick={() => openReceipt(trip)}><FileText className="h-4 w-4" /></IconAction>
      {trip.driver && trip.status !== "IN_PROGRESS" && isOpenTrip(trip) ? (
        <IconAction label="Unassign driver" tone="amber" disabled={actionBusy} onClick={() => openReasonModal("unassign", trip)}><UserMinus className="h-4 w-4" /></IconAction>
      ) : null}
      {isOpenTrip(trip) ? (
        <IconAction label="Cancel trip" tone="rose" disabled={actionBusy} onClick={() => openReasonModal("cancel", trip)}><Ban className="h-4 w-4" /></IconAction>
      ) : null}
    </div>
  );

  /** Place on the first line, the area around it on the second; full text on hover. */
  const placeCell = (raw: string, kind: "pickup" | "dropoff", wide = false) => {
    const { place, area } = placeParts(raw);
    return (
      <span className="flex min-w-0 items-start gap-2" title={placeName(raw)}>
        <span className={`mt-[5px] h-2 w-2 flex-shrink-0 ${kind === "pickup" ? "rounded-full bg-emerald-500" : "rounded-[2px] bg-orange-500"}`} aria-hidden />
        <span className={`min-w-0 ${wide ? "" : "max-w-[200px]"}`}>
          <span className="block truncate text-neutral-900">{place || (kind === "pickup" ? "Pickup not recorded" : "Drop-off not recorded")}</span>
          {area ? <span className="block truncate text-[12px] text-neutral-500">{area}</span> : null}
        </span>
      </span>
    );
  };

  /** Double-click a row to open the trip; clicks on its buttons and links are left alone. */
  const rowOpen = (trip: TripRow) => ({
    title: "Double-click to open the trip",
    onMouseDown: (e: ReactMouseEvent) => { if (e.detail > 1) e.preventDefault(); },
    onDoubleClick: (e: ReactMouseEvent) => {
      if ((e.target as HTMLElement).closest("button, a, input")) return;
      openDetails(trip);
    },
  });

  const paidChip = (trip: TripRow) => {
    const p = String(trip.paymentStatus ?? "").toUpperCase();
    const label = !p || p === "PENDING" || p === "UNPAID" ? "Not paid" : titleCase(p.replace(/_/g, " "));
    const tone = p === "PAID" ? "bg-emerald-50 text-emerald-700" : p.includes("REFUND") ? "bg-sky-50 text-sky-700" : p === "FAILED" ? "bg-rose-50 text-rose-700" : "bg-amber-50 text-amber-700";
    return <span className={`rounded px-1.5 py-px text-[11px] font-semibold ${tone}`}>{label}</span>;
  };

  return (
    <div className="drv w-full min-w-0 space-y-4">
      <style>{DRIVER_MOTION_CSS}</style>

      <DriversHeader
        title="Driver trips"
        subtitle={
          <>
            Direct-accept and dispatched trips. Scheduled claims are in{" "}
            <Link href="/admin/drivers/trips/scheduled" className="font-medium text-emerald-300 no-underline hover:text-emerald-200">Scheduled trips</Link>.
          </>
        }
        figures={(() => {
          const tot = kpiCounts?.total ?? 0;
          const road = kpiCounts?.inProgress ?? 0;
          const done = kpiCounts?.completed ?? 0;
          const wait = kpiCounts?.pending ?? 0;
          const rate = tot > 0 ? Math.round((done / tot) * 100) : 0;
          const spark = (histogramData?.stats ?? []).map((s) => s.count);
          const periodLabel = ({ "7d": "Last 7 days", "30d": "Last 30 days", month: "This month", year: "This year" } as Record<string, string>)[histogramPeriod] ?? "";
          return [
            {
              label: "Trips",
              icon: <Route className="h-3.5 w-3.5 text-emerald-300/80" aria-hidden />,
              value: tot,
              visual: spark.length > 1 ? <Sparkline values={spark} /> : undefined,
              hint: spark.length > 1 ? `${spark.reduce((n, v) => n + v, 0).toLocaleString()} in ${periodLabel.toLowerCase()}` : undefined,
            },
            {
              label: "On the road",
              icon: <Car className="h-3.5 w-3.5 text-emerald-300/80" aria-hidden />,
              value: road,
              visual: (
                <span className="inline-flex items-center gap-1.5 text-[11px] text-white/55">
                  <span className="relative inline-flex h-2 w-2">
                    {road > 0 ? <span className="absolute inset-0 animate-ping rounded-full bg-emerald-400/70 motion-reduce:animate-none" /> : null}
                    <span className={`relative h-2 w-2 rounded-full ${road > 0 ? "bg-emerald-400" : "bg-white/25"}`} />
                  </span>
                  {road > 0 ? "Live now" : "None moving"}
                </span>
              ),
            },
            {
              label: "Completed",
              icon: <CheckCircle2 className="h-3.5 w-3.5 text-emerald-300/80" aria-hidden />,
              value: done,
              visual: <FigureBar pct={rate} />,
              hint: `${rate}% of all trips`,
            },
            {
              label: "Waiting for a driver",
              icon: <UserPlus className={`h-3.5 w-3.5 ${wait > 0 ? "text-amber-300" : "text-emerald-300/80"}`} aria-hidden />,
              value: wait,
              warn: wait > 0,
              visual: wait > 0 ? (
                <button type="button" onClick={() => { setStatus("PENDING_ASSIGNMENT"); setPage(1); }}
                  className="cursor-pointer rounded border-0 bg-amber-400/15 px-1.5 py-0.5 text-[11px] font-semibold text-amber-200 [font-family:inherit] hover:bg-amber-400/25">
                  Show them
                </button>
              ) : (
                <span className="inline-flex items-center gap-1 text-[11px] text-emerald-300/80"><CheckCircle2 className="h-3 w-3" aria-hidden />All covered</span>
              ),
            },
          ];
        })()}
        loading={kpisLoading}
        onRefresh={() => { void loadKpis(); void load(); void loadHistogram(); }}
        activeHref="/admin/drivers/trips"
      />

      {/* Trip list */}
      <section className="drv-rise min-w-0 overflow-hidden rounded-lg border border-solid border-neutral-200 bg-white">
        {/* Toolbar */}
        <div className="flex flex-col gap-2.5 px-4 pb-1 pt-3.5 sm:flex-row sm:items-center">
          <div className="relative min-w-0 flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-neutral-400" aria-hidden />
            <input
              ref={searchRef}
              type="text"
              value={qInput}
              onChange={(e) => setQInput(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); setQ(qInput.trim()); setPage(1); } }}
              placeholder="Search trip code, driver or place"
              aria-label="Search trips"
              className="h-9 w-full rounded-md border border-solid border-neutral-200 bg-white pl-9 pr-9 text-[13px] text-neutral-900 outline-none [font-family:inherit] placeholder:text-neutral-400 focus:border-[#02665e] focus:ring-2 focus:ring-[#02665e]/15"
            />
            {qInput ? (
              <button type="button" onClick={() => { setQInput(""); setQ(""); setPage(1); }} aria-label="Clear search"
                className="absolute right-2 top-1/2 inline-flex h-6 w-6 -translate-y-1/2 cursor-pointer items-center justify-center rounded border-0 bg-transparent text-neutral-400 hover:text-neutral-700">
                <X className="h-3.5 w-3.5" />
              </button>
            ) : null}
          </div>

          <div className="inline-flex h-9 flex-shrink-0 items-center rounded-md border border-solid border-neutral-200 bg-neutral-50 p-0.5" role="group" aria-label="Driver assignment">
            {([
              { v: "all", l: "All" },
              { v: "assigned", l: "With a driver" },
              { v: "unassigned", l: "No driver" },
            ] as const).map((a) => {
              const on = assignment === a.v;
              return (
                <button key={a.v} type="button" aria-pressed={on} onClick={() => { setAssignment(a.v); setPage(1); }}
                  className={`h-full cursor-pointer rounded border-0 px-3 text-[12.5px] font-medium [font-family:inherit] transition-colors ${on ? "bg-white text-neutral-900 shadow-sm" : "bg-transparent text-neutral-500 hover:text-neutral-800"}`}>
                  {a.l}
                </button>
              );
            })}
          </div>

          <div className="relative flex-shrink-0">
            <div className="inline-flex h-9 items-center rounded-md border border-solid border-neutral-200 bg-white">
              <button type="button" onClick={() => setPickerOpen((v) => !v)}
                className={`inline-flex h-full cursor-pointer items-center gap-2 rounded-md border-0 bg-transparent px-3 text-[12.5px] font-medium [font-family:inherit] ${dateLabel ? "text-[#02665e]" : "text-neutral-600 hover:text-neutral-900"}`}>
                <Calendar className="h-4 w-4" aria-hidden />
                {dateLabel || "Any date"}
              </button>
              {dateLabel ? (
                <button type="button" onClick={() => { setDate(""); setPage(1); }} aria-label="Clear date"
                  className="mr-1 inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded border-0 bg-transparent text-neutral-400 hover:text-neutral-700">
                  <X className="h-3.5 w-3.5" />
                </button>
              ) : null}
            </div>
            {pickerOpen ? (
              <>
                <div className="fixed inset-0 z-40" onClick={() => setPickerOpen(false)} />
                <div className="fixed left-1/2 top-1/2 z-50 -translate-x-1/2 -translate-y-1/2">
                  <DatePicker selected={date || undefined} onSelectAction={(s) => { setDate(s as string | string[]); setPage(1); }} onCloseAction={() => setPickerOpen(false)} />
                </div>
              </>
            ) : null}
          </div>
        </div>

        {/* Status tabs */}
        <nav className="flex gap-5 overflow-x-auto border-0 border-b border-solid border-neutral-200 px-4" role="tablist" aria-label="Trip status">
          {statusTabs.map((t) => {
            const on = status === t.v;
            return (
              <button key={t.v || "all"} type="button" role="tab" aria-selected={on} onClick={() => { setStatus(t.v); setPage(1); }}
                className={`-mb-px inline-flex flex-shrink-0 cursor-pointer items-center gap-1.5 border-0 border-b-2 border-solid bg-transparent py-3 text-[13px] font-medium [font-family:inherit] transition-colors ${on ? "border-[#02665e] text-neutral-900" : "border-transparent text-neutral-500 hover:text-neutral-800"}`}>
                {t.l}
                {on && !loading ? <span className="text-[12px] tabular-nums text-[#02665e]">{total.toLocaleString()}</span> : null}
              </button>
            );
          })}
        </nav>

        {loading && list.length === 0 ? (
          <div className="space-y-px py-2">{[0, 1, 2, 3, 4].map((i) => <div key={i} className="mx-4 my-3 h-10 animate-pulse rounded bg-neutral-100" />)}</div>
        ) : list.length === 0 ? (
          <div className="flex flex-col items-center gap-2 px-6 py-14 text-center">
            <Truck className="h-7 w-7 text-neutral-300" aria-hidden />
            <p className="m-0 text-[13px] font-semibold text-neutral-700">No trips match</p>
            <p className="m-0 text-[12px] text-neutral-500">Try another status, date or search.</p>
          </div>
        ) : (
          <div className={loading ? "opacity-60 transition-opacity" : "transition-opacity"}>
            {/* Desktop table */}
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full min-w-[1280px] table-fixed border-collapse text-[13px] text-neutral-800">
                <colgroup>
                  <col className="w-[60px]" />
                  <col className="w-[168px]" />
                  <col className="w-[132px]" />
                  <col />
                  <col />
                  <col className="w-[176px]" />
                  <col className="w-[92px]" />
                  <col className="w-[128px]" />
                  <col className="w-[184px]" />
                  <col className="w-[164px]" />
                </colgroup>
                <thead>
                  <tr>
                    <th className={`${REG_TH} text-center leading-tight`} scope="col">S/N</th>
                    <SortableTh label="Pickup Time" k="createdAt" />
                    <th className={`${REG_TH} text-center`} scope="col">Trip Code</th>
                    <SortableTh label="From" k="pickup" />
                    <SortableTh label="To" k="dropoff" />
                    <SortableTh label="Driver" k="driver" />
                    <SortableTh label="Vehicle" k="vehicleType" />
                    <SortableTh label="Fare" k="amount" />
                    <SortableTh label="Status" k="status" />
                    <th className={`${REG_TH} text-center`} scope="col">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {sortedList.map((trip, idx) => {
                    const st = tripStatus(trip.status, Boolean(trip.driver));
                    const iso = trip.scheduledAt || trip.createdAt;
                    const d = new Date(iso);
                    const ok = Number.isFinite(d.getTime());
                    const diff = ok ? d.getTime() - Date.now() : 0;
                    const open = isOpenTrip(trip);
                    const late = ok && open && diff < 0 && !trip.driver;
                    const from = placeParts(trip.pickup);
                    const to = placeParts(trip.dropoff);
                    const pay = String(trip.paymentStatus ?? "").toUpperCase();
                    const paid = pay === "PAID";
                    const escInfo = getEscalation(trip);
                    const esc = escInfo.isTakeover || escInfo.overdue || escInfo.warnWindow;
                    return (
                      <tr key={trip.id} {...rowOpen(trip)}
                        className={`group cursor-pointer transition-colors hover:bg-[#02665e]/[0.05] ${late ? "bg-amber-50/50" : idx % 2 ? "bg-neutral-50/70" : "bg-white"}`}>
                        <td className={`${REG_TD} text-center tabular-nums text-neutral-500`}>{((page - 1) * pageSize + idx + 1).toLocaleString()}</td>
                        <td className={`${REG_TD} whitespace-nowrap text-center`} title={ok ? `${eatDate(iso)}, ${eatTime(iso)} EAT` : undefined}>
                          {ok ? (
                            <span className="inline-flex items-baseline gap-1.5">
                              <span className="tabular-nums text-neutral-900">{d.toLocaleDateString("en-GB", { day: "2-digit", month: "short", timeZone: "Africa/Dar_es_Salaam" })}, {eatTime(iso)}</span>
                              {open || diff < 0 ? <span className={`text-[11px] font-medium ${late ? "text-amber-700" : diff >= 0 ? "text-emerald-700" : "text-neutral-400"}`}>{shortRel(diff)}</span> : null}
                            </span>
                          ) : <span className="text-neutral-400">Not set</span>}
                        </td>
                        <td className={`${REG_TD} truncate text-center font-mono text-[12px] text-neutral-600`} title={trip.tripCode}>{trip.tripCode ? trip.tripCode.split("-").slice(0, 2).join("-") : "-"}</td>
                        <td className={REG_TD} title={placeName(trip.pickup)}>
                          <span className="flex min-w-0 items-center gap-2">
                            <span className="h-2 w-2 flex-shrink-0 rounded-full bg-emerald-500" aria-hidden />
                            <span className="truncate text-neutral-900">{from.place || "Not recorded"}{from.area ? <span className="text-neutral-400">, {from.area}</span> : null}</span>
                          </span>
                        </td>
                        <td className={REG_TD} title={placeName(trip.dropoff)}>
                          <span className="flex min-w-0 items-center gap-2">
                            <span className="h-2 w-2 flex-shrink-0 rounded-[2px] bg-orange-500" aria-hidden />
                            <span className="truncate text-neutral-900">{to.place || "Not recorded"}{to.area ? <span className="text-neutral-400">, {to.area}</span> : null}</span>
                          </span>
                        </td>
                        <td className={REG_TD}>
                          {trip.driver ? (
                            <span className="flex min-w-0 items-center gap-2">
                              <span className="inline-flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-full bg-[#02665e]/10 text-[10px] font-semibold text-[#02665e]" aria-hidden>{initials(trip.driver.name)}</span>
                              <Link href={recordHref("driver", trip.driver.id)} title={trip.driver.phone ? `${titleCase(trip.driver.name)}, ${trip.driver.phone}` : titleCase(trip.driver.name)}
                                className="truncate text-neutral-900 no-underline hover:text-[#02665e] hover:underline">{titleCase(trip.driver.name)}</Link>
                            </span>
                          ) : open ? (
                            <span className="inline-flex items-center gap-1.5 text-[12.5px] font-medium text-amber-700">
                              <span className="h-1.5 w-1.5 rounded-full bg-amber-400" aria-hidden />Needs a driver
                            </span>
                          ) : <span className="text-neutral-400">None</span>}
                        </td>
                        <td className={`${REG_TD} truncate text-center text-neutral-700`}>{titleCase(vehicleLabel(trip.vehicleType)) || <span className="text-neutral-400">Not set</span>}</td>
                        <td className={`${REG_TD} whitespace-nowrap text-right`} title={paid ? "Paid" : pay ? titleCase(pay.replace(/_/g, " ")) : "Not paid"}>
                          <span className="inline-flex items-center justify-end gap-1.5">
                            <span className="font-semibold tabular-nums text-neutral-900">{Number(trip.amount || 0).toLocaleString()}</span>
                            {paid ? <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" aria-label="Paid" /> : <span className="h-2 w-2 rounded-full bg-amber-400" aria-label="Not paid" />}
                          </span>
                        </td>
                        <td className={REG_TD}>
                          <span className="flex min-w-0 items-center justify-center gap-2">
                            <span className={`inline-flex min-w-0 items-center gap-1.5 truncate text-[12.5px] font-semibold ${st.text}`}>
                              <span className={`h-1.5 w-1.5 flex-shrink-0 rounded-full ${st.dot}`} aria-hidden />
                              <span className="truncate">{st.label}</span>
                            </span>
                            {st.track ? <RowSteps status={trip.status} hasDriver={Boolean(trip.driver)} /> : null}
                            {esc ? (
                              <span title={escInfo.isTakeover ? "Admin takeover: 10+ minutes unassigned" : escInfo.overdue ? "Overdue: 10+ minutes unassigned" : "5+ minutes unassigned: get ready to assign"}
                                className={`inline-flex h-5 w-5 flex-shrink-0 items-center justify-center rounded ${escInfo.isTakeover || escInfo.overdue ? "bg-rose-50 text-rose-600" : "bg-amber-50 text-amber-600"}`}>
                                <AlertTriangle className="h-3 w-3" aria-hidden />
                              </span>
                            ) : null}
                          </span>
                        </td>
                        <td className={`${REG_TD} whitespace-nowrap text-center`}>
                          <span className="inline-flex items-center gap-0.5">
                            {!trip.driver && open ? (
                              <button type="button" onClick={() => openAssign(trip)} disabled={actionBusy}
                                className="inline-flex h-7 cursor-pointer items-center gap-1 rounded border-0 bg-[#02665e] px-2.5 text-[12px] font-semibold text-white [font-family:inherit] hover:bg-[#015049] disabled:opacity-50">
                                <UserPlus className="h-3.5 w-3.5" aria-hidden />Assign
                              </button>
                            ) : (
                              <button type="button" onClick={() => openDetails(trip)}
                                className="inline-flex h-7 cursor-pointer items-center gap-1 rounded border-0 bg-sky-500 px-2.5 text-[12px] font-semibold text-white [font-family:inherit] hover:bg-sky-600">
                                <Eye className="h-3.5 w-3.5" aria-hidden />Open
                              </button>
                            )}
                            <IconAction label="Driver payout receipt" onClick={() => openReceipt(trip)}><FileText className="h-3.5 w-3.5" /></IconAction>
                            {trip.driver && trip.status !== "IN_PROGRESS" && open ? (
                              <IconAction label="Unassign driver" tone="amber" disabled={actionBusy} onClick={() => openReasonModal("unassign", trip)}><UserMinus className="h-3.5 w-3.5" /></IconAction>
                            ) : null}
                            {open ? (
                              <IconAction label="Cancel trip" tone="rose" disabled={actionBusy} onClick={() => openReasonModal("cancel", trip)}><Ban className="h-3.5 w-3.5" /></IconAction>
                            ) : null}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile list */}
            <ul className="m-0 list-none divide-y divide-neutral-100 p-0 md:hidden">
              {sortedList.map((trip) => {
                const st = tripStatus(trip.status, Boolean(trip.driver));
                return (
                  <li key={trip.id} {...rowOpen(trip)} className="cursor-pointer space-y-2.5 px-4 py-3.5 text-[13px]">
                    <div className="flex items-start justify-between gap-3">
                      <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[12px] font-semibold ${st.bg} ${st.text}`}>
                        <span className={`h-1.5 w-1.5 rounded-full ${st.dot}`} aria-hidden />{st.label}
                      </span>
                      <span className="text-right">
                        <span className="block font-semibold tabular-nums text-neutral-900">TZS {Number(trip.amount || 0).toLocaleString()}</span>
                        {paidChip(trip)}
                      </span>
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                      {placeCell(trip.pickup, "pickup", true)}
                      {placeCell(trip.dropoff, "dropoff", true)}
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 text-[12px] text-neutral-500">
                      {trip.tripCode ? <span className="rounded bg-neutral-100 px-1.5 py-px font-mono text-[11px] text-neutral-600">{trip.tripCode}</span> : null}
                      {escalationChip(trip)}
                      <span>{eatDate(trip.createdAt ?? trip.scheduledAt)}, {eatTime(trip.createdAt ?? trip.scheduledAt)} EAT</span>
                      {trip.vehicleType ? <span>{vehicleLabel(trip.vehicleType)}</span> : null}
                    </div>
                    <div className="flex items-center justify-between gap-3">
                      {trip.driver ? (
                        <Link href={recordHref("driver", trip.driver.id)} className="min-w-0 truncate font-medium text-neutral-900 no-underline">{titleCase(trip.driver.name)}</Link>
                      ) : <span className="text-neutral-400">No driver yet</span>}
                      {actionButtons(trip)}
                    </div>
                  </li>
                );
              })}
            </ul>

            {pages > 1 ? (
              <div className="flex flex-col items-center justify-between gap-3 border-0 border-t border-solid border-neutral-200 px-4 py-3 sm:flex-row">
                <p className="m-0 text-[12.5px] text-neutral-500">
                  {((page - 1) * pageSize + 1).toLocaleString()} to {Math.min(page * pageSize, total).toLocaleString()} of {total.toLocaleString()} trips
                </p>
                <div className="flex gap-2">
                  {[
                    { l: "Previous", d: page === 1, go: () => setPage((p) => Math.max(1, p - 1)) },
                    { l: "Next", d: page === pages, go: () => setPage((p) => Math.min(pages, p + 1)) },
                  ].map((b) => (
                    <button key={b.l} type="button" onClick={b.go} disabled={b.d}
                      className="h-8 cursor-pointer rounded-md border border-solid border-neutral-200 bg-white px-3 text-[12.5px] font-medium text-neutral-700 [font-family:inherit] transition-colors hover:bg-neutral-50 disabled:cursor-not-allowed disabled:opacity-50">
                      {b.l}
                    </button>
                  ))}
                </div>
              </div>
            ) : null}
          </div>
        )}
      </section>

      {/* Trips over time */}
      <DriverPanel
        title="Trips over time"
        meta={histogramData && !histogramLoading ? `${histogramData.stats.reduce((n, s) => n + s.count, 0).toLocaleString()} trips` : undefined}
        action={
          <div className="inline-flex h-8 items-center rounded-md border border-solid border-neutral-200 bg-neutral-50 p-0.5" role="group" aria-label="Period">
            {[
              { label: "7 days", value: "7d" },
              { label: "30 days", value: "30d" },
              { label: "Month", value: "month" },
              { label: "Year", value: "year" },
            ].map((p) => {
              const on = histogramPeriod === p.value;
              return (
                <button key={p.value} type="button" aria-pressed={on} onClick={() => setHistogramPeriod(p.value)}
                  className={`h-full cursor-pointer rounded border-0 px-2.5 text-[12px] font-medium [font-family:inherit] transition-colors ${on ? "bg-white text-neutral-900 shadow-sm" : "bg-transparent text-neutral-500 hover:text-neutral-800"}`}>
                  {p.label}
                </button>
              );
            })}
          </div>
        }
      >
        <div className="px-4 pb-4 pt-3">
          {histogramLoading && !histogramData ? (
            <div className="flex h-56 items-end gap-2">
              {[40, 65, 30, 80, 55, 70, 45, 60, 35, 75].map((h, i) => <div key={i} className="flex-1 animate-pulse rounded-t bg-neutral-100" style={{ height: `${h}%` }} />)}
            </div>
          ) : histogramData && histogramData.stats.length > 0 ? (
            <div className={`h-56 w-full ${histogramLoading ? "opacity-60" : ""}`}>
              <Chart
                type="bar"
                data={histogramChartData}
                options={{
                  responsive: true,
                  maintainAspectRatio: false,
                  plugins: {
                    legend: { display: true, position: "top", align: "end", labels: { boxWidth: 8, boxHeight: 8, usePointStyle: true, font: { size: 11.5 }, color: "#525252" } },
                    tooltip: {
                      callbacks: {
                        label: (context: any) => {
                          const label = context.dataset.label || "";
                          const value = context.parsed.y || 0;
                          const amount = histogramData.stats[context.dataIndex]?.amount || 0;
                          return label === "All trips" ? `${label}: ${value} (TZS ${amount.toLocaleString()})` : `${label}: ${value}`;
                        },
                      },
                    },
                  },
                  scales: {
                    y: { beginAtZero: true, ticks: { precision: 0, font: { size: 11 }, color: "#737373" }, grid: { color: "rgba(0,0,0,0.05)" }, border: { display: false } },
                    x: { grid: { display: false }, ticks: { font: { size: 11 }, color: "#737373", maxRotation: 0, autoSkip: true, autoSkipPadding: 12 } },
                  },
                }}
              />
            </div>
          ) : (
            <p className="m-0 flex h-40 items-center justify-center text-[13px] text-neutral-500">No trips in this period.</p>
          )}
        </div>
      </DriverPanel>

      {/* Assign driver popup */}
      {assignMounted && (() => {
        const reasonOk = Boolean(assignReason.trim());
        const ready = Boolean(selectedDriver) && reasonOk && !actionBusy;
        const sel = selectedDriver;
        return (
          <div className={`drv fixed inset-0 z-[95] ${assignOpen ? "" : "pointer-events-none"}`} role="dialog" aria-modal="true" aria-label="Assign a driver">
            <div className={`absolute inset-0 bg-neutral-950/55 transition-opacity duration-200 ${assignOpen ? "opacity-100" : "opacity-0"}`} onClick={closeAssign} />
            <div className="pointer-events-none absolute inset-0 flex items-end justify-center sm:items-center sm:p-6">
              <div className={`pointer-events-auto flex w-full max-w-[920px] flex-col overflow-hidden rounded-t-xl bg-white shadow-2xl transition-all duration-200 ease-out sm:rounded-xl ${assignOpen ? "translate-y-0 opacity-100" : "translate-y-3 opacity-0"}`}
                style={{ maxHeight: "min(94svh, 880px)" }}>
                <header className="flex-shrink-0 bg-[#0b2420] px-5 pb-4 pt-4 text-white">
                  <div className="flex items-start gap-3">
                    <span className="inline-flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-lg bg-emerald-400/15 text-emerald-300" aria-hidden><UserPlus className="h-[18px] w-[18px]" /></span>
                    <div className="min-w-0 flex-1">
                      <p className="m-0 text-[12px] font-semibold text-emerald-300/90">Assign a driver</p>
                      <h2 className="m-0 mt-0.5 text-[18px] font-bold tracking-tight">Pick who drives this trip</h2>
                    </div>
                    <button type="button" onClick={closeAssign} aria-label="Close"
                      className="inline-flex h-8 w-8 flex-shrink-0 cursor-pointer items-center justify-center rounded-md border border-solid border-white/15 bg-transparent text-white/70 transition-colors hover:bg-white/10 hover:text-white">
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                  <ActionTripStrip trip={assignTrip} />
                </header>

                <div className="flex-shrink-0 border-0 border-b border-solid border-neutral-200 bg-white px-5 py-3">
                  <FlowSteps steps={[
                    { label: "Choose a driver", done: Boolean(sel) },
                    { label: "Give a reason", done: Boolean(sel) && reasonOk },
                    { label: "Assign", done: false },
                  ]} />
                </div>

                <div className="grid min-h-0 flex-1 overflow-y-auto bg-neutral-50 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] lg:overflow-hidden">
                  {/* Candidates */}
                  <section className="flex min-h-0 flex-col border-0 border-b border-solid border-neutral-200 bg-white lg:border-b-0 lg:border-r">
                    <div className="flex-shrink-0 px-4 pb-2 pt-3.5">
                      <div className="relative">
                        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-neutral-400" aria-hidden />
                        <input
                          value={driverQuery}
                          onChange={(e) => { setDriverQuery(e.target.value); if (assignError) setAssignError(null); }}
                          placeholder="Search by name, email or phone"
                          aria-label="Search drivers"
                          className="h-9 w-full rounded-md border border-solid border-neutral-200 bg-white pl-9 pr-9 text-[13px] text-neutral-900 outline-none [font-family:inherit] placeholder:text-neutral-400 focus:border-[#02665e] focus:ring-2 focus:ring-[#02665e]/15"
                        />
                        {driverLoading ? <Loader2 className="absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin text-neutral-400" /> : null}
                      </div>
                      <p className="m-0 mt-2 text-[11.5px] text-neutral-500">Only drivers who can take this trip are listed. Online drivers come first.</p>
                    </div>
                    <div className="min-h-[14rem] flex-1 overflow-y-auto px-2 pb-3 lg:max-h-[26rem]">
                      {driverResults.length === 0 && !driverLoading ? (
                        <div className="flex flex-col items-center gap-2 px-6 py-10 text-center">
                          <span className="inline-flex h-10 w-10 items-center justify-center rounded-full bg-neutral-100 text-neutral-400"><Search className="h-4 w-4" /></span>
                          <p className="m-0 text-[13px] font-semibold text-neutral-700">No eligible drivers</p>
                          <p className="m-0 text-[12px] text-neutral-500">{driverQuery ? "Try another name or phone." : "No driver in this area and vehicle class is free right now."}</p>
                        </div>
                      ) : (
                        <ul className="m-0 list-none space-y-1.5 p-0">
                          {driverResults.map((d) => {
                            const on = sel?.id === d.id;
                            const busy = (d.activeTrips ?? 0) > 0;
                            return (
                              <li key={d.id}>
                                <button type="button" onClick={() => { setSelectedDriver(d); if (assignError) setAssignError(null); }} aria-pressed={on}
                                  className={`flex w-full cursor-pointer items-center gap-3 rounded-lg border border-solid px-3 py-2.5 text-left [font-family:inherit] transition-colors ${on ? "border-[#02665e] bg-[#02665e]/[0.05] ring-1 ring-[#02665e]" : "border-neutral-200 bg-white hover:border-neutral-300 hover:bg-neutral-50"}`}>
                                  <span className="relative flex-shrink-0">
                                    <span className={`inline-flex h-10 w-10 items-center justify-center rounded-full text-[12.5px] font-semibold ${on ? "bg-[#02665e] text-white" : "bg-[#02665e]/10 text-[#02665e]"}`}>{initials(d.name)}</span>
                                    <span className={`absolute bottom-0 right-0 h-3 w-3 rounded-full border-2 border-solid border-white ${d.online ? "bg-emerald-500" : "bg-neutral-300"}`} title={d.online ? "Online" : "Offline"} />
                                  </span>
                                  <span className="min-w-0 flex-1">
                                    <span className="flex items-center gap-1.5">
                                      <span className="truncate text-[13.5px] font-semibold text-neutral-900">{titleCase(d.name)}</span>
                                      {d.vip ? <span className="rounded bg-amber-100 px-1.5 text-[10.5px] font-bold text-amber-800">VIP</span> : null}
                                    </span>
                                    <span className="mt-0.5 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11.5px] text-neutral-500">
                                      {d.area ? <span className="inline-flex items-center gap-1"><MapPin className="h-3 w-3" aria-hidden />{titleCase(String(d.area))}</span> : null}
                                      {d.vehicleType ? <span className="inline-flex items-center gap-1"><Car className="h-3 w-3" aria-hidden />{titleCase(vehicleLabel(d.vehicleType))}</span> : null}
                                      {!d.area && !d.vehicleType && d.phone ? <span>{d.phone}</span> : null}
                                    </span>
                                  </span>
                                  <span className="flex flex-shrink-0 flex-col items-end gap-1 text-[11.5px]">
                                    <span className="inline-flex items-center gap-2 tabular-nums text-neutral-700">
                                      <span title="Trips completed"><strong className="font-semibold">{d.completedTrips ?? 0}</strong> <span className="text-neutral-400">trips</span></span>
                                      <span className="inline-flex items-center gap-0.5" title="Average rating">
                                        <Star className={`h-3 w-3 ${d.rating != null ? "fill-amber-400 text-amber-400" : "text-neutral-300"}`} aria-hidden />
                                        {d.rating != null ? d.rating.toFixed(1) : <span className="text-neutral-400">New</span>}
                                      </span>
                                    </span>
                                    {busy ? <span className="rounded bg-amber-50 px-1.5 font-medium text-amber-700">On {d.activeTrips} trip{d.activeTrips === 1 ? "" : "s"}</span>
                                      : <span className={`font-medium ${d.online ? "text-emerald-700" : "text-neutral-400"}`}>{d.online ? "Free now" : "Offline"}</span>}
                                  </span>
                                </button>
                              </li>
                            );
                          })}
                        </ul>
                      )}
                    </div>
                  </section>

                  {/* Choice + reason */}
                  <section className="flex min-h-0 flex-col gap-3 overflow-y-auto p-4">
                    <div className={`rounded-lg border border-solid px-3.5 py-3 ${sel ? "border-[#02665e]/30 bg-white" : "border-dashed border-neutral-300 bg-white"}`}>
                      <p className="m-0 text-[11.5px] font-medium text-neutral-500">Driver for this trip</p>
                      {sel ? (
                        <div className="mt-1.5 flex items-center gap-3">
                          <span className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-[#02665e] text-[12px] font-semibold text-white">{initials(sel.name)}</span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-[14px] font-semibold text-neutral-900">{titleCase(sel.name)}</span>
                            <span className="block truncate text-[12px] text-neutral-500">{sel.phone || sel.email}</span>
                          </span>
                          <button type="button" onClick={() => setSelectedDriver(null)} className="cursor-pointer border-0 bg-transparent p-0 text-[12px] font-medium text-neutral-500 underline [font-family:inherit] hover:text-neutral-800">Change</button>
                        </div>
                      ) : <p className="m-0 mt-1 text-[13px] text-neutral-500">Pick a driver from the list.</p>}
                      {sel && (sel.activeTrips ?? 0) > 0 ? (
                        <p className="m-0 mt-2 flex items-center gap-1.5 rounded-md bg-amber-50 px-2.5 py-1.5 text-[12px] text-amber-800">
                          <AlertTriangle className="h-3.5 w-3.5 flex-shrink-0" aria-hidden />Already on {sel.activeTrips} active trip{sel.activeTrips === 1 ? "" : "s"}. Check the timing before you assign.
                        </p>
                      ) : null}
                    </div>

                    <div>
                      <div className="flex items-center justify-between">
                        <p className="m-0 text-[12.5px] font-semibold text-neutral-800">Why this driver?</p>
                        {assignReason ? (
                          <button type="button" disabled={actionBusy} onClick={() => { setAssignReason(""); setAssignSelectedPick(null); if (assignError) setAssignError(null); window.setTimeout(() => assignReasonRef.current?.focus(), 0); }}
                            className="cursor-pointer border-0 bg-transparent p-0 text-[12px] font-medium text-neutral-500 [font-family:inherit] hover:text-neutral-800">Clear</button>
                        ) : null}
                      </div>
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {assignQuickPicks.map((pick) => {
                          const on = assignSelectedPick === pick;
                          return (
                            <button key={pick} type="button" onClick={() => applyAssignPick(pick)} disabled={actionBusy} aria-pressed={on}
                              className={`inline-flex h-8 cursor-pointer items-center gap-1 rounded-full border border-solid px-3 text-[12.5px] font-medium [font-family:inherit] transition-colors disabled:opacity-50 ${on ? "border-[#02665e] bg-[#02665e] text-white" : "border-neutral-200 bg-white text-neutral-700 hover:border-neutral-300"}`}>
                              {on ? <Check className="h-3 w-3" strokeWidth={3} aria-hidden /> : null}{pick}
                            </button>
                          );
                        })}
                      </div>
                      <textarea
                        ref={assignReasonRef}
                        value={assignReason}
                        onChange={(e) => { setAssignReason(e.target.value); if (assignSelectedPick) setAssignSelectedPick(null); if (assignError) setAssignError(null); }}
                        placeholder="Add a short note for the trip history"
                        rows={4}
                        className={`mt-2.5 block w-full resize-none rounded-md border border-solid bg-white px-3 py-2.5 text-[13px] leading-5 text-neutral-900 outline-none [font-family:inherit] placeholder:text-neutral-400 focus:border-[#02665e] focus:ring-2 focus:ring-[#02665e]/15 ${assignError ? "border-rose-300" : "border-neutral-200"}`}
                      />
                      {assignError ? <p className="m-0 mt-1.5 text-[12px] font-medium text-rose-600">{assignError}</p> : null}
                    </div>
                  </section>
                </div>

                <footer className="flex flex-shrink-0 flex-wrap items-center gap-3 border-0 border-t border-solid border-neutral-200 bg-white px-4 py-3 pb-[calc(env(safe-area-inset-bottom)+0.75rem)] sm:pb-3">
                  <p className="m-0 min-w-0 flex-1 text-[12.5px] text-neutral-500">
                    {!sel ? "Choose a driver to continue." : !reasonOk ? "Add a reason to continue." : <>Ready to give this trip to <strong className="font-semibold text-neutral-900">{titleCase(sel.name)}</strong>.</>}
                  </p>
                  <button type="button" onClick={closeAssign}
                    className="inline-flex h-9 cursor-pointer items-center rounded-md border border-solid border-neutral-200 bg-white px-3.5 text-[13px] font-medium text-neutral-700 [font-family:inherit] transition-colors hover:bg-neutral-50">
                    Back
                  </button>
                  <button type="button" onClick={submitAssign} disabled={!ready}
                    className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-md border-0 bg-[#02665e] px-4 text-[13px] font-semibold text-white [font-family:inherit] transition-colors hover:bg-[#015049] disabled:cursor-not-allowed disabled:opacity-40">
                    {actionBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <UserPlus className="h-4 w-4" />}
                    {actionBusy ? "Assigning" : "Assign driver"}
                  </button>
                </footer>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Trip details popup */}
      {detailsMounted && (() => {
        const dt = detailsData?.trip ?? null;
        const audits = detailsData?.assignmentAudits ?? [];
        const f = dt ? tripFacts(dt, audits) : null;
        const st = dt ? tripStatus(dt.status, Boolean(dt.driver)) : null;
        const from = dt ? placeParts(dt.pickup) : { place: "", area: "" };
        const to = dt ? placeParts(dt.dropoff) : { place: "", area: "" };
        const open = dt ? dt.status !== "CANCELED" && dt.status !== "COMPLETED" : false;
        const asRow = (): TripRow | null => dt ? {
          id: dt.id, tripCode: dt.tripCode, driver: dt.driver, pickup: dt.pickup, dropoff: dt.dropoff,
          scheduledAt: dt.scheduledAt, amount: dt.amount, status: dt.status, createdAt: dt.createdAt || "",
        } : null;
        const pay = String(dt?.paymentStatus ?? "").toUpperCase();
        const payLabel = !pay || pay === "PENDING" || pay === "UNPAID" ? "Not paid yet" : titleCase(pay.replace(/_/g, " "));
        const payTone = pay === "PAID" ? "text-emerald-700" : pay.includes("REFUND") ? "text-sky-700" : pay === "FAILED" ? "text-rose-600" : "text-amber-700";
        const showRef = dt?.paymentRef && !/^BOOKING:\d+$/i.test(dt.paymentRef);
        const when = (iso: string | null | undefined) => iso ? `${eatDate(iso)}, ${eatTime(iso)} EAT` : "";

        return (
          <div className={`drv fixed inset-0 z-[90] ${detailsOpen ? "" : "pointer-events-none"}`} role="dialog" aria-modal="true" aria-label="Trip details">
            <div className={`absolute inset-0 bg-neutral-950/55 transition-opacity duration-200 ${detailsOpen ? "opacity-100" : "opacity-0"}`} onClick={closeDetails} />
            <div className="pointer-events-none absolute inset-0 flex items-end justify-center sm:items-center sm:p-6">
              <div
                className={`pointer-events-auto flex w-full max-w-[900px] flex-col overflow-hidden rounded-t-xl bg-white shadow-2xl transition-all duration-200 ease-out sm:rounded-xl ${detailsOpen ? "translate-y-0 opacity-100" : "translate-y-3 opacity-0"}`}
                style={{ maxHeight: "min(94svh, 900px)" }}
              >
                {/* Header with the journey */}
                <header className="flex-shrink-0 bg-[#0b2420] text-white">
                  <div className="flex items-start gap-3 px-5 pb-3 pt-4">
                    <div className="min-w-0 flex-1">
                      <p className="m-0 text-[12px] font-semibold text-emerald-300/90">Trip</p>
                      <h2 className="m-0 mt-1 truncate text-[19px] font-bold tracking-tight">
                        {dt ? <>{from.place || "Pickup"} <span className="font-normal text-white/40">to</span> {to.place || "Drop-off"}</> : "Loading trip"}
                      </h2>
                      {dt && st ? (
                        <p className="m-0 mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12.5px] text-white/60">
                          <span className="inline-flex items-center gap-1.5 font-medium text-white">
                            <span className={`h-1.5 w-1.5 rounded-full ${st.dot}`} aria-hidden />{st.label}
                          </span>
                          {dt.createdAt ? <span>Requested {when(dt.createdAt)}</span> : null}
                          {dt.tripCode ? <span className="max-w-[240px] truncate font-mono text-[11.5px] text-white/45" title={dt.tripCode}>{dt.tripCode}</span> : null}
                        </p>
                      ) : null}
                    </div>
                    {dt ? (
                      <div className="hidden flex-shrink-0 text-right sm:block">
                        <p className="m-0 text-[11.5px] text-white/50">Fare</p>
                        <p className="m-0 mt-0.5 text-[20px] font-semibold tabular-nums leading-none">{dt.currency || "TZS"} {Number(dt.amount || 0).toLocaleString()}</p>
                        <p className={`m-0 mt-1 text-[11.5px] font-medium ${pay === "PAID" ? "text-emerald-300" : "text-amber-300"}`}>{payLabel}</p>
                      </div>
                    ) : null}
                    <button type="button" onClick={refreshDetails} aria-label="Refresh" title="Refresh"
                      className="inline-flex h-8 w-8 flex-shrink-0 cursor-pointer items-center justify-center rounded-md border border-solid border-white/15 bg-transparent text-white/70 transition-colors hover:bg-white/10 hover:text-white">
                      <RotateCw className={`h-3.5 w-3.5 ${detailsLoading ? "animate-spin" : ""}`} />
                    </button>
                    <button type="button" onClick={closeDetails} aria-label="Close"
                      className="inline-flex h-8 w-8 flex-shrink-0 cursor-pointer items-center justify-center rounded-md border border-solid border-white/15 bg-transparent text-white/70 transition-colors hover:bg-white/10 hover:text-white">
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                  {dt && f ? (
                    <div className="border-0 border-t border-solid border-white/10 px-3 pb-3 pt-3">
                      <TripJourney t={dt} f={f} />
                    </div>
                  ) : <div className="h-2" />}
                </header>

                {/* Body */}
                <div className="min-h-0 flex-1 overflow-y-auto bg-neutral-50">
                  {detailsLoading && !dt ? (
                    <div className="space-y-3 p-5">{[0, 1, 2].map((i) => <div key={i} className="h-24 animate-pulse rounded-lg bg-neutral-100" />)}</div>
                  ) : !dt || !detailsData || !f ? (
                    <div className="flex flex-col items-center gap-2 px-6 py-14 text-center">
                      <AlertTriangle className="h-6 w-6 text-neutral-300" aria-hidden />
                      <p className="m-0 text-[13px] font-semibold text-neutral-700">The trip did not load</p>
                      <button type="button" onClick={refreshDetails} className="cursor-pointer border-0 bg-transparent p-0 text-[13px] font-semibold text-[#02665e] underline [font-family:inherit]">Try again</button>
                    </div>
                  ) : (
                    <div className="drv-grid space-y-3 p-4 sm:p-5">
                      {/* Route + health */}
                      <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_260px]">
                        <section className="drv-rise overflow-hidden rounded-lg border border-solid border-neutral-200 bg-white">
                          <RouteLine t={dt} f={f} from={from} to={to} />
                          <dl className="m-0 grid grid-cols-3 gap-px border-0 border-t border-solid border-neutral-200 bg-neutral-200">
                            <div className="bg-white px-4 py-2.5">
                              <dt className="text-[11.5px] text-neutral-500">Payment</dt>
                              <dd className={`m-0 mt-0.5 text-[13.5px] font-semibold ${payTone}`}>{payLabel}</dd>
                              {dt.paymentMethod ? <dd className="m-0 truncate text-[11.5px] text-neutral-500">{titleCase(String(dt.paymentMethod).replace(/_/g, " "))}</dd> : null}
                              {showRef ? <dd className="m-0 truncate font-mono text-[11px] text-neutral-400" title={dt.paymentRef ?? ""}>{dt.paymentRef}</dd> : null}
                            </div>
                            <div className="bg-white px-4 py-2.5">
                              <dt className="text-[11.5px] text-neutral-500">Vehicle</dt>
                              <dd className="m-0 mt-0.5 text-[13.5px] font-semibold text-neutral-900">{titleCase(vehicleLabel(dt.vehicleType)) || "Not set"}</dd>
                            </div>
                            <div className="bg-white px-4 py-2.5">
                              <dt className="text-[11.5px] text-neutral-500">Trip code</dt>
                              <dd className="m-0 mt-0.5 truncate font-mono text-[12px] text-neutral-700" title={dt.tripCode}>{dt.tripCode || "None"}</dd>
                            </div>
                          </dl>
                        </section>
                        <section className="drv-rise overflow-hidden rounded-lg border border-solid border-neutral-200 bg-white">
                          <TripHealth t={dt} f={f} />
                        </section>
                      </div>

                      {/* People */}
                      <section className="drv-rise grid gap-px overflow-hidden rounded-lg border border-solid border-neutral-200 bg-neutral-200 sm:grid-cols-2">
                        {[
                          { role: "Passenger", p: dt.user, href: null as string | null, empty: "Not recorded", emptyHint: "" },
                          { role: "Driver", p: dt.driver, href: dt.driver ? recordHref("driver", dt.driver.id) : null, empty: "No driver yet", emptyHint: open ? "Assign one so the trip can go ahead." : "No driver took this trip." },
                        ].map((x) => (
                          <div key={x.role} className="flex items-center gap-3 bg-white px-4 py-3.5">
                            <span className={`inline-flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-full text-[13px] font-semibold ${x.p ? "bg-[#02665e]/10 text-[#02665e]" : "border border-dashed border-amber-300 bg-amber-50 text-amber-600"}`} aria-hidden>
                              {x.p ? initials(x.p.name) : <UserPlus className="h-4 w-4" />}
                            </span>
                            <div className="min-w-0 flex-1">
                              <p className="m-0 text-[11.5px] font-medium text-neutral-500">{x.role}</p>
                              {x.p ? (
                                <>
                                  {x.href ? (
                                    <Link href={x.href} className="block truncate text-[14px] font-semibold text-neutral-900 no-underline hover:text-[#02665e]">{titleCase(x.p.name)}</Link>
                                  ) : <p className="m-0 truncate text-[14px] font-semibold text-neutral-900">{titleCase(x.p.name)}</p>}
                                  <p className="m-0 flex flex-wrap gap-x-3 text-[12px] text-neutral-500">
                                    {x.p.phone ? <a href={`tel:${x.p.phone}`} className="text-neutral-600 no-underline hover:text-[#02665e]">{x.p.phone}</a> : null}
                                    {x.p.email ? <a href={`mailto:${x.p.email}`} className="truncate text-neutral-500 no-underline hover:text-[#02665e]">{x.p.email}</a> : null}
                                  </p>
                                </>
                              ) : (
                                <>
                                  <p className="m-0 text-[14px] font-semibold text-amber-700">{x.empty}</p>
                                  {x.emptyHint ? <p className="m-0 text-[12px] text-neutral-500">{x.emptyHint}</p> : null}
                                </>
                              )}
                            </div>
                          </div>
                        ))}
                      </section>

                      {/* Payout + timeline */}
                      <div className="grid items-start gap-3 md:grid-cols-2">
                        {(() => {
                          const eligible = f.completed;
                          const payoutStatus = f.payout || (eligible ? "PENDING" : "");
                          const gross = Number(dt.amount ?? 0);
                          const pct = Number(dt.payout?.commissionPercent ?? 10);
                          const commission = dt.payout?.commissionAmount != null ? Number(dt.payout.commissionAmount) : round2((gross * pct) / 100);
                          const net = dt.payout?.netPaid != null ? Number(dt.payout.netPaid) : round2(gross - commission);
                          const canApprove = eligible && Boolean(dt.driver) && payoutStatus !== "PAID" && payoutStatus !== "APPROVED";
                          const busy = payoutBusy || commissionBusy || actionBusy;
                          const label = payoutStatus === "PAID" ? "Paid" : payoutStatus === "APPROVED" ? "Approved" : payoutStatus === "PENDING" ? "Waiting for approval" : payoutStatus ? titleCase(payoutStatus.replace(/_/g, " ")) : "After the trip";
                          const tone = payoutStatus === "PAID" ? "bg-emerald-50 text-emerald-700" : payoutStatus === "APPROVED" ? "bg-sky-50 text-sky-700" : payoutStatus === "PENDING" ? "bg-amber-50 text-amber-800" : "bg-neutral-100 text-neutral-600";
                          return (
                            <section className="drv-rise overflow-hidden rounded-lg border border-solid border-neutral-200 bg-white">
                              <header className="flex items-center gap-3 border-0 border-b border-solid border-neutral-100 px-4 py-2.5">
                                <h3 className="m-0 flex-1 text-[13.5px] font-semibold text-neutral-900">Driver payout</h3>
                                <span className={`rounded-full px-2 py-0.5 text-[11.5px] font-semibold ${tone}`}>{label}</span>
                              </header>
                              <PayoutSplit gross={gross} commission={commission} net={net} pct={pct} currency={dt.currency || "TZS"} />
                              <div className="flex flex-wrap items-center gap-3 border-0 border-t border-solid border-neutral-100 px-4 py-2.5 text-[12.5px]">
                                {payoutError ? <span className="text-rose-600">{payoutError}</span> : null}
                                {!eligible ? <span className="text-neutral-500">Can be approved once the trip is completed.</span> : null}
                                {payoutStatus === "APPROVED" && dt.payout?.id ? (
                                  <Link href={`/admin/disbursements?sourceType=DRIVER_TRIP&sourceId=${dt.payout.id}`} className="font-medium text-[#02665e] no-underline hover:underline">Send through disbursements</Link>
                                ) : null}
                                {canApprove ? (
                                  <button type="button" disabled={busy} onClick={() => void submitPayoutAction("approve", false)}
                                    className="ml-auto inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md border-0 bg-[#02665e] px-3 text-[12.5px] font-semibold text-white [font-family:inherit] transition-colors hover:bg-[#015049] disabled:opacity-50">
                                    {payoutBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />} Approve payout
                                  </button>
                                ) : null}
                              </div>
                            </section>
                          );
                        })()}

                        <section className="drv-rise overflow-hidden rounded-lg border border-solid border-neutral-200 bg-white">
                          <header className="flex items-center gap-3 border-0 border-b border-solid border-neutral-100 px-4 py-2.5">
                            <h3 className="m-0 flex-1 text-[13.5px] font-semibold text-neutral-900">Timeline</h3>
                            <span className="text-[12px] text-neutral-500">Oldest first</span>
                          </header>
                          <TripTimeline t={dt} audits={audits} />
                        </section>
                      </div>

                      {dt.notes ? (
                        <section className="rounded-lg border border-solid border-neutral-200 bg-white px-4 py-3">
                          <p className="m-0 text-[11.5px] font-medium text-neutral-500">Notes</p>
                          <p className="m-0 mt-1 whitespace-pre-line text-[13px] text-neutral-800">{dt.notes}</p>
                        </section>
                      ) : null}
                    </div>
                  )}
                </div>

                {/* Actions */}
                {dt && open ? (
                  <footer className="flex flex-shrink-0 flex-wrap items-center justify-end gap-2 border-0 border-t border-solid border-neutral-200 bg-white px-4 py-3 pb-[calc(env(safe-area-inset-bottom)+0.75rem)] sm:pb-3">
                    <button type="button" onClick={() => { const r = asRow(); if (r) openReasonModal("cancel", r); }}
                      className="mr-auto inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-md border border-solid border-neutral-200 bg-white px-3 text-[13px] font-medium text-rose-700 [font-family:inherit] transition-colors hover:border-rose-200 hover:bg-rose-50">
                      <Ban className="h-4 w-4" aria-hidden /> Cancel trip
                    </button>
                    {dt.driver && dt.status !== "IN_PROGRESS" ? (
                      <button type="button" onClick={() => { const r = asRow(); if (r) openReasonModal("unassign", r); }}
                        className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-md border border-solid border-neutral-200 bg-white px-3 text-[13px] font-medium text-neutral-700 [font-family:inherit] transition-colors hover:bg-neutral-50">
                        <UserMinus className="h-4 w-4" aria-hidden /> Remove driver
                      </button>
                    ) : null}
                    {!dt.driver ? (
                      <button type="button" onClick={() => { const r = asRow(); if (r) handoffDetailsToAssign({ ...r, driver: null }); }}
                        className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-md border-0 bg-[#02665e] px-3.5 text-[13px] font-semibold text-white [font-family:inherit] transition-colors hover:bg-[#015049]">
                        <UserPlus className="h-4 w-4" aria-hidden /> Assign a driver
                      </button>
                    ) : null}
                  </footer>
                ) : null}
              </div>
            </div>
          </div>
        );
      })()}

      {/* Remove driver / cancel trip popup */}
      {reasonMounted && (() => {
        const cancel = reasonKind === "cancel";
        const trimmed = reasonText.trim();
        const minLen = cancel ? 40 : 1;
        const enough = trimmed.length >= minLen;
        const canSubmit = !actionBusy && enough;
        const picked = Boolean(reasonSelectedPick) || trimmed.length > 0;
        const driverName = reasonTrip?.driver?.name ? titleCase(reasonTrip.driver.name) : "";
        const effects = cancel
          ? [
              "The trip closes and leaves the active lists. It cannot be reopened.",
              driverName ? `${driverName} is released from it.` : "No driver is attached, so nobody is released.",
              "Your reason is kept in the trip's history.",
            ]
          : [
              `${driverName || "The driver"} comes off this trip.`,
              "The trip goes back to waiting for a driver, so you can assign another one.",
              "Your reason is kept in the trip's history.",
            ];
        const accent = cancel
          ? { icon: "bg-rose-400/15 text-rose-300", kicker: "text-rose-300", chip: "border-rose-600 bg-rose-600 text-white", focus: "focus:border-rose-500 focus:ring-rose-500/15", btn: "bg-rose-600 hover:bg-rose-700", bar: "bg-rose-500" }
          : { icon: "bg-amber-400/15 text-amber-300", kicker: "text-amber-300", chip: "border-[#02665e] bg-[#02665e] text-white", focus: "focus:border-[#02665e] focus:ring-[#02665e]/15", btn: "bg-[#02665e] hover:bg-[#015049]", bar: "bg-[#02665e]" };
        return (
          <div className={`drv fixed inset-0 z-[95] ${reasonOpen ? "" : "pointer-events-none"}`} role="dialog" aria-modal="true" aria-label={cancel ? "Cancel trip" : "Remove driver"}>
            <div className={`absolute inset-0 bg-neutral-950/55 transition-opacity duration-200 ${reasonOpen ? "opacity-100" : "opacity-0"}`} onClick={closeReasonModal} />
            <div className="pointer-events-none absolute inset-0 flex items-end justify-center sm:items-center sm:p-6">
              <div className={`pointer-events-auto flex w-full max-w-[640px] flex-col overflow-hidden rounded-t-xl bg-white shadow-2xl transition-all duration-200 ease-out sm:rounded-xl ${reasonOpen ? "translate-y-0 opacity-100" : "translate-y-3 opacity-0"}`}
                style={{ maxHeight: "min(94svh, 820px)" }}>
                <header className="flex-shrink-0 bg-[#0b2420] px-5 pb-4 pt-4 text-white">
                  <div className="flex items-start gap-3">
                    <span className={`inline-flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-lg ${accent.icon}`} aria-hidden>
                      {cancel ? <Ban className="h-[18px] w-[18px]" /> : <UserMinus className="h-[18px] w-[18px]" />}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className={`m-0 text-[12px] font-semibold ${accent.kicker}`}>{cancel ? "Cancel trip" : "Remove driver"}</p>
                      <h2 className="m-0 mt-0.5 text-[18px] font-bold tracking-tight">
                        {cancel ? "Stop this trip for good" : driverName ? `Take ${driverName} off this trip` : "Take the driver off this trip"}
                      </h2>
                    </div>
                    <button type="button" onClick={closeReasonModal} aria-label="Close"
                      className="inline-flex h-8 w-8 flex-shrink-0 cursor-pointer items-center justify-center rounded-md border border-solid border-white/15 bg-transparent text-white/70 transition-colors hover:bg-white/10 hover:text-white">
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                  <ActionTripStrip trip={reasonTrip} />
                </header>

                <div className="flex-shrink-0 border-0 border-b border-solid border-neutral-200 bg-white px-5 py-3">
                  <FlowSteps tone={cancel ? "rose" : "brand"} steps={[
                    { label: "Pick a reason", done: picked },
                    { label: cancel ? "Explain it" : "Add details", done: picked && enough },
                    { label: "Confirm", done: false },
                  ]} />
                </div>

                <div className="min-h-0 flex-1 space-y-4 overflow-y-auto bg-neutral-50 p-4 sm:p-5">
                  {/* Impact */}
                  <section className={`rounded-lg border border-solid px-4 py-3 ${cancel ? "border-rose-200 bg-rose-50/60" : "border-amber-200 bg-amber-50/60"}`}>
                    <p className={`m-0 text-[12.5px] font-semibold ${cancel ? "text-rose-800" : "text-amber-900"}`}>What happens</p>
                    <ul className="m-0 mt-1.5 list-none space-y-1 p-0">
                      {effects.map((e) => (
                        <li key={e} className="flex items-start gap-2 text-[12.5px] text-neutral-700">
                          <span className={`mt-[7px] h-1.5 w-1.5 flex-shrink-0 rounded-full ${cancel ? "bg-rose-400" : "bg-amber-400"}`} aria-hidden />{e}
                        </li>
                      ))}
                    </ul>
                  </section>

                  {/* Reason */}
                  <section>
                    <div className="flex items-center justify-between">
                      <p className="m-0 text-[12.5px] font-semibold text-neutral-800">Reason</p>
                      {reasonText || reasonSelectedPick ? (
                        <button type="button" disabled={actionBusy}
                          onClick={() => { setReasonText(""); if (reasonError) setReasonError(null); setReasonSelectedPick(null); window.setTimeout(() => reasonTextareaRef.current?.focus(), 0); }}
                          className="cursor-pointer border-0 bg-transparent p-0 text-[12px] font-medium text-neutral-500 [font-family:inherit] hover:text-neutral-800">Clear</button>
                      ) : null}
                    </div>
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {reasonQuickPicks.map((pick) => {
                        const on = reasonSelectedPick === pick;
                        return (
                          <button key={pick} type="button" onClick={() => applyReasonPick(pick)} disabled={actionBusy} aria-pressed={on}
                            className={`inline-flex h-8 cursor-pointer items-center gap-1 rounded-full border border-solid px-3 text-[12.5px] font-medium [font-family:inherit] transition-colors disabled:opacity-50 ${on ? accent.chip : "border-neutral-200 bg-white text-neutral-700 hover:border-neutral-300"}`}>
                            {on ? <Check className="h-3 w-3" strokeWidth={3} aria-hidden /> : null}{pick}
                          </button>
                        );
                      })}
                    </div>
                    <textarea
                      ref={reasonTextareaRef}
                      value={reasonText}
                      onChange={(e) => { setReasonText(e.target.value); if (reasonSelectedPick) setReasonSelectedPick(null); if (reasonError) setReasonError(null); }}
                      placeholder={cancel ? "What happened, and what happens next for the passenger?" : "Why is this driver coming off the trip?"}
                      rows={4}
                      className={`mt-2.5 block w-full resize-none rounded-md border border-solid bg-white px-3 py-2.5 text-[13px] leading-5 text-neutral-900 outline-none [font-family:inherit] placeholder:text-neutral-400 focus:ring-2 ${accent.focus} ${reasonError ? "border-rose-300" : "border-neutral-200"}`}
                    />
                    {cancel ? (
                      <div className="mt-2 flex items-center gap-3">
                        <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-neutral-200" aria-hidden>
                          <span className={`block h-full rounded-full transition-[width] duration-300 ${enough ? "bg-emerald-500" : accent.bar}`} style={{ width: `${Math.min(100, (trimmed.length / minLen) * 100)}%` }} />
                        </span>
                        <span className={`text-[11.5px] tabular-nums ${enough ? "text-emerald-700" : "text-neutral-500"}`}>
                          {enough ? "Enough detail" : `${minLen - trimmed.length} more characters`}
                        </span>
                      </div>
                    ) : null}
                    {reasonError ? <p className="m-0 mt-1.5 text-[12px] font-medium text-rose-600">{reasonError}</p> : null}
                  </section>
                </div>

                <footer className="flex flex-shrink-0 flex-wrap items-center gap-3 border-0 border-t border-solid border-neutral-200 bg-white px-4 py-3 pb-[calc(env(safe-area-inset-bottom)+0.75rem)] sm:pb-3">
                  <p className="m-0 min-w-0 flex-1 text-[12.5px] text-neutral-500">
                    {!picked ? "Pick or write a reason to continue." : !enough ? "A little more detail is needed." : cancel ? "This cannot be undone." : "Ready."}
                  </p>
                  <button type="button" onClick={closeReasonModal}
                    className="inline-flex h-9 cursor-pointer items-center rounded-md border border-solid border-neutral-200 bg-white px-3.5 text-[13px] font-medium text-neutral-700 [font-family:inherit] transition-colors hover:bg-neutral-50">
                    {cancel ? "Keep the trip" : "Back"}
                  </button>
                  <button type="button" onClick={submitReasonModal} disabled={!canSubmit}
                    className={`inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-md border-0 px-4 text-[13px] font-semibold text-white [font-family:inherit] transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${accent.btn}`}>
                    {actionBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : cancel ? <Ban className="h-4 w-4" /> : <UserMinus className="h-4 w-4" />}
                    {cancel ? "Cancel trip" : "Remove driver"}
                  </button>
                </footer>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Driver payout receipt popup */}
      {receiptOpen ? (() => {
        const t = receiptData?.trip ?? null;
        const f = t ? payoutFacts(t) : null;
        const toneText = f?.tone === "good" ? "text-emerald-300" : f?.tone === "info" ? "text-sky-300" : f?.tone === "warn" ? "text-amber-300" : "text-white/60";
        const share = f && f.net != null && f.gross > 0 ? Math.max(0, Math.min(100, Math.round((f.net / f.gross) * 100))) : null;
        const from = t ? placeParts(t.pickup) : { place: "", area: "" };
        const to = t ? placeParts(t.dropoff) : { place: "", area: "" };
        const money = (n: number | null) => (n == null ? "Not set" : `${f?.currency ?? "TZS"} ${Math.round(n).toLocaleString()}`);
        return (
          <div className="drv fixed inset-0 z-[70]" role="dialog" aria-modal="true" aria-label="Driver payout receipt">
            <div className="absolute inset-0 bg-neutral-950/55" onClick={() => setReceiptOpen(false)} />
            <div className="pointer-events-none absolute inset-0 flex items-end justify-center sm:items-center sm:p-6">
              <div className="drv-rise pointer-events-auto flex w-full max-w-[640px] flex-col overflow-hidden rounded-t-xl bg-white shadow-2xl sm:rounded-xl" style={{ maxHeight: "min(94svh, 880px)" }}>
                <header className="flex-shrink-0 bg-[#0b2420] px-5 pb-4 pt-4 text-white">
                  <div className="flex items-start gap-3">
                    <span className="inline-flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-lg bg-emerald-400/15 text-emerald-300" aria-hidden><FileText className="h-[18px] w-[18px]" /></span>
                    <div className="min-w-0 flex-1">
                      <p className="m-0 text-[12px] font-semibold text-emerald-300">{f?.paid ? "Driver payout receipt" : "Driver payout advice"}</p>
                      <h2 className="m-0 mt-0.5 truncate text-[18px] font-bold tracking-tight">{t ? (t.driver?.name ? titleCase(t.driver.name) : "No driver") : "Loading payout"}</h2>
                      {t ? (
                        <p className="m-0 mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[12px] text-white/55">
                          <span className={`inline-flex items-center gap-1.5 font-semibold ${toneText}`}><span className="h-1.5 w-1.5 rounded-full bg-current" aria-hidden />{f?.stageLabel}</span>
                          <span className="max-w-[220px] truncate font-mono text-[11.5px] text-white/45" title={t.tripCode}>{t.tripCode}</span>
                        </p>
                      ) : null}
                    </div>
                    <button type="button" onClick={() => setReceiptOpen(false)} aria-label="Close"
                      className="inline-flex h-8 w-8 flex-shrink-0 cursor-pointer items-center justify-center rounded-md border border-solid border-white/15 bg-transparent text-white/70 hover:bg-white/10 hover:text-white"><X className="h-4 w-4" /></button>
                  </div>

                  {f ? (
                    <ol className="m-0 mt-4 grid list-none grid-cols-4 gap-1.5 p-0" aria-label="Payout progress">
                      {f.steps.map((s, i) => {
                        const current = !s.done && (i === 0 || f.steps[i - 1].done);
                        return (
                          <li key={s.label} className="min-w-0">
                            <span className={`block h-1 rounded-full ${s.done ? "bg-emerald-400" : current ? "bg-amber-300/80" : "bg-white/12"}`} aria-hidden />
                            <span className={`mt-1.5 flex items-center gap-1 text-[11.5px] font-medium ${s.done ? "text-white/85" : current ? "text-amber-200" : "text-white/35"}`}>
                              {s.done ? <Check className="h-3 w-3 flex-shrink-0 text-emerald-300" strokeWidth={3} aria-hidden /> : null}<span className="truncate">{s.label}</span>
                            </span>
                            <span className="block truncate text-[10.5px] text-white/40">{s.done && s.at ? `${eatDate(s.at)}, ${eatTime(s.at)}` : current ? "Next" : ""}</span>
                          </li>
                        );
                      })}
                    </ol>
                  ) : null}
                </header>

                <div className="min-h-0 flex-1 space-y-3 overflow-y-auto bg-neutral-50 p-4 sm:p-5">
                  {receiptLoading ? (
                    <div className="space-y-3">{[0, 1, 2].map((i) => <div key={i} className="h-20 animate-pulse rounded-lg bg-neutral-100" />)}</div>
                  ) : !t || !f ? (
                    <div className="flex flex-col items-center gap-2 px-6 py-12 text-center">
                      <AlertTriangle className="h-6 w-6 text-neutral-300" aria-hidden />
                      <p className="m-0 text-[13px] font-semibold text-neutral-700">The payout did not load</p>
                      <p className="m-0 text-[12px] text-neutral-500">Close this and open the receipt again.</p>
                    </div>
                  ) : (
                    <>
                      {/* Amount */}
                      <section className="rounded-lg border border-solid border-neutral-200 bg-white px-4 py-4">
                        <div className="flex items-end justify-between gap-3">
                          <div>
                            <p className="m-0 text-[12px] font-medium text-neutral-500">{f.paid ? "Paid to driver" : "Due to driver"}</p>
                            <p className="m-0 mt-1 text-[28px] font-bold leading-none tabular-nums tracking-tight text-neutral-950">{money(f.net)}</p>
                            <p className="m-0 mt-1.5 text-[12px] text-neutral-500">
                              {f.paid ? `Sent ${t.payout?.paidAt ? `${eatDate(t.payout.paidAt)}, ${eatTime(t.payout.paidAt)} EAT` : ""}` : f.net == null ? "The commission is set when the payout is raised." : "Not paid yet. This is an advice, not a receipt."}
                            </p>
                          </div>
                          {f.paid ? (
                            <span className="inline-flex -rotate-3 items-center gap-1 rounded border-2 border-solid border-emerald-600 px-2.5 py-1 text-[12px] font-extrabold text-emerald-700"><CheckCircle2 className="h-3.5 w-3.5" aria-hidden />PAID</span>
                          ) : null}
                        </div>
                        {share != null ? (
                          <div className="mt-4">
                            <div className="flex h-2.5 overflow-hidden rounded-full bg-neutral-100" role="img" aria-label={`Driver keeps ${share} percent of the fare`}>
                              <span className="drv-seg h-full bg-[#02665e]" style={{ width: `${share}%` }} />
                              <span className="h-full bg-neutral-300" style={{ width: `${100 - share}%` }} />
                            </div>
                            <div className="mt-1.5 flex justify-between text-[11.5px] text-neutral-500">
                              <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-[2px] bg-[#02665e]" aria-hidden />Driver {share}%</span>
                              <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-[2px] bg-neutral-300" aria-hidden />NoLSAF {100 - share}%</span>
                            </div>
                          </div>
                        ) : null}
                      </section>

                      {/* Breakdown */}
                      <section className="overflow-hidden rounded-lg border border-solid border-neutral-200 bg-white">
                        <p className="m-0 border-0 border-b border-solid border-neutral-100 px-4 py-2.5 text-[13px] font-semibold text-neutral-900">Breakdown</p>
                        <dl className="m-0 text-[13px]">
                          <div className="flex items-center justify-between gap-3 px-4 py-2.5">
                            <dt className="text-neutral-600">Trip fare <span className="text-[11.5px] text-neutral-400">({titleCase(String(t.paymentStatus ?? "").replace(/_/g, " ")) || "payment not recorded"})</span></dt>
                            <dd className="m-0 font-medium tabular-nums text-neutral-900">{money(f.gross)}</dd>
                          </div>
                          <div className="flex items-center justify-between gap-3 border-0 border-t border-solid border-neutral-100 px-4 py-2.5">
                            <dt className="text-neutral-600">NoLSAF commission{f.pct != null ? ` (${f.pct}%)` : ""}</dt>
                            <dd className="m-0 font-medium tabular-nums text-rose-600">{f.commission != null ? `- ${money(f.commission)}` : "Not set"}</dd>
                          </div>
                          <div className="flex items-center justify-between gap-3 border-0 border-t-2 border-solid border-[#02665e] bg-[#02665e]/[0.04] px-4 py-3">
                            <dt className="font-semibold text-neutral-900">{f.paid ? "Paid to driver" : "Due to driver"}</dt>
                            <dd className="m-0 text-[15px] font-bold tabular-nums text-[#02665e]">{money(f.net)}</dd>
                          </div>
                        </dl>
                        {f.method || f.ref ? (
                          <div className="grid grid-cols-2 gap-3 border-0 border-t border-solid border-neutral-100 px-4 py-2.5 text-[12.5px]">
                            <div><p className="m-0 text-[11.5px] text-neutral-500">Method</p><p className="m-0 mt-0.5 font-medium text-neutral-900">{f.method || "Not recorded"}</p></div>
                            <div className="min-w-0"><p className="m-0 text-[11.5px] text-neutral-500">Payment reference</p><p className="m-0 mt-0.5 truncate font-mono text-[12px] text-neutral-900" title={f.ref ?? undefined}>{f.ref || "Not recorded"}</p></div>
                          </div>
                        ) : null}
                      </section>

                      {/* Driver and trip */}
                      <section className="grid gap-3 sm:grid-cols-2">
                        <div className="rounded-lg border border-solid border-neutral-200 bg-white px-4 py-3">
                          <p className="m-0 text-[11.5px] font-medium text-neutral-500">Driver</p>
                          {t.driver ? (
                            <div className="mt-2 flex items-center gap-2.5">
                              <span className="inline-flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-full bg-[#02665e] text-[12px] font-semibold text-white" aria-hidden>{initials(t.driver.name)}</span>
                              <div className="min-w-0">
                                <Link href={recordHref("driver", t.driver.id)} className="block truncate text-[13.5px] font-semibold text-neutral-900 no-underline hover:text-[#02665e]">{titleCase(t.driver.name)}</Link>
                                <p className="m-0 truncate text-[12px] text-neutral-500">{t.driver.phone || t.driver.email}</p>
                              </div>
                            </div>
                          ) : <p className="m-0 mt-1 text-[13px] text-neutral-500">No driver on this trip.</p>}
                        </div>
                        <div className="rounded-lg border border-solid border-neutral-200 bg-white px-4 py-3">
                          <p className="m-0 text-[11.5px] font-medium text-neutral-500">Trip, {eatDate(t.pickupTime || t.scheduledAt)}</p>
                          <p className="m-0 mt-2 flex min-w-0 items-center gap-2 text-[13px] text-neutral-900" title={placeName(t.pickup)}><span className="h-2 w-2 flex-shrink-0 rounded-full bg-emerald-500" aria-hidden /><span className="truncate">{from.place || "Pickup"}</span></p>
                          <span className="ml-[3px] block h-2.5 w-px bg-neutral-300" aria-hidden />
                          <p className="m-0 flex min-w-0 items-center gap-2 text-[13px] text-neutral-900" title={placeName(t.dropoff)}><span className="h-2 w-2 flex-shrink-0 rounded-[2px] bg-orange-500" aria-hidden /><span className="truncate">{to.place || "Drop-off"}</span></p>
                          {t.vehicleType ? <p className="m-0 mt-1.5 text-[11.5px] text-neutral-500">{titleCase(vehicleLabel(t.vehicleType))}</p> : null}
                        </div>
                      </section>
                      {receiptErr ? <p className="m-0 rounded-md border border-solid border-rose-200 bg-rose-50 px-3 py-2 text-[12.5px] font-medium text-rose-700">{receiptErr}</p> : null}
                    </>
                  )}
                </div>

                <footer className="flex flex-shrink-0 items-center gap-3 border-0 border-t border-solid border-neutral-200 bg-white px-4 py-3 pb-[calc(env(safe-area-inset-bottom)+0.75rem)] sm:pb-3">
                  <p className="m-0 min-w-0 flex-1 text-[12px] text-neutral-500">Prints on the sealed NoLSAF template with a verify code. Choose Save as PDF to keep a copy.</p>
                  <button type="button" onClick={() => setReceiptOpen(false)} className="inline-flex h-9 cursor-pointer items-center rounded-md border border-solid border-neutral-200 bg-white px-3.5 text-[13px] font-medium text-neutral-700 [font-family:inherit] hover:bg-neutral-50">Close</button>
                  <button type="button" onClick={printReceipt} disabled={receiptLoading || !t || receiptPrinting}
                    className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-md border-0 bg-[#02665e] px-4 text-[13px] font-semibold text-white [font-family:inherit] hover:bg-[#015049] disabled:cursor-not-allowed disabled:opacity-40">
                    {receiptPrinting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Printer className="h-4 w-4" />}{f?.paid ? "Print receipt" : "Print advice"}
                  </button>
                </footer>
              </div>
            </div>
          </div>
        );
      })() : null}

      {/* Commission Acknowledgement Modal */}
      {commissionMounted && commissionPayload && (
        <div className={`fixed inset-0 z-[60] ${commissionOpen ? "" : "pointer-events-none"}`}>
          <div
            className={`absolute inset-0 bg-black/50 transition-opacity duration-200 ${commissionOpen ? "opacity-100" : "opacity-0"}`}
            onClick={() => {
              if (commissionBusy) return;
              closeCommissionModal();
            }}
          />
          <div className="relative h-full w-full flex items-center justify-center p-3 sm:p-6">
            <div
              className={`relative w-full max-w-lg overflow-hidden rounded-2xl sm:rounded-3xl border border-white/30 shadow-2xl bg-gradient-to-b from-surface via-white to-brand-50 transition-all duration-200 ease-out ${
                commissionOpen ? "opacity-100 scale-100 translate-y-0" : "opacity-0 scale-[0.98] translate-y-2"
              }`}
              role="dialog"
              aria-modal="true"
              aria-label="Commission acknowledgement"
            >
              <div className="relative overflow-hidden border-b border-white/40">
                <div className="absolute inset-0 bg-gradient-to-r from-brand-700 via-brand-600 to-brand-500" />
                <div className="absolute inset-0 opacity-20 bg-[radial-gradient(circle_at_20%_20%,white,transparent_40%),radial-gradient(circle_at_80%_10%,white,transparent_35%),radial-gradient(circle_at_40%_90%,white,transparent_35%)]" />
                <div className="relative px-4 py-4 sm:px-6 sm:pt-6 sm:pb-5 flex items-start justify-between gap-3 text-white">
                  <div className="min-w-0 pr-2">
                    <div className="text-sm sm:text-lg font-semibold leading-snug break-words">Commission acknowledgement required</div>
                    <div className="mt-1 text-xs text-white/85 break-words">
                      {commissionPayload.message ||
                        "Before approving or paying this driver payout, you must acknowledge the NoLSAF commission deduction."}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      if (commissionBusy) return;
                      closeCommissionModal();
                    }}
                    className="h-9 w-9 sm:h-10 sm:w-10 shrink-0 rounded-xl bg-white/15 border border-white/25 text-white hover:bg-white/20 transition disabled:opacity-60"
                    aria-label="Close"
                    title={commissionBusy ? "Processing..." : "Close"}
                    disabled={commissionBusy}
                  >
                    <X className="h-4 w-4 mx-auto" />
                  </button>
                </div>
              </div>

              <div className="p-4 sm:p-6 space-y-4">
                <div className="rounded-2xl border border-gray-200/60 bg-white/80 p-4">
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <div className="text-[11px] font-medium tracking-wide uppercase text-gray-500">Gross</div>
                      <div className="text-sm font-semibold text-gray-900">
                        {commissionPayload.currency} {Number(commissionPayload.grossAmount || 0).toLocaleString()}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] font-medium tracking-wide uppercase text-gray-500">Commission</div>
                      <div className="text-sm font-semibold text-gray-900">
                        {Number(commissionPayload.commissionPercent || 0)}% ({commissionPayload.currency}{" "}
                        {Number(commissionPayload.commissionAmount || 0).toLocaleString()})
                      </div>
                    </div>
                    <div className="col-span-2">
                      <div className="text-[11px] font-medium tracking-wide uppercase text-gray-500">Net To Driver</div>
                      <div className="text-sm font-semibold text-gray-900">
                        {commissionPayload.currency} {Number(commissionPayload.netPaid || 0).toLocaleString()}
                      </div>
                    </div>
                  </div>
                </div>

                <label className="flex items-start gap-3 rounded-2xl border border-gray-200/60 bg-white/70 px-4 py-3">
                  <input
                    type="checkbox"
                    checked={commissionAck}
                    onChange={(e) => {
                      setCommissionAck(e.target.checked);
                      if (commissionError) setCommissionError(null);
                    }}
                    className="mt-0.5 h-4 w-4 rounded border-gray-300 text-brand-600 focus:ring-brand-500"
                    disabled={commissionBusy}
                  />
                  <div className="text-sm text-gray-800">
                    I acknowledge the NoLSAF commission deduction ({Number(commissionPayload.commissionPercent || 0)}%) before approving.
                  </div>
                </label>

                {commissionError ? <div className="text-xs text-red-600">{commissionError}</div> : null}
              </div>

              <div className="px-4 py-4 sm:px-6 sm:py-5 border-t border-gray-200/60 bg-white/60 backdrop-blur flex items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={() => {
                    if (commissionBusy) return;
                    closeCommissionModal();
                  }}
                  className="inline-flex items-center justify-center px-4 py-2 rounded-xl border border-gray-300/80 text-gray-700 bg-white/80 hover:bg-white transition disabled:opacity-50"
                  disabled={commissionBusy}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    if (!commissionAck) {
                      setCommissionError("Please acknowledge the commission deduction to continue.");
                      return;
                    }
                    setCommissionBusy(true);
                    setCommissionError(null);
                    try {
                      const r = await submitPayoutAction("approve", true);
                      if (r && (r as any).ok) {
                        closeCommissionModal();
                      } else if (r && (r as any).needsAck) {
                        // still requires ack (unexpected), keep modal open
                      } else {
                        setCommissionError("Failed to update payout.");
                      }
                    } finally {
                      setCommissionBusy(false);
                    }
                  }}
                  disabled={commissionBusy || !commissionAck}
                  className="inline-flex items-center justify-center px-4 py-2 rounded-xl border border-brand-600 text-white bg-brand-600 hover:bg-brand-700 transition disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {commissionBusy ? (
                    <span className="inline-flex items-center gap-2">
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Processing...
                    </span>
                  ) : (
                    "Approve payout"
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

