"use client";

// Disbursement reports: choose a period and who was paid, read the result, take
// it as a file. The page and the file run the same filters on the server, and
// the page reads again on every change, so the file is what is on screen.
// Data: /api/admin/disbursements/report, /report/recipients and /report.csv.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { ChevronLeft, ChevronRight, Download, Loader2, Search, SlidersHorizontal, UserRound, X } from "lucide-react";
import DatePickerField from "@/components/DatePickerField";
import DeskHeader, { DeskSplit } from "@/components/admin/DeskHeader";
import apiClient from "@/lib/apiClient";
import { useAdminHref } from "@/lib/adminRecordRefs";
import DisbursementModal from "../_components/DisbursementModal";
import { ListState, Said, Why } from "../_components/DeskBits";
import { count, eatDate, eatTime, initials, money, providerName, sourceName, statusName, tidyName, whatWentWrong } from "../_components/payoutWords";
import css from "../_components/desk.module.css";

type Part = { count: number; amount: string };
type Summary = { rows: number; recipients: number; totals: Array<Part & { currency: string }>; byStatus: Array<Part & { status: string }>; byGroup: Array<Part & { sourceType: string }>; byDestination: Array<Part & { bankName: string }> };
type Row = {
  id: number; externalReferenceId: string; pgReferenceId: string | null; status: string; sourceType: string; amount: string; currency: string; createdAt: string; approvedAt: string | null; paidAt: string | null;
  batch: { id: number; batchReference: string } | null; recipient: { name: string; accountNumber: string; provider: string };
};
type Person = { userId: number; name: string; accountName: string; group: string; count: number; amount: string };
type DateField = "createdAt" | "approvedAt" | "paidAt";

const PAGE = 50;
const GROUPS = [["OWNERS", "Owners"], ["TOURS", "Tours"], ["DRIVERS", "Drivers"], ["SALES", "Sales"], ["LONG_STAY", "Long stay"], ["EVENTS", "Event hire"]] as const;
const DATES: Record<DateField, string> = { createdAt: "Requested", approvedAt: "Approved", paidAt: "Paid" };
const WAITING = "REQUESTED,APPROVED,BATCHED", MOVING = "AUTHORIZED,SUBMITTED,PROCESSING", STOPPED = "FAILED,SECURITY_REVIEW", BACK = "RECOVERY_PENDING,RECOVERED";
const STATES = [[WAITING, "Waiting for approval or release"], [MOVING, "On the way"], ["PAID", "Paid"], [STOPPED, "Failed or held"], [BACK, "Being recovered"]] as const;
const STEPS = ["REQUESTED", "APPROVED", "BATCHED", "AUTHORIZED", "SUBMITTED", "PROCESSING", "FAILED", "SECURITY_REVIEW", "RECOVERY_PENDING", "RECOVERED"];
const PERIODS = [["", "All time"], ["WEEK", "This week"], ["LAST_WEEK", "Last week"], ["MONTH", "This month"], ["LAST_MONTH", "Last month"], ["YEAR", "This year"], ["LAST_YEAR", "Last year"], ["OWN", "Choose dates"]] as const;
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const BLANK = { dateField: "createdAt" as DateField, from: "", to: "", groups: [] as string[], statuses: "", currency: "", bankName: "", destinationType: "", batchReference: "", q: "" };

/** The days a period covers, on Tanzania's calendar whatever the browser's zone. Weeks start on Monday. */
function days(kind: string): { from: string; to: string; label: string } {
  const today = new Date(Date.now() + 3 * 3_600_000), y = today.getUTCFullYear(), m = today.getUTCMonth(), d = today.getUTCDate();
  const iso = (date: Date) => date.toISOString().slice(0, 10), at = (year: number, month: number, day: number) => new Date(Date.UTC(year, month, day));
  if (kind.endsWith("WEEK")) {
    const start = d - (today.getUTCDay() + 6) % 7 - (kind === "LAST_WEEK" ? 7 : 0), end = at(y, m, start + 6);
    return { from: iso(at(y, m, start)), to: iso(end), label: `Week ended ${end.getUTCDate()} ${MONTHS[end.getUTCMonth()]} ${end.getUTCFullYear()}` };
  }
  if (kind.endsWith("MONTH")) {
    const start = at(y, m - (kind === "LAST_MONTH" ? 1 : 0), 1), end = at(start.getUTCFullYear(), start.getUTCMonth() + 1, 0);
    return { from: iso(start), to: iso(end), label: `${MONTHS[start.getUTCMonth()]} ${start.getUTCFullYear()}` };
  }
  const year = y - (kind === "LAST_YEAR" ? 1 : 0);
  return { from: `${year}-01-01`, to: `${year}-12-31`, label: `Year ${year}` };
}

export default function DisbursementReportsPage() {
  const recordHref = useAdminHref();
  const [filters, setFilters] = useState(BLANK), [period, setPeriod] = useState(""), [person, setPerson] = useState<Person | null>(null), [more, setMore] = useState(false), [page, setPage] = useState(1);
  const [summary, setSummary] = useState<Summary | null>(null), [rows, setRows] = useState<Row[]>([]), [limit, setLimit] = useState(20_000), [loading, setLoading] = useState(true), [cause, setCause] = useState<unknown>(null);
  const [finding, setFinding] = useState(false), [name, setName] = useState(""), [people, setPeople] = useState<Person[] | null>(null), [findCause, setFindCause] = useState("");
  const [taking, setTaking] = useState(false), [label, setLabel] = useState(""), [full, setFull] = useState(false), [busy, setBusy] = useState(false), [problem, setProblem] = useState(""), [said, setSaid] = useState("");
  const turn = useRef(0);

  const change = (part: Partial<typeof BLANK>) => { setFilters((now) => ({ ...now, ...part })); setPage(1); };
  const pickPeriod = (kind: string) => { setPeriod(kind); if (kind !== "OWN") change(kind ? { from: days(kind).from, to: days(kind).to } : { from: "", to: "" }); };
  const pickPerson = (next: Person | null) => { setPerson(next); setPage(1); setFinding(false); };
  const reset = () => { setFilters(BLANK); setPeriod(""); setPerson(null); setPage(1); };

  // One set of filters feeds the page, the person picker and the file.
  const params = useMemo(() => {
    const { groups, ...rest } = filters;
    return Object.fromEntries(Object.entries({ ...rest, q: rest.q.trim(), batchReference: rest.batchReference.trim(), groups: groups.join(","), recipientUserId: person?.userId }).filter(([, value]) => value)) as Record<string, string | number>;
  }, [filters, person]);

  const load = useCallback(async () => {
    const mine = ++turn.current;
    setLoading(true);
    try {
      const { data } = await apiClient.get("/api/admin/disbursements/report", { params: { ...params, page, pageSize: PAGE } });
      if (mine !== turn.current) return;
      setSummary(data?.summary ?? null); setRows(data?.rows ?? []); setLimit(data?.exportLimit ?? 20_000); setCause(null);
    } catch (error) { if (mine === turn.current) { setCause(error); setRows([]); setSummary(null); } } finally { if (mine === turn.current) setLoading(false); }
  }, [params, page]);
  // The old figures stop counting at once; the new ones are read when typing pauses.
  useEffect(() => { turn.current++; setLoading(true); const timer = window.setTimeout(() => void load(), 350); return () => window.clearTimeout(timer); }, [load]);

  const find = async () => {
    setPeople(null); setFindCause("");
    try { setPeople((await apiClient.get("/api/admin/disbursements/report/recipients", { params: { ...params, recipientUserId: undefined, q: name.trim() || undefined } })).data?.recipients ?? []); }
    catch (error) { setPeople([]); setFindCause(whatWentWrong(error, "The names could not be read.")); }
  };
  const take = async () => {
    setBusy(true); setProblem("");
    try {
      const response = await apiClient.get("/api/admin/disbursements/report.csv", { params: { ...params, ...(label.trim() ? { label: label.trim() } : {}), ...(full ? { unmasked: "1" } : {}) }, responseType: "blob" });
      const url = URL.createObjectURL(response.data), link = document.createElement("a");
      link.href = url;
      link.download = /filename="([^"]+)"/.exec(String(response.headers?.["content-disposition"] || ""))?.[1] || "NoLSAF_Disbursement.csv";
      document.body.appendChild(link); link.click(); link.remove(); URL.revokeObjectURL(url);
      setTaking(false); setSaid(`The file is downloaded${full ? " with full account numbers" : ""}. Who took it is recorded.`);
    } catch (error) { setProblem(whatWentWrong(error, "The file could not be made.")); } finally { setBusy(false); }
  };

  const totals = summary?.totals ?? [], total = totals.find((part) => part.currency === "TZS") ?? totals[0], single = totals.length < 2;
  const states = (list: string) => (summary?.byStatus ?? []).filter((part) => list.split(",").includes(part.status)).reduce((sum, part) => sum + part.count, 0);
  const when = period === "OWN" ? [filters.from && `from ${eatDate(filters.from)}`, filters.to && `to ${eatDate(filters.to)}`].filter(Boolean).join(" ") || "all time" : period ? days(period).label : "all time";
  const most = Math.max(1, ...(summary?.byGroup ?? []).map((part) => Number(part.amount))), tooMany = (summary?.rows ?? 0) > limit;
  const extra = [person, filters.currency, filters.destinationType, filters.bankName, filters.batchReference].filter(Boolean).length, narrowed = extra > 0 || Boolean(filters.q || filters.statuses || filters.groups.length || period);
  const banks = [...new Set([...(summary?.byDestination ?? []).map((part) => part.bankName), filters.bankName].filter(Boolean))];

  return (
    <div className={css.desk}>
      <DeskHeader title="Disbursement reports" busy={loading} onRefresh={() => void load()} links={[{ href: "/admin/disbursements", label: "Disbursements" }]}
        scene={<>
          <div className={css.sum} data-plain>
            {!summary ? <p>{cause ? "Not read yet" : "Adding it up"}</p> : !summary.rows ? <p>No payouts, {when}</p> : <>
              <p><b>{total ? money(Number(total.amount), total.currency) : ""}</b>{single ? null : <span>and {totals.filter((part) => part !== total).map((part) => money(Number(part.amount), part.currency)).join(", ")}</span>}<span>in {count(summary.rows, "payout", "payouts")} to {count(summary.recipients, "person", "people")}, {when}</span></p>
              <DeskSplit parts={[{ name: "Paid", count: states("PAID"), tone: "deep" }, { name: "On the way", count: states(MOVING), tone: "blue" }, { name: "Waiting", count: states(WAITING), tone: "grey" }, { name: "Failed or held", count: states(STOPPED), tone: "orange" }, ...(states(BACK) ? [{ name: "Being recovered", count: states(BACK), tone: "olive" as const }] : [])]} />
            </>}
          </div>
          {/* Amounts in different currencies cannot share one scale. */}
          {single && (summary?.byGroup.length ?? 0) > 1 ? <ul className={css.shares} aria-label="What it was for">{summary!.byGroup.map((part) => <li key={part.sourceType}><span>{sourceName(part.sourceType)}</span><b>{money(Number(part.amount), total?.currency)}</b><i style={{ width: `${(Number(part.amount) / most) * 100}%` }} aria-hidden /></li>)}</ul> : null}
        </>}
        foot={<><div className={css.lanes} style={{ height: "auto", flexWrap: "wrap" }} role="group" aria-label="Who was paid">
          <button type="button" style={{ height: 30 }} aria-pressed={!filters.groups.length} onClick={() => change({ groups: [] })}>Everyone</button>
          {GROUPS.map(([key, text]) => { const on = filters.groups.includes(key); return <button key={key} type="button" style={{ height: 30 }} aria-pressed={on} onClick={() => change({ groups: on ? filters.groups.filter((group) => group !== key) : [...filters.groups, key] })}>{text}</button>; })}
        </div><button type="button" className={css.main} style={{ marginLeft: "auto" }} disabled={loading || !summary?.rows} onClick={() => { setTaking(true); setProblem(""); setSaid(""); setFull(false); setLabel(period && period !== "OWN" ? days(period).label : ""); }}><Download aria-hidden />Download report</button></>} />

      {said ? <Said onClose={() => setSaid("")}>{said}</Said> : null}

      <section className={css.list} aria-busy={loading}>
        <div className={css.tools}>
          <label className={css.search}><Search aria-hidden /><input value={filters.q} maxLength={120} onChange={(event) => change({ q: event.target.value })} placeholder="Reference, name or remark" aria-label="Search the payouts" />{filters.q ? <button type="button" aria-label="Clear search" onClick={() => change({ q: "" })}><X aria-hidden /></button> : null}</label>
          <select aria-label="Period" value={period} onChange={(event) => pickPeriod(event.target.value)}>{PERIODS.map(([key, text]) => <option key={key} value={key}>{text}</option>)}</select>
          <select aria-label="Which date counts" value={filters.dateField} onChange={(event) => change({ dateField: event.target.value as DateField })}>{Object.entries(DATES).map(([key, text]) => <option key={key} value={key}>By date {text.toLowerCase()}</option>)}</select>
          <select aria-label="Where it is" value={filters.statuses} onChange={(event) => change({ statuses: event.target.value })}><option value="">Any status</option>{STATES.map(([key, text]) => <option key={key} value={key}>{text}</option>)}<optgroup label="One step">{STEPS.map((step) => <option key={step} value={step}>{statusName(step)}</option>)}</optgroup></select>
          <button type="button" className={css.quiet} aria-expanded={more} onClick={() => setMore(!more)}><SlidersHorizontal aria-hidden />More{extra ? ` (${extra})` : ""}</button>
          {narrowed ? <button type="button" className={css.quiet} onClick={reset}>Clear all</button> : null}
        </div>
        {period === "OWN" ? <div className={`${css.more} ${css.form}`}>
          <label><span>From</span><DatePickerField label="From" value={filters.from} onChangeAction={(from: string) => change({ from })} max={filters.to || undefined} size="sm" twoMonths={false} squared strongBorder widthClassName="w-full" /></label>
          <label><span>To</span><DatePickerField label="To" value={filters.to} onChangeAction={(to: string) => change({ to })} min={filters.from || undefined} size="sm" twoMonths={false} squared strongBorder widthClassName="w-full" /></label>
        </div> : null}
        {more ? <div className={`${css.more} ${css.form}`}>
          <label><span>One person</span><button type="button" className={css.quiet} style={{ justifySelf: "stretch" }} onClick={() => { if (person) pickPerson(null); else { setFinding(true); setName(""); void find(); } }}>{person ? <>{person.name}<X aria-label="Remove" /></> : <><UserRound aria-hidden />Choose</>}</button></label>
          <label><span>Paid through</span><select value={filters.destinationType} onChange={(event) => change({ destinationType: event.target.value })}><option value="">Mobile money or bank</option><option value="MOBILE_MONEY">Mobile money</option><option value="BANK">Bank</option></select></label>
          <label><span>Network or bank</span><select value={filters.bankName} onChange={(event) => change({ bankName: event.target.value })}><option value="">Any</option>{banks.map((bank) => <option key={bank} value={bank}>{providerName(bank) === bank ? bank.toUpperCase() : providerName(bank)}</option>)}</select></label>
          <label><span>Currency</span><select value={filters.currency} onChange={(event) => change({ currency: event.target.value })}><option value="">Any</option><option value="TZS">TZS</option><option value="USD">USD</option></select></label>
          <label><span>Batch</span><input value={filters.batchReference} maxLength={40} placeholder="Full reference" onChange={(event) => change({ batchReference: event.target.value })} /></label>
        </div> : null}

        {!rows.length ? <ListState what="report" cause={cause} loading={loading} empty={narrowed ? "No payout matches. Try a wider period or clear a filter." : "No payouts yet."} onRetry={load} /> : <>
          <div className={css.scroll} style={loading ? { opacity: .55 } : undefined}>
            <table>
              <thead><tr><th>Paid to</th><th>For</th><th>{DATES[filters.dateField]}</th><th>Where it is</th><th>Batch</th><th className={css.right}>Amount</th></tr></thead>
              <tbody>
                {rows.map((row) => {
                  const at = row[filters.dateField];
                  return (
                    <tr key={row.id} data-still>
                      <td><div className={css.who}><i aria-hidden>{initials(row.recipient.name)}</i><span><strong>{row.recipient.name}</strong><small>{providerName(row.recipient.provider)} · {row.recipient.accountNumber}</small></span></div></td>
                      <td>{sourceName(row.sourceType)}<small className={css.ref}>{row.externalReferenceId}</small></td>
                      <td>{at ? <>{eatDate(at)}<small>{eatTime(at)}</small></> : <small>Not yet</small>}</td>
                      <td><span className={css.where} data-tone={STOPPED.includes(row.status) ? "bad" : row.status === "PAID" ? "paid" : undefined}>{statusName(row.status)}</span>{row.pgReferenceId ? <small className={css.ref}>{row.pgReferenceId}</small> : null}</td>
                      <td>{row.batch ? <Link className={css.link} href={recordHref("disbursement-batch", row.batch.id)}>{row.batch.batchReference}</Link> : <small>None</small>}</td>
                      <td className={css.right}><b>{money(Number(row.amount), row.currency)}</b></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className={css.pager}>
            <span>{(page - 1) * PAGE + 1} to {(page - 1) * PAGE + rows.length} of {summary?.rows.toLocaleString("en-US")}</span>
            <button type="button" aria-label="Earlier page" disabled={page === 1 || loading} onClick={() => setPage(page - 1)}><ChevronLeft aria-hidden /></button>
            <button type="button" aria-label="Next page" disabled={page * PAGE >= (summary?.rows ?? 0) || loading} onClick={() => setPage(page + 1)}><ChevronRight aria-hidden /></button>
          </div>
        </>}
      </section>

      {finding ? (
        <DisbursementModal title="Choose one person" subtitle="People with a payout in this report" icon={<UserRound className="h-5 w-5" />} onClose={() => setFinding(false)}>
          <form className={css.form} onSubmit={(event) => { event.preventDefault(); void find(); }}>
            <div className={css.search}><Search aria-hidden /><input value={name} maxLength={120} autoFocus aria-label="Name" placeholder="Type a name and press Enter" onChange={(event) => setName(event.target.value)} style={{ paddingLeft: 34 }} /></div>
            {!people ? <p className={css.faint}><Loader2 className={css.turn} aria-hidden />Looking</p> : findCause ? <p className={css.wrong} role="alert">{findCause}</p> : !people.length ? <p className={css.faint}>No one by that name in this report.</p> : (
              <ul className={css.pick}>{people.map((one) => <li key={one.userId}><button type="button" onClick={() => pickPerson(one)}><span><b>{one.name}</b><small>{one.group}, {count(one.count, "payout", "payouts")}{one.accountName && one.accountName.toLowerCase() !== one.name.toLowerCase() ? `, account ${tidyName(one.accountName)}` : ""}</small></span><span>{Number(one.amount).toLocaleString("en-US")}</span></button></li>)}</ul>
            )}
          </form>
        </DisbursementModal>
      ) : null}

      {taking && summary ? (
        <DisbursementModal title="Download report" subtitle={`${count(summary.rows, "payout", "payouts")}, ${when}`} icon={<Download className="h-5 w-5" />} onClose={() => setTaking(false)} locked={busy}
          footer={<div className={css.row}>{problem ? <p role="alert" className={css.wrong}>{problem}</p> : <p>Needs the finance code. Who took it is recorded.</p>}<button type="button" className={css.main} disabled={busy || loading || tooMany} onClick={() => void take()}>{busy ? <Loader2 className={css.turn} aria-hidden /> : <Download aria-hidden />}Download</button></div>}>
          <div className={css.form}>
            {tooMany ? <Why>One file holds {limit.toLocaleString("en-US")} payouts. Choose a shorter period.</Why> : null}
            <label><span>Name for this report</span><input value={label} maxLength={120} disabled={busy} placeholder="Week ended 30 July 2026" onChange={(event) => setLabel(event.target.value)} /><small>Written beside payouts that have no remark.</small></label>
            <label className={css.tick}><input type="checkbox" checked={full} disabled={busy} onChange={(event) => setFull(event.target.checked)} /><span>Full account numbers<small>Only to match against an AzamPay or bank statement.</small></span></label>
          </div>
        </DisbursementModal>
      ) : null}
    </div>
  );
}
