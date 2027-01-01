"use client";

// Who is on NoLSAF, read like a market: people online, who paid and who left,
// where visits end and why, and everyone who is here now. Steps exist only for people who allowed analytics.

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Building2, Car, ChevronRight, Eye, Monitor, Phone, Shield, Smartphone, Tablet, TriangleAlert, Users, type LucideIcon } from "lucide-react";
import DateTimeField from "@/components/ui/DateTimeField";
import Popup from "@/components/ui/Popup";
import apiClient from "@/lib/apiClient";
import { whileVisible } from "@/lib/whileVisible";
import { ListState } from "../../disbursements/_components/DeskBits";
import { eatDate, eatTime, whatWentWrong } from "../../disbursements/_components/payoutWords";
import shared from "../broadcasts/broadcasts.module.css";
import Journey from "./Journey";
import { causes, Chart, Watch } from "./Market";
import { DEVICES, ENDED, LANES, lasted, roleKey, roleName, SENT, stepSays, TROUBLES, whoIs, type Market, type Online, type Person, type Role, type Visit } from "./steps";
import type { Trouble } from "@/lib/visitSteps";
import css from "./online.module.css";
import map from "./market.module.css";

const ROLES: Array<{ key: Role; name: string; Icon: LucideIcon }> = [{ key: "visitors", name: "Visitors", Icon: Eye }, { key: "users", name: "Customers", Icon: Users }, { key: "drivers", name: "Drivers", Icon: Car }, { key: "owners", name: "Owners", Icon: Building2 }, { key: "admins", name: "Admins", Icon: Shield }];
const SCREENS: Record<Person["device"], LucideIcon> = { PHONE: Smartphone, APP: Smartphone, TABLET: Tablet, COMPUTER: Monitor };
const PERIODS = { today: "Today", week: "7 days", month: "30 days", year: "12 months", own: "Dates" };
const DAYS = { today: 0, week: 6, month: 29, year: 364 };
type Period = keyof typeof PERIODS;
const DAY = 86_400_000, EAT = 3 * 3_600_000;
/** Midnight in East Africa Time, so many days ago. */
const midnight = (ago: number) => new Date(Math.floor((Date.now() + EAT) / DAY) * DAY - EAT - ago * DAY);
type Left = { visit: string; name: string | null; at: string; device: Person["device"]; lane: number; trouble: Trouble | null };
/** With hundreds online, those who are stuck and the latest few are enough to begin with. */
const FIRST = 12;
const number = (n: number) => n.toLocaleString("en-US");
const since = (time: string) => Math.max(0, Date.now() - new Date(time).getTime());

export default function OnlinePage() {
  const [data, setData] = useState<Online | null>(null), [cause, setCause] = useState<unknown>(null), [loading, setLoading] = useState(true), [role, setRole] = useState<Role | "">("");
  const [period, setPeriod] = useState<Period>("today"), [own, setOwn] = useState({ from: "", to: "" });
  const [road, setRoad] = useState<Market & { from: Date; to: Date } | null>(null), [roadWrong, setRoadWrong] = useState(""), [lane, setLane] = useState(0), [full, setFull] = useState(false);
  const [stop, setStop] = useState<number | null>(null), [left, setLeft] = useState<Left[] | null>(null), [leftWrong, setLeftWrong] = useState(""), [asking, setAsking] = useState(false);
  const [open, setOpen] = useState(""), [visit, setVisit] = useState<Visit | null>(null), [visitWrong, setVisitWrong] = useState("");

  const load = useCallback(async () => {
    try { const answer = await apiClient.get<Online>("/api/admin/online"); setData(answer.data); setCause(null); }
    catch (error) { setCause(error); } finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(); return whileVisible(load, 15_000); }, [load]);
  useEffect(() => {
    let mine = true;
    if (period === "own" && !(own.from && own.to)) return;
    const read = async () => {
      const from = period === "own" ? new Date(`${own.from}:00+03:00`) : midnight(DAYS[period]), to = period === "own" ? new Date(`${own.to}:00+03:00`) : new Date();
      try { const { data: answer } = await apiClient.get<Market>("/api/admin/online/road", { params: { from: from.toISOString(), to: to.toISOString(), lane } }); if (mine) { setRoad({ ...answer, from, to }); setRoadWrong(""); } }
      catch (error) { if (mine) setRoadWrong(whatWentWrong(error, "The chart could not be read.")); }
    };
    void read();
    // Chosen dates are over, so they do not move.
    const stopReading = period === "own" ? () => undefined : whileVisible(read, 20_000);
    return () => { mine = false; stopReading(); };
  }, [period, own, lane]);
  useEffect(() => {
    if (!open) return;
    let mine = true;
    setVisit(null); setVisitWrong("");
    apiClient.get<Visit>(`/api/admin/online/visit/${open}`).then(({ data: answer }) => { if (mine) setVisit(answer); }, (error) => { if (mine) setVisitWrong(whatWentWrong(error, "These steps could not be read.")); });
    return () => { mine = false; };
  }, [open]);

  const people = data?.people.filter((person) => !role || roleKey(person) === role) ?? [], only = ROLES.find(({ key }) => key === role);
  // Someone who is stuck comes first: there is still time to help.
  const sorted = [...people].sort((a, b) => Number(Boolean(b.trouble)) - Number(Boolean(a.trouble))), stuck = data?.people.filter(({ trouble }) => trouble).length ?? 0;
  const rows = useMemo(() => road?.rows.filter((row) => !lane || row.lane === lane) ?? [], [road, lane]);
  const ended = road ? [0, 1, 2, 3, 4].map((n) => rows.reduce((total, row) => row.reached === n && !row.here && row.trouble !== SENT ? total + row.visits : total, 0)) : [];
  const shown = stop ?? (ended.some(Boolean) ? ended.indexOf(Math.max(...ended)) : null), why = road && shown !== null ? causes(rows, shown) : [];
  const choose = (next: number | null) => { setStop(next); setLeft(null); setLeftWrong(""); };
  const seeWho = async () => {
    if (!road || shown === null) return;
    setAsking(true); setLeftWrong("");
    try { setStop(shown); setLeft((await apiClient.get<{ visits: Left[] }>("/api/admin/online/left", { params: { stop: shown, lane, from: road.from.toISOString(), to: road.to.toISOString() } })).data.visits); }
    catch (error) { setLeftWrong(whatWentWrong(error, "The visits could not be read.")); } finally { setAsking(false); }
  };
  const today = new Date(Date.now() + EAT).toISOString().slice(0, 10);
  return (
    <div className={shared.page}>
      <section className={shared.desk} aria-busy={loading}>
        <header className={`${shared.top} ${shared.flow} ${css.top}`}>
          <div><Link href="/admin/management" aria-label="Back to Management"><ArrowLeft aria-hidden /></Link><h1>Online now</h1></div>
          <nav aria-label="Who is online">{ROLES.map(({ key, name, Icon }) => <button key={key} type="button" aria-pressed={role === key} data-done={data?.counts[key] ? "" : undefined} onClick={() => setRole(role === key ? "" : key)}><i><Icon aria-hidden /></i><span><small>{data ? number(data.counts[key]) : "..."}</small><b>{name}</b></span></button>)}</nav>
          <p role="status" data-on={data?.total ? "" : undefined}><b>{data ? number(data.total) : "..."}</b>{data?.total === 1 ? "person" : "people"}</p>
        </header>
        <div className={css.roadTop}>
          <div className={map.periods} role="group" aria-label="Time">{Object.entries(PERIODS).map(([key, name]) => <button key={key} type="button" aria-pressed={period === key} onClick={() => { setPeriod(key as Period); choose(null); }}>{name}</button>)}</div>
          {period === "own" ? <div><DateTimeField allowPast maxDate={today} label="From (EAT)" placeholder="From" value={own.from} onChangeAction={(from) => setOwn((now) => ({ ...now, from }))} /><DateTimeField allowPast maxDate={today} label="To (EAT)" placeholder="To" value={own.to} onChangeAction={(to) => setOwn((now) => ({ ...now, to }))} /></div> : null}
        </div>
        {roadWrong ? <p className={css.off} role="alert">{roadWrong}</p> : null}
        {!road ? roadWrong ? null : <p className={css.off} role="status">{period === "own" ? "Choose when it starts and ends." : "Reading the chart"}</p> : <>
          <div className={map.market}><Chart data={road} rows={rows} live={period !== "own"} /><Watch data={road} rows={rows} lane={lane} stop={shown} onLane={(next) => { setLane(next); choose(null); }} onStop={choose} /></div>
          {shown !== null && ended[shown] ? (
            <div className={map.why}>
              <div><h2>Why {number(ended[shown])} left {ENDED[shown]}</h2>
                <ul>{why.map(({ trouble, says, visits }) => <li key={trouble} data-stuck={trouble ? "" : undefined}><span>{says}</span><b>{number(visits)}</b><i style={{ width: `${visits / ended[shown] * 100}%` }} aria-hidden /></li>)}</ul></div>
              {data?.mayOpen ? <div className={map.who}><h2>Who left here</h2>
                {leftWrong ? <p className={shared.wrong} role="alert">{leftWrong}</p> : null}
                {!left ? <button type="button" className={map.see} disabled={asking} onClick={() => void seeWho()}>{asking ? "Reading" : "See the latest"}</button> : !left.length ? <p>Nobody yet.</p> : <div>{left.map((one) => <button key={one.visit} type="button" onClick={() => setOpen(one.visit)}><b>{one.name ?? "Visitor, not signed in"}</b><time dateTime={one.at}>{eatDate(one.at)}, {eatTime(one.at)}</time><small data-stuck={one.trouble || undefined}>{one.trouble ? TROUBLES[one.trouble]?.says : `${LANES[one.lane].name}, on a ${DEVICES[one.device]}`}</small></button>)}</div>}
              </div> : null}
            </div>
          ) : null}
        </>}
      </section>

      <section className={shared.desk} aria-busy={loading}>
        {only ? <p className={shared.only}>Only {only.name.toLowerCase()}<button type="button" onClick={() => setRole("")}>Show everyone</button></p> : null}
        {data && !data.on ? <p className={css.off}>Steps are not being recorded on this server yet.</p> : null}
        {stuck ? <p className={css.stuck}><TriangleAlert aria-hidden />{stuck === 1 ? "1 person is stuck now" : `${stuck} people are stuck now`}</p> : null}
        {!people.length ? <ListState what="people online" cause={data ? null : cause} loading={loading} empty={only ? `No ${only.name.toLowerCase()} here now.` : "Nobody is here now."} onRetry={load} /> : (
          <ul className={css.people}>
            {sorted.slice(0, full ? undefined : FIRST).map((person, n) => {
              const Screen = SCREENS[person.device], quiet = since(person.seen), can = Boolean(person.visit && data?.mayOpen), here = quiet < 2 * 60_000;
              const inside = <>
                <i className={css.face} data-here={here || undefined} aria-hidden><Screen /></i>
                <span className={css.who}><b>{whoIs(person)}</b><small>{roleName(person.role)} on a {DEVICES[person.device]}</small></span>
                <span className={css.way}>{person.trouble ? <em data-last data-stuck>{TROUBLES[person.trouble]?.says}</em> : person.steps.length ? person.steps.map((step, i) => <em key={i} data-last={i === person.steps.length - 1 || undefined}>{stepSays(step)}</em>) : <small>{person.device === "APP" ? "The phone app sends no steps yet" : data?.on ? "No steps, analytics not allowed" : "No steps"}</small>}</span>
                <span className={css.time}><b>{lasted(since(person.since))}</b><small>{here ? "Here now" : `Quiet for ${lasted(quiet)}`}</small></span>
              </>;
              return <li key={person.visit ?? `${person.since}${n}`}>{can ? <button type="button" onClick={() => setOpen(person.visit!)}>{inside}<ChevronRight aria-hidden /></button> : <div>{inside}</div>}</li>;
            })}
          </ul>
        )}
        {data && data.total > data.people.length ? <p className={css.off}>The {number(data.people.length)} seen last are shown.</p> : null}
        {sorted.length > FIRST ? <p className={css.more}><button type="button" onClick={() => setFull(!full)}>{full ? "Show fewer" : `Show all ${number(sorted.length)}`}</button></p> : null}
      </section>

      <Popup wide open={Boolean(open)} onClose={() => setOpen("")} title={visit ? whoIs(visit) : "Their visit"} note={visit ? `${roleName(visit.role)} on a ${DEVICES[visit.device]}, ${eatDate(visit.steps[0].at)}` : ""}>
        {visitWrong ? <p className={shared.wrong} role="alert">{visitWrong}</p> : !visit ? <p className={css.reading} role="status">Reading the steps</p> : <>
          {visit.phone ? <a className={css.call} href={`tel:${visit.phone}`}><Phone aria-hidden />Call {visit.phone}</a> : null}
          <Journey key={visit.steps[0].at} steps={visit.steps} />
          {visit.earlier.length ? <div className={css.earlier}><h3>Earlier visits</h3>{visit.earlier.map((one) => <button key={one.visit} type="button" onClick={() => setOpen(one.visit)}><span>{eatDate(one.at)}, {eatTime(one.at)}</span><b>{one.steps} {one.steps === 1 ? "step" : "steps"}</b><ChevronRight aria-hidden /></button>)}</div> : null}
        </>}
      </Popup>
    </div>
  );
}
