"use client";

import { type ReactNode, useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle, CheckCircle2, ChevronRight, Clock3, KeyRound, Loader2, LockKeyhole, RefreshCw, Search,
  ShieldAlert, SlidersHorizontal, Wallet, Zap,
} from "lucide-react";
import apiClient from "@/lib/apiClient";
import DisbursementModal from "../_components/DisbursementModal";

/**
 * Owner payouts (docs/OWNER_PAYOUT_WITHDRAWAL_PLAN.md): the payout date lock
 * across all owners. Shows each stay's stage in the same words owners see,
 * why a payout is on hold or waiting, and which lane a withdrawal took
 * (Automatic: sent by the system under the daily limit; Admin: paid through
 * the normal queue). Read only: holds clear through cancellations and
 * security review, money moves through the Queue and Batches.
 */

type Stage = "UNLOCKING" | "WAITING" | "ON_HOLD" | "READY" | "PROCESSING" | "SENDING" | "UNDER_REVIEW" | "PAID" | "SETTLED" | "CANCELLED";

type OwnerPayout = {
  id: number;
  status: string;
  ownerId: number;
  withdrawalOtpLockedAt: string | null;
  stage: Stage;
  handoffStatus: string | null;
  handoffAttempts: number | null;
  handoffError: string | null;
  handoffPayoutAccountId: number | null;
  handoffPlannedDeduction: string | number | null;
  ownerName: string | null;
  propertyTitle: string | null;
  guestName: string | null;
  checkIn: string;
  checkOut: string;
  bookingReference: string;
  claimNumber: string | null;
  amount: string | number | null;
  partialPaidAmount: number;
  partialInProgressAmount: number;
  recoveryDeducted: number;
  rule: string;
  releaseAt: string;
  availableAt: string | null;
  reason: string | null;
  lane: "AUTO" | "MANUAL" | "OFFSET" | null;
  releasedAt: string | null;
  paidAt: string | null;
  updatedAt: string;
};
type AmountReview = {
  id: number; userId: number; ownerName: string | null; totalAmount: number | string;
  destinationMasked: string; handoffAttempts: number; createdAt: string;
  allocations: Array<{ releaseId: number; invoiceId: number; bookingId: number | null; invoiceNumber: string | null;
    grossAmount: string | number; recoveryDeduction: string | number; recoveredOnInvoice: number }>;
  transfers: Array<{ id: number; status: string; amount: string | number; externalReferenceId: string; pgReferenceId: string | null }>;
};

/** Stage words match what owners see. Tone drives the pill, dot drives the scan. */
const STAGES: Record<Stage, { label: string; tone: string; dot: string }> = {
  UNLOCKING: { label: "Unlocking", tone: "bg-neutral-100 text-neutral-700 ring-neutral-200", dot: "bg-neutral-400" },
  WAITING: { label: "Waiting", tone: "bg-neutral-100 text-neutral-700 ring-neutral-200", dot: "bg-neutral-400" },
  ON_HOLD: { label: "On hold", tone: "bg-amber-50 text-amber-800 ring-amber-200", dot: "bg-amber-500" },
  READY: { label: "Ready", tone: "bg-emerald-50 text-emerald-800 ring-emerald-200", dot: "bg-emerald-500" },
  PROCESSING: { label: "Processing request", tone: "bg-sky-50 text-sky-800 ring-sky-200", dot: "bg-sky-500" },
  SENDING: { label: "Queued for payout", tone: "bg-sky-50 text-sky-800 ring-sky-200", dot: "bg-sky-500" },
  UNDER_REVIEW: { label: "Under review", tone: "bg-sky-50 text-sky-800 ring-sky-200", dot: "bg-sky-500" },
  PAID: { label: "Paid", tone: "bg-emerald-50 text-emerald-800 ring-emerald-200", dot: "bg-emerald-500" },
  SETTLED: { label: "Settled", tone: "bg-neutral-100 text-neutral-700 ring-neutral-200", dot: "bg-neutral-400" },
  CANCELLED: { label: "Cancelled", tone: "bg-rose-50 text-rose-700 ring-rose-200", dot: "bg-rose-500" },
};

const FILTERS: Array<{ key: string; label: string; stages: Stage[] }> = [
  { key: "active", label: "Active", stages: ["UNLOCKING", "WAITING", "ON_HOLD", "READY", "PROCESSING", "SENDING", "UNDER_REVIEW"] },
  { key: "hold", label: "On hold", stages: ["ON_HOLD"] },
  { key: "review", label: "In review or sending", stages: ["UNDER_REVIEW", "PROCESSING", "SENDING"] },
  { key: "ready", label: "Ready", stages: ["READY"] },
  { key: "unlocking", label: "Unlocking", stages: ["UNLOCKING", "WAITING"] },
  { key: "done", label: "Finished", stages: ["PAID", "SETTLED", "CANCELLED"] },
];

const heroButton =
  "inline-flex h-10 cursor-pointer items-center gap-1.5 rounded-lg border border-solid border-white/15 bg-transparent px-3 text-xs font-semibold text-white/85 no-underline [font-family:inherit] transition-colors hover:bg-white/[0.06] hover:text-white hover:no-underline disabled:opacity-50";
const primaryButton =
  "inline-flex h-10 cursor-pointer items-center justify-center gap-2 rounded-lg border border-solid border-[#02665e] bg-[#02665e] px-4 text-sm font-bold text-white [font-family:inherit] transition hover:bg-[#014d47] disabled:cursor-not-allowed disabled:opacity-45";
const quietButton =
  "inline-flex h-10 cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-solid border-neutral-300 bg-white px-4 text-sm font-bold text-neutral-700 [font-family:inherit] transition hover:bg-neutral-50 disabled:cursor-not-allowed disabled:opacity-45";
const warnButton =
  "inline-flex h-10 cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-solid border-amber-400 bg-white px-4 text-sm font-bold text-amber-900 [font-family:inherit] transition hover:bg-amber-50 disabled:cursor-not-allowed disabled:opacity-45";
const fieldClass =
  "mt-1.5 block w-full rounded-lg border border-solid border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-900 outline-none [font-family:inherit] focus:border-[#02665e] focus:ring-2 focus:ring-[#02665e]/15";
const labelClass = "block text-[13px] font-bold text-neutral-800";

const cell = "border-0 border-b border-solid border-neutral-200 px-3 py-3 align-top";
const head = "border-0 border-b border-solid border-neutral-300 bg-neutral-100 px-3 py-2.5 text-left text-[11px] font-bold uppercase tracking-wide text-neutral-600 whitespace-nowrap";

function tzs(value: string | number | null) {
  return `TSh ${Math.round(Number(value ?? 0)).toLocaleString("en-US")}`;
}

function eat(iso: string | null, withTime = true) {
  if (!iso) return "";
  return `${new Date(iso).toLocaleString("en-GB", {
    day: "2-digit",
    month: "short",
    ...(withTime ? { hour: "2-digit", minute: "2-digit" } : {}),
    timeZone: "Africa/Dar_es_Salaam",
  })}${withTime ? " EAT" : ""}`;
}

function detail(p: OwnerPayout): string {
  switch (p.stage) {
    case "UNLOCKING":
      return p.rule === "CHECKIN_CONFIRMED" ? `Awaiting payout checks since ${eat(p.releaseAt)}` : `Unlocks ${eat(p.releaseAt)}`;
    case "WAITING":
    case "ON_HOLD":
      return p.reason ?? "No reason recorded";
    case "READY":
      return `Ready since ${eat(p.availableAt ?? p.releaseAt)}. Owner has not withdrawn yet.`;
    case "PROCESSING":
      return "Owner confirmed the withdrawal; queue handoff is in progress";
    case "SENDING":
      return "Withdrawal queued for payout; provider delivery is not yet confirmed";
    case "UNDER_REVIEW":
      return p.reason ? `Finance review: ${p.reason}` : "In the admin queue";
    case "PAID":
      return `Paid ${eat(p.paidAt ?? p.releasedAt)}`;
    case "SETTLED":
      return "Used in full to recover an earlier refund";
    case "CANCELLED":
      return p.reason ?? "Booking cancelled or claim rejected";
  }
}

function initials(name: string | null) {
  const parts = String(name || "Owner").trim().split(/\s+/);
  return ((parts[0]?.[0] ?? "") + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase();
}

function LaneBadge({ lane }: { lane: OwnerPayout["lane"] }) {
  if (!lane) return <span className="text-xs text-neutral-400">Not withdrawn</span>;
  const map = {
    AUTO: { label: "Automatic", cls: "bg-[#02665e]/10 text-[#02665e]", icon: <Zap className="h-3 w-3" /> },
    MANUAL: { label: "Admin", cls: "bg-neutral-100 text-neutral-700", icon: null },
    OFFSET: { label: "Recovery offset", cls: "bg-neutral-100 text-neutral-600", icon: null },
  } as const;
  const m = map[lane];
  return <span className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold ${m.cls}`}>{m.icon}{m.label}</span>;
}

function Facts({ rows }: { rows: Array<[string, ReactNode]> }) {
  return (
    <dl className="m-0 grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-solid border-neutral-200 bg-neutral-200 sm:grid-cols-4">
      {rows.map(([label, value]) => (
        <div key={label} className="min-w-0 bg-white px-3 py-2.5">
          <dt className="text-[11px] font-bold uppercase tracking-wide text-neutral-500">{label}</dt>
          <dd className="m-0 mt-0.5 truncate text-sm font-bold text-neutral-900">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

export default function AdminOwnerPayoutsPage() {
  const [payouts, setPayouts] = useState<OwnerPayout[]>([]);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [enabled, setEnabled] = useState(true);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [filter, setFilter] = useState("active");
  const [query, setQuery] = useState("");
  const [unlockOwner, setUnlockOwner] = useState<{ id: number; name: string } | null>(null);
  const [verifiedVia, setVerifiedVia] = useState<"PHONE" | "VIDEO" | "IN_PERSON">("PHONE");
  const [verificationNote, setVerificationNote] = useState("");
  const [supportCaseRef, setSupportCaseRef] = useState("");
  const [unlockBusy, setUnlockBusy] = useState(false);
  const [unlockMessage, setUnlockMessage] = useState("");
  const [reviewPayout, setReviewPayout] = useState<OwnerPayout | null>(null);
  const [reviewNote, setReviewNote] = useState("");
  const [reviewBusy, setReviewBusy] = useState(false);
  const [reviewMessage, setReviewMessage] = useState("");
  const [amountReviews, setAmountReviews] = useState<AmountReview[]>([]);
  const [amountReview, setAmountReview] = useState<AmountReview | null>(null);
  const [amountReviewNote, setAmountReviewNote] = useState("");
  const [amountReviewBusy, setAmountReviewBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [res, amountRes] = await Promise.all([
        apiClient.get<{ enabled: boolean; payouts: OwnerPayout[]; counts: Record<string, number> }>("/api/admin/disbursements/owner-payouts"),
        apiClient.get<{ reviews: AmountReview[] }>("/api/admin/disbursements/owner-payouts/amount-withdrawals/review"),
      ]);
      setEnabled(Boolean(res.data?.enabled));
      setPayouts(res.data?.payouts ?? []);
      setCounts(res.data?.counts ?? {});
      setAmountReviews(amountRes.data?.reviews ?? []);
    } catch (cause: any) {
      setError(cause?.response?.data?.error || "Could not load owner payouts.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const unlockWithdrawalOtp = async () => {
    if (!unlockOwner || verificationNote.trim().length < 20) return;
    setUnlockBusy(true);
    setError("");
    try {
      await apiClient.post(`/api/admin/disbursements/owner-payouts/${unlockOwner.id}/withdrawal-otp/unlock`, {
        verifiedVia, verificationNote: verificationNote.trim(), supportCaseRef: supportCaseRef.trim(),
      });
      setUnlockMessage(`${unlockOwner.name}'s withdrawal OTP is unlocked. Ask them to request a new code.`);
      setUnlockOwner(null);
      setVerificationNote("");
      setSupportCaseRef("");
      await load();
    } catch (cause: any) {
      setError(cause?.response?.data?.require2fa
        ? "Finance verification is required. Complete it in the verification panel, then try again."
        : cause?.response?.data?.error || "Could not unlock withdrawal OTP.");
    } finally {
      setUnlockBusy(false);
    }
  };

  const resolveHandoff = async (action: "RETRY" | "RESET") => {
    if (!reviewPayout || reviewNote.trim().length < 20) return;
    setReviewBusy(true);
    setError("");
    try {
      await apiClient.post(`/api/admin/disbursements/owner-payouts/${reviewPayout.id}/withdrawal-handoff/resolve`, {
        action, note: reviewNote.trim(),
      });
      setReviewMessage(action === "RETRY" ? "Withdrawal returned to the handoff queue." : "Withdrawal is available again; the owner can request a new code.");
      setReviewPayout(null);
      setReviewNote("");
      await load();
    } catch (cause: any) {
      setError(cause?.response?.data?.require2fa
        ? "Finance verification is required. Complete it in the verification panel, then try again."
        : cause?.response?.data?.error || "Could not resolve the withdrawal handoff.");
    } finally {
      setReviewBusy(false);
    }
  };

  const resolveAmountHandoff = async (action: "RETRY" | "RESET") => {
    if (!amountReview || amountReviewNote.trim().length < 20) return;
    setAmountReviewBusy(true);
    setError("");
    try {
      await apiClient.post(`/api/admin/disbursements/owner-payouts/amount-withdrawals/${amountReview.id}/handoff/resolve`, {
        action, note: amountReviewNote.trim(),
      });
      setReviewMessage(action === "RETRY" ? "Amount withdrawal returned to the handoff queue." : "Booking balances returned to the owner for a new code.");
      setAmountReview(null);
      setAmountReviewNote("");
      await load();
    } catch (cause: any) {
      setError(cause?.response?.data?.require2fa
        ? "Finance verification is required. Complete it in the verification panel, then try again."
        : cause?.response?.data?.error || "Could not resolve the amount withdrawal.");
    } finally {
      setAmountReviewBusy(false);
    }
  };

  const selected = FILTERS.find((f) => f.key === filter) ?? FILTERS[0];
  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return payouts
      .filter((p) => selected.stages.includes(p.stage))
      .filter((p) =>
        !q ||
        [p.ownerName, p.propertyTitle, p.guestName, p.claimNumber].some((v) => String(v ?? "").toLowerCase().includes(q))
      );
  }, [payouts, selected, query]);

  const count = (stages: Stage[]) => stages.reduce((total, s) => total + (counts[s] ?? 0), 0);
  const total = (stages: Stage[]) =>
    payouts.filter((p) => stages.includes(p.stage)).reduce((t, p) => t + (Number(p.amount) || 0), 0);
  const visibleTotal = visible.reduce((t, p) => t + (Number(p.amount) || 0), 0);

  // What needs a person right now, in plain words.
  const lockedOwners = payouts.filter((p) => p.withdrawalOtpLockedAt).length;
  const toReconcile = payouts.filter((p) => p.status === "WITHDRAWING" && (p.handoffStatus === "REVIEW_REQUIRED" || !p.handoffStatus)).length;
  const actionCount = amountReviews.length + lockedOwners + toReconcile;
  const onHold = count(["ON_HOLD"]);
  const underReview = count(["UNDER_REVIEW", "PROCESSING", "SENDING"]);

  const headline = loading
    ? "Owner payouts"
    : actionCount > 0
      ? `${actionCount} owner ${actionCount === 1 ? "payout needs" : "payouts need"} your action`
      : onHold > 0
        ? `${onHold} ${onHold === 1 ? "payout is" : "payouts are"} on hold`
        : "Owner payouts are moving normally";

  const figures: Array<{ key: string; label: string; value: number; sub: string; tone: string }> = [
    { key: "hold", label: "On hold", value: onHold, sub: onHold ? `${tzs(total(["ON_HOLD"]))} stopped` : "Nothing stopped", tone: onHold ? "text-amber-300" : "text-white" },
    { key: "review", label: "In review or sending", value: underReview, sub: underReview ? tzs(total(["UNDER_REVIEW", "PROCESSING", "SENDING"])) : "None right now", tone: underReview ? "text-sky-300" : "text-white" },
    { key: "ready", label: "Ready, not withdrawn", value: count(["READY"]), sub: count(["READY"]) ? tzs(total(["READY"])) : "None waiting", tone: count(["READY"]) ? "text-[#5eead4]" : "text-white" },
    { key: "unlocking", label: "Unlocking", value: count(["UNLOCKING", "WAITING"]), sub: count(["UNLOCKING", "WAITING"]) ? tzs(total(["UNLOCKING", "WAITING"])) : "None waiting", tone: "text-white" },
  ];

  return (
    <div id="disbursement-owner-payouts" className="w-full min-w-0 space-y-4">
      <style>{`#disbursement-owner-payouts, #disbursement-owner-payouts * { box-sizing: border-box; }`}</style>

      {/* Dark band: the situation in one line, then the figures that filter the table. */}
      <section className="overflow-hidden rounded-xl bg-[#012a26] text-white">
        <div className="flex flex-col gap-5 px-5 py-5 sm:px-6 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex min-w-0 items-start gap-3.5">
            <span className="grid h-11 w-11 shrink-0 place-items-center rounded-lg bg-white/[0.08] text-[#5eead4] ring-1 ring-inset ring-white/10"><Wallet className="h-5 w-5" aria-hidden /></span>
            <div className="min-w-0">
              <p className="m-0 text-[10.5px] font-bold uppercase tracking-[0.16em] text-[#5eead4]">Owner payouts · payout date lock</p>
              <h1 className="m-0 mt-0.5 text-xl font-bold tracking-tight sm:text-2xl">{headline}</h1>
              <p className="m-0 mt-1 max-w-3xl text-xs text-white/65 sm:text-sm">
                Every stay from check-in to payment, in the words owners see. Holds clear in Cancellations and Security review; money moves through the Queue and Batches.
              </p>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <Link href="/admin/management/settings#autopayouts" className={heroButton}>
              <SlidersHorizontal className="h-3.5 w-3.5" /> Automatic payouts
            </Link>
            <button type="button" onClick={() => void load()} disabled={loading} className={`${heroButton} w-10 justify-center px-0`} aria-label="Refresh" title="Refresh">
              <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
            </button>
          </div>
        </div>
        <div className="grid grid-cols-2 border-0 border-t border-solid border-white/10 lg:grid-cols-4">
          {figures.map((figure, index) => {
            const active = filter === figure.key;
            return (
              <button
                key={figure.key}
                type="button"
                onClick={() => setFilter(active ? "active" : figure.key)}
                aria-pressed={active}
                className={`cursor-pointer border-0 border-solid border-white/10 px-5 py-3.5 text-left [font-family:inherit] transition sm:px-6 ${active ? "bg-white/[0.08]" : "bg-transparent hover:bg-white/[0.04]"} ${index % 2 === 1 ? "border-l" : ""} ${index >= 2 ? "border-t lg:border-t-0" : ""} ${index === 2 ? "lg:border-l" : ""}`}
              >
                <span className="block text-[10.5px] font-bold uppercase tracking-[0.12em] text-white/50">{figure.label}</span>
                <span className={`mt-0.5 block text-lg font-extrabold tabular-nums ${figure.tone}`}>{loading ? "…" : figure.value}</span>
                <span className="block truncate text-[11px] text-white/50">{loading ? "" : figure.sub}</span>
              </button>
            );
          })}
        </div>
      </section>

      {error && <p className="m-0 rounded-lg border border-solid border-rose-200 bg-rose-50 px-4 py-2.5 text-sm text-rose-800" role="alert">{error}</p>}
      {(unlockMessage || reviewMessage) && (
        <p className="m-0 flex items-center gap-2 rounded-lg border border-solid border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-800" role="status">
          <CheckCircle2 className="h-4 w-4 shrink-0" /> {unlockMessage || reviewMessage}
        </p>
      )}

      {/* Withdrawals that stopped between the owner's confirmation and the queue. */}
      {amountReviews.length > 0 && (
        <section className="overflow-hidden rounded-xl border border-solid border-amber-300 bg-white" aria-label="Amount withdrawals needing review">
          <div className="flex items-start gap-3 border-0 border-b border-solid border-amber-200 bg-amber-50/70 px-4 py-3 sm:px-5">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
            <div>
              <h2 className="m-0 text-[15px] font-bold text-amber-950">
                {amountReviews.length} amount {amountReviews.length === 1 ? "withdrawal needs" : "withdrawals need"} finance review
              </h2>
              <p className="m-0 mt-0.5 text-xs text-amber-900">The booking money stays reserved until you retry the handoff or safely return it to the owner.</p>
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] border-collapse text-sm">
              <thead>
                <tr>
                  <th className={`${head} pl-4 sm:pl-5`}>Owner</th>
                  <th className={head}>Destination</th>
                  <th className={head}>Requested</th>
                  <th className={`${head} text-right`}>Attempts</th>
                  <th className={`${head} text-right`}>Amount</th>
                  <th className={`${head} pr-4 sm:pr-5`} />
                </tr>
              </thead>
              <tbody>
                {amountReviews.map((row, index) => (
                  <tr key={row.id} className={index % 2 ? "bg-neutral-50/60" : "bg-white"}>
                    <td className={`${cell} pl-4 font-bold text-neutral-900 sm:pl-5`}>{row.ownerName ?? `Owner ${row.userId}`}<span className="block font-mono text-[11px] font-normal text-neutral-500">Withdrawal #{row.id}</span></td>
                    <td className={`${cell} font-mono text-[13px]`}>{row.destinationMasked}</td>
                    <td className={`${cell} whitespace-nowrap text-[13px]`}>{eat(row.createdAt)}</td>
                    <td className={`${cell} text-right tabular-nums`}>{row.handoffAttempts}</td>
                    <td className={`${cell} whitespace-nowrap text-right text-[15px] font-bold tabular-nums`}>{tzs(row.totalAmount)}</td>
                    <td className={`${cell} pr-4 text-right sm:pr-5`}>
                      <button type="button" onClick={() => { setAmountReview(row); setAmountReviewNote(""); }} className="inline-flex h-8 cursor-pointer items-center rounded-md border-0 bg-[#02665e] px-3 text-xs font-bold text-white [font-family:inherit] hover:bg-[#014d47]">Review</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {!enabled ? (
        <div className="flex items-start gap-3 rounded-xl border border-solid border-neutral-200 bg-white px-5 py-5">
          <LockKeyhole className="mt-0.5 h-5 w-5 shrink-0 text-neutral-400" />
          <div>
            <p className="m-0 text-sm font-bold text-neutral-900">The payout date lock is off</p>
            <p className="m-0 mt-0.5 text-[13px] text-neutral-600">PAYOUT_RELEASE_ENABLED is not set, so owner claims follow the previous process until it is switched on.</p>
          </div>
        </div>
      ) : (
        <section className="overflow-hidden rounded-xl border border-solid border-neutral-200 bg-white">
          <div className="flex flex-col gap-2 border-0 border-b border-solid border-neutral-100 px-3 sm:px-4 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex gap-1 overflow-x-auto" role="tablist">
              {FILTERS.map((f) => {
                const active = filter === f.key;
                return (
                  <button
                    key={f.key}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setFilter(f.key)}
                    className={`-mb-px inline-flex h-11 shrink-0 cursor-pointer items-center gap-2 whitespace-nowrap border-0 border-b-2 border-solid bg-transparent px-3 text-sm font-semibold [font-family:inherit] ${active ? "border-[#02665e] text-[#02665e]" : "border-transparent text-neutral-500 hover:text-neutral-800"}`}
                  >
                    {f.label}
                    <span className={`rounded-full px-1.5 text-[11px] font-bold tabular-nums ${active ? "bg-[#02665e] text-white" : "bg-neutral-100 text-neutral-500"}`}>{count(f.stages)}</span>
                  </button>
                );
              })}
            </div>
            <label className="relative mb-2 block lg:mb-0 lg:w-72">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-neutral-400" />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search owner, property, guest or claim"
                aria-label="Search owner payouts"
                className="h-9 w-full rounded-lg border border-solid border-neutral-300 bg-white pl-9 pr-3 text-sm outline-none [font-family:inherit] focus:border-[#02665e] focus:ring-2 focus:ring-[#02665e]/15"
              />
            </label>
          </div>

          {loading ? (
            <div className="space-y-2 p-4">{[0, 1, 2].map((i) => <div key={i} className="h-14 animate-pulse rounded-lg bg-neutral-50" />)}</div>
          ) : visible.length === 0 ? (
            <div className="flex flex-col items-center px-6 py-10 text-center">
              <span className="grid h-11 w-11 place-items-center rounded-lg bg-neutral-100 text-neutral-500"><Clock3 className="h-5 w-5" /></span>
              <p className="m-0 mt-3 text-sm font-bold text-neutral-900">{query ? "No payouts match your search" : `Nothing is ${selected.label.toLowerCase()} right now`}</p>
              <p className="m-0 mt-1 max-w-md text-xs leading-5 text-neutral-500">Stays appear here from check-in, and move through each stage until the owner is paid.</p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[980px] border-collapse text-sm">
                <thead>
                  <tr>
                    <th className={`${head} pl-4 sm:pl-5`}>Owner</th>
                    <th className={head}>Stay</th>
                    <th className={head}>Where it stands</th>
                    <th className={head}>Lane</th>
                    <th className={`${head} text-right`}>Amount</th>
                    <th className={`${head} w-10 pr-4 sm:pr-5`} />
                  </tr>
                </thead>
                <tbody>
                  {visible.map((p, index) => {
                    const stage = STAGES[p.stage];
                    const needsReconcile = p.status === "WITHDRAWING" && (p.handoffStatus === "REVIEW_REQUIRED" || !p.handoffStatus);
                    return (
                      <tr key={p.id} className={`${index % 2 ? "bg-neutral-50/60" : "bg-white"} group transition hover:bg-[#02665e]/[0.04]`}>
                        <td className={`${cell} pl-4 sm:pl-5`}>
                          <div className="flex items-start gap-2.5">
                            <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-[#02665e]/10 text-[11px] font-bold text-[#02665e]">{initials(p.ownerName)}</span>
                            <div className="min-w-0">
                              <p className="m-0 max-w-[200px] truncate font-bold text-neutral-900">{p.ownerName ?? "Owner"}</p>
                              <p className="m-0 mt-0.5 truncate font-mono text-[11px] text-neutral-500">{p.claimNumber ?? "No claim"}</p>
                              {p.withdrawalOtpLockedAt && (
                                <button
                                  type="button"
                                  onClick={() => { setUnlockOwner({ id: p.ownerId, name: p.ownerName || `Owner ${p.ownerId}` }); setUnlockMessage(""); }}
                                  className="mt-1.5 inline-flex cursor-pointer items-center gap-1 rounded-full border-0 bg-rose-50 px-2 py-0.5 text-[11px] font-bold text-rose-800 ring-1 ring-inset ring-rose-200 [font-family:inherit] hover:bg-rose-100"
                                >
                                  <KeyRound className="h-3 w-3" /> OTP locked · Verify and unlock
                                </button>
                              )}
                            </div>
                          </div>
                        </td>
                        <td className={cell}>
                          <Link href={`/admin/bookings/${encodeURIComponent(p.bookingReference)}`} className="block max-w-[240px] truncate font-bold text-neutral-900 no-underline hover:text-[#02665e]">
                            {p.propertyTitle ?? "Property"}
                          </Link>
                          <p className="m-0 mt-0.5 truncate text-xs text-neutral-500">
                            {p.guestName ? `${p.guestName} · ` : ""}{eat(p.checkIn, false)} to {eat(p.checkOut, false)}
                          </p>
                        </td>
                        <td className={`${cell} max-w-[320px]`}>
                          <span className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-bold ring-1 ring-inset ${stage.tone}`}>
                            <span className={`h-1.5 w-1.5 rounded-full ${stage.dot}`} aria-hidden />{stage.label}
                          </span>
                          <p className={`m-0 mt-1 text-[13px] leading-5 ${p.stage === "ON_HOLD" ? "text-amber-800" : "text-neutral-600"}`}>{detail(p)}</p>
                          {needsReconcile && (
                            <button
                              type="button"
                              onClick={() => { setReviewPayout(p); setReviewNote(""); setReviewMessage(""); }}
                              className="mt-1.5 inline-flex cursor-pointer items-center gap-1 rounded-md border border-solid border-amber-300 bg-amber-50 px-2 py-0.5 text-xs font-bold text-amber-900 [font-family:inherit] hover:bg-amber-100"
                            >
                              <ShieldAlert className="h-3.5 w-3.5" /> Reconcile withdrawal
                            </button>
                          )}
                        </td>
                        <td className={cell}><LaneBadge lane={p.lane} /></td>
                        <td className={`${cell} whitespace-nowrap text-right`}>
                          <p className="m-0 text-[15px] font-bold tabular-nums text-neutral-950">{tzs(p.amount)}</p>
                          {p.partialPaidAmount > 0 && <p className="m-0 mt-0.5 text-[11px] text-emerald-700">{tzs(p.partialPaidAmount)} already paid</p>}
                          {p.partialInProgressAmount > 0 && <p className="m-0 mt-0.5 text-[11px] text-sky-700">{tzs(p.partialInProgressAmount)} reserved</p>}
                          {p.recoveryDeducted > 0 && <p className="m-0 mt-0.5 text-[11px] text-neutral-500">less {tzs(p.recoveryDeducted)} recovery</p>}
                        </td>
                        <td className={`${cell} pr-4 text-right sm:pr-5`}>
                          <Link href={`/admin/bookings/${encodeURIComponent(p.bookingReference)}`} aria-label="Open booking" className="inline-flex text-neutral-300 no-underline group-hover:text-[#02665e]">
                            <ChevronRight className="h-4 w-4" />
                          </Link>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot>
                  <tr className="bg-neutral-100">
                    <td colSpan={4} className="px-3 py-2.5 pl-4 text-right text-[11px] font-bold uppercase tracking-wide text-neutral-600 sm:pl-5">
                      {visible.length} {visible.length === 1 ? "stay" : "stays"} · {selected.label}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-right text-[15px] font-bold tabular-nums text-neutral-950">{tzs(visibleTotal)}</td>
                    <td />
                  </tr>
                </tfoot>
              </table>
            </div>
          )}
        </section>
      )}

      {/* Review an amount withdrawal that stopped before the queue. */}
      {amountReview && (
        <DisbursementModal
          title={`Withdrawal #${amountReview.id} · ${tzs(amountReview.totalAmount)}`}
          subtitle={`${amountReview.ownerName ?? `Owner ${amountReview.userId}`} · ${amountReview.destinationMasked} · ${eat(amountReview.createdAt)}`}
          icon={<ShieldAlert className="h-5 w-5" />}
          onClose={() => setAmountReview(null)}
          locked={amountReviewBusy}
          wide
          footer={(
            <div className="flex flex-wrap justify-end gap-2">
              <button type="button" onClick={() => setAmountReview(null)} disabled={amountReviewBusy} className={quietButton}>Cancel</button>
              <button type="button" onClick={() => void resolveAmountHandoff("RESET")} disabled={amountReviewBusy || amountReviewNote.trim().length < 20} className={warnButton}>Return balance</button>
              <button type="button" onClick={() => void resolveAmountHandoff("RETRY")} disabled={amountReviewBusy || amountReviewNote.trim().length < 20} className={primaryButton}>
                {amountReviewBusy && <Loader2 className="h-4 w-4 animate-spin" />} Retry handoff
              </button>
            </div>
          )}
        >
          <div className="space-y-4">
            <div className="overflow-x-auto rounded-lg border border-solid border-neutral-200">
              <table className="w-full min-w-[540px] border-collapse text-sm">
                <thead>
                  <tr>
                    <th className={`${head} pl-4`}>Booking / claim</th>
                    <th className={`${head} text-right`}>Reserved</th>
                    <th className={`${head} text-right`}>Recovery in plan</th>
                    <th className={`${head} pr-4 text-right`}>Applied on claim</th>
                  </tr>
                </thead>
                <tbody>
                  {amountReview.allocations.map((part, index) => (
                    <tr key={part.releaseId} className={index % 2 ? "bg-neutral-50/60" : "bg-white"}>
                      <td className={`${cell} pl-4 font-bold text-neutral-900`}>Booking #{part.bookingId ?? "?"}<span className="block font-mono text-[11px] font-normal text-neutral-500">{part.invoiceNumber ?? `Claim #${part.invoiceId}`}</span></td>
                      <td className={`${cell} text-right tabular-nums`}>{tzs(part.grossAmount)}</td>
                      <td className={`${cell} text-right tabular-nums`}>{tzs(part.recoveryDeduction)}</td>
                      <td className={`${cell} pr-4 text-right tabular-nums`}>{tzs(part.recoveredOnInvoice)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div>
              <p className="m-0 text-[11px] font-bold uppercase tracking-wide text-neutral-500">Transfers on record</p>
              {amountReview.transfers.length ? (
                <ul className="m-0 mt-2 list-none space-y-1.5 p-0">
                  {amountReview.transfers.map((transfer) => (
                    <li key={transfer.id} className="flex flex-wrap items-center gap-x-3 gap-y-0.5 rounded-lg bg-neutral-50 px-3 py-2 text-[13px]">
                      <b className="text-neutral-900">{transfer.status}</b>
                      <span className="tabular-nums">{tzs(transfer.amount)}</span>
                      <span className="break-all font-mono text-[11px] text-neutral-500">{transfer.externalReferenceId}{transfer.pgReferenceId ? ` · AzamPay ${transfer.pgReferenceId}` : ""}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="m-0 mt-1 text-[13px] text-neutral-600">No transfer has been created for this withdrawal.</p>
              )}
            </div>
            <p className="m-0 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900">Returning the balance is refused if any transfer or recovery step already exists.</p>
            <label className={labelClass}>
              Finance review note
              <textarea value={amountReviewNote} onChange={(event) => setAmountReviewNote(event.target.value)} minLength={20} maxLength={1000} rows={3} className={fieldClass} placeholder="Record what you checked and why this action is safe." />
              {amountReviewNote.trim().length < 20 && (
                <span className="mt-1 block text-[11px] font-normal text-neutral-500">{20 - amountReviewNote.trim().length} more characters needed.</span>
              )}
            </label>
          </div>
        </DisbursementModal>
      )}

      {/* Reconcile a withdrawal handoff the worker could not finish. */}
      {reviewPayout && (
        <DisbursementModal
          title={`Reconcile withdrawal for ${reviewPayout.ownerName ?? `owner #${reviewPayout.ownerId}`}`}
          subtitle={reviewPayout.propertyTitle ?? undefined}
          icon={<ShieldAlert className="h-5 w-5" />}
          onClose={() => setReviewPayout(null)}
          locked={reviewBusy}
          wide
          footer={(
            <div className="flex flex-wrap justify-end gap-2">
              <button type="button" onClick={() => setReviewPayout(null)} disabled={reviewBusy} className={quietButton}>Cancel</button>
              <button type="button" onClick={() => void resolveHandoff("RESET")} disabled={reviewBusy || reviewNote.trim().length < 20} className={warnButton}>Return for new code</button>
              <button type="button" onClick={() => void resolveHandoff("RETRY")} disabled={reviewBusy || reviewNote.trim().length < 20 || !reviewPayout.handoffStatus} className={primaryButton}>
                {reviewBusy && <Loader2 className="h-4 w-4 animate-spin" />} Retry handoff
              </button>
            </div>
          )}
        >
          <div className="space-y-4">
            <p className="m-0 text-[13px] leading-5 text-neutral-600">
              Check the recovery deductions, the claim and any AzamPay transfer first. Retry re-checks the existing work. Return for a new code is only allowed when no money or claim step exists.
            </p>
            <Facts rows={[
              ["Release", `#${reviewPayout.id}`],
              ["Payout account", reviewPayout.handoffPayoutAccountId ? `#${reviewPayout.handoffPayoutAccountId}` : "Unknown"],
              ["Planned deduction", reviewPayout.handoffPlannedDeduction === null ? "Unknown" : tzs(reviewPayout.handoffPlannedDeduction)],
              ["Attempts", reviewPayout.handoffAttempts ?? "Unknown"],
            ]} />
            {reviewPayout.handoffError && (
              <p className="m-0 flex items-start gap-2 rounded-lg bg-amber-50 px-3 py-2 text-[13px] text-amber-900">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /> Worker finding: {reviewPayout.handoffError}
              </p>
            )}
            <label className={labelClass}>
              Finance review note
              <textarea value={reviewNote} onChange={(e) => setReviewNote(e.target.value)} minLength={20} maxLength={1000} rows={3} className={fieldClass} placeholder="Record what you checked and why this action is safe." />
            </label>
          </div>
        </DisbursementModal>
      )}

      {/* Unlock an owner's withdrawal OTP after verifying who they are. */}
      {unlockOwner && (
        <DisbursementModal
          title={`Unlock withdrawal code for ${unlockOwner.name}`}
          subtitle="Verify the owner first. This resets the three-failure lock and cancels old codes."
          icon={<KeyRound className="h-5 w-5" />}
          onClose={() => setUnlockOwner(null)}
          locked={unlockBusy}
          wide
          footer={(
            <div className="flex flex-wrap justify-end gap-2">
              <button type="button" onClick={() => setUnlockOwner(null)} disabled={unlockBusy} className={quietButton}>Cancel</button>
              <button type="button" onClick={() => void unlockWithdrawalOtp()} disabled={unlockBusy || verificationNote.trim().length < 20} className={primaryButton}>
                {unlockBusy && <Loader2 className="h-4 w-4 animate-spin" />} Confirm verified unlock
              </button>
            </div>
          )}
        >
          <div className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <label className={labelClass}>
                Verified through
                <select value={verifiedVia} onChange={(e) => setVerifiedVia(e.target.value as typeof verifiedVia)} className={fieldClass}>
                  <option value="PHONE">Phone</option><option value="VIDEO">Video</option><option value="IN_PERSON">In person</option>
                </select>
              </label>
              <label className={labelClass}>
                Support case reference
                <input value={supportCaseRef} onChange={(e) => setSupportCaseRef(e.target.value)} maxLength={80} className={fieldClass} placeholder="Optional" />
              </label>
            </div>
            <label className={labelClass}>
              Identity verification note
              <textarea value={verificationNote} onChange={(e) => setVerificationNote(e.target.value)} minLength={20} maxLength={1000} rows={3} className={fieldClass} placeholder="Record what was checked and how the owner was verified." />
            </label>
          </div>
        </DisbursementModal>
      )}
    </div>
  );
}
