"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CalendarOff, ChevronLeft, ChevronRight, Hourglass, Loader2, LockOpen, PartyPopper } from "lucide-react";
import apiClient from "@/lib/apiClient";
import DateTimeField from "@/components/ui/DateTimeField";
import PageProblem from "@/components/ui/PageProblem";
import pay from "@/components/owner-payouts/owner-payouts.module.css";
import { problemOf } from "./OwnerBooking";
import { hours } from "./OwnerRequest";
import { dayKey, stamp } from "./ownerEvents";
import css from "./hired-events.module.css";

type Entry = { reference: string; title: string; startsAt: string; endsAt: string; status: string; kind: "BOOKING" | "BLOCK" | "HOLD"; expiresAt?: string };
type Tone = "booked" | "held" | "closed";
const DAY = 86_400_000;
const REASONS: [string, string][] = [["EXTERNAL_BOOKING", "Booked elsewhere"], ["MAINTENANCE", "Repairs"], ["UNAVAILABLE", "Not available"]];
/** A checkout still being paid only holds the time. */
const toneOf = (e: Entry): Tone => (e.kind === "BLOCK" ? "closed" : e.kind === "HOLD" || e.status === "PAYMENT_PENDING" ? "held" : "booked");
const LOOK: Record<Tone, { name: string; Icon: typeof PartyPopper }> = { booked: { name: "Booked", Icon: PartyPopper }, held: { name: "Held, waiting for payment", Icon: Hourglass }, closed: { name: "Closed by you", Icon: CalendarOff } };
const says = (e: Entry) => (e.kind === "BLOCK" ? REASONS.find(([key]) => key === e.status)?.[1] ?? "Closed by you" : toneOf(e) === "held" ? (e.expiresAt ? `Held until ${stamp(e.expiresAt)}` : "The client is paying") : e.status === "COMPLETED" ? "Took place" : "Booked and paid");
const shift = (month: string, by: number) => { const [y, m] = month.split("-").map(Number); return new Date(Date.UTC(y, m - 1 + by, 1)).toISOString().slice(0, 7); };
const label = (key: string, options: Intl.DateTimeFormatOptions) => new Date(`${key}T12:00:00Z`).toLocaleDateString("en-GB", { timeZone: "UTC", ...options });
const FIELD = "h-[42px] rounded-[7px] border border-solid border-[#a9cfc3] bg-white text-[13px] font-semibold text-[#063f3a] hover:border-[#02665e] focus:border-[#02665e] focus:ring-2 focus:ring-[#dff2ec]";

/** Every event and closed time of one month; touch a day to read it, open it or close it. */
export default function OwnerEventCalendar({ base, venue, venues, onBooking, onRequest }: {
  base: string; venue: string; venues: { ref: string; title: string }[]; onBooking: (ref: string) => void; onRequest: (ref: string) => void;
}) {
  const today = dayKey(Date.now());
  const [month, setMonth] = useState(today.slice(0, 7)), [picked, setPicked] = useState(today);
  const [entries, setEntries] = useState<Entry[]>([]), [cut, setCut] = useState(false), [loading, setLoading] = useState(true);
  const [problem, setProblem] = useState<unknown>(null), [error, setError] = useState(""), [busy, setBusy] = useState("");
  const [closing, setClosing] = useState(false), [where, setWhere] = useState(""), [from, setFrom] = useState(""), [until, setUntil] = useState(""), [reason, setReason] = useState(REASONS[0][0]);
  const asked = useRef(0);

  const load = useCallback(async () => {
    const mine = ++asked.current;
    setLoading(true); setProblem(null);
    try {
      const { data } = await apiClient.get(`${base}/calendar`, { params: { from: `${month}-01T00:00:00+03:00`, to: `${shift(month, 1)}-01T00:00:00+03:00`, ...(venue ? { venue } : {}) } });
      if (mine !== asked.current) return;
      setEntries(data.events); setCut(Boolean(data.truncated));
    } catch (cause) { if (mine === asked.current) setProblem(cause || new Error("failed")); } finally { if (mine === asked.current) setLoading(false); }
  }, [base, month, venue]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => { const again = () => { void load(); }; window.addEventListener("event-hire-refresh", again); return () => window.removeEventListener("event-hire-refresh", again); }, [load]);

  const byDay = useMemo(() => {
    const days = new Map<string, Entry[]>();
    // An event that ends at midnight does not take the next day.
    for (const entry of entries) for (let at = Date.parse(`${dayKey(entry.startsAt)}T12:00:00Z`), last = dayKey(Date.parse(entry.endsAt) - 1); new Date(at).toISOString().slice(0, 10) <= last; at += DAY) {
      const key = new Date(at).toISOString().slice(0, 10);
      days.set(key, [...(days.get(key) ?? []), entry]);
    }
    return days;
  }, [entries]);
  const [y, m] = month.split("-").map(Number), lead = (new Date(Date.UTC(y, m - 1, 1)).getUTCDay() + 6) % 7, size = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const move = (next: string) => { setMonth(next); setEntries([]); setClosing(false); setError(""); setPicked(next === today.slice(0, 7) ? today : `${next}-01`); };
  const pick = (key: string) => { setPicked(key); setClosing(false); setError(""); };
  const startClosing = () => {
    setWhere(venue || venues[0]?.ref || ""); setReason(REASONS[0][0]); setError("");
    // Later today starts at the next full hour, never in the past.
    const next = new Date(Date.now() + 4 * 3_600_000).toISOString();
    setFrom(picked === today ? (next.slice(0, 10) === today ? `${next.slice(0, 13)}:00` : "") : `${picked}T00:00`);
    setUntil(`${new Date(Date.parse(`${picked}T12:00:00Z`) + DAY).toISOString().slice(0, 10)}T00:00`); setClosing(true);
  };
  const close = async () => {
    if (!from || !until || until <= from) { setError("The end must be after the start."); return; }
    setBusy("close"); setError("");
    try { await apiClient.post(`${base}/blocks`, { venue: where, startsAt: `${from}:00+03:00`, endsAt: `${until}:00+03:00`, reason }); setClosing(false); await load(); }
    catch (cause) { setError(problemOf(cause)); } finally { setBusy(""); }
  };
  const reopen = async (ref: string) => {
    setBusy(ref); setError("");
    try { await apiClient.delete(`${base}/blocks/${ref}`); await load(); } catch (cause) { setError(problemOf(cause)); } finally { setBusy(""); }
  };
  if (problem && !entries.length) return <PageProblem what="calendar" title="Your calendar did not open" cause={problem} onRetry={load} compact />;
  const here = byDay.get(picked) ?? [];
  return (
    <div className={css.calendar}>
      <div className={css.month}>
        <header>
          <h2>{label(`${month}-01`, { month: "long", year: "numeric" })}{loading ? <Loader2 className={pay.spin} aria-label="Loading" /> : null}</h2>
          <span>{month !== today.slice(0, 7) && <button type="button" className={css.link} onClick={() => move(today.slice(0, 7))}>This month</button>}<button type="button" className={css.again} aria-label="Month before" onClick={() => move(shift(month, -1))}><ChevronLeft aria-hidden /></button><button type="button" className={css.again} aria-label="Month after" onClick={() => move(shift(month, 1))}><ChevronRight aria-hidden /></button></span>
        </header>
        <div className={css.week} aria-hidden>{["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((name) => <span key={name}>{name}</span>)}</div>
        <div className={css.grid}>
          {Array.from({ length: size }, (_, i) => {
            const key = `${month}-${String(i + 1).padStart(2, "0")}`, all = byDay.get(key) ?? [];
            return (
              <button key={key} type="button" style={i ? undefined : { gridColumnStart: lead + 1 }} data-tone={all.length ? toneOf(all.find((e) => toneOf(e) === "booked") ?? all[0]) : undefined} data-past={key < today || undefined} data-today={key === today || undefined}
                aria-pressed={key === picked} aria-label={`${label(key, { day: "numeric", month: "long" })}, ${all.length ? all.map((e) => `${LOOK[toneOf(e)].name}: ${e.title}`).join(", ") : "nothing"}`} onClick={() => pick(key)}>
                <b>{i + 1}</b>
                {all.slice(0, 2).map((e) => <span key={e.reference} data-tone={toneOf(e)}><i />{e.title}</span>)}
                {all.length > 2 && <small>{all.length - 2} more</small>}
              </button>
            );
          })}
        </div>
        <ul className={css.key}>{(Object.keys(LOOK) as Tone[]).map((tone) => <li key={tone} data-tone={tone}><i aria-hidden />{LOOK[tone].name}</li>)}</ul>
        {cut && <p className={css.wrong}>This month has more than can be shown. Pick one venue above.</p>}
      </div>
      <section className={css.day} aria-label={label(picked, { day: "numeric", month: "long" })} aria-live="polite">
        <h3>{label(picked, { weekday: "long", day: "numeric", month: "long" })}</h3>
        {here.length ? <ul>{here.map((e) => {
          const tone = toneOf(e), { Icon } = LOOK[tone];
          return <li key={e.reference} data-tone={tone}><i aria-hidden><Icon /></i><div><b>{e.title}</b><span>{hours(e)}</span><em>{says(e)}</em>
            {e.kind === "BLOCK" ? <button type="button" className={css.link} disabled={Boolean(busy)} onClick={() => void reopen(e.reference)}>{busy === e.reference ? <Loader2 className={pay.spin} aria-hidden /> : <LockOpen aria-hidden />}Open this time again</button>
              : <button type="button" className={css.link} onClick={() => (e.kind === "BOOKING" ? onBooking : onRequest)(e.reference)}>{e.kind === "BOOKING" ? "See the booking" : "See the request"}<ChevronRight aria-hidden /></button>}</div></li>;
        })}</ul> : !loading && <p>{picked < today ? "Nothing was booked." : "Free. Clients can ask for this day."}</p>}
        {error && !closing && <p className={css.wrong} role="alert">{error}</p>}
        {venues.length > 0 && picked >= today && (closing ? (
          <form onSubmit={(e) => { e.preventDefault(); void close(); }}>
            {venues.length > 1 && <label>Venue<select value={where} onChange={(e) => setWhere(e.target.value)}>{venues.map((v) => <option key={v.ref} value={v.ref}>{v.title}</option>)}</select></label>}
            <div><span>From (EAT)</span><DateTimeField label="Closed from (EAT)" value={from} onChangeAction={setFrom} buttonClassName={FIELD} /></div>
            <div><span>Until (EAT)</span><DateTimeField label="Closed until (EAT)" value={until} onChangeAction={setUntil} buttonClassName={FIELD} /></div>
            <div role="radiogroup" aria-label="Why" className={css.why}>{REASONS.map(([key, name]) => <button key={key} type="button" role="radio" aria-checked={reason === key} onClick={() => setReason(key)}>{name}</button>)}</div>
            {error && <p className={css.wrong} role="alert">{error}</p>}
            <footer><button type="button" className={pay.ghost} disabled={Boolean(busy)} onClick={() => { setClosing(false); setError(""); }}>Back</button><button className={pay.go} disabled={Boolean(busy)}>{busy === "close" ? <Loader2 className={pay.spin} aria-hidden /> : null}Close this time</button></footer>
          </form>
        ) : <button type="button" className={pay.ghost} onClick={startClosing}><CalendarOff aria-hidden />Close time on this day</button>)}
      </section>
    </div>
  );
}
