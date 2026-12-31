"use client";

/**
 * Programmes: sponsored events where NoLSAF sells the stay and the entry in one
 * payment (docs/SPONSORED_EVENTS_STRATEGY.md). It gathers owners who want to
 * host, then the owners who accept the terms once a sponsor has signed, then it
 * sells entries. No money moves here; refunds are only written down.
 */
import { useCallback, useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { CalendarRange, FileSignature, Flag, HousePlus, Loader2, Megaphone, Plus, Sprout, Ticket, Users } from "lucide-react";
import SalesCard, { Note, SalesLead, Waiting } from "@/components/admin/sales/SalesCard";
import SalesDialog, { dialogField, dialogLabel, dialogPrimary } from "@/components/sales/SalesDialog";
import pay from "@/components/owner-payouts/owner-payouts.module.css";
import apiClient from "@/lib/apiClient";
import { useFinanceRetry } from "@/lib/useFinanceRetry";
import { BeforeJoining, BeforeTickets } from "./Checks";
import Community from "./Community";
import Invite from "./Invite";
import { type Act, Decide, Entries, Money, OpenPermits, Permits } from "./Sales";
import Meeting from "./Meeting";
import Owners from "./Owners";
import Result from "./Result";
import Route from "./Route";
import SetUp from "./SetUp";
import Sponsors from "./Sponsors";
import { inWords, n, places, totals, tsh, type Host, type List, type Programme, type Sales, type Status } from "./model";
import { useEvents } from "../EventsWorkspace";
import { type Part, PROGRAMMES, keepProgramme, keptProgramme, partOf } from "./parts";
import css from "./programmes.module.css";

const URL = "/api/admin/sales/programmes";
const message = (cause: any) => cause?.response?.data?.error || "That did not work. Please try again.";
export const WAY = [["Getting ready", Sprout], ["Owners answering", Users], ["Owners joining", FileSignature], ["Tickets", Ticket], ["Event", Flag]] as const;
export const STOP: Record<Status, number> = { PREPARING: 0, INVITING: 1, JOINING: 2, SELLING: 3, CLOSED: -1 };

export function NewProgramme({ list, onClose, onMade }: { list: List; onClose: () => void; onMade: (key: string) => void }) {
  const [event, setEvent] = useState(list.events[0]?.key ?? ""), [title, setTitle] = useState("");
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  const save = async () => {
    setBusy(true); setError("");
    try { onMade((await apiClient.post<{ key: string }>(URL, { event, title: title.trim() })).data.key); } catch (cause) { setError(message(cause)); setBusy(false); }
  };
  return (
    <SalesDialog title="New programme" note="One event, its owners and its sponsors" onClose={onClose} footer={<button type="button" className={dialogPrimary} disabled={busy || !event || title.trim().length < 3} onClick={() => void save()}>{busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}Create</button>}>
      {error ? <p role="alert" className="m-0 mb-3 rounded-md bg-rose-50 px-3 py-2 text-[13px] text-rose-800">{error}</p> : null}
      {list.events.length ? (
        <div className="grid gap-4">
          <label className={dialogLabel}>Event<select value={event} onChange={(e) => setEvent(e.target.value)} className={`${dialogField} h-10`}>{list.events.map((e) => <option key={e.key} value={e.key}>{[e.name, e.where, e.dates].filter(Boolean).join(", ")}</option>)}</select></label>
          <label className={dialogLabel}>Title for owners<input data-field-focus="" value={title} maxLength={120} placeholder="TEMBEA USHINDE" onChange={(e) => setTitle(e.target.value)} className={`${dialogField} h-10`} /></label>
          <p className="m-0 text-[12.5px] leading-5 text-neutral-600">Leave the sponsor out of the title until the contract is signed.</p>
        </div>
      ) : <p className="m-0 text-sm leading-6 text-neutral-700">Add the event under Event pages or Coming next first, then come back.</p>}
    </SalesDialog>
  );
}

/** Ends one place's part. Its payouts go back to the owner's usual account. */
function TakeOut({ data, host, onClose, onDone }: { data: Programme; host: Host; onClose: () => void; onDone: () => void }) {
  const [reason, setReason] = useState(""), [busy, setBusy] = useState(false), [error, setError] = useState(""), { keep } = useFinanceRetry();
  const send = async () => {
    setBusy(true); setError("");
    try { await apiClient.post(`${URL}/${data.programme.key}/owners/${host.ref}/remove`, { reason: reason.trim() }); onDone(); } catch (cause) { if (!keep(cause, () => void send())) setError(message(cause)); setBusy(false); }
  };
  return (
    <SalesDialog title={`Take out ${host.title}`} note={data.programme.title} onClose={onClose} footer={<button type="button" className={dialogPrimary} disabled={busy || reason.trim().length < 5} onClick={() => void send()}>{busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}Take out</button>}>
      {error ? <p role="alert" className="m-0 mb-3 rounded-md bg-rose-50 px-3 py-2 text-[13px] text-rose-800">{error}</p> : null}
      <p className="m-0 text-sm leading-6 text-neutral-700">The owner is told the reason, and is paid to their usual account again. This place cannot join this programme a second time.</p>
      <label className={`${dialogLabel} mt-4`}>Reason the owner will read<input data-field-focus="" value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} className={`${dialogField} h-10`} /></label>
    </SalesDialog>
  );
}

/** Opening tells owners and partners; stopping needs a reason. */
function Change({ data, to, onClose, onDone }: { data: Programme; to: Status; onClose: () => void; onDone: () => void }) {
  const from = data.programme.status, joining = to === "JOINING", opening = to === "INVITING" && from === "PREPARING", back = to === "PREPARING" || (to === "INVITING" && from === "JOINING"), askWhy = !joining && (from === "INVITING" || from === "JOINING");
  const joined = data.owners.filter((o) => o.state === "JOINED").length, { keep } = useFinanceRetry();
  const [reason, setReason] = useState(""), [tell, setTell] = useState(!data.programme.invitedAt), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const send = async () => {
    setBusy(true); setError("");
    try { await apiClient.post(`${URL}/${data.programme.key}/status`, { to, ...(askWhy ? { reason: reason.trim() } : {}), tellPartners: opening && tell }); onDone(); } catch (cause) { if (!keep(cause, () => void send())) setError(message(cause)); setBusy(false); }
  };
  const act = joining ? "Open joining" : opening ? "Open to owners" : back ? "Pause" : "Close";
  return (
    <SalesDialog title={joining ? "Let owners join" : opening ? "Open to owners" : back ? (from === "JOINING" ? "Pause joining" : askWhy ? "Pause this programme" : "Prepare it again") : "Close this programme"} note={data.programme.title} onClose={onClose}
      footer={<button type="button" className={dialogPrimary} disabled={busy || (askWhy && reason.trim().length < 5)} onClick={() => void send()}>{busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}{back && !askWhy ? "Prepare again" : act}</button>}>
      {error ? <p role="alert" className="m-0 mb-3 rounded-md bg-rose-50 px-3 py-2 text-[13px] text-rose-800">{error}</p> : null}
      <p className="m-0 text-sm leading-6 text-neutral-700">{joining ? `Owners who said yes are told that the terms are ready. They can accept until ${inWords(data.programme.joinBy)}. The title, the percents, the rooms and the months cannot change after this.` : from === "JOINING" ? (back ? "Nobody has joined yet. Owners go back to saying only if they want to host." : joined ? `${places(joined)} ${joined === 1 ? "has" : "have"} joined. Closing ends their part, tells each owner the reason, and pays them to their usual account again.` : "Owners and partners stop seeing it at once. Answers already given are kept.") : opening ? "Owners near the event can say if they want to host. Their answer binds nobody." : back && !askWhy ? "Owners see nothing until you open it again." : "Owners and partners stop seeing it at once. Answers already given are kept."}</p>
      {opening && !data.programme.invitedAt ? <label className="mt-4 flex cursor-pointer items-center gap-2.5 text-sm text-neutral-800"><input type="checkbox" checked={tell} onChange={(e) => setTell(e.target.checked)} className="h-4 w-4 accent-[#02665e]" />Tell sales partners now</label> : null}
      {askWhy ? <label className={`${dialogLabel} mt-4`}>Reason<input data-field-focus="" value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} className={`${dialogField} h-10`} /></label> : null}
    </SalesDialog>
  );
}

/** What a page holds later, said before it is there. */
const LATER: Partial<Record<Part, string>> = { entries: "Entries show here once tickets are on sale.", money: "Money shows here once tickets are on sale.", result: "Results show here once tickets are on sale.", route: "Payouts show here once an owner has joined.", meeting: "The sponsor meeting is done. Tickets are on sale." };

/** One programme, on the page asked for in the address. */
export default function ProgrammeDesk() {
  const [list, setList] = useState<List | null>(null), [key, setKey] = useState(""), [data, setData] = useState<Programme | null>(null);
  const [loading, setLoading] = useState(true), [error, setError] = useState("");
  const [popup, setPopup] = useState<"new" | "invite" | "permits" | Status | Host | null>(null), [act, setAct] = useState<Act | null>(null), [sales, setSales] = useState<Sales | null>(null);
  const tab = partOf(usePathname()), router = useRouter(), { openEvent } = useEvents(), setTab = useCallback((part: Part) => router.push(`${PROGRAMMES}/${part}`), [router]);
  const close = useCallback(() => setPopup(null), []);

  const load = useCallback(async (want?: string) => {
    setLoading(true); setError("");
    try {
      const { data: all } = await apiClient.get<List>(URL), chosen = all.programmes.find((p) => p.key === want)?.key ?? all.programmes[0]?.key ?? "";
      const one = chosen ? (await apiClient.get<Programme>(`${URL}/${chosen}`)).data : null;
      const figures = one && (one.programme.status === "JOINING" || one.programme.sellingAt) ? (await apiClient.get<Sales>(`${URL}/${chosen}/sales`)).data : null;
      if (chosen) keepProgramme(chosen);
      setList(all); setKey(chosen); setData(one); setSales(figures);
    } catch (cause) { setError(message(cause)); } finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(keptProgramme()); }, [load]);
  // An owner's yes appears without a refresh.
  useEffect(() => {
    const news = (event: Event) => { const { template, kind } = (event as CustomEvent<{ template?: string; kind?: string }>).detail ?? {}; if (["event_programme_host", "event_programme_joined", "event_entry_refund", "event_route_down", "event_route_ended", "event_rooms_short"].includes(String(template ?? kind))) void load(key); };
    window.addEventListener("nols:admin-notification", news);
    return () => window.removeEventListener("nols:admin-notification", news);
  }, [load, key]);

  const save = async (path: string, body: unknown): Promise<string | null> => { try { await apiClient.put(`${URL}/${key}${path}`, body); await load(key); return null; } catch (cause) { return message(cause); } };
  const t = data ? totals(data.owners, data.programme.settings.levels[0]) : null, status = data?.programme.status, now = status ? STOP[status] : 0;
  const sold = data?.programme.sellingAt ? sales : null;
  /** Pages with nothing to show at this point of the programme. */
  const early = new Set<Part>([...(sold ? ["meeting"] : ["entries", "money", "result"]), ...(sold || data?.owners.some((o) => o.state === "JOINED") ? [] : ["route"])] as Part[]);

  return (
    <div className="min-w-0">
      {list?.programmes.length ? <div className={css.pick} role="group" aria-label="Programmes">{list.programmes.length > 1 ? list.programmes.map((p) => <button key={p.key} type="button" aria-pressed={p.key === key} onClick={() => void load(p.key)}>{p.title}</button>) : null}{data ? <button type="button" onClick={() => openEvent(data.event.key)}><CalendarRange aria-hidden />Its event</button> : null}<button type="button" onClick={() => setPopup("new")}><Plus aria-hidden />New programme</button></div> : null}
      <SalesCard title={data?.programme.title ?? "Strategic Programmes"} says={data ? [data.event.where, data.event.dates].filter(Boolean).join(", ") : "The stay and the entry in one payment, with a sponsor"} onRefresh={() => void load(key)} loading={loading}>
        <Note bad text={error} onClose={() => setError("")} />
        {!list ? (loading ? <Waiting label="Loading programmes" /> : null) : !data || !t ? (
          <div className={css.none}><i aria-hidden><Sprout size={20} /></i><b>No programme yet</b><span>Choose an event, ask its owners, then take their yes to a sponsor.</span><button type="button" className={pay.go} onClick={() => setPopup("new")}><Plus aria-hidden />New programme</button></div>
        ) : (
          <>
            {sold ? (
              <SalesLead label={sold.calledOff ? "Called off" : status === "SELLING" ? "Entries sold" : "Finished"} big={`${n(sold.entries.sold)} of ${n(sold.entries.all ?? 0)}`} warm={sold.entries.owed > 0}
                says={sold.calledOff ? `${sold.calledOff.reason ?? "The event will not happen"}. ${sold.entries.owed ? `${n(sold.entries.owed)} to send back.` : "Every entry was sent back."}` : [sold.entries.waiting ? `${n(sold.entries.waiting)} being paid for now` : null, sold.entries.owed ? `${n(sold.entries.owed)} to send back` : null, `${places(sold.joined)} in the event`].filter(Boolean).join(", ")}>
                {sold.permits?.hasFile ? <OpenPermits url={`${URL}/${key}`} /> : null}
                {status === "SELLING" ? sold.over ? <button type="button" className={pay.go} onClick={() => setAct("finish")}><Flag aria-hidden />Finish</button> : <button type="button" className={pay.ghost} onClick={() => setAct("off")}>Call it off</button> : null}
              </SalesLead>
            ) : <SalesLead label={status === "JOINING" ? "Joined" : "Want to host"} big={`${n(status === "JOINING" ? t.joined : t.hosts)} of ${places(data.programme.settings.wanted)}`} warm={Boolean(data.stopped) && status === "PREPARING"}
              says={status === "JOINING" ? (data.joining ? `Owners can accept the terms until ${inWords(data.programme.joinBy)}${t.hosts > t.joined ? `. ${n(t.hosts - t.joined)} more said yes` : ""}` : "Joining is closed.") : status === "CLOSED" ? "Closed. Owners do not see it." : data.stopped ? data.stopped : t.hosts ? `${n(t.rooms)} ${t.rooms === 1 ? "room" : "rooms"}${t.night ? `, worth ${tsh(t.night)} a night when full` : ""}` : status === "INVITING" ? "Owners can answer now." : "Ready to open to owners."}>
              {status === "INVITING" ? <><button type="button" className={pay.ghost} onClick={() => setPopup("PREPARING")}>Pause</button><button type="button" className={pay.go} onClick={() => setPopup("invite")}><HousePlus aria-hidden />Invite owners</button>{data.checks.every((c) => c.done) ? <button type="button" className={pay.go} onClick={() => setPopup("JOINING")}><FileSignature aria-hidden />Open joining</button> : null}</>
                : status === "JOINING" ? <><button type="button" className={pay.ghost} onClick={() => setPopup("CLOSED")}>Close</button>{t.joined ? null : <button type="button" className={pay.ghost} onClick={() => setPopup("INVITING")}>Pause</button>}{data.joining ? <button type="button" className={pay.go} onClick={() => setPopup("invite")}><HousePlus aria-hidden />Invite owners</button> : null}{sales?.checks.every((c) => c.done) ? <button type="button" className={pay.go} onClick={() => setAct("open")}><Ticket aria-hidden />Open tickets</button> : null}</>
                : status === "PREPARING" ? <><button type="button" className={pay.ghost} onClick={() => setPopup("CLOSED")}>Close</button><button type="button" className={pay.go} disabled={Boolean(data.stopped)} onClick={() => setPopup("INVITING")}><Megaphone aria-hidden />Open to owners</button></>
                : <button type="button" className={pay.ghost} onClick={() => setPopup("PREPARING")}>Prepare it again</button>}
            </SalesLead>}
            <ol className={css.way} aria-label="The way to event day">{WAY.map(([label, Icon], i) => <li key={label} data-done={i < now || undefined} data-now={i === now || undefined} aria-current={i === now ? "step" : undefined}><i aria-hidden><Icon /></i>{label}</li>)}</ol>
            {status === "INVITING" && tab === "owners" ? <BeforeJoining data={data} onOpen={setTab} /> : null}
            {status === "JOINING" && tab === "owners" && sales ? <BeforeTickets data={data} sales={sales} onOpen={setTab} onPermits={() => setPopup("permits")} /> : null}
            {early.has(tab) ? <div className={css.none}><i aria-hidden><Ticket size={20} /></i><b>{tab === "meeting" ? "Done" : "Not yet"}</b><span>{LATER[tab]}</span></div>
              : tab === "entries" && sold ? <Entries url={`${URL}/${key}`} sales={sold} selling={status === "SELLING" && !sold.over} /> : tab === "money" && sold ? <Money url={`${URL}/${key}`} sales={sold} onChanged={() => void load(key)} />
              : tab === "route" ? <Route key={key} url={`${URL}/${key}`} /> : tab === "result" && sold ? <Result key={key} url={`${URL}/${key}`} />
              : tab === "community" ? <Community key={key} url={`${URL}/${key}`} />
              : tab === "owners" ? <Owners data={data} onInvite={() => setPopup("invite")} onTakeOut={setPopup} />
              : tab === "setup" ? <SetUp key={data.programme.key} data={data} fixed={status === "JOINING" || status === "SELLING" || t.joined > 0} selling={status === "SELLING"} onSave={(title, settings, joinBy) => save("", { title, settings, joinBy })} />
              : tab === "sponsors" ? <Sponsors key={data.programme.key} data={data} onSave={(sponsors) => save("/sponsors", { sponsors })} onChanged={() => load(key)} />
              : <Meeting data={data} />}
          </>
        )}
      </SalesCard>
      {popup === "new" && list ? <NewProgramme list={list} onClose={close} onMade={(made) => { close(); setTab("owners"); void load(made); }} /> : null}
      {popup === "permits" && data ? <Permits url={`${URL}/${key}`} onClose={close} onDone={() => { close(); void load(key); }} /> : null}
      {act && sales && data ? <Decide url={`${URL}/${key}`} act={act} sales={sales} onClose={() => setAct(null)} onDone={() => { setAct(null); void load(key); }} /> : null}
      {popup === "invite" && data ? <Invite data={data} onClose={close} onDone={() => void load(key)} /> : null}
      {data && popup && typeof popup === "object" ? <TakeOut data={data} host={popup} onClose={close} onDone={() => { close(); void load(key); }} /> : null}
      {data && typeof popup === "string" && popup !== "new" && popup !== "invite" && popup !== "permits" ? <Change data={data} to={popup} onClose={close} onDone={() => { close(); void load(key); }} /> : null}
    </div>
  );
}
