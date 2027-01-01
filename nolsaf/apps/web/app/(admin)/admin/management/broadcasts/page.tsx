"use client";

// Messages the team sent to whole groups of users, and how each one went.

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { BadgePercent, Ban, BellRing, Building2, CalendarClock, Car, Check, ChevronLeft, ChevronRight, Compass, Handshake, Loader2, Megaphone, MessageSquareText, PartyPopper, PenLine, Send, TriangleAlert, Users, type LucideIcon } from "lucide-react";
import Popup from "@/components/ui/Popup";
import apiClient from "@/lib/apiClient";
import { whileVisible } from "@/lib/whileVisible";
import { ListState, Said } from "../../disbursements/_components/DeskBits";
import { eatDate, eatTime, whatWentWrong } from "../../disbursements/_components/payoutWords";
import desk from "../../disbursements/_components/desk.module.css";
import { GROUPS, KINDS, number, placeName, REASONS, toWhom, type Detail, type Group, type Kind, type Message, type Reason, type State } from "./words";
import css from "./broadcasts.module.css";

type Page = { items: Message[]; total: number; page: number; pageSize: number; counts: Partial<Record<State, number>> };
const STOPS: Array<{ key: State; name: string; Icon: LucideIcon }> = [{ key: "SCHEDULED", name: "Waiting", Icon: CalendarClock }, { key: "SENDING", name: "Sending", Icon: Send }, { key: "SENT", name: "Sent", Icon: Check }, { key: "STOPPED", name: "Stopped", Icon: Ban }];
const KIND_ICON: Record<Kind, LucideIcon> = { GREETING: PartyPopper, NOTICE: Megaphone, OFFER: BadgePercent };
const GROUP_ICON: Record<Group, LucideIcon> = { GUESTS: Users, OWNERS: Building2, DRIVERS: Car, OPERATORS: Compass, PARTNERS: Handshake };
/** The sender looks every 15 seconds, so minutes past the time mean it is not running. */
const isLate = (m: Message) => m.state === "SCHEDULED" && Date.now() - new Date(m.sendAt).getTime() > 3 * 60_000;
/** SMS that have an answer, out of all that should leave. */
const answered = (m: Message) => ({ done: m.result.sent + m.result.failed, all: m.result.sent + m.result.failed + m.result.waiting });

export default function MessagesToUsersPage() {
  const router = useRouter();
  const [state, setState] = useState<State | "">(""), [page, setPage] = useState(1), [data, setData] = useState<Page | null>(null);
  const [loading, setLoading] = useState(true), [cause, setCause] = useState<unknown>(null), [said, setSaid] = useState("");
  const [open, setOpen] = useState<Message | null>(null), [detail, setDetail] = useState<Detail | null>(null), [stopping, setStopping] = useState(false), [busy, setBusy] = useState(false), [wrong, setWrong] = useState("");

  const load = useCallback(async (quiet = false) => {
    if (!quiet) setLoading(true);
    try { const answer = await apiClient.get<Page>("/api/admin/user-messages", { params: { page, state: state || undefined } }); setData(answer.data); setCause(null); }
    catch (error) { if (!quiet) { setData(null); setCause(error); } } finally { setLoading(false); }
  }, [page, state]);
  useEffect(() => { void load(); }, [load]);

  const reference = open?.reference;
  const read = useCallback(async () => {
    if (!reference) return;
    try { const answer = await apiClient.get<Detail>(`/api/admin/user-messages/${reference}`); setDetail(answer.data); setWrong(""); }
    catch (error) { setWrong(whatWentWrong(error, "This message could not be read.")); }
  }, [reference]);
  useEffect(() => { void read(); }, [read]);

  // While something is on its way the figures move by themselves.
  const moving = Boolean(data?.counts.SENDING || data?.counts.SCHEDULED);
  useEffect(() => moving ? whileVisible(() => Promise.all([load(true), read()]).then(() => undefined), 15_000) : undefined, [moving, load, read]);

  const pick = (next: State | "") => { setData((now) => now && { ...now, items: [] }); setLoading(true); setPage(1); setState(next); };
  const show = (message: Message) => { setOpen(message); setDetail(null); setStopping(false); setWrong(""); setSaid(""); };
  const stop = async () => {
    if (!open) return;
    setBusy(true); setWrong("");
    try { await apiClient.post(`/api/admin/user-messages/${open.reference}/stop`); setSaid(`"${open.title}" is stopped. Nobody else gets it.`); setOpen(null); await load(); }
    catch (error) { setWrong(whatWentWrong(error, "The message could not be stopped.")); } finally { setBusy(false); }
  };

  const all = Object.values(data?.counts ?? {}).reduce((sum, one) => sum + (one ?? 0), 0), pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;
  const shown = detail ?? open, going = shown?.state === "SCHEDULED" || shown?.state === "SENDING", figures = shown ? answered(shown) : null;
  const at = (time: string) => `${eatDate(time)}, ${eatTime(time)}`;
  const gate = !shown ? null : isLate(shown) ? { key: "LATE", name: "Late", time: `It was due ${at(shown.sendAt)}`, Icon: TriangleAlert }
    : { key: shown.state, name: shown.state === "SCHEDULED" ? "Goes out" : shown.state === "SENDING" ? "Sending now" : shown.state === "SENT" ? "Sent" : `Stopped${detail?.stoppedBy ? ` by ${detail.stoppedBy}` : ""}`, time: at(shown.state === "SCHEDULED" ? shown.sendAt : shown.finishedAt ?? shown.startedAt ?? shown.sendAt), Icon: STOPS.find((stop) => stop.key === shown.state)!.Icon };
  return (
    <div className={css.page}>
      {said ? <Said onClose={() => setSaid("")}>{said}</Said> : null}
      <section className={css.desk} aria-busy={loading}>
        <header className={`${css.top} ${css.flow}`}>
          <div><h1>Messages to users</h1></div>
          <nav aria-label="Which messages">
            {STOPS.map(({ key, name, Icon }) => { const n = data?.counts[key] ?? 0; return (
              <button key={key} type="button" aria-pressed={state === key} data-state={key} data-branch={key === "SENT" || undefined} data-done={n > 0 || undefined} onClick={() => pick(state === key ? "" : key)}><i><Icon aria-hidden /></i><span><small>{data ? number(n) : "..."}</small><b>{name}</b></span></button>); })}
          </nav>
          <Link className={css.write} href="/admin/management/broadcasts/new"><PenLine aria-hidden /><span>Write<em> a message</em></span></Link>
        </header>
        {state ? <p className={css.only}>Only {STOPS.find((stop) => stop.key === state)!.name.toLowerCase()} messages<button type="button" onClick={() => pick("")}>Show all {number(all)}</button></p> : null}
        {!data?.items.length ? <ListState what="messages" cause={cause} loading={loading} empty={state ? "No messages here." : "Nothing has been sent yet."} onRetry={load} /> : <>
          <table className={css.sent}>
            <thead><tr><th>Message</th><th>To</th><th>Reaches</th><th>Goes out</th><th>Now</th></tr></thead>
            <tbody>{data.items.map((m) => { const sms = answered(m), Icon = KIND_ICON[m.kind], off = isLate(m), step = m.state === "SCHEDULED" ? 1 : m.state === "SENDING" ? 2 : 3; return (
              <tr key={m.reference} onClick={() => show(m)}>
                <td><div className={css.what}><i><Icon aria-hidden /></i><p><button type="button" onClick={(event) => { event.stopPropagation(); show(m); }}>{m.title}</button><small>{KINDS[m.kind].name}{m.by ? ` by ${m.by}` : ""}</small></p></div></td>
                <td><div className={css.groups}>{m.groups.map((group) => { const Face = GROUP_ICON[group]; return <i key={group}><Face aria-hidden /></i>; })}<span>{toWhom(m)}</span></div></td>
                <td><ul className={css.ways}>
                  {m.inApp ? <li><BellRing aria-hidden /><b>{number(m.state === "SCHEDULED" ? m.expected : m.result.inApp)}</b>in the app</li> : null}
                  {m.smsText ? <li><MessageSquareText aria-hidden />{m.startedAt ? <><b>{number(m.result.sent)}</b>of {number(sms.all)} SMS</> : <><b>{number(m.expectedSms)}</b>SMS</>}{m.result.failed ? <em>{number(m.result.failed)} failed</em> : null}</li> : null}
                </ul></td>
                <td>{eatDate(m.sendAt)}<small>{eatTime(m.sendAt)}</small></td>
                <td><div className={css.state} data-state={off ? "LATE" : m.state}><span aria-hidden>{[1, 2, 3].map((n) => <i key={n} data-on={n <= step || undefined} />)}</span><b>{off ? "Late" : STOPS.find((stop) => stop.key === m.state)!.name}</b></div></td>
              </tr>); })}</tbody>
          </table>
          {pages > 1 ? <div className={desk.pager}><span>{number(data.total)} messages</span><button type="button" aria-label="Newer messages" disabled={page <= 1 || loading} onClick={() => setPage(page - 1)}><ChevronLeft aria-hidden /></button><b>{page} of {pages}</b><button type="button" aria-label="Older messages" disabled={page >= pages || loading} onClick={() => setPage(page + 1)}><ChevronRight aria-hidden /></button></div> : null}
        </>}
      </section>

      <Popup open={Boolean(open)} busy={busy} onClose={() => setOpen(null)} title={shown?.title ?? ""} note={shown ? `${KINDS[shown.kind].name}${shown.by ? ` by ${shown.by}` : ""}${shown.region ? `, ${placeName(shown.region)}` : ""}` : ""}
        foot={<div className={css.go}>
          {wrong ? <p className={css.wrong} role="alert">{wrong}</p> : null}
          {!going ? <button type="button" className={css.calm} onClick={() => router.push("/admin/management/broadcasts/new")}><PenLine aria-hidden />Write another</button>
            : !stopping ? <button type="button" className={css.calm} data-stop onClick={() => setStopping(true)}><Ban aria-hidden />Stop this message</button>
            : <><p className={css.ask}>{shown?.startedAt ? "People who already got it keep it. Nobody else gets it." : "Nobody will get it."}</p><div className={css.two}><button type="button" className={css.calm} disabled={busy} onClick={() => setStopping(false)}>Let it go on</button><button type="button" className={css.calm} data-stop data-sure disabled={busy} onClick={() => void stop()}>{busy ? <Loader2 className={css.turn} aria-hidden /> : null}Yes, stop it</button></div></>}
        </div>}>
        {shown && figures && gate ? (
          <div className={css.road} data-state={gate.key}>
            <div className={css.parcel}>
              {shown.inApp ? <div className={css.note}><BellRing aria-hidden /><p><b>{shown.title}</b><span>{shown.body}</span></p></div> : null}
              {shown.smsText ? <p className={css.sms}>{shown.smsText}</p> : null}
            </div>
            <i className={css.wire} aria-hidden />
            <p className={css.gate}><i><gate.Icon aria-hidden /></i><span><b>{gate.name}</b><small>{gate.time}</small></span></p>
            <ul className={css.tree}>{shown.groups.map((group) => { const Face = GROUP_ICON[group], n = detail?.reached[group]; return <li key={group}><b>{shown.startedAt && detail ? number(n ?? 0) : <Face aria-hidden />}</b><span>{GROUPS[group]}</span></li>; })}</ul>
            {gate.key === "LATE" ? <p className={css.late} role="status">The sender is not running. This goes out as soon as it starts again.</p> : null}
            {!shown.startedAt ? <p className={css.facts}><span><Users aria-hidden /><b>{number(shown.expected)}</b>{shown.expected === 1 ? "person" : "people"}</span>{shown.inApp ? <span><BellRing aria-hidden />In the app</span> : null}{shown.smsText ? <span><MessageSquareText aria-hidden /><b>{number(shown.expectedSms)}</b>SMS</span> : null}</p> : <>
              {shown.smsText && figures.all ? <div className={css.bar} aria-hidden>{([["sent", shown.result.sent], ["failed", shown.result.failed], ["waiting", shown.result.waiting]] as const).map(([part, n]) => n ? <i key={part} data-part={part} style={{ flexGrow: n }} /> : null)}</div> : null}
              <p className={css.facts}>
                {shown.inApp ? <span><BellRing aria-hidden /><b>{number(shown.result.inApp)}</b>in the app</span> : null}
                {shown.smsText ? <span data-part="sent"><em /><b>{number(shown.result.sent)}</b>SMS sent</span> : null}
                {shown.result.failed ? <span data-part="failed"><em /><b>{number(shown.result.failed)}</b>failed</span> : null}
                {shown.result.waiting ? <span data-part="waiting"><em /><b>{number(shown.result.waiting)}</b>to go</span> : null}
              </p>
              {detail && shown.smsText && Object.keys(detail.reasons).length ? <ul className={`${css.left} ${css.without}`}>{(Object.entries(detail.reasons) as Array<[Reason, number]>).map(([why, n]) => <li key={why}>No SMS: {REASONS[why] ?? "other"}<b>{number(n)}</b></li>)}</ul> : null}
            </>}
          </div>
        ) : null}
      </Popup>
    </div>
  );
}
