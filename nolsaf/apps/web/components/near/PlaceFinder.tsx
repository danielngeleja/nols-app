"use client";

/**
 * For a visitor who knows where they are going but not our regions and
 * districts: they name the university, hospital or street they are coming for,
 * and see the stays around it on a map, with the drive from each.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { ArrowRight, ChevronRight, GraduationCap, HeartPulse, LoaderCircle, MapPin, Plane, RotateCw, Search, Ticket, Trophy, X } from "lucide-react";
import type { EventStay } from "@/lib/eventStays";
import type { Spot } from "@/lib/mapDrive";
import { formatMoney } from "@/lib/money";
import { ANY_SIZE, SPOT_NAME, driveNearUrl, nearUrl, readAsk, saveAsk, stayNearHref, type NearAsk, type NearPlace, type NearStays } from "@/lib/nearPlace";
import { tripDates, type StayTrip } from "@/lib/stayTrip";
import FindHome from "./FindHome";
import NearStrip from "./NearStrip";
import PlaceRoad from "./PlaceRoad";
import Thread from "./Thread";
import TanzaniaMap from "./TanzaniaMap";
import { KIND_ICONS, placeKey, townsOf } from "./places";
import css from "./place-finder.module.css";

const StayMap = dynamic(() => import("@/app/public/events/[slug]/StayMap"), { ssr: false });

const KINDS: Array<{ key: string; name: string; short?: string; Icon: typeof Trophy }> = [
  { key: "university", name: "University", Icon: GraduationCap },
  { key: "hospital", name: "Hospital", Icon: HeartPulse },
  { key: "airport", name: "Airport", Icon: Plane },
  { key: "venue", name: "Hall or stadium", short: "Stadium", Icon: Trophy },
];
/** How many places of a town stand in the list before the town is opened. */
const FIRST = 3;

export default function PlaceFinder({ trip, resultsHref, monthly, brief }: { brief?: boolean; trip: StayTrip; resultsHref?: string; /** The page is already showing homes by the month. */ monthly: boolean }) {
  const [open, setOpen] = useState(false);
  const [words, setWords] = useState(""), [kind, setKind] = useState(""), [town, setTown] = useState(""), [lit, setLit] = useState("");
  const [all, setAll] = useState<NearPlace[] | null>(null), [allFailed, setAllFailed] = useState(false);
  const [found, setFound] = useState<{ places: NearPlace[]; failed?: boolean } | null>(null);
  const [looking, setLooking] = useState(false), [writing, setWriting] = useState(false);
  const [per, setPer] = useState<"night" | "month">(monthly ? "month" : "night"), [size, setSize] = useState(ANY_SIZE);
  const [last, setLast] = useState<NearAsk | null>(null);
  /** The place being flown to, and the ask that did not get through. */
  const [going, setGoing] = useState<NearPlace | null>(null), [lost, setLost] = useState<NearAsk | null>(null);
  const [busy, setBusy] = useState(false);
  const [shown, setShown] = useState<{ ask: NearAsk; answer: NearStays } | null>(null);
  const [wanted, setWanted] = useState<NearAsk | null>(null);
  const frame = useRef<HTMLDialogElement>(null), box = useRef<HTMLInputElement>(null), title = useRef<HTMLHeadingElement>(null), list = useRef<HTMLDivElement>(null), asking = useRef<AbortController | null>(null);

  useEffect(() => { setLast(readAsk()); }, []);
  useEffect(() => { setPer(monthly ? "month" : "night"); }, [monthly]);
  useEffect(() => () => asking.current?.abort(), []);
  useEffect(() => {
    const el = frame.current; if (!el) return;
    if (open && !el.open) { el.showModal(); title.current?.focus(); }
    if (!open && el.open) el.close();
  }, [open]);

  // What people come for, all of it at once, so touching a town or a kind answers straight away.
  useEffect(() => {
    if (!open || all || allFailed) return;
    const stop = new AbortController();
    fetch("/api/public/near/places?kind=all", { signal: stop.signal })
      .then((r) => { if (!r.ok) throw new Error(); return r.json(); })
      .then((answer) => setAll(Array.isArray(answer?.places) ? answer.places : []))
      .catch(() => { if (!stop.signal.aborted) setAllFailed(true); });
    return () => stop.abort();
  }, [open, all, allFailed]);

  const text = words.trim(), typed = text.length > 1, chosen = KINDS.find((one) => one.key === kind);
  useEffect(() => {
    if (!open || !typed) { setLooking(false); setFound(null); return; }
    const stop = new AbortController();
    setLooking(true);
    const soon = setTimeout(() => {
      fetch(`/api/public/near/places?q=${encodeURIComponent(text)}`, { signal: stop.signal })
        .then((r) => { if (!r.ok) throw new Error(); return r.json(); })
        .then((answer) => { setFound({ places: Array.isArray(answer?.places) ? answer.places : [] }); setLooking(false); })
        .catch(() => { if (!stop.signal.aborted) { setFound({ places: [], failed: true }); setLooking(false); } });
    }, 320);
    return () => { clearTimeout(soon); stop.abort(); };
  }, [open, text, typed]);

  const towns = useMemo(() => townsOf((all ?? []).filter((one) => !kind || one.kind === kind)), [all, kind]);
  const here = towns.find(({ name }) => name === town) ?? null;
  const goTown = useCallback((name: string) => { setWords(""); setTown(name); setLit(""); list.current?.scrollTo({ top: 0 }); }, []);
  /** Lit from the map: its line in the list comes into sight. */
  const point = useCallback((key: string) => {
    setLit(key);
    if (key) requestAnimationFrame(() => list.current?.querySelector("[data-on]")?.scrollIntoView({ block: "nearest", behavior: "smooth" }));
  }, []);
  /** On a phone there is no pointing: the town being read is the one lit on the map. */
  const reading = () => {
    if (typed || town || !window.matchMedia("(pointer: coarse)").matches || !list.current) return;
    const { top } = list.current.getBoundingClientRect();
    setLit([...list.current.querySelectorAll<HTMLElement>("section")].find((one) => one.getBoundingClientRect().bottom > top + 60)?.dataset.town ?? "");
  };
  const goKind = (key: string) => { setWords(""); setKind(kind === key ? "" : key); setLit(""); list.current?.scrollTo({ top: 0 }); };
  const close = () => { asking.current?.abort(); asking.current = null; setBusy(false); setGoing(null); setOpen(false); };

  const show = useCallback(async (ask: NearAsk) => {
    asking.current?.abort();
    const stop = new AbortController(), late = setTimeout(() => stop.abort("late"), 15_000);
    asking.current = stop;
    setBusy(true); setLost(null); setGoing(ask.place);
    try {
      const response = await fetch(nearUrl(ask, trip), { signal: stop.signal });
      if (!response.ok) throw new Error();
      const answer: NearStays = await response.json();
      if (asking.current !== stop) return;
      setShown({ ask, answer }); setOpen(false);
      setPer(ask.per); setSize(ask.size);
      saveAsk(ask); setLast(ask);
    } catch {
      if (asking.current === stop) { setLost(ask); setShown(null); setOpen(true); }
    } finally { clearTimeout(late); if (asking.current === stop) { setBusy(false); setGoing(null); } }
  }, [trip]);

  const choose = (place: NearPlace) => { if (!busy) { setLit(""); void show({ place, per, size }); } };
  const dates = shown?.ask.per === "night" && trip.checkIn && trip.checkOut ? tripDates(trip.checkIn, trip.checkOut) : "";
  const ask = shown?.ask, answer = shown?.answer;
  const price = (stay: EventStay) => formatMoney(stay.total, stay.currency);
  const leave = () => { asking.current?.abort(); setBusy(false); setShown(null); setOpen(true); };

  return (
    <>
      <PlaceRoad last={last} brief={brief} busy={busy && !open} onOpen={() => setOpen(true)} onLast={(ask) => void show(ask)} />

      <dialog ref={frame} className={css.frame} aria-labelledby="near-title" onCancel={(e) => { e.preventDefault(); close(); }} onClick={(e) => { if (e.target === frame.current) close(); }}>
        {open ? (
          <div className={css.window} data-typed={typed && !going ? "" : undefined}>
            <div className={css.side}>
              <h2 id="near-title" ref={title} tabIndex={-1}>Where are you going?</h2>
              {/* Small beside what brings people here; it opens over them while a name is written, and closes when that stops. */}
              <div className={css.hunt} data-wide={writing || words ? "" : undefined}>
                <label className={css.box}><i aria-hidden>{looking ? <LoaderCircle className={css.spin} /> : <Search />}</i><span className="sr-only">The place you are coming for</span>
                  <input ref={box} type="search" data-field-focus="" autoComplete="off" maxLength={120} enterKeyHint="search" value={words} placeholder={writing ? "Name it, or touch the map" : chosen ? chosen.short ?? chosen.name : "Name it"}
                    onFocus={() => setWriting(true)} onBlur={() => setWriting(false)}
                    onChange={(e) => { setWords(e.target.value); setLit(""); }} onKeyDown={(e) => { if (e.key === "Enter" && !looking && found?.places[0]) { e.preventDefault(); choose(found.places[0]); } }} />
                  {words ? <button type="button" aria-label="Stop searching" onClick={(e) => { e.preventDefault(); setWords(""); setLit(""); title.current?.focus(); }}><X aria-hidden /></button> : null}
                </label>
                <div className={css.kinds} role="group" aria-label="What brings you">
                  {KINDS.map(({ key, name, Icon }) => <button key={key} type="button" title={name} aria-label={name} aria-pressed={!typed && kind === key} onClick={() => goKind(key)}><Icon aria-hidden /></button>)}
                  <Link href="/public/events" title="Event" aria-label="Event"><Ticket aria-hidden /></Link>
                </div>
              </div>

              <div className={css.list} data-thread-list="" ref={list} onScroll={reading} aria-live="polite" data-old={looking || Boolean(going) || undefined}>
                {lost ? <div className={css.lost} role="alert"><p><b>We could not look around {lost.place.name === SPOT_NAME ? "that spot" : lost.place.name}.</b>{lost.place.name === SPOT_NAME ? "Choose a spot inside Tanzania, or check your connection." : "Check your connection."}</p><button type="button" onClick={() => void show(lost)}><RotateCw aria-hidden />Try again</button></div> : null}
                {typed ? (
                  found?.places.length ? <ul>{found.places.map((place) => <Row key={placeKey(place)} place={place} area lit={lit} onLight={setLit} onChoose={choose} />)}</ul>
                    : found && !looking ? <p className={css.sorry}>{found.failed ? "Places cannot be searched right now. Try again in a moment." : "We did not find that name. Write the nearest town or area, then touch the exact spot on the map."}</p> : null
                ) : !all ? (
                  allFailed ? <div className={css.lost}><p><b>The places did not load.</b>You can still write a name.</p><button type="button" onClick={() => setAllFailed(false)}><RotateCw aria-hidden />Try again</button></div>
                    : <div className={css.wait} role="status"><span className="sr-only">Loading the places</span><i /><i /><i /><i /><i /></div>
                ) : [
                  last && !here && !kind ? <section key="last" className={css.again} aria-label="Your last place"><h3><span>Your last place</span></h3><ul><Row place={last.place} area lit={lit} onLight={setLit} onChoose={choose} /></ul></section> : null,
                  ...(here ? [here] : towns).map((one) => {
                  const some = here || one.places.length <= FIRST + 1 ? one.places : one.places.slice(0, FIRST);
                  return (
                    <section key={one.name} data-town={one.name} aria-label={one.name}>
                      <h3 data-on={lit === one.name || (!some.some((place) => placeKey(place) === lit) && one.places.some((place) => placeKey(place) === lit)) || undefined}>{here || one.places.length === some.length ? <span>{one.name}</span> : <button type="button" onClick={() => goTown(one.name)} onMouseEnter={() => setLit(one.name)} onMouseLeave={() => setLit("")}><span>{one.name}</span><em>All {one.places.length}<ChevronRight aria-hidden /></em></button>}</h3>
                      <ul>{some.map((place) => <Row key={placeKey(place)} place={place} lit={lit} onLight={setLit} onChoose={choose} />)}</ul>
                    </section>
                  );
                })]}
              </div>
            </div>
            <TanzaniaMap towns={towns} found={typed && found?.places.length ? found.places : null} here={here?.name ?? ""} lit={lit} going={going} onTown={goTown} onPlace={choose} onLight={point} />
            <Thread lit={going ? "" : lit} />
            <button type="button" className={css.close} aria-label="Close" onClick={close}><X aria-hidden /></button>
          </div>
        ) : null}
      </dialog>

      {ask && answer ? (
        <StayMap stays={answer.stays as EventStay[]} venue={{ name: ask.place.name, at: ask.place.at }} nights="" covered={Boolean(wanted)}
          back="Change place" each={ask.per === "month" ? "a month" : "a night"} driveNote="On an ordinary day" book={ask.per === "month" ? "See this home" : "See this stay"}
          driveUrl={(stay) => driveNearUrl(stay.slug, ask.place)} price={price} bookHref={(stay) => stayNearHref(stay.slug, ask.per, resultsHref)}
          onPick={() => undefined} onClose={leave} onPlace={(at: Spot) => void show({ ...ask, place: { name: SPOT_NAME, area: "", kind: "place", at } })}
          foot={<NearStrip ask={ask} answer={answer} dates={dates} busy={busy} onAsk={(next) => void show(next)} onWant={() => setWanted(ask)} />} />
      ) : null}
      {wanted ? <FindHome ask={wanted} trip={trip} onClose={() => setWanted(null)} onSent={() => { setWanted(null); setShown(null); }} /> : null}
    </>
  );
}

/** One place: the letters it goes by where it has them, and its name. */
function Row({ place, area, lit, onLight, onChoose }: { place: NearPlace; area?: boolean; lit: string; onLight: (key: string) => void; onChoose: (place: NearPlace) => void }) {
  const key = placeKey(place), Icon = KIND_ICONS[place.kind] ?? MapPin;
  return (
    <li><button type="button" className={css.row} data-on={lit === key || undefined} onClick={() => onChoose(place)} onMouseEnter={() => onLight(key)} onMouseLeave={() => onLight("")} onFocus={() => onLight(key)} onBlur={() => onLight("")}>
      <i data-letters={place.short ? "" : undefined} aria-hidden>{place.short ?? <Icon />}</i>
      <span><b>{place.name}</b>{area && place.area ? <span>{place.area}</span> : null}</span>
      <ArrowRight aria-hidden />
    </button></li>
  );
}
