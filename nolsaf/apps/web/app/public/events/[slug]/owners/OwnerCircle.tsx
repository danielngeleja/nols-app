"use client";

/**
 * For an owner near an event: the map around the venue, the places ready on it,
 * those still wanted counted along the rim, and their own. They put it there by
 * touch or by their phone's location; either way it stays in the browser, as the
 * map is asked for around the venue only.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent } from "react";
import Link from "next/link";
import { ArrowLeft, ArrowRight, CalendarCheck, HousePlus, Loader2, LocateFixed, ShieldCheck, Users, X } from "lucide-react";
import { EDGE, MAP, MAP_PX, MIDDLE, farAway, kmApart, mapZoom, rimSpots, spotOf, standing, touched, type OwnersPage, type Spot } from "@/lib/eventCircle";
import { behind, eventDays } from "@/lib/eventStays";
import { pictureOf } from "@/lib/mapView";
import { noteOwnersPage } from "@/lib/salesPortfolioToken";
import css from "./owners.module.css";

const STEPS = [[HousePlus, "List it", "Photos, rooms, your price"], [ShieldCheck, "We check it", "Then it is approved"], [CalendarCheck, "Open your nights", "Around the event"], [Users, "Be found", "By guests going to the event"]] as const;
const TOKEN = process.env.NEXT_PUBLIC_MAPBOX_TOKEN ?? process.env.NEXT_PUBLIC_MAPBOX_ACCESS_TOKEN ?? "", CORNER = MIDDLE - MAP / 2;
/** All around the circle, with the circle itself left clear. */
const AROUND = `M${CORNER} ${CORNER}h${MAP}v${MAP}h-${MAP}zM${MIDDLE - EDGE} ${MIDDLE}a${EDGE} ${EDGE} 0 1 0 ${EDGE * 2} 0a${EDGE} ${EDGE} 0 1 0 -${EDGE * 2} 0z`;
/** One turn of the light, in seconds. Each empty place glows as it passes. */
const TURN = 11;
const passing = (s: Spot): CSSProperties => ({ animationDelay: `${((Math.atan2(s.y - MIDDLE, s.x - MIDDLE) / (Math.PI * 2) + 1) % 1) * TURN - TURN}s` });
type Mine = { spot: Spot; km: number; measured: boolean };

export default function OwnerCircle({ page, code = "" }: { page: OwnersPage; /** The partner who sent this owner. */ code?: string }) {
  const { event, venue, radiusKm, wanted, ready, coming } = page;
  const place = event.places.find((p) => p.slug === page.city)!, venueName = place.venue ?? "the venue";
  const [mine, setMine] = useState<Mine | null>(null);
  const [look, setLook] = useState<"" | "looking" | "refused" | "failed">("");
  const picture = useRef<SVGSVGElement>(null);
  const dragging = useRef(false);
  const left = Math.max(0, wanted - ready - coming), all = Math.max(wanted, ready + coming, 1);
  const days = event.startsOn ? Math.round((Date.parse(event.startsOn) - Date.parse(page.today)) / 86_400_000) : 0;

  useEffect(() => { void noteOwnersPage(event.slug, code); }, [event.slug, code]);

  const stays = useMemo(() => page.at.map((at) => spotOf(venue, at, radiusKm)), [page.at, venue, radiusKm]);
  const kms = useMemo(() => page.at.map((at) => kmApart(venue, at)), [page.at, venue]);
  const empty = useMemo(() => rimSpots(left), [left]);
  const inside = !mine || mine.km <= radiusKm;
  // Only the nearest forty are drawn, so among more than that nothing is compared.
  const stands = mine && ready <= page.at.length ? standing(mine.km, kms, radiusKm) : null;

  const put = useCallback((e: PointerEvent<SVGElement>) => {
    const svg = picture.current, matrix = svg?.getScreenCTM();
    if (!svg || !matrix) return;
    const at = new DOMPoint(e.clientX, e.clientY).matrixTransform(matrix.inverse());
    setMine({ ...touched(at, radiusKm), measured: false }); setLook("");
  }, [radiusKm]);
  const locate = () => {
    if (!navigator.geolocation) { setLook("failed"); return; }
    setLook("looking");
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => { const at: [number, number] = [coords.longitude, coords.latitude]; setMine({ spot: spotOf(venue, at, radiusKm), km: kmApart(venue, at), measured: true }); setLook(""); },
      (error) => setLook(error.code === error.PERMISSION_DENIED ? "refused" : "failed"),
      { enableHighAccuracy: true, timeout: 12_000, maximumAge: 60_000 },
    );
  };

  const sent: Record<string, string> = code ? { by: code } : {};
  const others = event.places.filter((p) => p.open && p.slug !== page.city);
  const visit = `/public/request-a-visit?${new URLSearchParams({ event: event.slug, city: page.city, ...sent })}`;

  return (
    <main className={css.page}>
      <header className={css.top}><Link href="/">NoLSAF</Link><em>Quality Stay for Every Wallet</em><Link href={`/public/events/${event.slug}?city=${page.city}`}><ArrowLeft aria-hidden />See the event</Link></header>

      <div className={css.sheet}>
        <div className={css.say}>
          <p className={css.when}><b>{event.name}</b><span>{eventDays(event)}</span>{days > 0 ? <em>{days === 1 ? "tomorrow" : `${days.toLocaleString("en-US")} days to go`}</em> : null}</p>
          <h1>{left ? <>{place.region} needs <strong>{left.toLocaleString("en-US")} {ready + coming ? "more " : ""}{left === 1 ? "place" : "places"}</strong> to sleep. Is yours one of them?</> : <>{place.region} is filling up. <strong>There is still room for yours</strong></>}</h1>
        </div>

        <section className={css.board} aria-label={`Places around ${venueName}`}>
          <svg ref={picture} viewBox="16 26 268 248" role="img" aria-label={`${ready} ready and ${left} still wanted within ${radiusKm} kilometres of ${venueName}`} onClick={(e) => put(e as unknown as PointerEvent<SVGElement>)}>
            <circle cx={MIDDLE} cy={MIDDLE} r={EDGE} className={css.far} />
            {TOKEN ? <image href={pictureOf({ at: venue, zoom: mapZoom(venue, radiusKm) }, { width: MAP_PX, height: MAP_PX }, TOKEN, true)} x={CORNER} y={CORNER} width={MAP} height={MAP} /> : null}
            <path className={css.around} fillRule="evenodd" d={AROUND} />
            <circle cx={MIDDLE} cy={MIDDLE} r={EDGE} className={css.rim} /><circle cx={MIDDLE} cy={MIDDLE} r={EDGE / 3} className={css.near} />
            <path className={css.light} d={`M${MIDDLE} ${MIDDLE}L${MIDDLE + EDGE} ${MIDDLE}A${EDGE} ${EDGE} 0 0 0 ${MIDDLE + EDGE * Math.cos(0.7)} ${MIDDLE - EDGE * Math.sin(0.7)}Z`} style={{ animationDuration: `${TURN}s` }} />
            <text x={MIDDLE} y={MIDDLE + EDGE / 3 + 3.5} className={css.scale}>{farAway(Math.round(radiusKm / 3))}</text><text x={MIDDLE} y={MIDDLE + EDGE + 3.5} className={css.scale}>{radiusKm} km</text>
            {empty.map((s, i) => <circle key={i} cx={s.x} cy={s.y} r={5.5} className={css.open} style={{ ...passing(s), animationDuration: `${TURN}s` }} />)}
            {stays.map((s, i) => <g key={i} className={css.ready} style={{ animationDelay: `${Math.min(i, 12) * 45}ms` }}><circle cx={s.x} cy={s.y} r={7} /><path d={`M${s.x - 2.8} ${s.y + 0.2}l2.1 2.1 3.6-4.2`} /></g>)}
            {mine ? <line x1={MIDDLE} y1={MIDDLE} x2={mine.spot.x} y2={mine.spot.y} className={css.road} /> : null}
            <g className={css.venue}><circle cx={MIDDLE} cy={MIDDLE} r={12} /><path d={`M${MIDDLE - 3} ${MIDDLE + 6}v-12l7.5 3-7.5 3`} /></g>
            {mine ? (
              <g className={css.you} style={{ transform: `translate(${mine.spot.x}px, ${mine.spot.y}px)` }} data-still={mine.measured || undefined}
                onPointerDown={(e) => { if (mine.measured) return; dragging.current = true; e.currentTarget.setPointerCapture(e.pointerId); }}
                onPointerMove={(e) => { if (dragging.current) put(e); }} onPointerUp={() => { dragging.current = false; }} onPointerCancel={() => { dragging.current = false; }} onClick={(e) => e.stopPropagation()}>
                <path d="M0 0C-3-6-12-10.500-12-19.500A12 12 0 0 1 12-19.500C12-10.500 3-6 0 0Z" /><path d="M-5-19L0-23.600l5 4.600M-3.400-20.400v5.200h6.800v-5.200" />
              </g>
            ) : null}
          </svg>
          {TOKEN ? <small className={css.credit}>© <a href="https://www.mapbox.com/about/maps" target="_blank" rel="noopener noreferrer">Mapbox</a> © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a></small> : null}

          <div className={css.answer} aria-live="polite">
            {mine ? (
              <>
                <b>{mine.measured ? "" : <small>about </small>}{farAway(mine.km)}</b>
                <p><strong>{inside ? stands ?? "Near enough for the event page" : "Outside the circle"}</strong><span>{inside ? `from ${venueName}` : `The event page stops at ${radiusKm} km, but guests can book you all year`}</span></p>
                <button type="button" aria-label="Start again" onClick={() => { setMine(null); setLook(""); }}><X aria-hidden /></button>
              </>
            ) : (
              <>
                <p><strong>{look === "refused" ? "Location is off" : look === "failed" ? "Location not found" : "Where is your place?"}</strong><span>{look === "refused" || look === "failed" ? "Touch the map instead" : "Touch it on the map, or"}</span></p>
                <button type="button" className={css.locate} onClick={locate} disabled={look === "looking"}>{look === "looking" ? <Loader2 className={css.turn} aria-hidden /> : <LocateFixed aria-hidden />}{look === "looking" ? "Measuring" : "Use my location"}</button>
              </>
            )}
          </div>
        </section>

        <div className={css.act}>
          <div className={css.count}>
            <div aria-hidden>{ready ? <i style={{ flexGrow: ready / all }} data-is="ready" /> : null}{coming ? <i style={{ flexGrow: coming / all }} data-is="coming" /> : null}{left ? <i style={{ flexGrow: left / all }} /> : null}</div>
            <p><span data-is="ready"><b>{ready.toLocaleString("en-US")}</b> ready</span>{coming ? <span data-is="coming"><b>{coming.toLocaleString("en-US")}</b> being listed</span> : null}{left ? <span><b>{left.toLocaleString("en-US")}</b> wanted</span> : null}</p>
          </div>
          <ol className={css.steps}>{STEPS.map(([Icon, title, note]) => <li key={title}><i aria-hidden><Icon /></i><b>{title}</b><span>{note}</span></li>)}</ol>
          <div className={css.go}><Link href="/account/register?role=owner&next=%2Fowner%2Fproperties%2Fadd" data-main>{mine && inside ? "Take this place" : "List my place"}<ArrowRight aria-hidden /></Link><Link href={visit}>Ask for a visit</Link></div>
          {page.partner ? <p className={css.others}>{page.partner.name}, a NoLSAF sales partner, sent you this page. A visit is free.</p> : null}
          {others.length ? <p className={css.others}>Also wanted in{others.map((p) => <Link key={p.slug} href={`/public/events/${event.slug}/owners?${new URLSearchParams({ city: p.slug, ...sent })}`} replace scroll={false}>{p.region}</Link>)}</p> : null}
        </div>
      </div>
      <footer className={css.end}>Your location never leaves your device. {page.programme ? (page.programme.stage === "OFF" ? "" : behind(page.programme)) : "NoLSAF is not the organiser or an official partner of this event."} Listing a place does not promise bookings.</footer>
    </main>
  );
}
