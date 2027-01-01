"use client";

import { useCallback, useEffect, useState } from "react";
import { BedDouble, Bus, ChevronLeft, ChevronRight, FileCheck2, FileText, HandHeart, HousePlus, Loader2, Send, ShieldCheck, Ticket, Undo2, Upload, type LucideIcon } from "lucide-react";
import { Find, Note, Waiting } from "@/components/admin/sales/SalesCard";
import SalesDialog, { dialogField, dialogLabel, dialogPrimary } from "@/components/sales/SalesDialog";
import apiClient from "@/lib/apiClient";
import { useFinanceRetry } from "@/lib/useFinanceRetry";
import Day from "./Day";
import { n, tsh, type Sales } from "./model";
import css from "./programmes.module.css";

const message = (cause: any) => cause?.response?.data?.error || "That did not work. Please try again.";
const when = (at: string | null) => (at ? new Date(at).toLocaleString("en-GB", { timeZone: "Africa/Dar_es_Salaam", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) + " EAT" : "");
const Alert = ({ text }: { text: string }) => (text ? <p role="alert" className="m-0 mb-3 rounded-md bg-rose-50 px-3 py-2 text-[13px] text-rose-800">{text}</p> : null);
const Busy = ({ on }: { on: boolean }) => (on ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null);

type Entry = { code: string; name: string; phone: string; shirt: string; state: "VALID" | "OWED" | "REFUNDED"; why: string | null; stay: string | null; paidAt: string | null };
const STATE: Record<Entry["state"], [string, string]> = { VALID: ["Sold", "JOINED"], OWED: ["To send back", "INVITED"], REFUNDED: ["Sent back", "INTERESTED"] };
const WHY: Record<string, string> = { GUEST: "The guest gave it back", STAY: "The stay was cancelled", FULL: "Paid after the last entry had gone", CALLED_OFF: "The event was called off", CHARGEBACK: "The bank took the payment back" };

/** Where every entry is, as one bar, and the runners under it. */
export function Entries({ url, sales, selling }: { url: string; sales: Sales; /** Desks can still be opened. */ selling: boolean }) {
  const [state, setState] = useState<Entry["state"] | "">(""), [q, setQ] = useState(""), [page, setPage] = useState(1);
  const [list, setList] = useState<{ total: number; pages: number; items: Entry[] } | null>(null), [error, setError] = useState("");
  const { all, sold, waiting, left, owed, refunded } = sales.entries;
  useEffect(() => {
    let here = true;
    const wait = setTimeout(() => { apiClient.get(`${url}/entries`, { params: { page, ...(state ? { state } : {}), ...(q.trim() ? { q: q.trim() } : {}) } }).then(({ data }) => { if (here) { setList(data); setError(""); } }).catch((cause) => { if (here) setError(message(cause)); }); }, q ? 300 : 0);
    return () => { here = false; clearTimeout(wait); };
  }, [url, state, q, page, sold, owed, refunded]);
  const pick = (next: Entry["state"] | "") => { setState(next); setPage(1); };
  return (
    <>
      <div className={css.seats}>
        <div aria-hidden>{all ? <><i data-kind="sold" style={{ flexGrow: sold }} /><i data-kind="wait" style={{ flexGrow: waiting }} /><i style={{ flexGrow: left ?? 0 }} /></> : null}</div>
        <p><span data-kind="sold"><b>{n(sold)}</b> sold</span><span data-kind="wait"><b>{n(waiting)}</b> being paid for</span><span><b>{left == null ? "Not set" : n(left)}</b>{left == null ? "" : " left"}</span></p>
      </div>
      {sales.calledOff ? null : <Day url={url} selling={selling} />}
      <Note bad text={error} onClose={() => setError("")} />
      {sold + owed + refunded || q ? <>
        <div className={css.states} role="group" aria-label="Entries">
          <button type="button" aria-pressed={!state} onClick={() => pick("")}>All<small>{n(sold + owed + refunded)}</small></button>
          {([["VALID", sold], ["OWED", owed], ["REFUNDED", refunded]] as const).filter(([, count]) => count).map(([key, count]) => <button key={key} type="button" aria-pressed={state === key} onClick={() => pick(key)}>{STATE[key][0]}<small>{n(count)}</small></button>)}
          <div className={css.seek}><Find value={q} onChange={(value) => { setQ(value); setPage(1); }} hint="Name or ticket code" /></div>
        </div>
        {!list ? <Waiting label="Loading entries" /> : list.items.length ? <table className={css.table}>
          <thead><tr><th>Runner</th><th>Ticket</th><th>Shirt</th><th>Sleeps at</th><th>Paid</th><th>Entry</th></tr></thead>
          <tbody>{list.items.map((e) => <tr key={e.code}><td><b>{e.name}</b><small>{e.phone}</small></td><td className={css.num}>{e.code}</td><td>{e.shirt}</td><td>{e.stay}</td><td className={css.num}>{when(e.paidAt)}</td><td data-answer=""><span className={css.say} data-state={STATE[e.state][1]}>{STATE[e.state][0]}</span>{e.why ? <small>{WHY[e.why] ?? ""}</small> : null}</td></tr>)}</tbody>
        </table> : <p className={css.empty}>Nobody by that name or code.</p>}
        {list && list.pages > 1 ? <div className={css.turn}><button type="button" aria-label="Page before" disabled={page <= 1} onClick={() => setPage(page - 1)}><ChevronLeft aria-hidden /></button><span>{page} of {list.pages}</span><button type="button" aria-label="Next page" disabled={page >= list.pages} onClick={() => setPage(page + 1)}><ChevronRight aria-hidden /></button></div> : null}
      </> : <div className={css.none}><i aria-hidden><Ticket size={20} /></i><b>No entry sold yet</b><span>{waiting ? "Someone is paying now." : "Runners show here as soon as they pay."}</span></div>}
    </>
  );
}

type Refund = { ref: string; guest: string; runners: string[]; count: number; amount: number; why: string[]; askedAt: string; paid: { method: string | null; reference: string | null; phone: string | null; receipt: string | null; at: string | null } | null };

/** The money was sent outside this page; here only its reference is written down. */
function Sent({ url, refund, onClose, onDone }: { url: string; refund: Refund; onClose: () => void; onDone: () => void }) {
  const [reference, setReference] = useState(""), [busy, setBusy] = useState(false), [error, setError] = useState(""), { keep } = useFinanceRetry();
  const send = async () => {
    setBusy(true); setError("");
    try { await apiClient.post(`${url}/refunds/${refund.ref}`, { reference: reference.trim() }); onDone(); } catch (cause) { if (!keep(cause, () => void send())) setError(message(cause)); setBusy(false); }
  };
  return (
    <SalesDialog title={`${tsh(refund.amount)} to ${refund.guest}`} note={refund.runners.join(", ")} onClose={onClose} footer={<button type="button" className={dialogPrimary} disabled={busy || reference.trim().length < 4} onClick={() => void send()}><Busy on={busy} />It was sent</button>}>
      <Alert text={error} />
      <p className="m-0 text-sm leading-6 text-neutral-700">Send the money first, the way it came{refund.paid ? `: ${[refund.paid.method, refund.paid.phone, refund.paid.reference].filter(Boolean).join(", ")}` : ""}. Then write the new reference here. The guest is told at once.</p>
      <label className={`${dialogLabel} mt-4`}>Reference of the refund<input data-field-focus="" value={reference} maxLength={80} autoComplete="off" onChange={(e) => setReference(e.target.value)} className={`${dialogField} h-10`} /></label>
    </SalesDialog>
  );
}

/** Each kind of money on its own line, with who it belongs to. They are never added together. */
export function Money({ url, sales, onChanged }: { url: string; sales: Sales; onChanged: () => void }) {
  const [refunds, setRefunds] = useState<{ more: number; items: Refund[] } | null>(null), [sending, setSending] = useState<Refund | null>(null), [error, setError] = useState("");
  const { money, stays, goesTo } = sales, to = { EVENT: "The event", CAUSE: "The good cause", NOLSAF: "NoLSAF" }[goesTo.contribution] ?? "The event";
  const load = useCallback(() => apiClient.get(`${url}/refunds`).then(({ data }) => { setRefunds(data); setError(""); }).catch((cause) => setError(message(cause))), [url]);
  useEffect(() => { void load(); }, [load, money.owed]);
  const lines: Array<[string, LucideIcon, number, string]> = [
    ["Entries", Ticket, money.entries, goesTo.entries ?? "The organiser"], ["Owners give", HandHeart, money.contribution, to], ["Owners receive", BedDouble, money.owners, "Paid as usual, after check-in"], ["Commission", ShieldCheck, money.commission, "NoLSAF"], ["Transport", Bus, money.transport, "Drivers and NoLSAF"],
  ];
  return (
    <>
      <ul className={css.money}>{lines.map(([name, Icon, amount, who]) => <li key={name} data-none={!amount || undefined}><i aria-hidden><Icon /></i><span><b>{name}</b><small>{who}</small></span><strong>{tsh(amount)}</strong></li>)}</ul>
      <p className={css.count}><HousePlus aria-hidden />{n(stays.booked)} {stays.booked === 1 ? "stay" : "stays"}, {n(stays.nights)} event {stays.nights === 1 ? "night" : "nights"}{stays.supporters ? `, ${n(stays.supporters)} for supporters only` : ""}{stays.cancelled ? `. ${n(stays.cancelled)} cancelled, not counted here` : ""}.</p>
      <section className={css.back}>
        <h2>Entry money to send back{money.owed ? <b>{tsh(money.owed)}</b> : null}</h2>
        <Note bad text={error} />
        {!refunds ? (error ? null : <Waiting label="Loading refunds" />) : refunds.items.length ? <>
          <table className={css.table}>
            <thead><tr><th>Guest</th><th>Paid with</th><th>Why</th><th>Asked</th><th>Amount</th></tr></thead>
            <tbody>{refunds.items.map((r) => <tr key={r.ref}><td><b>{r.guest}</b><small>{r.runners.join(", ")}</small></td><td>{r.paid ? <>{r.paid.method ?? "Payment"}<small>{[r.paid.phone, r.paid.reference].filter(Boolean).join(", ")}</small></> : "Not found"}</td><td>{r.why.map((why) => WHY[why] ?? "").join(", ")}</td><td className={css.num}>{when(r.askedAt)}</td><td data-answer="" className={css.num}><b>{tsh(r.amount)}</b><button type="button" className={css.go} onClick={() => setSending(r)}>Record it</button></td></tr>)}</tbody>
          </table>
          {refunds.more ? <p className={css.empty}>{n(refunds.more)} more after these.</p> : null}
        </> : <p className={css.empty}>{money.refunded ? `Nothing is waiting. ${tsh(money.refunded)} was sent back so far.` : "Nothing is waiting."}</p>}
      </section>
      {sending ? <Sent url={url} refund={sending} onClose={() => setSending(null)} onDone={() => { setSending(null); void load(); onChanged(); }} /> : null}
    </>
  );
}

/** The permits, as one private PDF. */
export function Permits({ url, onClose, onDone }: { url: string; onClose: () => void; onDone: () => void }) {
  const [file, setFile] = useState<File | null>(null), [busy, setBusy] = useState(false), [error, setError] = useState(""), { keep } = useFinanceRetry();
  const choose = (picked: File | undefined) => { if (!picked) return; if (picked.type !== "application/pdf") setError("Attach the permits as one PDF."); else if (picked.size > 10 * 1024 * 1024) setError("The file is larger than 10 MB."); else { setFile(picked); setError(""); } };
  const send = async () => {
    if (!file) return;
    setBusy(true); setError("");
    const body = new FormData(); body.append("file", file);
    try { await apiClient.post(`${url}/permits`, body); onDone(); } catch (cause) { if (!keep(cause, () => void send())) setError(message(cause)); setBusy(false); }
  };
  return (
    <SalesDialog title="Attach the permits" note="Police, the sports council and the council of the area" onClose={onClose} footer={<button type="button" className={dialogPrimary} disabled={busy || !file} onClick={() => void send()}><Busy on={busy} />Keep the permits</button>}>
      <Alert text={error} />
      <label className={css.file} data-has={file ? "" : undefined}><input type="file" accept="application/pdf" onChange={(e) => { choose(e.target.files?.[0]); e.target.value = ""; }} />{file ? <FileText aria-hidden /> : <Upload aria-hidden />}<span><b>{file ? file.name : "Add the permits"}</b><small>{file ? `${(file.size / 1_048_576).toFixed(1)} MB. Press to choose another` : "All in one PDF, up to 10 MB. Kept private"}</small></span></label>
    </SalesDialog>
  );
}
export function OpenPermits({ url }: { url: string }) {
  const { keep } = useFinanceRetry(), [error, setError] = useState("");
  const open = async () => { try { window.open((await apiClient.get<{ url: string }>(`${url}/permits`)).data.url, "_blank", "noopener"); } catch (cause) { if (!keep(cause, () => void open())) setError(message(cause)); } };
  return <button type="button" className={css.link} onClick={() => void open()}><FileCheck2 aria-hidden />{error || "Open the permits"}</button>;
}

const ACT = {
  open: { path: "open-tickets", title: "Open tickets", act: "Open tickets", says: (s: Sales) => `Runners can pay from now on: ${tsh(s.fee ?? 0)} for one entry, ${n(s.entries.all ?? 0)} for sale. The fee and the last days for guests cannot change after this. More entries can be added.` },
  finish: { path: "finish", title: "Finish this programme", act: "Finish", says: () => "The event is over. Guests stop seeing the programme. Owners who joined keep their part until its last day." },
  off: { path: "call-off", title: "Call the event off", act: "Call it off", says: (s: Sales) => `This cannot be undone. ${s.entries.sold ? `${n(s.entries.sold)} ${s.entries.sold === 1 ? "entry" : "entries"}, ${tsh(s.money.entries)}, must go back to guests in full. ` : ""}Guests choose to keep their stay or cancel it with a full refund. Every owner is paid the full price again.` },
} as const;
export type Act = keyof typeof ACT;
export function Decide({ url, act, sales, onClose, onDone }: { url: string; act: Act; sales: Sales; onClose: () => void; onDone: () => void }) {
  const [reason, setReason] = useState(""), [busy, setBusy] = useState(false), [error, setError] = useState(""), { keep } = useFinanceRetry(), { path, title, act: word, says } = ACT[act], off = act === "off";
  const send = async () => {
    setBusy(true); setError("");
    try { await apiClient.post(`${url}/${path}`, off ? { reason: reason.trim() } : {}); onDone(); } catch (cause) { if (!keep(cause, () => void send())) setError(message(cause)); setBusy(false); }
  };
  return (
    <SalesDialog title={title} onClose={onClose} footer={<button type="button" className={off ? dialogPrimary.replace("bg-[#02665e]", "bg-[#a03a26]").replace("hover:bg-[#01534c]", "hover:bg-[#87301f]") : dialogPrimary} disabled={busy || (off && reason.trim().length < 5)} onClick={() => void send()}>{busy ? <Busy on /> : off ? <Undo2 className="h-3.5 w-3.5" /> : <Send className="h-3.5 w-3.5" />}{word}</button>}>
      <Alert text={error} />
      <p className="m-0 text-sm leading-6 text-neutral-700">{says(sales)}</p>
      {off ? <label className={`${dialogLabel} mt-4`}>Reason guests and owners will read<input data-field-focus="" value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} className={`${dialogField} h-10`} /></label> : null}
    </SalesDialog>
  );
}
