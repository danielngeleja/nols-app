"use client";

import { Fragment, Suspense, useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  AlertTriangle,
  BadgeCheck,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Layers,
  Loader2,
  PlusCircle,
  RefreshCw,
  Search,
  Send,
  ShieldAlert,
  ShieldCheck,
  UserCheck,
  Wallet,
  XCircle,
  Zap,
} from "lucide-react";
import apiClient from "@/lib/apiClient";
import { useAdminHref } from "@/lib/adminRecordRefs";

type PayoutAccountSummary = {
  id?: number;
  provider: string;
  accountNumber: string;
  accountName: string;
  userId?: number;
};

type PayoutAccountLookup = {
  id: number;
  type: string;
  provider: string;
  accountNumber: string;
  accountName: string;
  isVerified: boolean;
  verificationWarning: string | null;
  reused: boolean;
};

type DisbursementEvent = {
  id: number;
  eventType: string;
  status: string | null;
  message: string | null;
  pgReferenceId: string | null;
  fspReferenceId: string | null;
  operator: string | null;
  createdAt: string;
};

type Disbursement = {
  id: number;
  externalReferenceId: string;
  pgReferenceId: string | null;
  sourceType: string;
  sourceId: number;
  amount: number;
  currency: string;
  status: string;
  bankName: string;
  providerMessage: string | null;
  remarks: string | null;
  createdAt: string;
  approvedAt: string | null;
  submittedAt: string | null;
  paidAt: string | null;
  failedAt: string | null;
  batchId: number | null;
  securityReviewReason: string | null;
  /** AUTO when the system approved it under the automatic caps; null or MANUAL when a person did. */
  releaseLane?: "AUTO" | "MANUAL" | null;
  payoutAccount: PayoutAccountSummary;
  events?: DisbursementEvent[];
};

const SOURCE_TYPES = ["", "OWNER_INVOICE", "OWNER_WITHDRAWAL", "TOUR_BOOKING", "TOUR_ADVANCE", "DRIVER_TRIP", "SALES_PAYOUT", "TENANCY", "EVENT_HIRE"];
const PAGE_SIZES = [25, 50, 100];
const STALE_MINUTES = 30;

const fieldClass =
  "min-h-10 w-full min-w-0 rounded-xl border border-neutral-200 bg-white px-3 text-sm text-neutral-900 outline-none transition placeholder:text-neutral-400 hover:border-neutral-300 focus:border-emerald-400 focus:ring-2 focus:ring-emerald-100";
const actionClass =
  "inline-flex min-h-9 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border border-neutral-200 bg-white px-3 text-xs font-bold text-neutral-700 shadow-sm transition hover:border-emerald-200 hover:bg-emerald-50 hover:text-emerald-800 disabled:cursor-not-allowed disabled:opacity-40";

const EVENT_LABELS: Record<string, string> = {
  SUBMIT_RESPONSE: "Sent to AzamPay",
  STATUS_POLL: "Status check",
  CALLBACK: "AzamPay callback",
  AMOUNT_MISMATCH: "Amount mismatch",
  PROVIDER_CORRELATION_MISMATCH: "Reference mismatch",
};

type EventTone = "ok" | "bad" | "moving" | "review" | "neutral";

const EVENT_TONES: Record<EventTone, { dot: string; text: string }> = {
  ok: { dot: "bg-emerald-500", text: "text-emerald-700" },
  bad: { dot: "bg-rose-500", text: "text-rose-700" },
  moving: { dot: "bg-sky-500", text: "text-sky-700" },
  review: { dot: "bg-amber-500", text: "text-amber-700" },
  neutral: { dot: "bg-neutral-300", text: "text-neutral-500" },
};

/** Plain words for one provider or safety event, and how it went. */
function describeEvent(event: DisbursementEvent): { title: string; outcome: string | null; tone: EventTone } {
  const status = String(event.status ?? "").toLowerCase();
  if (event.eventType === "SECURITY_REVIEW") {
    return status === "cleared"
      ? { title: "Security hold cleared", outcome: null, tone: "ok" }
      : { title: "Security hold", outcome: null, tone: "review" };
  }
  const title = EVENT_LABELS[event.eventType] ?? readableStatus(event.eventType);
  if (event.eventType === "AMOUNT_MISMATCH" || event.eventType === "PROVIDER_CORRELATION_MISMATCH") {
    return { title, outcome: "held for review", tone: "review" };
  }
  if (["success", "paid", "completed"].includes(status)) return { title, outcome: "paid", tone: "ok" };
  if (["failure", "failed", "rejected"].includes(status)) return { title, outcome: "failed", tone: "bad" };
  if (["processing", "pending", "submitted", "accepted"].includes(status)) return { title, outcome: "in progress", tone: "moving" };
  return { title, outcome: status || null, tone: "neutral" };
}

/**
 * The payout's provider history as one timeline, newest first, with EAT
 * times and labelled references. A final answer that the ledger held back
 * (a correlation note on a payout still in flight) is marked so, which is
 * exactly what an admin needs to know when the status and the history
 * seem to disagree.
 */
function EventTimeline({ events, payout }: { events: DisbursementEvent[]; payout: Disbursement }) {
  const ordered = [...events].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  const held = ["SUBMITTED", "PROCESSING"].includes(payout.status) &&
    String(payout.securityReviewReason ?? "").startsWith("Provider event correlation failure");
  const heldId = held
    ? ordered.find((event) => ["success", "failure"].includes(String(event.status ?? "").toLowerCase()))?.id
    : undefined;
  return (
    <div className="rounded-xl border border-solid border-neutral-200 bg-white px-4 py-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="m-0 text-[10px] font-bold uppercase tracking-wide text-neutral-400">Provider history</p>
        <span className={`inline-flex rounded-full border border-solid px-2 py-0.5 text-[10px] font-bold ${statusClass(payout.status)}`}>
          Now: {readableStatus(payout.status)}
        </span>
      </div>
      <ol className="m-0 mt-3 list-none p-0">
        {ordered.map((event, index) => {
          const meta = describeEvent(event);
          const tone = EVENT_TONES[event.id === heldId ? "review" : meta.tone];
          const refs = [
            event.pgReferenceId ? ["AzamPay ref", event.pgReferenceId] : null,
            event.fspReferenceId ? ["Network ref", event.fspReferenceId] : null,
            event.operator ? ["Operator", readableProvider(event.operator)] : null,
          ].filter((ref): ref is string[] => !!ref);
          return (
            <li key={event.id} className="relative flex gap-3 pb-4 last:pb-0">
              {index < ordered.length - 1 && <span className="absolute left-[4px] top-3 h-full w-px bg-neutral-200" aria-hidden />}
              <span className={`relative mt-1 h-2.5 w-2.5 shrink-0 rounded-full ring-4 ring-white ${tone.dot}`} aria-hidden />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
                  <p className="m-0 text-xs font-semibold text-neutral-900">
                    {meta.title}
                    {meta.outcome && <span className={`font-semibold ${tone.text}`}> · {meta.outcome}</span>}
                    {event.id === heldId && <span className="font-semibold text-amber-700"> · held, not applied</span>}
                  </p>
                  <span className="whitespace-nowrap text-[11px] text-neutral-500">{eatDate(event.createdAt)}, {eatTime(event.createdAt)} EAT</span>
                </div>
                {event.message && <p className="m-0 mt-0.5 text-xs text-neutral-600">{event.message}</p>}
                {event.id === heldId && (
                  <p className="m-0 mt-0.5 text-[11px] text-amber-800">{payout.securityReviewReason}</p>
                )}
                {refs.length > 0 && (
                  <dl className="m-0 mt-1 flex flex-wrap gap-x-4 gap-y-0.5 text-[11px]">
                    {refs.map(([label, value]) => (
                      <div key={label} className="flex min-w-0 gap-1">
                        <dt className="text-neutral-400">{label}</dt>
                        <dd className="m-0 truncate font-mono text-neutral-600" title={value}>{value}</dd>
                      </div>
                    ))}
                  </dl>
                )}
              </div>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

/** Compact row button, matching the Tour commerce table. */
const rowActionClass =
  "inline-flex h-7 shrink-0 cursor-pointer items-center justify-center gap-1 whitespace-nowrap rounded-lg border border-solid border-neutral-200 bg-white px-2 text-[11px] font-semibold text-neutral-700 transition hover:bg-neutral-50 disabled:cursor-not-allowed disabled:opacity-40";

const EAT_ZONE = "Africa/Dar_es_Salaam";

function eatDate(value: string) {
  return new Date(value).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: EAT_ZONE });
}

function eatTime(value: string) {
  return new Date(value).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: EAT_ZONE });
}

function minutesSince(value: string) {
  const minutes = Math.max(0, Math.floor((Date.now() - new Date(value).getTime()) / 60_000));
  return minutes < 120 ? `${minutes}m` : `${Math.floor(minutes / 60)}h`;
}

function readableStatus(status: string) {
  const text = status.replace(/_/g, " ").toLowerCase();
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** Account names arrive in capitals from the wallet; show them as names. */
function tidyName(name: string) {
  return name.toLowerCase().replace(/\b([a-z])/g, (letter) => letter.toUpperCase());
}

function readableProvider(provider: string) {
  const known: Record<string, string> = {
    vodacom: "M-Pesa", mpesa: "M-Pesa", tigo: "Mixx by Yas", yas: "Mixx by Yas",
    airtel: "Airtel Money", halotel: "HaloPesa", halopesa: "HaloPesa", azampesa: "AzamPesa",
  };
  return known[provider.toLowerCase()] || provider;
}

function money(value: number, currency: string) {
  return `${currency === "TZS" ? "TSh" : currency} ${Number(value).toLocaleString("en-US", { maximumFractionDigits: 2 })}`;
}

function maskDestination(value: string) {
  const clean = String(value || "").trim();
  if (!clean) return "Not available";
  if (clean.includes("•") || clean.includes("*")) return clean;
  const visible = clean.slice(-4);
  return `${"•".repeat(Math.max(4, Math.min(8, clean.length - visible.length)))} ${visible}`;
}

function errorMessage(cause: any, fallback: string) {
  if (cause?.response?.data?.require2fa) {
    return "Finance OTP verification is required. Complete it in the verification panel, then retry.";
  }
  const data = cause?.response?.data;
  if (data?.retryClass) {
    return `${data.error || fallback} (retry guidance: ${retryGuidance(data.retryClass)})`;
  }
  return data?.error || fallback;
}

function retryGuidance(retryClass: string): string {
  switch (retryClass) {
    case "AUTH_RETRY":
      return "token refreshed, safe to retry";
    case "VALIDATION":
      return "fix the request data first, do not retry as-is";
    case "FRESHNESS":
      return "safe to retry, request will be rebuilt";
    case "RECONCILE_FIRST":
      return "do NOT retry, check status before doing anything else";
    default:
      return "unknown, check status before retrying";
  }
}

/** The queue's status filter, in the order a payout moves, with what each step means. */
const PIPELINE: Array<{ value: string; label: string; hint: string; dot: string; on: string; kind: "path" | "end" }> = [
  { value: "REQUESTED", label: "Requested", hint: "Waiting for review", dot: "bg-amber-400", on: "border-amber-600 bg-amber-600", kind: "path" },
  { value: "APPROVED", label: "Approved", hint: "Ready to batch", dot: "bg-sky-400", on: "border-sky-600 bg-sky-600", kind: "path" },
  { value: "BATCHED", label: "Batched", hint: "In a batch", dot: "bg-sky-400", on: "border-sky-600 bg-sky-600", kind: "path" },
  { value: "AUTHORIZED", label: "Authorized", hint: "Released to send", dot: "bg-sky-400", on: "border-sky-600 bg-sky-600", kind: "path" },
  { value: "SUBMITTED", label: "Submitted", hint: "Sent to provider", dot: "bg-indigo-400", on: "border-indigo-600 bg-indigo-600", kind: "path" },
  { value: "PROCESSING", label: "Processing", hint: "Provider settling", dot: "bg-indigo-400", on: "border-indigo-600 bg-indigo-600", kind: "path" },
  { value: "PAID", label: "Paid", hint: "Money arrived", dot: "bg-emerald-500", on: "border-emerald-700 bg-emerald-700", kind: "path" },
  { value: "FAILED", label: "Failed", hint: "Needs a retry", dot: "bg-red-500", on: "border-red-600 bg-red-600", kind: "end" },
  { value: "SECURITY_REVIEW", label: "Security review", hint: "Paused by checks", dot: "bg-red-500", on: "border-red-700 bg-red-700", kind: "end" },
];

function statusClass(status: string) {
  if (status === "PAID") return "border-emerald-100 bg-emerald-50 text-emerald-700";
  if (status === "FAILED" || status === "SECURITY_REVIEW") return "border-red-100 bg-red-50 text-red-700";
  if (status === "APPROVED" || status === "BATCHED" || status === "AUTHORIZED") return "border-sky-100 bg-sky-50 text-sky-700";
  return "border-amber-100 bg-amber-50 text-amber-700"; // REQUESTED, SUBMITTED, PROCESSING
}

type LaneFilter = "" | "AUTO" | "ADMIN";

/**
 * Which lane a payout travels. Automatic: the owner confirmed by one-time code
 * and the payout passed the automatic checks, so the system approved it and the
 * release worker batches and authorizes it under the daily cap. Admin: a person
 * approves and batches it here.
 */
function LaneBadge({ lane, size = "sm" }: { lane: Disbursement["releaseLane"]; size?: "sm" | "md" }) {
  const auto = lane === "AUTO";
  const pad = size === "md" ? "px-2.5 py-1 text-[11px]" : "px-2 py-0.5 text-[10px]";
  return (
    <span
      className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full border border-solid font-bold ${pad} ${auto ? "border-teal-200 bg-teal-50 text-teal-800" : "border-slate-200 bg-slate-50 text-slate-600"}`}
      title={auto ? "Approved by the system under the automatic payout limits" : "Approved and batched by an admin"}
    >
      {auto ? <Zap className="h-3 w-3" aria-hidden /> : <UserCheck className="h-3 w-3" aria-hidden />}
      {auto ? "Automatic" : "Admin"}
    </span>
  );
}

function isStale(item: Disbursement): boolean {
  if (!["SUBMITTED", "PROCESSING"].includes(item.status) || !item.submittedAt) return false;
  return Date.now() - new Date(item.submittedAt).getTime() > STALE_MINUTES * 60_000;
}

function sourceLabel(sourceType: string) {
  switch (sourceType) {
    case "OWNER_INVOICE":
      return "Owner invoice";
    case "OWNER_WITHDRAWAL":
      return "Owner amount withdrawal";
    case "TOUR_BOOKING":
      return "Tour balance";
    case "TOUR_ADVANCE":
      return "Tour advance";
    case "DRIVER_TRIP":
      return "Driver trip";
    case "SALES_PAYOUT":
      return "Sales payout";
    case "TENANCY":
      return "Long-stay first month";
    case "EVENT_HIRE":
      return "Event hire settlement";
    default:
      return sourceType;
  }
}

type StageTotals = { count: number; amount: number };

type QueueStats = {
  stuck: number;
  failed: number;
  autoWaiting: number;
  adminToApprove: number;
  /** Count and value of payouts at each status, across every page. */
  pipeline: Record<string, StageTotals>;
  paidToday: StageTotals;
  batchesAwaitingRelease: number;
};

const EMPTY_STATS: QueueStats = {
  stuck: 0, failed: 0, autoWaiting: 0, adminToApprove: 0, pipeline: {}, paidToday: { count: 0, amount: 0 }, batchesAwaitingRelease: 0,
};

/** Short money for tiles: TSh 1.2M, TSh 85K, TSh 900. */
function shortMoney(value: number) {
  const n = Number(value) || 0;
  if (n >= 1_000_000) return `TSh ${(n / 1_000_000).toFixed(n >= 10_000_000 ? 0 : 1).replace(/\.0$/, "")}M`;
  if (n >= 10_000) return `TSh ${Math.round(n / 1000)}K`;
  return `TSh ${n.toLocaleString("en-US")}`;
}

function plural(n: number, one: string, many: string) {
  return `${n} ${n === 1 ? one : many}`;
}

const TASK_TONES = {
  amber: { icon: "bg-amber-50 text-amber-700", value: "text-amber-800", ring: "hover:border-amber-300" },
  sky: { icon: "bg-sky-50 text-sky-700", value: "text-sky-800", ring: "hover:border-sky-300" },
  red: { icon: "bg-red-50 text-red-700", value: "text-red-700", ring: "hover:border-red-300" },
  emerald: { icon: "bg-emerald-50 text-emerald-700", value: "text-emerald-800", ring: "hover:border-emerald-300" },
};

/**
 * One job on the queue: how many, how much, what it means, and the click that
 * does it. At zero it says so plainly instead of showing a bare 0.
 */
function TaskCard({
  icon: Icon,
  label,
  count,
  amount,
  says,
  idle,
  action,
  tone,
  active,
  onClick,
  href,
}: {
  icon: typeof Wallet;
  label: string;
  count: number;
  amount?: string;
  says: string;
  idle: string;
  action: string;
  tone: keyof typeof TASK_TONES;
  active?: boolean;
  onClick?: () => void;
  href?: string;
}) {
  const t = TASK_TONES[tone];
  const busy = count > 0;
  const body = (
    <>
      <div className="flex items-center justify-between gap-3">
        <p className="m-0 text-[11px] font-bold uppercase tracking-wide text-neutral-500">{label}</p>
        <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-lg ${busy ? t.icon : "bg-neutral-100 text-neutral-400"}`}>
          <Icon className="h-4 w-4" />
        </span>
      </div>
      <div className="mt-1.5 flex items-baseline gap-2">
        <span className={`text-2xl font-bold tabular-nums tracking-tight ${busy ? t.value : "text-neutral-300"}`}>{count}</span>
        {busy && amount && <span className="truncate text-[13px] font-bold tabular-nums text-neutral-700">{amount}</span>}
      </div>
      <p className="m-0 mt-1 min-h-[34px] text-xs leading-[17px] text-neutral-500">{busy ? says : idle}</p>
      <p className={`m-0 mt-2 inline-flex items-center gap-1 text-xs font-bold ${busy ? "text-emerald-700" : "text-neutral-400"}`}>
        {action} <ChevronRight className="h-3.5 w-3.5" />
      </p>
    </>
  );
  const cls = `block w-full cursor-pointer rounded-lg border border-solid bg-white p-4 text-left no-underline transition [font-family:inherit] ${
    active ? "border-emerald-600 ring-2 ring-emerald-600/15" : `border-neutral-200 ${t.ring}`
  }`;
  if (href) return <Link href={href} className={cls}>{body}</Link>;
  return <button type="button" onClick={onClick} aria-pressed={active} className={cls}>{body}</button>;
}

function DisbursementsView() {
  const recordHref = useAdminHref();
  const searchParams = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  // Status filter is driven by the URL (?status=) so the workspace sidebar
  // and this page share one source of truth — the sidebar links set it, this
  // page reads it.
  const status = searchParams.get("status") ?? "";
  const [items, setItems] = useState<Disbursement[]>([]);
  const [sourceType, setSourceType] = useState(() => SOURCE_TYPES.includes(searchParams.get("source") || "") ? searchParams.get("source") || "" : "");
  const [lane, setLane] = useState<LaneFilter>("");
  const [page, setPage] = useState(1);
  const urlQuery = searchParams.get("q") ?? "";
  const [query, setQuery] = useState(urlQuery);
  const [debouncedQuery, setDebouncedQuery] = useState(urlQuery);
  useEffect(() => {
    setQuery(urlQuery);
    setDebouncedQuery(urlQuery);
    setPage(1);
  }, [urlQuery]);
  const [pageSize, setPageSize] = useState(25);
  const urlSource = searchParams.get("source") || "";
  useEffect(() => {
    setSourceType(SOURCE_TYPES.includes(urlSource) ? urlSource : "");
    setPage(1);
  }, [urlSource]);
  const [total, setTotal] = useState(0);
  const [stats, setStats] = useState<QueueStats>(EMPTY_STATS);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [expandedId, setExpandedId] = useState<number | null>(null);
  const [detail, setDetail] = useState<Disbursement | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [showCreate, setShowCreate] = useState(false);
  const [createForm, setCreateForm] = useState({ sourceType: "OWNER_INVOICE", sourceId: "", payoutAccountId: "", remarks: "" });
  const [lookupResult, setLookupResult] = useState<PayoutAccountLookup | null>(null);
  const [lookupError, setLookupError] = useState("");

  // A dashboard (Owners revenue, Tours revenue, Drivers, Sales finance) can
  // deep-link here with ?sourceType=X&sourceId=Y once its own claim is
  // APPROVED, opening the request form pre-filled instead of making the
  // admin retype the source manually.
  useEffect(() => {
    const linkedSourceType = searchParams.get("sourceType");
    const linkedSourceId = searchParams.get("sourceId");
    if (linkedSourceType && SOURCE_TYPES.includes(linkedSourceType) && linkedSourceId) {
      setCreateForm((f) => ({ ...f, sourceType: linkedSourceType, sourceId: linkedSourceId }));
      setShowCreate(true);
    }
    // Only ever consumed once on load — the form is user-editable after that.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Debounce the search box so we hit the server-side search once the admin
  // stops typing, not on every keystroke. Resetting to page 1 keeps results
  // meaningful when the match set shrinks.
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedQuery(query.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [query]);

  // `silent` refreshes update the data in place without the full-screen loading
  // state or clobbering an error banner — used by the background auto-refresh so
  // the queue can update under the admin without the table flickering.
  const load = useCallback(
    async (silent = false) => {
      if (!silent) {
        setLoading(true);
        setError("");
      }
      try {
        const response = await apiClient.get("/api/admin/disbursements", {
          params: {
            page,
            pageSize,
            status: status || undefined,
            sourceType: sourceType || undefined,
            q: debouncedQuery || undefined,
            lane: lane || undefined,
          },
        });
        setItems(response.data?.disbursements || []);
        setTotal(response.data?.total ?? 0);
        const s = response.data?.stats ?? {};
        setStats({
          stuck: s.stuck ?? 0,
          failed: s.failed ?? 0,
          autoWaiting: s.autoWaiting ?? 0,
          adminToApprove: s.adminToApprove ?? 0,
          pipeline: s.pipeline ?? {},
          paidToday: s.paidToday ?? { count: 0, amount: 0 },
          batchesAwaitingRelease: s.batchesAwaitingRelease ?? 0,
        });
      } catch (cause: any) {
        // A background poll that blips should not nuke the screen with an error.
        if (!silent) setError(errorMessage(cause, "Could not load disbursements."));
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [status, sourceType, page, pageSize, debouncedQuery, lane]
  );

  useEffect(() => {
    void load();
  }, [load]);

  // Auto-refresh while money is actually moving: poll every 30s only when there
  // are in-flight (SUBMITTED/PROCESSING) or stuck payouts, the tab is visible,
  // and no action is mid-flight. This is how a landed AzamPay callback shows up
  // as PAID without anyone clicking refresh. Idle queues make no requests.
  const hasInFlight = useMemo(
    () => items.some((item) => item.status === "SUBMITTED" || item.status === "PROCESSING"),
    [items]
  );
  useEffect(() => {
    if (!hasInFlight && stats.stuck === 0) return;
    const timer = setInterval(() => {
      if (typeof document !== "undefined" && document.hidden) return;
      if (busy) return;
      void load(true);
    }, 30_000);
    return () => clearInterval(timer);
  }, [hasInFlight, stats.stuck, busy, load]);

  const setFilterStatus = (value: string) => {
    const params = new URLSearchParams(Array.from(searchParams.entries()));
    if (value) params.set("status", value);
    else params.delete("status");
    const qs = params.toString();
    router.push(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
    setPage(1);
  };
  const setFilterSourceType = (value: string) => {
    setSourceType(value);
    const params = new URLSearchParams(Array.from(searchParams.entries()));
    if (value) params.set("source", value);
    else params.delete("source");
    router.push(params.size ? `${pathname}?${params}` : pathname, { scroll: false });
    setPage(1);
  };
  const setFilterLane = (value: LaneFilter) => {
    setLane(value);
    setPage(1);
  };
  const setFilterPageSize = (value: number) => {
    setPageSize(value);
    setPage(1);
  };

  // Search now runs server-side (see the debounced q param), so every matching
  // row across all pages is reachable, not just the ones already on screen.
  const visible = items;

  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const rangeStart = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const rangeEnd = Math.min(page * pageSize, total);

  const stage = (value: string): StageTotals => stats.pipeline[value] ?? { count: 0, amount: 0 };
  const problemCount = stats.failed + stats.stuck + stage("SECURITY_REVIEW").count;

  // Everything that is waiting on a person, as one line of clickable chips.
  const attention: Array<{ label: string; tone: "amber" | "red"; href?: string; onClick?: () => void }> = [];
  if (stats.adminToApprove) attention.push({ label: `${stats.adminToApprove} to approve`, tone: "amber", onClick: () => setFilterStatus("REQUESTED") });
  if (stats.batchesAwaitingRelease) attention.push({ label: plural(stats.batchesAwaitingRelease, "batch to release", "batches to release"), tone: "amber", href: "/admin/disbursements/batches" });
  if (stats.failed) attention.push({ label: `${stats.failed} failed`, tone: "red", onClick: () => setFilterStatus("FAILED") });
  if (stats.stuck) attention.push({ label: `${stats.stuck} stuck over ${STALE_MINUTES} min`, tone: "red", onClick: () => setFilterStatus("PROCESSING") });
  if (stage("SECURITY_REVIEW").count) attention.push({ label: `${stage("SECURITY_REVIEW").count} in security review`, tone: "red", href: "/admin/disbursements/security-review" });

  const clearFilters = () => {
    const params = new URLSearchParams(Array.from(searchParams.entries()));
    params.delete("status");
    params.delete("source");
    const qs = params.toString();
    router.push(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
    setSourceType("");
    setLane("");
    setQuery("");
    setPage(1);
  };

  const loadDetail = useCallback(async (id: number) => {
    setDetailLoading(true);
    try {
      const response = await apiClient.get(`/api/admin/disbursements/${id}`);
      setDetail(response.data?.disbursement || null);
    } catch (cause: any) {
      setError(errorMessage(cause, "Could not load disbursement detail."));
    } finally {
      setDetailLoading(false);
    }
  }, []);

  const toggleExpand = (item: Disbursement) => {
    if (expandedId === item.id) {
      setExpandedId(null);
      setDetail(null);
      return;
    }
    setExpandedId(item.id);
    setDetail(null);
    void loadDetail(item.id);
  };

  const runAction = async (id: number, action: "approve" | "submit" | "check-status") => {
    setBusy(`${action}-${id}`);
    setError("");
    setNotice("");
    try {
      await apiClient.post(`/api/admin/disbursements/${id}/${action}`);
      const label = action === "check-status" ? "status re-checked" : `${action}d`;
      setNotice(`Disbursement #${id} ${label}.`);
      await load();
      if (expandedId === id) await loadDetail(id);
    } catch (cause: any) {
      setError(errorMessage(cause, `Could not ${action} disbursement #${id}.`));
    } finally {
      setBusy("");
    }
  };

  // A FAILED disbursement can be tried again: it is the one state that
  // releases the source's activeSourceKey, so a fresh request for the same
  // source passes the uniqueness constraint. Reopen the create form prefilled
  // from the failed row so the admin doesn't retype the source or re-look-up
  // the account.
  const reRequest = (item: Disbursement) => {
    setCreateForm({
      sourceType: item.sourceType,
      sourceId: String(item.sourceId),
      payoutAccountId: item.payoutAccount?.id ? String(item.payoutAccount.id) : "",
      remarks: item.remarks || "",
    });
    setLookupResult(null);
    setLookupError("");
    setShowCreate(true);
    setNotice(`Prefilled a new request from failed disbursement #${item.id}. Review and create it.`);
    setError("");
    if (typeof window !== "undefined") window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const provisionAccount = async () => {
    const sourceId = Number(createForm.sourceId);
    if (!createForm.sourceType || !Number.isInteger(sourceId) || sourceId <= 0) {
      setCreateForm((f) => ({ ...f, payoutAccountId: "" }));
      setLookupResult(null);
      setLookupError("Enter a valid source ID before looking up a payout account.");
      return;
    }
    setBusy("provision");
    setCreateForm((f) => ({ ...f, payoutAccountId: "" }));
    setLookupResult(null);
    setLookupError("");
    try {
      const response = await apiClient.post("/api/admin/disbursements/payout-accounts/provision", {
        sourceType: createForm.sourceType,
        sourceId,
      });
      const account = response.data?.account;
      const warning = response.data?.verificationWarning;
      if (account?.id) {
        const result: PayoutAccountLookup = {
          id: Number(account.id),
          type: String(account.type || ""),
          provider: String(account.provider || ""),
          accountNumber: String(account.accountNumber || ""),
          accountName: String(account.accountName || "Account holder"),
          isVerified: Boolean(account.isVerified),
          verificationWarning: warning ? String(warning) : null,
          reused: Boolean(response.data?.reused),
        };
        setLookupResult(result);
        setCreateForm((f) => ({ ...f, payoutAccountId: result.isVerified ? String(result.id) : "" }));
      }
    } catch (cause: any) {
      setLookupError(errorMessage(cause, "Could not look up a payout account for this source."));
    } finally {
      setBusy("");
    }
  };

  const createDisbursement = async () => {
    const sourceId = Number(createForm.sourceId);
    const payoutAccountId = Number(createForm.payoutAccountId);
    if (lookupResult && !lookupResult.isVerified) {
      setLookupError("AzamPay must verify this destination before it can be used for a payout.");
      return;
    }
    if (!Number.isInteger(sourceId) || sourceId <= 0 || !Number.isInteger(payoutAccountId) || payoutAccountId <= 0) {
      setError("Enter a valid source ID and payout account ID.");
      return;
    }
    setBusy("create");
    setError("");
    setNotice("");
    try {
      await apiClient.post("/api/admin/disbursements", {
        sourceType: createForm.sourceType,
        sourceId,
        payoutAccountId,
        remarks: createForm.remarks || undefined,
      });
      setCreateForm({ sourceType: "OWNER_INVOICE", sourceId: "", payoutAccountId: "", remarks: "" });
      setLookupResult(null);
      setLookupError("");
      setShowCreate(false);
      setNotice("Disbursement requested.");
      await load();
    } catch (cause: any) {
      setError(errorMessage(cause, "Could not create the disbursement request."));
    } finally {
      setBusy("");
    }
  };

  return (
    <div id="admin-disbursements" className="w-full space-y-4">
      <style>{`#admin-disbursements, #admin-disbursements * { box-sizing: border-box; }`}</style>

      <section className="rounded-lg border border-solid border-neutral-200 bg-white px-5 py-4 shadow-sm sm:px-6">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex min-w-0 items-center gap-3.5">
            <span className="grid h-11 w-11 shrink-0 place-items-center rounded-md bg-emerald-700 text-white">
              <Send className="h-5 w-5" />
            </span>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <p className="m-0 text-[10px] font-bold uppercase tracking-[0.16em] text-emerald-700">AzamPay payouts</p>
                <span className="inline-flex items-center gap-1 rounded-full border border-solid border-neutral-200 bg-neutral-50 px-2 py-0.5 text-[10px] font-bold text-neutral-600">
                  <ShieldCheck className="h-3 w-3" /> Finance OTP protected
                </span>
              </div>
              <h1 className="m-0 mt-0.5 text-xl font-bold tracking-tight text-neutral-950 sm:text-2xl">Disbursements</h1>
              {/* The page's one-line answer to "is anything waiting on me?" */}
              {attention.length === 0 ? (
                <p className="mb-0 mt-1 inline-flex items-center gap-1.5 text-[13px] font-semibold text-emerald-700">
                  <CheckCircle2 className="h-4 w-4" /> All clear. Nothing is waiting on you.
                </p>
              ) : (
                <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                  <span className="text-[13px] font-semibold text-neutral-700">Waiting on you:</span>
                  {attention.map((item) => {
                    const cls = `inline-flex cursor-pointer items-center gap-1 rounded-full border border-solid px-2.5 py-0.5 text-xs font-bold no-underline [font-family:inherit] transition ${
                      item.tone === "red" ? "border-red-200 bg-red-50 text-red-700 hover:bg-red-100" : "border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100"
                    }`;
                    return item.href ? (
                      <Link key={item.label} href={item.href} className={cls}>{item.label}</Link>
                    ) : (
                      <button key={item.label} type="button" onClick={item.onClick} className={cls}>{item.label}</button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
          <div className="flex max-w-full flex-nowrap items-center gap-2 overflow-x-auto pb-1">
            {(hasInFlight || stats.stuck > 0) && (
              <span
                className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[10px] font-bold uppercase tracking-[0.08em] text-emerald-700"
                title="Auto-refreshing every 30s while payouts are in flight"
              >
                <span className="relative flex h-2 w-2">
                  <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
                  <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-500" />
                </span>
                Live
              </span>
            )}
            <Link href="/admin/finance" className={`${actionClass} min-h-10 no-underline`}>
              <Wallet className="h-4 w-4" /> All revenue
            </Link>
            <button type="button" onClick={() => setShowCreate((v) => !v)} className={actionClass}>
              <PlusCircle className="h-4 w-4" /> New request
            </button>
            <button
              type="button"
              onClick={() => void load()}
              disabled={loading}
              className={`${actionClass} h-10 w-10 shrink-0 px-0`}
              aria-label="Refresh disbursements"
              title="Refresh"
            >
              <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
            </button>
          </div>
        </div>
      </section>

      {(error || notice) && (
        <div
          className="fixed inset-0 z-[9500] grid place-items-center bg-neutral-950/40 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          onClick={() => { setError(""); setNotice(""); }}
        >
          <div
            className="w-full max-w-md overflow-hidden rounded-2xl border border-neutral-200 bg-white shadow-[0_24px_60px_-20px_rgba(15,23,42,0.4)]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className={`flex items-center gap-3 px-5 py-4 ${error ? "bg-red-50" : "bg-emerald-50"}`}>
              <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl border ${error ? "border-red-100 bg-white text-red-600" : "border-emerald-100 bg-white text-emerald-600"}`}>
                {error ? <AlertTriangle className="h-5 w-5" /> : <CheckCircle2 className="h-5 w-5" />}
              </span>
              <div className="min-w-0">
                <p className={`m-0 text-[10px] font-bold uppercase tracking-[0.14em] ${error ? "text-red-700" : "text-emerald-700"}`}>
                  {error ? "Action needed" : "Done"}
                </p>
                <p className="m-0 mt-0.5 text-sm font-bold text-neutral-900">{error ? "Something needs your attention" : "Success"}</p>
              </div>
              <button
                type="button"
                onClick={() => { setError(""); setNotice(""); }}
                className="ml-auto grid h-8 w-8 shrink-0 place-items-center rounded-lg text-neutral-400 transition hover:bg-white/70 hover:text-neutral-700"
                aria-label="Close"
              >
                <XCircle className="h-4 w-4" />
              </button>
            </div>
            <div className="px-5 py-4">
              <p className="m-0 text-sm leading-6 text-neutral-600">{error || notice}</p>
            </div>
            <div className="flex justify-end gap-2 border-t border-neutral-100 px-5 py-3">
              <button
                type="button"
                onClick={() => { setError(""); setNotice(""); }}
                className={`inline-flex min-h-9 items-center justify-center rounded-xl px-4 text-xs font-bold text-white transition ${error ? "bg-red-600 hover:bg-red-700" : "bg-emerald-700 hover:bg-emerald-800"}`}
              >
                Got it
              </button>
            </div>
          </div>
        </div>
      )}

      {/* What needs a person, in the order it is usually done. */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <TaskCard
          icon={UserCheck}
          tone="amber"
          label="To approve"
          count={stats.adminToApprove}
          amount={shortMoney(stage("REQUESTED").amount)}
          says={`${plural(stats.adminToApprove, "payout request is", "payout requests are")} waiting for an admin to check and approve.`}
          idle="No payout requests are waiting for approval."
          action="Review requests"
          active={status === "REQUESTED"}
          onClick={() => setFilterStatus(status === "REQUESTED" ? "" : "REQUESTED")}
        />
        <TaskCard
          icon={Layers}
          tone="sky"
          label="To release"
          count={stats.batchesAwaitingRelease}
          amount={shortMoney(stage("BATCHED").amount)}
          says={`${plural(stats.batchesAwaitingRelease, "batch is", "batches are")} formed and waiting for release with a one-time code.`}
          idle="No batches are waiting for release."
          action="Open batches"
          href="/admin/disbursements/batches"
        />
        <TaskCard
          icon={AlertTriangle}
          tone="red"
          label="Needs a fix"
          count={problemCount}
          says={[
            stats.failed ? plural(stats.failed, "failed", "failed") : "",
            stats.stuck ? `${stats.stuck} stuck over ${STALE_MINUTES} min` : "",
            stage("SECURITY_REVIEW").count ? `${stage("SECURITY_REVIEW").count} in security review` : "",
          ].filter(Boolean).join(" · ") + ". Open each to retry or check status."}
          idle="Nothing failed or stuck. Money is moving normally."
          action={stats.failed ? "Show failed" : stats.stuck ? "Show processing" : "Open security review"}
          active={problemCount > 0 && (status === "FAILED" || status === "PROCESSING")}
          onClick={() => {
            if (stats.failed) setFilterStatus("FAILED");
            else if (stats.stuck) setFilterStatus("PROCESSING");
            else router.push("/admin/disbursements/security-review");
          }}
        />
        <TaskCard
          icon={BadgeCheck}
          tone="emerald"
          label="Paid today"
          count={stats.paidToday.count}
          amount={shortMoney(stats.paidToday.amount)}
          says={`${money(stats.paidToday.amount, "TZS")} reached payees since midnight EAT.`}
          idle="No payouts have landed yet today."
          action="Show paid"
          active={status === "PAID"}
          onClick={() => setFilterStatus(status === "PAID" ? "" : "PAID")}
        />
      </div>

      {/* Where every payout stands, in the order money moves. Each step is a filter. */}
      <section className="overflow-hidden rounded-lg border border-solid border-neutral-200 bg-white">
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 pt-3.5">
          <div>
            <p className="m-0 text-[15px] font-bold text-neutral-950">Where payouts stand</p>
            <p className="m-0 mt-0.5 text-xs text-neutral-500">Money moves left to right. Select a step to list only those payouts.</p>
          </div>
          {status && (
            <button type="button" onClick={() => setFilterStatus("")} className="cursor-pointer border-0 bg-transparent p-0 text-xs font-bold text-emerald-700 [font-family:inherit] hover:underline">
              Show every status
            </button>
          )}
        </div>
        <div className="overflow-x-auto px-3 pb-3 pt-3">
          <ol className="m-0 flex min-w-max list-none items-stretch gap-1.5 p-0">
            {PIPELINE.map((step, index) => {
              const active = status === step.value;
              const totals = stage(step.value);
              const empty = totals.count === 0;
              return (
                <li key={step.value} className="flex items-center gap-1.5">
                  {index > 0 && step.kind === "path" && PIPELINE[index - 1].kind === "path" && <ChevronRight className="h-3.5 w-3.5 shrink-0 text-neutral-300" aria-hidden />}
                  {index > 0 && step.kind !== "path" && PIPELINE[index - 1].kind === "path" && <span className="mx-1.5 h-12 w-px shrink-0 bg-neutral-200" aria-hidden />}
                  <button
                    type="button"
                    onClick={() => setFilterStatus(active ? "" : step.value)}
                    aria-pressed={active}
                    title={step.hint}
                    className={`flex min-w-[124px] cursor-pointer flex-col items-start rounded-lg border border-solid px-3 py-2 text-left [font-family:inherit] transition ${
                      active ? step.on : empty ? "border-neutral-200 bg-neutral-50/60 hover:border-neutral-300" : "border-neutral-300 bg-white hover:border-neutral-400 hover:bg-neutral-50"
                    }`}
                  >
                    <span className="flex w-full items-center justify-between gap-2">
                      <span className="flex items-center gap-1.5">
                        <span className={`h-2 w-2 rounded-full ${empty && !active ? "bg-neutral-300" : step.dot}`} aria-hidden />
                        <span className={`text-xs font-bold ${active ? "text-white" : empty ? "text-neutral-500" : "text-neutral-800"}`}>{step.label}</span>
                      </span>
                      <span className={`text-base font-bold tabular-nums ${active ? "text-white" : empty ? "text-neutral-300" : "text-neutral-950"}`}>{totals.count}</span>
                    </span>
                    <span className={`mt-0.5 text-[11px] ${active ? "text-white/80" : "text-neutral-500"}`}>
                      {empty ? step.hint : shortMoney(totals.amount)}
                    </span>
                  </button>
                </li>
              );
            })}
          </ol>
        </div>
      </section>

      {showCreate && (
        <section className="rounded-2xl border border-neutral-200 bg-white p-5 shadow-[0_12px_35px_-32px_rgba(15,23,42,0.4)]">
          <div className="flex items-center gap-3">
            <span className="grid h-9 w-9 place-items-center rounded-xl border border-emerald-100 bg-emerald-50 text-emerald-700">
              <PlusCircle className="h-4 w-4" />
            </span>
            <div>
              <h2 className="m-0 text-sm font-bold text-neutral-900">Request a disbursement</h2>
              <p className="mb-0 mt-0.5 text-xs text-neutral-500">
                The source must already be APPROVED in its own flow (invoice / tour booking / trip / sales payout), and the payout account
                must be verified.
              </p>
            </div>
          </div>
          <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <select
              className={fieldClass}
              value={createForm.sourceType}
              onChange={(e) => {
                setCreateForm({ ...createForm, sourceType: e.target.value, payoutAccountId: "" });
                setLookupResult(null);
                setLookupError("");
              }}
            >
              {SOURCE_TYPES.filter(Boolean).map((s) => (
                <option key={s} value={s}>
                  {sourceLabel(s)}
                </option>
              ))}
            </select>
            <input
              className={fieldClass}
              value={createForm.sourceId}
              onChange={(e) => {
                setCreateForm({ ...createForm, sourceId: e.target.value, payoutAccountId: "" });
                setLookupResult(null);
                setLookupError("");
              }}
              placeholder="Source ID (invoice/booking/trip/payout)"
            />
            <div className="flex gap-2">
              <input
                className={fieldClass}
                value={createForm.payoutAccountId}
                onChange={(e) => {
                  setCreateForm({ ...createForm, payoutAccountId: e.target.value });
                  if (lookupResult && String(lookupResult.id) !== e.target.value) setLookupResult(null);
                  setLookupError("");
                }}
                placeholder="Payout account ID"
              />
              <button
                type="button"
                disabled={busy === "provision"}
                onClick={() => void provisionAccount()}
                className={`${actionClass} shrink-0`}
                title="Create/verify a payout account from this payee's existing profile details"
              >
                {busy === "provision" ? <Loader2 className="h-4 w-4 animate-spin" /> : <ShieldAlert className="h-4 w-4" />}
                Look up
              </button>
            </div>
            <input
              className={fieldClass}
              value={createForm.remarks}
              onChange={(e) => setCreateForm({ ...createForm, remarks: e.target.value })}
              placeholder="Remarks (optional)"
            />
          </div>
          <p className="mb-0 mt-2 text-[11px] text-neutral-500">
            No payout account yet? Click "Look up" to create and verify one from the payee's existing profile details (mobile money / bank
            info they already have on file) instead of typing an ID.
          </p>

          {busy === "provision" && (
            <div className="mt-4 overflow-hidden rounded-2xl border border-sky-100 bg-gradient-to-br from-white via-sky-50/60 to-emerald-50/60 shadow-[0_18px_45px_-34px_rgba(2,132,199,0.55)]">
              <div className="flex items-center gap-3 border-b border-sky-100 px-4 py-3 sm:px-5">
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-sky-100 bg-white text-sky-600 shadow-sm">
                  <Loader2 className="h-5 w-5 animate-spin" />
                </span>
                <div>
                  <p className="m-0 text-[10px] font-bold uppercase tracking-[0.14em] text-sky-700">AzamPay Name Lookup</p>
                  <p className="m-0 mt-0.5 text-sm font-bold text-neutral-900">Verifying payout destination…</p>
                </div>
              </div>
              <div className="grid gap-3 p-4 sm:grid-cols-2 sm:px-5">
                <div className="h-14 animate-pulse rounded-xl bg-white/80" />
                <div className="h-14 animate-pulse rounded-xl bg-white/80" />
              </div>
            </div>
          )}

          {busy !== "provision" && lookupError && (
            <div className="mt-4 rounded-2xl border border-red-200 bg-red-50 p-4 shadow-[0_18px_45px_-34px_rgba(220,38,38,0.45)] sm:p-5">
              <div className="flex items-start gap-3">
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-red-200 bg-white text-red-600">
                  <XCircle className="h-5 w-5" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="m-0 text-[10px] font-bold uppercase tracking-[0.14em] text-red-700">Lookup unsuccessful</p>
                  <p className="mb-0 mt-1 text-sm leading-6 text-red-800">{lookupError}</p>
                </div>
                <button type="button" disabled={!!busy} onClick={() => void provisionAccount()} className={`${actionClass} !border-red-200 !text-red-700`}>
                  <RefreshCw className="h-4 w-4" /> Retry
                </button>
              </div>
            </div>
          )}

          {busy !== "provision" && lookupResult && (
            <div
              className={`mt-4 overflow-hidden rounded-2xl border bg-gradient-to-br from-white shadow-[0_18px_45px_-34px_rgba(15,23,42,0.5)] ${
                lookupResult.isVerified
                  ? "border-emerald-200 via-emerald-50/40 to-teal-50/70"
                  : "border-amber-200 via-amber-50/50 to-orange-50/60"
              }`}
            >
              <div className={`flex flex-col gap-3 border-b px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-5 ${lookupResult.isVerified ? "border-emerald-100" : "border-amber-100"}`}>
                <div className="flex min-w-0 items-center gap-3">
                  <span className={`grid h-11 w-11 shrink-0 place-items-center rounded-xl border bg-white shadow-sm ${lookupResult.isVerified ? "border-emerald-200 text-emerald-700" : "border-amber-200 text-amber-700"}`}>
                    {lookupResult.isVerified ? <ShieldCheck className="h-5 w-5" /> : <AlertTriangle className="h-5 w-5" />}
                  </span>
                  <div className="min-w-0">
                    <p className={`m-0 text-[10px] font-bold uppercase tracking-[0.14em] ${lookupResult.isVerified ? "text-emerald-700" : "text-amber-700"}`}>
                      {lookupResult.isVerified ? "Verified by AzamPay" : "Verification required"}
                    </p>
                    <p className="m-0 mt-0.5 truncate text-base font-black text-neutral-950">{lookupResult.accountName}</p>
                  </div>
                </div>
                {lookupResult.isVerified ? (
                  <button
                    type="button"
                    onClick={() => setCreateForm((f) => ({ ...f, payoutAccountId: String(lookupResult.id) }))}
                    disabled={createForm.payoutAccountId === String(lookupResult.id)}
                    className={`${actionClass} !border-emerald-700 !bg-emerald-700 !text-white disabled:!border-emerald-200 disabled:!bg-emerald-100 disabled:!text-emerald-700 disabled:opacity-100`}
                  >
                    <CheckCircle2 className="h-4 w-4" />
                    {createForm.payoutAccountId === String(lookupResult.id) ? "Selected for payout" : "Use this account"}
                  </button>
                ) : (
                  <button type="button" disabled={!!busy} onClick={() => void provisionAccount()} className={`${actionClass} !border-amber-200 !text-amber-800`}>
                    <RefreshCw className="h-4 w-4" /> Retry verification
                  </button>
                )}
              </div>

              <dl className="m-0 grid gap-px bg-neutral-200/70 sm:grid-cols-2 lg:grid-cols-4">
                {[
                  ["Destination", lookupResult.type === "MOBILE_MONEY" ? "Mobile money" : "Bank account"],
                  ["Provider", lookupResult.provider],
                  ["Account number", maskDestination(lookupResult.accountNumber)],
                  ["Payout account ID", `#${lookupResult.id}`],
                ].map(([label, value]) => (
                  <div key={label} className="bg-white/90 px-4 py-3 sm:px-5">
                    <dt className="text-[10px] font-bold uppercase tracking-[0.1em] text-neutral-400">{label}</dt>
                    <dd className="m-0 mt-1 truncate text-sm font-bold text-neutral-800">{value}</dd>
                  </div>
                ))}
              </dl>

              {(lookupResult.verificationWarning || lookupResult.reused) && (
                <div className={`px-4 py-3 text-xs leading-5 sm:px-5 ${lookupResult.isVerified ? "text-emerald-800" : "text-amber-800"}`}>
                  {lookupResult.verificationWarning || "This verified destination was already registered and has been safely reused."}
                </div>
              )}
            </div>
          )}

          <button
            type="button"
            disabled={!!busy || (lookupResult !== null && !lookupResult.isVerified)}
            onClick={() => void createDisbursement()}
            className={`${actionClass} mt-3 !border-emerald-700 !bg-emerald-700 !text-white`}
          >
            {busy === "create" ? <Loader2 className="h-4 w-4 animate-spin" /> : <PlusCircle className="h-4 w-4" />}
            Create request
          </button>
        </section>
      )}

      <section className="rounded-lg border border-solid border-neutral-200 bg-white p-3">
        <div className="grid gap-3 lg:grid-cols-[1fr_240px]">
          <label className="relative">
            <Search className="absolute left-3 top-3 h-4 w-4 text-neutral-400" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              className={`${fieldClass} pl-9`}
              placeholder="Search by payee name, account number, payout or AzamPay reference"
              aria-label="Search disbursements"
            />
          </label>
          <select value={sourceType} onChange={(e) => setFilterSourceType(e.target.value)} className={fieldClass} aria-label="Filter by what the payout is for">
            <option value="">Every payout type</option>
            {SOURCE_TYPES.filter(Boolean).map((s) => (
              <option key={s} value={s}>
                {sourceLabel(s)}
              </option>
            ))}
          </select>
        </div>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-bold text-neutral-500">Approved by</span>
          <div className="inline-flex rounded-lg border border-solid border-neutral-200 bg-neutral-50 p-1" role="group" aria-label="Filter by who approves the payout">
            {([
              { value: "" as LaneFilter, label: "Anyone", icon: null, count: null as number | null },
              { value: "AUTO" as LaneFilter, label: "System", icon: Zap, count: stats.autoWaiting },
              { value: "ADMIN" as LaneFilter, label: "An admin", icon: UserCheck, count: stats.adminToApprove },
            ]).map((option) => {
              const active = lane === option.value;
              const Icon = option.icon;
              return (
                <button
                  key={option.label}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setFilterLane(option.value)}
                  className={`inline-flex h-8 items-center gap-1.5 rounded-lg border-0 px-3 text-xs font-bold transition ${active ? "bg-white text-neutral-900 shadow-sm ring-1 ring-inset ring-neutral-200" : "bg-transparent text-neutral-500 hover:text-neutral-800"}`}
                >
                  {Icon ? <Icon className={`h-3.5 w-3.5 ${option.value === "AUTO" ? "text-teal-600" : "text-slate-500"}`} /> : null}
                  {option.label}
                  {option.count ? (
                    <span className={`min-w-[18px] rounded-full px-1.5 text-center text-[10px] font-bold leading-[18px] ${option.value === "AUTO" ? "bg-teal-100 text-teal-800" : "bg-amber-100 text-amber-800"}`}>
                      {option.count}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>
          </div>
          {/* Say exactly what the list below is showing, and offer the way back. */}
          <div className="flex flex-wrap items-center gap-2 text-xs text-neutral-600">
            <span>
              Showing <b className="text-neutral-900">{plural(total, "payout", "payouts")}</b>
              {status ? <> · <b className="text-neutral-900">{PIPELINE.find((step) => step.value === status)?.label || readableStatus(status)}</b></> : null}
              {sourceType ? <> · <b className="text-neutral-900">{sourceLabel(sourceType)}</b></> : null}
              {lane ? <> · approved by <b className="text-neutral-900">{lane === "AUTO" ? "the system" : "an admin"}</b></> : null}
              {debouncedQuery ? <> · matching &ldquo;<b className="text-neutral-900">{debouncedQuery}</b>&rdquo;</> : null}
            </span>
            {(status || sourceType || lane || query) && (
              <button
                type="button"
                onClick={clearFilters}
                className="cursor-pointer rounded-md border border-solid border-neutral-300 bg-white px-2 py-0.5 text-xs font-bold text-neutral-700 [font-family:inherit] hover:bg-neutral-50"
              >
                Clear filters
              </button>
            )}
          </div>
        </div>
      </section>

      <section className="overflow-hidden rounded-2xl border border-neutral-200 bg-white shadow-[0_12px_35px_-32px_rgba(15,23,42,0.4)]">
        {loading ? (
          <div className="grid min-h-56 place-items-center text-neutral-400">
            <div className="text-center">
              <Loader2 className="mx-auto h-5 w-5 animate-spin" />
              <p className="mb-0 mt-2 text-xs">Loading disbursements</p>
            </div>
          </div>
        ) : visible.length === 0 ? (
          <div className="grid min-h-56 place-items-center p-8 text-center">
            <div>
              <span className="mx-auto grid h-11 w-11 place-items-center rounded-2xl bg-emerald-50 text-emerald-700">
                <ShieldCheck className="h-5 w-5" />
              </span>
              <p className="mb-0 mt-3 text-sm font-bold text-neutral-800">No matching disbursements</p>
              <p className="mb-0 mt-1 text-xs text-neutral-500">Try another status, source, or search term.</p>
            </div>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[900px] border-collapse text-left text-xs">
              <thead>
                <tr className="border-0 border-y border-solid border-neutral-100 text-[10px] font-bold uppercase tracking-wide text-neutral-400">
                  <th className="px-3 py-2.5 pl-5 font-bold">Payout</th>
                  <th className="px-3 py-2.5 font-bold">State</th>
                  <th className="px-3 py-2.5 font-bold">Recipient</th>
                  <th className="px-3 py-2.5 text-right font-bold">Amount</th>
                  <th className="px-3 py-2.5 font-bold">Created</th>
                  <th className="px-3 py-2.5 pr-5"><span className="sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody>
                {visible.map((item) => {
                  const stale = isStale(item);
                  const expanded = expandedId === item.id;
                  return (
                    <Fragment key={item.id}>
                      <tr
                        className={`cursor-pointer border-0 border-b border-solid border-neutral-100 transition hover:bg-emerald-50/40 ${stale ? "bg-amber-50/40" : ""}`}
                        onClick={() => toggleExpand(item)}
                      >
                        <td className="px-3 py-3 pl-5">
                          <div className="whitespace-nowrap font-mono text-[11px] font-semibold text-neutral-800">{item.externalReferenceId}</div>
                          <div className="max-w-[240px] truncate text-[11px] text-neutral-500" title={item.providerMessage || undefined}>
                            {item.sourceType === "TENANCY" ? (
                              <Link href={"/admin/long-stay/tenancies?view=all&transfer=" + encodeURIComponent(item.externalReferenceId)}
                                onClick={event => event.stopPropagation()} className="font-semibold text-teal-800 hover:underline">
                                Long stay #{item.sourceId} · View request &amp; receipt
                              </Link>
                            ) : <>{sourceLabel(item.sourceType)} #{item.sourceId}</>}
                            {item.providerMessage ? <span className="text-neutral-400"> · {item.providerMessage}</span> : null}
                          </div>
                        </td>
                        <td className="whitespace-nowrap px-3 py-3">
                          <span className={`inline-flex rounded-full border border-solid px-2 py-0.5 text-[10px] font-bold ${statusClass(item.status)}`}>{readableStatus(item.status)}</span>
                          <div className="mt-1 flex items-center gap-1 text-[11px] text-neutral-500">
                            {item.releaseLane === "AUTO" ? <Zap className="h-3 w-3 text-teal-600" aria-hidden /> : <UserCheck className="h-3 w-3" aria-hidden />}
                            {item.releaseLane === "AUTO" ? "Automatic" : "Admin"}
                            {stale && item.submittedAt && (
                              <span className="inline-flex items-center gap-0.5 font-bold text-amber-700">
                                <span className="text-neutral-300">·</span>
                                <AlertTriangle className="h-3 w-3" aria-hidden /> No result {minutesSince(item.submittedAt)}
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="px-3 py-3">
                          <div className="max-w-[220px] truncate whitespace-nowrap font-semibold text-neutral-800" title={item.payoutAccount.accountName}>
                            {tidyName(item.payoutAccount.accountName)}
                          </div>
                          <div className="whitespace-nowrap text-[11px] text-neutral-500">
                            {readableProvider(item.payoutAccount.provider)} · {item.payoutAccount.accountNumber}
                          </div>
                        </td>
                        <td className="whitespace-nowrap px-3 py-3 text-right font-semibold tabular-nums text-neutral-900">
                          {money(item.amount, item.currency)}
                        </td>
                        <td className="whitespace-nowrap px-3 py-3 text-neutral-700">
                          <div>{eatDate(item.createdAt)}</div>
                          <div className="text-[11px] text-neutral-500">{eatTime(item.createdAt)} EAT</div>
                        </td>
                        <td className="whitespace-nowrap px-3 py-3 pr-5 text-right" onClick={(e) => e.stopPropagation()}>
                          <div className="inline-flex flex-nowrap items-center justify-end gap-1.5">
                            {item.status === "REQUESTED" && (
                              <button type="button" disabled={!!busy} onClick={() => void runAction(item.id, "approve")} className={rowActionClass}>
                                {busy === `approve-${item.id}` ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <BadgeCheck className="h-3.5 w-3.5" />}
                                Approve
                              </button>
                            )}
                            {item.status === "APPROVED" && (item.releaseLane === "AUTO" ? (
                              <span
                                className="inline-flex items-center gap-1 text-[11px] font-semibold text-teal-700"
                                title="The release worker batches and authorizes this under the daily automatic limit. No admin step is needed."
                              >
                                <Zap className="h-3.5 w-3.5" />
                                Batches automatically
                              </span>
                            ) : (
                              <span className="text-[11px] font-semibold text-neutral-500">Awaiting next batch</span>
                            ))}
                            {(item.status === "BATCHED" || item.status === "AUTHORIZED") && item.batchId && (
                              <Link href={recordHref("disbursement-batch", item.batchId)} className={`${rowActionClass} no-underline`}>
                                <Layers className="h-3.5 w-3.5" />
                                Batch
                              </Link>
                            )}
                            {item.status === "SECURITY_REVIEW" && (
                              <Link href="/admin/disbursements/security-review" className={`${rowActionClass} !border-red-200 !bg-red-50 !text-red-700 no-underline`}>
                                <ShieldAlert className="h-3.5 w-3.5" />
                                Review
                              </Link>
                            )}
                            {["SUBMITTED", "PROCESSING"].includes(item.status) && (
                              <button
                                type="button"
                                disabled={!!busy}
                                onClick={() => void runAction(item.id, "check-status")}
                                className={rowActionClass}
                                title="Ask AzamPay for this payout's result now"
                              >
                                {busy === `check-status-${item.id}` ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
                                Check status
                              </button>
                            )}
                            {/* A failed owner withdrawal gives its balance back to the owner, who
                                confirms a new withdrawal with their own code. Re-requesting the old
                                one is refused by the server, so do not offer it. */}
                            {item.status === "FAILED" && item.sourceType === "OWNER_WITHDRAWAL" && (
                              <span
                                className="inline-flex max-w-[170px] items-center gap-1 text-[11px] font-semibold leading-4 text-neutral-500"
                                title="Nothing was sent. The amount went back to the owner's ready balance, and the owner withdraws again from their account."
                              >
                                <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
                                Balance returned. Owner withdraws again.
                              </span>
                            )}
                            {item.status === "FAILED" && item.sourceType !== "OWNER_WITHDRAWAL" && (
                              <button
                                type="button"
                                disabled={!!busy}
                                onClick={() => reRequest(item)}
                                className={rowActionClass}
                                title="Prefill a new request from this failed payout"
                              >
                                <RefreshCw className="h-3.5 w-3.5" />
                                Re-request
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>

                      {expanded && (
                        <tr>
                          <td colSpan={6} className="border-0 border-b border-solid border-neutral-100 bg-neutral-50/70 px-5 py-4">
                            <div className={`mb-3 flex items-start gap-2.5 rounded-xl border border-solid px-3 py-2.5 text-xs ${item.releaseLane === "AUTO" ? "border-teal-200 bg-teal-50/70 text-teal-900" : "border-neutral-200 bg-white text-neutral-600"}`}>
                              <LaneBadge lane={item.releaseLane} size="md" />
                              <span className="leading-5">
                                {item.releaseLane === "AUTO"
                                  ? "The owner confirmed this withdrawal with a one-time code and it passed the automatic checks (first payout, daily limit, risk, open recoveries), so the system approved it. The release worker batches and authorizes it under the daily cap; admins only step in if it fails or goes to security review."
                                  : "A person approves and batches this payout from this queue."}
                              </span>
                            </div>
                            {detailLoading ? (
                              <div className="flex items-center gap-2 text-xs text-neutral-500">
                                <Loader2 className="h-4 w-4 animate-spin" /> Loading event history…
                              </div>
                            ) : !detail || detail.id !== item.id ? (
                              <p className="m-0 text-xs text-neutral-500">Could not load event history.</p>
                            ) : !detail.events || detail.events.length === 0 ? (
                              <p className="m-0 text-xs text-neutral-500">No provider events yet.</p>
                            ) : (
                              <EventTimeline events={detail.events} payout={item} />
                            )}
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        <div className="flex flex-col gap-3 border-t border-neutral-100 p-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2 text-xs text-neutral-500">
            <span>
              {total === 0 ? "No results" : `Showing ${rangeStart}-${rangeEnd} of ${total}`}
            </span>
            <select
              value={pageSize}
              onChange={(e) => setFilterPageSize(Number(e.target.value))}
              className="min-h-8 rounded-lg border border-neutral-200 bg-white px-2 text-xs text-neutral-700 outline-none focus:border-emerald-400"
              aria-label="Rows per page"
            >
              {PAGE_SIZES.map((size) => (
                <option key={size} value={size}>
                  {size} / page
                </option>
              ))}
            </select>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={page <= 1 || loading}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className={`${actionClass} h-8 px-2.5`}
              aria-label="Previous page"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <span className="text-xs font-bold text-neutral-700">
              Page {page} of {totalPages}
            </span>
            <button
              type="button"
              disabled={page >= totalPages || loading}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className={`${actionClass} h-8 px-2.5`}
              aria-label="Next page"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}

/**
 * useSearchParams() must sit under a Suspense boundary in the App Router,
 * otherwise the route de-opts to a client-render bailout and the server
 * prerender diverges from the client hydration (seen as a disabled-attribute
 * hydration mismatch on the header buttons). The boundary keeps SSR and the
 * client in agreement.
 */
export default function AdminDisbursementsPage() {
  return (
    <Suspense fallback={null}>
      <DisbursementsView />
    </Suspense>
  );
}
