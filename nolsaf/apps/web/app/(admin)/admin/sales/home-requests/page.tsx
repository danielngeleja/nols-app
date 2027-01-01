"use client";

/**
 * Homes visitors asked us to find: every open search with who has it, and the
 * areas where people ask for homes we do not have. Choosing a partner and
 * answering happen in the chat, so each row leads there.
 */
import { useCallback, useEffect, useMemo, useState, type CSSProperties } from "react";
import Link from "next/link";
import { ArrowRight, CalendarCheck2, CheckCheck, CircleSlash2, HousePlus, List, MapPinned, MessageSquareReply, Search, UserSearch, X } from "lucide-react";
import SalesCard, { SalesLead } from "@/components/admin/sales/SalesCard";
import pay from "@/components/owner-payouts/owner-payouts.module.css";
import apiClient from "@/lib/apiClient";
import { handlerWords, placesWords, supplyOf, waitedFor, type Demand, type DemandArea, type DemandItem, type DemandStage } from "@/lib/homeDemand";
import { readHomeRequest } from "@/lib/homeRequest";
import { factOf, needLine } from "@/lib/partnerHomes";
import AreaMap from "./AreaMap";
import css from "./home-requests.module.css";

const STOPS = [
  { key: "NEW", label: "Nobody looks yet", Icon: UserSearch, act: "Choose a partner", yours: true },
  { key: "LOOKING", label: "Partner looking", Icon: Search, act: "Open", yours: false },
  { key: "TELL", label: "Answer the visitor", Icon: MessageSquareReply, act: "Answer", yours: true },
  { key: "TOLD", label: "Visitor has it", Icon: CheckCheck, act: "Open", yours: false },
  { key: "BOOKED", label: "Booked it", Icon: CalendarCheck2, act: "Open", yours: false },
  { key: "ENDED", label: "Ended", Icon: CircleSlash2, act: "Open", yours: false },
] as const;
/** Finished, shown only when asked for. */
const isDone = (stage: DemandStage) => stage === "ENDED" || stage === "BOOKED";
const stopOf = (stage: DemandStage) => STOPS.find(({ key }) => key === stage)!;
const chatOf = ({ chatId }: DemandItem) => `/admin/agents/ai?conversation=${chatId}`;
const failure = (cause: any) => cause?.response?.data?.error || "The requests could not be read. Please try again.";

export default function HomeRequestsDesk() {
  const [data, setData] = useState<Demand | null>(null), [loading, setLoading] = useState(true), [error, setError] = useState("");
  const [tab, setTab] = useState<"requests" | "areas">("requests"), [stage, setStage] = useState<DemandStage | null>(null), [area, setArea] = useState<DemandArea | null>(null), [lit, setLit] = useState("");
  const load = useCallback(async () => {
    setLoading(true);
    try { setData((await apiClient.get<Demand>("/api/admin/sales/home-requests")).data); setError(""); } catch (cause) { setError(failure(cause)); } finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  // A partner's answer shows here without a refresh.
  useEffect(() => {
    const news = (event: Event) => { const { template, kind } = (event as CustomEvent<{ template?: string; kind?: string }>).detail ?? {}; if ((template ?? kind ?? "").startsWith("sales_home_")) void load(); };
    window.addEventListener("nols:admin-notification", news);
    return () => window.removeEventListener("nols:admin-notification", news);
  }, [load]);

  const items = useMemo(() => data?.items ?? [], [data]), areas = data?.areas ?? [];
  // All that is open unless a stop is chosen; what was booked or has ended is shown only when asked for.
  const shown = useMemo(() => items.filter((one) => (stage ? one.stage === stage : !isDone(one.stage)) && (!area || one.area === area.key)), [items, stage, area]);
  const yours = items.filter(({ stage: at }) => stopOf(at).yours), open = items.filter(({ stage: at }) => !isDone(at)).length, short = areas.filter((one) => ["none", "few"].includes(supplyOf(one)));
  const seeArea = (one: DemandArea) => { setArea(one); setStage(null); setTab("requests"); };

  return (
    <SalesCard title="Homes to find" says="Visitors who know where they are coming for, but found no home there." loading={loading} onRefresh={() => void load()}
      tabs={[{ key: "requests", label: "Requests", Icon: List, count: open || undefined }, { key: "areas", label: "Areas in demand", Icon: MapPinned, count: areas.length || undefined }]} tab={tab} onTab={setTab}>
      {error ? <p className={css.error} role="alert">{error}</p> : null}
      {!data ? (error ? null : <div className={css.ghost} role="status" aria-label="Loading"><i /><i /><i /></div>)
        : tab === "requests" ? (
          <>
            <SalesLead label="Waiting for us" big={String(yours.length)} warm={yours.length > 0}
              says={yours.length ? `The first has waited ${waitedFor(yours[0].askedAt).toLowerCase()}` : open ? "Partners are looking, or the visitor has our answer" : "Nobody is waiting for a home"}>
              {yours.length ? <Link className={pay.go} href={chatOf(yours[0])}>{stopOf(yours[0].stage).act}<ArrowRight aria-hidden /></Link> : null}
            </SalesLead>
            <div className={pay.road} data-many="" style={{ "--stops": STOPS.length } as CSSProperties} data-empty={items.length ? undefined : ""} role="group" aria-label="Where the requests stand">
              <span className={pay.rail} aria-hidden />
              {STOPS.map(({ key, label, Icon, yours: ours }) => { const count = data.counts[key]; return (
                <button key={key} type="button" className={pay.stop} data-on={count ? "" : undefined} data-held={ours && count ? "" : undefined} data-strong={key === "BOOKED" && count ? "" : undefined} data-tone={key === "ENDED" && count ? "idle" : undefined} aria-pressed={stage === key} disabled={!count} onClick={() => setStage(stage === key ? null : key)}><i aria-hidden><Icon /></i><b>{count}</b><span>{label}</span></button>
              ); })}
            </div>
            {stage || area ? <p className={css.only}>{stage ? <button type="button" onClick={() => setStage(null)}>{stopOf(stage).label}<X aria-label="Show all" /></button> : null}{area ? <button type="button" onClick={() => setArea(null)}>Around {area.name}<X aria-label="Show every area" /></button> : null}</p> : null}
            {!shown.length ? <p className={css.none}><HousePlus aria-hidden />{items.length ? "None here now" : "When a visitor asks us to find a home, it shows here"}</p> : (
              <ul className={css.rows}>{shown.map((one) => <Row key={`${one.chatId}-${one.askedAt}`} item={one} />)}</ul>
            )}
          </>
        ) : !areas.length ? <p className={css.none}><MapPinned aria-hidden />Areas show here once visitors ask for homes</p> : (
          <>
            <SalesLead label="Areas short of homes" big={String(short.length)} warm={short.length > 0} says={short.length ? `Most of all around ${short[0].name}` : "Every area asked for has enough places"} />
            <div className={css.demand}>
              <AreaMap areas={areas} lit={lit} onLit={setLit} onPick={seeArea} />
              <ol>{areas.map((one) => (
                <li key={one.key} data-supply={supplyOf(one)} data-lit={lit === one.key || undefined} onMouseEnter={() => setLit(one.key)} onMouseLeave={() => setLit("")}>
                  <b className={css.people}>{one.people}<small>asked</small></b>
                  <p><b>{one.name}</b>{one.around ? <span>{one.around}</span> : null}{one.lead ? <span>{one.lead} leads the region</span> : null}</p>
                  <em>{placesWords(one)}</em>
                  <button type="button" onClick={() => seeArea(one)} aria-label={`See the requests around ${one.name}`} title="See the requests"><ArrowRight aria-hidden /></button>
                </li>
              ))}</ol>
            </div>
            <p className={css.foot}>People who asked in the last 90 days, and our places within 10 km.</p>
          </>
        )}
    </SalesCard>
  );
}

function Row({ item }: { item: DemandItem }) {
  const ask = readHomeRequest(item.text), stop = stopOf(item.stage), who = handlerWords(item), waited = waitedFor(item.askedAt);
  if (!ask) return null;
  return (
    <li data-stage={item.stage} data-yours={stop.yours || undefined}>
      <i className={css.mark} aria-hidden><stop.Icon /></i>
      <p className={css.need}><b>{factOf(ask, "Near")}</b><span>{[needLine(ask), factOf(ask, "Budget")].filter(Boolean).join(", ")}</span></p>
      <p><b>{item.visitor ?? "Visitor"}</b><span>{waited === "Just now" ? "Asked just now" : isDone(item.stage) || item.stage === "TOLD" ? `Asked ${waited} ago` : `Waiting ${waited}`}</span></p>
      <p className={css.who}><b>{who.name}</b>{who.says ? <span>{who.says}</span> : null}</p>
      <Link href={chatOf(item)} className={pay.ghost}>{stop.act}<ArrowRight aria-hidden /></Link>
    </li>
  );
}
