"use client";

/**
 * Long-stay payments (docs/LONG_STAY_RENTALS.md sections 4 and 5). One
 * ledger for every booking payment: what the tenant owed and paid, when and
 * how, how NoLSAF split it, the balance paid to the landlord at move-in,
 * what remains under the lease, and a risk check with its reasons. Opening a
 * row shows the card attempts and money events behind it. Read-only: the
 * actions (approve payout, refunds, decisions) stay on Tenancies.
 */
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle, ArrowDown, ArrowUp, ArrowUpDown, ArrowUpRight, CheckCircle2, Clock3, CreditCard, HandCoins, Landmark, Loader2,
  ShieldAlert, Undo2, Wallet, X,
} from "lucide-react";
import apiClient from "@/lib/apiClient";
import SalesCard, { Dot, Find, Note, SalesLead, Waiting } from "@/components/admin/sales/SalesCard";
import css from "@/components/admin/sales/sales-card.module.css";
import MoneyLine from "@/components/owner-payouts/MoneyLine";
import pay from "@/components/owner-payouts/owner-payouts.module.css";

type View = "all" | "awaiting" | "held" | "release" | "released" | "refunds" | "risk";
type Flag = { code: string; level: "HIGH" | "MEDIUM"; text: string };
type Row = {
  ref: string;
  status: string;
  stage: "AWAITING" | "OVERDUE" | "HELD" | "TO_RELEASE" | "RELEASED" | "REFUND_DUE" | "REFUNDED" | "LAPSED";
  payoutStatus: string;
  currency: string;
  home: string | null;
  area: string;
  tenant: { name: string | null; phone: string | null };
  landlord: { name: string | null; phone: string | null };
  term: { months: number; prepaidMonths: number; moveIn: string | null; end: string | null; monthlyRent: number };
  booking: { expected: number | null; paid: number | null; paidAt: string | null; dueAt: string | null; method: string | null; gateway: string | null; reference: string | null; firstMonth: number; tenantFee: number };
  split: { tenantFee: number; landlordCommission: number; cardFee: number; cardFeePercent: number; landlordPayout: number; payoutDeduction: number; payoutReleasedAt: string | null; nolsafKeeps: number; refund: { amount: number; done: boolean } | null };
  balance: { expected: number; state: "NOT_DUE" | "AWAITING" | "CONFIRMED" | "ONE_SIDE" | "MISMATCH" | "NONE"; landlord: { amount: number | null; method: string | null; at: string | null } | null; tenant: { amount: number | null; method: string | null; at: string | null } | null };
  remaining: { months: number; amount: number; firstDueOn: string | null; paidTo: string | null };
  totals: { leaseRent: number; collectedByNolsaf: number; paidToLandlordAtMoveIn: number };
  risk: { level: "HIGH" | "MEDIUM" | "LOW"; score: number; flags: Flag[] };
};
type Totals = { currency: string; collected: number; held: number; toRelease: number; releasedToLandlords: number; refundsDue: number; nolsafKeeps: number; cardFees: number; balancesConfirmed: number; remainingUnderLeases: number; awaiting: number; collectedByStage?: { held: number; toRelease: number; settled: number; refund: number } };
type Data = { counts: Record<View, number>; totals: Totals[]; items: Row[] };

const VIEW_NAME: Record<View, string> = { all: "Every payment", awaiting: "Waiting for tenants", held: "Held until move-in", release: "Ready to release", released: "Paid to landlords", refunds: "Refunds", risk: "At risk" };
const STAGE: Record<Row["stage"], { label: string; dot?: "good" | "held" | "bad" | "moving" }> = {
  AWAITING: { label: "Awaiting payment", dot: "moving" }, OVERDUE: { label: "Payment late", dot: "bad" }, HELD: { label: "Held by NoLSAF" }, TO_RELEASE: { label: "To release", dot: "held" },
  RELEASED: { label: "Paid out", dot: "good" }, REFUND_DUE: { label: "Refund owed", dot: "bad" }, REFUNDED: { label: "Refunded" }, LAPSED: { label: "Lapsed" },
};
const BALANCE: Record<Row["balance"]["state"], { label: string; cls: string }> = {
  NOT_DUE: { label: "Due at move-in", cls: "text-slate-500" },
  AWAITING: { label: "Waiting for confirmations", cls: "text-amber-700" },
  ONE_SIDE: { label: "One side confirmed", cls: "text-amber-700" },
  CONFIRMED: { label: "Confirmed by both", cls: "text-emerald-700" },
  MISMATCH: { label: "Amounts disagree", cls: "font-semibold text-rose-700" },
  NONE: { label: "No balance", cls: "text-slate-400" },
};
const EVENT_LABEL: Record<string, string> = {
  RESERVED: "Card payment received, home reserved",
  PAYMENT_AFTER_CLOSE: "Payment arrived after the lease closed",
  PAYMENT_TWICE: "The same first month was paid twice",
  ACTIVE: "Move-in confirmed",
  PAYOUT_PAID: "Payout sent to the landlord",
  PAYOUT_RECORDED: "Bank payout recorded",
  CANCELLED: "Cancelled",
  RESOLVED: "Admin decision",
  CLAIM_OPENED: "Claim opened",
};

const money = (v: number | null | undefined, c: string) => (v == null ? "-" : `${c} ${Number(v).toLocaleString("en-US", { maximumFractionDigits: c === "TZS" ? 0 : 2 })}`);
const when = (iso: string | null | undefined) => (iso ? `${new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Africa/Dar_es_Salaam" })} EAT` : "-");
const day = (iso: string | null | undefined) => (iso ? new Date(`${iso.slice(0, 10)}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }) : "-");
const soften = (s: string | null | undefined) => {
  const v = String(s || "").trim();
  return v && v === v.toUpperCase() ? v.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase()).replace(/\bNolsaf\b/g, "NoLSAF") : v;
};
const methodLabel = (m: string | null | undefined) => (m === "BANK" ? "Bank transfer" : m === "MOBILE_MONEY" || m === "MOBILE" ? "Mobile money" : m || "-");

export default function LongStayPaymentsPage() {
  const [view, setView] = useState<View>("all");
  const [q, setQ] = useState("");
  const [query, setQuery] = useState("");
  const [data, setData] = useState<Data | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [open, setOpen] = useState<Row | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const response = await apiClient.get<Data>("/api/admin/long-stay/payments", { params: { view, q: query || undefined } });
      setData(response.data);
    } catch (e: any) {
      setError(e?.response?.data?.error || "Could not load long-stay payments.");
    } finally {
      setLoading(false);
    }
  }, [view, query]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => { const id = window.setTimeout(() => setQuery(q.trim()), 300); return () => window.clearTimeout(id); }, [q]);

  const [currency, setCurrency] = useState<string | null>(null);
  const totals = data?.totals ?? [];
  const t = totals.find((x) => x.currency === currency) ?? totals[0] ?? null;
  const count = (key: View) => data?.counts[key] ?? 0;
  const risky = count("risk"), waiting = count("release");

  return (
    <div className="w-full min-w-0">
      <SalesCard title="Payments" says="Every long-stay payment, from the tenant's card to the landlord." onRefresh={() => void load()} loading={loading}>
        <Note text={error} bad onClose={() => setError("")} />
        <SalesLead label="NoLSAF holds now" big={!data ? "Counting" : t ? money(t.held + t.toRelease + t.refundsDue, t.currency) : "Nothing yet"} warm={waiting + count("refunds") + risky > 0}
          says={!data ? "One moment." : !t ? "Payments show here once a lease is signed and the tenant is asked to pay."
            : waiting ? `${waiting} ${waiting === 1 ? "payout waits" : "payouts wait"} for your approval.` : `${money(t.collected, t.currency)} collected by card so far.`}>
          {totals.length > 1 ? <div className={pay.filters} role="group" aria-label="Currency">{totals.map((x) => <button key={x.currency} type="button" aria-pressed={t?.currency === x.currency} onClick={() => setCurrency(x.currency)}>{x.currency}</button>)}</div> : null}
          {risky ? <button type="button" className={pay.ghost} aria-pressed={view === "risk"} onClick={() => setView(view === "risk" ? "all" : "risk")}><ShieldAlert aria-hidden />{view === "risk" ? "Show every payment" : `See ${risky} at risk`}</button> : null}
          {waiting ? <Link href="/admin/long-stay/tenancies?view=payouts" className={pay.go}>Approve payouts</Link> : null}
        </SalesLead>
        <MoneyLine<View> label="Where the money stands" open={view === "all" || view === "risk" || !count(view) ? null : view} onOpen={(key) => setView(key ?? "all")} stops={[
          { key: "awaiting", label: "Waiting for tenants", Icon: Clock3, amount: t?.awaiting ?? 0, count: count("awaiting"), tone: "moving" },
          { key: "held", label: "Held until move-in", Icon: Wallet, amount: t?.held ?? 0, count: count("held") },
          { key: "release", label: "Ready to release", Icon: HandCoins, amount: t?.toRelease ?? 0, count: waiting, held: true },
          { key: "released", label: "Paid to landlords", Icon: CheckCircle2, amount: t?.releasedToLandlords ?? 0, count: count("released"), strong: true },
          { key: "refunds", label: "To refund", Icon: Undo2, amount: t?.refundsDue ?? 0, count: count("refunds"), tone: "bad" },
        ]} />
        {t ? (
          <dl className={css.facts}>
            {([["NoLSAF keeps", t.nolsafKeeps], ["Card fees", t.cardFees], ["Still to come under leases", t.remainingUnderLeases]] as const).map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{money(value, t.currency)}</dd></div>)}
          </dl>
        ) : null}

        <section className={pay.part} aria-label="Payments" aria-busy={loading}>
          <div className={css.bar}>
            <h2>{VIEW_NAME[view]}</h2><span>{data?.items.length ?? ""}</span>
            {view !== "all" ? <button type="button" onClick={() => setView("all")}>Show every payment</button> : null}
            {count("all") || q ? <Find value={q} onChange={setQ} hint="Home, tenant, landlord, reference" /> : null}
          </div>
          {!data ? (error ? null : <Waiting label="Loading payments" />) : !data.items.length ? (
            <p className={css.empty}><b>{query ? "No payment matches" : "No payments here"}</b>{query ? "Try another name or reference." : "They show once a lease is signed and the tenant is asked to pay."}</p>
          ) : <PaymentsTable rows={data.items} onOpen={setOpen} />}
        </section>
      </SalesCard>
      {open ? <PaymentCard row={open} onClose={() => setOpen(null)} /> : null}
    </div>
  );
}

type SortKey = "home" | "paid" | "paidAt" | "payout" | "keeps" | "balance" | "remaining" | "risk";

/** Rows and columns: sortable headers, one tenancy per row, touch to open. */
function PaymentsTable({ rows, onOpen }: { rows: Row[]; onOpen: (r: Row) => void }) {
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: "paidAt", dir: -1 });
  const value = (r: Row, k: SortKey): number | string => {
    switch (k) {
      case "home": return soften(r.home).toLowerCase();
      case "paid": return r.booking.paid ?? r.booking.expected ?? 0;
      case "paidAt": return r.booking.paidAt || r.booking.dueAt || "";
      case "payout": return r.split.landlordPayout;
      case "keeps": return r.split.nolsafKeeps;
      case "balance": return r.balance.expected;
      case "remaining": return r.remaining.amount;
      case "risk": return r.risk.score;
    }
  };
  const sorted = [...rows].sort((a, b) => {
    const x = value(a, sort.key);
    const y = value(b, sort.key);
    return (x < y ? -1 : x > y ? 1 : 0) * sort.dir;
  });
  const onSort = (key: SortKey) => setSort((s) => (s.key === key ? { key, dir: s.dir === 1 ? -1 : 1 } : { key, dir: key === "home" ? 1 : -1 }));
  const cols: Array<[SortKey | null, string, "left" | "right"]> = [
    ["home", "Tenancy", "left"],
    ["paid", "Card payment", "right"],
    ["paidAt", "Paid", "left"],
    [null, "Stage", "left"],
    ["payout", "Landlord payout", "right"],
    ["keeps", "NoLSAF", "right"],
    ["balance", "Balance at move-in", "right"],
    ["remaining", "Still to pay", "right"],
    ["risk", "Risk", "left"],
  ];
  return (
    <div className={css.scroll} data-sheet>
      <table>
        <thead><tr>
          {cols.map(([key, label, align]) => (
            <th key={label} data-num={align === "right" || undefined} aria-sort={key && sort.key === key ? (sort.dir === 1 ? "ascending" : "descending") : undefined}>
              {key ? <button type="button" onClick={() => onSort(key)}>{label}{sort.key !== key ? <ArrowUpDown aria-hidden /> : sort.dir === 1 ? <ArrowUp aria-hidden /> : <ArrowDown aria-hidden />}</button> : label}
            </th>
          ))}
        </tr></thead>
        <tbody>
          {sorted.map((r) => {
            const c = r.currency, paid = !["AWAITING", "OVERDUE", "LAPSED"].includes(r.stage);
            return (
              <tr key={r.ref} data-open-row onClick={() => onOpen(r)}>
                <td data-wide><div className={css.name}><div><button type="button" aria-haspopup="dialog">{soften(r.home) || "Long-stay home"}</button><small>{soften(r.tenant.name) || "Tenant"}, {r.term.months} months from {day(r.term.moveIn)}</small></div></div></td>
                <td data-num data-name="Card payment"><b>{money(r.booking.paid ?? r.booking.expected, c)}</b><small>fee {money(r.split.tenantFee, c)}</small></td>
                <td data-name="Paid" data-bad={r.stage === "OVERDUE" || undefined}>{paid ? <>{r.booking.paidAt ? when(r.booking.paidAt).replace(/ \d{4},/, ",") : "Paid"}<small>{r.booking.gateway || "Card"}</small></> : r.booking.dueAt ? `Due ${when(r.booking.dueAt).replace(/ \d{4},/, ",")}` : "Not paid"}</td>
                <td data-name="Stage"><Dot tone={STAGE[r.stage].dot}>{STAGE[r.stage].label}</Dot></td>
                <td data-num data-name="Landlord payout"><b>{money(r.split.landlordPayout, c)}</b><small>{r.split.payoutReleasedAt ? `sent ${day(r.split.payoutReleasedAt)}` : `less ${money(r.split.landlordCommission, c)}`}</small></td>
                <td data-num data-name="NoLSAF"><b>{money(r.split.nolsafKeeps, c)}</b><small>card {money(r.split.cardFee, c)}</small></td>
                <td data-num data-name="Balance at move-in">{money(r.balance.expected, c)}<small data-bad={r.balance.state === "MISMATCH" || undefined}>{BALANCE[r.balance.state].label}</small></td>
                <td data-num data-name="Still to pay">{r.remaining.months ? money(r.remaining.amount, c) : "Nothing"}<small>{r.remaining.months ? `${r.remaining.months} months from ${day(r.remaining.firstDueOn)}` : "Fully prepaid"}</small></td>
                <td data-name="Risk"><Dot tone={RISK[r.risk.level].dot}>{RISK[r.risk.level].label}</Dot>{r.risk.flags[0] ? <small title={r.risk.flags.map((flag) => flag.text).join(". ")}>{r.risk.flags[0].text}{r.risk.flags.length > 1 ? ` +${r.risk.flags.length - 1}` : ""}</small> : null}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

const RISK: Record<Row["risk"]["level"], { label: string; dot: "good" | "held" | "bad" }> = { LOW: { label: "Low", dot: "good" }, MEDIUM: { label: "Medium", dot: "held" }, HIGH: { label: "High", dot: "bad" } };

type Events = { reference: string | null; gateway: Array<{ eventId: string; status: string; rawStatus: string | null; amount: number; currency: string; channel: string | null; at: string }>; money: Array<{ type: string; actor: string; toStatus: string | null; at: string; amount: number | null; note: string | null }> };

function PaymentCard({ row: r, onClose }: { row: Row; onClose: () => void }) {
  const [events, setEvents] = useState<Events | null>(null);
  const [eventsError, setEventsError] = useState(false);
  useEffect(() => {
    let active = true;
    apiClient.get<Events>(`/api/admin/long-stay/payments/${encodeURIComponent(r.ref)}/events`)
      .then((res) => { if (active) setEvents(res.data); })
      .catch(() => { if (active) setEventsError(true); });
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => { active = false; window.removeEventListener("keydown", onKey); };
  }, [r.ref, onClose]);

  const c = r.currency;
  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-[#071b17]/60 p-3 backdrop-blur-[2px] sm:p-6" onClick={onClose} role="dialog" aria-modal="true" aria-label="Payment details">
      <div className="flex max-h-[min(92dvh,56rem)] w-full max-w-5xl flex-col overflow-hidden rounded-lg bg-white shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <header>
          <div className={css.popTop}>
            <div><h2>{soften(r.home) || "Long-stay home"}</h2><p>{soften(r.tenant.name) || "Tenant"}, {r.term.months} months at {money(r.term.monthlyRent, c)}{r.area ? `, ${soften(r.area)}` : ""}</p></div>
            <div><Dot tone={STAGE[r.stage].dot}>{STAGE[r.stage].label}</Dot><Dot tone={RISK[r.risk.level].dot}>{RISK[r.risk.level].label} risk</Dot><button type="button" className={css.shut} onClick={onClose} aria-label="Close"><X aria-hidden /></button></div>
          </div>
          <dl className={css.facts} style={{ borderTop: 0, borderBottom: "1px solid #dfebe7" }}>
            {([["Tenant paid", r.booking.paid == null ? "Not yet" : money(r.booking.paid, c)], ["Landlord gets", money(r.split.landlordPayout, c)], ["NoLSAF keeps", money(r.split.nolsafKeeps, c)], ["Still to pay", r.remaining.months ? money(r.remaining.amount, c) : "Nothing"]] as const).map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
          </dl>
        </header>

        <div className="min-h-0 flex-1 overflow-y-auto bg-slate-50/60 p-4 sm:p-5">
          <div className="grid gap-4 lg:grid-cols-2">
          <div className="min-w-0 space-y-4">
          {/* Risk */}
          {r.risk.flags.length ? (
            <section className={`rounded-lg border border-solid p-3.5 ${r.risk.level === "HIGH" ? "border-rose-200 bg-rose-50/60" : "border-amber-200 bg-amber-50/60"}`}>
              <p className="m-0 flex items-center gap-1.5 text-[13px] font-bold text-slate-900"><ShieldAlert className="h-4 w-4" />Risk assessment · score {r.risk.score}/100</p>
              <ul className="m-0 mt-2 list-none space-y-1 p-0">
                {r.risk.flags.map((f) => (
                  <li key={f.code} className={`flex items-start gap-1.5 text-[12.5px] ${f.level === "HIGH" ? "font-semibold text-rose-800" : "text-amber-900"}`}>
                    <AlertTriangle className="mt-0.5 h-3.5 w-3.5 flex-none" />{f.text}
                  </li>
                ))}
              </ul>
            </section>
          ) : (
            <p className="m-0 flex items-center gap-1.5 rounded-lg bg-emerald-50 px-3.5 py-2.5 text-[13px] text-emerald-800"><CheckCircle2 className="h-4 w-4" />No risk signs on this payment.</p>
          )}

          {/* Card payment */}
          <Block icon={<CreditCard className="h-4 w-4" />} title="Card payment to NoLSAF">
            <Line label="Owed (first month + tenant fee)" value={money(r.booking.expected, c)} />
            <Line label="Paid" value={money(r.booking.paid, c)} strong warn={r.booking.paid != null && r.booking.expected != null && r.booking.paid !== r.booking.expected} />
            <Line label="Paid on" value={r.booking.paidAt ? when(r.booking.paidAt) : r.booking.dueAt ? `Not yet, due ${when(r.booking.dueAt)}` : "Not paid"} />
            <Line label="Paid via" value={r.booking.gateway || "-"} />
            <Line label="Payment reference" value={r.booking.reference || "-"} mono />
          </Block>

          {/* Where the money went */}
          <Block icon={<Wallet className="h-4 w-4" />} title="Where the money went">
            <Line label="First month" value={money(r.booking.firstMonth, c)} />
            <Line label="Tenant fee (NoLSAF)" value={money(r.split.tenantFee, c)} sub />
            <Line label="Landlord commission (NoLSAF)" value={`- ${money(r.split.landlordCommission, c)}`} sub />
            {r.split.payoutDeduction ? <Line label="Recovered for claims" value={`- ${money(r.split.payoutDeduction, c)}`} sub /> : null}
            <Line label="Landlord payout" value={money(r.split.landlordPayout, c)} strong />
            <Line label="Payout status" value={r.split.payoutReleasedAt ? `Sent ${when(r.split.payoutReleasedAt)}` : STAGE[r.stage].label} />
            <div className="my-1 border-0 border-t border-dashed border-slate-200" />
            <Line label={`Card fee (about ${r.split.cardFeePercent}%)`} value={`- ${money(r.split.cardFee, c)}`} sub />
            <Line label="NoLSAF keeps" value={money(r.split.nolsafKeeps, c)} brand />
            {r.split.refund ? <Line label={r.split.refund.done ? "Refunded to the tenant" : "Refund owed to the tenant"} value={money(r.split.refund.amount, c)} warn={!r.split.refund.done} /> : null}
          </Block>

          </div>
          <div className="min-w-0 space-y-4">
          {/* Balance at move-in */}
          <Block icon={<Landmark className="h-4 w-4" />} title="Balance paid to the landlord at move-in">
            <Line label="Lease balance" value={money(r.balance.expected, c)} />
            <Line label="Landlord says received" value={r.balance.landlord ? `${money(r.balance.landlord.amount, c)} · ${methodLabel(r.balance.landlord.method)}` : "Not confirmed"} warn={r.balance.state === "MISMATCH" && r.balance.landlord?.amount !== r.balance.expected} />
            {r.balance.landlord?.at ? <Line label="" value={when(r.balance.landlord.at)} sub /> : null}
            <Line label="Tenant says paid" value={r.balance.tenant ? `${money(r.balance.tenant.amount, c)} · ${methodLabel(r.balance.tenant.method)}` : "Not confirmed"} warn={r.balance.state === "MISMATCH" && r.balance.tenant?.amount !== r.balance.expected} />
            {r.balance.tenant?.at ? <Line label="" value={when(r.balance.tenant.at)} sub /> : null}
            <p className={`m-0 mt-1 text-[12.5px] ${BALANCE[r.balance.state].cls}`}>{BALANCE[r.balance.state].label}</p>
          </Block>

          {/* Lease totals and what remains */}
          <Block icon={<HandCoins className="h-4 w-4" />} title="The whole lease">
            <Line label={`Rent for the lease (${r.term.months} months)`} value={money(r.totals.leaseRent, c)} />
            <Line label="Through NoLSAF (first month)" value={money(r.booking.firstMonth, c)} sub />
            <Line label={`To the landlord at move-in (${Math.max(0, r.term.prepaidMonths - 1)} months)`} value={money(r.balance.expected, c)} sub />
            <Line label={`Still to pay (${r.remaining.months} months)`} value={r.remaining.months ? money(r.remaining.amount, c) : "Nothing, fully prepaid"} strong />
            {r.remaining.months ? <p className="m-0 mt-1 text-[12px] text-slate-500">From {day(r.remaining.firstDueOn)}: {r.remaining.paidTo}.</p> : null}
          </Block>

          {/* People */}
          <Block icon={<ArrowUpRight className="h-4 w-4" />} title="People">
            <Line label="Tenant" value={`${soften(r.tenant.name) || "-"}${r.tenant.phone ? ` · ${r.tenant.phone}` : ""}`} />
            <Line label="Landlord" value={`${soften(r.landlord.name) || "-"}${r.landlord.phone ? ` · ${r.landlord.phone}` : ""}`} />
          </Block>
          </div>
          </div>

          <div className="mt-4">
          {/* History */}
          <Block icon={<Clock3 className="h-4 w-4" />} title="Payment history">
            {eventsError ? (
              <p className="m-0 text-[12.5px] text-rose-700">Could not load the history.</p>
            ) : events === null ? (
              <p className="m-0 flex items-center gap-2 text-[12.5px] text-slate-500"><Loader2 className="h-4 w-4 animate-spin" />Loading</p>
            ) : (
              <>
                <p className="m-0 mb-1.5 text-[11.5px] font-semibold text-slate-500">Card gateway</p>
                {events.gateway.length === 0 ? <p className="m-0 text-[12.5px] text-slate-500">No card attempts recorded.</p> : (
                  <ul className="m-0 list-none space-y-1.5 p-0">
                    {events.gateway.map((e, i) => (
                      <li key={`${e.eventId}-${i}`} className="flex items-center gap-2 text-[12.5px]">
                        <span className={`inline-block w-16 flex-none rounded px-1.5 py-px text-center text-[11px] font-semibold ${e.status === "SUCCESS" ? "bg-emerald-50 text-emerald-800" : e.status === "FAILED" ? "bg-rose-50 text-rose-700" : "bg-slate-100 text-slate-600"}`}>{e.status.toLowerCase()}</span>
                        <span className="tabular-nums text-slate-800">{money(e.amount, e.currency)}</span>
                        <span className="font-mono text-[11px] text-slate-400">{e.eventId}</span>
                        <span className="ml-auto text-[11.5px] text-slate-500">{when(e.at)}</span>
                      </li>
                    ))}
                  </ul>
                )}
                <p className="m-0 mb-1.5 mt-3 text-[11.5px] font-semibold text-slate-500">Tenancy money events</p>
                {events.money.length === 0 ? <p className="m-0 text-[12.5px] text-slate-500">None yet.</p> : (
                  <ol className="m-0 list-none space-y-1.5 p-0">
                    {events.money.map((e, i) => {
                      const label = EVENT_LABEL[e.type] ?? (e.toStatus && EVENT_LABEL[e.toStatus]) ?? e.type.replace(/_/g, " ").toLowerCase();
                      const isMoney = Boolean(EVENT_LABEL[e.type] || (e.toStatus && EVENT_LABEL[e.toStatus]) || e.amount != null);
                      return (
                        <li key={`${e.at}-${i}`} className={`flex items-start gap-2 text-[12.5px] ${isMoney ? "" : "opacity-60"}`}>
                          <span className={`mt-1.5 h-1.5 w-1.5 flex-none rounded-full ${isMoney ? "bg-[#02665e]" : "bg-slate-300"}`} />
                          <span className="min-w-0 flex-1">
                            <span className="text-slate-800 first-letter:uppercase">{label}</span>
                            {e.amount != null ? <span className="ml-1 font-semibold tabular-nums">{money(Number(e.amount), c)}</span> : null}
                            <span className="text-slate-400"> · {e.actor === "SYSTEM" ? "NoLSAF system" : e.actor.toLowerCase()}</span>
                            {e.note ? <span className="block text-[11.5px] text-slate-500">{e.note}</span> : null}
                          </span>
                          <span className="flex-none text-[11.5px] text-slate-500">{when(e.at)}</span>
                        </li>
                      );
                    })}
                  </ol>
                )}
              </>
            )}
          </Block>
          </div>
        </div>

        <footer className="flex flex-wrap items-center justify-between gap-2 border-0 border-t border-solid border-slate-200 bg-white px-5 py-3">
          <span />
          <Link href={`/admin/long-stay/tenancies?view=all&ref=${encodeURIComponent(r.ref)}`} className="inline-flex h-9 items-center gap-1.5 rounded-md bg-[#02665e] px-3.5 text-[13px] font-semibold text-white no-underline hover:bg-[#014e47]">
            Open the tenancy<ArrowUpRight className="h-4 w-4" />
          </Link>
        </footer>
      </div>
    </div>
  );
}

function Block({ icon, title, children }: { icon: React.ReactNode; title: string; children: React.ReactNode }) {
  return (
    <section className="rounded-md border border-solid border-slate-200 bg-white p-3.5">
      <p className="m-0 mb-2.5 flex items-center gap-1.5 text-[13px] font-bold text-slate-900"><span className="text-[#02665e]">{icon}</span>{title}</p>
      <dl className="m-0 space-y-1.5">{children}</dl>
    </section>
  );
}

function Line({ label, value, strong, brand, warn, sub, mono }: { label: string; value: string; strong?: boolean; brand?: boolean; warn?: boolean; sub?: boolean; mono?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-3 text-[13px]">
      <dt className={sub ? "pl-3 text-[12px] text-slate-500" : "text-slate-600"}>{label}</dt>
      <dd className={`m-0 text-right tabular-nums ${mono ? "font-mono text-[11.5px] text-slate-600" : warn ? "font-semibold text-rose-700" : strong ? "font-bold text-slate-900" : brand ? "font-bold text-[#02665e]" : sub ? "text-[12px] text-slate-500" : "text-slate-800"}`}>{value}</dd>
    </div>
  );
}
