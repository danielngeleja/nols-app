"use client";

import { useMemo, useState, type CSSProperties } from "react";
import Link from "next/link";
import { Building2, Check, FileText, Minus, Search } from "lucide-react";
import PageProblem from "@/components/ui/PageProblem";
import { brief, easyName, monthName, plural } from "@/components/owner/lineDays";
import find from "@/components/owner/owner-bookings.module.css";
import line from "@/components/owner/check-out.module.css";
import { eatMonth, paidMonths, payoutDays } from "@/components/owner-payouts/figures";
import { Filters, More, Wait } from "@/components/owner-payouts/parts";
import { STAGES, formatTzs, stayDates, useOwnerClaims, useOwnerPayouts, type PayoutStage } from "@/components/owner-payouts/shared";
import css from "@/components/owner-payouts/owner-payouts.module.css";

/**
 * Finished payouts only: paid, settled against a refund, or cancelled.
 * Withdrawn stays and invoice claims are listed together because both are
 * finished money; an invoice claim shows its number. They hang on one line of
 * days, so a day with many payouts says its date and its total once.
 */
type Row = {
  key: string;
  stage: PayoutStage;
  title: string;
  detail: string;
  amount: number;
  date: string;
  href: string | null;
  document: string;
};

const FINISHED: PayoutStage[] = ["PAID", "SETTLED", "CANCELLED"];
const dayName = (day: string) => new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${day}T00:00:00Z`)).replace(",", "");
const NAMES = { all: "All", PAID: "Paid", SETTLED: "Settled", CANCELLED: "Cancelled" } as const;
type Filter = keyof typeof NAMES;

export default function PayoutsHistoryPage() {
  const flow = useOwnerPayouts();
  const old = useOwnerClaims("PAID,REJECTED");
  const [filter, setFilter] = useState<Filter>("all");
  const [month, setMonth] = useState("");
  const [home, setHome] = useState("");
  const [typed, setTyped] = useState("");
  const [shown, setShown] = useState(20);

  const rows = useMemo<Row[]>(() => [
    ...flow.payouts.filter((p) => FINISHED.includes(p.stage)).map((p): Row => ({
      key: `n-${p.bookingReference}`,
      stage: p.stage,
      title: easyName(p.propertyTitle || "Your property"),
      detail: `${p.guestName ? `${easyName(p.guestName)}, ` : ""}${stayDates(p.checkIn, p.checkOut)}`,
      amount: (p.stage === "PAID" && Number(p.paidAmount)) || Number(p.amount) || 0,
      date: p.paidAt ?? p.releasedAt ?? p.releaseAt,
      href: p.stage === "CANCELLED" ? null : `/owner/invoices/${encodeURIComponent(p.invoiceReference)}`,
      document: "Statement",
    })),
    ...old.claims.map((claim): Row => {
      const paid = String(claim.status).toUpperCase() === "PAID";
      return {
        key: `o-${claim.invoiceNumber}`,
        stage: paid ? "PAID" : "CANCELLED",
        title: easyName(claim.booking?.property?.title || "Your property"),
        detail: claim.invoiceNumber,
        amount: Number(claim.netPayable) || 0,
        date: claim.paidAt ?? claim.issuedAt,
        href: paid ? `/owner/revenue/receipts/${encodeURIComponent(claim.invoiceReference ?? String(claim.id))}` : null,
        document: "Receipt",
      };
    }),
  ].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()), [flow.payouts, old.claims]);

  if (flow.loading || old.loading) return <Wait />;
  // Never show a half list as if it were the whole history.
  if (flow.error || old.error) {
    return <PageProblem what="page" title="Your history did not open" kind="offline" onRetry={() => Promise.all([flow.reload(), old.reload()])} />;
  }

  const months = paidMonths(rows);
  const homes = [...new Set(rows.map((r) => r.title))].sort((a, b) => a.localeCompare(b));
  const words = typed.trim().toLowerCase();
  const near = rows.filter((r) => (!month || eatMonth(r.date) === month) && (!home || r.title === home)
    && (!words || `${r.title} ${r.detail}`.toLowerCase().includes(words)));
  const visible = filter === "all" ? near : near.filter((r) => r.stage === filter);
  const paid = visible.filter((r) => r.stage === "PAID");
  // Totals come from the whole day, even when only part of it is on screen yet.
  const totals = new Map(payoutDays(visible).map((d) => [d.day, d]));
  const days = payoutDays(visible.slice(0, shown));
  const states = FINISHED.filter((stage) => rows.some((r) => r.stage === stage)) as Filter[];
  const narrowed = Boolean(month || home || words || filter !== "all");
  const clear = () => { setMonth(""); setHome(""); setTyped(""); setFilter("all"); setShown(20); };

  if (rows.length === 0) return <p className={css.none}>Your finished payouts will be listed here.</p>;

  return (
    <section>
      {months.length > 1 && (
        <div className={line.months} style={{ "--n": months.length, borderTop: 0 } as CSSProperties} role="group" aria-label="Paid to you by month, in TZS">
          {months.map((m) => (
            <button key={m.month} type="button" data-some aria-pressed={month === m.month} aria-label={`${monthName(m.month, true)}, ${plural(m.count, "payout", "payouts")}, ${formatTzs(m.amount)}`}
              onClick={() => { setMonth((old) => (old === m.month ? "" : m.month)); setShown(20); }}>
              <strong>{brief(m.amount)}</strong><i /><b>{monthName(m.month)}</b><span>{m.month.slice(0, 4)}</span>
            </button>
          ))}
        </div>
      )}
      {rows.length > 5 && (
        <div className={find.find} role="search" style={{ paddingTop: 14 }}>
          <label className={find.box}>
            <Search aria-hidden />
            <input type="search" value={typed} maxLength={80} onChange={(e) => { setTyped(e.target.value); setShown(20); }} aria-label="Search finished payouts" placeholder="Home, guest or claim number" />
          </label>
          {homes.length > 1 && (
            <label className={`${find.box} ${find.homes}`}>
              <Building2 aria-hidden />
              <select value={home} aria-label="Home" onChange={(e) => { setHome(e.target.value); setShown(20); }}>
                <option value="">All homes</option>
                {homes.map((title) => <option key={title} value={title}>{title}</option>)}
              </select>
            </label>
          )}
        </div>
      )}
      <div className={css.partTop}>
        {states.length > 1 ? (
          <Filters
            items={(["all", ...states] as Filter[]).map((key) => ({ key, label: NAMES[key], count: key === "all" ? near.length : near.filter((r) => r.stage === key).length }))}
            on={filter} onPick={(key) => { setFilter(key); setShown(20); }} />
        ) : <span>{plural(visible.length, "payout", "payouts")}</span>}
        <span><b>{formatTzs(paid.reduce((t, r) => t + r.amount, 0))}</b> paid to you{month ? ` in ${monthName(month, true)}` : ""}</span>
      </div>
      {visible.length === 0 ? (
        <p className={css.none}>No finished payout here. {narrowed && <button type="button" className={line.bare} onClick={clear}>Show all</button>}</p>
      ) : (
        <ol className={css.days}>
          {days.map((d) => {
            const whole = totals.get(d.day) ?? d;
            return (
              <li key={d.day} data-paid={whole.count > 0 || undefined}>
                <header>
                  <i aria-hidden>{whole.count ? <Check /> : <Minus />}</i>
                  <h2><time dateTime={d.day}>{dayName(d.day)}</time></h2>
                  {whole.count > 0 && <p>{whole.count > 1 ? <>{whole.count} payouts, <b>{formatTzs(whole.paid)}</b></> : "Paid"}</p>}
                </header>
                <ul>
                  {d.rows.map((r) => (
                    <li key={r.key} data-off={r.stage !== "PAID" || undefined}>
                      <div className={css.what}><b>{r.title}</b><span>{r.detail}</span></div>
                      <u aria-hidden />
                      <p><strong>{formatTzs(r.amount)}</strong>{r.stage !== "PAID" && <span>{STAGES[r.stage].label}</span>}</p>
                      {r.href ? <Link href={r.href} aria-label={`${r.document}, ${r.title}, ${r.detail}`}><FileText aria-hidden /> {r.document}</Link> : <span />}
                    </li>
                  ))}
                </ul>
              </li>
            );
          })}
        </ol>
      )}
      <More shown={shown} total={visible.length} onMore={() => setShown((n) => n + 20)} />
    </section>
  );
}
