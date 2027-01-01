"use client";

/**
 * Long-stay program dashboard (docs/LONG_STAY_RENTALS.md). Long stays are
 * their own program, like Group Stay and No4P Agents, not a corner of
 * Owners: this page is its home. It answers, in order:
 *   1. What is waiting on an admin right now (each links to its queue).
 *   2. Where every tenancy sits in the pipeline.
 *   3. The homes and the inspections behind them.
 *   4. Money held for tenants and fees earned, per currency.
 *   5. Who moves in next.
 */
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowRight, BadgeCheck, ClipboardCheck, Clock3, FileSignature, Home, KeyRound, LogOut, MessageCircleQuestion, Users, Wallet,
} from "lucide-react";
import apiClient from "@/lib/apiClient";
import SalesCard, { Note, SalesLead, Waiting } from "@/components/admin/sales/SalesCard";
import css from "@/components/admin/sales/sales-card.module.css";
import MoneyLine from "@/components/owner-payouts/MoneyLine";
import pay from "@/components/owner-payouts/owner-payouts.module.css";

type Counts = Record<string, number>;
type Overview = {
  open: boolean;
  landlords: { on: number; paused: number };
  listings: Counts;
  tenancies: Counts;
  payouts: Counts;
  inspections: Counts;
  tenantIds: Counts;
  enquiries: Counts;
  claims: Counts;
  mismatches: number;
  /** Partners asking to switch long stay on for an owner. */
  accessRequests?: number;
  money: Array<{ currency: string; held: number; earned: number; rentUnderLease: number }>;
  moveIns: Array<{ ref: string; status: string; moveInDate: string | null; termMonths: number | null; rent: { amount: number; currency: string } | null; home: string | null; area: string; tenant: string | null }>;
};

const n = (c: Counts | undefined, ...keys: string[]) => keys.reduce((sum, k) => sum + (c?.[k] ?? 0), 0);
const money = (amount: number, currency: string) => `${currency} ${Math.round(amount).toLocaleString("en-US")}`;
const day = (iso: string | null) => (iso ? new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }) : "");
const daysUntil = (iso: string | null) => {
  if (!iso) return null;
  const today = new Date(new Date().toLocaleDateString("en-CA", { timeZone: "Africa/Dar_es_Salaam" }) + "T00:00:00Z").getTime();
  return Math.round((new Date(`${iso}T00:00:00Z`).getTime() - today) / 86_400_000);
};

type Stage = "OFFERED" | "ACCEPTED" | "AWAITING_PAYMENT" | "RESERVED" | "MOVE_IN" | "ACTIVE" | "ENDING";
/** The road every tenancy takes, and the list that shows each part of it. */
const STAGES: Array<{ key: Stage; label: string; Icon: typeof Home; view: string; strong?: boolean; tone?: "moving" | "idle" }> = [
  { key: "OFFERED", label: "Asked", Icon: MessageCircleQuestion, view: "all", tone: "moving" },
  { key: "ACCEPTED", label: "Signing", Icon: FileSignature, view: "all", tone: "moving" },
  { key: "AWAITING_PAYMENT", label: "To pay", Icon: Clock3, view: "all", tone: "moving" },
  { key: "RESERVED", label: "Paid", Icon: Wallet, view: "movein" },
  { key: "MOVE_IN", label: "Moving in", Icon: KeyRound, view: "movein" },
  { key: "ACTIVE", label: "Living there", Icon: Home, view: "all", strong: true },
  { key: "ENDING", label: "Leaving", Icon: LogOut, view: "ending", tone: "idle" },
];

export default function LongStayDashboardPage() {
  const router = useRouter();
  const [data, setData] = useState<Overview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const response = await apiClient.get<Overview>("/api/admin/long-stay/overview");
      setData(response.data);
    } catch (e: any) {
      setError(e?.response?.data?.error || "Could not load the long-stay overview.");
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const t = data?.tenancies;
  const live = n(t, "ACTIVE", "ENDING", "MOVE_IN", "RESERVED");
  const moving14 = data?.moveIns.length ?? 0;

  const queue: Array<{ label: string; hint: string; count: number; href: string; tone: "warn" | "bad" | "info" }> = data ? [
    { label: "Long stay requests", hint: "Partners asking for an owner", count: data.accessRequests ?? 0, href: "/admin/long-stay/requests", tone: "warn" },
    { label: "Tenant IDs to check", hint: "Approve before a tenant can pay", count: n(data.tenantIds, "PENDING"), href: "/admin/long-stay/tenants", tone: "warn" },
    { label: "Homes waiting for a partner", hint: "Assign a Sales Partner to inspect", count: n(data.inspections, "REQUESTED"), href: "/admin/long-stay/inspections", tone: "warn" },
    { label: "Inspection reports to review", hint: "Pass, fail or send back", count: n(data.inspections, "SUBMITTED"), href: "/admin/long-stay/inspections?view=review", tone: "warn" },
    { label: "Visits overdue", hint: "Partner missed the 5 days", count: n(data.inspections, "OVERDUE"), href: "/admin/long-stay/inspections", tone: "bad" },
    { label: "Payouts to approve", hint: "First month after move-in", count: n(data.payouts, "READY", "REVIEW"), href: "/admin/long-stay/tenancies?view=payouts", tone: "warn" },
    { label: "Disputes", hint: "Decide where the money goes", count: n(t, "DISPUTED"), href: "/admin/long-stay/tenancies?view=disputes", tone: "bad" },
    { label: "Balance mismatches", hint: "Move-in amounts disagree", count: data.mismatches, href: "/admin/long-stay/tenancies?view=all", tone: "bad" },
    { label: "Overdue stays", hint: "Past the end, no move-out", count: n(t, "OVERDUE"), href: "/admin/long-stay/tenancies?view=ending", tone: "bad" },
    { label: "Refunds owed by landlords", hint: "Claims open or recovering", count: n(data.claims, "OPEN", "RECOVERING"), href: "/admin/long-stay/tenancies?view=claims", tone: "warn" },
    { label: "Ask NoLSAF", hint: "Tenant questions and visits", count: n(data.enquiries, "OPEN"), href: "/admin/long-stay/enquiries", tone: "info" },
  ] : [];
  const waiting = queue.reduce((s, q) => s + q.count, 0);
  const due = queue.filter((q) => q.count > 0).sort((a, b) => Number(b.tone === "bad") - Number(a.tone === "bad") || b.count - a.count);
  const clear = queue.filter((q) => !q.count);
  const homes = n(data?.listings, "APPROVED"), landlords = data?.landlords.on ?? 0;

  return (
    <div id="ls-dashboard" className="w-full min-w-0 space-y-4">
      <style>{`#ls-dashboard, #ls-dashboard * { box-sizing: border-box; }`}</style>
      <SalesCard title="Long stays" says="Monthly rentals, from the first request to the day they leave." onRefresh={() => void load()} loading={loading}>
        <Note text={error} bad onClose={() => setError("")} />
        <Note text={data && !data.open ? "Long-stay bookings are closed. Landlords can prepare homes and partners can inspect them, but nobody can reserve yet." : ""} bad />
        <SalesLead label="Waiting for you" big={!data ? (error ? "Not loaded" : "Counting") : waiting ? `${waiting} to handle` : "Nothing waits"}
          says={data ? `${data.open ? "Open for bookings: " : ""}${live} ${live === 1 ? "tenancy" : "tenancies"} running, ${homes} live ${homes === 1 ? "home" : "homes"}, ${landlords} ${landlords === 1 ? "landlord" : "landlords"}${data.landlords.paused ? ` and ${data.landlords.paused} paused` : ""}.` : "One moment."}>
          <Link href="/admin/long-stay/payments" className={pay.ghost}><Wallet aria-hidden />Payments</Link>
          <Link href="/admin/long-stay/tenancies" className={pay.go}><Home aria-hidden />Tenancies</Link>
        </SalesLead>
        <MoneyLine<Stage> label="Where every tenancy stands" open={null} onOpen={(key) => router.push(`/admin/long-stay/tenancies?view=${STAGES.find((s) => s.key === key)?.view ?? "all"}`)}
          stops={STAGES.map(({ key, label, Icon, strong, tone }) => ({ key, label, Icon, strong, tone, amount: n(t, key), count: n(t, key) }))} />
        <section className={pay.part} aria-label="What needs you">
          {!data ? (error ? null : <Waiting label="Loading long stays" />) : (
            <>
              <div className={css.bar}><h2>What needs you</h2><span>{due.length ? `${due.length} of ${queue.length}` : "All clear"}</span></div>
              {due.length ? <ul className={css.queue}>{due.map((q) => <li key={q.label}><Link href={q.href} data-tone={q.tone === "bad" ? "bad" : q.tone === "info" ? "moving" : undefined}><i>{q.count}</i><span><b>{q.label}</b>{q.hint}</span><ArrowRight aria-hidden /></Link></li>)}</ul> : null}
              {clear.length ? <p className={css.clear}><span><BadgeCheck aria-hidden />Clear</span>{clear.map((q) => <Link key={q.label} href={q.href}>{q.label}</Link>)}</p> : null}
            </>
          )}
        </section>
      </SalesCard>

      {data ? (
        <>
          <div className="grid items-start gap-4 lg:grid-cols-2">
            {/* 3. Homes and inspections */}
            <section className={pay.card}>
              <header className="flex flex-wrap items-baseline justify-between gap-2 border-0 border-b border-solid border-[#dfebe7] px-5 py-3">
                <h2 className="m-0 text-sm font-semibold text-[#063f3a]">Homes and inspections</h2>
                <Link href="/admin/long-stay/inspections" className="inline-flex items-center gap-1 text-[12.5px] font-semibold text-[#02665e] no-underline hover:underline">Inspections<ArrowRight className="h-3.5 w-3.5" /></Link>
              </header>
              <div className="grid grid-cols-2 gap-px bg-slate-100">
                {[
                  { label: "Live homes", value: n(data.listings, "APPROVED"), Icon: Home },
                  { label: "Waiting approval", value: n(data.listings, "PENDING"), Icon: ClipboardCheck },
                  { label: "Drafts", value: n(data.listings, "DRAFT"), Icon: KeyRound },
                  { label: "Landlords switched on", value: data.landlords.on, Icon: Users },
                ].map((m) => (
                  <div key={m.label} className="flex items-center gap-3 bg-white px-4 py-3">
                    <m.Icon className="h-4 w-4 flex-none text-[#02665e]" />
                    <span className="min-w-0 flex-1 text-[12.5px] text-slate-500">{m.label}</span>
                    <span className="text-[16px] font-bold tabular-nums text-slate-900">{m.value}</span>
                  </div>
                ))}
              </div>
              <div className="px-4 py-3">
                <p className="m-0 mb-2 text-[11.5px] font-semibold text-slate-500">Inspections</p>
                <div className="flex h-2.5 overflow-hidden rounded-full bg-slate-100">
                  {([["PASSED", "bg-emerald-500"], ["SUBMITTED", "bg-violet-500"], ["ASSIGNED", "bg-sky-500"], ["REQUESTED", "bg-amber-400"], ["FAILED", "bg-red-500"]] as const).map(([k, cls]) => {
                    const total = n(data.inspections, "PASSED", "SUBMITTED", "ASSIGNED", "REQUESTED", "FAILED") || 1;
                    const v = n(data.inspections, k);
                    return v ? <span key={k} className={cls} style={{ width: `${(v / total) * 100}%` }} /> : null;
                  })}
                </div>
                <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[12px] text-slate-600">
                  {([["Passed", "PASSED", "bg-emerald-500"], ["To review", "SUBMITTED", "bg-violet-500"], ["Visit booked", "ASSIGNED", "bg-sky-500"], ["No partner", "REQUESTED", "bg-amber-400"], ["Failed", "FAILED", "bg-red-500"]] as const).map(([label, k, cls]) => (
                    <span key={k} className="inline-flex items-center gap-1.5"><span className={`h-2 w-2 rounded-full ${cls}`} />{label} <b className="tabular-nums text-slate-900">{n(data.inspections, k)}</b></span>
                  ))}
                </div>
              </div>
            </section>
            <div className="grid min-w-0 gap-4">
            {/* 4. Money */}
            <section className={pay.card}>
              <header className="flex flex-wrap items-baseline justify-between gap-2 border-0 border-b border-solid border-[#dfebe7] px-5 py-3">
                <h2 className="m-0 text-sm font-semibold text-[#063f3a]">Money</h2>
                <Link href="/admin/long-stay/payments" className="inline-flex items-center gap-1 text-[12.5px] font-semibold text-[#02665e] no-underline hover:underline">All payments<ArrowRight className="h-3.5 w-3.5" /></Link>
              </header>
              {data.money.length === 0 ? (
                <p className="m-0 px-4 py-6 text-center text-[13px] text-slate-500">No long-stay payments yet.</p>
              ) : (
                <table className="w-full border-collapse text-[13px]">
                  <thead>
                    <tr className="text-left text-[11.5px] text-slate-500">
                      <th className="px-4 py-2 font-semibold">Currency</th>
                      <th className="px-4 py-2 text-right font-semibold" title="Paid by tenants, payout not yet released">Held now</th>
                      <th className="px-4 py-2 text-right font-semibold" title="Tenant fees and landlord commission on moved-in tenancies">Fees earned</th>
                      <th className="px-4 py-2 text-right font-semibold" title="Monthly rent times term on paid tenancies">Rent under lease</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.money.map((m) => (
                      <tr key={m.currency} className="border-0 border-t border-solid border-slate-100">
                        <td className="px-4 py-2.5 font-semibold text-slate-800">{m.currency}</td>
                        <td className="px-4 py-2.5 text-right tabular-nums text-amber-700">{money(m.held, m.currency)}</td>
                        <td className="px-4 py-2.5 text-right font-bold tabular-nums text-[#02665e]">{money(m.earned, m.currency)}</td>
                        <td className="px-4 py-2.5 text-right tabular-nums text-slate-600">{money(m.rentUnderLease, m.currency)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>

            {/* 5. Next move-ins */}
            <section className={pay.card}>
              <header className="flex flex-wrap items-baseline justify-between gap-2 border-0 border-b border-solid border-[#dfebe7] px-5 py-3">
                <h2 className="m-0 text-sm font-semibold text-[#063f3a]">Moving in, next 14 days</h2>
                <span className="text-[12.5px] text-slate-500">{moving14} {moving14 === 1 ? "tenancy" : "tenancies"}</span>
              </header>
              {data.moveIns.length === 0 ? (
                <p className="m-0 px-4 py-6 text-center text-[13px] text-slate-500">No move-ins in the next two weeks.</p>
              ) : (
                <ul className="m-0 list-none p-0">
                  {data.moveIns.map((m) => {
                    const d = daysUntil(m.moveInDate);
                    return (
                      <li key={m.ref} className="border-0 border-t border-solid border-slate-100 first:border-t-0">
                        <Link href={`/admin/long-stay/tenancies?ref=${encodeURIComponent(m.ref)}`} className="flex items-center gap-3 px-4 py-2.5 no-underline hover:bg-slate-50">
                          <span className={`grid h-10 w-12 flex-none place-items-center rounded-md text-center leading-tight ${d !== null && d <= 0 ? "bg-[#02665e] text-white" : "bg-slate-100 text-slate-700"}`}>
                            <span className="text-[10.5px] font-semibold">{d === null ? "" : d < 0 ? `${-d}d ago` : d === 0 ? "Today" : `in ${d}d`}</span>
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-[13.5px] font-semibold text-slate-900">{m.home || "Long-stay home"}</span>
                            <span className="block truncate text-[12px] text-slate-500">{m.tenant || "Tenant"} · {day(m.moveInDate)}{m.termMonths ? ` · ${m.termMonths} months` : ""}{m.area ? ` · ${m.area}` : ""}</span>
                          </span>
                          {m.rent ? <span className="flex-none text-right text-[12.5px] font-semibold tabular-nums text-slate-700">{money(m.rent.amount, m.rent.currency)}<span className="block text-[10.5px] font-normal text-slate-400">a month</span></span> : null}
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
            </div>
          </div>
        </>
      ) : null}
    </div>
  );
}
