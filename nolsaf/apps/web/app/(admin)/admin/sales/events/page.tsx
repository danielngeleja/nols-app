"use client";

/**
 * Event stay pages (docs/SALES_DISTRIBUTION.md, Event stays): what is coming,
 * which cities have stays ready for it, and what each page brought.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowRight, ExternalLink, Loader2, Lock, Plus, RefreshCw } from "lucide-react";
import EventFigures from "@/components/sales/EventFigures";
import apiClient from "@/lib/apiClient";
import { eventDays } from "@/lib/eventStays";
import { isoCountries } from "@/lib/isoCountries";
import EventStudio from "./EventStudio";
import Timeline from "./Timeline";
import { daysBetween, openStarters, stageLabel, STAGES, type AdminEvent, type AdminPlace, type Starter } from "./model";
import css from "./events-admin.module.css";

type Data = { today: string; earning: boolean; maxSharerRate: number; openCountries: string[]; events: AdminEvent[] };
type Coverage = Record<string, Record<string, number>>;
const TONE: Record<string, string> = { PROPOSED: "text-amber-800", LIVE: "text-[#02665e]" };
const NOW = ["PROPOSED", "DRAFT", "LIVE"];

/** What a city still needs, in the fewest words. */
function cityState(place: AdminPlace, stays: number | undefined): [tone: string, text: string] {
  if (!place.open) return ["", `${place.countryName}, not open`];
  if (place.latitude == null) return [css.noPin, "Pin missing"];
  if (stays == null) return ["", "Checking"];
  return stays ? [css.good, `${stays} ${stays === 1 ? "stay" : "stays"}`] : [css.bare, "Needs owners"];
}

export default function AdminSalesEventsPage() {
  const [data, setData] = useState<Data | null>(null);
  const [coverage, setCoverage] = useState<Coverage | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [stage, setStage] = useState("");
  const [open, setOpen] = useState<{ key: string | null; starter?: Starter } | null>(null);
  const load = useCallback(async () => {
    setLoading(true); setError("");
    try {
      setData((await apiClient.get<Data>("/api/admin/sales/events")).data);
      // Counting stays takes longer, so the page does not wait for it.
      apiClient.get<{ coverage: Coverage }>("/api/admin/sales/events/coverage").then((r) => setCoverage(r.data.coverage)).catch(() => undefined);
    } catch (cause: any) { setError(cause?.response?.data?.error || "Could not load events."); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  const close = useCallback(() => setOpen(null), []);
  const openEvent = useCallback((key: string) => setOpen({ key }), []);
  const start = useCallback((starter: Starter) => setOpen({ key: null, starter }), []);

  const events = useMemo(() => data?.events ?? [], [data]);
  const starters = useMemo(() => (data ? openStarters(data.events, data.today) : []), [data]);
  const stages = STAGES.map(([key, label]) => ({ key, label, count: events.filter((e) => e.state === key).length })).filter((s) => s.count);
  const shown = events.filter((e) => (stage ? e.state === stage : NOW.includes(e.state) || !events.some((x) => NOW.includes(x.state))))
    .sort((a, b) => Number(b.state === "PROPOSED") - Number(a.state === "PROPOSED") || (a.startsOn ?? "9999").localeCompare(b.startsOn ?? "9999"));
  const countryName = useMemo(() => new Map(isoCountries().map((c) => [c.code, c.name])), []);

  return (
    <div className="w-full min-w-0 space-y-4">
      <header className="overflow-hidden rounded-lg bg-[#0b2420] text-white">
        <div className="flex items-center justify-between gap-3 px-5 py-4">
          <div className="min-w-0">
            <h1 className="m-0 text-xl font-bold tracking-tight text-white">Events</h1>
            <p className="m-0 mt-0.5 text-[13px] text-white/65">What people will travel for, and where they will sleep</p>
          </div>
          <div className="flex shrink-0 gap-2">
            <button type="button" onClick={() => void load()} disabled={loading} aria-label="Refresh" className="grid h-9 w-9 cursor-pointer place-items-center rounded-md border border-solid border-white/15 bg-transparent text-white/85 hover:bg-white/10"><RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} /></button>
            <button type="button" onClick={() => setOpen({ key: null })} disabled={!data} className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-md border-0 bg-white px-3.5 text-xs font-bold text-[#0b2420] [font-family:inherit] hover:bg-emerald-50 disabled:opacity-50"><Plus className="h-3.5 w-3.5" />New event</button>
          </div>
        </div>
        {data ? <Timeline events={events} starters={starters} today={data.today} onOpen={openEvent} onStart={start} /> : null}
      </header>

      {error ? <p role="alert" className="m-0 rounded-md border border-solid border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{error}</p> : null}
      {loading && !data ? <p className="m-0 flex items-center gap-2 p-5 text-sm text-neutral-600"><Loader2 className="h-4 w-4 animate-spin" />Loading</p> : null}

      {shown.length ? (
        <section aria-label="Event pages">
          {stages.length > 1 ? (
            <div role="group" aria-label="Show events by stage" className="mb-2.5 flex flex-wrap gap-x-5 gap-y-1">
              {[{ key: "", label: "Current", count: 0 }, ...stages].map((s) => <button key={s.key} type="button" aria-pressed={stage === s.key} onClick={() => setStage(s.key)} className={`cursor-pointer border-0 border-b-2 border-solid bg-transparent px-0 pb-1 text-[13px] font-semibold [font-family:inherit] ${stage === s.key ? "border-[#02665e] text-[#02665e]" : "border-transparent text-neutral-600 hover:text-neutral-900"}`}>{s.label}{s.count ? ` ${s.count}` : ""}</button>)}
            </div>
          ) : null}
          <ul className={css.rows}>
            {shown.map((event) => {
              const left = event.startsOn ? daysBetween(data!.today, event.startsOn) : null;
              return (
                <li key={event.key}>
                  <p className={css.left}>{left == null ? <small>No date</small> : left > 0 ? <><b>{left.toLocaleString("en-US")}</b><small>{left === 1 ? "day" : "days"}</small></> : <small>{event.state === "ENDED" ? "Over" : "On now"}</small>}</p>
                  <div className="min-w-0">
                    <h2 className="m-0 text-[15px] font-bold leading-5 text-neutral-900">{event.name}</h2>
                    <p className="m-0 text-[13px] leading-5 text-neutral-600">{eventDays(event)} <span className={`font-semibold ${TONE[event.state] ?? "text-neutral-700"}`}>{stageLabel(event.state)}</span>{event.suggestedBy ? ` by ${event.suggestedBy}` : ""}</p>
                  </div>
                  <ol className={css.cities}>{event.places.map((p) => { const [tone, text] = cityState(p, coverage?.[event.key]?.[p.slug] ?? (coverage && p.latitude != null && NOW.includes(event.state) && coverage[event.key] ? 0 : undefined)); return <li key={p.slug} className={tone} title={[p.venue, p.region, p.countryName].filter(Boolean).join(", ")}><i aria-hidden /><b>{p.region}</b>{NOW.includes(event.state) ? <small>{text}</small> : null}</li>; })}</ol>
                  <div className={css.act}>
                    {event.state === "LIVE" ? <a href={event.url} target="_blank" rel="noopener noreferrer" aria-label={`Open the page of ${event.name}`} title="Open page" className="grid h-9 w-9 place-items-center rounded-md border border-solid border-neutral-300 bg-white text-neutral-700 hover:bg-neutral-50"><ExternalLink className="h-3.5 w-3.5" /></a> : null}
                    <button type="button" onClick={() => openEvent(event.key)} className="h-9 cursor-pointer rounded-md border-0 bg-[#02665e] px-4 text-xs font-semibold text-white [font-family:inherit] hover:bg-[#01534c]">{event.state === "PROPOSED" ? "Review" : event.state === "DRAFT" ? "Continue" : "Manage"}</button>
                  </div>
                  {event.figures?.opened || event.state === "LIVE" ? <div className={css.brought}><EventFigures figures={event.figures!} earning={data!.earning} /></div> : null}
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}

      {data && starters.length ? (
        <section aria-labelledby="no-page">
          <h2 id="no-page" className="m-0 text-[15px] font-bold text-neutral-900">Coming, with no page yet</h2>
          <p className="m-0 mb-2.5 mt-0.5 text-[13px] text-neutral-600">From news reports in December 2026. Starting one fills in a draft for you to check.</p>
          <ul className={css.rows}>
            {starters.map((s) => (
              <li key={s.id}>
                <p className={css.left}>{s.startsOn ? <><b>{daysBetween(data.today, s.startsOn).toLocaleString("en-US")}</b><small>days</small></> : <small>No date</small>}</p>
                <div className="min-w-0"><h3 className="m-0 text-[15px] font-bold leading-5 text-neutral-900">{s.name}</h3><p className="m-0 text-[13px] leading-5 text-neutral-600">{eventDays({ startsOn: s.startsOn ?? null, endsOn: s.endsOn ?? null, expected: s.expected })}</p></div>
                <ol className={css.cities}>{s.places.map(([code, region]) => { const sells = data.openCountries.includes(code); return <li key={region} className={sells ? css.sells : ""}><i aria-hidden /><b>{region}</b><small>{countryName.get(code)}</small></li>; })}</ol>
                <div className={css.act}><button type="button" onClick={() => start(s)} className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-md border border-solid border-[#02665e] bg-white px-3.5 text-xs font-semibold text-[#02665e] [font-family:inherit] hover:bg-[#02665e] hover:text-white">Start page<ArrowRight className="h-3.5 w-3.5" /></button></div>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {data ? <p className="m-0 flex items-center gap-1.5 text-xs text-neutral-600"><Lock className="h-3 w-3" />Only administrators can change events</p> : null}

      {open && data ? <EventStudio key={open.key ?? open.starter?.id ?? "new"} eventKey={open.key} starter={open.starter} today={data.today} maxSharerRate={data.maxSharerRate} openCountries={data.openCountries} earning={data.earning} onClose={close} onChanged={() => void load()} /> : null}
    </div>
  );
}
