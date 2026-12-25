"use client";

// Every guest who should have a check-in code and does not: reported by the
// guest, or asked for by the owner. The line breaks where they are stuck.

import { Fragment, useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { ArrowLeft, ChevronLeft, ChevronRight, Loader2, RefreshCw, Search, X } from "lucide-react";
import Road, { RoadNames } from "@/components/bookings/Road";
import PageProblem from "@/components/ui/PageProblem";
import apiClient from "@/lib/apiClient";
import { actsOf, doneInWords, isLate, problemOf, recordOf, waited, whyInWords, type Act, type Waiting } from "@/lib/codeQueue";
import css from "./queue.module.css";

type Tab = "NEEDS" | "PROOF" | "SENT" | "CLOSED";
type Data = { items: Waiting[]; total: number; counts: Record<Tab, number>; week: number; pending: boolean };
const TABS: Array<[Tab, string]> = [["NEEDS", "Needs you"], ["PROOF", "Needs proof"], ["SENT", "Sent"], ["CLOSED", "Closed"]];
const EMPTY: Record<Tab, string> = { NEEDS: "No guest is waiting for a code", PROOF: "No report needs proof", SENT: "No code was sent yet", CLOSED: "Nothing was closed" };
const SIZE = 15;
const tsh = (value: number) => `TSh ${Math.round(value).toLocaleString("en-US")}`;
const day = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "Africa/Dar_es_Salaam" });
const key = (one: Waiting) => `${one.kind}${one.key}`;

/** An owner's request: sending may correct the guest's phone; closing needs a reason. */
function AskForm({ one, mode, busy, onSend, onCancel }: { one: Waiting; mode: "SEND" | "CLOSE"; busy: boolean; onSend: (body: object) => void; onCancel: () => void }) {
  const [phone, setPhone] = useState(""), [note, setNote] = useState("");
  const send = (event: FormEvent) => { event.preventDefault(); onSend(mode === "SEND" ? { phone: phone.trim() || undefined, note: note.trim() || undefined } : { note: note.trim() }); };
  return (
    <form className={css.form} onSubmit={send}>
      {mode === "SEND" ? <label>Right phone, if the saved one is wrong{one.phone ? ` (${one.phone})` : ""}<input autoFocus value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" maxLength={40} placeholder="0712 345 678" /></label> : null}
      <label>{mode === "SEND" ? "How you checked the guest" : "Why, the owner sees this"}<input autoFocus={mode === "CLOSE"} value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} placeholder={mode === "SEND" ? "Optional" : "The guest already has the code"} /></label>
      <button type="submit" className={css.go} disabled={busy || (mode === "CLOSE" && note.trim().length < 3)}>{busy ? <Loader2 className={css.spin} aria-hidden /> : null}{mode === "SEND" ? "Send to the guest" : "Close the request"}</button>
      <button type="button" disabled={busy} onClick={onCancel}>Cancel</button>
    </form>
  );
}

export default function WaitingForACodePage() {
  const [tab, setTab] = useState<Tab>("NEEDS");
  const [page, setPage] = useState(1);
  const [typed, setTyped] = useState("");
  const [q, setQ] = useState("");
  const [data, setData] = useState<Data | null>(null);
  const [failed, setFailed] = useState<unknown>(null);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState<string | null>(null);
  const [form, setForm] = useState<"SEND" | "CLOSE" | null>(null);
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<{ text: string; bad?: boolean } | null>(null);
  const asked = useRef(0);

  const load = useCallback(async () => {
    const mine = ++asked.current;
    setLoading(true);
    try {
      const { data: got } = await apiClient.get<Data>("/api/admin/code-queue", { params: { tab, page, pageSize: SIZE, q: q || undefined } });
      if (mine !== asked.current) return;
      setData(got); setFailed(null);
      if (page > 1 && !got.items.length) setPage(page - 1);
    } catch (cause) { if (mine === asked.current) setFailed(cause); }
    finally { if (mine === asked.current) setLoading(false); }
  }, [tab, page, q]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => { const next = typed.trim(); if (next === q) return; const wait = setTimeout(() => { setQ(next); setPage(1); }, 300); return () => clearTimeout(wait); }, [typed, q]);

  const shut = () => { setOpen(null); setForm(null); setSaid(null); };
  const go = (next: Tab) => { setTab(next); setPage(1); setData((old) => (old ? { ...old, items: [], total: 0 } : old)); setLoading(true); shut(); };
  const run = async (one: Waiting, act: Act, body: object = {}) => {
    if ((act === "SEND" || act === "CLOSE") && !form) { setForm(act); setSaid(null); return; }
    setBusy(true); setSaid(null);
    const path = one.kind === "CASE" ? `booking-payment-cases/${encodeURIComponent(one.key)}/${act}` : `guest-code-requests/${one.key}/${act === "SEND" ? "resend" : "reject"}`;
    try { const { data: got } = await apiClient.post(`/api/admin/${path}`, body); setForm(null); setSaid({ text: doneInWords(act, got) }); }
    catch (cause) { setSaid({ text: problemOf(cause), bad: true }); }
    finally { setBusy(false); void load(); }
  };

  const items = data?.items ?? [], pages = Math.max(1, Math.ceil((data?.total ?? 0) / SIZE)), done = tab === "SENT" || tab === "CLOSED";
  // Settled rows leave the list, so what was done is then said above it.
  const inRow = items.some((one) => key(one) === open);
  const words = said ? <p className={css.said} data-bad={said.bad || undefined} role={said.bad ? "alert" : "status"}>{said.text}</p> : null;

  return (
    <div className={css.page}>
      <Link href="/admin/bookings" className={css.back}><ArrowLeft aria-hidden />Bookings</Link>
      <header className={css.head}>
        <h1>Waiting for a code</h1>
        <label><Search aria-hidden /><input value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="Guest, place or case" aria-label="Search guests" />{typed ? <button type="button" aria-label="Clear search" onClick={() => setTyped("")}><X aria-hidden /></button> : null}</label>
        <button type="button" onClick={() => void load()} aria-label="Load again" title="Load again"><RefreshCw className={loading ? css.spin : undefined} aria-hidden /></button>
      </header>

      <section className={css.card} aria-label="Guests waiting for a code">
        <div className={css.tabs} role="group" aria-label="Show">
          {TABS.map(([name, label]) => { const count = data?.counts[name] ?? 0; return <button key={name} type="button" aria-pressed={tab === name} data-need={name === "NEEDS" && count ? "" : undefined} onClick={() => go(name)}>{label}<small>{count.toLocaleString("en-US")}</small></button>; })}
        </div>
        {words && !inRow ? <div className={css.above}>{words}</div> : null}
        {data?.pending ? <p className={css.above}>Part of this list is not set up on this database yet, so some guests may be missing.</p> : null}
        {failed && !items.length ? <PageProblem what="list" title="The list did not open" cause={failed} onRetry={load} compact />
          : !items.length && loading ? <p className={css.wait} role="status"><Loader2 className={css.spin} aria-hidden />Looking for guests</p>
          : !items.length ? (
            <div className={css.calm}>
              {tab === "NEEDS" && !q ? <Road stop={4} named /> : null}
              <b>{q ? "No guest matches" : EMPTY[tab]}</b>
              {q ? <button type="button" onClick={() => { setTyped(""); setQ(""); }}>Clear the search</button> : tab === "NEEDS" && data?.week ? <span>{data.week} {data.week === 1 ? "code" : "codes"} sent in the last 7 days</span> : null}
            </div>
          ) : (
            <>
              <div className={css.top}><span /><RoadNames /><span>{done ? "Done" : "Waiting"}</span></div>
              <ul className={css.rows} aria-busy={loading}>
                {items.map((one) => {
                  const mine = open === key(one), acts = actsOf(one.why), late = !done && isLate(one.at);
                  return (
                    <li key={key(one)} data-open={mine || undefined}>
                      <button type="button" aria-expanded={mine} onClick={() => { shut(); if (!mine) setOpen(key(one)); }}>
                        <span><b>{one.guest ?? "Guest not named"}</b><small>{one.place}, {tsh(one.amount)}</small></span>
                        <Road stop={one.stop} look={one.why === "WORKING" ? "busy" : tab === "CLOSED" ? "closed" : "stuck"} />
                        <time dateTime={one.doneAt ?? one.at} data-late={late || undefined}>{done ? day(one.doneAt ?? one.at) : waited(one.at)}</time>
                      </button>
                      {mine ? (
                        <div className={css.more}>
                          <p>{whyInWords(one)}</p>
                          <small>Stay {day(one.checkIn)} to {day(one.checkOut)}{one.by ? `, done by ${one.by}` : ""}{one.note && one.why === "SENT" ? `, note: ${one.note}` : ""}</small>
                          {words}
                          {form ? <AskForm key={form} one={one} mode={form} busy={busy} onSend={(body) => void run(one, form, body)} onCancel={() => { setForm(null); setSaid(null); }} /> : (
                            <div className={css.acts}>
                              {acts.map(({ act, label }, i) => <Fragment key={act}><button type="button" className={i ? undefined : css.go} disabled={busy} onClick={() => void run(one, act)}>{busy && !i ? <Loader2 className={css.spin} aria-hidden /> : null}{label}</button></Fragment>)}
                              <Link href={recordOf(one)} className={acts.length || done ? undefined : css.go}>Full record</Link>
                            </div>
                          )}
                        </div>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            </>
          )}
        {pages > 1 && items.length ? (
          <nav className={css.pager} aria-label="Pages">
            <span>{(page - 1) * SIZE + 1} to {Math.min(page * SIZE, data!.total)} of {data!.total.toLocaleString("en-US")}</span>
            <button type="button" aria-label="Previous page" disabled={page === 1} onClick={() => { shut(); setPage(page - 1); }}><ChevronLeft aria-hidden /></button><b>{page} / {pages}</b><button type="button" aria-label="Next page" disabled={page >= pages} onClick={() => { shut(); setPage(page + 1); }}><ChevronRight aria-hidden /></button>
          </nav>
        ) : null}
      </section>
    </div>
  );
}
