"use client";

/**
 * Long-stay tenancies for admins (docs/LONG_STAY_RENTALS.md, milestone 7):
 * landlord payouts to approve, problems to decide, refunds owed, move-ins.
 * Every action is checked and audited on the server; TZS payouts continue in
 * Disbursements for verified mobile money accounts.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import AdminNotificationTarget from "@/components/longStay/AdminNotificationTarget";
import Link from "next/link";
import { AlertTriangle, ArrowUpRight, CalendarDays, CalendarX2, Check as Tick, CheckCircle2, HandCoins, History, Home, Inbox, KeyRound, List, Loader2, Lock, Phone, PhoneCall, Printer, RefreshCw, ShieldCheck, Siren, Undo2, Users, Wallet, Wrench, X } from "lucide-react";
import { adminReportPrintStyles, buildAdminReportFooter, buildAdminReportHeader, buildAdminReportWatermark, openAdminReportPrintWindow, renderAndPrintAdminReport } from "@/lib/adminReportPrint";
import { escapeHtml } from "@/utils/html";
import { TransferTimeline, trailLabel, type PayoutTrail } from "@/components/longStay/OwnerPayoutProgress";
import FinanceGrantPanel from "@/components/FinanceGrantPanel";
import apiClient from "@/lib/apiClient";

type Item = {
  ref: string;
  status: string;
  payoutStatus: string;
  tracking?: PayoutTrail;
  payoutTzs?: number | null;
  settlement?: { verifiedAt: string | null; reference: string | null; paymentRef: string | null; amount: number | null; eligible: boolean } | null;
  home: string | null;
  landlord: { name: string | null; phone: string | null };
  tenant: { name: string | null; phone: string | null };
  currency: string;
  moveInDate: string | null;
  termMonths: number | null;
  paidAmount: number | null;
  balanceDue: number | null;
  landlordBalanceAmount: number | null;
  tenantBalanceAmount: number | null;
  balanceMismatch: boolean;
  moveInConfirmedBy: string | null;
  landlordPayout: number;
  payoutReleasedAt: string | null;
  refundDue?: number | null;
  paymentRef?: string | null;
  disputedAt: string | null;
  area?: string;
  endDate?: string | null;
  monthlyRent?: number | null;
  upfrontMonths?: number | null;
  bookingAmount?: number | null;
  tenantFee?: number | null;
  landlordCommission?: number | null;
  payoutDeduction?: number | null;
  timeline?: Partial<Record<"offeredAt" | "offerAcceptedAt" | "landlordLeaseAcceptedAt" | "tenantLeaseAcceptedAt" | "paymentDueAt" | "paidAt" | "landlordConfirmedAt" | "tenantConfirmedAt" | "moveInConfirmedAt" | "noticeGivenAt" | "endedAt" | "cancelledAt", string | null>>;
  leaseVersion?: string | null;
  leaseFingerprint?: string | null;
  moveIn?: { landlordMethod: string | null; tenantMethod: string | null; keysReceived: boolean | null; matchesListing: boolean | null };
  cancel?: { by: string | null; reason: string | null } | null;
  tenantId?: { status: string; idType: string; expiresOn: string | null } | null;
  /** Open reports that froze nothing (problems.ts): reason, who, note, the outcomes that fit. */
  reports?: Report[];
  /** What the current dispute is about, and the decisions that answer it (null outcomes = older free-text dispute). */
  dispute?: { code: string | null; label: string | null; note: string | null; side: string | null; statusBefore: string | null; aboutHome: boolean; outcomes: Array<{ code: string; label: string; to: string[]; payout: string }> | null;
    /** The side asked to answer (null: a private report), its answer, and the two time limits. */
    respondent?: "TENANT" | "LANDLORD" | null; replyBy?: string | null; reply?: { text: string; at: string } | null; decideBy?: string | null } | null;
};
type Report = { ref: string; code: string; label: string; severity: "ISSUE" | "HOLD" | "EMERGENCY"; side: string; note: string; at: string; outcomes: Array<{ code: string; label: string }> };

/** The journey every tenancy follows; the card shows where this one is. */
const JOURNEY: Array<{ key: string; label: string; at: (i: Item) => string | null | undefined }> = [
  { key: "reserved", label: "Reserved", at: (i) => i.timeline?.offeredAt },
  { key: "confirmed", label: "Landlord confirmed", at: (i) => i.timeline?.offerAcceptedAt },
  { key: "lease", label: "Lease signed", at: (i) => (i.timeline?.landlordLeaseAcceptedAt && i.timeline?.tenantLeaseAcceptedAt ? [i.timeline.landlordLeaseAcceptedAt, i.timeline.tenantLeaseAcceptedAt].sort()[1] : null) },
  { key: "paid", label: "First month paid", at: (i) => i.timeline?.paidAt },
  { key: "movein", label: "Moved in", at: (i) => i.timeline?.moveInConfirmedAt },
  { key: "payout", label: "Landlord paid", at: (i) => i.payoutReleasedAt },
  { key: "ended", label: "Ended", at: (i) => i.timeline?.endedAt },
];

function softenCaps(value: string | null | undefined) {
  const s = String(value || "").trim();
  if (!s || s !== s.toUpperCase()) return s;
  return s.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase()).replace(/\bNolsaf\b/g, "NoLSAF");
}

function whenEat(iso: string | null | undefined) {
  return iso ? `${new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Africa/Dar_es_Salaam" })} EAT` : null;
}

function daysFromToday(isoDay: string | null | undefined) {
  if (!isoDay) return null;
  const today = new Date(new Date().toLocaleDateString("en-CA", { timeZone: "Africa/Dar_es_Salaam" }) + "T00:00:00Z").getTime();
  return Math.round((new Date(`${isoDay.slice(0, 10)}T00:00:00Z`).getTime() - today) / 86_400_000);
}

function Journey({ item }: { item: Item }) {
  const cancelled = item.status === "CANCELLED";
  const steps = JOURNEY.map((s) => ({ ...s, when: s.at(item) || null }));
  const reached = steps.reduce((last, s, idx) => (s.when ? idx : last), -1);
  return (
    <div className="border-0 border-b border-solid border-slate-100 px-4 py-3.5 sm:px-5">
      <ol className="m-0 grid list-none grid-cols-2 gap-x-2 gap-y-3 p-0 sm:grid-cols-4 lg:grid-cols-7">
        {steps.map((s, idx) => {
          const done = Boolean(s.when);
          const current = !cancelled && !done && idx === reached + 1;
          return (
            <li key={s.key} className="relative min-w-0">
              <div className="flex items-center gap-2">
                <span className={`grid size-5 shrink-0 place-items-center rounded-full text-[10px] font-bold ${done ? "bg-[#02665e] text-white" : current ? "border-2 border-solid border-[#02665e] bg-white text-[#02665e]" : "bg-slate-100 text-slate-400"}`}>{idx + 1}</span>
                <span className={`truncate text-[12px] font-semibold ${done ? "text-slate-900" : current ? "text-[#02665e]" : "text-slate-400"}`}>{s.label}</span>
              </div>
              <p className="m-0 mt-0.5 truncate pl-7 text-[11px] text-slate-500">{done ? whenEat(s.when) : current ? "Next" : ""}</p>
            </li>
          );
        })}
      </ol>
      {cancelled ? (
        <p className="m-0 mt-3 rounded-md bg-rose-50 px-3 py-2 text-[12.5px] text-rose-800">
          Cancelled{item.cancel?.by ? ` by the ${item.cancel.by.toLowerCase()}` : ""}{item.timeline?.cancelledAt ? `, ${whenEat(item.timeline.cancelledAt)}` : ""}{item.cancel?.reason ? `: ${item.cancel.reason}` : ""}
        </p>
      ) : null}
    </div>
  );
}

const TABS = [
  { key: "requested", label: "Owner requests", hint: "Awaiting approval", Icon: HandCoins },
  { key: "payouts", label: "Payouts", hint: "First month to approve", Icon: Wallet },
  { key: "disputes", label: "Problems", hint: "Money held for a decision", Icon: AlertTriangle },
  { key: "reports", label: "Reports", hint: "To follow up, nothing frozen", Icon: Siren },
  { key: "refunds", label: "Refunds owed", hint: "Owed back to tenants", Icon: Undo2 },
  { key: "movein", label: "Moving in", hint: "Paid, moving in soon", Icon: KeyRound },
  { key: "ending", label: "Ending", hint: "Notice given or overdue", Icon: CalendarX2 },
  { key: "claims", label: "Claims", hint: "Landlords owing tenants", Icon: HandCoins },
  { key: "all", label: "All", hint: "Every reservation", Icon: List },
] as const;
type View = (typeof TABS)[number]["key"];
const PAYOUT_LABEL: Record<string, string> = { NONE: "Not paid", HELD: "Held", READY: "Ready to approve", REVIEW: "Needs review", APPROVED: "In Disbursements", RELEASED: "Sent", REFUND_DUE: "Refund owed", REFUNDED: "Refunded" };
const STAY_LABEL: Record<string, string> = { OFFERED: "Awaiting landlord", ACCEPTED: "Lease to sign", AWAITING_PAYMENT: "Awaiting payment", RESERVED: "Reserved", MOVE_IN: "Moving in", ACTIVE: "Active", ENDING: "Ending", ENDED: "Ended", CANCELLED: "Cancelled", DISPUTED: "Problem reported", OVERDUE: "Overdue" };
const EVENT_TITLE: Record<string, string> = { RESERVATION_REQUESTED: "Reservation requested", ACCEPTED: "Landlord confirmed", DISPUTE_REPLY: "Answered the reported problem", DISPUTE_LATE_ALERT: "Decision time passed, NoLSAF reminded", LEASE_ACCEPTED: "Lease signed", AWAITING_PAYMENT: "Both signatures received", RESERVED: "Card payment received", MOVE_IN: "Move-in opened", ACTIVE: "Move-in confirmed", SETTLEMENT_VERIFIED: "Finance verified TZS settlement", OWNER_PAYOUT_REQUESTED: "Owner requested payout", OWNER_PAYOUT_RECEIVED: "Owner confirmed receipt", PAYOUT_PAID: "Payout sent", PAYOUT_STOPPED: "Payout stopped before sending", REFUND_COMPLETED: "Refund sent to tenant", PAYOUT_RECORDED: "Bank payout recorded", ISSUE_REPORTED: "Problem reported (nothing frozen)", ISSUE_RESOLVED: "Report closed" };

function PayoutStatus({ status }: { status: string }) {
  const tone = status === "REVIEW" || status === "REFUND_DUE" ? "bg-amber-50 text-amber-900"
    : status === "RELEASED" ? "bg-emerald-50 text-emerald-800" : status === "NONE" ? "bg-slate-100 text-slate-700" : "bg-sky-50 text-sky-900";
  return <span className={`inline-flex w-fit rounded-md px-2 py-1 text-xs font-semibold ${tone}`}>{PAYOUT_LABEL[status] ?? status}</span>;
}

function money(value: number | null | undefined, currency: string) {
  return value == null ? "-" : `${currency} ${Number(value).toLocaleString("en-US", { maximumFractionDigits: currency === "TZS" ? 0 : 2 })}`;
}
function day(iso: string | null) {
  return iso ? new Date(`${iso.slice(0, 10)}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }) : "-";
}

const EMPTY: Record<View, { title: string; text: string }> = {
  requested: { title: "No requests awaiting approval", text: "Owner requests appear here until approved. Track approved transfers in Payouts." },
  payouts: { title: "No payouts waiting", text: "A landlord's first month shows here once the tenant has moved in." },
  disputes: { title: "No problems reported", text: "When a tenant or landlord reports a problem, the money is held here for your decision." },
  reports: { title: "No reports to follow up", text: "Repairs, late rent, danger and other reports that freeze nothing show here until you close them." },
  refunds: { title: "No refunds owed", text: "Cancelled bookings that owe the tenant money show here until you pay them back." },
  movein: { title: "Nobody moving in", text: "Paid bookings waiting for move-in day and both confirmations." },
  ending: { title: "No stays ending", text: "Stays with notice given or past their end date show here." },
  claims: { title: "No open claims", text: "Money a landlord owes a tenant under the lease." },
  all: { title: "No long stays yet", text: "Every reservation and tenancy shows here once tenants reserve." },
};

export default function LongStayTenanciesPage() {
  const params = useSearchParams();
  const requestedView = params?.get("view");
  const initialView = TABS.find((tab) => tab.key === requestedView)?.key ?? "payouts";
  const transfer = params?.get("transfer");
  const target = transfer || params?.get("ref");
  const claim = initialView === "claims" ? params?.get("claim") : null;
  return <TenancyQueue key={`${initialView}:${target ?? ""}:${claim ?? ""}`} initialView={initialView} fromTransfer={Boolean(transfer)} target={target} claim={claim} />;
}

function TenancyQueue({ initialView, target, claim, fromTransfer }: { fromTransfer: boolean; initialView: View; target: string | null | undefined; claim: string | null | undefined }) {
  const [view, setView] = useState<View>(initialView);
  const [items, setItems] = useState<Item[] | null>(null);
  const [counts, setCounts] = useState<Partial<Record<View, number>>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [selected, setSelected] = useState<Item | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      // Claims have their own list; the tenancy call still refreshes the counts.
      const response = await apiClient.get<{ items: Item[]; counts: Partial<Record<View, number>> }>("/api/admin/long-stay/tenancies", { params: { view: view === "claims" ? "payouts" : view, ...(fromTransfer ? { transfer: target } : { ref: target }) } });
      setCounts(response.data.counts ?? {});
      setItems(view === "claims" ? [] : response.data.items);
    } catch (requestError: any) {
      setError(requestError?.response?.data?.error || "Could not load tenancies.");
      setItems([]);
    } finally {
      setLoading(false);
    }
  }, [view, target, fromTransfer]);
  useEffect(() => { setItems(null); setSelected(null); void load(); }, [load]);
  const refreshCase = () => {
    window.dispatchEvent(new Event("nols:admin-long-stay-queue-change"));
    return load();
  };
  const refreshSelected = async (ref: string) => {
    await Promise.all([
      refreshCase(),
      apiClient.get<{ items: Item[] }>("/api/admin/long-stay/tenancies", { params: { view: "all", ref } })
        .then(({ data }) => setSelected((current) => current?.ref === ref ? data.items[0] ?? null : current))
        .catch(() => setSelected((current) => current?.ref === ref ? null : current)),
    ]);
  };

  const attention = (counts.payouts ?? 0) + (counts.disputes ?? 0) + (counts.reports ?? 0) + (counts.refunds ?? 0);
  return (
    <div id="ls-tenancies" className="w-full min-w-0 space-y-4">
      <style>{`#ls-tenancies, #ls-tenancies * { box-sizing: border-box; }`}</style>

      {/* Tenancy desk, in the No4P Agents style */}
      <section className="relative overflow-hidden rounded-lg bg-[#0b2420] text-white">
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(90%_120%_at_0%_100%,rgba(16,185,129,0.16)_0%,rgba(11,36,32,0)_60%)]" aria-hidden />
        <div className="pointer-events-none absolute inset-0 opacity-[0.35]" style={{ backgroundImage: "radial-gradient(rgba(255,255,255,0.09) 1px, transparent 1px)", backgroundSize: "18px 18px" }} aria-hidden />
        <div className="relative flex flex-wrap items-start justify-between gap-4 px-5 py-5 sm:px-6">
          <div className="min-w-0">
            <p className="m-0 flex flex-wrap items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.18em] text-emerald-300/80">
              <Home className="h-3.5 w-3.5" /> Long stays
              <span className={`inline-flex items-center gap-1.5 rounded px-2 py-0.5 text-[10px] font-medium normal-case tracking-normal ${attention ? "bg-amber-400/15 text-amber-200" : "bg-emerald-400/15 text-emerald-200"}`}>
                <span className={`h-1.5 w-1.5 rounded-full ${attention ? "bg-amber-400" : "bg-emerald-400"}`} />{counts.payouts == null ? "Loading" : attention ? `${attention} ${attention === 1 ? "needs" : "need"} you` : "Nothing waiting"}
              </span>
            </p>
            <h1 className="m-0 mt-1 text-xl font-bold tracking-tight text-white sm:text-2xl">Tenancies</h1>
            <p className="m-0 mt-1 max-w-xl text-sm text-white/60">Approve payouts after move-in, decide problems, refund what tenants are owed, and follow every stay to its end.</p>
          </div>
          <div className="flex items-center gap-2">
            <Link href="/admin/long-stay/payments" className="inline-flex h-9 items-center gap-1.5 rounded-md border border-solid border-white/15 bg-white/[0.06] px-3 text-[12.5px] font-semibold text-white no-underline hover:bg-white/[0.12]"><Wallet className="h-3.5 w-3.5" />Payments</Link>
            <button type="button" onClick={() => void load()} disabled={loading} aria-label="Refresh" title="Refresh"
              className="inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-md border border-solid border-white/15 bg-white/[0.06] text-white hover:bg-white/[0.12] disabled:opacity-60">
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            </button>
          </div>
        </div>
      </section>

      {(target || claim) ? (
        <AdminNotificationTarget href={`/admin/long-stay/tenancies?view=${view}`}>{fromTransfer ? "Tenancy from Disbursements" : claim ? "Claim from Notifications" : "Tenancy from Notifications"}</AdminNotificationTarget>
      ) : (
        /* Queue track: pick what to work on; the urgent ones say so */
        <section className="rounded-lg border border-solid border-neutral-200 bg-white p-2">
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-9">
            {TABS.map((t) => {
              const on = view === t.key;
              const value = t.key === "all" ? null : counts[t.key];
              const urgent = (t.key === "requested" || t.key === "payouts" || t.key === "disputes" || t.key === "reports" || t.key === "refunds" || t.key === "claims") && (value ?? 0) > 0;
              return (
                <button key={t.key} type="button" onClick={() => setView(t.key)} aria-pressed={on}
                  className={`min-w-0 cursor-pointer rounded-md border border-solid p-3 text-left transition-all [font-family:inherit] ${on ? "border-neutral-900 bg-emerald-50/50" : "border-transparent bg-neutral-50/70 hover:border-neutral-200 hover:bg-white"}`}>
                  <span className="flex items-center justify-between gap-2">
                    <span className="truncate text-xs font-semibold text-neutral-800">{t.label}</span>
                    <t.Icon className={`h-4 w-4 shrink-0 ${urgent ? "text-amber-500" : "text-neutral-400"}`} />
                  </span>
                  <span className={`mt-2 block text-2xl font-bold tabular-nums leading-none ${urgent ? "text-amber-700" : "text-neutral-900"}`}>{value == null ? (t.key === "all" ? "All" : "...") : value}</span>
                  <span className="mt-1 block truncate text-[11px] text-neutral-500">{t.hint}</span>
                </button>
              );
            })}
          </div>
        </section>
      )}
      {error ? <p className="m-0 text-sm text-red-700">{error}</p> : null}
      <div className="space-y-3">        {view === "claims" ? <ClaimsList target={claim} /> : items === null ? (
          <div className="grid min-h-32 place-items-center text-slate-400"><Loader2 className="h-5 w-5 animate-spin" /></div>
        ) : items.length === 0 ? (
          <div className="rounded-lg border border-solid border-slate-200 bg-white px-5 py-10 text-center">
            <Inbox className="mx-auto h-7 w-7 text-slate-300" />
            <p className="m-0 mt-2 text-sm font-semibold text-slate-700">{target ? "Tenancy unavailable" : EMPTY[view].title}</p>
            {!target && <p className="m-0 mt-0.5 text-[13px] text-slate-500">{EMPTY[view].text}</p>}
          </div>
        ) : target ? (
          <TenancyCard item={items[0]} onChanged={refreshCase} />
        ) : <TenancyRows items={items} onOpen={setSelected} />}
      </div>
      {selected && <TenancyDialog item={selected} onClose={() => setSelected(null)} onChanged={() => refreshSelected(selected.ref)} />}
    </div>
  );
}

function TenancyRows({ items, onOpen }: { items: Item[]; onOpen: (item: Item) => void }) {
  return (
    <section aria-label="Tenancy queue" className="overflow-hidden rounded-xl border border-solid border-slate-200 bg-white">
      <div className="flex items-center justify-between gap-3 px-4 py-3.5 sm:px-5">
        <h2 className="m-0 text-base font-bold text-slate-950">Tenancy queue</h2>
        <span className="text-xs font-semibold tabular-nums text-slate-600">{items.length} shown</span>
      </div>
      <div className="hidden grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)_minmax(0,.85fr)_minmax(0,1fr)_5rem] gap-4 bg-[#f1f6f4] px-5 py-2.5 text-xs font-semibold text-[#215b50] lg:grid" aria-hidden>
        <span>Property</span><span>Tenant</span><span>Move-in</span><span>Payout</span><span>Details</span>
      </div>
      <ul className="m-0 list-none divide-y divide-slate-100 p-0">
        {items.map((item) => (
          <li key={item.ref} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-2 px-4 py-3.5 sm:px-5 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)_minmax(0,.85fr)_minmax(0,1fr)_5rem]">
            <div className="flex min-w-0 items-center gap-2.5">
              <span className="grid size-9 shrink-0 place-items-center rounded-md bg-[#e8f3ef] text-[#02665e]"><Home className="size-4" aria-hidden /></span>
              <div className="min-w-0">
                <p className="m-0 break-words text-sm font-bold text-slate-950">{item.home || "Long stay"}</p>
                <p className="m-0 mt-0.5 text-xs text-slate-600">{STAY_LABEL[item.status] ?? item.status}</p>
              </div>
            </div>
            <p className="m-0 hidden break-words text-sm text-slate-700 lg:block">{item.tenant.name || "-"}</p>
            <p className="m-0 text-xs text-slate-600 lg:text-sm"><span className="lg:hidden">Move-in · </span>{day(item.moveInDate)}</p>
            <div className="col-start-2 row-start-1 lg:col-start-auto lg:row-start-auto"><PayoutStatus status={item.payoutStatus} />
              {item.settlement?.eligible && !item.settlement.verifiedAt && <span className="mt-1 block text-[11px] font-semibold text-amber-800">Verify TZS settlement</span>}
              {item.tracking && (item.payoutStatus !== "RELEASED" || item.tracking.transfer) && trailLabel(item.tracking) && <span className="mt-1 block text-[11px] font-semibold text-teal-800">{trailLabel(item.tracking)}</span>}
            </div>
            <button type="button" onClick={() => onOpen(item)} aria-haspopup="dialog" aria-label={`View tenancy for ${item.home || "long stay"}`} className="inline-flex min-h-8 cursor-pointer items-center justify-center gap-1.5 rounded-md border border-solid border-[#cde2d8] bg-white px-2.5 text-xs font-semibold text-[#215b50] hover:bg-[#edf6f2] focus-visible:outline-2 focus-visible:outline-[#02665e]">
              View <ArrowUpRight className="size-3.5" aria-hidden />
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

function TenancyDialog({ item, onClose, onChanged }: { item: Item; onClose: () => void; onChanged: () => Promise<void> }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => { if (!dialog.current?.open) dialog.current?.showModal(); }, []);
  return (
    <dialog ref={dialog} onClose={onClose} aria-label={`Tenancy for ${item.home || "long stay"}`}
      className="fixed inset-0 m-auto max-h-[calc(100dvh-1.5rem)] w-[min(68rem,calc(100%-1.5rem))] max-w-none overflow-y-auto rounded-xl border-0 bg-white p-0 shadow-2xl backdrop:bg-[#071b17]/65">
      <TenancyCard item={item} onChanged={onChanged} onClose={() => dialog.current?.close()} />
    </dialog>
  );
}

type TenancyEvent = {
  actorRole: string; type: string; toStatus?: string | null; createdAt: string; data?: { reason?: string; note?: string } | null;
  /** Named by the server for reports, freezes and decisions (problems.ts problemOfEvent). */
  problem?: { kind: "REPORT" | "OUTCOME" | "DECISION"; ref?: string | null; label?: string | null; severity?: string; note?: string | null; frozen?: boolean; outcome?: string | null; payout?: string | null; reinspect?: boolean } | null;
};

function activityDetails(event: TenancyEvent) {
  const status = event.type.startsWith("STATUS_") ? event.toStatus || event.type.slice(7) : event.type;
  const problem = status === "DISPUTED";
  const title = EVENT_TITLE[event.type] ?? EVENT_TITLE[status] ?? STAY_LABEL[status] ?? event.type.replace(/_/g, " ").toLowerCase();
  const actor = event.actorRole === "SYSTEM" ? "NoLSAF System" : event.actorRole === "ADMIN" ? "NoLSAF Admin" : softenCaps(event.actorRole);
  const badge = problem ? "bg-red-100 text-red-900" : event.actorRole === "TENANT" ? "bg-teal-50 text-teal-800" : event.actorRole === "LANDLORD" ? "bg-indigo-50 text-indigo-800" : "bg-slate-100 text-slate-700";
  return { title, actor, problem, badge };
}

function tenancyReport(i: Item, events: TenancyEvent[], printedBy: string) {
  const t = i.timeline ?? {};
  const stamp = (value?: string | null) => value ? new Date(value).toLocaleString("en-GB", {
    timeZone: "Africa/Dar_es_Salaam", day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit",
  }) + " EAT" : "-";
  const now = new Date();
  const generatedAt = stamp(now.toISOString());
  const reportId = "TEN-" + now.getTime();
  const amount = (value?: number | null) => money(value, i.currency);
  const yes = (value?: boolean | null) => value == null ? "-" : value ? "Yes" : "No";
  const label = (value?: string | null) => value ? softenCaps(value.replace(/_/g, " ")) : "-";
  const who = (role?: string | null) => role === "ADMIN" ? "NoLSAF" : role === "SYSTEM" ? "NoLSAF system" : role === "TENANT" ? `Tenant${i.tenant.name ? ` (${softenCaps(i.tenant.name)})` : ""}` : role === "LANDLORD" ? `Landlord${i.landlord.name ? ` (${softenCaps(i.landlord.name)})` : ""}` : label(role);
  const esc = (value: unknown) => escapeHtml(String(value ?? "-"));

  // Problems: every report (frozen or not), what was said, and how NoLSAF closed it.
  type Case = { ref: string | null; at: string; by: string; label: string; severity: string; note: string | null; frozenAt?: string; outcome?: string | null; payout?: string | null; reinspect?: boolean; decisionNote?: string | null; closedAt?: string; closedBy?: string };
  const cases: Case[] = [];
  for (const e of events) {
    const p = e.problem;
    if (!p) continue;
    if (p.kind === "REPORT") {
      const earlier = p.ref ? cases.find((c) => c.ref === p.ref) : undefined;
      if (earlier && p.frozen) { earlier.frozenAt = e.createdAt; continue; } // NoLSAF froze a report it was following
      cases.push({ ref: p.ref ?? null, at: e.createdAt, by: e.actorRole, label: p.label ?? "Problem reported", severity: p.severity ?? "HOLD", note: p.note ?? null, frozenAt: p.frozen ? e.createdAt : undefined });
    } else {
      const open = p.kind === "OUTCOME" ? cases.find((c) => c.ref && c.ref === p.ref && !c.closedAt) : [...cases].reverse().find((c) => c.frozenAt && !c.closedAt);
      if (!open) continue;
      Object.assign(open, { outcome: p.outcome, payout: p.payout ?? null, reinspect: p.reinspect, decisionNote: p.note, closedAt: e.createdAt, closedBy: e.actorRole });
    }
  }
  const openCases = cases.filter((c) => !c.closedAt).length;
  const dangerCases = cases.filter((c) => c.severity === "EMERGENCY").length;
  const SEVERITY: Record<string, [string, string]> = { EMERGENCY: ["Danger", "sevDanger"], HOLD: ["Froze tenancy", "sevHold"], ISSUE: ["Issue", "sevIssue"] };

  const header = buildAdminReportHeader({
    logoUrl: new URL("/assets/NoLS2025-04.png", window.location.origin).href,
    eyebrow: "NoLSAF · Long stays", title: "Tenancy record",
    description: [softenCaps(i.home), softenCaps(i.area)].filter(Boolean).join(" · "),
    reportRef: i.ref, reportId, generatedAt, preparedBy: printedBy,
    classification: "Confidential · Admin only", periodLabel: "Lease period",
    from: day(i.moveInDate), to: day(i.endDate ?? null),
    scope: [
      { label: "Tenancy status", value: STAY_LABEL[i.status] ?? i.status },
      { label: "Monthly rent", value: amount(i.monthlyRent) },
      { label: "Landlord payout", value: PAYOUT_LABEL[i.payoutStatus] ?? i.payoutStatus },
    ],
  });
  const sectionHead = (n: number | string, title: string, sub: string) =>
    `<div class="sectionHead"><span class="sectionNumber">${esc(n)}</span><div><h2>${esc(title)}</h2><p>${esc(sub)}</p></div></div>`;
  const panel = (title: string, fields: [string, string | number | null | undefined][]) =>
    `<div class="reportPanel"><div class="panelTitle">${esc(title)}</div><dl class="facts">${fields.map(([name, value]) =>
      `<div><dt>${esc(name)}</dt><dd>${esc(value ?? "-")}</dd></div>`).join("")}</dl></div>`;
  const metric = (name: string, value: string, sub: string, tone = "") =>
    `<div class="metricCard ${tone}"><span class="metricLabel">${esc(name)}</span><strong>${esc(value)}</strong><small>${esc(sub)}</small></div>`;

  const problemRows = cases.map((c, n) => {
    const [sevLabel, sevClass] = SEVERITY[c.severity] ?? SEVERITY.ISSUE;
    const closed = c.closedAt
      ? `<strong>${esc(c.outcome ?? "Closed")}</strong>${c.payout ? `<span class="muted"> · ${esc(c.payout)}</span>` : ""}${c.reinspect ? `<span class="muted"> · home sent for re-inspection</span>` : ""}${c.decisionNote ? `<p>${esc(c.decisionNote)}</p>` : ""}<p class="muted">${esc(who(c.closedBy))} · ${esc(stamp(c.closedAt))}</p>`
      : `<span class="openTag">Open</span>${c.frozenAt ? `<p class="muted">Frozen ${esc(stamp(c.frozenAt))}</p>` : ""}`;
    return `<tr class="${c.severity === "EMERGENCY" ? "rowDanger" : ""}">
      <td class="num">${n + 1}</td>
      <td><span class="sev ${sevClass}">${esc(sevLabel)}</span><strong class="block">${esc(c.label)}</strong><p class="muted">${esc(who(c.by))} · ${esc(stamp(c.at))}</p>
        ${c.severity === "EMERGENCY" ? `<p class="dangerNote">Police number 112 shown to the reporter. NoLSAF alerted as critical.</p>` : ""}</td>
      <td>${c.note ? `<p class="quote">${esc(c.note)}</p>` : '<span class="muted">No note</span>'}</td>
      <td>${closed}</td></tr>`;
  }).join("");

  const activityRows = events.map((event, n) => {
    const { title, actor, problem } = activityDetails(event);
    const p = event.problem;
    const tag = p?.kind === "REPORT" ? `<span class="sev ${(SEVERITY[p.severity ?? "ISSUE"] ?? SEVERITY.ISSUE)[1]}">${esc((SEVERITY[p.severity ?? "ISSUE"] ?? SEVERITY.ISSUE)[0])}</span>` : "";
    const headline = p?.kind === "REPORT" && p.label ? `${title}: ${p.label}` : (p?.kind === "OUTCOME" || p?.kind === "DECISION") && p.outcome ? `${title}: ${p.outcome}` : title;
    const notes = [p?.note ?? event.data?.reason, p ? null : event.data?.note].filter(Boolean).map((note) => `<p>${esc(note)}</p>`).join("");
    const danger = p?.kind === "REPORT" && p.severity === "EMERGENCY";
    return `<tr class="${danger ? "rowDanger" : problem || p?.kind === "REPORT" ? "rowProblem" : ""}"><td class="num">${n + 1}</td><td>${tag}<strong class="first">${esc(headline)}</strong>${notes}</td><td>${esc(actor)}</td><td class="nowrap">${esc(stamp(event.createdAt))}</td></tr>`;
  }).join("");

  const footerLine = `NoLSAF · Confidential tenancy record · ${i.ref} · ${reportId} · Printed by ${printedBy} · ${generatedAt}`;

  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>NoLSAF tenancy ${esc(i.ref)}</title>
    <style>${adminReportPrintStyles("portrait")}
      .reportDocument {overflow-wrap:anywhere}
      .block {display:block} .first::first-letter {text-transform:uppercase} .nowrap {white-space:nowrap}
      .facts {margin:0; padding:4px 10px 8px}
      .facts div {display:grid; grid-template-columns:46% 1fr; gap:8px; padding:4px 0; border-top:1px solid var(--line-soft)}
      .facts div:first-child {border-top:0}
      .facts dt {color:var(--muted)} .facts dd {margin:0; text-align:right; font-weight:700}
      .metricGrid {grid-template-columns:repeat(4,1fr)}
      .metricCardDanger {border-color:#f5c2c7; background:#fff1f2; color:#9f1239}
      td p {margin-top:3px; white-space:pre-wrap}
      .quote {margin:0; padding-left:7px; border-left:2px solid #cbd5d1; color:#26302d; font-style:italic}
      .sev {display:inline-block; margin-bottom:3px; border-radius:999px; padding:1px 6px; font-size:6.5px; font-weight:900; letter-spacing:.3px; text-transform:uppercase}
      .sevDanger {background:#be123c; color:#fff} .sevHold {background:#fef3c7; color:#92400e} .sevIssue {background:#e0f2fe; color:#075985}
      .openTag {display:inline-block; border-radius:999px; padding:1px 6px; background:#fef3c7; color:#92400e; font-size:7px; font-weight:900}
      .rowDanger td {background:#fff1f2} .rowProblem td {background:#fffbeb}
      .dangerNote {color:#9f1239; font-weight:700}
      .warning {margin-top:8px; padding:7px 9px; border-left:3px solid #be123c; background:#fff1f2; color:#991b1b; break-inside:avoid}
      /* A frame whose footer row repeats on every printed page and leaves room for the running footer. */
      .pageFrame {table-layout:auto} .pageFrame > tbody > tr, .pageFrame > tfoot > tr {break-inside:auto; page-break-inside:auto}
      .pageFrame > tbody > tr > td, .pageFrame > tfoot > tr > td {padding:0; border:0; font-size:inherit}
      .footSpace {height:9mm}
      .runningFooter {position:fixed; left:0; right:0; bottom:0; z-index:2; display:flex; justify-content:space-between; gap:12px; padding-top:4px; border-top:1px solid var(--line); background:#fff; color:var(--muted); font-size:6.6px}
      @media screen {.runningFooter {position:static; margin-top:14px} .footSpace {display:none}}
    </style></head><body><div class="reportPage">
    ${buildAdminReportWatermark({ printedBy, role: "Administrator", reportRef: i.ref, printedAt: generatedAt, classification: "NoLSAF confidential" })}
    <div class="reportDocument"><table class="pageFrame"><tfoot><tr><td><div class="footSpace"></div></td></tr></tfoot><tbody><tr><td>
    ${header}
    <div class="metricGrid">
      ${metric("Tenancy", STAY_LABEL[i.status] ?? i.status, `${day(i.moveInDate)} to ${day(i.endDate ?? null)}`)}
      ${metric("Tenant paid NoLSAF", amount(i.paidAmount ?? i.bookingAmount), t.paidAt ? `Paid ${stamp(t.paidAt)}` : "Not paid yet")}
      ${metric("Landlord payout", amount(i.landlordPayout), PAYOUT_LABEL[i.payoutStatus] ?? i.payoutStatus, i.payoutStatus === "RELEASED" ? "metricCardGood" : i.payoutStatus === "REVIEW" ? "metricCardWarn" : "")}
      ${metric("Problems", String(cases.length), cases.length ? `${openCases} open${dangerCases ? ` · ${dangerCases} danger` : ""}` : "None reported", dangerCases ? "metricCardDanger" : openCases ? "metricCardWarn" : "metricCardGood")}
    </div>
    ${i.balanceMismatch ? '<p class="warning">The reported move-in balance differs from the lease. Check with both parties before payout.</p>' : ""}

    <section class="reportSection">${sectionHead(1, "Parties and lease", "Who is bound by this tenancy and on which signed lease.")}
      <div class="panelGrid panelGridTwo">
        ${panel("People", [["Tenant", softenCaps(i.tenant.name)], ["Tenant phone", i.tenant.phone], ["Tenant ID", i.tenantId ? `${label(i.tenantId.idType)} · ${label(i.tenantId.status)}` : "None on file"], ["ID expires", day(i.tenantId?.expiresOn ?? null)], ["Landlord", softenCaps(i.landlord.name)], ["Landlord phone", i.landlord.phone]])}
        ${panel("Lease", [["Home", softenCaps(i.home)], ["Area", softenCaps(i.area)], ["Term", i.termMonths ? `${i.termMonths} months` : null], ["Months prepaid", i.upfrontMonths], ["Lease version", i.leaseVersion], ["Fingerprint", i.leaseFingerprint]])}
      </div></section>

    <section class="reportSection">${sectionHead(2, "Money", "What the tenant paid, what NoLSAF kept and what the landlord receives.")}
      <div class="panelGrid panelGridTwo">
        ${panel("Tenant payment", [["Monthly rent", amount(i.monthlyRent)], ["Booking amount", amount(i.bookingAmount)], ["Paid to NoLSAF", amount(i.paidAmount)], ["of which tenant fee", amount(i.tenantFee)], ["Payment due", stamp(t.paymentDueAt)], ["Payment received", stamp(t.paidAt)], ["Balance due at move-in", amount(i.balanceDue)]])}
        ${panel("Landlord payout", [["First month held", amount(i.monthlyRent)], ["Landlord commission", amount(i.landlordCommission)], ["Recovered for claims", amount(i.payoutDeduction)], ["Landlord payout", amount(i.landlordPayout)], ["Payout status", PAYOUT_LABEL[i.payoutStatus] ?? i.payoutStatus], ["Payout sent", stamp(i.payoutReleasedAt)], ["NoLSAF keeps", i.tenantFee != null && i.landlordCommission != null ? amount(i.tenantFee + i.landlordCommission) : null]])}
      </div></section>

    <section class="reportSection">${sectionHead(3, "Lease and move-in", "Each step of the tenancy and the checks both sides confirmed.")}
      <div class="panelGrid panelGridTwo">
        ${panel("Timeline", [["Reserved", stamp(t.offeredAt)], ["Landlord confirmed", stamp(t.offerAcceptedAt)], ["Landlord signed", stamp(t.landlordLeaseAcceptedAt)], ["Tenant signed", stamp(t.tenantLeaseAcceptedAt)], ["Move-in confirmed", stamp(t.moveInConfirmedAt)], ["Problem frozen", stamp(i.disputedAt)], ["Notice given", stamp(t.noticeGivenAt)], ["Ended", stamp(t.endedAt)], ["Cancelled", t.cancelledAt ? `${stamp(t.cancelledAt)}${i.cancel?.by ? ` by ${label(i.cancel.by)}` : ""}` : "-"], ["Cancellation reason", i.cancel?.reason]])}
        ${panel("Move-in checks", [["Confirmed by", label(i.moveInConfirmedBy)], ["Tenant confirmed", stamp(t.tenantConfirmedAt)], ["Tenant paid balance", `${amount(i.tenantBalanceAmount)} · ${label(i.moveIn?.tenantMethod)}`], ["Landlord confirmed", stamp(t.landlordConfirmedAt)], ["Landlord received", `${amount(i.landlordBalanceAmount)} · ${label(i.moveIn?.landlordMethod)}`], ["Keys received", yes(i.moveIn?.keysReceived)], ["Matches listing", yes(i.moveIn?.matchesListing)], ["Balance mismatch", yes(i.balanceMismatch)]])}
      </div></section>

    <section class="reportSection">${sectionHead(4, "Problems and reports", "Every problem raised by either side, what they said, and how NoLSAF closed it.")}
      ${cases.length ? `<div class="tableWrap"><table class="details"><thead><tr><th style="width:5%">#</th><th style="width:29%">Problem</th><th style="width:33%">What they said</th><th>Outcome</th></tr></thead><tbody>${problemRows}</tbody></table></div>`
        : '<p class="reportNote">No problems were reported on this tenancy.</p>'}
      ${dangerCases ? '<p class="warning">This tenancy has a danger report. Keep this record with any police reference given by either party.</p>' : ""}
    </section>

    <section class="reportSection">${sectionHead(5, "Full activity log", "Every recorded step, message type and decision, oldest first.")}
      ${events.length >= 500 ? '<p class="warning">Only the first 500 activity records are included.</p>' : ""}
      <div class="tableWrap"><table class="details"><thead><tr><th style="width:5%">#</th><th>Activity and notes</th><th style="width:19%">By</th><th style="width:22%">Date and time</th></tr></thead>
      <tbody>${activityRows || '<tr><td colspan="4">No activity recorded.</td></tr>'}</tbody></table></div>
    </section>

    ${buildAdminReportFooter({ reportRef: i.ref, purpose: "This record was compiled from the tenancy's audited activity at the time of printing.", signatureLabel: "Reviewed by" })}
    <p class="reportNote">All times are East Africa Time. A dash means the value was not recorded or does not apply.</p>
    </td></tr></tbody></table></div>
    <div class="runningFooter"><span>${escapeHtml(footerLine).replace(/NoLSAF/g, '<span class="brandName">NoLSAF</span>')}</span><span>Confidential · Admin only</span></div>
    </div></body></html>`;
}

function SettlementForm({ item, busy, submit }: {
  item: Item; busy: boolean;
  submit: (body: {amount: number; reference: string; expectedPayout: number}) => void;
}) {
  const [total, setTotal] = useState("");
  const [reference, setReference] = useState("");
  const [reviewed, setReviewed] = useState(false);
  const settlement = item.settlement;
  if (!settlement || !item.paidAmount) return null;
  if (settlement.verifiedAt) return <div className="mt-2 text-xs leading-5 text-slate-700">
    <strong>Verified {money(settlement.amount, "TZS")}</strong> · {whenEat(settlement.verifiedAt)} · {settlement.reference}
    <p className="m-0">Owner payout · {money(item.payoutTzs, "TZS")}</p>
  </div>;
  if (!settlement.eligible) return null;
  const amount = Number(total);
  const cents = Math.round(item.paidAmount * 100);
  const expectedPayout = cents > 0 && amount > 0 && Number.isSafeInteger(amount)
    ? Number((BigInt(Math.round(item.landlordPayout * 100)) * BigInt(amount) + BigInt(Math.floor(cents / 2))) / BigInt(cents)) : 0;
  const valid = expectedPayout > 0 && expectedPayout <= amount && /^[A-Za-z0-9][A-Za-z0-9_./:-]{3,119}$/.test(reference.trim());
  return <div className="mt-2 space-y-3 text-xs text-slate-700">
    <p className="m-0 leading-5">Match the original {money(item.paidAmount, "USD")} card charge {settlement.paymentRef} to its settlement. Enter the full TZS equivalent before fees. The owner’s share is calculated from the signed lease.</p>
    <div className="grid gap-3 sm:grid-cols-2">
      <label className="font-semibold">Gross settlement (TZS)
        <input inputMode="numeric" value={total} onChange={e => { if (/^[0-9]{0,10}$/.test(e.target.value)) { setTotal(e.target.value); setReviewed(false); } }}
          className="mt-1 block h-9 w-full rounded border border-solid border-slate-300 bg-white px-2 text-sm" />
      </label>
      <label className="font-semibold">Transaction reference
        <input maxLength={120} value={reference} onChange={e => { setReference(e.target.value); setReviewed(false); }}
          className="mt-1 block h-9 w-full rounded border border-solid border-slate-300 bg-white px-2 text-sm" />
      </label>
    </div>
    {expectedPayout > 0 && <div className="flex flex-wrap justify-between gap-2 bg-white px-3 py-2 tabular-nums">
      <span>1 USD = {(amount / item.paidAmount).toLocaleString("en-US", {maximumFractionDigits: 6})} TZS</span>
      <strong>{money(item.landlordPayout, "USD")} owner share → {money(expectedPayout, "TZS")} before claims</strong>
    </div>}
    <label className="flex items-center gap-2"><input type="checkbox" checked={reviewed} onChange={e => setReviewed(e.target.checked)} />I verified the amount and reference against the settlement record. Saving locks this rate.</label>
    <FinanceGrantPanel showTrigger={false} listenForRequired />
    <button type="button" disabled={!valid || busy || !reviewed} className="min-h-9 cursor-pointer rounded border-0 bg-teal-800 px-3 font-semibold text-white disabled:opacity-50"
      onClick={() => submit({amount, reference: reference.trim(), expectedPayout})}>Verify TZS settlement</button>
  </div>;
}

/** Records a refund already sent from the card provider. */
function RefundForm({ item, busy, submit }: { item: Item; busy: boolean; submit: (body: { amount: number; reference: string }) => void }) {
  const [reference, setReference] = useState("");
  const [sent, setSent] = useState(false);
  if (item.payoutStatus !== "REFUND_DUE" || !item.refundDue) return null;
  const valid = /^[A-Za-z0-9][A-Za-z0-9_./:-]{3,119}$/.test(reference.trim());
  return <section className="space-y-3 border-0 border-t border-solid border-slate-200 bg-slate-50 px-4 py-3 text-xs text-slate-700">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <strong className="text-sm text-slate-950">Refund the tenant</strong>
      <strong className="text-base tabular-nums text-slate-950">{money(item.refundDue, item.currency)}</strong>
    </div>
    {item.paymentRef && <p className="m-0">Card payment · {item.paymentRef}</p>}
    <label className="block font-semibold">Refund reference
      <input maxLength={120} value={reference} onChange={e => { setReference(e.target.value); setSent(false); }}
        className="mt-1 box-border block h-9 w-full rounded border border-solid border-slate-300 bg-white px-2 text-sm" />
    </label>
    <label className="flex items-center gap-2"><input type="checkbox" checked={sent} onChange={e => setSent(e.target.checked)} />I sent this exact amount from the card provider.</label>
    <FinanceGrantPanel showTrigger={false} listenForRequired />
    <button type="button" disabled={!valid || busy || !sent} className="min-h-9 cursor-pointer rounded border-0 bg-teal-800 px-3 font-semibold text-white disabled:opacity-50"
      onClick={() => submit({ amount: item.refundDue!, reference: reference.trim() })}>Record refund</button>
  </section>;
}

function TenancyCard({ item, onChanged, onClose }: { item: Item; onChanged: () => Promise<void>; onClose?: () => void }) {
  const [mode, setMode] = useState<"resolve" | "history" | "claim" | null>(null);
  const [claimKind, setClaimKind] = useState("UNUSED_RENT");
  const [claimAmount, setClaimAmount] = useState("");
  const [claimReason, setClaimReason] = useState("");
  const [to, setTo] = useState("ACTIVE");
  const [payout, setPayout] = useState("READY");
  const [note, setNote] = useState("");
  const [reinspect, setReinspect] = useState(false);
  const [heard, setHeard] = useState(false);
  const [outcome, setOutcome] = useState("");
  const [closing, setClosing] = useState<Report | null>(null);
  const [reportOutcome, setReportOutcome] = useState("");
  const [reportNote, setReportNote] = useState("");
  const [events, setEvents] = useState<TenancyEvent[] | null>(null);
  const [historyError, setHistoryError] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: "ok" | "error"; text: string } | null>(null);

  const call = async (path: string, body: unknown, done: string) => {
    setBusy(true);
    setMessage(null);
    try {
      const response = await apiClient.post(`/api/admin/long-stay/tenancies/${encodeURIComponent(item.ref)}/${path}`, body);
      setMessage({ tone: "ok", text: response.data?.next || done });
      setMode(null);
      await onChanged();
    } catch (requestError: any) {
      setMessage({ tone: "error", text: requestError?.response?.data?.error || "Could not save." });
    } finally {
      setBusy(false);
    }
  };

  const fetchEvents = () => apiClient.get<{ events: TenancyEvent[] }>(`/api/admin/long-stay/tenancies/${encodeURIComponent(item.ref)}/events`);
  const [printing, setPrinting] = useState(false);
  const printRecord = async () => {
    const popup = openAdminReportPrintWindow({ heading: "Preparing tenancy record", hideSteps: true });
    if (!popup) {
      setMessage({ tone: "error", text: "Allow pop-ups for NoLSAF to print this tenancy." });
      return;
    }
    setPrinting(true);
    try {
      const [record, history, me] = await Promise.all([
        apiClient.get<{ items: Item[] }>("/api/admin/long-stay/tenancies", { params: { view: "all", ref: item.ref } }),
        fetchEvents(),
        apiClient.get("/api/account/me").catch(() => null),
      ]);
      const current = record.data.items.find(entry => entry.ref === item.ref);
      if (!current || !Array.isArray(history.data.events)) throw new Error("Incomplete report");
      // The watermark and footer name whoever printed this copy.
      const user = (me as any)?.data?.data ?? (me as any)?.data;
      const printedBy = softenCaps(user?.fullName || user?.name || user?.email) || "NoLSAF administrator";
      if (!popup.closed) await renderAndPrintAdminReport(popup, tenancyReport(current, history.data.events, printedBy));
    } catch {
      popup.close();
      setMessage({ tone: "error", text: "Could not prepare the tenancy record. Please retry." });
    } finally {
      setPrinting(false);
    }
  };

  const loadHistory = async () => {
    setHistoryError(false);
    setEvents(null);
    try {
      const response = await fetchEvents();
      setEvents(response.data.events);
    } catch {
      setHistoryError(true);
    }
  };
  const openHistory = () => {
    if (mode === "history") { setMode(null); return; }
    setMode("history");
    void loadHistory();
  };

  // A dispute with a reason is decided by an outcome that answers it; the outcome fixes the payout and limits where the tenancy goes.
  const fits = item.status === "DISPUTED" ? item.dispute?.outcomes ?? null : null;
  const chosen = fits?.find((o) => o.code === outcome) ?? null;
  const pickOutcome = (o: NonNullable<typeof fits>[number]) => {
    setOutcome(o.code);
    setPayout(o.payout);
    const back = item.dispute?.statusBefore;
    setTo(back && o.to.includes(back) ? back : o.to[0]);
    setReinspect(o.code === "CANCEL_REFUND" && Boolean(item.dispute?.aboutHome));
  };
  // The other side has time to answer before a decision against them (the server checks it too).
  const other = item.status === "DISPUTED" && item.dispute?.respondent ? { name: item.dispute.respondent.toLowerCase(), phone: (item.dispute.respondent === "TENANT" ? item.tenant : item.landlord).phone } : null;
  const stillOpen = Boolean(other && !item.dispute?.reply && item.dispute?.replyBy && Date.now() < new Date(item.dispute.replyBy).getTime());
  const mustHear = stillOpen && (["CANCELLED", "ENDED"].includes(to) || payout !== "READY") && (!fits || Boolean(chosen));
  const decisionLate = Boolean(item.dispute?.decideBy && Date.now() >= new Date(item.dispute.decideBy).getTime());
  const openReports = item.reports ?? [];
  const emergency = openReports.some((r) => r.severity === "EMERGENCY");

  const transfer = item.tracking?.transfer;
  const payable = item.status !== "DISPUTED" && (!transfer || transfer.status === "FAILED") && ["READY", "REVIEW", "APPROVED"].includes(item.payoutStatus);
  const btn = "inline-flex h-8 cursor-pointer items-center justify-center gap-1.5 rounded-md px-3 text-[13px] font-semibold disabled:opacity-50 [font-family:inherit]";
  const outline = `${btn} border border-solid border-slate-300 bg-white text-slate-700 hover:bg-slate-50`;

  return (
    <article className="overflow-hidden rounded-xl border border-solid border-slate-200 bg-white">
      {/* Compact header: name, place and the status tags on one line */}
      <header className="flex flex-wrap items-center gap-x-3 gap-y-1.5 border-0 border-b border-solid border-slate-200 bg-[#0b2420] px-4 py-2.5 text-white sm:px-5">
        <Home className="size-4 shrink-0 text-emerald-300" aria-hidden />
        <div className="min-w-0 flex-1">
          <h2 className="m-0 truncate text-[15px] font-bold text-white">
            {softenCaps(item.home) || "Long stay"}
            <span className="ml-2 font-normal text-white/60">{[softenCaps(item.area), item.monthlyRent != null ? `${money(item.monthlyRent, item.currency)}/mo` : "", item.termMonths ? `${item.termMonths} mo` : ""].filter(Boolean).join(" · ")}</span>
          </h2>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="rounded bg-white/10 px-1.5 py-0.5 text-[11px] font-semibold text-white">{STAY_LABEL[item.status] ?? item.status}</span>
          <PayoutStatus status={item.payoutStatus} />
          {(() => {
            const d = ["RESERVED", "MOVE_IN", "AWAITING_PAYMENT", "ACCEPTED", "OFFERED"].includes(item.status) ? daysFromToday(item.moveInDate) : null;
            return d == null ? null : (
              <span className="rounded bg-emerald-400/15 px-1.5 py-0.5 text-[11px] font-semibold text-emerald-100">
                {d > 0 ? `In ${d} ${d === 1 ? "day" : "days"}` : d === 0 ? "Moves in today" : `Moved in ${-d}d ago`}
              </span>
            );
          })()}
          <span className="hidden font-mono text-[10.5px] text-white/40 md:inline" title={item.ref}>{item.ref.slice(0, 11)}…</span>
          <button type="button" disabled={printing || busy} onClick={() => void printRecord()} aria-label="Print tenancy record"
            className="inline-flex h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-md border border-solid border-white/30 bg-white/10 px-2.5 text-xs font-semibold text-white hover:bg-white/20 disabled:opacity-60">
            {printing ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Printer className="size-4" aria-hidden />}
            {printing ? "Preparing…" : "Print"}
          </button>
          {onClose && <button type="button" onClick={onClose} aria-label="Close tenancy" className="ml-1 grid size-7 shrink-0 cursor-pointer place-items-center rounded border border-solid border-white/20 bg-white/5 text-white hover:bg-white/15"><X className="size-3.5" aria-hidden /></button>}
        </div>
      </header>

      <Journey item={item} />

      <div className="grid gap-3 p-4 sm:p-5 lg:grid-cols-3">
        {/* People */}
        <section className="min-w-0 rounded-lg border border-solid border-slate-200 p-3.5">
          <h3 className="m-0 flex items-center gap-2 text-sm font-bold text-slate-950"><Users className="size-4 text-[#02665e]" aria-hidden />People</h3>
          <dl className="m-0 mt-3 space-y-3">
            <Fact label="Landlord" value={softenCaps(item.landlord.name) || "-"} phone={item.landlord.phone} />
            <div>
              <Fact label="Tenant" value={softenCaps(item.tenant.name) || "-"} phone={item.tenant.phone} />
              {item.tenantId ? (
                <span className={`mt-1.5 inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-semibold ${item.tenantId.status === "APPROVED" ? "bg-emerald-50 text-emerald-800" : item.tenantId.status === "PENDING" ? "bg-amber-50 text-amber-800" : "bg-rose-50 text-rose-700"}`}>
                  <ShieldCheck className="size-3" aria-hidden />
                  ID {item.tenantId.status === "APPROVED" ? "verified" : item.tenantId.status.toLowerCase()} · {item.tenantId.idType === "PASSPORT" ? "Passport" : item.tenantId.idType === "RES_PERMIT" ? "Residence permit" : "National ID"}
                  {item.tenantId.expiresOn ? ` · to ${day(item.tenantId.expiresOn)}` : ""}
                </span>
              ) : <span className="mt-1.5 inline-block rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-semibold text-slate-500">No long-stay ID on file</span>}
            </div>
            <Fact label="Stay" value={`${day(item.moveInDate)} to ${day(item.endDate ?? null)}`} sub={item.termMonths ? `${item.termMonths} months${item.upfrontMonths ? `, ${item.upfrontMonths} prepaid` : ""}` : null} />
          </dl>
        </section>

        {/* Money */}
        <section className="min-w-0 rounded-lg border border-solid border-[#d9e7e2] bg-[#f5f9f7] p-3.5">
          <h3 className="m-0 flex items-center gap-2 text-sm font-bold text-slate-950"><Wallet className="size-4 text-[#02665e]" aria-hidden />Money</h3>
          <dl className="m-0 mt-3 space-y-1.5 text-[13px]">
            <MoneyRow label="Monthly rent" value={money(item.monthlyRent, item.currency)} />
            <MoneyRow label="Tenant paid NoLSAF (card)" value={money(item.paidAmount ?? item.bookingAmount, item.currency)} sub={item.timeline?.paidAt ? `Paid ${whenEat(item.timeline.paidAt)}` : item.timeline?.paymentDueAt ? `Due ${whenEat(item.timeline.paymentDueAt)}` : "Not paid yet"} />
            <MoneyRow label="of which tenant fee" value={money(item.tenantFee, item.currency)} muted />
            <MoneyRow label="Rent due to landlord at move-in" value={money(item.balanceDue, item.currency)} />
            <div className="my-1.5 border-0 border-t border-dashed border-[#cfe0da]" />
            <MoneyRow label="First month held" value={money(item.monthlyRent, item.currency)} muted />
            <MoneyRow label="less landlord commission" value={item.landlordCommission != null ? `- ${money(item.landlordCommission, item.currency)}` : "-"} muted />
            {item.payoutDeduction ? <MoneyRow label="less recovered for claims" value={`- ${money(item.payoutDeduction, item.currency)}`} muted /> : null}
            <MoneyRow label="Landlord payout" value={money(item.landlordPayout, item.currency)} strong sub={item.payoutReleasedAt ? `Sent ${day(item.payoutReleasedAt)}` : PAYOUT_LABEL[item.payoutStatus] ?? item.payoutStatus} />
            {item.tenantFee != null && item.landlordCommission != null ? (
              <MoneyRow label="NoLSAF keeps" value={money(item.tenantFee + item.landlordCommission, item.currency)} brand />
            ) : null}
          </dl>
        </section>

        {/* Lease and move-in checks */}
        <section className="min-w-0 rounded-lg border border-solid border-slate-200 p-3.5">
          <h3 className="m-0 flex items-center gap-2 text-sm font-bold text-slate-950"><KeyRound className="size-4 text-[#02665e]" aria-hidden />Lease and move-in</h3>
          <ul className="m-0 mt-3 list-none space-y-2 p-0 text-[12.5px]">
            <Check ok={Boolean(item.timeline?.landlordLeaseAcceptedAt)} label="Landlord signed the lease" when={whenEat(item.timeline?.landlordLeaseAcceptedAt)} />
            <Check ok={Boolean(item.timeline?.tenantLeaseAcceptedAt)} label="Tenant signed the lease" when={whenEat(item.timeline?.tenantLeaseAcceptedAt)} />
            {item.leaseVersion ? <li className="pl-6 text-[11.5px] text-slate-500">Version {item.leaseVersion}{item.leaseFingerprint ? ` · fingerprint ${item.leaseFingerprint}` : ""}</li> : null}
            <Check ok={Boolean(item.timeline?.landlordConfirmedAt)} label={`Landlord received the balance${item.moveIn?.landlordMethod ? ` (${item.moveIn.landlordMethod === "BANK" ? "bank" : "mobile money"})` : ""}`} when={whenEat(item.timeline?.landlordConfirmedAt)} warn={item.balanceMismatch && item.landlordBalanceAmount != null && item.landlordBalanceAmount !== item.balanceDue ? money(item.landlordBalanceAmount, item.currency) : undefined} />
            <Check ok={Boolean(item.timeline?.tenantConfirmedAt)} label={`Tenant paid the balance${item.moveIn?.tenantMethod ? ` (${item.moveIn.tenantMethod === "BANK" ? "bank" : "mobile money"})` : ""}`} when={whenEat(item.timeline?.tenantConfirmedAt)} warn={item.balanceMismatch && item.tenantBalanceAmount != null && item.tenantBalanceAmount !== item.balanceDue ? money(item.tenantBalanceAmount, item.currency) : undefined} />
            <Check ok={item.moveIn?.keysReceived === true} bad={item.moveIn?.keysReceived === false} label="Keys handed over" />
            <Check ok={item.moveIn?.matchesListing === true} bad={item.moveIn?.matchesListing === false} label="Home matches the listing" />
            {item.moveInConfirmedBy ? <li className="pl-6 text-[11.5px] text-slate-500">Move-in confirmed by {item.moveInConfirmedBy === "BOTH" ? "both parties" : item.moveInConfirmedBy === "ADMIN" ? "NoLSAF" : "one party after 72 hours"}</li> : null}
          </ul>
          {item.balanceMismatch && <p role="status" className="m-0 mt-3 flex items-start gap-1.5 rounded-md bg-amber-50 p-2 text-xs font-semibold text-amber-900"><AlertTriangle className="size-4 shrink-0" aria-hidden />The reported balance differs from the lease ({money(item.balanceDue, item.currency)}). Check with both parties before paying.</p>}
        </section>
      </div>

      {/* What was reported: the reason, who said it, and the calls to make */}
      {(item.status === "DISPUTED" && item.dispute) || openReports.length ? (
        <section aria-label="Reported problems" className={`mx-4 mb-4 overflow-hidden rounded-lg border border-solid sm:mx-5 ${emergency ? "border-red-300" : "border-slate-200"}`}>
          {emergency ? (
            <div className="flex flex-wrap items-center gap-2 bg-red-600 px-3.5 py-2.5 text-white">
              <Siren className="size-4 shrink-0" aria-hidden />
              <span className="min-w-0 flex-1 text-[13px] font-bold">Danger reported. Call now.</span>
              {[{ who: "Tenant", phone: item.tenant.phone }, { who: "Landlord", phone: item.landlord.phone }].filter((p) => p.phone).map((p) => (
                <a key={p.who} href={`tel:${p.phone}`} className="inline-flex h-8 items-center gap-1.5 rounded-md bg-white px-2.5 text-xs font-bold text-red-700 no-underline hover:bg-red-50"><PhoneCall className="size-3.5" aria-hidden />{p.who}</a>
              ))}
              <a href="tel:112" className="inline-flex h-8 items-center gap-1.5 rounded-md border border-solid border-white/50 px-2.5 text-xs font-bold text-white no-underline hover:bg-white/10"><Siren className="size-3.5" aria-hidden />Police 112</a>
            </div>
          ) : null}
          <ul className="m-0 list-none divide-y divide-slate-100 p-0">
            {item.status === "DISPUTED" && item.dispute ? (
              <li className="flex items-start gap-3 bg-amber-50/60 px-3.5 py-3">
                <span className="grid size-8 shrink-0 place-items-center rounded-md bg-amber-100 text-amber-800"><Lock className="size-4" aria-hidden /></span>
                <div className="min-w-0 flex-1">
                  <p className="m-0 text-sm font-bold text-slate-950">{item.dispute.label ?? "Problem reported"}<span className="ml-2 rounded bg-amber-100 px-1.5 py-0.5 text-[11px] font-semibold text-amber-900">Frozen</span></p>
                  {item.dispute.note ? <p className="m-0 mt-0.5 break-words text-[13px] text-slate-700">{item.dispute.note}</p> : null}
                  <p className="m-0 mt-0.5 text-[11.5px] text-slate-500">By the {item.dispute.side === "ADMIN" ? "NoLSAF team" : (item.dispute.side ?? "party").toLowerCase()}{item.disputedAt ? ` · ${whenEat(item.disputedAt)}` : ""}</p>
                  {item.dispute.reply && other ? (
                    <div className="mt-2 rounded-md border border-solid border-slate-200 bg-white px-3 py-2">
                      <p className="m-0 text-xs font-semibold text-slate-900">{other.name === "tenant" ? "Tenant" : "Landlord"}&apos;s answer<span className="ml-1.5 font-normal text-slate-600">{whenEat(item.dispute.reply.at)}</span></p>
                      <p className="m-0 mt-0.5 whitespace-pre-wrap break-words text-[13px] text-slate-700">{item.dispute.reply.text}</p>
                    </div>
                  ) : (
                    <p className="m-0 mt-1.5 text-[13px] font-medium text-slate-800">{other ? stillOpen ? `Waiting for the ${other.name}'s answer until ${whenEat(item.dispute.replyBy)}.` : `The ${other.name} did not answer within 48 hours. You can decide.` : item.dispute.code ? "Private report: the other side is not asked to answer." : "No reason was chosen, so the other side is not asked in the app. Call them before deciding."}</p>
                  )}
                  {item.dispute.decideBy ? <p className={`m-0 mt-1 text-[13px] font-semibold ${decisionLate ? "text-red-700" : "text-amber-900"}`}>{decisionLate ? "Late: the decision was due" : "Decide by"} {whenEat(item.dispute.decideBy)}</p> : null}
                </div>
              </li>
            ) : null}
            {openReports.map((r) => (
              <li key={r.ref} className="px-3.5 py-3">
                <div className="flex items-start gap-3">
                  <span className={`grid size-8 shrink-0 place-items-center rounded-md ${r.severity === "EMERGENCY" ? "bg-red-100 text-red-700" : "bg-sky-50 text-sky-800"}`}>{r.severity === "EMERGENCY" ? <Siren className="size-4" aria-hidden /> : <Wrench className="size-4" aria-hidden />}</span>
                  <div className="min-w-0 flex-1">
                    <p className="m-0 text-sm font-bold text-slate-950">{r.label}</p>
                    <p className="m-0 mt-0.5 break-words text-[13px] text-slate-700">{r.note}</p>
                    <p className="m-0 mt-0.5 text-[11.5px] text-slate-500">By the {r.side.toLowerCase()} · {whenEat(r.at)} · nothing frozen</p>
                  </div>
                  {closing?.ref !== r.ref ? <button type="button" onClick={() => { setClosing(r); setReportOutcome(""); setReportNote(""); }} className={outline}>Close</button> : null}
                </div>
                {closing?.ref === r.ref ? (
                  <div className="mt-3 pl-11">
                    <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Outcome">
                      {r.outcomes.map((o) => (
                        <button key={o.code} type="button" role="radio" aria-checked={reportOutcome === o.code} onClick={() => setReportOutcome(o.code)}
                          className={`h-8 cursor-pointer rounded-md border border-solid px-2.5 text-xs font-semibold [font-family:inherit] ${reportOutcome === o.code ? (o.code === "FREEZE" || o.code === "POLICE" ? "border-red-600 bg-red-600 text-white" : "border-[#02665e] bg-[#02665e] text-white") : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"}`}>
                          {o.label}
                        </button>
                      ))}
                    </div>
                    <textarea value={reportNote} onChange={(e) => setReportNote(e.target.value)} maxLength={500} rows={2} aria-label="What was done (kept on record)" placeholder="What was done (kept on record)"
                      className="mt-2 w-full resize-y rounded-md border border-solid border-slate-300 px-2.5 py-2 text-sm outline-none focus:border-[#02665e] [font-family:inherit]" />
                    <div className="mt-2 flex gap-2">
                      <button type="button" disabled={busy || !reportOutcome || reportNote.trim().length < 10} onClick={() => call("reports/close", { ref: r.ref, outcome: reportOutcome, note: reportNote.trim() }, "Report closed.")} className={`${btn} border-0 bg-[#02665e] text-white hover:bg-[#014e47]`}>Save outcome</button>
                      <button type="button" onClick={() => setClosing(null)} className={outline}>Cancel</button>
                    </div>
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {item.tracking && (payable || item.tracking.requestedAt || transfer) && (
        <section className="border-0 border-t border-solid border-slate-200 bg-slate-50 px-4 py-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <strong className="text-sm text-slate-950">{item.settlement ? item.settlement.verifiedAt ? "TZS settlement verified" : "Finance verification required" : item.currency !== "TZS" ? "TZS payouts only" : item.payoutStatus === "RELEASED" && !transfer ? "Payout settled" : trailLabel(item.tracking) || "No owner request"}</strong>
            {transfer && <Link href={"/admin/disbursements?source=TENANCY&q=" + encodeURIComponent(transfer.reference)} className="inline-flex items-center gap-1 text-xs font-bold text-teal-800 no-underline hover:underline">View disbursement <ArrowUpRight className="size-4" /></Link>}
          </div>
          {item.tracking.requestedAt && <p className="mb-0 mt-1 text-xs text-slate-600">Owner request · {new Date(item.tracking.requestedAt).toLocaleString("en-GB", { timeZone: "Africa/Dar_es_Salaam" })} EAT</p>}
          {item.settlement && <SettlementForm key={item.ref} item={item} busy={busy} submit={body => call("payout/settlement", body, "Settlement verified.")} />}
          {transfer && <TransferTimeline trail={item.tracking} />}
        </section>
      )}
      <RefundForm key={`refund-${item.ref}`} item={item} busy={busy} submit={body => call("refund/complete", body, "Refund recorded.")} />
      {mode === "resolve" ? (
        <div className="grid gap-2 border-0 border-t border-solid border-slate-100 p-4 sm:grid-cols-2">
          {fits ? (
            <div className="sm:col-span-2">
              <p className="m-0 text-xs font-semibold text-slate-700">Answer to "{item.dispute?.label}"</p>
              <div className="mt-1.5 grid gap-1.5 sm:grid-cols-3" role="radiogroup" aria-label="Outcome">
                {fits.map((o) => (
                  <button key={o.code} type="button" role="radio" aria-checked={outcome === o.code} onClick={() => pickOutcome(o)}
                    className={`min-h-12 cursor-pointer rounded-md border border-solid px-3 py-2 text-left text-[13px] font-semibold [font-family:inherit] ${outcome === o.code ? "border-[#02665e] bg-[#02665e]/[0.06] text-[#02665e] ring-1 ring-[#02665e]" : "border-slate-200 bg-white text-slate-800 hover:border-slate-300"}`}>
                    {o.label}
                    <span className="mt-0.5 block text-[11.5px] font-normal text-slate-500">{o.payout === "READY" ? "Landlord paid" : o.payout === "REFUND_DUE" ? "Tenant refunded" : "Money held"}</span>
                  </button>
                ))}
              </div>
            </div>
          ) : null}
          {!fits || chosen ? (
            <>
              <label className="block text-xs font-semibold text-slate-700">Tenancy goes to
                <select value={to} onChange={(e) => setTo(e.target.value)} className="mt-1 h-9 w-full rounded-md border border-solid border-slate-300 bg-white px-2 text-sm font-normal">
                  {[["ACTIVE", "Let (move-in stands)"], ["MOVE_IN", "Back to move-in confirmations"], ["RESERVED", "Back to reserved"], ["CANCELLED", "Cancelled"], ["ENDED", "Ended"]]
                    .filter(([v]) => !chosen || chosen.to.includes(v))
                    .map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                </select>
              </label>
              <label className="block text-xs font-semibold text-slate-700">First month
                <select value={payout} onChange={(e) => setPayout(e.target.value)} disabled={Boolean(chosen)} className="mt-1 h-9 w-full rounded-md border border-solid border-slate-300 bg-white px-2 text-sm font-normal disabled:bg-slate-50 disabled:text-slate-600">
                  <option value="READY">Pay the landlord</option>
                  <option value="REVIEW">Keep holding for review</option>
                  <option value="REFUND_DUE">Refund the tenant</option>
                </select>
              </label>
            </>
          ) : null}
          <label className="block text-xs font-semibold text-slate-700 sm:col-span-2">Decision note (kept on record)
            <textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} className="mt-1 min-h-16 w-full resize-y rounded-md border border-solid border-slate-300 px-2.5 py-2 text-sm font-normal outline-none focus:border-[#02665e] [font-family:inherit]" />
          </label>
          <label className="flex cursor-pointer items-center gap-4 rounded-lg border border-solid border-slate-300 bg-slate-50 px-3 py-2.5 text-xs text-slate-700 has-[:checked]:border-amber-500 has-[:checked]:bg-amber-50 sm:col-span-2">
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-semibold text-slate-900">End this home’s current inspection and request another visit</span>
              <span className="mt-0.5 block leading-5">New reservations pause until the home passes again.</span>
            </span>
            <input type="checkbox" role="switch" checked={reinspect} onChange={(e) => setReinspect(e.target.checked)} className="peer sr-only" />
            <span aria-hidden="true" className="relative inline-flex h-6 w-11 shrink-0 items-center rounded-full bg-slate-500 transition-colors after:absolute after:left-1 after:size-4 after:rounded-full after:bg-white after:shadow-sm after:transition-transform after:content-[''] peer-checked:bg-[#02665e] peer-checked:after:translate-x-5 peer-focus-visible:ring-2 peer-focus-visible:ring-[#02665e] peer-focus-visible:ring-offset-2" />
          </label>
          {mustHear && other ? (
            <label className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-solid border-amber-300 bg-amber-50 px-3 py-2.5 text-sm font-semibold text-slate-900 sm:col-span-2">
              <input type="checkbox" checked={heard} onChange={(e) => setHeard(e.target.checked)} className="peer sr-only" />
              <span aria-hidden="true" className="mt-0.5 grid size-5 shrink-0 place-items-center rounded border-2 border-solid border-slate-500 bg-white text-transparent peer-checked:border-[#02665e] peer-checked:bg-[#02665e] peer-checked:text-white peer-focus-visible:ring-2 peer-focus-visible:ring-[#02665e] peer-focus-visible:ring-offset-2"><Tick className="size-3.5" strokeWidth={3.5} /></span>
              <span className="min-w-0 flex-1">I spoke to the {other.name}{other.phone ? ` (${other.phone})` : ""} and heard their side
                <span className="mt-0.5 block text-xs font-normal text-slate-700">They have not answered in the app and still have time. This is kept on record.</span>
              </span>
            </label>
          ) : null}
          <div className="flex gap-2 sm:col-span-2">
            <button type="button" disabled={busy || note.trim().length < 10 || (Boolean(fits) && !chosen) || (mustHear && !heard)} onClick={() => call("resolve", { to, payout, note: note.trim(), reinspect, ...(mustHear && heard ? { heard: true } : {}), ...(chosen ? { outcome: chosen.code } : {}) }, "Decision saved.")} className={`${btn} border-0 bg-[#02665e] text-white hover:bg-[#014e47]`}>Save decision</button>
            <button type="button" onClick={() => setMode(null)} className={outline}>Cancel</button>
          </div>
        </div>
      ) : mode === "claim" ? (
        <div className="grid gap-2 border-0 border-t border-solid border-slate-100 p-4 sm:grid-cols-[1fr_1fr]">
          <label className="block text-xs font-semibold text-slate-700">What the landlord owes the tenant
            <select value={claimKind} onChange={(e) => setClaimKind(e.target.value)} className="mt-1 h-9 w-full rounded-md border border-solid border-slate-300 bg-white px-2 text-sm font-normal">
              <option value="UNUSED_RENT">Unused prepaid months</option>
              <option value="BALANCE_RETURN">Balance to give back</option>
              <option value="OTHER">Other</option>
            </select>
          </label>
          <label className="block text-xs font-semibold text-slate-700">Amount ({item.currency})
            <input value={claimAmount} onChange={(e) => setClaimAmount(e.target.value.replace(/[^0-9.]/g, ""))} inputMode="decimal" className="mt-1 h-9 w-full rounded-md border border-solid border-slate-300 px-2.5 text-sm font-normal outline-none focus:border-[#02665e]" />
          </label>
          <label className="block text-xs font-semibold text-slate-700 sm:col-span-2">Why (both sides see this)
            <textarea value={claimReason} onChange={(e) => setClaimReason(e.target.value)} maxLength={500} className="mt-1 min-h-16 w-full resize-y rounded-md border border-solid border-slate-300 px-2.5 py-2 text-sm font-normal outline-none focus:border-[#02665e] [font-family:inherit]" />
          </label>
          <p className="m-0 text-[12px] text-slate-500 sm:col-span-2">The landlord gets 14 days to pay the tenant directly. After that their long stays pause and it is taken from their next long-stay payout.</p>
          <div className="flex gap-2 sm:col-span-2">
            <button type="button" disabled={busy || !(Number(claimAmount) > 0) || claimReason.trim().length < 10} onClick={() => call("claims", { kind: claimKind, amount: Number(claimAmount), reason: claimReason.trim() }, "Claim opened.")} className={`${btn} border-0 bg-[#02665e] text-white hover:bg-[#014e47]`}>Open claim</button>
            <button type="button" onClick={() => setMode(null)} className={outline}>Cancel</button>
          </div>
        </div>
      ) : mode === "history" ? (
        <section aria-label="Tenancy activity" className="mx-4 mb-4 overflow-hidden rounded-lg border border-solid border-slate-200 sm:mx-5">
          <h3 className="m-0 flex items-center gap-2 bg-[#f1f6f4] px-3.5 py-3 text-sm font-bold text-slate-950"><History className="size-4 text-[#02665e]" aria-hidden />Tenancy activity</h3>
          {historyError ? (
            <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-3">
              <p role="alert" className="m-0 text-sm text-rose-800">Could not load tenancy activity.</p>
              <button type="button" onClick={() => void loadHistory()} className={outline}>Retry</button>
            </div>
          ) : events === null ? (
            <p role="status" className="m-0 flex items-center gap-2 p-3.5 text-sm text-slate-700"><Loader2 className="size-4 animate-spin" aria-hidden />Loading activity</p>
          ) : events.length === 0 ? (
            <p className="m-0 p-3.5 text-sm text-slate-600">No activity recorded.</p>
          ) : (
            <div className="max-h-[min(24rem,50dvh)] overflow-auto">
              <table aria-label="Tenancy activity" className="block w-full border-collapse text-left sm:table sm:table-fixed">
                <thead className="sr-only bg-slate-50 text-xs font-semibold text-slate-600 sm:not-sr-only sm:sticky sm:top-0 sm:z-10">
                  <tr>
                    <th scope="col" className="px-3.5 py-2">Activity</th>
                    <th scope="col" className="w-36 px-3 py-2">Respondent</th>
                    <th scope="col" className="w-44 px-3 py-2">Date and time</th>
                  </tr>
                </thead>
                <tbody className="block sm:table-row-group">
                  {events.map((event, index) => {
                    const { title, actor, problem, badge } = activityDetails(event);
                    return (
                      <tr key={event.createdAt + ":" + index} className={`flex flex-wrap items-center justify-between gap-2 border-0 border-t border-solid border-slate-100 px-3 py-3 sm:table-row sm:p-0 ${problem ? "bg-red-50 text-red-800 shadow-[inset_3px_0_0_#dc2626]" : "bg-white text-slate-600"}`}>
                        <td className="w-full break-words sm:w-auto sm:px-3.5 sm:py-2.5">
                          <div className={`flex items-center gap-1.5 text-sm font-semibold ${problem ? "text-red-800" : "text-slate-900"}`}>
                            {problem && <AlertTriangle aria-hidden className="size-4 shrink-0" />}
                            <span className="first-letter:uppercase">{title}</span>
                          </div>
                          {(event.data?.reason || event.data?.note) && <p className="m-0 mt-1 text-xs leading-5">{event.data.reason || event.data.note}</p>}
                        </td>
                        <td className="sm:px-3 sm:py-2">
                          <span className={`inline-block rounded-md px-2 py-1 text-xs font-semibold capitalize ${badge}`}>{actor}</span>
                        </td>
                        <td className="sm:px-3 sm:py-2">
                          <time dateTime={event.createdAt} className="flex items-center gap-1.5 text-xs tabular-nums">
                            <CalendarDays aria-hidden className={problem ? "size-3.5 shrink-0 text-red-700" : "size-3.5 shrink-0 text-[#02665e]"} />
                            {new Date(event.createdAt).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Africa/Dar_es_Salaam" })} EAT
                          </time>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      ) : null}

      <div className="flex flex-wrap items-center gap-2 border-0 border-t border-solid border-slate-100 px-4 py-2.5">
        {payable && (item.currency === "TZS" || item.settlement?.verifiedAt) ? (
          <button type="button" disabled={busy} onClick={() => call("payout/approve", {}, "Sent to Disbursements.")} className={`${btn} border-0 bg-[#02665e] text-white hover:bg-[#014e47]`}>
            <Wallet className="h-4 w-4" />{item.payoutStatus === "APPROVED" ? "Retry disbursement" : "Approve payout"}
          </button>
        ) : null}
        {item.status === "DISPUTED" || item.status === "MOVE_IN" || item.payoutStatus === "REVIEW" ? <button type="button" onClick={() => setMode("resolve")} className={outline}>Decide</button> : null}
        {["ACTIVE", "ENDING", "ENDED", "OVERDUE", "DISPUTED"].includes(item.status) && item.moveInConfirmedBy ? <button type="button" onClick={() => setMode("claim")} className={outline}>Open claim</button> : null}
        <button type="button" onClick={openHistory} aria-expanded={mode === "history"} className={`${outline} sm:ml-auto`}><History className="size-4 text-[#02665e]" aria-hidden />{mode === "history" ? "Hide activity" : "View activity"}</button>
      </div>
      {message ? <p className={`m-0 px-4 pb-3 text-xs ${message.tone === "ok" ? "text-emerald-700" : "text-red-700"}`}>{message.text}</p> : null}
    </article>
  );
}

function Fact({ label, value, sub, phone, warn, strong }: { label: string; value: string; sub?: string | null; phone?: string | null; warn?: boolean; strong?: boolean }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-slate-600">{label}</dt>
      <dd className={`m-0 mt-0.5 break-words tabular-nums ${warn ? "text-sm font-semibold text-amber-900" : strong ? "text-base font-bold text-[#215b50]" : "text-sm font-semibold text-slate-900"}`}>{value}</dd>
      {sub && <dd className="m-0 mt-0.5 text-xs text-slate-600">{sub}</dd>}
      {phone && <dd className="m-0 mt-0.5"><a href={`tel:${phone}`} className="inline-flex items-center gap-1 break-all text-xs font-medium text-[#02665e] no-underline hover:underline"><Phone className="size-3 shrink-0" aria-hidden />{phone}</a></dd>}
    </div>
  );
}

function MoneyRow({ label, value, sub, muted, strong, brand }: { label: string; value: string; sub?: string | null; muted?: boolean; strong?: boolean; brand?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <dt className={muted ? "pl-3 text-[12px] text-slate-500" : "text-slate-600"}>
        {label}
        {sub ? <span className="block text-[11px] text-slate-400">{sub}</span> : null}
      </dt>
      <dd className={`m-0 shrink-0 text-right tabular-nums ${strong ? "text-[15px] font-bold text-[#215b50]" : brand ? "font-semibold text-[#02665e]" : muted ? "text-[12px] text-slate-500" : "font-semibold text-slate-900"}`}>{value}</dd>
    </div>
  );
}

function Check({ ok, bad, label, when, warn }: { ok: boolean; bad?: boolean; label: string; when?: string | null; warn?: string }) {
  return (
    <li className="flex items-start gap-2">
      <span className={`mt-px grid size-4 shrink-0 place-items-center rounded-full ${bad ? "bg-rose-100 text-rose-700" : ok ? "bg-emerald-100 text-emerald-700" : "border-2 border-solid border-slate-200 bg-white"}`}>
        {bad ? <X className="size-2.5" aria-hidden /> : ok ? <CheckCircle2 className="size-3" aria-hidden /> : null}
      </span>
      <span className="min-w-0">
        <span className={bad ? "font-semibold text-rose-700" : ok ? "text-slate-800" : "text-slate-400"}>{label}</span>
        {warn ? <span className="ml-1 font-semibold text-amber-800">said {warn}</span> : null}
        {when ? <span className="block text-[11px] text-slate-400">{when}</span> : null}
      </span>
    </li>
  );
}

type ClaimRow = { id: number; kind: string; amount: number; recoveredAmount: number; currency: string; status: string; reason: string; dueAt: string; escalatedAt: string | null; closedAt: string | null; tenancyRef: string; home: string | null };

/** Claims under the lease: open, being recovered, or recovered and owed to the tenant. */
function ClaimsList({ target }: { target?: string | null }) {
  const [rows, setRows] = useState<ClaimRow[] | null>(null);
  const [acting, setActing] = useState<{ id: number; outcome: string } | null>(null);
  const [note, setNote] = useState("");
  const [message, setMessage] = useState("");

  const load = useCallback(async () => {
    try {
      const response = await apiClient.get<{ items: ClaimRow[] }>("/api/admin/long-stay/claims", { params: { scope: "open", id: target } });
      setRows(response.data.items);
    } catch {
      setRows([]);
    }
  }, [target]);
  useEffect(() => { void load(); }, [load]);

  const close = async () => {
    if (!acting) return;
    setMessage("");
    try {
      await apiClient.post(`/api/admin/long-stay/claims/${acting.id}/close`, { outcome: acting.outcome, note: note.trim() });
      setActing(null);
      setNote("");
      window.dispatchEvent(new Event("nols:admin-long-stay-queue-change"));
      void load();
    } catch (requestError: any) {
      setMessage(requestError?.response?.data?.error || "Could not save.");
    }
  };

  if (rows === null) return <div className="grid min-h-32 place-items-center text-slate-400"><Loader2 className="h-5 w-5 animate-spin" /></div>;
  if (!rows.length) return (
    <div className="rounded-lg border border-solid border-slate-200 bg-white px-5 py-10 text-center">
      <Inbox className="mx-auto h-7 w-7 text-slate-300" />
      <p className="m-0 mt-2 text-sm font-semibold text-slate-700">{target ? "Claim unavailable" : "No open claims"}</p>
      {!target && <p className="m-0 mt-0.5 text-[13px] text-slate-500">Open one from a tenancy when a landlord owes the tenant money under the lease.</p>}
    </div>
  );
  const btn = "inline-flex h-8 cursor-pointer items-center justify-center rounded-md px-3 text-[13px] font-semibold [font-family:inherit]";
  return (
    <div className="overflow-hidden rounded-lg border border-solid border-slate-200 bg-white">
      {rows.map((c) => (
        <div key={c.id} className="border-0 border-t border-solid border-slate-100 px-4 py-3 first:border-t-0">
          <div className="flex flex-wrap items-start gap-3">
            <div className="min-w-0 flex-1">
              <p className="m-0 text-sm font-bold text-slate-900">{money(c.amount, c.currency)} <span className="font-normal text-slate-500">owed to the tenant, {c.home || "long stay"}</span></p>
              <p className="m-0 mt-0.5 text-xs text-slate-600">{c.reason}</p>
              <p className="m-0 mt-0.5 font-mono text-[11px] text-slate-400">{c.tenancyRef}</p>
              <p className="m-0 mt-1 text-xs">
                <span className={`rounded-md px-1.5 py-0.5 font-semibold ${c.status === "RECOVERING" ? "bg-red-50 text-red-700" : c.status === "RECOVERED" ? "bg-amber-50 text-amber-800" : "bg-sky-50 text-sky-800"}`}>
                  {c.closedAt ? `Closed ${day(c.closedAt)}` : c.status === "OPEN" ? `Due ${day(c.dueAt)}` : c.status === "RECOVERING" ? `Past due, ${money(c.recoveredAmount, c.currency)} recovered` : "Recovered: pay it to the tenant"}
                </span>
              </p>
            </div>
            {!c.closedAt && <div className="flex flex-wrap gap-2">
              {c.status === "RECOVERED" ? (
                <button type="button" onClick={() => setActing({ id: c.id, outcome: "PAID_TO_TENANT" })} className={`${btn} border-0 bg-[#02665e] text-white`}>Paid to tenant</button>
              ) : (
                <>
                  {c.recoveredAmount === 0 ? <button type="button" onClick={() => setActing({ id: c.id, outcome: "SETTLED" })} className={`${btn} border border-solid border-slate-300 bg-white text-slate-700`}>Landlord paid</button> : null}
                  <button type="button" onClick={() => setActing({ id: c.id, outcome: "WAIVED" })} className={`${btn} border border-solid border-slate-300 bg-white text-slate-700`}>Waive</button>
                </>
              )}
            </div>}
          </div>
          {acting?.id === c.id ? (
            <div className="mt-2 flex flex-wrap gap-2">
              <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Note for the record (reference, reason)" maxLength={500} className="h-8 min-w-0 flex-1 rounded-md border border-solid border-slate-300 px-2.5 text-sm outline-none focus:border-[#02665e]" />
              <button type="button" disabled={note.trim().length < 5} onClick={close} className={`${btn} border-0 bg-[#02665e] text-white disabled:opacity-50`}>Save</button>
              <button type="button" onClick={() => setActing(null)} className={`${btn} border border-solid border-slate-300 bg-white text-slate-700`}>Cancel</button>
            </div>
          ) : null}
          {acting?.id === c.id && message ? <p className="m-0 mt-1 text-xs text-red-700">{message}</p> : null}
        </div>
      ))}
    </div>
  );
}
