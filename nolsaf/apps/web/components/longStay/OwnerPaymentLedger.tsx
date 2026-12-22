"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { AlertCircle, Building2, Check, ArrowUpRight, BadgeCheck, ChevronDown, Clock3, Download, CircleHelp, Banknote, ArrowRight, KeyRound, Landmark, Mail, ReceiptText, RefreshCw, Search } from "lucide-react";
import apiClient from "@/lib/apiClient";
import FirstPayoutGuide from "./FirstPayoutGuide";
import OwnerPayoutProgress, { payoutStage, receiptDue, type PayoutTracking } from "./OwnerPayoutProgress";
import { OWNER_PAYOUT } from "./TenancyDetail";

type PaymentBooking = {
  tracking?: PayoutTracking;
  monthlyRent?: number | null;
  moveInDate?: string | null;
  endDate?: string | null;
  ref: string;
  homeTitle: string | null;
  roomLabel?: string | null;
  otherPartyName: string | null;
  status: string;
  currency: string | null;
  landlordMoveInConfirmed?: boolean;
  needsHandover?: boolean;
  landlordPayment?: {
    paidAt: string | null;
    balanceDue: number | null;
    payoutStatus: string | null;
    payoutAmount: number | null;
    releasedAt: string | null;
  };
};

const stages = [
  { key: "payment", label: "Awaiting payment", color: "bg-slate-400" },
  { key: "held", label: "Held", color: "bg-amber-500" },
  { key: "review", label: "In review or queued", color: "bg-indigo-500" },
  { key: "sent", label: "Sent", color: "bg-teal-600" },
  { key: "refund", label: "Refunds", color: "bg-rose-500" },
  { key: "blocked", label: "Settlement verification", color: "bg-amber-500" },
  { key: "other", label: "Other records", color: "bg-slate-600" },
] as const;
type Stage = typeof stages[number]["key"];
const stageForStatus: Record<string, Stage> = {
  HELD: "held", READY: "review", REVIEW: "review", APPROVED: "review", RELEASED: "sent",
  REFUND_DUE: "refund", REFUNDED: "refund",
};
const control = "inline-flex min-h-9 cursor-pointer items-center justify-center gap-1.5 rounded border border-solid border-[#ccddd9] bg-white px-3 text-xs font-semibold text-[#075b50] no-underline transition-colors hover:bg-[#eff8f5] focus-visible:outline-teal-700";
const primary = "inline-flex min-h-9 items-center justify-center gap-1.5 rounded bg-[#02665e] px-3 text-xs font-semibold text-white no-underline hover:bg-[#014e47] hover:text-white focus-visible:outline-teal-700";
const dateFormat = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Dar_es_Salaam" });

function date(iso?: string | null) {
  return iso ? dateFormat.format(new Date(iso)) + " EAT" : "";
}

function cash(value: number | null | undefined, currency: string | null) {
  return value == null || !currency ? "—" : currency + " " + value.toLocaleString("en-US", { maximumFractionDigits: 2 });
}

function paymentInfo(booking: PaymentBooking) {
  const payment = booking.landlordPayment;
  const code = payment?.payoutStatus || "NONE";
  const waiting = booking.status === "AWAITING_PAYMENT" && !payment?.paidAt;
  const blocked = Boolean(booking.tracking?.settlementPending && code !== "HELD");
  const stage: Stage = blocked ? "blocked" : code === "RELEASED" && payment?.payoutAmount === 0 ? "other" : stageForStatus[code] ?? (waiting ? "payment" : "other");
  const handover = booking.needsHandover ?? (booking.status === "MOVE_IN" && booking.landlordMoveInConfirmed === false);
  const label = (booking.tracking && payoutStage(booking.tracking)) ?? OWNER_PAYOUT[code]?.label ?? (waiting ? "Awaiting payment" : "No payout recorded");
  const detail = handover ? "Complete your handover record with the balance you received. " + (OWNER_PAYOUT[code]?.detail ?? "")
    : booking.status === "DISPUTED" && stage === "held" ? "Your payout is on hold while NoLSAF reviews the reported issue."
    : OWNER_PAYOUT[code]?.detail ?? (waiting ? "The tenant still needs to pay the first month." : "Open the booking for the full payment history.");
  const request = Boolean(booking.tracking?.canAsk);
  const acknowledge = Boolean(booking.tracking && receiptDue(booking.tracking));
  return { booking, payment, stage, handover, label, detail, request, acknowledge, blocked };
}

type Row = ReturnType<typeof paymentInfo>;

function PayoutEnquiry({ row }: { row: Row }) {
  const [email, setEmail] = useState(process.env.NEXT_PUBLIC_SUPPORT_EMAIL || "support@nolsaf.com");
  const [note, setNote] = useState(row.blocked ? "Please confirm the status of the TZS settlement for this " + row.booking.currency + " lease." : row.stage === "sent" ? "Please help me trace this transfer." : "Please confirm the current status and whether you need anything from me.");
  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/public/support", { signal: controller.signal })
      .then(response => response.ok ? response.json() : null)
      .then(data => {
        if (typeof data?.supportEmail === "string" && /^[^\s@?&#]+@[^\s@?&#]+$/.test(data.supportEmail)) setEmail(data.supportEmail);
      }).catch(() => {});
    return () => controller.abort();
  }, []);
  const subject = "Long-stay payout · " + row.booking.ref;
  const body = ["Hello NoLSAF,", "", "Booking " + row.booking.ref, "Status: " + row.label, ...(row.booking.tracking?.transfer ? ["Transfer: " + row.booking.tracking.transfer.reference] : []), "", note.trim()].join("\n");
  return (
    <div className="mt-3 grid gap-2 border-0 border-t border-solid border-[#d9e7e3] pt-3">
      <label className="grid gap-1.5 text-xs font-semibold text-slate-800">
        Ask about payout · {row.booking.ref}
        <textarea rows={2} maxLength={500} value={note} onChange={event => setNote(event.target.value)}
          className="w-full resize-y rounded border border-solid border-slate-300 bg-white p-2 text-[13px] font-normal leading-5 text-slate-800 focus-visible:outline-teal-700" />
      </label>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="m-0 text-xs leading-5 text-slate-600">Review and send in your email app. Your booking reference and status are included.</p>
        <a className={primary} href={"mailto:" + email + "?subject=" + encodeURIComponent(subject) + "&body=" + encodeURIComponent(body)}>
          <Mail className="size-4" aria-hidden />Open email
        </a>
      </div>
      <span className="text-xs text-slate-500">{email}</span>
    </div>
  );
}

function stayDate(value?: string | null) {
  return value ? new Date(value).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Africa/Dar_es_Salaam" }) : "";
}

function PaymentPath({ row }: { row: Row }) {
  const t = row.booking.tracking;
  const paid = row.payment?.paidAt;
  const transfer = t?.transfer;
  const refund = row.stage === "refund";
  const finished = row.stage === "sent" || t?.sent === 0;
  const milestones: Array<{ label: string; at?: string | null; done?: boolean }> = refund ? [
    { label: "Payment", at: paid },
    { label: "Refund", at: null, done: t?.status === "REFUNDED" },
  ] : [
    { label: "Payment", at: paid },
    ...(row.booking.status === "CANCELLED" ? [] : [{ label: "Move-in", at: t?.movedAt }]),
    ...(t?.requestedAt ? [{ label: "Request", at: t.requestedAt }] : []),
    { label: row.blocked ? "Verify TZS" : "Approval", at: t?.approvedAt, done: Boolean(transfer) || finished },
    { label: t?.sent === 0 ? "Settled" : "Transfer", at: transfer?.paidAt || row.payment?.releasedAt, done: finished },
    ...(t?.sent === 0 || (finished && !transfer) ? [] : [{ label: "Receipt", at: t?.receivedAt }]),
  ];
  const active = row.blocked ? milestones.findIndex(m => m.label === "Verify TZS") :
    milestones.findIndex(m => !m.at && !m.done);
  return <ol aria-label="Payment progress" className="m-0 flex min-w-0 list-none overflow-x-auto px-0 py-1">
    {milestones.map((m,i) => {
      const done = Boolean(m.at || m.done);
      const current = active === i;
      const warning = current && (row.blocked || transfer?.status === "FAILED" || t?.status === "REVIEW");
      return <li key={m.label} aria-current={current ? "step" : undefined} className="relative min-w-[3.25rem] flex-1 text-center">
        {i > 0 && <span aria-hidden className={"absolute right-1/2 top-2.5 h-px w-full " + (done ? "bg-teal-500" : "bg-slate-200")} />}
        <span className={"relative mx-auto grid size-5 place-items-center rounded-full ring-4 ring-white " +
          (done ? "bg-teal-700 text-white" : warning ? "bg-amber-100 text-amber-900" : current ? "bg-teal-100 text-teal-800" : "bg-slate-100 text-slate-400")}>
          {done ? <Check aria-hidden className="size-3" strokeWidth={3} /> : warning ? <AlertCircle aria-hidden className="size-3.5" /> : <span className="size-1.5 rounded-full bg-current" />}
        </span>
        <span className={"mt-1.5 block text-[11px] font-semibold " + (warning ? "text-amber-800" : done || current ? "text-teal-900" : "text-slate-500")}>
          {m.label}{done && <span className="sr-only"> completed</span>}
        </span>
        {m.at && <time dateTime={m.at} className="mt-0.5 hidden text-[10px] text-slate-500 @sm:block">{stayDate(m.at).replace(/ [0-9]{4}$/, "")}</time>}
      </li>;
    })}
  </ol>;
}

function PaymentRow({ row, refresh, expand }: { row: Row; expand: boolean; refresh: () => void }) {
  const { booking, payment, stage, label, detail, handover, blocked } = row;
  const [asking, setAsking] = useState(false);
  const [imageError, setImageError] = useState(false);
  const href = "/owner/long-stays/" + encodeURIComponent(booking.ref);
  const t = booking.tracking;
  const photo = t?.photo;
  const net = t?.sent ?? t?.transfer?.amount ?? (t?.amount ? t.amount : payment?.payoutAmount);
  const sent = stage === "sent";
  const warning = blocked || t?.transfer?.status === "FAILED" || t?.status === "REVIEW";
  const period = [stayDate(booking.moveInDate), stayDate(booking.endDate)].filter(Boolean).join(" – ");
  const showTracker = t && (t.settlementPending || t.currency === "TZS") && t.status !== "NONE" && stage !== "refund";
  const summary = blocked ? "Owner share before conversion" : sent ? "Transferred" : stage === "refund" ? "Tenant refund" :
    t?.transfer ? "Transfer amount" : t?.sent === 0 ? "Settled" : "Estimated payout";
  const amount = blocked || stage === "refund" || stage === "payment" || net == null ? null : net;
  const entries = [
    ["First month’s rent", cash(booking.monthlyRent, booking.currency)],
    ...(t?.commission != null && booking.status !== "CANCELLED" && stage !== "refund" ? [["Owner commission", cash(t.commission, booking.currency)]] : []),
    ...(t?.leaseCurrency === "USD" && t.leaseShare && stage !== "refund" ? [["Owner share before claims", cash(t.leaseShare, "USD")]] : []),
    ...(t?.deduction ? [["Applied to claims", cash(t.deduction, booking.currency)]] : []),
    ...(payment?.balanceDue != null ? [["Due directly to owner at move-in", cash(payment.balanceDue, booking.currency)]] : []),
  ];
  return <li className="border-0 border-t border-solid border-neutral-200 bg-white">
    <details className="group" open={expand || undefined}>
      <summary className="grid cursor-pointer list-none grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-4 px-4 py-4 focus-visible:outline-teal-700 @lg:px-5 @4xl:grid-cols-[minmax(0,1.1fr)_minmax(20rem,1.5fr)_minmax(9rem,0.7fr)_1rem] [&::-webkit-details-marker]:hidden">
        <div className="flex min-w-0 items-center gap-3">
          <div className="grid size-12 shrink-0 place-items-center overflow-hidden rounded-md bg-teal-50 text-teal-800 @lg:size-14">
            {photo && /^(https:\/\/|\/(?!\/))/.test(photo) && !imageError ?
              // eslint-disable-next-line @next/next/no-img-element
              <img alt="" loading="lazy" className="size-full object-cover" src={photo} onError={() => setImageError(true)} /> : <Building2 className="size-6" aria-hidden />}
          </div>
          <div className="min-w-0">
            <strong className="block truncate text-sm text-slate-950">{booking.homeTitle || "Long stay"}</strong>
            {booking.roomLabel && <span className="block text-xs font-medium text-teal-800">{booking.roomLabel}</span>}
            <span className="mt-0.5 block truncate text-xs text-slate-600">{[booking.otherPartyName, t?.district].filter(Boolean).join(" · ") || booking.ref}</span>
            {period && <span className="mt-1 block text-[11px] tabular-nums text-slate-500">{period}</span>}
          </div>
        </div>
        <div className="col-span-2 row-start-2 min-w-0 @4xl:col-span-1 @4xl:row-auto"><PaymentPath row={row} /></div>
        <div className="col-span-2 flex min-w-0 flex-wrap items-center justify-between gap-1 @4xl:col-span-1 @4xl:flex-col @4xl:items-end @4xl:text-right">
          <div>
            <span className="block text-[11px] font-medium text-slate-500">{summary}</span>
            {(amount != null || (blocked && t?.leaseShare)) ? <strong className="block text-base tabular-nums tracking-tight text-slate-950">{blocked ? cash(t?.leaseShare, booking.currency) : cash(amount, t?.currency ?? booking.currency)}</strong> : null}
          </div>
          <span className={"inline-flex items-center gap-1.5 rounded px-2 py-1 text-[11px] font-semibold " + (warning ? "bg-amber-50 text-amber-900" : sent || row.request ? "bg-teal-50 text-teal-800" : "bg-slate-100 text-slate-700")}>
            <span className="size-1.5 rounded-full bg-current" aria-hidden />{row.acknowledge ? "Confirm receipt" : label}
          </span>
        </div>
        <ChevronDown aria-hidden className="col-start-2 row-start-1 size-4 text-slate-500 transition-transform group-open:rotate-180 @4xl:col-auto @4xl:row-auto" />
      </summary>
      <div className="mx-4 border-0 border-t border-solid border-neutral-200 pb-3 @lg:mx-5">
        <div className="grid gap-4 py-4 @2xl:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] @2xl:gap-6">
          <div>
            <div className="flex flex-wrap items-center justify-between gap-1">
              <strong className="text-[13px] text-slate-900">Lease breakdown</strong>
              {payment?.paidAt && <span className="text-xs text-teal-800">First month paid · {date(payment.paidAt)}</span>}
            </div>
            <dl className="mb-0 mt-2 space-y-1.5">
              {entries.map(([name,value]) => <div key={name} className="flex flex-wrap justify-between gap-x-3 text-xs">
                <dt className="text-slate-600">{name}</dt><dd className="m-0 font-semibold tabular-nums text-slate-900">{value}</dd>
              </div>)}
            </dl>
          </div>
          <div className="min-w-0 border-0 border-t border-solid border-neutral-200 pt-3 @2xl:border-l @2xl:border-t-0 @2xl:pl-6 @2xl:pt-0">
            <strong className="mb-1 block text-[13px] text-slate-900">{blocked ? "TZS settlement" : stage === "refund" ? "Refund status" : "Payout details"}</strong>
            {showTracker && t ? <OwnerPayoutProgress embedded bookingRef={booking.ref} tracking={t} onChanged={refresh} />
              : <p className="m-0 text-xs leading-5 text-slate-600">{detail}</p>}
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 border-0 border-t border-solid border-neutral-100 pt-3">
          <span className="min-w-0 select-all break-all font-mono text-[11px] text-slate-500">Booking {booking.ref}</span>
          <div className="flex flex-wrap items-center gap-2">
            {handover && <Link className={primary} href={href + "?tab=handover"}>Review handover</Link>}
            <Link className={control} href={href + "?tab=money"}>Booking details <ArrowUpRight className="size-3.5" aria-hidden /></Link>
            <button type="button" className={control} aria-expanded={asking} onClick={() => setAsking(value => !value)}>
              <Mail className="size-3.5" aria-hidden />{asking ? "Close enquiry" : "Ask NoLSAF"}
            </button>
          </div>
        </div>
        {asking && <PayoutEnquiry row={row} />}
      </div>
    </details>
  </li>;
}


type Account = {
  type: string;
  isActive: boolean;
  isVerified: boolean;
  isDefault: boolean;
  provider: string;
  accountNumber: string;
  verifiedAt?: string | null;
  lastVerifiedAt?: string | null;
  destinationChangedAt?: string | null;
  createdAt?: string;
};

const providers: Record<string, string> = {
  azampesa: "AzamPesa", airtel: "Airtel Money", tigo: "Mixx by Yas", yas: "Mixx by Yas",
  mpesa: "M-Pesa", vodacom: "M-Pesa", halopesa: "HaloPesa", halotel: "HaloPesa",
};

function PayoutAccount() {
  const [waiting, setWaiting] = useState(false);
  const [account, setAccount] = useState<{ provider: string; suffix: string; verified: string; available: string } | "loading" | "missing" | "error">("loading");
  useEffect(() => {
    const controller = new AbortController();
    apiClient.get<{ accounts: Account[]; activeUsableFrom?: string | null; securityWaitingHours?: number }>("/api/owner/payouts/accounts", { signal: controller.signal })
      .then(({ data }) => {
        if (controller.signal.aborted) return;
        const verified = data.accounts.filter(item => item.isVerified && item.isActive && item.type === "MOBILE_MONEY");
        const active = verified.find(item => item.isDefault) ?? verified[0];
        if (!active) { setAccount("missing"); return; }
        const provider = active.provider || "Payout account";
        const digits = String(active.accountNumber ?? "").replace(/\D/g, "");
        const changed = Date.parse(active.destinationChangedAt || active.createdAt || "");
        const hours = data.securityWaitingHours ?? 72;
        const availableAt = data.activeUsableFrom === undefined
          ? changed + hours * 3600000
          : Date.parse(data.activeUsableFrom || "");
        const verifiedAt = active.lastVerifiedAt || active.verifiedAt;
        setWaiting(availableAt > Date.now());
        setAccount({
          provider: providers[provider.toLowerCase()] ?? provider,
          suffix: digits.length > 4 ? digits.slice(-4) : "",
          verified: verifiedAt && Number.isFinite(Date.parse(verifiedAt)) ? date(verifiedAt) : "",
          available: Number.isFinite(availableAt) ? new Date(availableAt).toISOString() : "",
        });
      })
      .catch(() => { if (!controller.signal.aborted) setAccount("error"); });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (!waiting || typeof account !== "object" || !account.available) return;
    const until = Date.parse(account.available);
    const timer = window.setInterval(() => {
      if (Date.now() >= until) setWaiting(false);
    }, 15000);
    return () => window.clearInterval(timer);
  }, [account, waiting]);

  return (
    <Link href="/owner/payouts/account" title="Manage payout account" className="group flex min-w-0 items-center gap-3 bg-white px-4 py-3 text-neutral-900 no-underline transition hover:bg-teal-50">
      <span className="grid size-8 shrink-0 place-items-center rounded-md bg-sky-50 text-sky-700"><Landmark className="size-4" aria-hidden /></span>
      <div className="min-w-0 flex-1">
        <p className={eyebrow}>Payout account</p>
        {typeof account === "object" ? <>
          <p className="my-0.5 flex flex-wrap items-center gap-1.5 text-sm font-bold text-neutral-950">
            {account.provider} {account.suffix && <span className="tabular-nums">•••• {account.suffix}</span>}
            <BadgeCheck className="size-4 text-emerald-700" aria-label="Verified" />
          </p>
          <p className={waiting ? "m-0 text-[11px] text-amber-800" : "m-0 text-[11px] text-neutral-500"}>
            {waiting ? "Available " + date(account.available) : account.verified ? "Verified " + account.verified : "Verified account"}
          </p>
        </> : <p className="mb-0 mt-1 text-sm font-bold">{account === "loading" ? "Checking…" : account === "missing" ? "Set up account" : "Check account status"}</p>}
      </div>
      <ArrowUpRight className="size-4 shrink-0 text-neutral-400 transition group-hover:text-emerald-700" aria-hidden />
    </Link>
  );
}

const eyebrow = "m-0 text-[10px] font-bold uppercase tracking-[0.12em] text-neutral-500";
const panel = "min-w-0 bg-white";
const tool = "inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-md border-0 bg-transparent px-2.5 text-xs font-semibold text-neutral-600 no-underline transition hover:bg-neutral-100 hover:text-emerald-800 disabled:cursor-default disabled:opacity-50";
const tabs = [
  ["all", "All activity"], ["request", "Request payout"], ["pending", "Pending"], ["sent", "Sent"], ["refund", "Refunds"], ["handover", "Needs action"],
] as const;
type Tab = typeof tabs[number][0];

function inTab(row: Row, tab: Tab) {
  if (tab === "all") return true;
  if (tab === "request") return row.request;
  if (tab === "handover") return row.handover || row.acknowledge || (row.blocked && row.request) || (row.request && !row.booking.tracking?.account);
  if (tab === "pending") return (row.blocked && !row.request) || (!row.request && ["held", "review", "payment"].includes(row.stage));
  return row.stage === tab;
}

function exportPayments(records: Row[]) {
  const cells = [
    ["Reference", "Property", "Unit", "Tenant", "First month paid (EAT)", "Lease currency", "Move-in balance", "Payout status", "Payout currency", "Sent amount", "Sent date (EAT)", "Request date (EAT)", "Transfer reference", "Receipt confirmed (EAT)", "Settlement verified (EAT)", "TZS per USD"],
    ...records.map(({ booking, payment, label, stage }) => [
      booking.ref, booking.homeTitle, booking.roomLabel ?? "", booking.otherPartyName, date(payment?.paidAt), booking.currency,
      payment?.balanceDue, label, booking.tracking?.settlementPending ? "TZS" : booking.tracking?.currency ?? booking.currency, stage === "sent" ? booking.tracking?.sent ?? payment?.payoutAmount : null, stage === "sent" ? date(payment?.releasedAt) : "",
      date(booking.tracking?.requestedAt), booking.tracking?.transfer?.reference, date(booking.tracking?.receivedAt), date(booking.tracking?.settlementVerifiedAt), booking.tracking?.tzsPerUsd,
    ]),
  ];
  const csv = cells.map(row => row.map(value => {
    const raw = String(value ?? "");
    const safe = typeof value === "string" && /^[\s]*[=+@-]/.test(raw) ? "'" + raw : raw;
    return '"' + safe.replace(/"/g, '""') + '"';
  }).join(",")).join("\r\n");
  const url = URL.createObjectURL(new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = "long-stay-payments.csv";
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export default function OwnerPaymentLedger({ bookings, loading, error, refresh }: {
  bookings: PaymentBooking[]; loading: boolean; error: boolean; refresh: () => void;
}) {
  const [tab, setTab] = useState<Tab>("all");
  const [stage, setStage] = useState<Stage | "all">("all");
  const [query, setQuery] = useState("");
  const [currency, setCurrency] = useState("");
  const [month, setMonth] = useState("");
  const [help, setHelp] = useState(false);
  const [notice, setNotice] = useState("");
  const [synced, setSynced] = useState("");
  useEffect(() => {
    if (!loading && !error) setSynced(new Date().toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Africa/Dar_es_Salaam" }));
  }, [loading, error, bookings]);

  const [live, setLive] = useState<PaymentBooking[] | null>(null);
  useEffect(() => { setLive(null); }, [bookings]);
  const records = live ?? bookings;
  const tracking = records.some(b => b.tracking && !b.tracking.receivedAt &&
    (b.tracking.requestedAt || b.tracking.transfer || b.tracking.account?.availableAt));
  useEffect(() => {
    if (!tracking || loading || error) return;
    const controller = new AbortController();
    let running = false;
    const timer = window.setInterval(async () => {
      if (document.hidden || running) return;
      running = true;
      try {
        const { data } = await apiClient.get<{ items: PaymentBooking[] }>("/api/owner/long-stay/tenancies", { params: { scope: "payments" }, signal: controller.signal });
        if (!controller.signal.aborted) {
          setLive(data.items);
          setSynced(new Date().toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Africa/Dar_es_Salaam" }));
        }
      } catch { /* Retain the last successful snapshot and sync time. */ }
      finally { running = false; }
    }, 45000);
    return () => { controller.abort(); window.clearInterval(timer); };
  }, [tracking, loading, error]);
  const rows = records.map(paymentInfo);
  const populated = rows.length > 0;
  const currencies = Array.from(new Set(rows.map(r => r.booking.currency).filter((c): c is string => Boolean(c)))).sort();
  const selectedCurrency = currencies.includes(currency) ? currency : "";
  const monthFormat = new Intl.DateTimeFormat("en-GB", { month: "short", year: "numeric", timeZone: "Africa/Dar_es_Salaam" });
  const transferDate = (row: Row) => row.stage === "sent" && row.payment?.releasedAt ? Date.parse(row.payment.releasedAt) : NaN;
  const transfers = rows.filter(row => Number.isFinite(transferDate(row))).sort((a, b) => transferDate(b) - transferDate(a));
  const months = Array.from(new Set(transfers.map(row => monthFormat.format(transferDate(row)))));
  const selectedMonth = tab === "sent" && months.includes(month) ? month : "";
  const latest = transfers[0];
  const actionCount = rows.filter(row => inTab(row, "handover")).length;
  const requestable = rows.filter(row => row.request && !row.blocked);
  const requestTotal = requestable.reduce((sum, row) => sum + (row.booking.tracking?.amount ?? 0), 0);
  const pending = rows.filter(row => inTab(row, "pending")).length;
  const search = query.trim().toLowerCase();
  const matches = rows.filter(({ booking, label }) => (!selectedCurrency || booking.currency === selectedCurrency) &&
    [booking.homeTitle, booking.roomLabel ?? "", booking.otherPartyName, booking.ref, booking.tracking?.transfer?.reference, label].join(" ").toLowerCase().includes(search));
  const visible = matches.filter(row => inTab(row, tab) && (stage === "all" || stage === row.stage) &&
    (!selectedMonth || (Number.isFinite(transferDate(row)) && monthFormat.format(transferDate(row)) === selectedMonth)));
  if (tab === "sent") visible.sort((a, b) => (transferDate(b) || 0) - (transferDate(a) || 0));
  const totals = new Map<string, number>();
  let incomplete = false;
  for (const row of visible) {
    if (row.stage !== "sent") continue;
    const code = row.booking.tracking?.currency ?? row.booking.currency;
    const sentAmount = row.booking.tracking?.sent ?? row.payment?.payoutAmount;
    if (!code || sentAmount == null) { incomplete = true; continue; }
    totals.set(code, (totals.get(code) ?? 0) + Math.round(sentAmount * 100));
  }
  const selectTab = (next: Tab) => { setTab(next); setStage("all"); setMonth(""); };
  const openSummary = (next: Tab) => { selectTab(next); setCurrency(""); setQuery(""); };
  const ready = !loading && !error;

  return (
    <section aria-labelledby="ledger-heading" className="@container my-2 overflow-hidden rounded-md border border-solid border-neutral-200 bg-white text-neutral-900">
      <div className={panel}>
        <header className="flex flex-wrap items-center gap-x-5 gap-y-2 px-4 py-3.5 @lg:px-5">
          <div className="min-w-0 flex-auto">
            <p className="m-0 text-[10px] font-bold uppercase tracking-[0.17em] text-emerald-700">Long stays</p>
            <h1 id="ledger-heading" className="mb-0 mt-0.5 text-xl font-bold tracking-tight text-neutral-950">Payments &amp; payouts</h1>
          </div>
          <div className="flex flex-wrap items-center gap-1">
            <button type="button" className={tool} onClick={refresh} disabled={loading} title="Refresh payments and payout account" aria-label="Refresh payments and payout account">
              <RefreshCw className={loading ? "size-3.5 motion-safe:animate-spin" : "size-3.5"} aria-hidden />
              {loading ? "Syncing" : ready && synced ? synced + " EAT" : "Refresh"}
            </button>
            <button type="button" className={tool} aria-expanded={help} onClick={() => setHelp(value => !value)}>
              <CircleHelp className="size-4" aria-hidden />Payout help
            </button>
            <Link className={primary} href="/owner/long-stays/bookings">Bookings <ArrowUpRight className="size-3.5" aria-hidden /></Link>
          </div>
        </header>
        {help && <div className="flex flex-wrap items-center gap-3 border-0 border-t border-solid border-neutral-100 px-5 py-3 text-xs leading-5 text-neutral-600">
          <p className="m-0 min-w-0 flex-1 basis-72">After move-in, open Request payout, select a booking and verify your mobile money destination. NoLSAF reviews the request before finance releases TZS. Confirm receipt only after checking your wallet.</p>
          <Link className={control} href="/owner/support">Contact support <ArrowUpRight className="size-3.5" aria-hidden /></Link>
        </div>}
        {ready && !populated ? null : <div className="grid gap-px border-0 border-y border-solid border-neutral-200 bg-neutral-200 @xl:grid-cols-2 @4xl:grid-cols-3">
          <button type="button" disabled={!ready} onClick={() => openSummary("sent")} className="group flex min-w-0 cursor-pointer items-center gap-3 border-0 bg-white px-4 py-3 text-left transition hover:bg-teal-50">
            <span className="grid size-8 shrink-0 place-items-center rounded-md bg-emerald-50 text-emerald-700"><Banknote className="size-4" aria-hidden /></span>
            <span className="min-w-0 flex-1">
              <span className={eyebrow + " block"}>Last transfer</span>
              <strong className="my-0.5 block text-sm font-bold tabular-nums text-neutral-950">{!ready ? "—" : latest ? cash(latest.booking.tracking?.sent ?? latest.payment?.payoutAmount, latest.booking.tracking?.currency ?? latest.booking.currency) : rows.some(row => row.stage === "sent") ? "Date unavailable" : "Nothing sent yet"}</strong>
              <span className="block text-[11px] text-neutral-500">{ready && latest ? date(latest.payment?.releasedAt) : "Transfer history"}</span>
            </span>
            <ArrowRight className="size-4 shrink-0 text-neutral-400 group-hover:text-emerald-700" aria-hidden />
          </button>
          <button type="button" disabled={!ready} onClick={() => openSummary(actionCount ? "handover" : requestable.length ? "request" : "pending")} className="group flex min-w-0 cursor-pointer items-center gap-3 border-0 bg-white px-4 py-3 text-left transition hover:bg-teal-50">
            <span className={"grid size-8 shrink-0 place-items-center rounded-md " + (actionCount ? "bg-amber-50 text-amber-700" : "bg-indigo-50 text-indigo-700")}>
              {actionCount ? <KeyRound className="size-4" aria-hidden /> : <Clock3 className="size-4" aria-hidden />}
            </span>
            <span className="min-w-0 flex-1">
              <span className={eyebrow + " block"}>{actionCount ? "Needs your action" : requestable.length ? "Ready to request" : "In progress"}</span>
              <strong className="my-0.5 block text-sm font-bold tabular-nums text-neutral-950">{!ready ? "—" : actionCount ? actionCount + (actionCount === 1 ? " booking" : " bookings") : requestable.length ? cash(requestTotal, "TZS") : pending + (pending === 1 ? " booking" : " bookings")}</strong>
              <span className="block text-[11px] text-neutral-500">{actionCount ? "Review required actions" : requestable.length ? "Before claim deductions" : pending ? "Track pending payments" : "No action required"}</span>
            </span>
            <ArrowRight className="size-4 shrink-0 text-neutral-400 group-hover:text-emerald-700" aria-hidden />
          </button>
          <div className="grid min-w-0 @xl:col-span-2 @4xl:col-span-1">{!loading && <PayoutAccount />}</div>
        </div>}
      </div>

      {ready && !populated ? <div className="border-0 border-t border-solid border-neutral-200"><FirstPayoutGuide account={<PayoutAccount />} /></div> : <div className={panel}>
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 @lg:px-5">
          <h2 className="m-0 flex items-center gap-2 text-sm font-bold text-neutral-950"><ReceiptText className="size-4 text-emerald-700" aria-hidden />Payout activity</h2>
          {ready && populated && <button type="button" className={control + " disabled:cursor-default disabled:opacity-50"} disabled={!visible.length} onClick={() => exportPayments(visible)}>
            <Download className="size-3.5" aria-hidden />Export CSV
          </button>}
        </div>
        {!ready ? <div className="flex items-center gap-3 px-5 pb-5 text-sm text-neutral-600" role={error ? "alert" : "status"}>
          {error ? <>Unable to load payments. <button type="button" className={control} onClick={refresh}>Retry</button></> : "Loading payments…"}
        </div> : <>
          {notice && <div role="status" className="mx-4 mb-2 flex items-center justify-between gap-2 border-l-2 border-teal-600 bg-teal-50 px-3 py-2 text-xs font-semibold text-teal-900">
            {notice}<button type="button" onClick={() => setNotice("")} className="cursor-pointer border-0 bg-transparent text-xs text-teal-900 underline">Dismiss</button>
          </div>}
          {requestable.length > 0 && <div className="mx-4 mb-2 flex flex-wrap items-center justify-between gap-2 rounded-md bg-emerald-50 px-3 py-2.5 @lg:mx-5">
            <div><p className="m-0 text-sm font-bold tabular-nums text-teal-950">{cash(requestTotal, "TZS")} <span className="text-xs font-normal">before claim deductions</span></p>
              <p className="mb-0 mt-0.5 text-xs text-teal-800">{requestable.length} {requestable.length === 1 ? "booking" : "bookings"} · Each request needs a verified mobile money account.</p></div>
            <button type="button" className={primary} onClick={() => openSummary("request")}>Review payouts <ArrowRight className="size-4" aria-hidden /></button>
          </div>}
          <div role="group" aria-label="Transaction filters" className="flex flex-wrap items-center gap-x-4 border-0 border-b border-solid border-neutral-200 px-4 @lg:gap-x-6 @lg:px-5">
            {tabs.map(([key, label]) => {
              const count = matches.filter(row => inTab(row, key)).length;
              if (!count && rows.length <= 1 && key !== "all" && key !== tab) return null;
              return <button key={key} type="button" aria-pressed={tab === key} onClick={() => selectTab(key)}
                className="inline-flex min-h-10 cursor-pointer items-center gap-1.5 border-0 border-b-2 border-solid border-transparent bg-transparent px-0 text-xs font-semibold text-neutral-500 transition hover:text-emerald-800 aria-pressed:border-emerald-700 aria-pressed:text-emerald-800">
                {label}<span className={"rounded px-1.5 py-0.5 text-[10px] font-bold tabular-nums " + (tab === key ? "bg-emerald-50" : "bg-neutral-100")}>{count}</span>
              </button>;
            })}
          </div>
          {(rows.length > 1 || search || selectedCurrency || stage !== "all" || selectedMonth) && <div className="flex flex-wrap items-center gap-2 px-4 py-3 @lg:px-5">
            <label className="relative min-w-0 flex-1 basis-56 @2xl:max-w-md">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-neutral-400" aria-hidden />
              <input type="search" value={query} onChange={event => setQuery(event.target.value)} aria-label="Search property, tenant, reference or status" placeholder="Property, tenant, reference or status" className="h-9 w-full rounded-md border border-solid border-neutral-200 bg-white pl-9 pr-2 text-[13px] focus-visible:outline-emerald-700" />
            </label>
            {currencies.length > 1 && <select aria-label="Lease currency" value={selectedCurrency} onChange={event => setCurrency(event.target.value)} className={control}>
              <option value="">All lease currencies</option>{currencies.map(code => <option key={code}>{code}</option>)}
            </select>}
            {tab === "all" && <select aria-label="Payout stage" className={control} value={stage} onChange={event => setStage(event.target.value as Stage | "all")}>
              <option value="all">All stages</option>
              {stages.map(item => <option key={item.key} value={item.key}>{item.label}</option>)}
            </select>}
            {tab === "sent" && months.length > 0 && <select aria-label="Transfer month" className={control} value={selectedMonth} onChange={event => setMonth(event.target.value)}>
              <option value="">All transfer months</option>{months.map(value => <option key={value}>{value}</option>)}
            </select>}
            <span role="status" className="text-xs tabular-nums text-neutral-500">{visible.length} of {rows.length}</span>
          </div>}
          {visible.length > 0 ? <>
            <ul className="m-0 list-none p-0">{visible.map(row => <PaymentRow key={row.booking.ref} row={row} expand={visible.length === 1} refresh={() => {
              setNotice((row.acknowledge ? "Receipt confirmed" : "Request submitted for review") + " · " + (row.booking.homeTitle || row.booking.ref));
              openSummary("all");
              refresh();
            }} />)}</ul>
          </> : <div role="status" className="flex flex-wrap items-center gap-3 px-4 py-5 @lg:px-5">
            <div className="min-w-0 flex-1 basis-52">
              <p className="m-0 text-[13px] font-semibold text-neutral-800">{search || selectedCurrency || stage !== "all" || selectedMonth ? "No matching transactions" :
                ({ request: "No payouts available to request", all: "No payments recorded yet", sent: "No transfers sent yet", pending: "No pending payments", refund: "No refunds recorded", handover: "No actions due" })[tab]}</p>
              <p className="mb-0 mt-1 text-xs leading-5 text-neutral-500">{populated ? "Change the filters to see other bookings." :
                ({ request: "Eligible TZS payouts appear here after move-in.", all: "Bookings appear here when the first month’s payment is due.", sent: "Released payouts will show the amount, date and booking reference.", pending: "Payments awaiting collection, handover or approval will appear here.", refund: "Pending and completed tenant refunds will appear here.", handover: "When a tenant moves in, you can review the balance and confirm handover here." })[tab]}</p>
            </div>
            {populated ? <button type="button" onClick={() => openSummary("all")} className={control}>Clear filters</button> :
              <Link href="/owner/long-stays" className={control}>Long-stay actions <ArrowRight className="size-3.5" aria-hidden /></Link>}
          </div>}
          {(totals.size > 0 || incomplete || rows.length >= 100) && <footer className="flex flex-wrap items-center gap-x-4 gap-y-1 bg-neutral-50 px-5 py-3 text-xs text-neutral-600">
            {totals.size > 0 && <span className={eyebrow}>Sent in this view</span>}
            {Array.from(totals, ([code, cents]) => <strong key={code} className="tabular-nums text-emerald-800">{cash(cents / 100, code)}</strong>)}
            {incomplete && <span>Unavailable amounts excluded.</span>}
            {rows.length >= 100 && <span>Latest 100 records only.</span>}
          </footer>}
        </>}
      </div>}
    </section>
  );
}
