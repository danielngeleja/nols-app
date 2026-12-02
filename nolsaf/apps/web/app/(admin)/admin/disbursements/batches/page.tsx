"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  BellRing, CheckCircle2, ChevronRight, Clock3, Layers, Loader2, PlusCircle, RefreshCw, ShieldAlert, ShieldCheck, X, Zap,
} from "lucide-react";
import apiClient from "@/lib/apiClient";
import { useAdminHref } from "@/lib/adminRecordRefs";

type BatchListItem = {
  id: number;
  batchReference: string;
  status: string;
  totalAmount: string;
  currency: string;
  itemCount: number;
  createdAt: string;
  authorizedAt: string | null;
  formedBy: { id: number; name: string | null; email: string | null } | null;
  authorizedBy: { id: number; name: string | null; email: string | null } | null;
  _count: { items: number };
  /** MANUAL: formed and released by admins. AUTO: formed and authorized by the system under the daily limit. */
  mode?: "MANUAL" | "AUTO";
};

type ReadyPayout = {
  id: number;
  externalReferenceId: string;
  amount: number;
  currency: string;
  sourceType: string;
  approvedAt: string | null;
  riskLevel: string | null;
  payoutAccount: { accountName: string; provider: string; accountNumber: string } | null;
};

type ReadyToBatch = {
  count: number;
  amount: number;
  oldestApprovedAt: string | null;
  autoWaiting: number;
  preview: ReadyPayout[];
};

const EMPTY_READY: ReadyToBatch = { count: 0, amount: 0, oldestApprovedAt: null, autoWaiting: 0, preview: [] };

function money(value: string | number, currency: string) {
  if (currency === "MIXED") return `${currency} ${Number(value).toLocaleString("en-US", { maximumFractionDigits: 2 })}`;
  return `${currency === "TZS" ? "TSh" : currency} ${Number(value).toLocaleString("en-US", { maximumFractionDigits: 2 })}`;
}

function actorLabel(actor: { name: string | null; email: string | null } | null) {
  if (!actor) return "n/a";
  return actor.name || actor.email || "Unknown";
}

function errorMessage(cause: any, fallback: string) {
  if (cause?.response?.data?.require2fa) {
    return "Finance OTP verification is required. Complete it in the verification panel, then retry.";
  }
  return cause?.response?.data?.error || fallback;
}

const eat = (iso: string) =>
  `${new Date(iso).toLocaleString("en-GB", { timeZone: "Africa/Dar_es_Salaam", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })} EAT`;

/** "12 min", "3 h", "2 days". */
function waitedFor(iso: string | null) {
  if (!iso) return "";
  const minutes = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 60_000));
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return `${hours} h`;
  return `${Math.floor(hours / 24)} days`;
}

const NETWORK: Record<string, string> = {
  vodacom: "M-Pesa", mpesa: "M-Pesa", tigo: "Mixx by Yas", yas: "Mixx by Yas", mixx: "Mixx by Yas",
  airtel: "Airtel Money", halotel: "HaloPesa", halopesa: "HaloPesa", azampesa: "AzamPesa",
};
const network = (provider: string) => NETWORK[String(provider || "").toLowerCase()] || provider || "Unknown";

const SOURCE: Record<string, string> = {
  OWNER_INVOICE: "Owner invoice", OWNER_WITHDRAWAL: "Owner withdrawal", TOUR_BOOKING: "Tour balance", TOUR_ADVANCE: "Tour advance",
  DRIVER_TRIP: "Driver trip", SALES_PAYOUT: "Sales payout", TENANCY: "Long-stay first month", EVENT_HIRE: "Event hire",
};
const source = (type: string) => SOURCE[type] || type.replace(/_/g, " ").toLowerCase();

const titleCase = (name: string) => name.toLowerCase().replace(/\b([a-z])/g, (letter) => letter.toUpperCase());

const STAGE: Record<string, { label: string; hint: string; tone: string; dot: string }> = {
  DRAFT: { label: "Needs release", hint: "Formed, waiting for a finance approver", tone: "bg-amber-50 text-amber-800 ring-amber-200", dot: "bg-amber-500" },
  AUTHORIZED: { label: "Released", hint: "Queued for AzamPay", tone: "bg-sky-50 text-sky-800 ring-sky-200", dot: "bg-sky-500" },
  PROCESSING: { label: "Sending", hint: "AzamPay is paying out", tone: "bg-sky-50 text-sky-800 ring-sky-200", dot: "bg-sky-500" },
  COMPLETED: { label: "Completed", hint: "Every payout settled", tone: "bg-emerald-50 text-emerald-800 ring-emerald-200", dot: "bg-emerald-500" },
  SECURITY_REVIEW: { label: "Security review", hint: "Frozen by an integrity check", tone: "bg-rose-50 text-rose-800 ring-rose-200", dot: "bg-rose-500" },
  ABANDONED: { label: "Closed", hint: "Cleared and re-queued", tone: "bg-neutral-100 text-neutral-600 ring-neutral-200", dot: "bg-neutral-400" },
};
const stageOf = (status: string) =>
  STAGE[status] ?? { label: status.replace(/_/g, " ").toLowerCase(), hint: "", tone: "bg-neutral-100 text-neutral-600 ring-neutral-200", dot: "bg-neutral-400" };

const RISK_TONE: Record<string, string> = {
  LOW: "bg-neutral-100 text-neutral-600 ring-neutral-200",
  MEDIUM: "bg-amber-50 text-amber-800 ring-amber-200",
  HIGH: "bg-rose-50 text-rose-700 ring-rose-200",
  CRITICAL: "bg-rose-50 text-rose-700 ring-rose-200",
};

const cell = "border-0 border-b border-solid border-neutral-200 px-3 py-3 align-middle";
const head = "border-0 border-b border-solid border-neutral-300 bg-neutral-100 px-3 py-2.5 text-left text-[11px] font-bold uppercase tracking-wide text-neutral-600 whitespace-nowrap";

export default function DisbursementBatchesPage() {
  const recordHref = useAdminHref();
  const [batches, setBatches] = useState<BatchListItem[]>([]);
  const [ready, setReady] = useState<ReadyToBatch>(EMPTY_READY);
  const [abandonedCount, setAbandonedCount] = useState(0);
  // Closed shells are hidden by default so they never compete with live
  // batches for the 100 rows the API returns.
  const [showAbandoned, setShowAbandoned] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [forming, setForming] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [arrival, setArrival] = useState<{ added: number; amount: number } | null>(null);
  const [tab, setTab] = useState("");
  const lastReady = useRef<number | null>(null);

  const load = useCallback(async (silent = false) => {
    if (silent) setRefreshing(true);
    else { setLoading(true); setError(""); }
    try {
      const response = await apiClient.get("/api/admin/disbursements/batches", {
        params: showAbandoned ? { status: "ABANDONED" } : undefined,
      });
      setBatches(response.data?.batches || []);
      setAbandonedCount(response.data?.abandonedCount || 0);
      const next: ReadyToBatch = { ...EMPTY_READY, ...(response.data?.readyToBatch || {}) };
      // Approvals land here silently from other screens; say when new ones arrive.
      if (lastReady.current !== null && next.count > lastReady.current) {
        setArrival({ added: next.count - lastReady.current, amount: next.amount });
      }
      lastReady.current = next.count;
      setReady(next);
    } catch (cause: any) {
      if (!silent) setError(errorMessage(cause, "Could not load batches."));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [showAbandoned]);

  useEffect(() => { void load(); }, [load]);

  // Keep watching for new approvals and batch progress while the tab is open.
  useEffect(() => {
    const timer = window.setInterval(() => {
      if (typeof document !== "undefined" && document.hidden) return;
      if (forming) return;
      void load(true);
    }, 30_000);
    return () => window.clearInterval(timer);
  }, [load, forming]);

  const formBatch = async () => {
    setForming(true);
    setError("");
    setNotice("");
    setArrival(null);
    // A new batch is live work, so never leave the operator staring at the
    // closed-shell view after forming one.
    setShowAbandoned(false);
    try {
      const response = await apiClient.post("/api/admin/disbursements/batches");
      // One batch per currency: currencies are never mixed, because a mixed
      // total is a meaningless figure to ask a human to authorize.
      const formed: Array<{ batchReference: string; itemCount: number; currency: string }> = response.data?.batches || [];
      const excluded = response.data?.excluded || [];
      const deferred = response.data?.deferred || [];

      const tail =
        (excluded.length ? ` ${excluded.length} held back to security review.` : "") +
        (deferred.length ? ` ${deferred.length} did not fit the batch limits and wait for the next batch.` : "");

      if (formed.length) {
        setNotice(
          `Formed ${formed.map((b) => `${b.batchReference} (${b.itemCount} ${b.itemCount === 1 ? "payout" : "payouts"}, ${b.currency})`).join(", ")}. Open it to release.` + tail
        );
        setTab("DRAFT");
      } else if (excluded.length || deferred.length) {
        setNotice(`No batch formed.${tail}`);
      } else {
        setNotice("No approved payouts are waiting to be batched right now.");
      }
      lastReady.current = null;
      await load();
    } catch (cause: any) {
      setError(errorMessage(cause, "Could not form a batch."));
    } finally {
      setForming(false);
    }
  };

  const byStatus = (statuses: string[]) => batches.filter((b) => statuses.includes(b.status));
  const sumOf = (list: BatchListItem[]) => {
    const byCurrency = new Map<string, number>();
    for (const b of list) byCurrency.set(b.currency, (byCurrency.get(b.currency) ?? 0) + Number(b.totalAmount || 0));
    return [...byCurrency.entries()].map(([currency, value]) => money(value, currency)).join(" + ") || "Nothing";
  };
  const waiting = byStatus(["DRAFT"]);
  const sending = byStatus(["AUTHORIZED", "PROCESSING"]);
  const review = byStatus(["SECURITY_REVIEW"]);
  const done = byStatus(["COMPLETED"]);

  const tabs = [
    { key: "", label: "All active", items: batches },
    { key: "DRAFT", label: "Needs release", items: waiting },
    { key: "SENDING", label: "Sending", items: sending },
    { key: "SECURITY_REVIEW", label: "Security review", items: review },
    { key: "COMPLETED", label: "Completed", items: done },
  ];
  const shown = showAbandoned ? batches : (tabs.find((t) => t.key === tab)?.items ?? batches);
  const oldestHours = ready.oldestApprovedAt ? (Date.now() - new Date(ready.oldestApprovedAt).getTime()) / 3_600_000 : 0;

  return (
    <div id="disbursement-batches" className="w-full min-w-0 space-y-4">
      <style>{`#disbursement-batches, #disbursement-batches * { box-sizing: border-box; }`}</style>

      {/* Dark band: what is waiting to be batched, and the one action that does it. */}
      <section className="overflow-hidden rounded-xl bg-[#012a26] text-white">
        <div className="flex flex-col gap-5 px-5 py-5 sm:px-6 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex min-w-0 items-start gap-3.5">
            <span className="grid h-11 w-11 shrink-0 place-items-center rounded-lg bg-white/[0.08] text-[#5eead4] ring-1 ring-inset ring-white/10"><Layers className="h-5 w-5" aria-hidden /></span>
            <div className="min-w-0">
              <p className="m-0 text-[10.5px] font-bold uppercase tracking-[0.16em] text-[#5eead4]">Disbursement batches</p>
              <h1 className="m-0 mt-0.5 text-xl font-bold tracking-tight sm:text-2xl">
                {loading ? "Batches" : ready.count > 0
                  ? `${ready.count} approved ${ready.count === 1 ? "payout is" : "payouts are"} waiting for a batch`
                  : "Nothing is waiting to be batched"}
              </h1>
              <p className="m-0 mt-1 text-xs text-white/65 sm:text-sm">
                {loading ? "Loading what is waiting." : ready.count > 0
                  ? <>
                      <b className="text-white">{money(ready.amount, "TZS")}</b> ready. Oldest approved {waitedFor(ready.oldestApprovedAt)} ago.
                      Nothing is sent until you form a batch and release it.
                    </>
                  : "New approvals appear here and in your notifications. Form, release with a one-time code, then AzamPay pays."}
              </p>
              {ready.autoWaiting > 0 && (
                <p className="m-0 mt-1.5 inline-flex items-center gap-1 text-[11px] text-white/55">
                  <Zap className="h-3 w-3 text-[#5eead4]" aria-hidden /> {ready.autoWaiting} automatic {ready.autoWaiting === 1 ? "payout waits" : "payouts wait"} for the system&apos;s next batch. No action needed.
                </p>
              )}
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <button type="button" onClick={() => void load(true)} disabled={loading || refreshing} aria-label="Refresh batches" title="Refresh" className="grid h-10 w-10 cursor-pointer place-items-center rounded-lg border border-solid border-white/15 bg-transparent text-white/80 hover:bg-white/[0.06] disabled:opacity-40">
              <RefreshCw className={`h-4 w-4 ${refreshing ? "animate-spin" : ""}`} aria-hidden />
            </button>
            <button
              type="button"
              disabled={forming || loading || ready.count === 0}
              onClick={() => void formBatch()}
              className="inline-flex h-10 cursor-pointer items-center gap-1.5 rounded-lg border-0 bg-[#5eead4] px-4 text-sm font-bold text-[#012a26] [font-family:inherit] hover:bg-[#8ff3e1] disabled:cursor-not-allowed disabled:bg-white/10 disabled:text-white/45"
            >
              {forming ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <PlusCircle className="h-4 w-4" aria-hidden />}
              {ready.count > 0 ? `Form batch (${ready.count})` : "Form batch"}
            </button>
          </div>
        </div>
        <div className="grid grid-cols-2 border-0 border-t border-solid border-white/10 lg:grid-cols-5">
          {[
            { label: "Ready to batch", value: ready.count, sub: ready.count ? money(ready.amount, "TZS") : "None waiting", tone: ready.count ? "text-[#5eead4]" : "text-white", tab: null as string | null },
            { label: "Needs release", value: waiting.length, sub: waiting.length ? sumOf(waiting) : "None right now", tone: waiting.length ? "text-amber-300" : "text-white", tab: "DRAFT" },
            { label: "Sending now", value: sending.length, sub: sending.length ? sumOf(sending) : "None right now", tone: "text-white", tab: "SENDING" },
            { label: "Security review", value: review.length, sub: review.length ? sumOf(review) : "None right now", tone: review.length ? "text-rose-300" : "text-white", tab: "SECURITY_REVIEW" },
            { label: "Completed", value: done.length, sub: done.length ? sumOf(done) : "None yet", tone: "text-white", tab: "COMPLETED" },
          ].map((stat, index) => {
            const active = stat.tab !== null && tab === stat.tab && !showAbandoned;
            return (
              <button
                key={stat.label}
                type="button"
                onClick={() => {
                  if (stat.tab === null) document.getElementById("ready-to-batch")?.scrollIntoView({ behavior: "smooth", block: "start" });
                  else { setShowAbandoned(false); setTab(active ? "" : stat.tab); }
                }}
                className={`cursor-pointer border-0 border-solid border-white/10 px-5 py-3.5 text-left [font-family:inherit] transition sm:px-6 ${active ? "bg-white/[0.08]" : "bg-transparent hover:bg-white/[0.04]"} ${index > 0 ? "border-l" : ""} ${index >= 2 ? "border-t lg:border-t-0" : ""} ${index === 2 ? "border-l-0 lg:border-l" : ""}`}
              >
                <span className="block text-[10.5px] font-bold uppercase tracking-[0.12em] text-white/50">{stat.label}</span>
                <span className={`mt-0.5 block text-lg font-extrabold tabular-nums ${stat.tone}`}>{loading ? "…" : stat.value}</span>
                <p className="m-0 truncate text-[11px] text-white/50">{loading ? "" : stat.sub}</p>
              </button>
            );
          })}
        </div>
      </section>

      {/* New approvals that arrived while this page was open. */}
      {arrival && (
        <div className="flex items-center gap-3 rounded-lg border border-solid border-[#5eead4] bg-[#ecfdf8] px-4 py-3 text-sm text-[#012a26]" role="status">
          <BellRing className="h-4 w-4 shrink-0 text-[#02665e]" aria-hidden />
          <span className="min-w-0 flex-1">
            <b>{arrival.added} new approved {arrival.added === 1 ? "payout" : "payouts"}</b> just arrived. {ready.count} now {ready.count === 1 ? "waits" : "wait"} for a batch ({money(arrival.amount, "TZS")}).
          </span>
          <button type="button" disabled={forming} onClick={() => void formBatch()} className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-md border-0 bg-[#02665e] px-3 text-xs font-bold text-white [font-family:inherit] hover:bg-[#014d47] disabled:opacity-50">
            Form batch
          </button>
          <button type="button" onClick={() => setArrival(null)} aria-label="Dismiss" className="grid h-8 w-8 cursor-pointer place-items-center rounded-md border-0 bg-transparent text-neutral-500 hover:bg-white">
            <X className="h-4 w-4" aria-hidden />
          </button>
        </div>
      )}

      {error && <div className="rounded-lg border border-solid border-red-200 bg-red-50 p-3.5 text-sm font-medium text-red-700">{error}</div>}
      {notice && (
        <div className="flex items-start gap-2 rounded-lg border border-solid border-emerald-200 bg-emerald-50 p-3.5 text-sm font-medium text-emerald-800">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden /><span className="min-w-0 flex-1">{notice}</span>
          <button type="button" onClick={() => setNotice("")} aria-label="Dismiss" className="grid h-6 w-6 cursor-pointer place-items-center rounded border-0 bg-transparent text-emerald-700 hover:bg-white">
            <X className="h-3.5 w-3.5" aria-hidden />
          </button>
        </div>
      )}

      {/* The payouts the next batch would pick up. */}
      {!loading && ready.count > 0 && (
        <section id="ready-to-batch" className="overflow-hidden rounded-xl border border-solid border-neutral-200 bg-white">
          <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 sm:px-5">
            <div>
              <h2 className="m-0 text-[15px] font-bold text-neutral-950">Ready to batch</h2>
              <p className="m-0 mt-0.5 text-xs text-neutral-500">Approved by an admin, oldest first. Forming re-checks every account and holds back anything that changed.</p>
            </div>
            {oldestHours >= 24 && (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-50 px-2.5 py-1 text-[11px] font-bold text-amber-800 ring-1 ring-inset ring-amber-200">
                <Clock3 className="h-3.5 w-3.5" aria-hidden /> Oldest has waited {waitedFor(ready.oldestApprovedAt)}
              </span>
            )}
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] border-collapse text-sm">
              <thead>
                <tr>
                  <th className={`${head} pl-4 sm:pl-5`}>Payee</th>
                  <th className={head}>Network</th>
                  <th className={head}>For</th>
                  <th className={head}>Approved</th>
                  <th className={head}>Risk</th>
                  <th className={`${head} pr-4 text-right sm:pr-5`}>Amount</th>
                </tr>
              </thead>
              <tbody>
                {ready.preview.map((item, index) => (
                  <tr key={item.id} className={`${index % 2 ? "bg-neutral-50/60" : "bg-white"} text-neutral-800`}>
                    <td className={`${cell} pl-4 sm:pl-5`}>
                      <p className="m-0 font-bold text-neutral-900">{item.payoutAccount ? titleCase(item.payoutAccount.accountName || "Unnamed") : "No account"}</p>
                      <p className="m-0 mt-0.5 font-mono text-[11px] text-neutral-500">{item.payoutAccount?.accountNumber || ""}</p>
                    </td>
                    <td className={`${cell} whitespace-nowrap`}>{item.payoutAccount ? network(item.payoutAccount.provider) : "-"}</td>
                    <td className={`${cell} whitespace-nowrap text-[13px]`}>{source(item.sourceType)}</td>
                    <td className={`${cell} whitespace-nowrap text-[13px]`}>
                      {item.approvedAt ? <>{waitedFor(item.approvedAt)} ago<span className="block text-[11px] text-neutral-500">{eat(item.approvedAt)}</span></> : "-"}
                    </td>
                    <td className={cell}>
                      {item.riskLevel
                        ? <span className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-bold ring-1 ring-inset ${RISK_TONE[item.riskLevel] || RISK_TONE.LOW}`}>{item.riskLevel}</span>
                        : <span className="text-xs text-neutral-400">Scored at forming</span>}
                    </td>
                    <td className={`${cell} whitespace-nowrap pr-4 text-right text-[15px] font-bold tabular-nums text-neutral-950 sm:pr-5`}>{money(item.amount, item.currency)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="bg-neutral-100">
                  <td colSpan={5} className="px-3 py-2.5 pl-4 text-right text-[11px] font-bold uppercase tracking-wide text-neutral-600 sm:pl-5">
                    {ready.count > ready.preview.length ? `Showing ${ready.preview.length} of ${ready.count} · total of all` : "Total"}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2.5 pr-4 text-right text-[15px] font-bold tabular-nums text-neutral-950 sm:pr-5">{money(ready.amount, "TZS")}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        </section>
      )}

      {/* Every batch, newest first. */}
      <section className="overflow-hidden rounded-xl border border-solid border-neutral-200 bg-white">
        <div className="flex flex-wrap items-center justify-between gap-2 border-0 border-b border-solid border-neutral-100 px-3 sm:px-4">
          <div className="flex gap-1 overflow-x-auto" role="tablist">
            {showAbandoned ? (
              <span className="-mb-px inline-flex h-11 items-center border-0 border-b-2 border-solid border-neutral-700 px-3 text-sm font-semibold text-neutral-800">Closed batches</span>
            ) : (
              tabs.map((item) => {
                const active = tab === item.key;
                return (
                  <button key={item.key || "all"} type="button" role="tab" aria-selected={active} onClick={() => setTab(item.key)}
                    className={`-mb-px inline-flex h-11 cursor-pointer items-center gap-2 whitespace-nowrap border-0 border-b-2 border-solid bg-transparent px-3 text-sm font-semibold [font-family:inherit] ${active ? "border-[#02665e] text-[#02665e]" : "border-transparent text-neutral-500 hover:text-neutral-800"}`}>
                    {item.label}
                    <span className={`rounded-full px-1.5 text-[11px] font-bold tabular-nums ${active ? "bg-[#02665e] text-white" : "bg-neutral-100 text-neutral-500"}`}>{item.items.length}</span>
                  </button>
                );
              })
            )}
          </div>
          {(abandonedCount > 0 || showAbandoned) && (
            <button type="button" onClick={() => setShowAbandoned((previous) => !previous)} disabled={loading} className="cursor-pointer border-0 bg-transparent p-0 text-xs font-bold text-[#02665e] [font-family:inherit] hover:underline disabled:opacity-40">
              {showAbandoned ? "Back to active batches" : `Show ${abandonedCount} closed`}
            </button>
          )}
        </div>

        {loading ? (
          <div className="space-y-2 p-4">{[0, 1, 2].map((i) => <div key={i} className="h-12 animate-pulse rounded-lg bg-neutral-50" />)}</div>
        ) : shown.length === 0 ? (
          <div className="flex flex-col items-center px-6 py-10 text-center">
            <span className="grid h-11 w-11 place-items-center rounded-lg bg-neutral-100 text-neutral-500"><ShieldCheck className="h-5 w-5" aria-hidden /></span>
            <p className="m-0 mt-3 text-sm font-bold text-neutral-900">
              {showAbandoned ? "No closed batches" : tab === "DRAFT" ? "No batch is waiting for release" : tab ? "Nothing here right now" : "No batches yet"}
            </p>
            <p className="m-0 mt-1 max-w-md text-xs leading-5 text-neutral-500">
              {showAbandoned
                ? "No frozen batch has been fully cleared out."
                : ready.count > 0
                  ? `${ready.count} approved ${ready.count === 1 ? "payout is" : "payouts are"} ready. Form a batch to group them for release.`
                  : "Approve payouts in the Queue. They show up here, and you get a notification, as soon as they are ready to batch."}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[860px] border-collapse text-sm">
              <thead>
                <tr>
                  <th className={`${head} pl-4 sm:pl-5`}>Batch</th>
                  <th className={head}>Status</th>
                  <th className={head}>Formed</th>
                  <th className={head}>Released by</th>
                  <th className={`${head} text-right`}>Payouts</th>
                  <th className={`${head} text-right`}>Total</th>
                  <th className={`${head} w-10 pr-4`} />
                </tr>
              </thead>
              <tbody>
                {shown.map((batch, index) => {
                  const stage = stageOf(batch.status);
                  const href = recordHref("disbursement-batch", batch.id);
                  const releasedBy = batch.mode === "AUTO"
                    ? (batch.authorizedAt ? "System" : "Waiting for daily limit")
                    : batch.authorizedBy ? actorLabel(batch.authorizedBy) : batch.status === "DRAFT" ? "Not yet" : "-";
                  return (
                    <tr key={batch.id} className={`${index % 2 ? "bg-neutral-50/60" : "bg-white"} group transition hover:bg-[#02665e]/[0.04]`}>
                      <td className={`${cell} pl-4 sm:pl-5`}>
                        <Link href={href} className="no-underline">
                          <span className="flex flex-wrap items-center gap-2">
                            <span className="font-mono text-[13px] font-bold text-neutral-950 group-hover:text-[#02665e]">{batch.batchReference}</span>
                            {batch.mode === "AUTO" && <span className="rounded bg-[#02665e]/10 px-1.5 py-0.5 text-[10px] font-bold text-[#02665e]" title="Formed and authorized by the system under the daily automatic payout limit">Automatic</span>}
                          </span>
                        </Link>
                      </td>
                      <td className={cell}>
                        <span className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-bold ring-1 ring-inset ${stage.tone}`}>
                          <span className={`h-1.5 w-1.5 rounded-full ${stage.dot}`} aria-hidden />{stage.label}
                        </span>
                        {batch.status === "SECURITY_REVIEW" && <ShieldAlert className="ml-1.5 inline h-3.5 w-3.5 text-rose-600" aria-hidden />}
                      </td>
                      <td className={`${cell} whitespace-nowrap text-[13px]`}>
                        {eat(batch.createdAt)}
                        <span className="block text-[11px] text-neutral-500">by {batch.mode === "AUTO" ? "System" : actorLabel(batch.formedBy)}</span>
                      </td>
                      <td className={`${cell} whitespace-nowrap text-[13px]`}>
                        {releasedBy}
                        {batch.authorizedAt && <span className="block text-[11px] text-neutral-500">{eat(batch.authorizedAt)}</span>}
                      </td>
                      <td className={`${cell} text-right font-bold tabular-nums`}>{batch._count.items}</td>
                      <td className={`${cell} whitespace-nowrap text-right text-[15px] font-bold tabular-nums text-neutral-950`}>{money(batch.totalAmount, batch.currency)}</td>
                      <td className={`${cell} pr-4 text-right`}>
                        <Link href={href} aria-label={`Open ${batch.batchReference}`} className="inline-flex text-neutral-300 no-underline group-hover:text-[#02665e]">
                          {batch.status === "DRAFT" && batch.mode !== "AUTO"
                            ? <span className="whitespace-nowrap rounded-md bg-[#02665e] px-2.5 py-1 text-[11px] font-bold text-white">Release</span>
                            : <ChevronRight className="h-4 w-4" aria-hidden />}
                        </Link>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
