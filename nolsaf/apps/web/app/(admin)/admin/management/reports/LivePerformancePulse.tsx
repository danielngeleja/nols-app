"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Building2, CalendarCheck, Coins, RefreshCw, UserRound, WifiOff } from "lucide-react";
import apiClient from "@/lib/apiClient";
import MoneyFlow from "@/components/admin/reports/MoneyFlow";
import css from "@/components/admin/reports/reports.module.css";
import { againstBefore, dayName, eatDay, fullMoney, incomeOf, paidBy, sumMoney, type MoneyDay } from "@/lib/reportMoney";

const DAYS = 30;
type Pulse = {
  days: MoneyDay[];
  before: number;
  sinceStart: number;
  bookings: number;
  waiting: number;
  signedIn: number;
  at: string;
};

const number = (value: unknown) => Number(value) || 0;

/** What was earned since the start is a long count, so it is read once, not every minute. */
async function readPulse(ever: number | null): Promise<Pulse> {
  const [money, summary] = await Promise.all([
    apiClient.get(`/api/admin/stats/money?from=${eatDay(DAYS * 2 - 1)}&to=${eatDay()}${ever === null ? "&all=1" : ""}`),
    apiClient.get("/api/admin/summary"),
  ]);
  const days: MoneyDay[] = money.data.days;
  return {
    days: days.slice(-DAYS),
    before: incomeOf(sumMoney(days.slice(0, -DAYS))),
    sinceStart: ever ?? number(money.data.sinceStart),
    bookings: number(summary.data?.bookings),
    waiting: number(summary.data?.pendingApprovals),
    signedIn: number(summary.data?.activeSessions),
    at: new Date().toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Africa/Dar_es_Salaam" }),
  };
}

export default function LivePerformancePulse() {
  const [pulse, setPulse] = useState<Pulse | null>(null);
  const [lost, setLost] = useState(false);
  const [busy, setBusy] = useState(true);
  const [picked, setPicked] = useState<string | null>(null);

  const ever = useRef<number | null>(null);
  const load = useCallback(async () => {
    try {
      const next = await readPulse(ever.current);
      ever.current = next.sinceStart;
      setPulse(next);
      setLost(false);
    } catch {
      setLost(true);
    } finally {
      setBusy(false);
    }
  }, []);
  useEffect(() => {
    void load();
    const timer = window.setInterval(() => void load(), 60_000);
    return () => window.clearInterval(timer);
  }, [load]);
  const again = () => { setBusy(true); void load(); };

  if (!pulse) {
    return lost
      ? <p className={css.note} role="alert"><WifiOff aria-hidden />The figures could not be read.<button type="button" className={css.act} onClick={again}>Try again</button></p>
      : <section className={css.card} role="status" aria-label="Reading the figures" style={{ minHeight: 330 }} />;
  }

  const total = sumMoney(pulse.days), income = incomeOf(total), any = pulse.days.filter((day) => paidBy(day) + incomeOf(day) > 0);
  const most = Math.max(...pulse.days.map((day) => Math.max(paidBy(day), incomeOf(day))));
  const best = any.reduce<MoneyDay | null>((top, day) => (!top || paidBy(day) > paidBy(top) ? day : top), null);
  const shown = pulse.days.find((day) => day.day === picked) ?? any[any.length - 1];
  const height = (value: number) => ({ height: value > 0 ? `${Math.max(3, (value / most) * 100)}%` : 0 });

  return (
    <>
      <section className={css.card}>
        <header>
          <h2>{income ? `NoLSAF earned TSh ${fullMoney(income)} in the last ${DAYS} days` : `No income in the last ${DAYS} days`}</h2>
          <p>{lost ? "Not updated, trying again" : `Updated ${pulse.at} EAT`}<button type="button" className={css.again} data-on={busy || undefined} onClick={again} aria-label="Read the figures again"><RefreshCw aria-hidden /></button></p>
        </header>
        {(income > 0 || pulse.before > 0) && <p>{againstBefore(income, pulse.before, DAYS)}</p>}
        <MoneyFlow money={total} />
        {shown ? (
          <>
            <div className={css.days} role="group" aria-label={`Money by day, last ${DAYS} days`}>
              {pulse.days.map((day) => (
                <button key={day.day} type="button" aria-pressed={day === shown} onClick={() => setPicked(day.day)} aria-label={`${dayName(day.day)}: customers paid TSh ${fullMoney(paidBy(day))}, NoLSAF earned TSh ${fullMoney(incomeOf(day))}`}>
                  <i style={height(paidBy(day))} /><i style={height(incomeOf(day))} />
                </button>
              ))}
            </div>
            <p className={css.scale} aria-hidden><span>{dayName(pulse.days[0].day)}</span><span>Today</span></p>
            <p className={css.said} aria-live="polite">
              <b>{dayName(shown.day, { weekday: "short", day: "numeric", month: "short" })}</b>
              <span><i />Customers paid <b>TSh {fullMoney(paidBy(shown))}</b></span>
              <span><i data-ours />NoLSAF earned <b>TSh {fullMoney(incomeOf(shown))}</b></span>
            </p>
            <p className={css.calm}>Money came in on {any.length} of {DAYS} days.{best && paidBy(best) > 0 ? ` Best day was ${dayName(best.day)}, when customers paid TSh ${fullMoney(paidBy(best))}.` : ""}</p>
          </>
        ) : <p className={css.calm}>Each day shows here once money comes in from any source. <Link href="/admin/bookings">See bookings</Link></p>}
      </section>

      <section className={css.card} aria-label="Right now">
        <ul className={css.stops}>
          <li><Link href="/admin/bookings"><i aria-hidden><CalendarCheck /></i><b>{fullMoney(pulse.bookings)}</b><span>Bookings in 24 hours</span></Link></li>
          <li><Link href="/admin/properties/previews"><i aria-hidden><Building2 /></i><b>{fullMoney(pulse.waiting)}</b><span>Listings to review</span></Link></li>
          <li><div><i aria-hidden><UserRound /></i><b>{fullMoney(pulse.signedIn)}</b><span>Active in 15 minutes</span></div></li>
          <li data-split><Link href="/admin/management/reports/revenue"><i aria-hidden><Coins /></i><b>TSh {fullMoney(pulse.sinceStart)}</b><span>Earned since the start</span></Link></li>
        </ul>
      </section>
    </>
  );
}
