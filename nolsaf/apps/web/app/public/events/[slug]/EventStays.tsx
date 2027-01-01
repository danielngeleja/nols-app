"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { Check, ArrowRight, ArrowUp, BedDouble, CalendarDays, ExternalLink, Eye, Flag, Heart, Map as MapIcon, MapPin, Moon, RotateCw, Star, Ticket, WifiOff } from "lucide-react";
import { browsePath, regionName } from "@/lib/browseSeo";
import { useCurrency } from "@/contexts/CurrencyContext";
import { noteForEvent } from "@/lib/eventEntry";
import { daysLeft, runsOut } from "@/lib/eventScene";
import { arrangeStays, behind, closedCities, distance, eventDays, eventMoney, fewRooms, inWords, NEAR_KM, nightsOf, roomsWords, shortDay, stripDays, type EventPage, type EventStay, type Nights } from "@/lib/eventStays";
import { convertFromTzs, formatMoney } from "@/lib/money";
import { readOwnEventVisit, readSalesPortfolioToken, saveOwnEventVisit, saveSalesPortfolioToken, visitArriving } from "@/lib/salesPortfolioToken";
import { readable } from "@/lib/shareText";
import { visitSource } from "@/lib/visitSource";
import TourCard, { TOUR_CARD_CSS } from "@/app/public/sales-partner/[code]/TourCard";
import Answers from "./Answers";
import TripCard from "./TripCard";
import Checking, { CheckingSide } from "./Checking";
import checking from "./checking.module.css";
import Empty from "./Empty";
import GroupCard from "./GroupCard";
import Pass from "./Pass";
import Greeting from "./Greeting";
import { useRestOffScreen } from "@/lib/restOffScreen";
import { eventStayHref } from "@/lib/propertyNavigation";
import { keepEventTrip, onEventTripShown, readEventTrip } from "@/lib/eventTrip";
import Backers from "@/components/events/Backers";
import { topBackers } from "@/lib/backers";
import StayMap from "./StayMap";
import StayPeek from "./StayPeek";
import Story from "./Story";
import Wire, { lit, wired } from "./Wire";
import css from "./event-stays.module.css";

type Answer = { key: string; stays: EventStay[] | null; venue?: [number, number] | null };

/**
 * What was found last, for as long as this tab stays on NoLSAF: coming back to the event shows it at once,
 * while the rooms are checked again behind it.
 */
const lastFound = new Map<string, { at: number; stays: EventStay[]; venue?: [number, number] | null }>();
const KEEP_FOUND_MS = 5 * 60_000;

const GOES: Record<string, string> = { NOLSAF: "NoLSAF", CAUSE: "its good cause", EVENT: "running it" };
const nightWord = (count: number) => `${count} ${count === 1 ? "night" : "nights"}`;

function Photo({ stay, sizes }: { stay: EventStay; sizes: string }) {
  const [broken, setBroken] = useState(false);
  return stay.image && !broken
    ? <Image src={stay.image} alt="" fill sizes={sizes} unoptimized={!stay.image.includes("res.cloudinary.com")} onError={() => setBroken(true)} className="object-cover" />
    : <BedDouble className={css.noPhoto} aria-hidden />;
}

/** `preview`: the top of the page as an administrator writes it, with the stays the pin finds. Nothing is asked for or counted. */
export default function EventStays({ page, code, payWays, preview }: { page: EventPage; code: string; payWays?: string | null; preview?: Array<Pick<EventStay, "title" | "km" | "approximate">> }) {
  const { event, partner, tours, programme } = page;
  // Entries are bought here only while the programme sells; before and after that the page says so.
  const sells = programme?.stage === "SELLING" ? programme : null, coming = programme?.stage === "COMING", off = programme?.stage === "OFF";
  const place = event.places.find((p) => p.slug === page.city) ?? null;
  const cities = event.places.filter((p) => p.open);
  const [nights, setNights] = useState<Nights>(page.dates ?? { checkIn: page.today, checkOut: page.today });
  // Rooms can be asked for only when the event has dates, they are near enough, and NoLSAF books stays there.
  const bookable = Boolean(!event.ended && place && page.dates && !page.roomsOpenOn);
  const { currency, rates } = useCurrency();
  const [answer, setAnswer] = useState<Answer>({ key: "", stays: null });
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [near, setNear] = useState(false);
  const [cheap, setCheap] = useState(false);
  const [picked, setPicked] = useState("");
  const [peeked, setPeeked] = useState<EventStay | null>(null);
  const [mapped, setMapped] = useState(false);
  const count = nightsOf(nights);
  const key = `${nights.checkIn}:${nights.checkOut}`;

  // The visit is counted for the partner who shared the link, or for NoLSAF when nobody did. The page never waits for it.
  useEffect(() => {
    if (event.ended || preview) return;
    visitArriving(fetch(`/api/public/event-stays/${encodeURIComponent(event.slug)}/open`, {
      method: "POST", credentials: "include", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code: code || null, token: readSalesPortfolioToken(), own: readOwnEventVisit(), source: visitSource() }),
    }).then((response) => (response.ok ? response.json() : null)).then((body) => { if (body?.token) saveSalesPortfolioToken(body.token); if (body) saveOwnEventVisit(body.own ?? null); }));
  }, [code, event.slug, event.ended, preview]);

  useEffect(() => {
    if (!bookable || !page.city || preview) return;
    const stop = new AbortController();
    setFailed(false);
    const ask = `/api/public/event-stays/${encodeURIComponent(event.slug)}/stays?${new URLSearchParams({ ...nights, city: page.city })}`;
    const known = lastFound.get(ask);
    if (known && Date.now() - known.at < KEEP_FOUND_MS) setAnswer({ key, stays: known.stays, venue: known.venue });
    fetch(ask, { signal: stop.signal })
      .then((response) => { if (!response.ok) throw new Error(); return response.json(); })
      .then(({ stays, venue }: { stays: EventStay[]; venue?: [number, number] | null }) => { lastFound.set(ask, { at: Date.now(), stays, venue }); setAnswer({ key, stays, venue }); })
      .catch(() => { if (!stop.signal.aborted) setFailed(true); });
    return () => stop.abort();
  }, [attempt, bookable, event.slug, key, nights, page.city, preview]);

  // A stay chosen here is for the event, so the checkout asks who runs.
  useEffect(() => { if (sells && !preview) noteForEvent(event.slug); }, [event.slug, preview, sells]);

  const all = useMemo(() => answer.stays ?? [], [answer.stays]);
  const nearCount = all.filter((stay) => stay.km <= NEAR_KM).length;
  const canNarrow = nearCount > 0 && nearCount < all.length;
  const stays = useMemo(() => arrangeStays(all, { near: near && canNarrow, cheap }), [all, near, canNarrow, cheap]);
  const chosen = stays.find((stay) => stay.slug === picked) ?? stays[0];
  const farthest = Math.max(1, ...all.map((stay) => stay.km));
  // Totals on screen belong to the nights they were asked for; until the new ones arrive the list is dimmed.
  const waiting = !failed && answer.key !== key;
  // Nothing to show yet, so the search itself takes the place of the list.
  const searching = waiting && !all.length;
  const whole = useRef<HTMLElement>(null);
  useRestOffScreen(whole, mapped || Boolean(peeked), `${event.slug}:${bookable}:${searching}`);
  const where = place?.region ?? "Tanzania";
  const browse = browsePath({ region: regionName(place?.region) });
  const start = place?.venue || where;
  const changeTo = (on: Nights) => { setNights(on); if (!preview) keepEventTrip(eventHref, on); };
  const changeNights = () => {
    const card = document.getElementById("your-nights");
    card?.scrollIntoView({ behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "center" });
    card?.focus({ preventScroll: true });
  };
  // Opening a stay takes the way back to this very page along: this city, and the partner who shared it.
  const here = new URLSearchParams({ ...(code ? { by: code } : {}), ...(page.city ? { city: page.city } : {}) }).toString();
  const eventHref = `/public/events/${event.slug}${here ? `?${here}` : ""}`;
  const stayHref = (stay: EventStay, on: Nights) => eventStayHref(stay.slug, on, eventHref);
  // Coming back from a stay or a group request finds the same nights, when they are still days this page offers.
  useEffect(() => {
    if (!bookable || preview || !event.startsOn || !event.endsOn) return;
    const days = stripDays({ startsOn: event.startsOn, endsOn: event.endsOn }, page.today);
    return onEventTripShown(() => {
      const { checkIn, checkOut } = readEventTrip(eventHref);
      if (checkIn && checkOut && checkIn >= page.today && days.includes(checkIn) && days.includes(checkOut)) setNights({ checkIn, checkOut });
    });
  }, [bookable, event.endsOn, event.startsOn, eventHref, page.today, preview]);
  const cityHref = (slug: string) => `/public/events/${event.slug}?${new URLSearchParams({ ...(code ? { by: code } : {}), city: slug })}`;
  const next = event.ended ? page.next : null;
  const closed = closedCities(event.places);
  // The way from the venue: the three nearest by name, the rest as one stop.
  const found: Array<Pick<EventStay, "title" | "km" | "approximate"> | EventStay> = preview ?? all;
  const near3 = [...found].sort((a, b) => a.km - b.km).slice(0, found.length === 4 ? 4 : 3);
  const more = found.length - near3.length;
  // What NoLSAF answers. It speaks as a host does, and says so plainly when the nights are full.
  const answers = programme && bookable && !failed && (found.length || waiting) ? [coming ? "Your bed and your race number, together. Entries open soon." : !sells ? "Entries are closed. Come and support the runners." : sells.soldOut ? "All entries are sold. Come and support the runners." : "Your bed and your race number, in one payment.", "Karibu! NoLSAF finds you a bed close by.", ...(payWays ? [payWays] : [])]
    : !bookable ? ["Karibu! NoLSAF will have rooms for you soon.", "Tell your friends. NoLSAF is getting ready."]
    : failed ? ["Give us a moment. NoLSAF will check again."]
    : programme && !programme.places ? ["The first places are joining. Look again soon."]
    : !found.length && !preview && !waiting ? ["Those nights are full. Let NoLSAF try others."]
    : ["Karibu! NoLSAF finds you a bed close by.", "You enjoy the day. NoLSAF handles the night.", ...(found.length > 1 ? ["With friends? NoLSAF has room for them."] : []), ...(payWays ? [payWays] : [])];
  const free = failed ? ["Not checked", "try again below"] : waiting && !preview ? ["Checking", "stays for your nights"]
    : found.length ? [`${found.length} ${found.length === 1 ? "stay" : "stays"}${preview ? " near" : " free"}`, near3[0].km > 0 ? `nearest ${distance(near3[0])}` : distance(near3[0])]
    : preview ? ["Free stays", "counted here"] : programme && !programme.places ? ["Places joining", "look again soon"] : ["None free", "try other nights"];
  const entry = programme ? <><i aria-hidden><Ticket /></i><b>{coming ? "Entries open soon" : !sells ? "Entries closed" : sells.soldOut ? "Entries sold out" : "Entry and stay"}</b><span>{coming ? "on this page" : !sells || sells.soldOut ? "supporters are welcome" : "in one payment here"}</span></> : <><i aria-hidden><Ticket /></i><b>Get your entry{event.officialUrl ? <ExternalLink aria-label="opens the official site" /> : null}</b><span>{event.officialUrl ? "on the organiser's site" : "with the organiser"}</span></>;
  const keyWord = event.startsOn && event.endsOn && event.endsOn > event.startsOn ? "Enjoy every day" : "Enjoy the day";
  const show = (slug: string | null) => { if (slug) { setNear(false); setPicked(slug); } document.getElementById("near-start")?.scrollIntoView({ behavior: "smooth", block: "start" }); };
  const left = event.startsOn && !event.ended ? Math.round((Date.parse(event.startsOn) - Date.parse(page.today)) / 86_400_000) : null;
  const togo = left == null ? null : left > 1 ? `${left.toLocaleString("en-US")} days to go` : left === 1 ? "Tomorrow" : daysLeft(page.today, event.startsOn, event.endsOn) ?? "On now";
  /** The visitor's own currency as a guide; guests pay in the stay's currency. */
  const guide = (stay: EventStay, total = stay.total) => {
    const amount = stay.currency === "TZS" && currency !== "TZS" ? convertFromTzs(total, currency, rates.tzsPerUnit) : null;
    return amount == null ? null : formatMoney(amount, currency);
  };
  const price = (stay: EventStay, total = stay.total) => guide(stay, total) ?? eventMoney(total, stay.currency);
  /** A joined stay shows one price, the bed and one entry together, with its two parts under it. */
  const entryOf = (stay: EventStay) => (sells && !sells.soldOut && stay.joined ? sells.fee : 0);
  const together = (stay: EventStay) => price(stay, stay.total + entryOf(stay));

  return (
    <main ref={whole} className={css.page}>
      <style>{TOUR_CARD_CSS}</style>
      <section className="public-container">
        <div className={css.band} data-pass={(programme && !event.ended && !off) || undefined}><div className={css.hero} data-card={bookable || undefined}>
          <div className={css.about}>
            <p className={css.kicker}><Link href="/public" aria-label="NoLSAF home">NoLSAF</Link><b>Quality Stay for Every Wallet</b>{partner ? <span className={css.by}>Shared by {partner.name}</span> : null}</p>
            {programme && programme.title.toLowerCase() !== event.name.toLowerCase() ? <p className={css.programme}><Ticket aria-hidden />{programme.title}</p> : null}
            {event.ended || programme?.calledOff ? <h1 className={css.title}>{event.name}</h1> : <Greeting name={event.name} answers={answers} />}
            <ul className={css.facts}>
              <li><CalendarDays aria-hidden /><b>{eventDays(event)}</b><span data-heat={runsOut(page.today, event.startsOn, event.endsOn)?.heat}>{programme?.calledOff ? "Called off" : event.ended ? "This event is over" : togo ?? "Dates to come"}</span></li>
              {place ? <li><MapPin aria-hidden /><b>{place.region}</b><span>{place.venue && place.venue !== place.region ? place.venue : place.countryName}</span></li> : null}
              {bookable && !sells ? <li><Moon aria-hidden /><b key={count}>{nightWord(count)}</b><span>{shortDay(nights.checkIn)} to {shortDay(nights.checkOut)}</span></li> : null}
              {bookable ? <li data-free><BedDouble aria-hidden /><b key={free[0]}>{free[0]}</b><span>{free[1]}</span></li> : null}
              {sells && bookable ? <li data-free><Ticket aria-hidden /><b>{sells.soldOut ? "Entries sold out" : eventMoney(sells.fee, "TZS")}</b><span>{sells.soldOut ? "stays are still open" : sells.left ? `one entry, ${sells.left} left` : "one entry"}</span></li> : null}
              {!bookable && !event.ended && !off ? <li><BedDouble aria-hidden /><b>{page.roomsOpenOn ? "Rooms open" : "Rooms to come"}</b><span>{page.roomsOpenOn ? `${shortDay(page.roomsOpenOn)} ${page.roomsOpenOn.slice(0, 4)}` : "once the dates are set"}</span></li> : null}
            </ul>
            {bookable ? <p className="sr-only select-none" aria-live="polite">{nightWord(count)}, {shortDay(nights.checkIn)} to {shortDay(nights.checkOut)}. {free.join(", ")}.</p> : null}
            {!event.ended && cities.length > 1 ? (
              <nav className={css.cities} aria-label="Choose a city">
                {cities.map((p) => <Link key={p.slug} href={cityHref(p.slug)} scroll={false} replace aria-current={p === place ? "true" : undefined}><MapPin aria-hidden /><b>{p.region}</b><small title={p.venue ?? undefined}>{p.venue}</small></Link>)}
                {closed ? <p><b>{closed.cities}</b><small>{closed.note}</small></p> : null}
              </nav>
            ) : null}
            {!event.ended && closed && cities.length < 2 ? <p className={css.closed}>{closed.cities}. {closed.note}.</p> : null}
          </div>
          {bookable && place && event.startsOn && event.endsOn ? (
            <div id="your-nights" tabIndex={-1} className={css.nights}><TripCard event={{ startsOn: event.startsOn, endsOn: event.endsOn }} keyDays={place.days} today={page.today} nights={nights} onChange={changeTo} /></div>
          ) : null}
        </div>
        {!programme && bookable && place && !failed && (near3.length || (waiting && !preview)) ? (
          <ol className={css.road} data-waiting={(waiting && !preview) || undefined} style={{ ["--stops" as string]: Math.max(2, near3.length + 1 + Number(more > 0)) }}>
            <li className={css.venue}><i aria-hidden /><b>{start}</b><span>{start === place.region ? place.countryName : place.region}</span></li>
            {near3.map((stay, n) => <li key={stay.title + stay.km} style={{ animationDelay: `${(n + 1) * 90}ms` }}><button type="button" onClick={() => show("slug" in stay ? stay.slug : null)}><i aria-hidden /><b>{stay.title}</b><span>{distance(stay)}{"total" in stay ? <em>{together(stay)}</em> : null}</span></button></li>)}
            {more > 0 ? <li style={{ animationDelay: "360ms" }}><button type="button" onClick={() => show(null)}><i aria-hidden /><b>{more} more {more === 1 ? "stay" : "stays"}</b><span>up to {Math.max(...found.map((s) => s.km))} km</span></button></li> : null}
          </ol>
        ) : null}
        </div>
        {programme && !event.ended && !off ? <Pass programme={programme} event={event} /> : null}
      </section>

      {preview ? null : <div className="public-container">
        {off && !event.ended ? (
          <Empty level="h2" icon={BedDouble} around={CalendarDays} title={programme?.calledOff ? "This event was called off" : "Places are being prepared"} note={programme?.calledOff ? "Everyone who paid for an entry gets it back in full" : "They will show here as they agree"}>
            <Link href="/public/events" data-main>See all events<ArrowRight aria-hidden /></Link>
          </Empty>
        ) : !bookable ? (
          <Empty level="h2" icon={event.ended ? Flag : BedDouble} around={event.ended ? MapPin : CalendarDays}
            title={next ? `Next: ${next.name}` : event.ended ? "This event is over" : page.roomsOpenOn ? `Rooms open ${shortDay(page.roomsOpenOn)} ${page.roomsOpenOn.slice(0, 4)}` : "Dates coming soon"}
            note={next ? eventDays(next) : event.ended ? `${where} is still open to you` : page.roomsOpenOn ? "One year before the event" : "Rooms open once they are set"}>
            <Link href={browse} data-main={next ? undefined : true}>Stays in {where}<ArrowRight aria-hidden /></Link>
            {next ? <Link href={`/public/events/${next.slug}${code ? `?by=${code}` : ""}`} data-main>Find my stay<ArrowRight aria-hidden /></Link> : null}
          </Empty>
        ) : (
          <div className={css.columns} data-none={failed || (answer.stays !== null && !stays.length) || undefined}>
            <section aria-labelledby="near-start" className={css.list}>
              <header className={searching ? "sr-only" : css.listHead}>
                <h2 id="near-start">{programme ? "Places in the event" : `Sleep near ${start}`}</h2>
                <p aria-live="polite">{searching ? null : waiting ? "Checking rooms" : failed ? "Rooms could not be checked" : <>
                  {all.length ? <span data-free><BedDouble aria-hidden />{all.length} free</span> : null}
                  <span><Moon aria-hidden />{nightWord(count)}</span><span><CalendarDays aria-hidden />{shortDay(nights.checkIn)} to {shortDay(nights.checkOut)}</span>
                </>}</p>
                {all.length > 1 || (all.length && answer.venue) ? (
                  <div className={css.sorts}>
                    {all.length > 1 ? <div role="group" aria-label="Order">
                      <button type="button" aria-pressed={!cheap} onClick={() => setCheap(false)}>{all.some((stay) => stay.rank) ? "Top hosts" : "Nearest"}</button>
                      <button type="button" aria-pressed={cheap} onClick={() => setCheap(true)}>Lowest price</button>
                    </div> : null}
                    <div>
                      {canNarrow ? <button type="button" data-near aria-pressed={near} onClick={() => setNear(!near)}>{near ? <Check aria-hidden /> : null}Under {NEAR_KM} km</button> : null}
                      {answer.venue ? <button type="button" data-map aria-haspopup="dialog" onClick={() => setMapped(true)}><MapIcon aria-hidden />Map</button> : null}
                    </div>
                  </div>
                ) : null}
              </header>

              {coming && stays.length ? <p className={css.fullNote}><Ticket aria-hidden />Entries are not open yet. A stay booked today comes without one.</p> : null}
              {failed ? <Empty icon={WifiOff} around={RotateCw} title="Rooms not checked" note="Your nights are kept"><button type="button" data-main onClick={() => setAttempt(attempt + 1)}><RotateCw aria-hidden />Try again</button></Empty>
                : searching ? <Checking torn={Boolean(sells)} start={start} nights={`${nightWord(count)}, ${shortDay(nights.checkIn)} to ${shortDay(nights.checkOut)}`} />
                  : !stays.length && programme ? (
                    <Empty icon={BedDouble} around={Moon} title={programme.places ? "Every place in the event is full" : "The first places are joining"} note={programme.places ? "on these nights" : "They will show here as they agree"}>
                      {programme.places ? <button type="button" data-main onClick={changeNights}><Moon aria-hidden />Other nights</button> : null}
                      {cities.filter((p) => p !== place).slice(0, 2).map((p) => <Link key={p.slug} href={cityHref(p.slug)} scroll={false} replace><MapPin aria-hidden />{p.region}</Link>)}
                      <Link href={`/public/events/${event.slug}/owners?city=${page.city}`} data-main={programme.places ? undefined : true}>Have a place here?<ArrowRight aria-hidden /></Link>
                    </Empty>
                  )
                  : !stays.length ? (
                    <Empty icon={BedDouble} around={Moon} title="No free rooms close by">
                      <button type="button" onClick={changeNights}><Moon aria-hidden />Other nights</button>
                      {cities.filter((p) => p !== place).slice(0, 2).map((p) => <Link key={p.slug} href={cityHref(p.slug)} scroll={false} replace><MapPin aria-hidden />{p.region}</Link>)}
                      <Link href={browse} data-main>All of {where}<ArrowRight aria-hidden /></Link>
                    </Empty>
                  )
                    : (
                      <div className="relative">
                      {waiting ? <span className={checking.again} aria-hidden><i />Checking your nights</span> : null}
                      <ul className={`${css.stays} ${waiting ? css.waiting : ""}`} aria-busy={waiting}>
                        {stays.map((stay, i) => {
                          const on = stay === chosen;
                          return (
                            <li key={stay.slug} data-in={entryOf(stay) ? "" : undefined} className={`${css.stay} ${on ? css.stayOn : ""}`} style={{ animationDelay: `${Math.min(i, 8) * 45}ms` }}>
                              <button type="button" aria-pressed={on} onClick={() => setPicked(stay.slug)} className={css.stayPick}>
                                <span className={css.thumb}><Photo stay={stay} sizes="96px" /></span>
                                <span className={css.stayText}>
                                  <strong>{stay.title}</strong>
                                  {stay.rank === "LEAD" ? <em className={css.rank} data-lead><Star aria-hidden />Lead host</em> : stay.rank === "KEY" ? <em className={css.rank}><Heart aria-hidden />Key host</em> : coming && stay.joined ? <em className={css.gives} data-in><Ticket aria-hidden />In the event</em> : null}
                                  <small>{[readable(stay.type), readable(stay.area)].filter(Boolean).join(", ")}</small>
                                  <span className={css.far}><span className={css.farLine}><i style={{ width: `${Math.max(4, (stay.km / farthest) * 100)}%` }} /></span>{distance(stay)}</span>
                                  {roomsWords(stay.rooms) ? <span className={css.rooms} data-few={fewRooms(stay.rooms) || undefined}><BedDouble aria-hidden />{roomsWords(stay.rooms)}</span> : null}
                                </span>
                                <span className={css.price}>{entryOf(stay) ? <span className={css.both} aria-hidden><BedDouble /><i /><Ticket /></span> : null}<b>{together(stay)}</b><small>{entryOf(stay) ? `stay and entry, ${nightWord(count)}` : `${coming ? "stay only" : "from"}, ${nightWord(count)}`}</small></span>
                              </button>
                              {on && entryOf(stay) ? <p className={css.parts}><span><BedDouble aria-hidden />Stay <b>{price(stay)}</b></span><i aria-hidden /><span><Ticket aria-hidden />1 entry <b>{price(stay, entryOf(stay))}</b></span></p> : null}
                              {on ? <div className={`${css.pair} ${css.pairHere} ${wired}`}><button type="button" aria-haspopup="dialog" onClick={() => setPeeked(stay)}><Eye aria-hidden />See details</button><Wire /><Link href={stayHref(stay, nights)} className={lit}>Book this stay</Link></div> : null}
                            </li>
                          );
                        })}
                      </ul>
                      </div>
                    )}
              {stays.length ? <p className={css.note}>{stays.some((s) => s.rank === "LEAD") ? "Lead hosts give the most to this event, so they stand first. " : null}Distances are straight lines from {start}. {all.some(guide) ? `Prices in ${currency} are a guide; you pay in Tanzanian shillings.` : "The final price shows before you pay."}</p> : null}
            </section>

            <aside className={css.side}>
              {searching ? <CheckingSide /> : null}
              {chosen ? (
                <div className={`${css.summary} ${waiting ? css.waiting : ""}`} aria-busy={waiting}>
                  <div className={css.summaryPhoto}><Photo key={chosen.slug} stay={chosen} sizes="360px" /></div>
                  <h2>{chosen.title}</h2>
                  <dl>
                    <div><dt>Arrive</dt><dd>{shortDay(nights.checkIn)}</dd></div>
                    <div><dt>Leave</dt><dd>{shortDay(nights.checkOut)}</dd></div>
                    <div><dt>To the venue</dt><dd>{distance(chosen)}</dd></div>
                  </dl>
                  {entryOf(chosen) ? <p className={css.parts}><span><BedDouble aria-hidden />Stay <b>{price(chosen)}</b></span><i aria-hidden /><span><Ticket aria-hidden />1 entry <b>{price(chosen, entryOf(chosen))}</b></span></p> : null}
                  <p className={css.total}><span>{entryOf(chosen) ? "Together from" : `${coming ? "Stay only" : "From"}, ${nightWord(count)}`}</span><b>{together(chosen)}</b></p>
                  {guide(chosen) ? <p className={css.charged}>You pay {eventMoney(chosen.total + entryOf(chosen), chosen.currency)}</p> : null}
                  <div className={`${css.pair} ${wired}`}><button type="button" aria-haspopup="dialog" onClick={() => setPeeked(chosen)}><Eye aria-hidden />See details</button><Wire /><Link href={stayHref(chosen, nights)} className={lit}>Book this stay</Link></div>
                </div>
              ) : null}
              {/* A group offer can come from any owner near the venue and carries no entries, so a programme does not ask for one. */}
              {programme ? null : <GroupCard town={place?.region ?? null} checkIn={nights.checkIn} checkOut={nights.checkOut} back={eventHref} />}
            </aside>
          </div>
        )}

        {programme?.calledOff || (event.ended && !inWords(event.story)) ? null : <Story event={event} region={place?.region ?? null} country={place?.countryName ?? null} today={page.today} />}

        <Backers backers={programme && (event.ended || (programme.backers ?? []).length > topBackers(programme.backers ?? []).length) ? programme.backers ?? [] : []} giving={programme?.calledOff ? null : page.giving ?? null} />

        {event.ended || off ? null : <Answers page={page} />}

        {tours.length ? (
          <section className={css.tours} aria-labelledby="stay-on">
            <h2 id="stay-on">Stay on after the event</h2>
            <div className={css.tourGrid}>
              {tours.map((tour) => <TourCard key={tour.key} tour={tour} href={tour.fromCollection ? `${tour.href}&from=collection` : tour.href} price={eventMoney(tour.pricePerPerson, tour.currency)} onOpen={() => undefined} />)}
            </div>
          </section>
        ) : null}
      </div>}
      {mapped && answer.venue && stays.length ? (
        <StayMap stays={stays} venue={{ name: start, at: answer.venue }} nights={`${nightWord(count)}, ${shortDay(nights.checkIn)} to ${shortDay(nights.checkOut)}`} covered={Boolean(peeked)}
          driveUrl={(stay) => `/api/public/event-stays/${encodeURIComponent(event.slug)}/stays/${encodeURIComponent(stay.slug)}/drive${page.city ? `?${new URLSearchParams({ city: page.city })}` : ""}`}
          price={together} bookHref={(stay) => stayHref(stay, nights)} onPick={(stay) => setPicked(stay.slug)} onDetails={setPeeked} onClose={() => setMapped(false)} />
      ) : null}
      {peeked ? (
        <StayPeek key={peeked.slug} stay={peeked} kind={readable(peeked.type)} area={readable(peeked.area)} far={distance(peeked)} venue={start} event={event.slug} city={page.city} nights={nights}
          fullHref={stayHref(peeked, nights)} entry={entryOf(peeked)} price={(total) => price(peeked, total)} charged={(total) => (guide(peeked, total) ? `You pay ${eventMoney(total, peeked.currency)}` : null)} onClose={() => setPeeked(null)} />
      ) : null}
      {preview ? null : (
        <footer className="public-container">
          <div className={css.close}>
            <div className={css.closeTop}>
              <div className={css.goodbye}>
                <h2>{event.ended || off ? "Where to next?" : `See you at ${event.name}`}</h2>
                <p><em>Quality Stay for Every Wallet</em></p>
              </div>
              {event.ended || off ? null : (
                <ol className={css.path}>
                  <li>{programme ? <a href="#near-start">{entry}</a> : event.officialUrl ? <a href={event.officialUrl} target="_blank" rel="noopener noreferrer nofollow">{entry}</a> : <div>{entry}</div>}</li>
                  <li data-ours><Link href={bookable ? "#near-start" : browse}><i aria-hidden><BedDouble /></i><b>Sleep close</b><span>{bookable && !waiting && !failed && found.length ? free[0] : "with NoLSAF"}</span></Link></li>
                  <li><div><i aria-hidden><Flag /></i><b>{keyWord}</b><span>{event.startsOn ? eventDays(event) : "date to come"}</span></div></li>
                </ol>
              )}
              <Link href={event.ended || off ? "/public/events" : bookable ? "#near-start" : browse} className={css.closeGo}>{event.ended || off ? "See all events" : bookable ? "Choose my stay" : `See stays in ${where}`}{bookable ? <ArrowUp aria-hidden /> : <ArrowRight aria-hidden />}</Link>
            </div>
            <div className={css.fine}>
              <p>{off ? "Quality Stay for Every Wallet" : programme ? `${behind(programme)}${sells ? ` Places in the event give a part of their price to ${GOES[programme.gives] ?? "it"}.` : ""}` : "NoLSAF is not the organiser or an official partner of this event. We book the stays only."}</p>
              <nav aria-label="More from NoLSAF">
                {event.ended || !page.city ? null : <Link href={`/public/events/${event.slug}/owners?city=${page.city}`}>Have a place here?</Link>}
                {event.ended ? null : <Link href="/public/events">All events</Link>}
                <Link href="/help">Help</Link>
                <Link href="/terms">Terms</Link>
                <Link href="/privacy">Privacy</Link>
              </nav>
            </div>
          </div>
        </footer>
      )}
    </main>
  );
}
