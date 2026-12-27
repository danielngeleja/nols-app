"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  AlertTriangle,
  ArrowLeft,
  Ban,
  CalendarClock,
  Check,
  CheckCircle2,
  Clock,
  Landmark,
  Loader2,
  Printer,
  ShieldCheck,
  Smartphone,
  Star,
  Wallet,
  X,
  Zap,
} from "lucide-react";
import apiClient from "@/lib/apiClient";
import { useAdminHref, useAdminQueryId } from "@/lib/adminRecordRefs";
import DriversHeader, { DRIVER_MOTION_CSS, DriverPanel, FigureBar, PAYOUT_TABS, initials, titleCase, vehicleLabel } from "@/components/admin/drivers/DriversHeader";
import { printDriverPayoutReceipt, type PayoutReceiptTrip } from "@/components/admin/drivers/printDriverPayoutReceipt";

const api = apiClient;

type Person = { id: number; name: string | null; email: string | null } | null;

type InvoiceDetail = {
  id: number;
  invoiceNumber: string;
  status: string;
  amount: number;
  currency: string;
  gross: number;
  commissionPercent: number;
  commissionAmount: number;
  paymentMethod: string | null;
  paymentRef: string | null;
  adminNotes: string | null;
  requestedAt: string | null;
  verifiedAt: string | null;
  approvedAt: string | null;
  paidAt: string | null;
  driver: {
    id: number;
    name: string;
    email: string | null;
    phone: string | null;
    paymentPhone?: string | null;
    payout?: {
      payoutPreferred?: string | null;
      bankAccountName?: string | null;
      bankName?: string | null;
      bankAccountNumber?: string | null;
      bankBranch?: string | null;
      mobileMoneyProvider?: string | null;
      mobileMoneyNumber?: string | null;
    } | null;
    vehicleType?: string | null;
    plateNumber?: string | null;
    kycStatus?: string | null;
  } | null;
  approvedBy: Person;
  verifiedBy: Person;
  paidBy: Person;
  trip: {
    id: number;
    code: string;
    status: string;
    paymentStatus: string | null;
    paymentMethod: string | null;
    paymentRef: string | null;
    scheduledAt: string | null;
    pickupTime: string | null;
    dropoffTime: string | null;
    pickup: string;
    dropoff: string;
    pickupCoordinate?: string | null;
    dropoffCoordinate?: string | null;
    distanceKm?: number | null;
    durationMinutes?: number | null;
    tripType?: "SCHEDULED" | "AUTO_DISPATCHED" | string | null;
    vehicleType: string | null;
    passengerCount: number | null;
    amount: number;
    currency: string;
    notes: string | null;
    customerRating: number | null;
    customerReview: string | null;
    driverRating: number | null;
    driverReview: string | null;
    user: { id: number; name: string | null; email: string | null; phone: string | null } | null;
  } | null;
};

const EAT_TZ = "Africa/Dar_es_Salaam";
const SLOW_REVIEW_MS = 48 * 3.6e6;

const eatStamp = (iso: string | null | undefined) => {
  const d = new Date(String(iso ?? ""));
  return iso && Number.isFinite(d.getTime())
    ? `${d.toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: EAT_TZ })} EAT`
    : null;
};

const money = (n: number | null | undefined, currency = "TZS") => `${currency || "TZS"} ${Math.round(Number(n ?? 0)).toLocaleString()}`;

function ageLabel(ms: number) {
  const h = Math.floor(ms / 3.6e6);
  if (h < 1) return `${Math.max(1, Math.floor(ms / 6e4))} min`;
  if (h < 48) return `${h} h`;
  return `${Math.floor(h / 24)} days`;
}

function duration(minutes: number | null | undefined) {
  if (minutes == null || !Number.isFinite(Number(minutes))) return null;
  const total = Math.max(0, Math.round(Number(minutes)));
  const h = Math.floor(total / 60);
  const m = total % 60;
  if (h <= 0) return `${m} min`;
  return m ? `${h} h ${m} min` : `${h} h`;
}

const pretty = (v: string | null | undefined) => (v ? titleCase(String(v).replace(/_/g, " ")) : "");
const place = (address?: string | null, coordinate?: string | null) => (address && address !== "N/A" ? address : coordinate || "Not recorded");

/** Where the money goes, read from the driver's payout settings. */
function payTo(invoice: InvoiceDetail) {
  const p = invoice.driver?.payout;
  const preferred = String(p?.payoutPreferred ?? "").toUpperCase();
  const submitted = pretty(invoice.paymentMethod || p?.mobileMoneyProvider || p?.bankName || invoice.trip?.paymentMethod);
  const isBank = preferred.includes("BANK") || Boolean(p?.bankName || p?.bankAccountNumber);
  if (isBank) {
    return {
      kind: "Bank transfer" as const,
      provider: p?.bankName || submitted || "Bank",
      destination: p?.bankAccountNumber || null,
      holder: p?.bankAccountName || invoice.driver?.name || null,
      branch: p?.bankBranch || null,
    };
  }
  const number = p?.mobileMoneyNumber || invoice.driver?.paymentPhone || null;
  return {
    kind: "Mobile money" as const,
    provider: p?.mobileMoneyProvider ? pretty(p.mobileMoneyProvider) : submitted || "Mobile money",
    destination: number,
    holder: invoice.driver?.name || null,
    branch: null,
  };
}

type Stage = "requested" | "verified" | "approved" | "paid" | "rejected";
function stageOf(status: string): Stage {
  const s = status.toUpperCase();
  if (s === "PAID") return "paid";
  if (s === "APPROVED" || s === "PROCESSING") return "approved";
  if (s === "VERIFIED") return "verified";
  if (s === "REJECTED") return "rejected";
  return "requested";
}
const STAGE_LABEL: Record<Stage, string> = { requested: "Waiting for review", verified: "Verified", approved: "Approved, not paid yet", paid: "Paid to driver", rejected: "Rejected" };
const STAGE_TONE: Record<Stage, string> = {
  requested: "bg-amber-50 text-amber-800 ring-amber-200",
  verified: "bg-teal-50 text-teal-800 ring-teal-200",
  approved: "bg-sky-50 text-sky-800 ring-sky-200",
  paid: "bg-emerald-50 text-emerald-800 ring-emerald-200",
  rejected: "bg-rose-50 text-rose-800 ring-rose-200",
};

type Check = { label: string; detail: string; state: "pass" | "warn" | "fail" };

/** Plain checks an admin would otherwise do by eye before releasing money. */
function payoutChecks(invoice: InvoiceDetail, dest: ReturnType<typeof payTo>): Check[] {
  const t = invoice.trip;
  const tripStatus = String(t?.status ?? "").toUpperCase();
  const custPaid = ["PAID", "SUCCESS", "COMPLETED"].includes(String(t?.paymentStatus ?? "").toUpperCase());
  const expectedNet = Number(invoice.gross ?? 0) - Number(invoice.commissionAmount ?? 0);
  const sumsOk = Math.abs(expectedNet - Number(invoice.amount ?? 0)) <= 1;
  const fareOk = t ? Math.abs(Number(t.amount ?? 0) - Number(invoice.gross ?? 0)) <= 1 : false;
  const kyc = String(invoice.driver?.kycStatus ?? "").toUpperCase();
  const tracked = t?.distanceKm != null || t?.durationMinutes != null;
  return [
    {
      label: "Trip completed",
      detail: tripStatus === "COMPLETED" ? `Dropped off ${eatStamp(t?.dropoffTime) ?? "(time not recorded)"}` : `Trip is ${pretty(tripStatus) || "not recorded"}`,
      state: tripStatus === "COMPLETED" ? "pass" : "fail",
    },
    {
      label: "Customer paid NoLSAF",
      detail: custPaid ? `${pretty(t?.paymentMethod) || "Payment"} received${t?.paymentRef ? `, ref ${t.paymentRef}` : ""}` : `Payment is ${pretty(t?.paymentStatus) || "not recorded"}`,
      state: custPaid ? "pass" : "fail",
    },
    {
      label: "Fare matches the trip",
      detail: fareOk ? `${money(invoice.gross, invoice.currency)} on both the trip and the payout` : `Trip says ${money(t?.amount, invoice.currency)}, payout says ${money(invoice.gross, invoice.currency)}`,
      state: fareOk ? "pass" : "fail",
    },
    {
      label: "Amounts add up",
      detail: sumsOk ? `Fare less ${Number(invoice.commissionPercent ?? 0)}% commission equals the driver amount` : `Fare less commission is ${money(expectedNet, invoice.currency)}, not ${money(invoice.amount, invoice.currency)}`,
      state: sumsOk ? "pass" : "fail",
    },
    {
      label: "Driver identity approved",
      detail: kyc === "APPROVED_KYC" ? "Vetting passed" : `Vetting is ${pretty(kyc.replace(/_KYC$/, "")) || "not recorded"}`,
      state: kyc === "APPROVED_KYC" ? "pass" : "warn",
    },
    {
      label: "Payout destination on file",
      detail: dest.destination ? `${dest.provider}, ${dest.destination}` : "No account or wallet number saved",
      state: dest.destination ? "pass" : "fail",
    },
    {
      label: "Trip track recorded",
      detail: tracked ? [t?.distanceKm != null ? `${Number(t.distanceKm).toLocaleString()} km` : null, duration(t?.durationMinutes)].filter(Boolean).join(", ") : "No distance or time recorded",
      state: tracked ? "pass" : "warn",
    },
  ];
}

function Stars({ value }: { value: number | null | undefined }) {
  const v = value == null ? null : Number(value);
  const filled = Math.max(0, Math.min(5, Math.round(v ?? 0)));
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className="inline-flex gap-0.5" aria-hidden>
        {Array.from({ length: 5 }).map((_, i) => (
          <Star key={i} className={`h-3.5 w-3.5 ${v != null && i < filled ? "fill-amber-400 text-amber-400" : "fill-white text-neutral-300"}`} />
        ))}
      </span>
      <span className="text-[12px] tabular-nums text-neutral-600">{v == null ? "Not rated" : `${v.toFixed(1)}/5`}</span>
    </span>
  );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-[11.5px] text-neutral-500">{label}</dt>
      <dd className="m-0 mt-0.5 truncate text-[13px] font-medium text-neutral-900">{children}</dd>
    </div>
  );
}

export default function AdminDriverInvoiceReviewPage() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const recordHref = useAdminHref();
  const [invoice, setInvoice] = useState<InvoiceDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [approving, setApproving] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [approveError, setApproveError] = useState<string | null>(null);
  const [confirmAction, setConfirmAction] = useState<"verify" | "approve" | null>(null);
  const [printing, setPrinting] = useState(false);
  const [printErr, setPrintErr] = useState<string | null>(null);

  const id = useAdminQueryId("transport-payout", searchParams.get("id"), "id");

  const load = useCallback(async () => {
    if (!id) return;
    setLoading(true);
    setError(null);
    try {
      const response = await api.get<{ invoice: InvoiceDetail }>(`/api/admin/drivers/invoices/${id}`);
      setInvoice(response.data.invoice);
    } catch (err: any) {
      console.error("Failed to load driver payout invoice", err);
      setError(err?.response?.data?.error || "Unable to load this driver payout.");
      setInvoice(null);
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    void load();
  }, [load]);

  const verify = useCallback(async () => {
    if (!invoice || invoice.status !== "PENDING") return;
    setVerifying(true);
    setApproveError(null);
    try {
      await api.post(`/api/admin/drivers/invoices/${invoice.id}/verify`, {
        adminNotes: "Verified by admin from driver payout invoice review.",
      });
      await load();
      router.refresh();
    } catch (err: any) {
      console.error("Failed to verify driver payout invoice", err);
      setApproveError(err?.response?.data?.error || "Unable to verify this payout.");
    } finally {
      setVerifying(false);
    }
  }, [invoice, load, router]);

  const approve = useCallback(async () => {
    if (!invoice || invoice.status !== "VERIFIED") return;
    setApproving(true);
    setApproveError(null);
    try {
      await api.post(`/api/admin/drivers/invoices/${invoice.id}/approve`, {
        adminNotes: "Verified by admin from driver payout invoice review.",
      });
      await load();
      router.refresh();
    } catch (err: any) {
      console.error("Failed to approve driver payout invoice", err);
      setApproveError(err?.response?.data?.error || "Unable to approve this payout.");
    } finally {
      setApproving(false);
    }
  }, [invoice, load, router]);

  const confirmAndRun = useCallback(async () => {
    const action = confirmAction;
    setConfirmAction(null);
    if (action === "verify") await verify();
    else if (action === "approve") await approve();
  }, [approve, confirmAction, verify]);

  if (loading) {
    return (
      <div className="flex min-h-[420px] items-center justify-center">
        <div className="text-center">
          <Loader2 className="mx-auto h-7 w-7 animate-spin text-[#02665e]" />
          <p className="mt-3 text-[13px] text-neutral-500">Loading payout...</p>
        </div>
      </div>
    );
  }

  if (error || !invoice) {
    return (
      <div className="drv w-full min-w-0 space-y-4">
        <style>{DRIVER_MOTION_CSS}</style>
        <Link href="/admin/drivers/invoices" className="inline-flex items-center gap-1.5 text-[13px] font-medium text-neutral-600 no-underline hover:text-[#02665e]">
          <ArrowLeft className="h-4 w-4" aria-hidden />Back to payouts
        </Link>
        <div className="rounded-lg border border-solid border-rose-200 bg-rose-50 p-4 text-[13px] text-rose-700">{error || "Driver payout not found."}</div>
      </div>
    );
  }

  const stage = stageOf(invoice.status);
  const paid = stage === "paid";
  const cur = invoice.currency || "TZS";
  const dest = payTo(invoice);
  const checks = payoutChecks(invoice, dest);
  const passed = checks.filter((c) => c.state === "pass").length;
  const failed = checks.filter((c) => c.state === "fail").length;
  const score = Math.round((passed / checks.length) * 100);
  const verifiedAt = invoice.verifiedAt || (["approved", "paid"].includes(stage) ? invoice.approvedAt : null);
  const canVerify = invoice.status === "PENDING";
  const canApprove = invoice.status === "VERIFIED" && Boolean(verifiedAt);
  const ageMs = invoice.requestedAt ? Date.now() - new Date(invoice.requestedAt).getTime() : 0;
  const slow = !paid && stage !== "rejected" && ageMs > SLOW_REVIEW_MS;
  const gross = Number(invoice.gross ?? 0);
  const sharePct = gross > 0 ? Math.max(0, Math.min(100, (Number(invoice.amount ?? 0) / gross) * 100)) : 0;
  const t = invoice.trip;
  const auto = String(t?.tripType ?? "").toUpperCase() === "AUTO_DISPATCHED";
  const who = (p: Person) => (p?.name ? titleCase(p.name) : p?.email || null);

  const steps = [
    { label: "Requested", at: invoice.requestedAt, by: invoice.driver?.name ? titleCase(invoice.driver.name) : null, done: true },
    { label: "Verified", at: verifiedAt, by: who(invoice.verifiedBy), done: ["verified", "approved", "paid"].includes(stage) },
    { label: "Approved", at: invoice.approvedAt, by: who(invoice.approvedBy), done: ["approved", "paid"].includes(stage) },
    { label: "Paid to driver", at: invoice.paidAt, by: who(invoice.paidBy), done: paid },
  ];
  const current = stage === "rejected" ? 1 : steps.findIndex((s) => !s.done);

  const next = canVerify
    ? { title: "Verify this payout", body: "Check the trip, the fare and where the money goes. Verifying records your name and the time.", cta: "Verify payout", icon: <ShieldCheck className="h-4 w-4" aria-hidden />, action: "verify" as const }
    : canApprove
      ? { title: "Approve for payment", body: "A second look before money leaves. Approving releases it for payment to the driver.", cta: "Approve for payment", icon: <CheckCircle2 className="h-4 w-4" aria-hidden />, action: "approve" as const }
      : stage === "approved"
        ? { title: "Waiting for payment", body: "Approved. The money has not reached the driver yet.", cta: null, icon: null, action: null }
        : paid
          ? { title: "Paid to driver", body: `Sent ${eatStamp(invoice.paidAt) ?? ""}${invoice.paymentRef ? `, ref ${invoice.paymentRef}` : ""}.`, cta: null, icon: null, action: null }
          : stage === "rejected"
            ? { title: "Rejected", body: "This payout was turned down and will not be paid.", cta: null, icon: null, action: null }
            : { title: "Verified", body: "Waiting for the verify time to be recorded before approval.", cta: null, icon: null, action: null };

  const printTrip = (): PayoutReceiptTrip => ({
    id: t?.id ?? invoice.id,
    tripCode: t?.code || invoice.invoiceNumber,
    status: t?.status || "",
    scheduledAt: t?.scheduledAt ?? null,
    pickupTime: t?.pickupTime ?? null,
    dropoffTime: t?.dropoffTime ?? null,
    pickup: place(t?.pickup, t?.pickupCoordinate),
    dropoff: place(t?.dropoff, t?.dropoffCoordinate),
    vehicleType: t?.vehicleType ?? null,
    amount: Number(t?.amount ?? invoice.gross ?? 0),
    currency: cur,
    paymentStatus: t?.paymentStatus ?? null,
    paymentMethod: t?.paymentMethod ?? null,
    paymentRef: t?.paymentRef ?? null,
    user: t?.user ? { name: t.user.name || "", phone: t.user.phone } : null,
    driver: invoice.driver ? { name: invoice.driver.name, email: invoice.driver.email || "", phone: invoice.driver.phone } : null,
    payout: {
      id: invoice.id,
      status: invoice.status,
      currency: cur,
      grossAmount: invoice.gross,
      commissionPercent: invoice.commissionPercent,
      commissionAmount: invoice.commissionAmount,
      netPaid: invoice.amount,
      approvedAt: invoice.approvedAt,
      paidAt: invoice.paidAt,
      paymentMethod: invoice.paymentMethod,
      paymentRef: invoice.paymentRef,
      createdAt: invoice.requestedAt,
    },
  });

  const onPrint = async () => {
    setPrintErr(null);
    setPrinting(true);
    try {
      const err = await printDriverPayoutReceipt(printTrip());
      if (err) setPrintErr(err);
    } finally {
      setPrinting(false);
    }
  };

  return (
    <div className="drv w-full min-w-0 space-y-4">
      <style>{DRIVER_MOTION_CSS}</style>

      <DriversHeader
        kicker={
          <Link href="/admin/drivers/invoices" className="inline-flex items-center gap-1 text-emerald-300/90 no-underline hover:text-emerald-200">
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden />Driver payouts
          </Link>
        }
        title={<span className="inline-flex items-center gap-2.5">{invoice.invoiceNumber}<span className={`rounded px-2 py-0.5 text-[11.5px] font-semibold ring-1 ring-inset ${STAGE_TONE[stage]}`}>{STAGE_LABEL[stage]}</span></span>}
        subtitle={[t?.code ? `Trip ${t.code}` : null, invoice.driver?.name ? titleCase(invoice.driver.name) : null, invoice.requestedAt ? `requested ${eatStamp(invoice.requestedAt)}` : null].filter(Boolean).join(" · ")}
        activeHref="/admin/drivers/invoices"
        tabs={PAYOUT_TABS}
        figures={[
          { label: paid ? "Driver was paid" : "Driver gets", value: money(invoice.amount, cur), visual: <FigureBar pct={sharePct} />, hint: `${Math.round(sharePct)}% of the fare` },
          { label: "Trip fare", value: money(gross, cur) },
          { label: `NoLSAF ${Number(invoice.commissionPercent ?? 0)}%`, value: money(invoice.commissionAmount, cur) },
          paid
            ? { label: "Paid on", value: <span className="text-[15px]">{eatStamp(invoice.paidAt)?.replace(" EAT", "") ?? "-"}</span>, hint: "EAT" }
            : { label: "Waiting", value: invoice.requestedAt ? ageLabel(ageMs) : "-", warn: slow, hint: slow ? "Over 48 hours" : "Since requested" },
        ]}
        actions={
          <button type="button" onClick={() => void onPrint()} disabled={printing}
            className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-md border border-solid border-white/15 bg-transparent px-3 text-[12.5px] font-semibold text-white [font-family:inherit] transition-colors hover:bg-white/10 disabled:opacity-60">
            {printing ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Printer className="h-4 w-4" aria-hidden />}
            {paid ? "Print receipt" : "Print advice"}
          </button>
        }
      />

      {approveError || printErr ? (
        <div className="flex items-start gap-2 rounded-lg border border-solid border-rose-200 bg-rose-50 px-4 py-3 text-[13px] text-rose-700">
          <AlertTriangle className="mt-0.5 h-4 w-4 flex-shrink-0" aria-hidden />{approveError || printErr}
        </div>
      ) : null}

      {/* Stage tracker */}
      <section className="drv-rise rounded-lg border border-solid border-neutral-200 bg-white px-4 py-4">
        <ol className="m-0 grid list-none grid-cols-2 gap-y-4 p-0 md:grid-cols-4">
          {steps.map((s, i) => {
            const rejectedHere = stage === "rejected" && i === 1;
            const isCurrent = i === current && !rejectedHere;
            return (
              <li key={s.label} className="relative flex min-w-0 items-start gap-3 pr-3">
                {i < steps.length - 1 ? (
                  <span className={`absolute left-[34px] right-0 top-[13px] hidden h-0.5 md:block ${steps[i + 1].done ? "bg-[#02665e]" : "bg-neutral-200"}`} aria-hidden />
                ) : null}
                <span className={`relative z-10 inline-flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full text-[12px] font-semibold ${
                  rejectedHere ? "bg-rose-600 text-white" : s.done ? "bg-[#02665e] text-white" : isCurrent ? "bg-white text-[#02665e] ring-2 ring-[#02665e]" : "bg-neutral-100 text-neutral-400"}`}>
                  {rejectedHere ? <X className="h-3.5 w-3.5" aria-hidden /> : s.done ? <Check className="h-3.5 w-3.5" aria-hidden /> : i + 1}
                </span>
                <span className="relative z-10 min-w-0 bg-white pr-2">
                  <span className={`block text-[13px] font-semibold ${rejectedHere ? "text-rose-700" : s.done || isCurrent ? "text-neutral-900" : "text-neutral-400"}`}>{rejectedHere ? "Rejected" : s.label}</span>
                  <span className="block text-[11.5px] tabular-nums text-neutral-500">{s.done && s.at ? eatStamp(s.at) : isCurrent ? (slow ? <span className="font-medium text-amber-700">Waiting {ageLabel(ageMs)}</span> : "Up next") : s.done ? "Time not recorded" : "Not yet"}</span>
                  {s.done && s.by ? <span className="block truncate text-[11.5px] text-neutral-400">by {s.by}</span> : null}
                </span>
              </li>
            );
          })}
        </ol>
      </section>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="min-w-0 space-y-4">
          {/* Checks */}
          <DriverPanel title="Payout checks" meta={`${passed} of ${checks.length} passed`}>
            <div className="grid grid-cols-1 gap-4 p-4 sm:grid-cols-[120px_minmax(0,1fr)]">
              <div className="flex flex-col items-center justify-center rounded-md bg-neutral-50 py-3">
                <span className="relative inline-flex h-20 w-20 items-center justify-center">
                  <svg viewBox="0 0 36 36" className="absolute inset-0 h-20 w-20 -rotate-90" aria-hidden>
                    <circle cx="18" cy="18" r="15.5" fill="none" stroke="#e5e5e5" strokeWidth="3" />
                    <circle cx="18" cy="18" r="15.5" fill="none" strokeWidth="3" strokeLinecap="round"
                      stroke={failed ? "#e11d48" : score === 100 ? "#02665e" : "#d97706"}
                      strokeDasharray={`${(score / 100) * 97.4} 97.4`} />
                  </svg>
                  <span className="relative text-[18px] font-bold tabular-nums text-neutral-900">{score}%</span>
                </span>
                <span className={`text-[12px] font-semibold ${failed ? "text-rose-700" : score === 100 ? "text-[#02665e]" : "text-amber-700"}`}>
                  {failed ? `${failed} to fix` : score === 100 ? "Ready" : "Look closer"}
                </span>
              </div>
              <ul className="m-0 list-none divide-y divide-neutral-100 p-0">
                {checks.map((c) => (
                  <li key={c.label} className="flex items-start gap-2.5 py-2 first:pt-0 last:pb-0">
                    <span className={`mt-0.5 inline-flex h-5 w-5 flex-shrink-0 items-center justify-center rounded-full ${c.state === "pass" ? "bg-emerald-50 text-emerald-700" : c.state === "warn" ? "bg-amber-50 text-amber-700" : "bg-rose-50 text-rose-700"}`}>
                      {c.state === "pass" ? <Check className="h-3 w-3" aria-hidden /> : c.state === "warn" ? <AlertTriangle className="h-3 w-3" aria-hidden /> : <X className="h-3 w-3" aria-hidden />}
                    </span>
                    <span className="min-w-0">
                      <span className="block text-[13px] font-medium text-neutral-900">{c.label}</span>
                      <span className="block truncate text-[12px] text-neutral-500" title={c.detail}>{c.detail}</span>
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          </DriverPanel>

          {/* Money */}
          <DriverPanel title="Money" meta={paid ? "Paid" : "To be paid"}>
            <div className="p-4">
              <div className="flex h-2.5 overflow-hidden rounded-full bg-neutral-100" aria-hidden>
                <span className="drv-seg block h-full bg-[#02665e]" style={{ width: `${sharePct}%` }} />
                <span className="drv-seg block h-full bg-amber-400" style={{ width: `${100 - sharePct}%` }} />
              </div>
              <dl className="m-0 mt-3 divide-y divide-neutral-100 text-[13px]">
                <div className="flex items-center justify-between py-2"><dt className="text-neutral-600">Trip fare paid by the customer</dt><dd className="m-0 font-medium tabular-nums text-neutral-900">{money(gross, cur)}</dd></div>
                <div className="flex items-center justify-between py-2"><dt className="flex items-center gap-2 text-neutral-600"><span className="h-2 w-2 rounded-full bg-amber-400" aria-hidden />NoLSAF commission, {Number(invoice.commissionPercent ?? 0)}%</dt><dd className="m-0 font-medium tabular-nums text-amber-700">- {money(invoice.commissionAmount, cur)}</dd></div>
                <div className="flex items-center justify-between py-2.5"><dt className="flex items-center gap-2 font-semibold text-neutral-900"><span className="h-2 w-2 rounded-full bg-[#02665e]" aria-hidden />{paid ? "Paid to the driver" : "Driver gets"}</dt><dd className="m-0 text-[16px] font-bold tabular-nums text-[#02665e]">{money(invoice.amount, cur)}</dd></div>
              </dl>
            </div>
          </DriverPanel>

          {/* Trip */}
          <DriverPanel title="Trip" meta={t?.code}>
            <div className="p-4">
              <ol className="m-0 list-none space-y-0 p-0">
                <li className="relative flex gap-3 pb-4">
                  <span className="absolute left-[5px] top-4 h-[calc(100%-12px)] w-0.5 bg-neutral-200" aria-hidden />
                  <span className="mt-1 h-3 w-3 flex-shrink-0 rounded-full bg-emerald-500" aria-hidden />
                  <span className="min-w-0">
                    <span className="block text-[13px] font-medium text-neutral-900">{place(t?.pickup, t?.pickupCoordinate)}</span>
                    <span className="block text-[11.5px] text-neutral-500">Pickup {eatStamp(t?.pickupTime) ?? "time not recorded"}</span>
                  </span>
                </li>
                <li className="flex gap-3">
                  <span className="mt-1 h-3 w-3 flex-shrink-0 rounded-[3px] bg-orange-500" aria-hidden />
                  <span className="min-w-0">
                    <span className="block text-[13px] font-medium text-neutral-900">{place(t?.dropoff, t?.dropoffCoordinate)}</span>
                    <span className="block text-[11.5px] text-neutral-500">Drop-off {eatStamp(t?.dropoffTime) ?? "time not recorded"}</span>
                  </span>
                </li>
              </ol>
              <dl className="m-0 mt-4 grid grid-cols-2 gap-x-4 gap-y-3 border-0 border-t border-solid border-neutral-100 pt-4 sm:grid-cols-4">
                <Fact label="How it was booked">
                  <span className="inline-flex items-center gap-1">{auto ? <Zap className="h-3.5 w-3.5 text-sky-600" aria-hidden /> : <CalendarClock className="h-3.5 w-3.5 text-[#02665e]" aria-hidden />}{auto ? "Auto-dispatched" : "Scheduled"}</span>
                </Fact>
                <Fact label="Scheduled for">{eatStamp(t?.scheduledAt) ?? "Not recorded"}</Fact>
                <Fact label="Distance">{t?.distanceKm != null ? `${Number(t.distanceKm).toLocaleString()} km` : "Not recorded"}</Fact>
                <Fact label="Time on trip">{duration(t?.durationMinutes) ?? "Not recorded"}</Fact>
                <Fact label="Vehicle">{vehicleLabel(t?.vehicleType ?? invoice.driver?.vehicleType) || "Not recorded"}{invoice.driver?.plateNumber ? <span className="ml-1.5 font-mono text-[11.5px] text-neutral-500">{invoice.driver.plateNumber}</span> : null}</Fact>
                <Fact label="Passengers">{t?.passengerCount ?? "Not recorded"}</Fact>
                <Fact label="Trip status">{pretty(t?.status) || "Not recorded"}</Fact>
                <Fact label="Customer payment">{pretty(t?.paymentStatus) || "Not recorded"}</Fact>
              </dl>
            </div>
          </DriverPanel>

          {invoice.adminNotes || t?.notes ? (
            <DriverPanel title="Notes">
              <p className="m-0 whitespace-pre-line p-4 text-[13px] leading-6 text-neutral-700">{invoice.adminNotes || t?.notes}</p>
            </DriverPanel>
          ) : null}
        </div>

        {/* Side rail */}
        <aside className="min-w-0 space-y-4 lg:sticky lg:top-4 lg:self-start">
          <section className={`drv-rise rounded-lg border border-solid p-4 ${next.action ? "border-[#02665e]/30 bg-[#02665e]/[0.04]" : "border-neutral-200 bg-white"}`}>
            <p className="m-0 text-[12px] font-semibold text-[#02665e]">Next step</p>
            <h2 className="m-0 mt-1 text-[15px] font-semibold text-neutral-900">{next.title}</h2>
            <p className="m-0 mt-1 text-[12.5px] leading-5 text-neutral-600">{next.body}</p>
            {next.action ? (
              <>
                {failed ? (
                  <p className="m-0 mt-3 flex items-start gap-1.5 rounded-md bg-rose-50 px-2.5 py-2 text-[12px] text-rose-700">
                    <AlertTriangle className="mt-0.5 h-3.5 w-3.5 flex-shrink-0" aria-hidden />{failed === 1 ? "One check failed." : `${failed} checks failed.`} Look at them before you go on.
                  </p>
                ) : null}
                <button type="button" onClick={() => setConfirmAction(next.action)} disabled={verifying || approving}
                  className="mt-3 inline-flex h-10 w-full cursor-pointer items-center justify-center gap-2 rounded-md border-0 bg-[#02665e] px-4 text-[13px] font-semibold text-white [font-family:inherit] transition-colors hover:bg-[#015049] disabled:cursor-not-allowed disabled:opacity-60">
                  {verifying || approving ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : next.icon}{next.cta}
                </button>
              </>
            ) : null}
          </section>

          <DriverPanel title="Pay to" meta={dest.kind}>
            <div className="p-4">
              <div className="flex items-center gap-3">
                <span className="inline-flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-md bg-[#02665e]/10 text-[#02665e]">
                  {dest.kind === "Bank transfer" ? <Landmark className="h-5 w-5" aria-hidden /> : <Smartphone className="h-5 w-5" aria-hidden />}
                </span>
                <span className="min-w-0">
                  <span className="block truncate text-[13.5px] font-semibold text-neutral-900">{dest.provider}</span>
                  <span className={`block truncate font-mono text-[12.5px] ${dest.destination ? "text-neutral-700" : "text-rose-600"}`}>{dest.destination || "No number on file"}</span>
                </span>
              </div>
              <dl className="m-0 mt-3 grid grid-cols-2 gap-3 border-0 border-t border-solid border-neutral-100 pt-3">
                <Fact label="Account holder">{dest.holder ? titleCase(dest.holder) : "Not recorded"}</Fact>
                {dest.branch ? <Fact label="Branch">{dest.branch}</Fact> : <Fact label="Amount">{money(invoice.amount, cur)}</Fact>}
                {paid ? <Fact label="Payment ref">{invoice.paymentRef || "Not recorded"}</Fact> : null}
                {paid ? <Fact label="Paid by">{who(invoice.paidBy) || "Not recorded"}</Fact> : null}
              </dl>
            </div>
          </DriverPanel>

          <DriverPanel title="People">
            <div className="divide-y divide-neutral-100">
              <div className="flex items-center gap-3 p-4">
                <span className="inline-flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-full bg-[#02665e]/10 text-[12px] font-semibold text-[#02665e]" aria-hidden>{initials(invoice.driver?.name || "D")}</span>
                <span className="min-w-0 flex-1">
                  {invoice.driver ? (
                    <Link href={recordHref("driver", invoice.driver.id)} className="block truncate text-[13px] font-semibold text-neutral-900 no-underline hover:text-[#02665e]">{titleCase(invoice.driver.name)}</Link>
                  ) : <span className="block text-[13px] text-neutral-500">No driver</span>}
                  <span className="block truncate text-[12px] text-neutral-500">Driver · {invoice.driver?.phone || invoice.driver?.email || "No contact"}</span>
                  <span className="mt-1 block"><Stars value={t?.driverRating} /></span>
                </span>
              </div>
              <div className="flex items-center gap-3 p-4">
                <span className="inline-flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-full bg-neutral-100 text-[12px] font-semibold text-neutral-600" aria-hidden>{initials(t?.user?.name || "C")}</span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13px] font-semibold text-neutral-900">{t?.user?.name ? titleCase(t.user.name) : "Not recorded"}</span>
                  <span className="block truncate text-[12px] text-neutral-500">Customer · {t?.user?.phone || t?.user?.email || "No contact"}</span>
                  <span className="mt-1 block"><Stars value={t?.customerRating} /></span>
                </span>
              </div>
              {t?.customerReview ? <p className="m-0 px-4 py-3 text-[12.5px] italic leading-5 text-neutral-600">&ldquo;{t.customerReview}&rdquo;</p> : null}
            </div>
          </DriverPanel>
        </aside>
      </div>

      {confirmAction ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-neutral-950/50 px-4" role="dialog" aria-modal="true" onClick={() => setConfirmAction(null)}>
          <div className="drv-rise w-full max-w-md overflow-hidden rounded-lg border border-solid border-neutral-200 bg-white shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="bg-[#0b2420] px-5 py-4 text-white">
              <p className="m-0 text-[12px] font-semibold text-emerald-300/90">{invoice.invoiceNumber}</p>
              <h2 className="m-0 mt-1 text-[17px] font-semibold">{confirmAction === "verify" ? "Verify this payout?" : "Approve for payment?"}</h2>
              <p className="m-0 mt-2 text-[22px] font-semibold tabular-nums">{money(invoice.amount, cur)}</p>
              <p className="m-0 text-[12px] text-white/55">to {dest.provider}{dest.destination ? `, ${dest.destination}` : ""}</p>
            </div>
            <div className="space-y-2 p-5 text-[13px] text-neutral-600">
              <p className="m-0 flex items-center gap-2"><Wallet className="h-4 w-4 text-[#02665e]" aria-hidden />{passed} of {checks.length} checks passed{failed ? `, ${failed} failed` : ""}</p>
              <p className="m-0 flex items-center gap-2"><Clock className="h-4 w-4 text-[#02665e]" aria-hidden />Your name and the time are recorded</p>
              {failed ? <p className="m-0 flex items-center gap-2 text-rose-700"><Ban className="h-4 w-4" aria-hidden />Some checks failed. Be sure before you continue.</p> : null}
            </div>
            <div className="flex justify-end gap-2 border-0 border-t border-solid border-neutral-100 px-5 py-3">
              <button type="button" onClick={() => setConfirmAction(null)}
                className="h-9 cursor-pointer rounded-md border border-solid border-neutral-200 bg-white px-4 text-[13px] font-semibold text-neutral-700 [font-family:inherit] hover:bg-neutral-50">Not now</button>
              <button type="button" onClick={() => void confirmAndRun()} disabled={verifying || approving}
                className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-md border-0 bg-[#02665e] px-4 text-[13px] font-semibold text-white [font-family:inherit] hover:bg-[#015049] disabled:opacity-60">
                <CheckCircle2 className="h-4 w-4" aria-hidden />{confirmAction === "verify" ? "Yes, verify" : "Yes, approve"}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
