"use client";

import { useCallback, useEffect, useState } from "react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { ArrowRight, Check, ChevronRight, FileSignature, HandHeart, HeartHandshake, HousePlus, Plus, Sprout, Ticket, type LucideIcon } from "lucide-react";
import SalesCard, { Note, Waiting } from "@/components/admin/sales/SalesCard";
import pay from "@/components/owner-payouts/owner-payouts.module.css";
import apiClient from "@/lib/apiClient";
import { logoOf } from "@/lib/backers";
import { useEvents } from "../EventsWorkspace";
import { NewProgramme, STOP, WAY } from "./Desk";
import { daysApart, eatDay, inWords, n, places, tsh, type List, type Listed } from "./model";
import { PROGRAMMES, keepProgramme } from "./parts";
import css from "./overview.module.css";

const short = (day: string | null) => inWords(day).replace(/ \d{4}$/, "");
const share = (part: number, all: number | null | undefined) => (all ? Math.min(100, (part / all) * 100) : 0);
/** What is left to do, said as the thing to do. */
const todoWords = (p: Listed): Record<string, string> => ({
  dates: "Set the event's exact dates", contract: "Record a bank or wallet's contract", covers: "Extend the sponsor's contract", joinBy: "Choose the last day to join", title: "Take the unsigned company out of the title", organiser: "Name who organises it", payouts: "Sponsor payouts are not on yet",
  signed: "Record the sponsor's contract", price: "Set the entry fee and the number of entries", permits: "Attach the permits", owners: p.needed - p.joined === 1 ? "1 more place must join" : `${n(Math.max(0, p.needed - p.joined))} more places must join`, page: "Put the event page live", time: "It is too late to sell tickets", value: "Write what the sponsor pays",
});

function Ring({ percent, late, Icon }: { percent: number; late?: number; Icon: LucideIcon }) {
  return <i className={css.ring} style={{ background: `conic-gradient(#02665e ${percent}%, #f4b740 0 ${percent + (late ?? 0)}%, #dcebe6 0)` }} aria-hidden><span><Icon /></span></i>;
}

/** One programme in full: when it is, how far it is, its three counts, and what it waits for. */
function Board({ p, onOpen, children }: { p: Listed; onOpen: (page: string) => void; children: React.ReactNode }) {
  const today = eatDay(new Date().toISOString()), days = p.firstDay && !p.over ? daysApart(today, p.firstDay) : null, at = STOP[p.status], words = todoWords(p), asking = !p.joined && (p.status === "PREPARING" || p.status === "INVITING"), hosts = asking ? p.hosts : p.joined, selling = p.status === "SELLING";
  const under = [p.status === "PREPARING" ? "Now" : "Done", p.hosts || p.joined ? `${n(p.hosts)} said yes` : "", p.joinBy ? `${p.joinBy < today ? "Closed" : "Until"} ${short(p.joinBy)}` : "", selling ? "On sale" : p.needed > p.joined ? `After ${places(p.needed)}` : "", short(p.firstDay)];
  const money = p.money, todo = p.todo.slice(0, 5);
  return (
    <section aria-label={p.title}>
      <div className={css.top}>
        <div><small>{[p.where, p.dates].filter(Boolean).join(", ")}</small><h2>{p.title}</h2>
          <p className={css.with}>{p.partners.length ? <>With{p.partners.map((s) => { const src = logoOf(s); return <span key={s.name}>{src ? <Image src={src} alt="" width={30} height={30} unoptimized={Boolean(s.logo)} /> : null}<b>{s.name}</b></span>; })}</> : "No sponsor signed yet"}</p></div>
        <div className={css.side}>{days != null && days >= 0 ? <p className={css.days}><b>{days === 0 ? "Today" : n(days)}</b>{days === 0 ? null : days === 1 ? "day to go" : "days to go"}</p> : p.over ? <p className={css.days}><b>Over</b></p> : null}{children}</div>
      </div>
      {at < 0 ? null : <ol className={css.way}>{WAY.map(([label, Icon], i) => <li key={label} data-done={i < at || undefined} data-now={i === at ? "" : undefined} aria-current={i === at ? "step" : undefined}><i aria-hidden>{i < at ? <Check /> : <Icon />}</i><b>{label}</b><small>{under[i]}</small></li>)}</ol>}
      <div className={css.three}>
        <button type="button" onClick={() => onOpen("owners")}><Ring percent={share(hosts, p.wanted)} Icon={HousePlus} /><span><small>{asking ? "Want to host" : "Places joined"}</small><b>{n(hosts)}<em> of {n(p.wanted)}</em></b><small>{p.joined >= p.needed ? "Enough to open tickets" : `${n(p.needed)} needed to open tickets`}</small></span><ChevronRight aria-hidden /></button>
        <button type="button" onClick={() => onOpen("sponsors")}><Ring percent={share(money?.received ?? 0, money?.promised)} late={share(money?.late ?? 0, money?.promised)} Icon={HandHeart} /><span><small>From sponsors</small><b>{money?.promised ? tsh(money.received) : "Not set"}</b><small data-warm={money?.late ? "" : undefined}>{money?.late ? `${tsh(money.late)} late` : money?.promised ? `of ${tsh(money.promised)}` : `${n(p.partners.length + p.others)} signed`}</small></span><ChevronRight aria-hidden /></button>
        <button type="button" onClick={() => onOpen("entries")}><Ring percent={share(p.entries.sold, p.entries.all)} Icon={Ticket} /><span><small>Entries sold</small><b>{n(p.entries.sold)}{p.entries.all ? <em> of {n(p.entries.all)}</em> : null}</b><small>{selling ? "On sale now" : p.status === "CLOSED" ? "Closed" : "Not on sale yet"}</small></span><ChevronRight aria-hidden /></button>
      </div>
      {todo.length ? <div className={css.todo}><h3>To do next<b>{p.todo.length}</b></h3><ul>{todo.map((t) => <li key={t.key}><button type="button" data-now={["late", "owed", "finish"].includes(t.key) || undefined} onClick={() => onOpen(t.page)}><i aria-hidden /><span>{words[t.key] ?? t.label}</span><ArrowRight aria-hidden /></button></li>)}</ul></div>
        : p.status === "CLOSED" ? null : <p className={css.clear}><Check aria-hidden />Nothing waits for you here</p>}
      {p.community && p.status !== "CLOSED" ? <button type="button" className={css.gives} onClick={() => onOpen("community")}><HeartHandshake aria-hidden /><span><b>{p.community}%</b> of what NoLSAF earns goes to the community</span><ChevronRight aria-hidden /></button> : null}
    </section>
  );
}

/** Where the programmes stand: the nearest one in full, the others one line each. */
export default function ProgrammesOverview() {
  const [list, setList] = useState<List | null>(null), [loading, setLoading] = useState(true), [error, setError] = useState(""), [making, setMaking] = useState(false), [chosen, setChosen] = useState(""), router = useRouter(), { openEvent } = useEvents();
  const load = useCallback(async () => {
    setLoading(true); setError("");
    try { setList((await apiClient.get<List>("/api/admin/sales/programmes")).data); } catch (cause: any) { setError(cause?.response?.data?.error || "Could not load the programmes."); } finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  const go = (key: string, page: string) => { keepProgramme(key); router.push(`${PROGRAMMES}/${page}`); };
  // The nearest running one first, those without a day after them, closed ones last.
  const all = [...(list?.programmes ?? [])].sort((a, b) => Number(a.status === "CLOSED") - Number(b.status === "CLOSED") || (a.status === "CLOSED" ? (b.firstDay ?? "").localeCompare(a.firstDay ?? "") : (a.firstDay ?? "9").localeCompare(b.firstDay ?? "9")));
  const shown = all.find((p) => p.key === chosen) ?? all[0], others = all.filter((p) => p !== shown), running = all.filter((p) => p.status !== "CLOSED").length;
  const add = (kind: string) => <button type="button" className={kind} onClick={() => setMaking(true)}><Plus aria-hidden />New programme</button>;

  return (
    <div className="min-w-0">
      <SalesCard title="Strategic Programmes" says={list && running ? `${n(running)} running now, with sponsors` : "Events NoLSAF runs together with sponsors"} onRefresh={() => void load()} loading={loading}>
        <Note bad text={error} onClose={() => setError("")} />
        {!list ? (loading ? <Waiting label="Loading programmes" /> : null) : !shown ? (
          <div className={css.none}><i aria-hidden><Sprout size={20} /></i><b>No programme yet</b><span>Choose an event, ask its owners, then take their yes to a sponsor.</span>{add(pay.go)}</div>
        ) : (
          <>
            <Board key={shown.key} p={shown} onOpen={(page) => { if (page === "event") openEvent(shown.event); else go(shown.key, page); }}>{add(pay.ghost)}</Board>
            {others.length ? <div className={css.others}><h3>Other programmes</h3><ul>{others.map((p) => (
              <li key={p.key}><button type="button" onClick={() => { setChosen(p.key); window.scrollTo({ top: 0, behavior: "smooth" }); }}>
                <span><b>{p.title}</b><small>{[p.where, p.dates].filter(Boolean).join(", ")}</small></span>
                <span className={css.stage} data-off={p.status === "CLOSED" || undefined}>{p.status === "CLOSED" ? "Closed" : <><FileSignature aria-hidden />{WAY[STOP[p.status]][0]}</>}</span>
                <span className={css.count}><b>{n(p.joined || p.hosts)}</b> of {n(p.wanted)}<small>{p.joined ? "joined" : "want to host"}</small></span><ChevronRight aria-hidden />
              </button></li>))}</ul></div> : null}
          </>
        )}
      </SalesCard>
      {making && list ? <NewProgramme list={list} onClose={() => setMaking(false)} onMade={(key) => go(key, "owners")} /> : null}
    </div>
  );
}
