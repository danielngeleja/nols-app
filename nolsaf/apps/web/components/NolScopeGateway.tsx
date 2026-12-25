"use client";

import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { ArrowRight, BedDouble, Building2, Bus, CalendarDays, Car, Compass, House, Minus, Mountain, Pause, Pin, PinOff, Plane, PlaneLanding, Play, Plus, RefreshCw, Route, Ship, Trees, Users, Waves, BookUser, type LucideIcon } from "lucide-react";
import { fmtUSD, seasonFit, type ReportDestination } from "@/lib/nolscopeEstimateReport";
import { dearestDay, tripDays, type DayEstimate, type TripDay } from "@/lib/nolscopeDays";
import css from "./NolScopeGateway.module.css";

const IDEAS: Array<{ label: string; Icon: LucideIcon; codes: [string, string]; nights: number }> = [
  { label: "Safari", Icon: Trees, codes: ["ARUSHA", "SERENGETI"], nights: 3 },
  { label: "Island", Icon: Waves, codes: ["DAR_ES_SALAAM", "ZANZIBAR"], nights: 4 },
  { label: "Crater", Icon: Mountain, codes: ["ARUSHA", "NGORONGORO"], nights: 2 },
];
const MOVES: Record<string, LucideIcon> = { arrive: PlaneLanding, home: House, flight: Plane, ferry: Ship, bus: Bus };
const MAX_NIGHTS = 30, STEP_MS = 2600;
/** The general visitor rate, used until a passport is chosen. */
const ANY = "XX";

type Trip = { nationality: string; adults: number; startDate: string; tier: string; destinations: { code: string; days: number }[] };
type Answer = { key: string; data: DayEstimate };

/** Keeps the last price on screen while a new one is read, so nothing jumps to empty. */
function usePreview(body: string, turn: number) {
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [failed, setFailed] = useState("");
  const seen = useRef(new Map<string, DayEstimate>());
  useEffect(() => {
    if (!body) return;
    const known = seen.current.get(body);
    if (known) { setAnswer({ key: body, data: known }); setFailed(""); return; }
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const res = await fetch("/api/public/nolscope/preview", { method: "POST", body, signal: controller.signal, headers: { "Content-Type": "application/json" } });
        if (!res.ok) throw new Error();
        const data: DayEstimate = await res.json();
        if (!Number.isFinite(data.totalAvg) || !data.breakdown?.transport || !data.route?.length) throw new Error();
        seen.current.set(body, data);
        if (!controller.signal.aborted) { setAnswer({ key: body, data }); setFailed(""); }
      } catch {
        if (!controller.signal.aborted) setFailed(body);
      }
    }, 250);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [body, turn]);
  return { price: answer?.data ?? null, busy: Boolean(body) && answer?.key !== body && failed !== body, failed: Boolean(body) && failed === body };
}

export default function NolScopeGateway({ passports, places, loading, onStart }: {
  passports: Array<{ code: string; label: string }>; places: ReportDestination[]; loading: boolean; onStart: (trip: Trip) => void;
}) {
  const [choice, setChoice] = useState("");
  const [adults, setAdults] = useState(2);
  const [extra, setExtra] = useState(0);
  const [nationality, setNationality] = useState("");
  const [tier, setTier] = useState("standard");
  const [dates, setDates] = useState<string[]>([]);
  const [month, setMonth] = useState(0);
  const [kept, setKept] = useState<{ label: string; total: number } | null>(null);
  const [turn, setTurn] = useState(0);
  useEffect(() => {
    const now = new Date();
    setDates(Array.from({ length: 12 }, (_, i) => new Date(Date.UTC(now.getFullYear(), now.getMonth() + i + 1, 1)).toISOString().slice(0, 10)));
  }, []);

  const routes = IDEAS.filter((idea) => idea.codes.every((code) => places.some((place) => place.code === code)));
  const route = routes.find((idea) => idea.label === choice) ?? routes[0];
  const startDate = dates[month] ?? "", stop = places.find((place) => place.code === route?.codes[1]);
  const fit = stop && startDate ? seasonFit(stop, Number(startDate.slice(5, 7))) : null;
  const nights = (route?.nights ?? 0) + extra;
  const destinations = route?.codes.map((code, i) => ({ code, days: i ? nights : 1 })) ?? [];
  const trip = { nationality, tier, startDate, destinations, adults };
  const { price, busy, failed } = usePreview(route && startDate ? JSON.stringify({ nationality: nationality || ANY, tier, startDate, destinations, travelers: { adults, children: 0 } }) : "", turn);
  const days = useMemo(() => (price ? tripDays(price, (code) => places.find((place) => place.code === code)?.name ?? code) : null), [price, places]);
  const difference = price && kept ? Math.round(price.totalAvg) - Math.round(kept.total) : 0;
  const local = price?.breakdown.parkFees.detail?.some((fee) => fee.rateCategory === "resident"), updated = price?.dataFreshness?.lastUpdatedAt;

  return (
    <section className={css.gateway} aria-label="NoLScope trip cost estimator">
      <header className={css.heading}><p><Compass aria-hidden />NoLScope</p><h1>Estimate your Tanzania trip</h1><span>Free, no sign-up</span></header>
      <div className={css.card} aria-busy={busy}>
        <div className={css.top}>
          <div className={css.routes} role="group" aria-label="Trip">
            {routes.map(({ label, Icon }) => <button key={label} type="button" aria-pressed={route?.label === label} onClick={() => { setChoice(label); setExtra(0); }}><Icon aria-hidden />{label}</button>)}
            <button type="button" onClick={() => onStart({ ...trip, destinations: [] })}><Route aria-hidden />My own route</button>
          </div>
          {price && <p className={css.total} aria-live="polite" aria-atomic="true" data-busy={busy || undefined}>
            <strong>{fmtUSD(price.totalAvg)}</strong>
            <span>{fmtUSD(price.totalAvg / Math.max(1, adults))} each{!nationality ? ", any passport" : local ? ", East African park rates" : ""}</span>
          </p>}
        </div>

        {days ? <Days key={price?.route.map((one) => one.code).join()} days={days} /> : (
          <div className={css.waiting} role="status">
            {failed || (!route && !loading) ? <><p>{route ? "The prices did not load" : "Choose your own places to see a price"}</p>{route && <button type="button" onClick={() => setTurn((now) => now + 1)}><RefreshCw aria-hidden />Try again</button>}</>
              : <><div aria-hidden>{[38, 88, 70, 70, 24].map((tall, i) => <i key={i} style={{ height: tall, animationDelay: `${i * 120}ms` }} />)}</div><p>Reading NoLSAF rates</p></>}
          </div>
        )}
        {failed && days && <p className={css.old} role="alert">That change was not priced. This is the price before it. <button type="button" onClick={() => setTurn((now) => now + 1)}>Try again</button></p>}

        {route && <div className={css.set}>
          <div className={css.step}>
            <button type="button" aria-label="Remove a night" disabled={nights <= 1} onClick={() => setExtra(extra - 1)}><Minus aria-hidden /></button><b>{nights + 1} nights</b>
            <button type="button" aria-label="Add a night" disabled={nights >= MAX_NIGHTS} onClick={() => setExtra(extra + 1)}><Plus aria-hidden /></button>
          </div>
          <label title={fit?.text}><CalendarDays aria-hidden /><select aria-label="Month" value={month} onChange={(event) => setMonth(Number(event.target.value))}>{dates.map((date, i) => <option key={date} value={i}>{new Date(date).toLocaleDateString("en-GB", { timeZone: "UTC", month: "short", year: "numeric" })}</option>)}</select></label>
          <label><Users aria-hidden /><select aria-label="Travelers" value={adults} onChange={(event) => setAdults(Number(event.target.value))}>{Array.from({ length: 10 }, (_, i) => <option key={i} value={i + 1}>{i + 1} {i ? "adults" : "adult"}</option>)}</select></label>
          <label><BedDouble aria-hidden /><select aria-label="Stay style" value={tier} onChange={(event) => setTier(event.target.value)}><option value="budget">Budget</option><option value="standard">Standard</option><option value="luxury">Luxury</option></select></label>
          <label className={css.passport}><BookUser aria-hidden /><select aria-label="Passport country" value={nationality} onChange={(event) => setNationality(event.target.value)}><option value="">Any passport</option>{passports.filter((one) => one.code !== ANY).map((one) => <option key={one.code} value={one.code}>{one.label}</option>)}</select></label>
          <div className={css.acts}>
            <button type="button" aria-pressed={Boolean(kept)} disabled={!price && !kept} aria-label={kept ? "Stop comparing" : "Compare"} title={kept ? kept.label : "Keep this price and compare the next one"}
              onClick={() => setKept(kept || !price ? null : { label: `${route?.label}, ${nights + 1} nights, ${adults} ${adults === 1 ? "adult" : "adults"}, ${tier}`, total: price.totalAvg })}>{kept ? <PinOff aria-hidden /> : <Pin aria-hidden />}<span>{kept ? "Stop" : "Compare"}</span></button>
            <button type="button" className={css.go} onClick={() => onStart(trip)}>Make it yours<ArrowRight aria-hidden /></button>
          </div>
        </div>}
        {(fit || (kept && price)) && <p className={css.told}>
          {kept && price ? <><b>{difference ? `${fmtUSD(Math.abs(difference))} ${difference > 0 ? "more" : "less"}` : "Same price"}</b> {difference ? "than" : "as"} {kept.label} at {fmtUSD(kept.total)}</> : fit && <><b>{fit.label}</b> {fit.text}</>}
        </p>}
      </div>
      <p className={css.note}>{price && <>Usually {fmtUSD(price.totalMin)} to {fmtUSD(price.totalMax)}. </>}Flights to Tanzania are not included.{updated && ` Rates updated ${new Date(updated).toLocaleDateString("en-GB", { month: "short", year: "numeric", timeZone: "Africa/Dar_es_Salaam" })}.`}</p>
    </section>
  );
}

/** Each day is a column on one line. The light walks the trip once and rests on the day that costs most. */
function Days({ days }: { days: TripDay[] }) {
  const [at, setAt] = useState(0);
  const [walking, setWalking] = useState(false);
  const box = useRef<HTMLDivElement>(null), row = useRef<HTMLDivElement>(null);
  const now = Math.min(at, days.length - 1), day = days[now], most = dearestDay(days), top = Math.max(1, days[most].total), many = days.length > 9;

  useEffect(() => {
    if (!box.current) return;
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) { setAt(most); return; }
    const watch = new IntersectionObserver(([seen]) => { if (seen.isIntersecting) { setWalking(true); watch.disconnect(); } }, { threshold: 0.4 });
    watch.observe(box.current);
    return () => watch.disconnect();
    // Starts once for each trip, not on every new price.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (!walking) return;
    const timer = setTimeout(() => { if (now >= days.length - 1) { setWalking(false); setAt(most); } else setAt(now + 1); }, STEP_MS);
    return () => clearTimeout(timer);
  }, [walking, now, days.length, most]);
  // Long trips slide sideways inside the card; the page itself never moves.
  useEffect(() => {
    const line = row.current, one = line?.children[now] as HTMLElement | undefined;
    if (line && one && line.scrollWidth > line.clientWidth) line.scrollTo({ left: one.offsetLeft - line.clientWidth / 2 + one.offsetWidth / 2, behavior: "smooth" });
  }, [now]);

  return (
    <div ref={box}>
      <div ref={row} className={css.days} role="group" aria-label="Days of the trip" data-many={many || undefined}>
        {days.map((one, i) => {
          const Icon = MOVES[one.move ?? ""] ?? (one.move ? Car : IDEAS.find((idea) => idea.codes[1] === one.code)?.Icon ?? Building2);
          return (
            <button key={i} type="button" className={css.day} aria-pressed={i === now} aria-label={`Day ${i + 1}, ${one.says}, ${fmtUSD(one.total)}`} style={{ "--i": Math.min(i, 9) } as CSSProperties} onClick={() => { setWalking(false); setAt(i); }}>
              <span className={css.pole}>
                <span className={css.amount}>{(!many || i === now) && fmtUSD(one.total)}</span>
                <span className={css.column} style={{ "--share": one.total / top } as CSSProperties}>{one.costs.map((cost) => <i key={cost.label} data-kind={cost.kind} style={{ flexGrow: cost.amount }} />)}</span>
              </span>
              <span className={css.foot}><em><Icon aria-hidden /></em>{many ? i + 1 : `Day ${i + 1}`}</span>
            </button>
          );
        })}
      </div>
      <div className={css.talk}>
        <div key={now}><p><b>{day.says}</b>{now === most && <span>Costs the most</span>}</p>
          <ul>{day.costs.map((cost) => <li key={cost.label}><i data-kind={cost.kind} aria-hidden />{cost.label} <b>{fmtUSD(cost.amount)}</b></li>)}{day.note && <li>{day.note}</li>}</ul></div>
        <button type="button" onClick={() => { if (!walking && now >= days.length - 1) setAt(0); setWalking(!walking); }} aria-label={walking ? "Pause the walk through the days" : "Walk through the days"} title={walking ? "Pause" : "Walk through the days"}>{walking ? <Pause aria-hidden /> : <Play aria-hidden />}</button>
      </div>
    </div>
  );
}
