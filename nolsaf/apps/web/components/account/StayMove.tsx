"use client";
/* eslint-disable @next/next/no-img-element -- photos already come sized from the image host */

// The guest's own move: say the host cannot take them, see the places that fit, choose one.
// NoLSAF's rules pick the places. The guest picks the one that suits them.

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ArrowRight, BedDouble, CalendarX, Check, CircleAlert, Clock, DoorClosed, Home, Loader2, MapPin, Minus, Phone, Plus, RotateCcw } from "lucide-react";
import apiClient from "@/lib/apiClient";
import Popup from "@/components/ui/Popup";
import css from "./account.module.css";
import own from "./stay-move.module.css";

type Looks = { title: string; type: string; area: string; photo: string | null; slug: string; km: number; room: string | null; listTotal: number; refund: number };
type Place = Looks & { key: string; asksHost: boolean };
type Stage = "ASKING" | "DISPUTED" | "CHOOSE" | "NEW_HOST" | "OFFERED" | "READY" | "REFUND";
export type Move =
  | { stage: "NONE"; canStart: boolean; tooOften: boolean }
  | { stage: Stage; startedBy: "GUEST" | "OWNER" | "NOLSAF"; from: string; paid: number; until: string | null; party: { guests: number; children: number }; canStop: boolean; canChange: boolean; offer: Looks | null };

export const SUPPORT = { shown: "+255 736 766 726", href: "tel:+255736766726" };
const WHY = [["HOST_SAID_NO", "The host said no", DoorClosed], ["CLOSED", "Closed, or nobody is there", Clock], ["NOT_AS_BOOKED", "The room is not what I booked", BedDouble]] as const;
const tzs = (n: number) => `TZS ${Math.round(n).toLocaleString("en-US")}`;
const hour = (iso: string) => `${new Date(iso).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Africa/Dar_es_Salaam" })} EAT`;
const tidy = (v: string) => v.replace(/[-_]+/g, " ").toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
const failed = (cause: unknown) => (cause as { response?: { data?: { error?: string } } })?.response?.data?.error ?? "This did not work. Please try again.";
const WAITS: Stage[] = ["ASKING", "DISPUTED", "NEW_HOST", "READY"];

export function useMove(reference: string | null, onMoved: () => void) {
  const [move, setMove] = useState<Move | null>(null);
  const url = reference ? `/api/customer/bookings/${encodeURIComponent(reference)}/move` : null;
  const load = useCallback(async () => {
    if (!url) return;
    try {
      const { data } = await apiClient.get<Move>(url);
      setMove((was) => { if (was && was.stage !== "NONE" && data.stage === "NONE") onMoved(); return data; });
    } catch { /* The booking itself still shows. */ }
  }, [url, onMoved]);
  useEffect(() => { void load(); }, [load]);
  // Somebody else has to answer: look again now and then, while the page is in front.
  const waiting = move && move.stage !== "NONE" && WAITS.includes(move.stage);
  useEffect(() => {
    if (!waiting) return;
    const timer = window.setInterval(() => { if (document.visibilityState === "visible") void load(); }, 20_000);
    return () => window.clearInterval(timer);
  }, [waiting, load]);
  const act = useCallback(async (body: Record<string, unknown>) => {
    const { data } = await apiClient.post<{ moved: boolean }>(url!, body);
    if (data.moved) onMoved();
    await load();
  }, [url, load, onMoved]);
  return { move, url, act };
}
type Hook = ReturnType<typeof useMove>;

/** "Something is wrong with this stay": the honest way out for each reason. */
export function StayHelp({ hook: { move, act }, cancelHref }: { hook: Hook; cancelHref: string | null }) {
  const [open, setOpen] = useState(false), [why, setWhy] = useState(""), [note, setNote] = useState(""), [busy, setBusy] = useState(false), [error, setError] = useState("");
  if (!move || move.stage !== "NONE") return null;
  const start = async () => {
    setBusy(true); setError("");
    try { await act({ action: "START", why, note: note.trim() }); setOpen(false); document.getElementById("move")?.scrollIntoView({ block: "start" }); } catch (cause) { setError(failed(cause)); }
    setBusy(false);
  };
  return (
    <section className={css.card} aria-labelledby="help-title">
      <header className={css.cardHead}><h2 id="help-title">Need to change something?</h2></header>
      <div className={own.ways}>
        {move.canStart ? <button type="button" onClick={() => setOpen(true)}><Home aria-hidden /><span><b>The place cannot take me</b>Choose another one near it, nothing more to pay</span><ArrowRight aria-hidden /></button> : null}
        {cancelHref ? <Link href={cancelHref}><CalendarX aria-hidden /><span><b>My plans changed</b>See your refund and cancel</span><ArrowRight aria-hidden /></Link> : null}
        <a href={SUPPORT.href}><Phone aria-hidden /><span><b>Something else</b>Call NoLSAF, {SUPPORT.shown}</span><ArrowRight aria-hidden /></a>
      </div>
      <Popup open={open} onClose={() => setOpen(false)} busy={busy} title="What happened?" note="We ask your host right away. Once they answer, you choose another place for the same dates."
        foot={<><button type="button" className={css.quiet} disabled={busy} onClick={() => setOpen(false)}>Not now</button><button type="button" className={css.go} disabled={busy || !why} onClick={() => void start()}>{busy ? <Loader2 aria-hidden data-spin /> : null}Find me another place</button></>}>
        <div className={css.picks} role="radiogroup" aria-label="What happened">{WHY.map(([key, label, Icon]) => <button key={key} type="button" role="radio" aria-checked={why === key} onClick={() => setWhy(key)}><Icon aria-hidden />{label}</button>)}</div>
        <label className={css.field}>Tell us more, if you like<textarea rows={2} maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} /></label>
        {cancelHref ? <p className={css.hint}>Changed your mind about the trip? <Link href={cancelHref}>Cancel it instead</Link>.</p> : null}
        {error ? <p className={css.error} role="alert">{error}</p> : null}
      </Popup>
    </section>
  );
}

export default function StayMove({ hook }: { hook: Hook }) {
  const { move, act } = hook;
  const [busy, setBusy] = useState(""), [error, setError] = useState("");
  // Arriving from the SMS or the notification: bring it into view once it is there.
  const shown = !!move && move.stage !== "NONE";
  useEffect(() => { if (shown && window.location.hash === "#move") document.getElementById("move")?.scrollIntoView({ block: "start" }); }, [shown]);
  if (!move || move.stage === "NONE") return null;
  const { stage, offer, from } = move, step = stage === "ASKING" || stage === "DISPUTED" ? 0 : stage === "CHOOSE" || stage === "OFFERED" ? 1 : 2;
  const go = async (action: string) => { setBusy(action); setError(""); try { await act({ action }); } catch (cause) { setError(failed(cause)); } setBusy(""); };
  const late = move.until != null && Date.parse(move.until) < Date.now();
  const [title, words] = {
    ASKING: ["We asked your host", late ? `${from} has not answered. NoLSAF is following up with them.` : `${from} has until ${move.until ? hour(move.until) : "later"} to answer. We will text you, so you can leave this page.`],
    DISPUTED: ["Your host says your room is ready", `NoLSAF is checking with ${from} and will call you. Your booking and code still work.`],
    CHOOSE: ["Choose your new place", `${from} cannot host you. Same dates, and nothing more to pay.`],
    NEW_HOST: [`We asked ${offer?.title}`, late ? "They have not answered yet. You can wait, or choose another place." : `They have until ${move.until ? hour(move.until) : "later"} to confirm. We will text you.`],
    OFFERED: ["We found you another place", "Same dates, and nothing more to pay. Nothing changes until you say yes."],
    READY: [`${offer?.title} is ready for you`, "NoLSAF is finishing the move. Your new code comes by SMS."],
    REFUND: ["Your refund is being checked", `You asked for your ${tzs(move.paid)} back. NoLSAF checks it and sends it the way you paid.`],
  }[stage];
  return (
    <section id="move" className={`${css.card} ${own.move}`} aria-labelledby="move-title">
      {stage !== "REFUND" ? <ol className={own.path} aria-label="Your move">{["Host asked", "Choose a place", "New code"].map((label, n) => <li key={label} data-state={n < step ? "done" : n === step ? "now" : undefined} aria-current={n === step ? "step" : undefined}><i>{n < step ? <Check aria-hidden /> : n + 1}</i>{label}</li>)}</ol> : null}
      <header className={own.head}>
        <div><h2 id="move-title">{title}</h2><p aria-live="polite">{words}</p></div>
        <div className={own.side}>
          {["ASKING", "DISPUTED", "NEW_HOST"].includes(stage) || stage === "REFUND" ? <a className={css.quiet} href={SUPPORT.href}><Phone aria-hidden />Call NoLSAF</a> : null}
          {move.canStop && stage !== "OFFERED" ? <button type="button" className={css.quiet} disabled={!!busy} onClick={() => void go("STOP")}>Keep my stay</button> : null}
          {move.canChange ? <button type="button" className={css.quiet} disabled={!!busy} onClick={() => void go("CHANGE")}><RotateCcw aria-hidden />Choose another</button> : null}
        </div>
      </header>
      {error ? <p className={css.error} role="alert">{error}</p> : null}
      {stage === "CHOOSE" ? <Choose hook={hook} from={from} party={move.party} /> : null}
      {offer && stage !== "CHOOSE" ? (
        <div className={own.one}>
          <Shown place={offer} />
          {stage === "OFFERED" ? <div className={own.yesno}><button type="button" className={css.quiet} disabled={!!busy} onClick={() => void go("DECLINE")}>Show me another</button><button type="button" className={css.go} disabled={!!busy} onClick={() => void go("AGREE")}>{busy === "AGREE" ? <Loader2 aria-hidden data-spin /> : <Check aria-hidden />}Yes, move me there</button></div> : null}
        </div>
      ) : null}
    </section>
  );
}

function Shown({ place }: { place: Looks }) {
  return (
    <>
      <div className={own.photo}>{place.photo ? <img src={place.photo} alt="" loading="lazy" /> : <Home aria-hidden />}</div>
      <div className={own.about}>
        <h3><Link href={`/public/properties/${encodeURIComponent(place.slug)}`} target="_blank">{place.title}</Link></h3>
        <p><MapPin aria-hidden />{place.km < 0.1 ? "Next door" : `${place.km.toFixed(1)} km away`}{place.area ? `, ${tidy(place.area)}` : ""}</p>
        <p><BedDouble aria-hidden />{place.room ? tidy(place.room) : tidy(place.type)}</p>
        <strong data-back={place.refund > 0 || undefined}>{place.refund > 0 ? `${tzs(place.refund)} back to you` : "Nothing more to pay"}</strong>
      </div>
    </>
  );
}

const SORTS = [["best", "Best match"], ["near", "Closest"], ["back", "Most money back"]] as const;
function Choose({ hook: { url, act }, from, party }: { hook: Hook; from: string; party: { guests: number; children: number } }) {
  const [adults, setAdults] = useState(Math.max(1, party.guests - party.children)), [children, setChildren] = useState(party.children);
  const [places, setPlaces] = useState<Place[] | null>(null), [sort, setSort] = useState<(typeof SORTS)[number][0]>("best");
  const [picked, setPicked] = useState<Place | null>(null), [none, setNone] = useState(false), [note, setNote] = useState(""), [busy, setBusy] = useState(false), [error, setError] = useState(""), [turn, setTurn] = useState(0);
  const guests = adults + children;
  useEffect(() => {
    let here = true;
    setPlaces(null);
    // A short wait, so tapping the counter does not search at every step.
    const timer = window.setTimeout(() => apiClient.get<{ places: Place[] }>(`${url}/places`, { params: { guests, children } }).then(({ data }) => { if (here) { setPlaces(data.places); } }, (cause) => { if (here) { setPlaces([]); setError(failed(cause)); } }), 500);
    return () => { here = false; window.clearTimeout(timer); };
  }, [url, guests, children, turn]);
  const shown = useMemo(() => (places && sort !== "best" ? [...places].sort((a, b) => (sort === "near" ? a.km - b.km : b.refund - a.refund)) : places), [places, sort]);
  const send = async (body: Record<string, unknown>) => {
    setBusy(true); setError("");
    try { await act({ ...body, guests, children }); } catch (cause) { setError(failed(cause)); setPicked(null); setNone(false); setTurn((n) => n + 1); }
    setBusy(false);
  };
  const empty = shown?.length === 0 && !error;
  return (
    <>
      <div className={own.tools}>
        <Count label="Adults" value={adults} least={1} onChange={(n) => { setError(""); setAdults(n); }} /><Count label="Children" value={children} least={0} onChange={(n) => { setError(""); setChildren(n); }} />
        {(places?.length ?? 0) > 1 ? <div className={own.sort} role="group" aria-label="Sort">{SORTS.map(([key, label]) => <button key={key} type="button" aria-pressed={sort === key} onClick={() => setSort(key)}>{label}</button>)}</div> : null}
      </div>
      {error ? <p className={css.error} role="alert">{error}</p> : null}
      {!shown ? <p className={own.wait} role="status"><Loader2 aria-hidden data-spin />Looking near {from}</p>
        : empty ? <p className={own.wait}><CircleAlert aria-hidden />No place that fits is free for your dates. You can have your money back.</p>
        : <ul className={own.places}>{shown.map((place) => (
          <li key={place.key}><Shown place={place} /><div className={own.act}>{place.asksHost ? <span>The host confirms first</span> : <span>Ready at once</span>}<button type="button" className={css.go} onClick={() => setPicked(place)}>Choose</button></div></li>
        ))}</ul>}
      {shown && (!error || shown.length > 0) ? <footer className={own.none}><span>{empty ? "Or change the number of people above." : "None of these suits you?"}</span><button type="button" className={css.quiet} onClick={() => setNone(true)}>Ask for my money back</button></footer> : null}

      <Popup open={!!picked} onClose={() => setPicked(null)} busy={busy} title={`Stay at ${picked?.title}?`} note={picked?.asksHost ? "We ask the host first. They have a short time to say yes." : "You get your new code at once."}
        foot={<><button type="button" className={css.quiet} disabled={busy} onClick={() => setPicked(null)}>Go back</button><button type="button" className={css.go} disabled={busy} onClick={() => void send({ action: "CHOOSE", key: picked?.key })}>{busy ? <Loader2 aria-hidden data-spin /> : <Check aria-hidden />}{picked?.asksHost ? "Ask this host" : "Move me there"}</button></>}>
        <ul className={own.sum}>
          <li><Check aria-hidden />Same dates, {guests} {guests === 1 ? "guest" : "guests"}</li>
          <li><Check aria-hidden />{picked && picked.refund > 0 ? `${tzs(picked.refund)} goes back to the way you paid` : "Nothing more to pay"}</li>
          <li><Check aria-hidden />Your old code stops working{picked?.asksHost ? " once they say yes" : ""}</li>
          <li><CircleAlert aria-hidden />You can move only once</li>
        </ul>
      </Popup>
      <Popup open={none} onClose={() => setNone(false)} busy={busy} title="Ask for your money back?" note="NoLSAF checks it, then sends all of it back the way you paid."
        foot={<><button type="button" className={css.quiet} disabled={busy} onClick={() => setNone(false)}>Go back</button><button type="button" className={css.stop} disabled={busy} onClick={() => void send({ action: "NONE", note: note.trim() })}>{busy ? <Loader2 aria-hidden data-spin /> : null}Ask for a refund</button></>}>
        <label className={css.field}>{empty ? "Anything to add?" : "Why did they not suit you?"}<textarea rows={2} maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} /></label>
      </Popup>
    </>
  );
}
function Count({ label, value, least, onChange }: { label: string; value: number; least: number; onChange: (n: number) => void }) {
  return <div className={own.count} role="group" aria-label={label}><span>{label}</span><button type="button" aria-label={`Fewer ${label.toLowerCase()}`} disabled={value <= least} onClick={() => onChange(value - 1)}><Minus aria-hidden /></button><b aria-live="polite">{value}</b><button type="button" aria-label={`More ${label.toLowerCase()}`} onClick={() => onChange(value + 1)}><Plus aria-hidden /></button></div>;
}
