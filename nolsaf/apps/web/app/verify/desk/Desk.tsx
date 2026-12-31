"use client";

/**
 * A scanning desk at number collection. One phone, one link. With signal the
 * server answers; without it the phone answers from its last list and sends
 * what it scanned later (docs/SPONSORED_EVENTS_STRATEGY.md, phase 5).
 */
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { ArrowRight, Ban, CameraOff, Check, CircleHelp, Clock3, CloudOff, DoorClosed, Keyboard, RotateCcw, ScanLine, Shirt, Ticket, type LucideIcon } from "lucide-react";
import { dayWords } from "@/lib/programmes";
import { KEY, codeMark, judge, stillWaiting, ticketCode, type Mine, type Scan, type Snapshot, type Waiting } from "@/lib/eventDesk";
import { useQrCamera } from "./useQrCamera";
import css from "./desk.module.css";

const API = "/api/public/event-desk", LAST = "nols_desk";
type Kept = { list: Snapshot | null; queue: Waiting[]; mine: Mine };
const EMPTY: Kept = { list: null, queue: [], mine: {} };
const box = (key: string) => `${LAST}_${key.slice(0, 10)}`;
const read = (key: string): Kept => { try { return { ...EMPTY, ...JSON.parse(localStorage.getItem(box(key)) ?? "{}") }; } catch { return EMPTY; } };
const n = (value: number) => value.toLocaleString("en-US");
const clock = (at: string) => `${new Date(at).toLocaleString("en-GB", { timeZone: "Africa/Dar_es_Salaam", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })} EAT`;

class Shut extends Error {}
/** A short wait: with weak signal the phone's own list answers faster than the network. */
async function ask<T>(key: string, path: string, body?: unknown, wait = 6000): Promise<T> {
  const stop = new AbortController(), timer = setTimeout(() => stop.abort(), wait);
  try {
    const res = await fetch(`${API}${path}`, { method: body ? "POST" : "GET", headers: { "X-Desk-Key": key, ...(body ? { "Content-Type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined, cache: "no-store", signal: stop.signal });
    const data = await res.json().catch(() => null);
    if (res.status === 404 && data?.code === "CLOSED") throw new Shut();
    if (!res.ok || !data) throw new Error("no answer");
    return data as T;
  } finally { clearTimeout(timer); }
}

type Shown = Scan & { offline?: boolean };
const SAYS: Record<Scan["result"], { Icon: LucideIcon; kind: "in" | "used" | "no"; title: string }> = {
  IN: { Icon: Check, kind: "in", title: "Give the number" }, GOOD: { Icon: Ticket, kind: "in", title: "Good ticket" }, USED: { Icon: Clock3, kind: "used", title: "Used already" },
  OFF: { Icon: Ban, kind: "no", title: "Not valid any more" }, UNKNOWN: { Icon: Ban, kind: "no", title: "Not a ticket of this event" }, NOT_LISTED: { Icon: CircleHelp, kind: "used", title: "Not in this phone's list" },
};
function noteOf(shown: Shown): string {
  switch (shown.result) {
    case "GOOD": return "Only a test. Numbers are not given out yet.";
    case "USED": return shown.at ? `${clock(shown.at)}${shown.desk ? `, at ${shown.desk}` : ""}` : "The number was collected before.";
    case "OFF": return "This entry was given back or refunded.";
    case "UNKNOWN": return "Check the code, or ask for the NoLSAF ticket.";
    case "NOT_LISTED": return "It may be sold today. Scan it again when there is signal.";
    default: return shown.offline ? "No signal, so the name is not shown. It is saved and will be sent." : "";
  }
}

export default function Desk() {
  const [key, setKey] = useState<string | null>(null), [kept, setKept] = useState<Kept>(EMPTY), [state, setState] = useState<"opening" | "on" | "shut" | "nokey">("opening");
  const [offline, setOffline] = useState(false), [shown, setShown] = useState<Shown | null>(null), [busy, setBusy] = useState(false), [typing, setTyping] = useState(false), [typed, setTyped] = useState(""), [wrong, setWrong] = useState(""), [twice, setTwice] = useState(0);
  const now = useRef(kept), sending = useRef(false), working = useRef(false);
  /** What is on the screen is also on the phone, so a closed page loses no scan. */
  const keep = useCallback((at: string, change: (was: Kept) => Kept) => {
    now.current = change(now.current); setKept(now.current);
    try { localStorage.setItem(box(at), JSON.stringify(now.current)); } catch { /* A full phone still works until the page is closed. */ }
  }, []);
  const shut = useCallback((at: string) => { setState("shut"); if (!now.current.queue.length) { try { localStorage.removeItem(box(at)); localStorage.removeItem(LAST); } catch { /* Nothing was kept. */ } } }, []);

  /** Sends what waited, then takes a new list. */
  const refresh = useCallback(async (at: string) => {
    if (sending.current) return;
    sending.current = true;
    try {
      while (now.current.queue.length) {
        const part = now.current.queue.slice(0, 200), { results } = await ask<{ results: Array<{ code: string; result: string }> }>(at, "/sync", { scans: part }, 30_000);
        keep(at, (was) => ({ ...was, queue: stillWaiting(was.queue, part) }));
        const clashes = results.filter((r) => r.result === "USED").length;
        if (clashes) setTwice((was) => was + clashes);
      }
      const asked = Date.now(), list = await ask<Snapshot>(at, "", undefined, 20_000);
      // Scans made while the list was on its way are not in it yet.
      keep(at, (was) => ({ ...was, list, mine: Object.fromEntries(Object.entries(was.mine).filter(([, when]) => when > asked - 60_000 || was.queue.some((w) => w.at === when))) }));
      setOffline(false); setState("on");
    } catch (error) {
      if (error instanceof Shut) shut(at); else { setOffline(true); setState((was) => (was === "opening" && now.current.list ? "on" : was)); }
    } finally { sending.current = false; }
  }, [keep, shut]);

  useEffect(() => {
    const said = window.location.hash.slice(1);
    let found: string | null = KEY.test(said) ? said : null;
    try { if (found) localStorage.setItem(LAST, found); else found = localStorage.getItem(LAST); } catch { /* Private browsing: the key lives as long as the page. */ }
    // The key leaves the address, so a photo of the screen or a shared address does not carry it.
    if (said) window.history.replaceState(null, "", window.location.pathname);
    if (!found || !KEY.test(found)) { setState("nokey"); return; }
    now.current = read(found); setKept(now.current); setKey(found);
  }, []);
  useEffect(() => {
    if (!key) return;
    void refresh(key);
    const again = () => { if (!document.hidden) void refresh(key); };
    // Often while scans wait or there is no signal, seldom otherwise.
    let beat = 0;
    const timer = setInterval(() => { beat += 1; if (now.current.queue.length || beat % 6 === 0) again(); }, 20_000);
    window.addEventListener("online", again); document.addEventListener("visibilitychange", again);
    return () => { clearInterval(timer); window.removeEventListener("online", again); document.removeEventListener("visibilitychange", again); };
  }, [key, refresh]);

  /** The ticket just answered is often still before the camera when Next is pressed. */
  const last = useRef({ text: "", until: 0 });
  const check = useCallback(async (code: string) => {
    if (!key || working.current) return;
    working.current = true; setBusy(true); setWrong("");
    const at = Date.now(), list = now.current.list, mark = list && globalThis.crypto?.subtle ? await codeMark(list.salt, code) : null;
    try {
      const answer = await ask<Scan>(key, "/scan", { code, at });
      setOffline(false); setShown(answer);
      if (answer.result === "IN" && mark) keep(key, (was) => ({ ...was, mine: { ...was.mine, [mark]: at }, list: was.list ? { ...was.list, used: was.list.used + 1, mine: was.list.mine + 1 } : null }));
    } catch (error) {
      if (error instanceof Shut) shut(key);
      else if (!list || !mark) { setOffline(true); setWrong("No signal. Try again in a moment."); last.current.until = Date.now() + 4000; }
      else {
        const answer = judge(mark, list, now.current.mine);
        setOffline(true); setShown({ ...answer, offline: true });
        if (answer.result === "IN") keep(key, (was) => ({ queue: [...was.queue, { code, at }], mine: { ...was.mine, [mark]: at }, list: was.list ? { ...was.list, used: was.list.used + 1, mine: was.list.mine + 1 } : null }));
      }
    }
    working.current = false; setBusy(false); setTyping(false); setTyped("");
  }, [key, keep, shut]);
  const seen = useCallback((text: string) => {
    if (text === last.current.text && Date.now() < last.current.until) return;
    last.current = { text, until: Infinity };
    const code = ticketCode(text);
    if (code) void check(code); else setShown({ result: "UNKNOWN" });
  }, [check]);
  const camera = useQrCamera({ on: state === "on", hold: Boolean(shown) || busy || typing, onText: seen });
  const next = () => { last.current.until = Date.now() + 4000; setShown(null); setWrong(""); };
  const send = (event: FormEvent) => { event.preventDefault(); const code = ticketCode(typed); if (code) void check(code); else setWrong("The code has 12 letters and figures, without 0, 1, I or O."); };

  const { list, queue } = kept;
  if (state === "nokey" || state === "shut") {
    return <main className={css.page}><div className={css.end}><i aria-hidden><DoorClosed /></i><h1>{state === "shut" ? "This desk is closed" : "Open the link of your desk"}</h1><p>{state === "shut" ? queue.length ? `${n(queue.length)} ${queue.length === 1 ? "scan was" : "scans were"} not sent. Tell NoLSAF before you close this page.` : "Ask NoLSAF for a new link if you still scan tickets." : "NoLSAF gives each desk one link. Scan its QR with this phone."}</p></div></main>;
  }
  if (!list) return <main className={css.page}><div className={css.end} role="status"><i aria-hidden data-turn=""><ScanLine /></i><h1>{offline ? "Waiting for signal" : "Opening your desk"}</h1><p>{offline ? "The first time needs signal. After that the desk also works without it." : "Taking the list of tickets."}</p></div></main>;

  const says = shown ? SAYS[shown.result] : null, name = shown && "name" in shown ? shown.name : null, shirt = shown && "shirt" in shown ? shown.shirt : null;
  return (
    <main className={css.page}>
      <header className={css.head}>
        <div><h1>{list.event}</h1><p>{list.desk}</p></div>
        <p className={css.count}><b>{n(list.used)}</b>of {n(list.sold)}</p>
        <span className={css.fill} aria-hidden><i style={{ width: `${list.sold ? Math.min(100, (list.used / list.sold) * 100) : 0}%` }} /></span>
      </header>
      {offline || queue.length ? <p className={css.weak} role="status"><CloudOff aria-hidden />{offline ? "No signal. Keep scanning." : "Sending."}{queue.length ? ` ${n(queue.length)} waiting to be sent.` : ""}</p>
        : twice ? <p className={css.weak} role="status"><Clock3 aria-hidden />{n(twice)} {twice === 1 ? "ticket was" : "tickets were"} used at another desk too, while there was no signal.<button type="button" onClick={() => setTwice(0)}>Close</button></p>
        : !list.collecting ? <p className={css.weak} role="status"><Ticket aria-hidden />Numbers are given out from {dayWords(list.from)}. Until then a scan is only a test.</p> : null}
      <section className={css.stage} data-kind={says?.kind}>
        <div className={css.lens} data-on={camera.view === "looking" || undefined} hidden={Boolean(says) || typing || camera.view === "cannot" || camera.view === "blocked"}><video ref={camera.video} playsInline muted /><i aria-hidden data-busy={busy || undefined} /></div>
        {says && shown ? (
          <div className={css.answer} role="status">
            <i aria-hidden><says.Icon /></i>
            <p>{says.title}</p>
            {name ? <h2>{name}</h2> : null}
            {shirt ? <strong><Shirt aria-hidden />{shirt}</strong> : null}
            {noteOf(shown) ? <span>{noteOf(shown)}</span> : null}
            <button type="button" onClick={next} autoFocus>Next<ArrowRight aria-hidden /></button>
          </div>
        ) : typing || camera.view === "cannot" ? (
          <form className={css.type} onSubmit={send}>
            <label htmlFor="ticket">{camera.view === "cannot" ? "This browser cannot scan. Use Chrome on an Android phone, or type the code under the QR." : "Code under the QR"}</label>
            <input id="ticket" data-field-focus="" value={typed} onChange={(e) => { setTyped(e.target.value.toUpperCase()); setWrong(""); }} maxLength={16} autoComplete="off" autoCapitalize="characters" spellCheck={false} placeholder="K7QM 2XWP 9RT2" autoFocus />
            <button type="submit" disabled={busy || typed.replace(/[\s-]/g, "").length < 12}>Check</button>
          </form>
        ) : camera.view === "blocked" ? (
          <div className={css.blocked}><i aria-hidden><CameraOff /></i><b>The camera did not open</b><span>Allow the camera for this site.</span><button type="button" onClick={camera.again}><RotateCcw aria-hidden />Try again</button></div>
        ) : <p className={css.hint}>{busy ? "Checking" : camera.view === "opening" ? "Opening the camera" : "Hold the ticket in the frame"}</p>}
        {wrong ? <p className={css.wrong} role="alert">{wrong}</p> : null}
      </section>
      <footer className={css.foot}>
        <span><b>{n(list.mine)}</b> at this desk</span>
        {!shown && camera.view !== "cannot" ? <button type="button" onClick={() => { setTyping(!typing); setTyped(""); setWrong(""); }}>{typing ? <ScanLine aria-hidden /> : <Keyboard aria-hidden />}{typing ? "Scan" : "Type the code"}</button> : null}
      </footer>
    </main>
  );
}
