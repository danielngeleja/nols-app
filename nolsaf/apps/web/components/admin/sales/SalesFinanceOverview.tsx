"use client";

/**
 * Sales finance overview: what NoLSAF owes its partners (and where that money
 * sits), six months of earned / reversed / paid, partners who owe NoLSAF after
 * a clawback, payouts that disagree with AzamPay, and the monthly statement.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { motion, useReducedMotion } from "framer-motion";
import { AlertTriangle, CheckCircle2, Download, Loader2, ShieldCheck, TrendingDown } from "lucide-react";
import apiClient from "@/lib/apiClient";

type Bucket = { amount: number; count: number; waitingTooLong?: number; stuck?: number };
type Overview = {
  currency: string;
  total: number;
  owed: { validating: Bucket; heldForReview: Bucket; eligible: Bucket; available: Bucket; inReview: Bucket; approvedUnpaid: Bucket };
  trend: Array<{ month: string; earned: number; reversed: number; paid: number; withholdingTax: number; revenue: number; sharePercent: number | null }>;
  owing: Array<{ agentCode: string | null; name: string; owes: number }>;
  reconciliation: { checked: number; issues: Array<{ referenceNumber: string; kind: string; detail: string }> };
};
type StatementRow = { agentCode: string; name: string; earned: number; reversed: number; adjustments: number; paidGross: number; deductions: number; withholdingTax: number; paidNet: number };
type Statement = { month: string; rows: StatementRow[]; totals: Omit<StatementRow, "agentCode" | "name"> };

/** Where a bucket's money is worked on: a tab and a status filter. */
export type FinanceJump = { tab: "commissions" | "payouts"; status: string };

const tzs = (value: number) => `TZS ${Math.round(Number(value || 0)).toLocaleString("en-US")}`;
const short = (value: number) => {
  const abs = Math.abs(value);
  if (abs >= 1e9) return `${(value / 1e9).toFixed(abs >= 1e10 ? 0 : 1)}B`;
  if (abs >= 1e6) return `${(value / 1e6).toFixed(abs >= 1e7 ? 0 : 1)}M`;
  if (abs >= 1e3) return `${Math.round(value / 1e3)}k`;
  return String(Math.round(value));
};
const monthLabel = (key: string, long = false) => {
  const [y, m] = key.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, 15)).toLocaleDateString("en-GB", { month: long ? "long" : "short", year: long ? "numeric" : undefined, timeZone: "UTC" });
};
function recentMonths(count: number) {
  const out: string[] = [];
  const eat = new Date(Date.now() + 3 * 3600_000);
  for (let i = 0; i < count; i += 1) {
    const d = new Date(Date.UTC(eat.getUTCFullYear(), eat.getUTCMonth() - i, 15));
    out.push(`${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`);
  }
  return out;
}

const KIND_LABEL: Record<string, string> = {
  PAID_WITHOUT_TRANSFER: "Paid, no transfer",
  TRANSFER_NOT_RECORDED: "Transfer not recorded",
  NO_TRANSFER: "Not sent",
  AMOUNT_MISMATCH: "Amount differs",
  DUPLICATE: "Duplicate transfer",
};

export default function SalesFinanceOverview({ onJump, refreshKey }: { onJump: (jump: FinanceJump) => void; refreshKey: number }) {
  const still = Boolean(useReducedMotion());
  const [data, setData] = useState<Overview | null>(null);
  const [error, setError] = useState("");
  const months = useMemo(() => recentMonths(12), []);
  const [month, setMonth] = useState(months[0]);
  const [statement, setStatement] = useState<Statement | null>(null);
  const [statementBusy, setStatementBusy] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [exportNote, setExportNote] = useState("");

  useEffect(() => {
    let alive = true;
    setError("");
    apiClient.get("/api/admin/sales/finance/overview")
      .then(({ data: body }) => { if (alive) setData(body); })
      .catch((cause: any) => { if (alive) setError(cause?.response?.data?.error || "Could not load the finance overview."); });
    return () => { alive = false; };
  }, [refreshKey]);

  useEffect(() => {
    let alive = true;
    setStatementBusy(true);
    apiClient.get("/api/admin/sales/finance/statement", { params: { month } })
      .then(({ data: body }) => { if (alive) setStatement(body); })
      .catch(() => { if (alive) setStatement(null); })
      .finally(() => { if (alive) setStatementBusy(false); });
    return () => { alive = false; };
  }, [month, refreshKey]);

  const exportCsv = useCallback(async () => {
    setExporting(true);
    setExportNote("");
    try {
      const response = await apiClient.get("/api/admin/sales/finance/statement", { params: { month, format: "csv" }, responseType: "blob" });
      const url = URL.createObjectURL(response.data as Blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `nolsaf-sales-statement-${month}.csv`;
      link.click();
      URL.revokeObjectURL(url);
      setExportNote("Downloaded. The export is recorded in the audit log.");
    } catch (cause: any) {
      let message = "Could not export the statement.";
      try {
        const body = JSON.parse(await (cause?.response?.data as Blob).text());
        message = body?.require2fa ? "Finance OTP verification is required. Complete it, then export again." : body?.error || message;
      } catch { /* keep the default */ }
      setExportNote(message);
    } finally {
      setExporting(false);
    }
  }, [month]);

  if (error) {
    return <div role="alert" className="flex items-center gap-2 rounded-xl border border-solid border-rose-200 bg-rose-50/60 px-4 py-3 text-sm text-rose-800"><AlertTriangle className="h-4 w-4" /> {error}</div>;
  }
  if (!data) {
    return <div className="flex items-center justify-center gap-2 rounded-2xl border border-solid border-neutral-200 bg-white py-16 text-sm text-neutral-500"><Loader2 className="h-4 w-4 animate-spin" /> Loading the finance overview</div>;
  }

  const o = data.owed;
  const segments = [
    { key: "validating", label: "Validating", hint: "Stay or service not finished", bucket: o.validating, color: "bg-sky-400", jump: { tab: "commissions", status: "VALIDATING" } },
    { key: "eligible", label: "Needs approval", hint: o.eligible.waitingTooLong ? `${o.eligible.waitingTooLong} waiting over 3 days` : "Ready for your decision", bucket: o.eligible, color: "bg-amber-400", jump: { tab: "commissions", status: "ELIGIBLE" }, warn: Boolean(o.eligible.waitingTooLong) },
    { key: "available", label: "Withdrawable", hint: "Partners can request it", bucket: { ...o.available, amount: Math.max(0, o.available.amount) }, color: "bg-emerald-400", jump: { tab: "commissions", status: "AVAILABLE" } },
    { key: "inReview", label: "Payouts in review", hint: "Requested, not decided", bucket: o.inReview, color: "bg-violet-400", jump: { tab: "payouts", status: "UNDER_REVIEW" } },
    { key: "approvedUnpaid", label: "Approved, not sent", hint: o.approvedUnpaid.stuck ? `${o.approvedUnpaid.stuck} stuck over 2 days` : "On the way through AzamPay", bucket: o.approvedUnpaid, color: "bg-teal-500", jump: { tab: "payouts", status: "APPROVED" }, warn: Boolean(o.approvedUnpaid.stuck) },
  ] as const;
  const peak = Math.max(1, ...data.trend.map((t) => Math.max(t.earned, t.paid)));
  const thisMonth = data.trend[data.trend.length - 1];
  const issues = data.reconciliation.issues;
  const bar = (delay: number) => (still ? { duration: 0 } : { duration: 0.6, delay, ease: [0.2, 0.8, 0.2, 1] as const });

  return (
    <div className="space-y-5">
      {/* What we owe */}
      <section className="rounded-2xl border border-solid border-neutral-200 bg-white p-4 sm:p-5">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="m-0 text-xs font-semibold text-neutral-500">NoLSAF owes its sales partners</p>
            <p className="m-0 mt-0.5 text-3xl font-bold tabular-nums tracking-tight text-neutral-900">{tzs(data.total)}</p>
            <p className="m-0 mt-0.5 text-xs text-neutral-500">Earned and not yet paid, from validating to sent. Held referrals are not included.</p>
          </div>
          {o.heldForReview.count ? (
            <Link href="/admin/sales/distribution" className="inline-flex items-center gap-1.5 rounded-lg border border-solid border-amber-200 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-800 no-underline hover:no-underline">
              {tzs(o.heldForReview.amount)} held above the referral cap ({o.heldForReview.count}), review
            </Link>
          ) : null}
        </div>

        <div className="mt-4 flex h-3 w-full overflow-hidden rounded-full bg-neutral-100" aria-hidden>
          {segments.map((s, i) => (
            <motion.span key={s.key} className={`h-full ${s.color}`} initial={{ width: still ? `${data.total ? (s.bucket.amount / data.total) * 100 : 0}%` : "0%" }} animate={{ width: `${data.total ? (s.bucket.amount / data.total) * 100 : 0}%` }} transition={bar(0.1 + i * 0.08)} />
          ))}
        </div>

        <div className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
          {segments.map((s) => (
            <button
              key={s.key}
              type="button"
              onClick={() => onJump(s.jump as FinanceJump)}
              className={`group min-w-0 rounded-xl border border-solid p-3 text-left transition-colors [font-family:inherit] ${"warn" in s && s.warn ? "border-amber-200 bg-amber-50/50 hover:border-amber-300" : "border-neutral-200 bg-white hover:border-neutral-300 hover:bg-neutral-50"}`}
            >
              <span className="flex items-center gap-1.5 text-xs font-semibold text-neutral-700"><span className={`h-2 w-2 rounded-full ${s.color}`} /> {s.label}</span>
              <span className="mt-1 block text-base font-bold tabular-nums text-neutral-900">{tzs(s.bucket.amount)}</span>
              <span className={`mt-0.5 block truncate text-[11px] ${"warn" in s && s.warn ? "font-semibold text-amber-800" : "text-neutral-500"}`}>{s.bucket.count} · {s.hint}</span>
            </button>
          ))}
        </div>
      </section>

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        {/* Six months */}
        <section className="rounded-2xl border border-solid border-neutral-200 bg-white p-4 sm:p-5">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="m-0 text-sm font-bold text-neutral-900">Last 6 months</h2>
            <p className="m-0 text-xs text-neutral-500">
              {thisMonth?.sharePercent != null ? <>This month partners earned <span className="font-semibold text-neutral-800">{thisMonth.sharePercent}%</span> of the revenue behind their earnings</> : "No revenue-based earnings this month yet"}
            </p>
          </div>
          <div className="mt-4 grid h-40 grid-cols-6 items-end gap-3">
            {data.trend.map((t, i) => (
              <div key={t.month} className="flex h-full min-w-0 flex-col justify-end">
                <div className="flex h-full items-end justify-center gap-1" title={`${monthLabel(t.month, true)}: earned ${tzs(t.earned)}, paid ${tzs(t.paid)}, reversed ${tzs(t.reversed)}`}>
                  <motion.span className="w-1/3 max-w-5 rounded-t bg-emerald-500" initial={{ height: still ? `${(t.earned / peak) * 100}%` : "0%" }} animate={{ height: `${(t.earned / peak) * 100}%` }} transition={bar(0.05 * i)} />
                  <motion.span className="w-1/3 max-w-5 rounded-t bg-neutral-800" initial={{ height: still ? `${(t.paid / peak) * 100}%` : "0%" }} animate={{ height: `${(t.paid / peak) * 100}%` }} transition={bar(0.05 * i + 0.1)} />
                </div>
                <span className="mt-1.5 text-center text-[11px] text-neutral-500">{monthLabel(t.month)}</span>
                <span className="text-center text-[11px] font-semibold tabular-nums text-neutral-800">{short(t.earned)}</span>
                {t.reversed > 0 ? <span className="text-center text-[11px] tabular-nums text-rose-600">-{short(t.reversed)}</span> : <span className="text-[11px]">&nbsp;</span>}
              </div>
            ))}
          </div>
          <p className="m-0 mt-3 flex flex-wrap gap-4 text-[11px] text-neutral-500">
            <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-sm bg-emerald-500" /> Earned</span>
            <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-sm bg-neutral-800" /> Paid out (net)</span>
            <span className="inline-flex items-center gap-1.5 text-rose-600"><TrendingDown className="h-3 w-3" /> Reversed</span>
          </p>
        </section>

        {/* Checks */}
        <section className="space-y-5">
          <div className="rounded-2xl border border-solid border-neutral-200 bg-white p-4 sm:p-5">
            <div className="flex items-center justify-between gap-2">
              <h2 className="m-0 text-sm font-bold text-neutral-900">Payouts against AzamPay</h2>
              <span className="text-[11px] text-neutral-500">{data.reconciliation.checked} checked, 90 days</span>
            </div>
            {issues.length === 0 ? (
              <p className="m-0 mt-3 flex items-center gap-2 text-sm text-emerald-800"><ShieldCheck className="h-4 w-4 text-emerald-600" /> Every payout agrees with its transfer.</p>
            ) : (
              <ul className="m-0 mt-3 list-none space-y-2 p-0">
                {issues.slice(0, 6).map((i) => (
                  <li key={`${i.referenceNumber}-${i.kind}`} className="rounded-lg border border-solid border-rose-200 bg-rose-50/50 px-3 py-2">
                    <p className="m-0 flex items-center justify-between gap-2 text-xs"><span className="font-mono font-semibold text-neutral-900">{i.referenceNumber}</span><span className="font-semibold text-rose-700">{KIND_LABEL[i.kind] || i.kind}</span></p>
                    <p className="m-0 mt-0.5 text-[11px] text-rose-900">{i.detail}</p>
                  </li>
                ))}
                {issues.length > 6 ? <li className="text-[11px] text-neutral-500">{issues.length - 6} more</li> : null}
              </ul>
            )}
          </div>

          <div className="rounded-2xl border border-solid border-neutral-200 bg-white p-4 sm:p-5">
            <h2 className="m-0 text-sm font-bold text-neutral-900">Partners who owe NoLSAF</h2>
            {data.owing.length === 0 ? (
              <p className="m-0 mt-3 flex items-center gap-2 text-sm text-neutral-600"><CheckCircle2 className="h-4 w-4 text-emerald-600" /> No partner balance is below zero.</p>
            ) : (
              <ul className="m-0 mt-2 list-none p-0">
                {data.owing.slice(0, 6).map((p) => (
                  <li key={p.agentCode || p.name} className="flex items-center justify-between gap-3 border-0 border-t border-solid border-neutral-100 py-2 text-sm first:border-t-0">
                    <span className="min-w-0 truncate text-neutral-800">{p.name} <span className="font-mono text-xs text-neutral-400">{p.agentCode}</span></span>
                    <span className="font-semibold tabular-nums text-rose-600">{tzs(p.owes)}</span>
                  </li>
                ))}
              </ul>
            )}
            <p className="m-0 mt-2 text-[11px] text-neutral-500">Recovered automatically from their next earnings, after a paid earning was reversed.</p>
          </div>
        </section>
      </div>

      {/* Statement */}
      <section className="rounded-2xl border border-solid border-neutral-200 bg-white">
        <div className="flex flex-wrap items-center gap-3 px-4 py-3 sm:px-5">
          <div className="min-w-0">
            <h2 className="m-0 text-sm font-bold text-neutral-900">Monthly statement</h2>
            <p className="m-0 text-xs text-neutral-500">Per partner, in TZS, by EAT month. Withholding tax totals are ready for filing.</p>
          </div>
          <div className="ml-auto flex items-center gap-2">
            <select value={month} onChange={(e) => setMonth(e.target.value)} aria-label="Statement month" className="h-9 rounded-lg border border-solid border-neutral-200 bg-white px-2.5 text-sm text-neutral-800 [font-family:inherit]">
              {months.map((m) => <option key={m} value={m}>{monthLabel(m, true)}</option>)}
            </select>
            <button type="button" onClick={() => void exportCsv()} disabled={exporting || !statement?.rows.length} className="inline-flex h-9 items-center gap-1.5 rounded-lg border-0 bg-[#0b2420] px-3 text-xs font-semibold text-white transition-colors hover:bg-[#12342f] disabled:opacity-45 [font-family:inherit]">
              {exporting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />} Export CSV
            </button>
          </div>
        </div>
        {exportNote ? <p className="m-0 border-0 border-t border-solid border-neutral-100 px-4 py-2 text-xs text-neutral-600 sm:px-5">{exportNote}</p> : null}
        <div className="overflow-x-auto border-0 border-t border-solid border-neutral-100">
          <table className="w-full min-w-[760px] border-collapse text-sm">
            <thead>
              <tr className="text-[11px] text-neutral-500">
                {["Partner", "Earned", "Reversed", "Adjustments", "Paid gross", "Deductions", "Withholding tax", "Paid net"].map((h, i) => (
                  <th key={h} className={`px-3 py-2 font-semibold ${i === 0 ? "pl-4 text-left sm:pl-5" : "text-right"} ${i === 7 ? "pr-4 sm:pr-5" : ""}`}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody className={statementBusy ? "opacity-60" : ""}>
              {!statement || statement.rows.length === 0 ? (
                <tr><td colSpan={8} className="px-4 py-8 text-center text-sm text-neutral-500">{statementBusy ? "Loading" : `No partner money moved in ${monthLabel(month, true)}.`}</td></tr>
              ) : (
                <>
                  {statement.rows.map((r) => (
                    <tr key={r.agentCode} className="border-0 border-t border-solid border-neutral-100 tabular-nums">
                      <td className="py-2 pl-4 pr-3 sm:pl-5"><span className="text-neutral-900">{r.name}</span> <span className="font-mono text-xs text-neutral-400">{r.agentCode}</span></td>
                      <td className="px-3 text-right text-neutral-800">{r.earned.toLocaleString("en-US")}</td>
                      <td className={`px-3 text-right ${r.reversed ? "text-rose-600" : "text-neutral-400"}`}>{r.reversed ? `-${r.reversed.toLocaleString("en-US")}` : "0"}</td>
                      <td className={`px-3 text-right ${r.adjustments < 0 ? "text-rose-600" : "text-neutral-800"}`}>{r.adjustments.toLocaleString("en-US")}</td>
                      <td className="px-3 text-right text-neutral-800">{r.paidGross.toLocaleString("en-US")}</td>
                      <td className="px-3 text-right text-neutral-800">{r.deductions.toLocaleString("en-US")}</td>
                      <td className="px-3 text-right text-neutral-800">{r.withholdingTax.toLocaleString("en-US")}</td>
                      <td className="py-2 pl-3 pr-4 text-right font-semibold text-neutral-900 sm:pr-5">{r.paidNet.toLocaleString("en-US")}</td>
                    </tr>
                  ))}
                  <tr className="border-0 border-t border-solid border-neutral-300 bg-neutral-50 font-semibold tabular-nums">
                    <td className="py-2 pl-4 pr-3 sm:pl-5">Total</td>
                    {(["earned", "reversed", "adjustments", "paidGross", "deductions", "withholdingTax", "paidNet"] as const).map((k, i) => (
                      <td key={k} className={`px-3 text-right ${i === 6 ? "pr-4 sm:pr-5" : ""}`}>{statement.totals[k].toLocaleString("en-US")}</td>
                    ))}
                  </tr>
                </>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
