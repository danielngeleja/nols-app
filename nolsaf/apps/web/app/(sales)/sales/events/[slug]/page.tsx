"use client";

/**
 * One event as a partner works on it: what to do next, then three jobs, one to
 * a part. Bring guests, bring owners, and keep their own places open for the
 * event nights (docs/SALES_DISTRIBUTION.md, Event stays).
 */
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { ArrowRight, BedDouble, CalendarCheck, Check, ChevronLeft, ClipboardCheck, Eye, Handshake, HousePlus, Loader2, Megaphone, RefreshCw, Users, Wallet } from "lucide-react";
import SalesShell from "@/components/SalesShell";
import { Compare, Flow, PERIODS, Visits, money, n } from "@/components/sales/EventGraphs";
import graphs from "@/components/sales/event-graphs.module.css";
import apiClient from "@/lib/apiClient";
import type { InsightData } from "@/lib/eventGraphs";
import { distance, eventDays, longWeekday, shortDay } from "@/lib/eventStays";
import { daysLeft, stepInWords, type Part, type PartnerEvent } from "@/lib/partnerEvent";
import ShareCard from "../ShareCard";
import css from "../partner-events.module.css";

const PARTS = [["guests", "Guests", Users], ["owners", "Owners", HousePlus], ["places", "My places", BedDouble]] as const;
const STEP_ICON = { SHARE: Megaphone, ROOMS: BedDouble, OWNERS: HousePlus, REMIND: RefreshCw };
const share = (part: number, of: number) => `${Math.min(100, (part / Math.max(1, of)) * 100)}%`;

/** Read again when the period changes; the graphs already shown stay until then. */
function useInsights(slug: string, days: number) {
  const [attempt, setAttempt] = useState(0);
  const [answer, setAnswer] = useState<{ ask: string; ok: boolean } | null>(null);
  const [data, setData] = useState<InsightData | null>(null);
  const ask = `${slug}:${days}:${attempt}`;
  useEffect(() => {
    let live = true;
    apiClient.get<InsightData>(`/api/sales/events/${encodeURIComponent(slug)}/insights`, { params: { days } })
      .then((r) => { if (live) { setData(r.data); setAnswer({ ask, ok: true }); } }).catch(() => { if (live) setAnswer({ ask, ok: false }); });
    return () => { live = false; };
  }, [ask, days, slug]);
  const waiting = answer?.ask !== ask;
  return { data, waiting, failed: !waiting && !answer?.ok, again: () => setAttempt((now) => now + 1) };
}

export default function PartnerEventPage() {
  const slug = String(useParams<{ slug: string }>()?.slug ?? "");
  const [data, setData] = useState<PartnerEvent | null>(null);
  const [error, setError] = useState("");
  const [part, setPart] = useState<Part>("guests");
  const [city, setCity] = useState("");
  const [days, setDays] = useState<number>(30);
  const insight = useInsights(slug, days);

  const load = useCallback(async () => {
    setError("");
    try { setData((await apiClient.get<PartnerEvent>(`/api/sales/events/${encodeURIComponent(slug)}`)).data); }
    catch (cause: any) { setError(cause?.response?.data?.error || "Could not load this event."); }
  }, [slug]);
  useEffect(() => { void load(); }, [load]);
  // A message may point straight at one part.
  useEffect(() => { const asked = new URLSearchParams(window.location.search).get("part"); if (PARTS.some(([key]) => key === asked)) setPart(asked as Part); }, []);
  const go = (to: Part, at?: string | null) => {
    setPart(to); if (at !== undefined) setCity(at ?? "");
    window.history.replaceState(window.history.state, "", `${window.location.pathname}?part=${to}`);
  };

  if (!data) return <SalesShell><div className={css.page}><Link href="/sales/events" className={css.back}><ChevronLeft aria-hidden />Events</Link><div className={css.quiet} role={error ? "alert" : "status"}>{error ? <><b>{error}</b><button type="button" onClick={() => void load()}>Try again</button></> : <><Loader2 className="animate-spin" aria-hidden /><b>Opening the event</b></>}</div></div></SalesShell>;

  const { event, cities, mine, next } = data, left = daysLeft(event, data.today), over = event.state === "ENDED", off = Boolean(data.blocked) || over;
  const bookable = cities.filter((c) => c.region), ownerCity = bookable.find((c) => c.slug === city)?.slug ?? next.find((s) => s.kind === "OWNERS")?.city ?? bookable[0]?.slug ?? "";
  const figures = insight.data, s = figures?.steps, o = figures?.owners;
  const state = insight.failed ? <div className={css.quiet} role="alert"><b>Your figures did not load</b><button type="button" onClick={insight.again}>Try again</button></div> : <div className={css.quiet} role="status"><Loader2 className="animate-spin" aria-hidden /><b>Counting</b></div>;
  const period = <div className={graphs.filters}><div role="group" aria-label="Period">{PERIODS.map(([value, label]) => <button key={value} type="button" aria-pressed={days === value} onClick={() => setDays(value)}>{label}</button>)}</div></div>;

  return (
    <SalesShell><div className={css.page}>
      <Link href="/sales/events" className={css.back}><ChevronLeft aria-hidden />Events</Link>
      <header className={css.top}>
        <div className={css.title}>
          <i aria-hidden style={{ "--part": over ? "100%" : left == null ? "0%" : `${Math.max(4, 100 - (left / 365) * 100)}%` } as React.CSSProperties}><span>{over ? <Check /> : left == null ? "?" : left > 0 ? <><b>{n(left)}</b><small>{left === 1 ? "day" : "days"}</small></> : <small>Now</small>}</span></i>
          <div><h1>{event.name}</h1><p>{eventDays(event)}{over ? ", over" : ""}</p></div>
        </div>
        {next.length ? (
          <ol className={css.next} aria-label="What to do next">
            {next.map((step, i) => { const { title, note, act, part: to } = stepInWords(step), Icon = STEP_ICON[step.kind]; return (
              <li key={step.kind}><button type="button" onClick={() => go(to, step.kind === "OWNERS" ? step.city : undefined)} data-first={i === 0 || undefined}><i aria-hidden><Icon /></i><span><b>{title}</b><small>{note}</small></span><em>{act}<ArrowRight aria-hidden /></em></button></li>
            ); })}
          </ol>
        ) : null}
      </header>
      {data.blocked ? <p className={css.blocked} role="status">{data.blocked}</p> : null}

      <nav className={css.parts} aria-label="Parts of this event">{PARTS.map(([key, label, Icon]) => <button key={key} type="button" aria-current={part === key ? "page" : undefined} onClick={() => go(key)}><Icon aria-hidden />{label}{key === "places" && mine.length ? <small>{n(mine.length)}</small> : null}</button>)}</nav>

      {part === "guests" ? (
        <>
          {over ? null : <ShareCard who="guests" event={event} programme={data.programme} url={data.url} cities={bookable} city={city} onCity={setCity} off={off} />}
          {period}
          {figures && s && !insight.failed ? (
            <div className={graphs.cards} data-waiting={insight.waiting || undefined}>
              <section className={`${graphs.card} ${graphs.wide}`} aria-label="Your guests">
                <header><h2>Your guests</h2><p className={graphs.totals}><span><b>{money(figures.value) || "TSh 0"}</b> paid by guests</span>{data.earning || figures.earned.length ? <span><b>{money(figures.earned) || "TSh 0"}</b> you earned</span> : null}</p></header>
                <Flow name="Your guests at each step" steps={[
                  { label: "Opened", value: s.visited, Icon: Eye }, { label: "Viewed", value: s.viewed, Icon: BedDouble, lost: s.visited > s.viewed ? `${n(s.visited - s.viewed)} left` : "" },
                  { label: "Booked", value: s.booked, Icon: CalendarCheck, lost: s.viewed > s.booked ? `${n(s.viewed - s.booked)} left` : "" },
                  { label: "Paid", value: s.paid, Icon: Wallet, lost: [s.waiting ? `${n(s.waiting)} not paid yet` : "", s.cancelled ? `${n(s.cancelled)} cancelled` : ""].filter(Boolean).join(", ") },
                ]} />
              </section>
              <Visits data={figures} mine />
              <Compare data={figures} hide={["events", "partners"]} />
            </div>
          ) : state}
          {data.earning ? (
            <details className={css.earn}><summary>What a booking earns you</summary><ul>
              <li><b>A place you signed</b>Your usual commission</li><li><b>A place nobody signed</b>Your referral rate</li>
              <li><b>A place another partner signed</b>{data.sharerRatePercent ? `${data.sharerRatePercent}% of NoLSAF's commission. Theirs does not change` : "Nothing for this event. That partner earns it"}</li>
            </ul></details>
          ) : null}
        </>
      ) : part === "owners" ? (
        <>
          <section className={graphs.card} aria-label="Places each city needs">
            <header><h2>Places to sleep, city by city</h2><p className={css.key}><span><i />Ready</span><span><i data-coming />On the way</span></p></header>
            <ul className={css.goals}>{bookable.map((c) => (
              <li key={c.slug}><button type="button" aria-pressed={ownerCity === c.slug} onClick={() => setCity(c.slug)}>
                <span><b>{c.region}</b><em>{c.ready} of {c.wanted}</em></span>
                <i aria-hidden><u style={{ width: share(c.ready, c.wanted) }} /><u data-coming style={{ width: share(Math.min(c.coming, Math.max(0, c.wanted - c.ready)), c.wanted) }} /></i>
              </button></li>
            ))}</ul>
          </section>
          {over || !ownerCity ? null : <ShareCard who="owners" event={event} programme={data.programme} url={data.ownersUrl} cities={bookable} city={ownerCity} onCity={setCity} off={off} />}
          {period}
          {o && !insight.failed ? (
            <section className={graphs.card} aria-label="Owners from your link" style={{ opacity: insight.waiting ? 0.55 : 1 }}>
              <header><h2>Owners from your link</h2></header>
              <Flow name="Owners at each step" steps={[{ label: "Opened", value: o.opened, Icon: Eye }, { label: "Started", value: o.started, Icon: Handshake }, { label: "Checked", value: o.checked, Icon: ClipboardCheck }, { label: "Joined", value: o.joined, Icon: HousePlus }]} />
              <p className={css.rule}><Handshake aria-hidden /><span>{o.started ? <><b>{n(o.asked)}</b> asked for a visit, <b>{n(o.started - o.asked)}</b> listed by themselves. </> : null}NoLSAF chooses who visits, and sees that the owner came from you. When you are chosen, the owner is in <Link href="/sales/leads">your leads</Link>.</span></p>
            </section>
          ) : state}
        </>
      ) : mine.length ? (
        <section className={graphs.card} aria-label="Your places near this event">
          <header><h2>Your places near the venue</h2>{data.roomsOpenOn ? <p className={css.key}>Rooms open for booking on {longWeekday(data.roomsOpenOn)} {shortDay(data.roomsOpenOn)}</p> : null}</header>
          <ul className={css.mine}>{mine.map((p, i) => (
            <li key={`${p.title}${i}`} data-full={p.free === 0 || undefined}>
              <i aria-hidden style={{ "--part": p.free == null || !p.rooms ? "0%" : share(p.free, p.rooms) } as React.CSSProperties}><span>{p.free ?? <BedDouble />}</span></i>
              <p><b>{p.title}</b><small>{p.region}, {distance(p)}</small></p>
              <em>{p.free == null ? "Not open yet" : p.free ? `${p.free === 1 ? "room" : "rooms"} free` : "Ask for more nights"}</em>
            </li>
          ))}</ul>
          <p className={css.rule}><BedDouble aria-hidden /><span>Free rooms are for the event nights. Owners open and close them in their own calendar. <Link href="/sales/properties">See your properties</Link></span></p>
        </section>
      ) : (
        <div className={css.quiet}><i aria-hidden><BedDouble /></i><b>You have not signed a place near this event</b>{over ? null : <button type="button" onClick={() => go("owners")}>Invite an owner</button>}</div>
      )}
    </div></SalesShell>
  );
}
