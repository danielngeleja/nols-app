"use client";

// Payments: one line of money. It comes in, waits to be sent, and goes out.
// Money that did not settle a booking hangs off the line until a person settles it.

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { ArrowDownToLine, Bus, Building2, CalendarDays, ChevronDown, ChevronLeft, ChevronRight, CircleAlert, CircleCheck, Hash, CircleHelp, Download, Handshake, Hourglass, House, KeyRound, Layers, Loader2, Map as MapIcon, ReceiptText, Search, SendHorizontal, Unlink, UserRound, Users, Wallet, X, type LucideIcon } from "lucide-react";
import ReceiptCard, { type InvoicePayment } from "@/components/payments/ReceiptCard";
import PageProblem from "@/components/ui/PageProblem";
import apiClient from "@/lib/apiClient";
import { clock, dayWords } from "@/lib/bookingDoor";
import { problemOf } from "@/lib/codeQueue";
import { firstView, IN_KINDS, inWords, kindInWords, methodInWords, money, needsYou, payoutLink, stateInWords, sums, type Desk, type DeskRow, type Period, type View } from "@/lib/paymentDesk";
import css from "./payments.module.css";

const STOPS: Array<[View, string, LucideIcon]> = [["IN", "Came in", ArrowDownToLine], ["SEND", "To send", Hourglass], ["SENT", "Sent", SendHorizontal], ["LOST", "Needs you", Unlink]];
const PERIODS: Array<[Period, string]> = [["all", "All time"], ["30", "Last 30 days"], ["7", "Last 7 days"], ["today", "Today"]];
const EMPTY: Record<View, string> = { IN: "No money came in", SEND: "Nothing waits to be sent", SENT: "No money was sent", LOST: "All money is in its place" };
const ICONS: Record<string, LucideIcon> = { STAY: KeyRound, TOUR: MapIcon, GROUP: Users, LONG_STAY: Building2, EVENT: CalendarDays, RIDE: Bus, PLAN: Layers, OWNER_INVOICE: UserRound, OWNER_WITHDRAWAL: UserRound, TOUR_BOOKING: MapIcon, TOUR_ADVANCE: MapIcon, DRIVER_TRIP: Bus, SALES_PAYOUT: Handshake, TENANCY: Building2, EVENT_HIRE: CalendarDays };
/** Each service keeps one colour, in the header and in the rows. */
const COLOURS: Record<string, string> = { STAY: "green", TOUR: "olive", GROUP: "blue", LONG_STAY: "clay", EVENT: "peach", RIDE: "blue", PLAN: "stone", OWNER_INVOICE: "green", OWNER_WITHDRAWAL: "green", TOUR_BOOKING: "olive", TOUR_ADVANCE: "olive", DRIVER_TRIP: "blue", TENANCY: "clay", EVENT_HIRE: "peach", SALES_PAYOUT: "stone" };
const year = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { year: "numeric", timeZone: "Africa/Dar_es_Salaam" });
const askFinance = () => window.dispatchEvent(new CustomEvent("finance-grant-required"));

/** One link of the chain a payment went through: who, how, for which bill, to whom. */
type Link4 = { colour: string; Icon: LucideIcon; name: string; main: string; more?: string | null };
const chainOf = (row: DeskRow): Link4[] => {
  const out = row.from === "CLAIM" || row.from === "PAYOUT", kind = kindInWords(row.kind), refs = [row.reference === row.invoiceNumber ? null : row.reference, row.providerReference].filter((ref, i, all): ref is string => Boolean(ref) && all.indexOf(ref) === i);
  const links: Array<Link4 | false> = [
    { colour: "green", Icon: UserRound, name: out ? "Paid to" : "Paid by", main: row.who ?? "Not named", more: row.account },
    { colour: "blue", Icon: Wallet, name: "How", main: methodInWords(row.method), more: money(row.amount, row.currency) },
    Boolean(row.what || row.invoiceNumber) && { colour: "olive", Icon: ReceiptText, name: kind, main: row.what ?? row.invoiceNumber!, more: row.what ? row.invoiceNumber : null },
    !out && Boolean(row.owner) && { colour: "clay", Icon: House, name: "Owner", main: row.owner! },
    refs.length > 0 && { colour: "stone", Icon: Hash, name: refs.length > 1 ? "References" : "Reference", main: refs[0], more: refs[1] },
  ];
  return links.filter((one): one is Link4 => Boolean(one));
};

/** What a row can do. Sending money happens in Disbursements; here a payout made outside NoLSAF can be saved. */
function Opened({ row, onReceipt, onDone }: { row: DeskRow; onReceipt: () => Promise<void>; onDone: (said: string) => void }) {
  const [writing, setWriting] = useState(false);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [bad, setBad] = useState("");
  const claim = row.state === "TO_SEND", lost = ["UNMATCHED", "WRONG_AMOUNT", "NOT_SETTLED"].includes(row.state), enough = text.trim().length >= (lost ? 10 : 3);
  const run = async (work: () => Promise<unknown>) => { setBusy(true); setBad(""); try { await work(); } catch (cause: any) { if (cause?.response?.data?.require2fa) askFinance(); setBad(problemOf(cause)); } finally { setBusy(false); } };
  const save = (event: FormEvent) => {
    event.preventDefault();
    void run(async () => {
      if (lost) await apiClient.post(`/api/admin/payments/events/${row.id}/dealt`, { note: text.trim() });
      else await apiClient.post(`/api/admin/invoices/${row.id}/mark-paid`, { method: "BANK", ref: text.trim() });
      onDone(lost ? "Saved. This payment left the list." : `Saved. ${row.who ?? "The owner"} was paid ${money(row.amount, row.currency)}.`);
    });
  };
  return (
    <div className={css.opened}>
      <p data-need={needsYou(row.state) || undefined}>{needsYou(row.state) ? <CircleAlert aria-hidden /> : <CircleCheck aria-hidden />}{inWords(row)}</p>
      <ol className={css.chain}>{chainOf(row).map(({ colour, Icon, name, main, more }) => <li key={name} data-colour={colour}><i aria-hidden><Icon /></i><div><small>{name}</small><b title={main}>{main}</b>{more ? <span title={more}>{more}</span> : null}</div></li>)}</ol>
      {row.maybe?.length ? <ul className={css.maybe}>{row.maybe.map((one, i) => <li key={i}><b>{one.who ?? "Not named"}</b><span>{[one.what, one.reference].filter(Boolean).join(", ")}</span>{one.bookingRef ? <Link href={`/admin/bookings/${encodeURIComponent(one.bookingRef)}`}>Open the booking</Link> : null}</li>)}</ul> : null}
      {bad ? <p className={css.bad} role="alert">{bad}</p> : null}
      {writing ? (
        <form onSubmit={save}>
          <label>{lost ? "What you did about it, at least 10 letters" : "Reference of the payment you made"}<input autoFocus value={text} maxLength={lost ? 500 : 80} onChange={(e) => setText(e.target.value)} placeholder={lost ? "For example: AzamPay sent it back to the guest" : "As the bank shows it"} /></label>
          <button type="submit" className={css.go} disabled={busy || !enough}>{busy ? <Loader2 className={css.spin} aria-hidden /> : null}{lost ? "Save and clear" : `Save as paid, ${money(row.amount, row.currency)}`}</button>
          <button type="button" disabled={busy} onClick={() => { setWriting(false); setBad(""); }}>Cancel</button>
        </form>
      ) : (
        <div className={css.acts}>
          {claim || row.from === "PAYOUT" ? <Link href={payoutLink(row)} className={css.go}>{claim ? "Send the money" : "Open in Disbursements"}</Link> : null}
          {claim ? <button type="button" onClick={() => setWriting(true)}>I paid it another way</button> : null}
          {lost ? <button type="button" className={css.go} onClick={() => setWriting(true)}>I settled it</button> : null}
          {row.invoiceId ? <button type="button" disabled={busy} onClick={() => void run(onReceipt)}>{busy ? <Loader2 className={css.spin} aria-hidden /> : null}{row.receiptNumber ? "See the receipt" : "See the bill"}</button> : null}
          {row.bookingRef ? <Link href={`/admin/bookings/${encodeURIComponent(row.bookingRef)}`}>Open the booking</Link> : null}
        </div>
      )}
    </div>
  );
}

export default function PaymentsPage() {
  const [view, setView] = useState<View | null>(null);
  const [period, setPeriod] = useState<Period>("all");
  const [kind, setKind] = useState("");
  const [typed, setTyped] = useState("");
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const [data, setData] = useState<Desk | null>(null);
  const [listed, setListed] = useState<View | null>(null);
  const [failed, setFailed] = useState<unknown>(null);
  const [busy, setBusy] = useState(true);
  const [open, setOpen] = useState<string | null>(null);
  const [said, setSaid] = useState<{ text: string; bad?: boolean } | null>(null);
  const [saving, setSaving] = useState(false);
  const [receipt, setReceipt] = useState<InvoicePayment | null>(null);
  const asked = useRef(0);

  const load = useCallback(async () => {
    const mine = ++asked.current, get = (one: View) => apiClient.get<Desk>("/api/admin/payments/desk", { params: { view: one, period, page, kind: one === "IN" && kind ? kind : undefined, q: q || undefined } });
    setBusy(true);
    try {
      // The address keeps the stop. Without one, the page opens on what needs a person.
      const kept = new URLSearchParams(window.location.search).get("view")?.toUpperCase(), known = view ?? STOPS.find(([key]) => key === kept)?.[0] ?? null;
      let now = known ?? "IN", { data: got } = await get(now);
      if (!known && firstView(got.line) !== now) { now = firstView(got.line); ({ data: got } = await get(now)); }
      if (mine !== asked.current) return;
      setData(got); setListed(now); setFailed(null);
      if (!view) setView(now);
      if (page > 1 && !got.items.length) setPage(page - 1);
    } catch (cause) { if (mine === asked.current) setFailed(cause); }
    finally { if (mine === asked.current) setBusy(false); }
  }, [view, period, kind, q, page]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => { const next = typed.trim(); if (next === q) return; const wait = setTimeout(() => { setQ(next); setPage(1); setOpen(null); }, 300); return () => clearTimeout(wait); }, [typed, q]);

  const change = (work: () => void) => { work(); setPage(1); setOpen(null); setSaid(null); };
  const go = (next: View) => { change(() => setView(next)); const url = new URL(window.location.href); url.searchParams.set("view", next.toLowerCase()); window.history.replaceState({}, "", url); };
  const download = async () => {
    setSaving(true); setSaid(null);
    try {
      const { data: file } = await apiClient.get("/api/admin/payments/export.csv", { params: { view: view ?? "IN", period, kind: view === "IN" && kind ? kind : undefined, q: q || undefined }, responseType: "blob" });
      const url = URL.createObjectURL(new Blob([file], { type: "text/csv" })), link = document.createElement("a");
      link.href = url; link.download = `payments-${(view ?? "IN").toLowerCase()}-${new Date().toISOString().slice(0, 10)}.csv`; link.click(); URL.revokeObjectURL(url);
    } catch (cause: any) {
      const locked = cause?.response?.status === 403;
      if (locked) askFinance();
      setSaid({ bad: true, text: locked ? "This needs your finance code. Unlock finance in the top bar, then download again." : cause?.response?.status === 400 ? "This list is too long for one file. Choose a shorter period." : "The file was not made. Try again." });
    } finally { setSaving(false); }
  };
  const showReceipt = async (row: DeskRow) => { const { data: got } = await apiClient.get<InvoicePayment>(`/api/admin/payments/invoices/${row.invoiceId}`); setReceipt({ ...got, guest: row.from === "CLAIM" ? null : row.who }); };

  if (failed && !data) return <PageProblem what="payments" title="The payments did not open" cause={failed} onRetry={load} />;
  const here = view ?? "IN", items = data && listed === here ? data.items : [], waiting = !data || listed !== here, pages = Math.max(1, Math.ceil((data?.total ?? 0) / (data?.pageSize ?? 10))), narrowed = Boolean(q || (here === "IN" && kind) || (period !== "all" && (here === "IN" || here === "SENT")));
  const clear = () => change(() => { setTyped(""); setQ(""); setKind(""); setPeriod("all"); });

  return (
    <div className={css.page}>
      <header className={css.head}>
        <h1>Payments</h1>
        <label className={css.search}><Search aria-hidden /><input value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="Name, bill or reference" aria-label="Search payments" />{typed ? <button type="button" aria-label="Clear search" onClick={() => setTyped("")}><X aria-hidden /></button> : null}</label>
        <select value={period} aria-label="Period" onChange={(e) => change(() => setPeriod(e.target.value as Period))}>{PERIODS.map(([key, name]) => <option key={key} value={key}>{name}</option>)}</select>
        <button type="button" onClick={() => void download()} disabled={saving} aria-label="Download this list" title="Download this list">{saving ? <Loader2 className={css.spin} aria-hidden /> : <Download aria-hidden />}</button>
      </header>

      <section className={css.card} aria-label="Money">
        <div className={css.line} role="group" aria-label="Show">
          {STOPS.map(([key, name, Icon]) => {
            const sum = data?.line[key], words = sum ? sums(sum) : null;
            return (
              <button key={key} type="button" data-stop={key} data-colour={{ IN: "green", SEND: "olive", SENT: "blue", LOST: sum?.count ? "alert" : "clay" }[key]} data-empty={sum && !sum.count ? "" : undefined} aria-pressed={here === key} onClick={() => go(key)}>
                <i aria-hidden>{key === "LOST" && sum && !sum.count ? <CircleCheck /> : <Icon />}</i>
                <span>{name}</span><b>{words?.main ?? "TSh"}</b><small>{words?.more ?? (sum ? `${sum.count.toLocaleString("en-US")} ${sum.count === 1 ? "payment" : "payments"}` : "Reading")}</small>
              </button>
            );
          })}
        </div>
        {here === "IN" || data?.owed.count || data?.failed ? (
          <div className={css.sub}>
            {here === "IN" ? (
              <div className={css.kinds} role="group" aria-label="Kind of payment">
                {[["", "All"], ...Object.entries(IN_KINDS)].map(([key, name]) => { const Icon = ICONS[key], count = key ? data?.kinds?.[key] : null; return <button key={key} type="button" data-colour={COLOURS[key] ?? "green"} data-none={key && count === 0 ? "" : undefined} aria-pressed={kind === key} onClick={() => change(() => setKind(key))}>{Icon ? <Icon aria-hidden /> : null}{name}{count ? <small>{count.toLocaleString("en-US")}</small> : null}</button>; })}
              </div>
            ) : null}
            {data?.failed ? <Link href="/admin/disbursements?status=FAILED" data-bad=""><CircleAlert aria-hidden />{data.failed} {data.failed === 1 ? "transfer" : "transfers"} failed</Link> : null}
            {data?.owed.count ? <Link href="/admin/nrms/billing" title={`${data.owed.count} ${data.owed.count === 1 ? "bill" : "bills"} not paid to NoLSAF yet`}><Layers aria-hidden />Owners owe {money(data.owed.amount)}<ChevronRight aria-hidden /></Link> : null}
          </div>
        ) : null}
        {said ? <p className={css.said} data-bad={said.bad || undefined} role={said.bad ? "alert" : "status"}>{said.text}</p> : null}

        {failed && !items.length ? <PageProblem what="payments" title="The payments did not open" cause={failed} onRetry={load} compact />
          : waiting ? <p className={css.wait} role="status"><Loader2 className={css.spin} aria-hidden />Reading the payments</p>
          : !items.length ? <div className={css.empty}><CircleCheck aria-hidden /><b>{narrowed ? "Nothing matches" : EMPTY[here]}</b>{narrowed ? <button type="button" onClick={clear}>Show everything</button> : null}</div>
          : (
            <>
              <div className={css.names} aria-hidden><span className={css.first}>{here === "IN" || here === "LOST" ? "From" : "To"}</span><span>For</span><span>Date</span><span className={css.sum}>Amount</span><span>How</span><span>Now</span></div>
              <ul className={css.rows} data-busy={busy || undefined}>
                {items.map((row) => {
                  const mine = open === row.key, Icon = ICONS[row.kind] ?? CircleHelp, need = needsYou(row.state);
                  return (
                    <li key={row.key} data-open={mine || undefined}>
                      <button type="button" className={css.row} aria-expanded={mine} onClick={() => { setOpen(mine ? null : row.key); setSaid(null); }}>
                        <i className={css.icon} data-colour={COLOURS[row.kind] ?? "stone"} data-need={need || undefined} aria-hidden><Icon /></i>
                        <b className={css.who}>{row.who ?? "Not named"}</b>
                        <span className={css.what}>{[kindInWords(row.kind), row.what].filter(Boolean).join(", ")}</span>
                        <time className={css.when} dateTime={row.at}>{dayWords(row.at)} {year(row.at)}, {clock(row.at)}</time>
                        <b className={css.sum}>{money(row.amount, row.currency)}</b>
                        <span className={css.how}>{methodInWords(row.method)}</span>
                        <b className={css.now} data-need={need || undefined}>{stateInWords(row.state)}</b>
                        <ChevronDown className={css.turn} aria-hidden />
                      </button>
                      {mine ? <Opened row={row} onReceipt={() => showReceipt(row)} onDone={(text) => { setSaid({ text }); setOpen(null); void load(); }} /> : null}
                    </li>
                  );
                })}
              </ul>
            </>
          )}
        {items.length ? (
          <nav className={css.pager} aria-label="Pages">
            <span>{(page - 1) * data!.pageSize + 1} to {Math.min(page * data!.pageSize, data!.total)} of {data!.total.toLocaleString("en-US")}</span>
            <button type="button" aria-label="Previous page" disabled={page === 1} onClick={() => { setPage(page - 1); setOpen(null); }}><ChevronLeft aria-hidden /></button><b>{page} / {pages}</b><button type="button" aria-label="Next page" disabled={page >= pages} onClick={() => { setPage(page + 1); setOpen(null); }}><ChevronRight aria-hidden /></button>
          </nav>
        ) : null}
      </section>

      {receipt ? <div className={css.popup}><button type="button" aria-label="Close" onClick={() => setReceipt(null)} /><ReceiptCard payment={receipt} onClose={() => setReceipt(null)} /></div> : null}
    </div>
  );
}
