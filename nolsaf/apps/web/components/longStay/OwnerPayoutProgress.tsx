"use client";

import Link from "next/link";
import { useState } from "react";
import { ArrowUpRight, Check, CheckCircle2, Wallet } from "lucide-react";
import apiClient from "@/lib/apiClient";

export type PayoutTrail = {
  settlementVerifiedAt?: string | null;
  requestedAt: string | null;
  receivedAt: string | null;
  approvedAt: string | null;
  transfer: {
    status: string; reference: string; amount: number; createdAt: string;
    approvedAt: string | null; batchedAt: string | null; authorizedAt: string | null;
    submittedAt: string | null; paidAt: string | null; failedAt: string | null; updatedAt: string;
  } | null;
  previousFailures: { reference: string; at: string }[];
};

export type PayoutTracking = PayoutTrail & {
  tzsPerUsd?: number | null; settlementPending?: boolean; leaseCurrency?: string; leaseShare?: number;
  photo?: string | null; district?: string | null; commission?: number | null;
  currency: string; amount: number | null; deduction: number; sent: number | null;
  status: string; canAsk: boolean; changed: boolean;
  paidAt: string | null; movedAt: string | null; releasedAt: string | null;
  account: { id: number; provider: string; suffix: string; changedAt: string; availableAt: string | null } | null;
};

const labels: Record<string, string> = {
  REQUESTED: "Finance approval", APPROVED: "Awaiting batch", BATCHED: "Awaiting release",
  AUTHORIZED: "Authorized", SUBMITTED: "Submitted to provider", PROCESSING: "Processing",
  PAID: "Provider paid", FAILED: "Transfer failed", SECURITY_REVIEW: "Security review",
  RECOVERY_PENDING: "Recovery pending", RECOVERED: "Recovered",
};
export function trailLabel(trail: PayoutTrail) {
  const t = trail.transfer;
  if (t && t.status !== "PAID") return labels[t.status] ?? "Finance review";
  if (trail.receivedAt) return "Receipt confirmed";
  if (t) return "Provider paid";
  if (trail.requestedAt) return "Owner requested";
  return null;
}
export function receiptDue(t: PayoutTracking) {
  return t.currency === "TZS" && t.status === "RELEASED" && t.transfer?.status === "PAID" &&
    !t.receivedAt && t.sent != null && t.sent > 0 && t.transfer.amount === t.sent;
}
export function payoutStage(t: PayoutTracking) {
  if (t.status.startsWith("REFUND") || t.status === "NONE") return null;
  if (t.settlementPending) {
    if (t.status === "HELD") return "Held until handover";
    if (t.canAsk) return !t.account ? "Set up account" : t.account.availableAt ? "Security wait" : t.changed ? "Renew request" : "Request TZS payout";
    return "Awaiting finance verification";
  }
  if (t.currency !== "TZS") return t.status === "RELEASED" ? "Historical record" : "Currency review";
  if (t.status === "RELEASED" && t.sent === 0) return "No transfer due";
  if (t.canAsk) return !t.account ? "Set up account" : t.account.availableAt ? "Security wait" : t.changed ? "Renew request" : "Request payout";
  if (!t.transfer && t.status === "RELEASED") return "Recorded payout";
  if (t.settlementVerifiedAt && !t.transfer && t.status === "READY") return "Awaiting approval";
  if (!t.transfer && t.status === "REVIEW") return t.requestedAt ? "Requested · Under review" : "Under review";
  return trailLabel(t);
}
const date = (value: string) => new Date(value).toLocaleString("en-GB", { timeZone: "Africa/Dar_es_Salaam", dateStyle: "medium", timeStyle: "short" }) + " EAT";
const amount = (n: number) => "TZS " + n.toLocaleString("en-US");
const button = "inline-flex min-h-9 cursor-pointer items-center justify-center gap-2 rounded-lg border-0 bg-[#02665e] px-3.5 text-[13px] font-semibold text-white no-underline transition hover:bg-[#014e47] hover:text-white disabled:opacity-60";
const providers: Record<string, string> = { mpesa: "M-Pesa", vodacom: "M-Pesa", airtel: "Airtel Money", tigo: "Mixx by Yas", yas: "Mixx by Yas", halopesa: "HaloPesa", azampesa: "AzamPesa" };

export function TransferTimeline({ trail }: { trail: PayoutTrail }) {
  const t = trail.transfer;
  const steps = [
    ["Requested", trail.requestedAt], ["TZS verified", trail.settlementVerifiedAt], ["Admin approved", trail.approvedAt], ["Finance queue", t?.createdAt],
    ["Finance approved", t?.approvedAt], ["Batched", t?.batchedAt], ["Authorized", t?.authorizedAt],
    ["Submitted", t?.submittedAt], ["Provider paid", t?.paidAt], ["Received", trail.receivedAt],
  ] as const;
  return <div className="mt-3">
    {t && <p className="mb-2 mt-0 flex flex-wrap items-center gap-2 text-xs text-neutral-600">
      Transfer reference <code className="select-all break-all font-semibold text-neutral-900">{t.reference}</code>
    </p>}
    <details>
      <summary className="cursor-pointer text-xs font-semibold text-teal-800">Transfer history · East Africa time</summary>
      <ol className="mb-0 mt-2 list-none p-0">
        {steps.slice().sort((a, b) => Date.parse(a[1] || "") - Date.parse(b[1] || "")).map(([label, at]) => at && <li key={label} className="flex flex-wrap items-center justify-between gap-1 py-1 text-xs text-neutral-700">
          <span className="inline-flex items-center gap-1.5"><Check className="size-3.5 text-emerald-700" aria-hidden />{label}</span>
          <time dateTime={at} className="tabular-nums">{date(at)}</time>
        </li>)}
        {t && t.status !== "PAID" && <li className="py-1 text-xs font-semibold">{trailLabel(trail)} · {date(t.failedAt || t.updatedAt)}</li>}
      </ol>
      {trail.previousFailures.map(f => <p key={f.reference} className="text-xs text-amber-900">Previous attempt failed · {f.reference} · {date(f.at)}</p>)}
    </details>
  </div>;
}

export default function OwnerPayoutProgress({ tracking: t, bookingRef, onChanged, embedded = false }: {
  embedded?: boolean;
  tracking: PayoutTracking; bookingRef: string; onChanged: () => void;
}) {
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  if (t.status.startsWith("REFUND") || t.status === "NONE") return null;
  if (t.currency !== "TZS" && !t.settlementPending) return <p className="my-2 rounded-md bg-amber-50 p-3 text-xs leading-5 text-amber-900">
    This lease is in {t.currency}. Payouts are sent in TZS only. <Link href="/owner/support" className="font-semibold underline">Contact support</Link>
  </p>;
  const transfer = t.transfer;
  const account = t.account;
  const receipt = receiptDue(t);
  const available = t.canAsk && account && !account.availableAt;
  const key = receipt ? transfer?.reference : available && account ? String(account.id) + account.changedAt + t.amount : "";
  const action = receipt ? "Confirm receipt" : t.changed ? "Renew request" : t.settlementPending ? "Request TZS payout" : "Request payout";
  const label = payoutStage(t) ?? (t.status === "HELD" ? "Held until handover" : "Awaiting review");
  const failed = transfer?.status === "FAILED";
  const security = transfer?.status === "SECURITY_REVIEW";
  const paid = t.status === "RELEASED" && t.sent != null;
  const value = paid ? t.sent : transfer?.amount ?? t.amount;
  const step = t.receivedAt ? 5 : transfer?.status === "PAID" ? 4 : transfer?.submittedAt ? 3 :
    transfer ? 2 : t.requestedAt && !t.changed ? 1 : 0;
  async function submit() {
    if (!key || key !== confirm || busy) return;
    setBusy(true);
    setError("");
    try {
      await apiClient.post("/api/owner/long-stay/tenancies/" + encodeURIComponent(bookingRef) + "/payout/" + (receipt ? "receive" : "request"),
        receipt ? { reference: transfer?.reference } : { accountId: account?.id, changedAt: account?.changedAt });
      setConfirm("");
      onChanged();
    } catch (err) {
      const message = (err as { response?: { data?: { error?: unknown } } })?.response?.data?.error;
      setError(typeof message === "string" ? message : "Could not confirm the update. Refresh the booking before retrying.");
    } finally { setBusy(false); }
  }
  return <section aria-label="Payout tracking" className={embedded ? "min-w-0" : "@container mt-3 min-w-0"}>
    {!embedded && <>
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div>
        <p className="m-0 text-[13px] text-slate-600">{t.settlementPending ? "Your share, before conversion to TZS" : paid ? "Settlement" : transfer ? "Transfer amount" : "Before claim deductions"}</p>
        <p className="mb-0 mt-0.5 text-2xl font-bold tabular-nums tracking-tight text-slate-950">{t.settlementPending && t.leaseShare ? "USD " + t.leaseShare.toLocaleString("en-US") : value == null || (!paid && !value) ? "Amount pending" : amount(value)}</p>
      </div>
      <span className={"inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold " + (failed || security || t.status === "REVIEW" || t.canAsk ? "bg-amber-50 text-amber-900" : "bg-emerald-50 text-emerald-800")}>
        {t.receivedAt ? <CheckCircle2 className="size-4" aria-hidden /> : <Wallet className="size-4" aria-hidden />}{label}
      </span>
    </div>
    {t.deduction > 0 && <p className="mb-0 mt-1 text-xs text-neutral-600">{t.leaseCurrency || t.currency} {t.deduction.toLocaleString("en-US")} applied to claims</p>}
    {(!paid || transfer) && <ol className="my-5 grid list-none grid-cols-5 p-0">
      {["Request", "Review", "Finance", "Transfer", "Receipt"].map((name, i) =>
        <li key={name} aria-current={step === i ? "step" : undefined} className={"relative min-w-0 text-center text-[11px] @md:text-xs " + (i === step ? "font-semibold text-slate-950" : "font-medium text-slate-600")}>
          {i > 0 && <span aria-hidden className={"absolute right-1/2 top-[11px] h-0.5 w-full " + (i <= step ? "bg-[#02665e]" : "bg-slate-200")} />}
          <span aria-hidden className={"relative z-10 mx-auto mb-1.5 grid size-6 place-items-center rounded-full " + (i < step ? "bg-[#02665e] text-white" : i === step ? failed || security ? "bg-amber-400" : "bg-white ring-2 ring-inset ring-[#02665e]" : "bg-white ring-2 ring-inset ring-slate-200")}>
            {i < step ? <Check className="size-3.5" strokeWidth={3} /> : i === step && !failed && !security ? <span className="size-2 rounded-full bg-[#02665e]" /> : null}
          </span>
          {name}
        </li>)}
    </ol>}
    </>}
    <div className="text-[13px] leading-5 text-slate-600">
      {t.settlementPending && t.status !== "HELD" && <p className="mb-1 mt-0">Paid in TZS. NoLSAF checks the exchange rate of the tenant's payment before sending it.</p>}
      {t.settlementVerifiedAt && <p className="mb-1 mt-0 font-medium text-teal-800">TZS settlement verified · {date(t.settlementVerifiedAt)}{t.tzsPerUsd && <span className="block tabular-nums">1 USD = {t.tzsPerUsd.toLocaleString("en-US", {maximumFractionDigits: 6})} TZS</span>}</p>}
      {t.canAsk ? !account ? <Link className={button + " mt-1"} href="/owner/payouts/account">Add a payout account<ArrowUpRight className="size-4" aria-hidden /></Link>
        : <>
          <p className="m-0 font-semibold text-neutral-900">{providers[account.provider.toLowerCase()] ?? account.provider} · •••• {account.suffix}</p>
          {account.availableAt ? "Security wait until " + date(account.availableAt) : t.changed ? "The payout account changed. Review the new destination before renewing." : t.settlementPending ? null : "NoLSAF reviews requests before finance releases funds. Outstanding claims may reduce the amount."}
        </>
        : failed ? "Transfer failed. NoLSAF must review the failed attempt before retrying."
        : security ? "Finance is checking this transfer. No new request is needed."
        : t.receivedAt ? "You confirmed receipt on " + date(t.receivedAt)
        : receipt ? "Check your account balance. Confirm only after the funds arrive."
        : paid && t.sent === 0 ? "No funds remain to transfer."
        : t.status === "HELD" ? "The first month is held until move-in is confirmed."
        : transfer ? "Last transfer update · " + date(transfer.updatedAt)
        : t.requestedAt ? "Request submitted · " + date(t.requestedAt)
        : "Open the booking for settlement details."}
    </div>
    {(available || receipt) && <div className="mt-3">
      {confirm && confirm === key ? <div className="space-y-2 rounded bg-neutral-50 p-3">
        <p className="m-0 text-xs leading-5 text-neutral-800">{receipt ? "I have received " + amount(t.sent!) + " for transfer " + transfer?.reference + "." : t.settlementPending ? "Send this booking to Finance for a TZS payout? The final amount will appear after settlement verification and any claim deductions." : "Request " + amount(t.amount!) + " for " + bookingRef + " using the account above? NoLSAF will review any claim deductions before transfer."}</p>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={submit} disabled={busy} className={button}>{busy ? "Saving…" : receipt ? "Yes, received" : "Submit request"}</button>
          <button type="button" disabled={busy} className="cursor-pointer border-0 bg-transparent px-2 text-xs font-semibold" onClick={() => setConfirm("")}>Cancel</button>
        </div>
      </div> : <button type="button" className={button} onClick={() => setConfirm(key || "")}>{action}<ArrowUpRight className="size-4" aria-hidden /></button>}
    </div>}
    {error && <p role="alert" className="text-xs text-red-800">{error}</p>}
    {(t.requestedAt || transfer) && <TransferTimeline trail={t} />}
    {(failed || receipt) && <Link href="/owner/support" className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-teal-800">Get transfer help <ArrowUpRight className="size-3" aria-hidden /></Link>}
  </section>;
}
