"use client";

import { type ReactNode, useCallback, useEffect, useState } from "react";
import { useParams } from "next/navigation";
import AdminRecordGate from "@/components/admin/AdminRecordGate";
import Link from "next/link";
import {
  AlertTriangle, ArrowLeft, BadgeCheck, Check, CheckCircle2, ChevronRight, Fingerprint, Layers, Loader2, RefreshCw,
  ShieldAlert, ShieldCheck, Wallet,
} from "lucide-react";
import apiClient from "@/lib/apiClient";
import { passkeyErrorMessage, signWithPasskey } from "@/lib/passkeyConfirm";
import DisbursementModal from "../../_components/DisbursementModal";
import PageProblem from "@/components/ui/PageProblem";

type BatchItem = {
  id: number;
  externalReferenceId: string;
  amount: string;
  currency: string;
  status: string;
  riskLevel: string | null;
  riskFlags: string[] | null;
  sourceType: string;
  sourceId: number;
  payoutAccount: { accountName: string; accountNumber: string; provider: string };
};

type BatchDetail = {
  id: number;
  batchReference: string;
  status: string;
  totalAmount: string;
  currency: string;
  itemCount: number;
  batchFingerprint: string;
  createdAt: string;
  authorizedAt: string | null;
  formedBy: { name: string | null; email: string | null } | null;
  authorizedBy: { name: string | null; email: string | null } | null;
  items: BatchItem[];
  mode?: "MANUAL" | "AUTO";
};

/**
 * How this admin is allowed to release this batch. Two-person release needs
 * nothing extra; releasing your own batch needs a single-use code tied to
 * this batch, sent to the admin's registered email or phone.
 */
type ReleaseAuthority = {
  /** PASSKEY whenever this admin has one; CODE (emailed) only when they do not. */
  method?: "PASSKEY" | "CODE";
  isSelfRelease: boolean;
  formedByActor: boolean;
  approvedByActorCount: number;
  twoPersonRequired: boolean;
  challengeRequired: boolean;
  blocked: boolean;
};

const quietButton =
  "inline-flex h-9 shrink-0 cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border border-solid border-neutral-300 bg-white px-3 text-[13px] font-bold text-neutral-700 [font-family:inherit] transition hover:border-emerald-300 hover:bg-emerald-50 hover:text-emerald-800 disabled:cursor-not-allowed disabled:opacity-40";
const primaryButton =
  "inline-flex h-10 shrink-0 cursor-pointer items-center justify-center gap-2 whitespace-nowrap rounded-lg border border-solid border-emerald-700 bg-emerald-700 px-4 text-sm font-bold text-white [font-family:inherit] shadow-sm transition hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-45";

const cell = "border-0 border-b border-solid border-neutral-200 px-3 py-3 align-middle";
const head = "border-0 border-b border-solid border-neutral-300 bg-neutral-100 px-3 py-2.5 text-left text-[11px] font-bold uppercase tracking-wide text-neutral-600 whitespace-nowrap";

function money(value: string | number, currency: string) {
  return `${currency === "TZS" ? "TSh" : currency} ${Number(value).toLocaleString("en-US", { maximumFractionDigits: 2 })}`;
}

const PILL_TONES = {
  green: "border-emerald-200 bg-emerald-50 text-emerald-800",
  amber: "border-amber-200 bg-amber-50 text-amber-800",
  red: "border-red-200 bg-red-50 text-red-700",
  sky: "border-sky-200 bg-sky-50 text-sky-800",
  grey: "border-neutral-200 bg-neutral-50 text-neutral-600",
};
type Tone = keyof typeof PILL_TONES;

function Pill({ tone, children, title }: { tone: Tone; children: ReactNode; title?: string }) {
  return (
    <span title={title} className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full border border-solid px-2 py-0.5 text-[11px] font-bold ${PILL_TONES[tone]}`}>
      {children}
    </span>
  );
}

const BATCH_STATUS: Record<string, { label: string; tone: Tone }> = {
  DRAFT: { label: "Awaiting release", tone: "amber" },
  AUTHORIZED: { label: "Released", tone: "green" },
  PROCESSING: { label: "Sending", tone: "sky" },
  COMPLETED: { label: "Completed", tone: "green" },
  SECURITY_REVIEW: { label: "Security review", tone: "red" },
  ABANDONED: { label: "Closed", tone: "grey" },
};

const ITEM_STATUS: Record<string, { label: string; tone: Tone }> = {
  BATCHED: { label: "In this batch", tone: "amber" },
  AUTHORIZED: { label: "Released", tone: "green" },
  SUBMITTED: { label: "Sent to AzamPay", tone: "sky" },
  PROCESSING: { label: "Processing", tone: "sky" },
  PAID: { label: "Paid", tone: "green" },
  FAILED: { label: "Failed", tone: "red" },
  SECURITY_REVIEW: { label: "Security review", tone: "red" },
  RECOVERY_PENDING: { label: "Recovery pending", tone: "amber" },
  RECOVERED: { label: "Recovered", tone: "grey" },
};

const RISK_ORDER = ["LOW", "MEDIUM", "HIGH", "CRITICAL"];
const RISK_TONE: Record<string, Tone> = { LOW: "grey", MEDIUM: "amber", HIGH: "red", CRITICAL: "red" };

/** Plain reasons for each risk flag the scorer can raise. */
const RISK_FLAG_LABELS: Record<string, string> = {
  RECENT_ACCOUNT_CHANGE: "Payout account changed recently",
  RECENT_SIGN_IN_RESET: "Two-step sign-in reset by staff recently",
  PAYEE_HAS_PRIOR_PAYOUT_ELSEWHERE: "This payee was paid to a different account before",
  FIRST_PAYOUT_TO_BENEFICIARY: "First payout to this account",
  AMOUNT_ABOVE_NORMAL_RANGE: "Amount is above this payee's usual range",
  ACCOUNT_SHARED_ACROSS_PARTNERS: "Account is also used by another partner",
  AFTER_HOURS_APPROVAL: "Approved outside working hours",
  REPEATED_RECENT_FAILURES: "Recent payouts to this account failed",
  AMOUNT_AT_REVIEW_THRESHOLD: "Amount reaches the review threshold",
  PAYEE_DAILY_CAP_EXCEEDED: "Payee is over today's payout cap",
};

const NETWORK_NAMES: Record<string, string> = {
  vodacom: "Vodacom", mpesa: "Vodacom",
  airtel: "Airtel", airtelmoney: "Airtel",
  yas: "Yas", tigo: "Yas", mixx: "Yas", mixxbyyas: "Yas",
  halotel: "Halotel", halopesa: "Halotel",
  azampesa: "Azampesa",
};

function networkName(provider: string) {
  const key = String(provider || "").toLowerCase().replace(/[^a-z0-9]/g, "");
  return NETWORK_NAMES[key] || provider || "Unknown";
}

function readable(code: string) {
  const text = String(code || "").replace(/_/g, " ").toLowerCase();
  return text.charAt(0).toUpperCase() + text.slice(1);
}

const SOURCE_LABELS: Record<string, string> = {
  OWNER_WITHDRAWAL: "Owner withdrawal",
  TOUR_ADVANCE: "Tour advance",
};

function sourceLabel(item: BatchItem) {
  return `${SOURCE_LABELS[item.sourceType] || readable(item.sourceType)} #${item.sourceId}`;
}

/** Admin times are shown in Tanzania time, whatever the browser's zone. */
function eat(value: string) {
  return `${new Intl.DateTimeFormat("en-GB", {
    timeZone: "Africa/Dar_es_Salaam", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", hour12: false,
  }).format(new Date(value))} EAT`;
}

function clock(seconds: number) {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

function highestRisk(items: BatchItem[]) {
  return items.reduce<string | null>((top, item) => {
    if (!item.riskLevel) return top;
    return !top || RISK_ORDER.indexOf(item.riskLevel) > RISK_ORDER.indexOf(top) ? item.riskLevel : top;
  }, null);
}

function networks(items: BatchItem[]) {
  return [...new Set(items.map((item) => networkName(item.payoutAccount.provider)).filter(Boolean))];
}

function errorMessage(cause: any, fallback: string) {
  if (cause?.response?.data?.require2fa) {
    return "Finance OTP verification is required. Complete it in the verification panel, then retry.";
  }
  return cause?.response?.data?.error || fallback;
}

/* ------------------------------------------------------------------ */

const LIFECYCLE = [
  { key: "DRAFT", label: "Formed" },
  { key: "AUTHORIZED", label: "Released" },
  { key: "PROCESSING", label: "Sending" },
  { key: "COMPLETED", label: "Completed" },
];

function Lifecycle({ batch }: { batch: BatchDetail }) {
  if (batch.status === "SECURITY_REVIEW" || batch.status === "ABANDONED") return null;
  const current = LIFECYCLE.findIndex((step) => step.key === batch.status);
  const when: Record<string, string | undefined> = {
    DRAFT: eat(batch.createdAt),
    AUTHORIZED: batch.authorizedAt ? eat(batch.authorizedAt) : undefined,
  };
  return (
    <ol className="m-0 grid list-none grid-cols-4 gap-2 p-0">
      {LIFECYCLE.map((step, index) => {
        const reached = index <= current;
        const active = index === current;
        return (
          <li key={step.key} className="flex min-w-0 items-start gap-2">
            <span className={`mt-px grid h-5 w-5 shrink-0 place-items-center rounded-full text-[10px] font-bold ${
              reached && !active ? "bg-emerald-700 text-white" : active ? "border-2 border-solid border-emerald-700 bg-white text-emerald-800" : "border border-solid border-neutral-300 bg-white text-neutral-400"
            }`}>
              {reached && !active ? <Check className="h-3 w-3" /> : index + 1}
            </span>
            <div className="min-w-0">
              <p className={`m-0 truncate text-xs font-bold ${active ? "text-emerald-800" : reached ? "text-neutral-700" : "text-neutral-400"}`}>{step.label}</p>
              {when[step.key] && reached && <p className="m-0 truncate text-[11px] text-neutral-500">{when[step.key]}</p>}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

function Fact({ label, children, sub }: { label: string; children: ReactNode; sub?: string }) {
  return (
    <div className="min-w-0 bg-white px-4 py-3">
      <dt className="text-[11px] font-bold uppercase tracking-wide text-neutral-500">{label}</dt>
      <dd className="m-0 mt-1 truncate text-sm font-bold text-neutral-900">{children}</dd>
      {sub && <dd className="m-0 mt-0.5 truncate text-[11px] text-neutral-500">{sub}</dd>}
    </div>
  );
}

const NOTE_TONES = {
  emerald: "border-emerald-200 bg-emerald-50/60 text-emerald-900 [&_svg]:text-emerald-700",
  amber: "border-amber-200 bg-amber-50/70 text-amber-900 [&_svg]:text-amber-700",
  red: "border-red-200 bg-red-50/70 text-red-800 [&_svg]:text-red-600",
  neutral: "border-neutral-200 bg-neutral-50 text-neutral-800 [&_svg]:text-neutral-500",
};

function StatusNote({ icon, tone, title, children }: { icon: ReactNode; tone: keyof typeof NOTE_TONES; title: string; children: ReactNode }) {
  return (
    <div className={`flex items-start gap-3 rounded-lg border border-solid px-4 py-3 ${NOTE_TONES[tone]}`}>
      <span className="mt-0.5 shrink-0">{icon}</span>
      <div className="min-w-0">
        <p className="m-0 text-sm font-bold">{title}</p>
        <p className="mb-0 mt-0.5 text-[13px] leading-5 text-neutral-600">{children}</p>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */

export default function BatchDetailPage() {
  const params = useParams<{ id: string }>();
  return (
    <AdminRecordGate kind="disbursement-batch" param={params?.id} backHref="/admin/disbursements/batches">
      {(batchId) => <BatchDetail batchId={batchId} />}
    </AdminRecordGate>
  );
}

function BatchDetail({ batchId }: { batchId: number }) {
  const [batch, setBatch] = useState<BatchDetail | null>(null);
  const [release, setRelease] = useState<ReleaseAuthority | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [sendingCode, setSendingCode] = useState(false);
  const [releaseCode, setReleaseCode] = useState("");
  const [codeSent, setCodeSent] = useState(false);
  const [codeHint, setCodeHint] = useState("");
  const [codeExpiresAt, setCodeExpiresAt] = useState<number | null>(null);
  const [codeSentAt, setCodeSentAt] = useState<number | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [error, setError] = useState("");
  const [modalError, setModalError] = useState("");
  const [notice, setNotice] = useState("");
  const [releaseOpen, setReleaseOpen] = useState(false);
  const [openItem, setOpenItem] = useState<BatchItem | null>(null);

  // One tick a second only while a code is live, for the expiry and resend timers.
  useEffect(() => {
    if (!codeSent) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [codeSent]);
  const secondsLeft = codeExpiresAt ? Math.max(0, Math.ceil((codeExpiresAt - now) / 1000)) : 0;
  // The API refuses a resend inside 30 seconds; count it down instead of letting the click fail.
  const resendIn = codeSentAt ? Math.max(0, 30 - Math.floor((now - codeSentAt) / 1000)) : 0;

  const [loadCause, setLoadCause] = useState<unknown>(null);
  const load = useCallback(async (silent = false) => {
    if (silent) setRefreshing(true);
    else setLoading(true);
    if (!silent) setError("");
    try {
      const response = await apiClient.get(`/api/admin/disbursements/batches/${batchId}`);
      setBatch(response.data?.batch || null);
      setRelease(response.data?.release || null);
    } catch (cause: any) {
      setLoadCause(cause);
      if (!silent) setError(errorMessage(cause, "Could not load this batch."));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [batchId]);

  useEffect(() => { if (Number.isInteger(batchId)) void load(); }, [batchId, load]);

  // While payouts are moving, keep the page current instead of asking for refreshes.
  const moving = batch?.status === "AUTHORIZED" || batch?.status === "PROCESSING";
  useEffect(() => {
    if (!moving) return;
    const timer = window.setInterval(() => void load(true), 15000);
    return () => window.clearInterval(timer);
  }, [moving, load]);

  const resetCode = () => {
    setReleaseCode("");
    setCodeSent(false);
    setCodeSentAt(null);
    setCodeExpiresAt(null);
  };

  // Sends the single-use code that lets this admin release a batch they
  // formed or approved into. Only reachable when the API says a challenge is
  // required, so a two-person release never sees this step.
  const sendReleaseCode = async () => {
    setSendingCode(true);
    setModalError("");
    try {
      const response = await apiClient.post(`/api/admin/disbursements/batches/${batchId}/release-challenge`);
      const sentAt = Date.now();
      const expires = Date.parse(response.data?.expiresAt);
      setCodeSent(true);
      setCodeSentAt(sentAt);
      setNow(sentAt);
      setCodeExpiresAt(Number.isFinite(expires) ? expires : sentAt + 10 * 60 * 1000);
      setCodeHint(response.data?.hint || "Sent to the email or phone on your admin account.");
      setReleaseCode("");
    } catch (cause: any) {
      setModalError(errorMessage(cause, "Could not send a release code."));
    } finally {
      setSendingCode(false);
    }
  };

  const usePasskey = release?.challengeRequired === true && release.method === "PASSKEY";

  const authorize = async () => {
    setBusy(true);
    setModalError("");
    setNotice("");
    try {
      let proof: Record<string, unknown> = {};
      if (usePasskey) {
        // The challenge is committed to this batch's contents, so the
        // signature from the admin's device approves exactly this release.
        const options = await apiClient.post(`/api/admin/disbursements/batches/${batchId}/release-passkey/options`);
        proof = { passkey: await signWithPasskey(options.data?.publicKey) };
      } else if (release?.challengeRequired) {
        proof = { releaseCode };
      }
      const response = await apiClient.post(`/api/admin/disbursements/batches/${batchId}/authorize`, proof);
      // Authorization is the decision only. A background worker performs the
      // submission, so a slow batch can no longer be cut short by an HTTP
      // timeout partway through.
      setNotice(
        response.data?.message ||
          "Batch released. Sending to AzamPay runs in the background and starts within a minute."
      );
      resetCode();
      setReleaseOpen(false);
      await load();
    } catch (cause: any) {
      setModalError(passkeyErrorMessage(cause) || errorMessage(cause, "Could not release this batch."));
      // A spent or rejected code cannot be retried; make the admin fetch a
      // fresh one rather than letting them retype into a dead field.
      if (cause?.response?.data?.challengeRequired) resetCode();
    } finally {
      setBusy(false);
    }
  };

  if (loading) {
    return <div className="grid min-h-56 place-items-center text-neutral-400"><Loader2 className="h-6 w-6 animate-spin" /></div>;
  }
  if (!batch) {
    return <PageProblem what="batch" cause={loadCause} note={error || null} back={{ href: "/admin/disbursements/batches", label: "Batches" }} onRetry={() => load()} />;
  }

  const status = BATCH_STATUS[batch.status] || { label: readable(batch.status), tone: "grey" as Tone };
  const top = highestRisk(batch.items);
  const nets = networks(batch.items);
  const liveTotal = batch.items.reduce((sum, item) => sum + Number(item.amount || 0), 0);
  const canRelease = batch.status === "DRAFT" && batch.mode !== "AUTO" && !release?.blocked;
  const flaggedCount = batch.items.filter((item) => (item.riskFlags?.length ?? 0) > 0).length;

  return (
    <div id="disbursement-batch-detail" className="w-full space-y-4">
      <style>{`#disbursement-batch-detail, #disbursement-batch-detail * { box-sizing: border-box; }`}</style>

      <Link href="/admin/disbursements/batches" className="inline-flex items-center gap-1.5 text-xs font-bold text-neutral-500 no-underline hover:text-emerald-700">
        <ArrowLeft className="h-3.5 w-3.5" /> Back to batches
      </Link>

      {/* Record header: identity, amount, progress and the one next action. */}
      <section className="overflow-hidden rounded-lg border border-solid border-neutral-200 bg-white shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-4 px-5 pb-4 pt-5 sm:px-6">
          <div className="flex min-w-0 items-start gap-3">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-md bg-emerald-700 text-white"><Layers className="h-5 w-5" /></span>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <p className="m-0 text-[10px] font-bold uppercase tracking-[0.16em] text-emerald-700">Payout batch</p>
                <Pill tone={status.tone}>{status.label}</Pill>
                <Pill tone="grey">{batch.mode === "AUTO" ? "Automatic" : "Manual"}</Pill>
              </div>
              <p className="m-0 mt-1 font-mono text-[13px] text-neutral-500">{batch.batchReference}</p>
              <div className="mt-2 flex flex-wrap items-baseline gap-x-3 gap-y-1">
                <h1 className="m-0 whitespace-nowrap text-3xl font-bold tracking-tight tabular-nums text-neutral-950">{money(batch.totalAmount, batch.currency)}</h1>
                <span className="whitespace-nowrap text-sm font-semibold text-neutral-500">
                  {batch.itemCount} {batch.itemCount === 1 ? "payout" : "payouts"} · {nets.length ? nets.join(", ") : "no network"}
                </span>
              </div>
              {/* itemCount and totalAmount are frozen at formation; items is the
                  live relation. Once payouts are cleared out of a frozen batch
                  the two disagree, so say so. */}
              {batch.items.length !== batch.itemCount && (
                <p className="mb-0 mt-1 text-xs text-neutral-500">
                  {batch.itemCount - batch.items.length} of these were cleared out and re-queued. The total is what the batch held when it was formed.
                </p>
              )}
            </div>
          </div>

          <div className="flex shrink-0 flex-col items-end gap-1.5">
            {canRelease && (
              <button type="button" onClick={() => { setModalError(""); setReleaseOpen(true); }} className={primaryButton}>
                <BadgeCheck className="h-4 w-4" /> Release {money(batch.totalAmount, batch.currency)}
              </button>
            )}
            {canRelease && release?.challengeRequired && (
              <p className="m-0 flex items-center gap-1 text-[11px] text-neutral-500">
                {release.method === "PASSKEY"
                  ? <><Fingerprint className="h-3.5 w-3.5" /> Confirmed with your passkey</>
                  : <><ShieldCheck className="h-3.5 w-3.5" /> Needs a one-time code</>}
              </p>
            )}
            {moving && (
              <>
                <button type="button" onClick={() => void load(true)} disabled={refreshing} className={quietButton}>
                  <RefreshCw className={`h-4 w-4 ${refreshing ? "animate-spin" : ""}`} /> Refresh
                </button>
                <p className="m-0 text-[11px] text-neutral-500">Updates every 15 seconds</p>
              </>
            )}
          </div>
        </div>

        <div className="border-0 border-t border-solid border-neutral-100 px-5 py-4 sm:px-6">
          <Lifecycle batch={batch} />
        </div>

        <dl className="m-0 grid grid-cols-2 gap-px border-0 border-t border-solid border-neutral-200 bg-neutral-200 sm:grid-cols-4">
          <Fact label="Formed by" sub={eat(batch.createdAt)}>
            {batch.mode === "AUTO" ? "System" : batch.formedBy?.name || batch.formedBy?.email || "Unknown"}
          </Fact>
          <Fact label="Released by" sub={batch.authorizedAt ? eat(batch.authorizedAt) : "Waiting for release"}>
            {batch.authorizedBy ? batch.authorizedBy.name || batch.authorizedBy.email || "Admin" : "Not yet"}
          </Fact>
          <Fact label="Networks" sub={`${batch.items.length} ${batch.items.length === 1 ? "account" : "accounts"}`}>
            {nets.length ? nets.join(", ") : "None"}
          </Fact>
          <Fact label="Highest risk" sub={flaggedCount ? `${flaggedCount} ${flaggedCount === 1 ? "payout" : "payouts"} flagged` : "Nothing flagged"}>
            {top ? <Pill tone={RISK_TONE[top] || "grey"}>{top}</Pill> : "None"}
          </Fact>
        </dl>
      </section>

      {/* Where the batch stands when there is nothing for this admin to click. */}
      {batch.status === "DRAFT" && batch.mode === "AUTO" && (
        <StatusNote icon={<BadgeCheck className="h-4 w-4" />} tone="emerald" title="Released by the system">
          The system releases this batch when today&apos;s automatic payout limit allows. Admins do not release it.
        </StatusNote>
      )}
      {batch.status === "DRAFT" && batch.mode !== "AUTO" && release?.blocked && (
        <StatusNote icon={<ShieldAlert className="h-4 w-4" />} tone="amber" title="Another admin must release this">
          You {release.formedByActor ? "formed this batch" : "approved payouts in it"}, and two-person release is on. Ask a different finance admin to release it.
        </StatusNote>
      )}
      {batch.status === "AUTHORIZED" && (
        <StatusNote icon={<BadgeCheck className="h-4 w-4" />} tone="emerald" title="Queued for sending">
          Released. Sending to AzamPay starts within a minute. This page updates as each payout moves.
        </StatusNote>
      )}
      {batch.status === "PROCESSING" && (
        <StatusNote icon={<Loader2 className="h-4 w-4 animate-spin" />} tone="emerald" title="Sending to AzamPay">
          Each payout settles when AzamPay confirms it. Results show in the table below.
        </StatusNote>
      )}
      {batch.status === "COMPLETED" && (
        <StatusNote icon={<CheckCircle2 className="h-4 w-4" />} tone="emerald" title="Finished">
          Every payout in this batch reached a final result. Check the table for any that failed.
        </StatusNote>
      )}
      {batch.status === "SECURITY_REVIEW" && (
        <StatusNote icon={<ShieldAlert className="h-4 w-4" />} tone="red" title="Frozen for security review">
          A payout account changed after this batch was formed, so nothing was sent.{" "}
          <Link href="/admin/disbursements/security-review" className="font-bold text-red-700">Open Security Review</Link>
        </StatusNote>
      )}
      {batch.status === "ABANDONED" && (
        <StatusNote icon={<ShieldCheck className="h-4 w-4" />} tone="neutral" title="Closed">
          Every payout this batch held was cleared and re-queued into a new batch, so nothing here is pending.
        </StatusNote>
      )}

      {error && <div className="rounded-lg border border-solid border-red-200 bg-red-50 p-3.5 text-sm font-medium text-red-700">{error}</div>}
      {notice && (
        <div className="flex items-center gap-2 rounded-lg border border-solid border-emerald-200 bg-emerald-50 p-3.5 text-sm font-medium text-emerald-800">
          <CheckCircle2 className="h-4 w-4" />
          {notice}
        </div>
      )}

      {/* Payouts: one row per account, click for the full payout card. */}
      <section className="overflow-hidden rounded-lg border border-solid border-neutral-200 bg-white shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
          <div>
            <h2 className="m-0 text-[15px] font-bold text-neutral-950">Payouts in this batch</h2>
            <p className="m-0 mt-0.5 text-xs text-neutral-500">Select a row to see the payee, account and why it was flagged.</p>
          </div>
          <span className="text-xs font-bold text-neutral-500">{batch.items.length} {batch.items.length === 1 ? "row" : "rows"}</span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[860px] border-collapse text-sm">
            <thead>
              <tr>
                <th className={`${head} pl-4`}>Payout</th>
                <th className={head}>Payee</th>
                <th className={head}>Network</th>
                <th className={`${head} text-right`}>Amount</th>
                <th className={head}>Status</th>
                <th className={head}>Risk</th>
                <th className={`${head} w-10 pr-4`} />
              </tr>
            </thead>
            <tbody>
              {batch.items.length === 0 && (
                <tr>
                  <td colSpan={7} className={`${cell} py-8 text-center text-[13px] text-neutral-500`}>No payouts remain in this batch.</td>
                </tr>
              )}
              {batch.items.map((item, index) => {
                const itemStatus = ITEM_STATUS[item.status] || { label: readable(item.status), tone: "grey" as Tone };
                const flags = item.riskFlags?.length ?? 0;
                return (
                  <tr
                    key={item.id}
                    tabIndex={0}
                    onClick={() => setOpenItem(item)}
                    onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); setOpenItem(item); } }}
                    className={`${index % 2 ? "bg-neutral-50/60" : "bg-white"} cursor-pointer text-neutral-800 outline-none transition hover:bg-emerald-700/[0.04] focus-visible:bg-emerald-700/[0.06]`}
                  >
                    <td className={`${cell} pl-4`}>
                      <p className="m-0 whitespace-nowrap font-mono text-[13px] font-bold text-neutral-900">{item.externalReferenceId}</p>
                      <p className="m-0 mt-0.5 text-xs text-neutral-500">{sourceLabel(item)}</p>
                    </td>
                    <td className={`${cell} max-w-[240px]`}>
                      <p className="m-0 truncate font-bold" title={item.payoutAccount.accountName}>{item.payoutAccount.accountName || "Unnamed"}</p>
                      <p className="m-0 mt-0.5 font-mono text-xs text-neutral-500">{item.payoutAccount.accountNumber}</p>
                    </td>
                    <td className={cell}>
                      <span className="inline-flex items-center gap-2 whitespace-nowrap">
                        <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-emerald-50 text-emerald-700"><Wallet className="h-3.5 w-3.5" /></span>
                        {networkName(item.payoutAccount.provider)}
                      </span>
                    </td>
                    <td className={`${cell} whitespace-nowrap text-right text-[15px] font-bold tabular-nums text-neutral-950`}>{money(item.amount, item.currency)}</td>
                    <td className={cell}><Pill tone={itemStatus.tone}>{itemStatus.label}</Pill></td>
                    <td className={cell}>
                      {item.riskLevel ? (
                        <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                          <Pill tone={RISK_TONE[item.riskLevel] || "grey"}>{item.riskLevel}</Pill>
                          {flags > 0 && <span className="text-xs text-neutral-500">{flags} {flags === 1 ? "reason" : "reasons"}</span>}
                        </span>
                      ) : (
                        <span className="text-xs text-neutral-400">Not scored</span>
                      )}
                    </td>
                    <td className={`${cell} pr-4 text-right text-neutral-400`}><ChevronRight className="h-4 w-4" /></td>
                  </tr>
                );
              })}
            </tbody>
            {batch.items.length > 0 && (
              <tfoot>
                <tr className="bg-neutral-100">
                  <td colSpan={3} className="px-3 py-2.5 pl-4 text-right text-[11px] font-bold uppercase tracking-wide text-neutral-600">Total in this batch</td>
                  <td className="whitespace-nowrap px-3 py-2.5 text-right text-[15px] font-bold tabular-nums text-neutral-950">{money(liveTotal, batch.currency)}</td>
                  <td colSpan={3} />
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </section>

      {releaseOpen && canRelease && (
        <DisbursementModal
          title="Release this batch"
          subtitle={`${batch.batchReference} · ${batch.items.length} ${batch.items.length === 1 ? "payout" : "payouts"}`}
          icon={<BadgeCheck className="h-5 w-5" />}
          onClose={() => setReleaseOpen(false)}
          locked={busy}
          wide
          footer={(
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="m-0 max-w-[300px] text-[11px] leading-4 text-neutral-500">
                Payout accounts are re-checked first. If anything changed since forming, the batch freezes to Security Review instead of sending.
              </p>
              <div className="flex gap-2">
                <button type="button" onClick={() => setReleaseOpen(false)} disabled={busy} className={`${quietButton} !h-10 px-4`}>Cancel</button>
                <button
                  type="button"
                  disabled={busy || (release?.challengeRequired === true && !usePasskey && (releaseCode.length !== 6 || secondsLeft <= 0))}
                  onClick={() => void authorize()}
                  className={primaryButton}
                >
                  {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : usePasskey ? <Fingerprint className="h-4 w-4" /> : <BadgeCheck className="h-4 w-4" />}
                  {usePasskey ? `Confirm with passkey and release` : `Release ${money(batch.totalAmount, batch.currency)}`}
                </button>
              </div>
            </div>
          )}
        >
          <div className="space-y-5">
            {/* What leaves the wallet, before anything is confirmed. */}
            <div className="overflow-hidden rounded-lg border border-solid border-neutral-200">
              <table className="w-full border-collapse text-sm">
                <thead>
                  <tr>
                    <th className={`${head} pl-4`}>Payee</th>
                    <th className={head}>Network</th>
                    <th className={head}>Risk</th>
                    <th className={`${head} pr-4 text-right`}>Amount</th>
                  </tr>
                </thead>
                <tbody>
                  {batch.items.map((item, index) => (
                    <tr key={item.id} className={index % 2 ? "bg-neutral-50/60" : "bg-white"}>
                      <td className={`${cell} max-w-[200px] pl-4`}>
                        <p className="m-0 truncate font-bold text-neutral-900">{item.payoutAccount.accountName || "Unnamed"}</p>
                        <p className="m-0 font-mono text-[11px] text-neutral-500">{item.payoutAccount.accountNumber}</p>
                      </td>
                      <td className={`${cell} whitespace-nowrap`}>{networkName(item.payoutAccount.provider)}</td>
                      <td className={cell}>{item.riskLevel ? <Pill tone={RISK_TONE[item.riskLevel] || "grey"}>{item.riskLevel}</Pill> : <span className="text-xs text-neutral-400">-</span>}</td>
                      <td className={`${cell} whitespace-nowrap pr-4 text-right font-bold tabular-nums`}>{money(item.amount, item.currency)}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="bg-neutral-100">
                    <td colSpan={3} className="px-3 py-2 pl-4 text-right text-[11px] font-bold uppercase tracking-wide text-neutral-600">Total to send</td>
                    <td className="whitespace-nowrap px-3 py-2 pr-4 text-right text-[15px] font-bold tabular-nums text-neutral-950">{money(batch.totalAmount, batch.currency)}</td>
                  </tr>
                </tfoot>
              </table>
            </div>

            {top && top !== "LOW" && (
              <div className="flex items-start gap-2 rounded-lg border border-solid border-amber-200 bg-amber-50/70 px-3 py-2.5 text-[13px] text-amber-900">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
                <span>Highest risk is <b>{top}</b>. Open a payout in the table to read its reasons before you release.</span>
              </div>
            )}

            {usePasskey ? (
              <div className="flex items-start gap-3 rounded-lg border border-solid border-emerald-200 bg-emerald-50/60 px-4 py-3">
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-md bg-emerald-700 text-white"><Fingerprint className="h-4 w-4" /></span>
                <div className="min-w-0">
                  <p className="m-0 text-sm font-bold text-emerald-900">Confirm with your passkey</p>
                  <p className="m-0 mt-0.5 text-[13px] leading-5 text-neutral-600">
                    Your passkey confirms this exact batch release:
                    {" "}<b>{money(batch.totalAmount, batch.currency)}</b> to {batch.items.length} {batch.items.length === 1 ? "payee" : "payees"}.
                    Use your fingerprint, face or device PIN when asked. No code is emailed.
                  </p>
                </div>
              </div>
            ) : release?.challengeRequired ? (
              <div>
                <p className="m-0 text-[13px] text-neutral-600">
                  Confirm this batch release with a one-time code.
                </p>
                <div className="mt-3 grid gap-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
                  <div>
                    <p className="m-0 text-xs font-bold text-neutral-800">1. Get a code</p>
                    <p className="m-0 mt-0.5 min-h-[32px] text-[11px] leading-4 text-neutral-500">
                      {codeSent && codeExpiresAt
                        ? <>{codeHint} {secondsLeft > 0 ? <>Expires in <span className="font-mono font-bold text-neutral-700">{clock(secondsLeft)}</span>.</> : <span className="font-bold text-red-600">Expired, send a new one.</span>}</>
                        : "Sent to the email or phone on your admin account."}
                    </p>
                    <button
                      type="button"
                      disabled={sendingCode || busy || resendIn > 0}
                      onClick={() => void sendReleaseCode()}
                      className={`${quietButton} mt-2 w-full !h-11`}
                    >
                      {sendingCode ? <Loader2 className="h-4 w-4 animate-spin" /> : codeSent ? <Check className="h-4 w-4 text-emerald-700" /> : <ShieldCheck className="h-4 w-4" />}
                      {!codeSent ? "Send code" : resendIn > 0 ? `Code sent · resend in ${resendIn}s` : "Resend code"}
                    </button>
                  </div>
                  <div>
                    <label htmlFor="batch-release-code" className="m-0 block text-xs font-bold text-neutral-800">2. Enter the code</label>
                    <p className="m-0 mt-0.5 min-h-[32px] text-[11px] leading-4 text-neutral-500">Six digits. Press Enter to release.</p>
                    <input
                      id="batch-release-code"
                      value={releaseCode}
                      onChange={(event) => setReleaseCode(event.target.value.replace(/\D/g, "").slice(0, 6))}
                      onKeyDown={(event) => { if (event.key === "Enter" && releaseCode.length === 6 && secondsLeft > 0 && !busy) void authorize(); }}
                      disabled={!codeSent || busy}
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      autoFocus={codeSent}
                      placeholder="000000"
                      className="mt-2 h-11 w-full rounded-lg border border-solid border-neutral-300 bg-white px-3 text-center font-mono text-lg tracking-[0.4em] text-neutral-900 outline-none transition [font-family:inherit] placeholder:text-neutral-300 focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15 disabled:bg-neutral-100 disabled:text-neutral-400"
                    />
                  </div>
                </div>
              </div>
            ) : (
              <p className="m-0 text-[13px] text-neutral-600">Another admin formed this batch, so you can release it directly.</p>
            )}

            {modalError && <p className="m-0 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{modalError}</p>}
          </div>
        </DisbursementModal>
      )}

      {openItem && (
        <PayoutModal item={openItem} batch={batch} onClose={() => setOpenItem(null)} />
      )}
    </div>
  );
}

function PayoutModal({ item, batch, onClose }: { item: BatchItem; batch: BatchDetail; onClose: () => void }) {
  const itemStatus = ITEM_STATUS[item.status] || { label: readable(item.status), tone: "grey" as Tone };
  const flags = item.riskFlags ?? [];
  const row = (label: string, value: ReactNode, mono = false) => (
    <div className="flex items-start justify-between gap-4 border-0 border-b border-solid border-neutral-100 py-2.5 last:border-b-0">
      <dt className="shrink-0 text-[13px] text-neutral-500">{label}</dt>
      <dd className={`m-0 min-w-0 text-right text-[13px] font-bold text-neutral-900 ${mono ? "break-all font-mono" : ""}`}>{value}</dd>
    </div>
  );
  return (
    <DisbursementModal
      title={money(item.amount, item.currency)}
      subtitle={`${sourceLabel(item)} · ${batch.batchReference}`}
      icon={<Wallet className="h-5 w-5" />}
      onClose={onClose}
      footer={(
        <div className="flex justify-end">
          <button type="button" onClick={onClose} className={`${quietButton} !h-10 px-4`}>Close</button>
        </div>
      )}
    >
      <dl className="m-0">
        {row("Payee", item.payoutAccount.accountName || "Unnamed")}
        {row("Network", networkName(item.payoutAccount.provider))}
        {row("Account", item.payoutAccount.accountNumber, true)}
        {row("Payout reference", item.externalReferenceId, true)}
        {row("Status", <Pill tone={itemStatus.tone}>{itemStatus.label}</Pill>)}
        {row("Risk", item.riskLevel ? <Pill tone={RISK_TONE[item.riskLevel] || "grey"}>{item.riskLevel}</Pill> : "Not scored")}
      </dl>
      <div className="mt-4">
        <p className="m-0 text-[11px] font-bold uppercase tracking-wide text-neutral-500">Why it was flagged</p>
        {flags.length ? (
          <ul className="m-0 mt-2 list-none space-y-1.5 p-0">
            {flags.map((flag) => (
              <li key={flag} className="flex items-start gap-2 text-[13px] text-neutral-800">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600" />
                {RISK_FLAG_LABELS[flag] || readable(flag)}
              </li>
            ))}
          </ul>
        ) : (
          <p className="m-0 mt-2 text-[13px] text-neutral-500">Nothing was flagged on this payout.</p>
        )}
      </div>
    </DisbursementModal>
  );
}
