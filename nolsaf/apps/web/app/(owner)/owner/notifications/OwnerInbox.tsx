"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { ArrowRight, BellDot, Building2, CalendarCheck, CalendarRange, Check, CheckCheck, Inbox, Loader2, MonitorSmartphone, PartyPopper, Trash2, Wallet } from "lucide-react";
import PageProblem from "@/components/ui/PageProblem";
import Popup from "@/components/ui/Popup";
import pay from "@/components/owner-payouts/owner-payouts.module.css";
import { byDay, kindOf, toneOf, topicOf, topics, type Note, type Topic } from "./inboxNotes";
import { notificationDestination } from "./notificationDestination";
import css from "./inbox.module.css";

type Tab = "unread" | "viewed";
type ApiNote = Omit<Note, "id" | "meta"> & { id: string | number; meta?: unknown };
type Response = { items?: ApiNote[]; total?: number; totalUnread?: number };
const PAGE_SIZE = 40;
const topicIcons = {
  Bookings: CalendarCheck, "Long stays": CalendarRange, "Hired events": PartyPopper,
  Properties: Building2, Money: Wallet, NRMS: MonitorSmartphone, Updates: BellDot,
};

const toNote = (raw: ApiNote): Note => ({
  id: String(raw.id), title: (raw.title || "Notification").replace(/ [\u2014\u2013] /g, ": "), body: (raw.body || "").replace(/ [\u2014\u2013] /g, ", "), createdAt: raw.createdAt || "",
  meta: raw.meta && typeof raw.meta === "object" && !Array.isArray(raw.meta) ? raw.meta as Record<string, unknown> : {},
});

function clock(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "" : `${date.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Africa/Dar_es_Salaam" })} EAT`;
}

/** The amount, only where money is the news. */
const moneyOf = (note: Note) => kindOf(note).startsWith("owner_payout") && typeof note.meta.amountText === "string" ? note.meta.amountText : null;

async function send(path: string, method: "POST" | "DELETE", problem: string, keepalive = false) {
  const response = await fetch(`/api/owner/notifications${path}`, { method, credentials: "include", keepalive });
  if (!response.ok) throw new Error(problem);
  return response;
}

export default function OwnerInbox({ initialTab }: { initialTab: Tab }) {
  const [tab, setTab] = useState<Tab>(initialTab);
  const [items, setItems] = useState<Note[]>([]);
  const [total, setTotal] = useState(0);
  const [unread, setUnread] = useState(0);
  const [read, setRead] = useState(0);
  const [topic, setTopic] = useState<Topic | null>(null);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [askClear, setAskClear] = useState(false);
  const [problem, setProblem] = useState<unknown>(null);
  const [error, setError] = useState<string | null>(null);
  const requestId = useRef(0);

  const load = useCallback(async (selected: Tab, held?: Note[]) => {
    const request = ++requestId.current;
    if (held) setLoadingMore(true); else setLoading(true);
    setProblem(null);
    setError(null);
    try {
      // Read ones leave the list, so the next page is counted from what is still here.
      const page = held ? Math.floor(held.length / PAGE_SIZE) + 1 : 1;
      const response = await fetch(`/api/owner/notifications?tab=${selected}&page=${page}&pageSize=${PAGE_SIZE}`, { credentials: "include" });
      if (!response.ok) throw { response: { status: response.status } };
      const data = await response.json() as Response;
      // The server answers without a total when it could not read them: never call that an empty inbox.
      if (typeof data.total !== "number") throw new Error("The inbox could not be read");
      if (request !== requestId.current) return;
      const next = (data.items ?? []).map(toNote);
      setItems(held ? [...held, ...next.filter((note) => !held.some((old) => old.id === note.id))] : next);
      setTotal(data.total);
      setUnread(Number(data.totalUnread ?? 0));
      if (selected === "viewed") setRead(data.total);
    } catch (cause) {
      if (request !== requestId.current) return;
      if (held) setError("The older ones did not open. Try again."); else setProblem(cause || new Error("failed"));
    } finally {
      if (request === requestId.current) { setLoading(false); setLoadingMore(false); }
    }
  }, []);

  useEffect(() => { setItems([]); setTopic(null); setExpanded(null); void load(tab); }, [tab, load]);
  useEffect(() => {
    if (tab !== "unread") return;
    const refresh = () => { void load("unread"); };
    window.addEventListener("nols:owner-notification-arrived", refresh);
    window.addEventListener("focus", refresh);
    return () => {
      window.removeEventListener("nols:owner-notification-arrived", refresh);
      window.removeEventListener("focus", refresh);
    };
  }, [load, tab]);
  useEffect(() => {
    let active = true;
    fetch("/api/owner/notifications?tab=viewed&page=1&pageSize=1", { credentials: "include" })
      .then((response) => response.ok ? response.json() : null)
      .then((data) => { if (active && data) setRead(Number(data.total ?? 0)); })
      .catch(() => {});
    return () => { active = false; };
  }, []);

  const counts = useMemo(() => {
    const found = new Map<Topic, number>();
    for (const note of items) found.set(topicOf(note), (found.get(topicOf(note)) ?? 0) + 1);
    return found;
  }, [items]);
  const chosen = topic && counts.has(topic) ? topic : null;
  const days = useMemo(() => byDay(chosen ? items.filter((note) => topicOf(note) === chosen) : items), [items, chosen]);
  const changed = () => window.dispatchEvent(new Event("nols:owner-notifications-changed"));

  const gone = (ids: string[]) => {
    setItems((current) => current.filter((note) => !ids.includes(note.id)));
    setTotal((count) => Math.max(0, count - ids.length));
  };

  /** One row can stand for several copies of the same notice. */
  async function markRead(ids: string[], leaving = false) {
    if (busy) return;
    if (!leaving) setBusy(ids[0]);
    setError(null);
    const results = await Promise.allSettled(ids.map((id) => send(`/${encodeURIComponent(id)}/mark-read`, "POST", "failed", leaving)));
    const done = ids.filter((_, i) => results[i].status === "fulfilled");
    if (done.length) {
      if (!leaving) gone(done);
      setUnread((count) => Math.max(0, count - done.length));
      setRead((count) => count + done.length);
      changed();
    }
    if (!leaving && done.length < ids.length) setError("That was not marked as read. Try again.");
    if (!leaving) setBusy(null);
  }

  async function remove(ids: string[]) {
    if (busy) return;
    setBusy(ids[0]); setError(null);
    const results = await Promise.allSettled(ids.map((id) => send(`/${encodeURIComponent(id)}`, "DELETE", "failed")));
    const done = ids.filter((_, i) => results[i].status === "fulfilled");
    gone(done);
    setRead((count) => Math.max(0, count - done.length));
    if (done.length < ids.length) setError("That was not deleted. Try again.");
    setBusy(null);
  }

  async function markAll() {
    if (busy) return;
    setBusy("all"); setError(null);
    try {
      const data = await (await send("/mark-all-read", "POST", "These were not marked as read. Try again.")).json() as { updated?: number };
      setRead((count) => count + Number(data.updated ?? unread));
      setUnread(0); setTotal(0); setItems([]);
      changed();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "These were not marked as read. Try again."); }
    finally { setBusy(null); }
  }

  async function clearRead() {
    if (busy) return;
    setBusy("clear"); setError(null);
    try {
      await send("/read", "DELETE", "The read ones were not deleted. Try again.");
      setItems([]); setTotal(0); setRead(0);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "The read ones were not deleted. Try again."); }
    finally { setBusy(null); setAskClear(false); }
  }

  if (problem && !items.length) return <div className={css.page}><PageProblem what="page" title="Your inbox did not open" cause={problem} onRetry={() => load(tab)} /></div>;

  const isNew = tab === "unread";
  return (
    <div className={css.page}>
      <div className={pay.card}>
        <header className={css.head}>
          <div><h1>Inbox</h1><p>{loading && !items.length ? "Opening" : unread ? `${unread} to read` : "Nothing new"}</p></div>
          {isNew && unread > 0 && <button type="button" className={pay.ghost} disabled={Boolean(busy)} onClick={() => void markAll()}>{busy === "all" ? <Loader2 className={css.spin} aria-hidden /> : <CheckCheck aria-hidden />}Mark all read</button>}
          {!isNew && read > 0 && <button type="button" className={pay.ghost} disabled={Boolean(busy)} onClick={() => setAskClear(true)}><Trash2 aria-hidden />Delete all read</button>}
        </header>
        <div className={css.tabs} role="group" aria-label="Show">
          <button type="button" aria-pressed={isNew} onClick={() => setTab("unread")}><BellDot aria-hidden />New<small>{unread}</small></button>
          <button type="button" aria-pressed={!isNew} onClick={() => setTab("viewed")}><CheckCheck aria-hidden />Read<small>{read}</small></button>
        </div>
        {error && <p className={css.bad} role="alert">{error}</p>}

        {counts.size > 1 && (
          <div className={css.topics} role="group" aria-label="Topic">
            <button type="button" aria-pressed={!chosen} onClick={() => setTopic(null)}>All</button>
            {topics.filter((name) => counts.has(name)).map((name) => {
              const Icon = topicIcons[name];
              return <button key={name} type="button" aria-pressed={chosen === name} onClick={() => setTopic(chosen === name ? null : name)}><Icon aria-hidden />{name}<small>{counts.get(name)}</small></button>;
            })}
          </div>
        )}

        {loading && !items.length ? (
          <ul className={css.wait} aria-label="Opening your inbox"><li /><li /><li /></ul>
        ) : !items.length ? (
          <div className={css.empty} role="status">
            <i aria-hidden>{isNew ? <Check /> : <Inbox />}</i>
            <div><b>{isNew ? "You have read everything" : "No read messages"}</b><p>{isNew ? "Bookings, payouts and answers from NoLSAF show here." : "Messages you have read are kept here."}</p></div>
          </div>
        ) : days.map(({ key, label, rows }) => (
          <section key={key} className={css.day} aria-label={label}>
            <h2>{label}</h2>
            <ul className={css.list}>
              {rows.map(({ note, ids }) => {
                const go = notificationDestination(note.meta), Icon = topicIcons[topicOf(note)], amount = moneyOf(note);
                const long = note.body.length > 210, open = expanded === note.id;
                return (
                  <li key={note.id} data-tone={toneOf(note)}>
                    <i className={css.mark} title={topicOf(note)} aria-hidden><Icon /></i>
                    <div>
                      <h3>{note.title}{ids.length > 1 && <small>{ids.length} times</small>}</h3>
                      <p data-short={(long && !open) || undefined}>{note.body}</p>
                      <div className={css.acts}>
                        {go && <Link href={go.href} className={`${pay.ghost} ${css.open}`} onClick={() => { if (isNew) void markRead(ids, true); }}>{go.label}<ArrowRight aria-hidden /></Link>}
                        {long && <button type="button" className={css.link} aria-expanded={open} onClick={() => setExpanded(open ? null : note.id)}>{open ? "Show less" : "Read more"}</button>}
                        {isNew
                          ? <button type="button" className={css.link} disabled={Boolean(busy)} onClick={() => void markRead(ids)}>{busy === ids[0] ? <Loader2 className={css.spin} aria-hidden /> : <Check aria-hidden />}Mark read</button>
                          : <button type="button" className={css.link} data-bad="" disabled={Boolean(busy)} onClick={() => void remove(ids)}>{busy === ids[0] ? <Loader2 className={css.spin} aria-hidden /> : <Trash2 aria-hidden />}Delete</button>}
                      </div>
                    </div>
                    <div className={css.side}>{amount && <b>{amount}</b>}<time dateTime={note.createdAt}>{clock(note.createdAt)}</time></div>
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
        {items.length > 0 && items.length < total && <div className={css.more}><button type="button" className={pay.ghost} disabled={loadingMore} onClick={() => void load(tab, items)}>{loadingMore && <Loader2 className={css.spin} aria-hidden />}Show older ones</button></div>}
      </div>

      <Popup open={askClear} onClose={() => setAskClear(false)} busy={busy === "clear"} title="Delete all read messages?" note="They cannot be brought back. New messages stay."
        foot={<><button type="button" className={pay.ghost} disabled={busy === "clear"} onClick={() => setAskClear(false)}>Keep them</button><button type="button" className={pay.go} disabled={busy === "clear"} onClick={() => void clearRead()}>{busy === "clear" ? <Loader2 className={css.spin} aria-hidden /> : <Trash2 aria-hidden />}Delete</button></>} />
    </div>
  );
}
