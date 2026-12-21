"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowUpRight, BadgeCheck, ChevronDown, Clock3, Download, CircleHelp, Banknote, ArrowRight, KeyRound, Landmark, Mail, ReceiptText, RefreshCw, Search } from "lucide-react";
import apiClient from "@/lib/apiClient";
import OwnerPayoutProgress, { payoutStage, receiptDue, type PayoutTracking } from "./OwnerPayoutProgress";
import { OWNER_PAYOUT } from "./TenancyDetail";

type PaymentBooking = {
  tracking?: PayoutTracking;
  ref: string;
  homeTitle: string | null;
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
  { key: "other", label: "Other records", color: "bg-slate-600" },
] as const;
type Stage = typeof stages[number]["key"];
const stageForStatus: Record<string, Stage> = {
  HELD: "held", READY: "review", REVIEW: "review", APPROVED: "review", RELEASED: "sent",
  REFUND_DUE: "refund", REFUNDED: "refund",
};
const control = "inline-flex min-h-9 cursor-pointer items-center justify-center gap-1.5 rounded border border-solid border-[#ccddd9] bg-white px-3 text-xs font-semibold text-[#075b50] no-underline transition-colors hover:bg-[#eff8f5] focus-visible:outline-teal-700";
const primary = "inline-flex min-h-9 items-center justify-center gap-1.5 rounded bg-[#02665e] px-3 text-xs font-semibold text-white no-underline hover:bg-[#014e47] hover:text-white focus-visible:outline-teal-700";
const columns = "@4xl:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)_1rem]";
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
  const stage: Stage = code === "RELEASED" && payment?.payoutAmount === 0 ? "other" : stageForStatus[code] ?? (waiting ? "payment" : "other");
  const handover = booking.needsHandover ?? (booking.status === "MOVE_IN" && booking.landlordMoveInConfirmed === false);
  const label = (booking.tracking && payoutStage(booking.tracking)) ?? OWNER_PAYOUT[code]?.label ?? (waiting ? "Awaiting payment" : "No payout recorded");
  const detail = handover ? "Complete your handover record with the balance you received. " + (OWNER_PAYOUT[code]?.detail ?? "")
    : booking.status === "DISPUTED" && stage === "held" ? "Your payout is on hold while NoLSAF reviews the reported issue."
    : OWNER_PAYOUT[code]?.detail ?? (waiting ? "The tenant still needs to pay the first month." : "Open the booking for the full payment history.");
  const request = Boolean(booking.tracking?.canAsk);
  const acknowledge = Boolean(booking.tracking && receiptDue(booking.tracking));
  return { booking, payment, stage, handover, label, detail, request, acknowledge };
}

type Row = ReturnType<typeof paymentInfo>;

function PayoutEnquiry({ row }: { row: Row }) {
  const [email, setEmail] = useState(process.env.NEXT_PUBLIC_SUPPORT_EMAIL || "support@nolsaf.com");
  const [note, setNote] = useState(row.stage === "sent" ? "Please help me trace this transfer." : "Please confirm the current status and whether you need anything from me.");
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
  const body = ["Hello NoLSAF,", "", "Booking " + row.booking.ref, "Status: " + row.label, "", note.trim()].join("\n");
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

function PaymentRow({ row, refresh, expand }: { row: Row; expand: boolean; refresh: () => void }) {
  const { booking, payment, stage, label, detail, handover } = row;
  const [asking, setAsking] = useState(false);
  const href = "/owner/long-stays/" + encodeURIComponent(booking.ref);
  const released = stage === "sent";
  const amount = released ? cash(payment?.payoutAmount, booking.currency) : "—";
  const tone = released ? "text-emerald-800 bg-emerald-50" : stage === "refund" || handover ? "text-amber-900 bg-amber-50"
    : stage === "review" ? "text-indigo-800 bg-indigo-50" : "text-slate-700 bg-slate-100";
  return (
    <li className="border-0 border-t border-solid border-[#e2ebe8]">
      <details className="group" open={expand || undefined}>
        <summary className={"grid cursor-pointer list-none grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2 px-3 py-3 text-[13px] text-slate-800 transition-colors hover:bg-[#f7fbfa] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-teal-700 group-open:bg-[#f4faf8] @lg:px-5 [&::-webkit-details-marker]:hidden " + columns}>
          <span className="min-w-0 [overflow-wrap:anywhere]">
            <strong className="block text-sm font-semibold text-slate-950">{booking.homeTitle || "Long stay"}</strong>
            <span className="mt-0.5 block text-xs text-slate-500">{[booking.otherPartyName, booking.ref].filter(Boolean).join(" · ")}</span>
          </span>
          <span className="col-span-2 row-start-2 min-w-0 @4xl:col-span-1 @4xl:row-auto">
            <span className="font-medium">{payment?.paidAt ? "First month paid" : stage === "payment" ? "Awaiting payment" : "Payment unconfirmed"}</span>
            {payment?.paidAt && <span className="mt-0.5 block text-xs text-slate-500">{date(payment.paidAt)}</span>}
          </span>
          <span className="col-span-2 flex flex-wrap items-center gap-1.5 @4xl:col-span-1">
            <span className={"inline-flex items-center gap-1.5 rounded px-2 py-1 text-xs font-semibold " + tone}>
              <span className="size-1.5 shrink-0 rounded-full bg-current" />{label}
            </span>
            {handover && <span className="text-xs font-semibold text-amber-800">Handover pending</span>}
          </span>
          <span className="col-span-2 min-w-0 text-xs text-slate-500 @4xl:col-span-1 @4xl:text-right">
            {released ? <>
              <strong className="block text-sm font-semibold tabular-nums text-slate-950">{amount === "—" ? "Amount unavailable" : amount}</strong>
              {date(payment?.releasedAt)}
            </> : row.request && booking.tracking?.amount ? <strong className="text-sm font-bold tabular-nums text-teal-800">{cash(booking.tracking.amount, "TZS")}<span className="block text-[11px] font-normal text-neutral-500">Before deductions</span></strong> : stage === "refund" ? "Tenant refund" : stage === "other" ? "—" : "No transfer yet"}
          </span>
          <ChevronDown className="col-start-2 row-start-1 size-4 text-[#02665e] transition-transform group-open:rotate-180 motion-reduce:transition-none @4xl:col-auto @4xl:row-auto" aria-hidden />
        </summary>
        <div className="bg-[#f4faf8] px-3 pb-4 @lg:px-5">
          {booking.tracking && <OwnerPayoutProgress bookingRef={booking.ref} tracking={booking.tracking} onChanged={refresh} />}
          <div className="flex flex-wrap items-center justify-between gap-3 border-0 border-t border-solid border-[#d9e7e3] pt-3">
            <div className="min-w-0 flex-1 basis-64">
              {(!booking.tracking || stage === "refund" || stage === "payment" || handover) && <p className="m-0 text-[13px] leading-5 text-slate-800">{handover ? "Complete the move-in balance record." : detail}</p>}
              {payment?.balanceDue != null && <p className="mb-0 mt-1 text-xs text-slate-600">Lease balance at move-in · <strong className="tabular-nums">{cash(payment.balanceDue, booking.currency)}</strong></p>}
            </div>
            <div className="flex flex-wrap gap-2">
              {handover && <Link className={primary} href={href + "?tab=handover"}>Review handover</Link>}
              <Link className={control} href={href + "?tab=money"}>Money details <ArrowUpRight className="size-3.5" aria-hidden /></Link>
              <button type="button" className={control} aria-expanded={asking} onClick={() => setAsking(value => !value)}>
                <Mail className="size-3.5" aria-hidden />{asking ? "Close enquiry" : "Ask NoLSAF"}
              </button>
            </div>
          </div>
          {asking && <PayoutEnquiry row={row} />}
        </div>
      </details>
    </li>
  );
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
    <Link href="/owner/payouts/account" title="Manage payout account" className="group flex min-w-0 items-center gap-3 rounded-md bg-white px-3.5 py-3 text-neutral-900 no-underline ring-1 ring-neutral-200 transition hover:ring-emerald-500">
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
const panel = "overflow-hidden rounded-lg bg-white shadow-[0_14px_38px_-32px_rgba(15,23,42,0.5)] ring-1 ring-neutral-200";
const tool = "inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-md border-0 bg-transparent px-2.5 text-xs font-semibold text-neutral-600 no-underline transition hover:bg-neutral-100 hover:text-emerald-800 disabled:cursor-default disabled:opacity-50";
const tabs = [
  ["all", "All activity"], ["request", "Request payout"], ["pending", "Pending"], ["sent", "Sent"], ["refund", "Refunds"], ["handover", "Needs action"],
] as const;
type Tab = typeof tabs[number][0];

function inTab(row: Row, tab: Tab) {
  if (tab === "all") return true;
  if (tab === "request") return row.request;
  if (tab === "handover") return row.handover || row.acknowledge;
  if (tab === "pending") return ["held", "review", "payment"].includes(row.stage);
  return row.stage === tab;
}

function exportPayments(records: Row[]) {
  const cells = [
    ["Reference", "Property", "Tenant", "First month paid (EAT)", "Currency", "Move-in balance", "Payout status", "Sent amount", "Sent date (EAT)", "Request date (EAT)", "Transfer reference", "Receipt confirmed (EAT)"],
    ...records.map(({ booking, payment, label, stage }) => [
      booking.ref, booking.homeTitle, booking.otherPartyName, date(payment?.paidAt), booking.currency,
      payment?.balanceDue, label, stage === "sent" ? payment?.payoutAmount : null, stage === "sent" ? date(payment?.releasedAt) : "",
      date(booking.tracking?.requestedAt), booking.tracking?.transfer?.reference, date(booking.tracking?.receivedAt),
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
  const handovers = rows.filter(row => row.handover || row.acknowledge).length;
  const requestable = rows.filter(row => row.request);
  const requestTotal = requestable.reduce((sum, row) => sum + (row.booking.tracking?.amount ?? 0), 0);
  const pending = rows.filter(row => inTab(row, "pending")).length;
  const search = query.trim().toLowerCase();
  const matches = rows.filter(({ booking, label }) => (!selectedCurrency || booking.currency === selectedCurrency) &&
    [booking.homeTitle, booking.otherPartyName, booking.ref, booking.tracking?.transfer?.reference, label].join(" ").toLowerCase().includes(search));
  const visible = matches.filter(row => inTab(row, tab) && (stage === "all" || stage === row.stage) &&
    (!selectedMonth || (Number.isFinite(transferDate(row)) && monthFormat.format(transferDate(row)) === selectedMonth)));
  if (tab === "sent") visible.sort((a, b) => (transferDate(b) || 0) - (transferDate(a) || 0));
  const totals = new Map<string, number>();
  let incomplete = false;
  for (const row of visible) {
    if (row.stage !== "sent") continue;
    const { currency: code } = row.booking;
    if (!code || row.payment?.payoutAmount == null) { incomplete = true; continue; }
    totals.set(code, (totals.get(code) ?? 0) + Math.round(row.payment.payoutAmount * 100));
  }
  const selectTab = (next: Tab) => { setTab(next); setStage("all"); setMonth(""); };
  const openSummary = (next: Tab) => { selectTab(next); setCurrency(""); setQuery(""); };
  const ready = !loading && !error;

  return (
    <section aria-labelledby="ledger-heading" className="@container my-2 space-y-4 text-neutral-900">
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
        <div className="grid gap-2 bg-neutral-50 p-3 shadow-[inset_0_1px_0_0_#f1f5f9] @xl:grid-cols-2 @4xl:grid-cols-3">
          <button type="button" disabled={!ready} onClick={() => openSummary("sent")} className="group flex min-w-0 cursor-pointer items-center gap-3 rounded-md border-0 bg-white px-3.5 py-3 text-left ring-1 ring-neutral-200 transition hover:ring-emerald-500">
            <span className="grid size-8 shrink-0 place-items-center rounded-md bg-emerald-50 text-emerald-700"><Banknote className="size-4" aria-hidden /></span>
            <span className="min-w-0 flex-1">
              <span className={eyebrow + " block"}>Last transfer</span>
              <strong className="my-0.5 block text-sm font-bold tabular-nums text-neutral-950">{!ready ? "—" : latest ? cash(latest.payment?.payoutAmount, latest.booking.currency) : rows.some(row => row.stage === "sent") ? "Date unavailable" : "Nothing sent yet"}</strong>
              <span className="block text-[11px] text-neutral-500">{ready && latest ? date(latest.payment?.releasedAt) : "Transfer history"}</span>
            </span>
            <ArrowRight className="size-4 shrink-0 text-neutral-400 group-hover:text-emerald-700" aria-hidden />
          </button>
          <button type="button" disabled={!ready} onClick={() => openSummary(handovers ? "handover" : "pending")} className="group flex min-w-0 cursor-pointer items-center gap-3 rounded-md border-0 bg-white px-3.5 py-3 text-left ring-1 ring-neutral-200 transition hover:ring-emerald-500">
            <span className={"grid size-8 shrink-0 place-items-center rounded-md " + (handovers ? "bg-amber-50 text-amber-700" : "bg-indigo-50 text-indigo-700")}>
              {handovers ? <KeyRound className="size-4" aria-hidden /> : <Clock3 className="size-4" aria-hidden />}
            </span>
            <span className="min-w-0 flex-1">
              <span className={eyebrow + " block"}>{handovers ? "Needs your action" : "In progress"}</span>
              <strong className="my-0.5 block text-sm font-bold tabular-nums text-neutral-950">{!ready ? "—" : handovers ? handovers + " to confirm" : pending + (pending === 1 ? " booking" : " bookings")}</strong>
              <span className="block text-[11px] text-neutral-500">{handovers ? "Handovers and receipts" : pending ? "Track pending payments" : "No action required"}</span>
            </span>
            <ArrowRight className="size-4 shrink-0 text-neutral-400 group-hover:text-emerald-700" aria-hidden />
          </button>
          <div className="grid min-w-0 @xl:col-span-2 @4xl:col-span-1">{!loading && <PayoutAccount />}</div>
        </div>
      </div>

      <div className={panel}>
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 @lg:px-5">
          <h2 className="m-0 flex items-center gap-2 text-sm font-bold text-neutral-950"><ReceiptText className="size-4 text-emerald-700" aria-hidden />Transaction history</h2>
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
              return <button key={key} type="button" aria-pressed={tab === key} onClick={() => selectTab(key)}
                className="inline-flex min-h-10 cursor-pointer items-center gap-1.5 border-0 border-b-2 border-solid border-transparent bg-transparent px-0 text-xs font-semibold text-neutral-500 transition hover:text-emerald-800 aria-pressed:border-emerald-700 aria-pressed:text-emerald-800">
                {label}<span className={"rounded px-1.5 py-0.5 text-[10px] font-bold tabular-nums " + (tab === key ? "bg-emerald-50" : "bg-neutral-100")}>{count}</span>
              </button>;
            })}
          </div>
          {populated && <div className="flex flex-wrap items-center gap-2 px-4 py-3 @lg:px-5">
            <label className="relative min-w-0 flex-1 basis-56">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-neutral-400" aria-hidden />
              <input type="search" value={query} onChange={event => setQuery(event.target.value)} aria-label="Search property, tenant, reference or status" placeholder="Property, tenant, reference or status" className="h-9 w-full rounded-md border border-solid border-neutral-200 bg-white pl-9 pr-2 text-[13px] focus-visible:outline-emerald-700" />
            </label>
            {currencies.length > 1 && <select aria-label="Currency" value={selectedCurrency} onChange={event => setCurrency(event.target.value)} className={control}>
              <option value="">All currencies</option>{currencies.map(code => <option key={code}>{code}</option>)}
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
            <div aria-hidden className={"hidden items-center gap-x-3 bg-neutral-50 px-5 py-2.5 text-[10px] font-bold uppercase tracking-[0.1em] text-neutral-500 @4xl:grid " + columns}>
              <span>Booking</span><span>Tenant payment</span><span>Payout status</span><span className="text-right">Transfer</span>
            </div>
            <ul className="m-0 list-none p-0">{visible.map(row => <PaymentRow key={row.booking.ref} row={row} expand={visible.length === 1 && (row.request || row.acknowledge)} refresh={() => {
              setNotice((row.acknowledge ? "Receipt confirmed" : "Request submitted for review") + " · " + (row.booking.homeTitle || row.booking.ref));
              openSummary("all");
              refresh();
            }} />)}</ul>
          </> : <div role="status" className="flex flex-wrap items-center gap-3 px-4 py-5 @lg:px-5">
            <div className="min-w-0 flex-1 basis-52">
              <p className="m-0 text-[13px] font-semibold text-neutral-800">{search || selectedCurrency || stage !== "all" || selectedMonth ? "No matching transactions" :
                ({ request: "No payouts available to request", all: "No payments recorded yet", sent: "No transfers sent yet", pending: "No pending payments", refund: "No refunds recorded", handover: "No confirmations due" })[tab]}</p>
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
      </div>
    </section>
  );
}
