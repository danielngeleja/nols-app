"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import Image from "next/image";
import Link from "next/link";
import { ArrowLeft, BedDouble, Car, ChevronLeft, ChevronRight, Eye, Flag as FlagIcon, MapPinOff, Pointer, RotateCw, Tag } from "lucide-react";
import { distance, type EventStay } from "@/lib/eventStays";
import { boundsOf, circle, ease, trackOf, type Spot } from "@/lib/mapDrive";
import Wire, { lit, wired } from "./Wire";
import css from "./stay-map.module.css";

type Drive = { km: number; minutes: number; line: Spot[] };
type Props = {
  stays: EventStay[]; venue: { name: string; at: Spot }; nights: string; covered: boolean;
  driveUrl: (stay: EventStay) => string; price: (stay: EventStay) => string; bookHref: (stay: EventStay) => string;
  onPick: (stay: EventStay) => void; onDetails?: (stay: EventStay) => void; onClose: () => void;
  /** Where the way back leads, and what is said beside the price and the drive. The words of an event when left out. */
  back?: string; each?: string; driveNote?: string; book?: string;
  /** Stands under the map until a stay is picked, and makes the map the quiet one with every stay tied to the place. */
  foot?: ReactNode;
  /** The visitor touched the map and wants to look around that point instead. */
  onPlace?: (at: Spot) => void;
};

/** The quiet map in the colours of the window it stands in. */
function ours(on: any) {
  const paint: Record<string, string> = { land: "#e4f5f0", water: "#a8dacd", waterway: "#a8dacd", "national-park": "#c8e9dd", landuse: "#d3eee5", building: "#d3e9e2", "land-structure-polygon": "#e4f5f0", "aeroway-polygon": "#cfe6de" };
  for (const { id, type } of on.getStyle().layers) {
    if (paint[id]) on.setPaintProperty(id, type === "background" ? "background-color" : type === "line" ? "line-color" : "fill-color", paint[id]);
    else if (/^settlement|^road-label|^poi|^airport/.test(id)) on.setPaintProperty(id, "text-color", id.startsWith("settlement-m") ? "#063f3a" : "#4b6b63");
  }
}
const shape = (geometry: object | null) => ({ type: "FeatureCollection", features: geometry ? [{ type: "Feature", properties: {}, geometry }] : [] });
const road = (line: Spot[]) => shape(line.length > 1 ? { type: "LineString", coordinates: line } : null);
const TRAIL_MS = 66;
/** Why there is no map, in words for a guest. A lost connection mends itself; a browser that cannot draw does not. */
const TROUBLE = {
  offline: { title: "You are offline", note: "The map opens by itself when you are back" },
  slow: { title: "The map is slow to open", note: "The drive still shows below" },
  refused: { title: "The map is not available now", note: "The drive still shows below" },
  cannot: { title: "This browser cannot draw the map", note: "The drive still shows below" },
};
type Trouble = keyof typeof TROUBLE;
const still = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
/** "TSh 240,000" as "TSh 240K", to fit on a pin. */
const short = (price: string) => price.replace(/\d[\d,]*(\.\d+)?/, (n) => Number(n.replace(/,/g, "")).toLocaleString("en-US", { notation: "compact", maximumFractionDigits: 1 }));
const CAR = '<svg viewBox="0 0 24 40" width="22" height="37" aria-hidden="true"><rect x="1" y="7" width="22" height="6" rx="2" fill="#12302b"/><rect x="1" y="27" width="22" height="6" rx="2" fill="#12302b"/><rect x="3" y="1" width="18" height="38" rx="7" fill="#ffb93b" stroke="#fff" stroke-width="1.5"/><path d="M6 13q6-4 12 0l-1 5H7z" fill="#12302b"/><path d="M7 30h10l1 4q-6 2-12 0z" fill="#12302b"/><rect x="6" y="2.5" width="3.5" height="2.5" rx="1" fill="#fff"/><rect x="14.5" y="2.5" width="3.5" height="2.5" rx="1" fill="#fff"/></svg>';

const CLOTH = "M9 8C19 3 27 13 44 8V32C27 37 19 27 9 32Z", BLOWN = "M9 8C19 13 27 3 44 8V32C27 27 19 37 9 32Z";
const FLAG = `<svg viewBox="0 0 50 78" width="50" height="78" aria-hidden="true"><ellipse cx="8" cy="74" rx="8" ry="3" fill="#10221f" opacity=".35"/><g><path d="M8 74V4" stroke="#fff" stroke-width="6" stroke-linecap="round"/><path d="M8 74V4" stroke="#10221f" stroke-width="3" stroke-linecap="round"/></g><g><circle cx="8" cy="3" r="3" fill="#10221f"/><path d="${CLOTH}" fill="#02665e" stroke="#fff" stroke-width="1.5"><animate attributeName="d" begin="indefinite" dur="1.2s" calcMode="spline" keyTimes="0;.5;1" keySplines=".4 0 .6 1;.4 0 .6 1" values="${CLOTH};${BLOWN};${CLOTH}"/></path></g></svg>`;
type Flag = { set: (state: "" | "near" | "here", minutes?: number) => void; wave: (times: number) => void; element: HTMLElement };
/** The event on the map: a flag whose foot is the exact point. It answers the car and otherwise stands still. */
function flagOf(name: string): Flag {
  const element = Object.assign(document.createElement("div"), { className: css.venue, innerHTML: `<i></i><i></i>${FLAG}` });
  const title = Object.assign(document.createElement("b"), { textContent: name }), time = document.createElement("b");
  element.append(title, time);
  const cloth = element.querySelector("animate") as unknown as SVGAnimationElement;
  const wave = (times: number) => {
    if (still()) return;
    cloth.setAttribute("repeatCount", String(times));
    cloth.beginElement();
  };
  const set: Flag["set"] = (state, minutes) => {
    if (minutes) time.textContent = `Here in about ${minutes} min`;
    if (element.dataset.state === state) return;
    element.dataset.state = state;
    if (state) wave(state === "near" ? 8 : 4);
  };
  return { set, wave, element };
}

/** A place, usually an event's, and the stays around it. Touching a stay drives a car from it to that place. */
export default function StayMap({ stays, venue, nights, covered, driveUrl, price, bookHref, onPick, onDetails, onClose, back = "Event", each, driveNote = "Leave earlier on event day", book = "Book this stay", foot, onPlace }: Props) {
  const box = useRef<HTMLDivElement>(null), hold = useRef<HTMLDivElement>(null), strip = useRef<HTMLDivElement>(null);
  const map = useRef<any>(null), gl = useRef<any>(null), pins = useRef(new Map<string, HTMLButtonElement>());
  const known = useRef(new Map<string, Drive>());
  const flag = useRef<Flag | null>(null);
  const [ready, setReady] = useState(false);
  /** The map stays behind the icon until it is drawn, then the icon's ring closes and gives way to it. */
  const [stage, setStage] = useState<"opening" | "giving way" | "open">("opening");
  const [trouble, setTrouble] = useState<Trouble | null>(null), [tries, setTries] = useState(0);
  const [slug, setSlug] = useState("");
  const [drive, setDrive] = useState<{ slug: string; way: Drive | null } | null>(null);
  const [run, setRun] = useState(0);
  const listed = Boolean(foot);
  /** All of them again, after one. */
  const wide = useRef<() => void>(() => undefined);
  const leaveOne = () => { setSlug(""); requestAnimationFrame(() => wide.current()); };
  const at = stays.findIndex((stay) => stay.slug === slug), stay = stays[at];
  const way = drive?.slug === slug ? drive : null;
  const pick = (to: EventStay) => { setSlug(to.slug); onPick(to); };
  const resting = useRef(covered);
  useEffect(() => { resting.current = covered; }, [covered]);
  const calls = useRef({ pick, driveUrl, price, onClose, onPlace });
  useEffect(() => { calls.current = { pick, driveUrl, price, onClose, onPlace }; });
  const again = useCallback(() => { setTrouble(null); setTries((n) => n + 1); }, []);

  useEffect(() => {
    const before = document.body.style.overflow, from = document.activeElement as HTMLElement | null;
    document.body.style.overflow = "hidden";
    box.current?.focus({ preventScroll: true });
    return () => { document.body.style.overflow = before; from?.focus({ preventScroll: true }); };
  }, []);
  const onKey = useCallback((e: KeyboardEvent) => {
    if (covered || !box.current) return;
    if (e.key === "Escape") return calls.current.onClose();
    if (e.key !== "Tab") return;
    const stops = [...box.current.querySelectorAll<HTMLElement>("a[href], button:not(:disabled)")];
    const edge = e.shiftKey ? stops[0] : stops[stops.length - 1];
    if (document.activeElement === edge || (document.activeElement === box.current && e.shiftKey)) { e.preventDefault(); (e.shiftKey ? stops[stops.length - 1] : stops[0])?.focus(); }
  }, [covered]);
  useEffect(() => { window.addEventListener("keydown", onKey); return () => window.removeEventListener("keydown", onKey); }, [onKey]);

  // The map itself, made once, and made again when it did not come.
  const [lng, lat] = venue.at;
  // The map is made around the first place only; another one moves it.
  const start = useRef(venue.at);
  useEffect(() => { start.current = [lng, lat]; }, [lng, lat]);
  useEffect(() => {
    let gone = false, drawn = false, soon: ReturnType<typeof setTimeout> | undefined;
    const fail = (why: Trouble) => {
      if (gone || drawn) return;
      // The first time it is tried again quietly.
      if (why === "slow" && !tries && navigator.onLine) { clearTimeout(soon); soon = setTimeout(again, 1500); return; }
      setTrouble(why === "slow" && !navigator.onLine ? "offline" : why);
    };
    void (async () => {
      try {
        let token = process.env.NEXT_PUBLIC_MAPBOX_TOKEN || process.env.NEXT_PUBLIC_MAPBOX_ACCESS_TOKEN || "";
        if (!token) token = String((await fetch("/config/map-token", { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).catch(() => null))?.token || "");
        if (!token) return fail(navigator.onLine ? "refused" : "offline");
        // Only the map itself comes later: this popup and its styles are always there.
        const [loaded]: any[] = await Promise.all([import("mapbox-gl"), import("mapbox-gl/dist/mapbox-gl.css")]);
        if (gone || !hold.current) return;
        gl.current = loaded.default ?? loaded;
        if (gl.current.supported && !gl.current.supported()) return fail("cannot");
        gl.current.accessToken = token;
        const made = new gl.current.Map({ container: hold.current, style: `mapbox://styles/mapbox/${listed ? "light-v11" : "streets-v12"}`, center: start.current, zoom: 11, attributionControl: false, maxPitch: 0, renderWorldCopies: false, performanceMetricsCollection: false });
        map.current = made;
        made.addControl(new gl.current.AttributionControl({ compact: true }));
        made.addControl(new gl.current.NavigationControl({ showCompass: false }), "top-right");
        made.dragRotate.disable();
        made.touchZoomRotate.disableRotation();
        made.on("error", (e: any) => {
          if (!drawn) console.warn("[event map]", e?.error?.status ?? "", String(e?.error?.message ?? "did not load").replace(/access_token=[^&\s]+/g, "access_token=..."));
          fail([401, 403].includes(e?.error?.status) ? "refused" : "slow");
        });
        // Ready with its style; the streets fill in behind the icon, and never hold it back.
        made.once("style.load", () => {
          if (gone) return;
          drawn = true;
          if (listed) ours(made);
          for (const id of ["area", "ties", "way"]) made.addSource(id, { type: "geojson", data: shape(null) });
          made.addLayer({ id: "area", type: "fill", source: "area", paint: { "fill-color": "#02665e", "fill-opacity": 0.16 } });
          made.addLayer({ id: "ties", type: "line", source: "ties", layout: { "line-cap": "round" }, paint: { "line-color": "#02665e", "line-width": 2, "line-dasharray": [0.1, 2.4], "line-opacity": 0.55 } });
          const round = { "line-cap": "round", "line-join": "round" };
          made.addLayer({ id: "way-edge", type: "line", source: "way", layout: round, paint: { "line-color": "#fff", "line-width": 10 } });
          made.addLayer({ id: "way", type: "line", source: "way", layout: round, paint: { "line-color": "#7cc5b6", "line-width": 6 } });
          setTrouble(null);
          setReady(true);
        });
      } catch { fail("slow"); }
    })();
    const watch = new ResizeObserver(() => map.current?.resize());
    if (hold.current) watch.observe(hold.current);
    return () => { gone = true; clearTimeout(soon); watch.disconnect(); map.current?.remove(); map.current = null; };
  }, [tries, again, listed]);

  // The venue, and a price on every stay.
  useEffect(() => {
    if (!ready) return;
    flag.current = flagOf(venue.name);
    const made = [new gl.current.Marker({ element: flag.current.element }).setLngLat([lng, lat]).addTo(map.current)];
    const all = pins.current;
    for (const each of stays) {
      if (!each.at) continue;
      const pin = Object.assign(document.createElement("button"), { type: "button", className: css.pin, textContent: short(calls.current.price(each)) });
      pin.setAttribute("aria-label", `${each.title}, ${distance(each)}`);
      pin.addEventListener("click", (e) => { e.stopPropagation(); calls.current.pick(each); });
      pin.style.setProperty("--n", String(Math.min(all.size, 8)));
      all.set(each.slug, pin);
      made.push(new gl.current.Marker({ element: pin, anchor: "bottom" }).setLngLat(each.at).addTo(map.current));
    }
    const whole = (duration: number) => {
      const small = listed && window.innerWidth <= 760;
      map.current?.resize();
      map.current?.fitBounds(boundsOf([[lng, lat], ...stays.flatMap((s) => (s.at ? [s.at] : []))]), { padding: small ? { top: 92, bottom: 44, left: 46, right: 46 } : { top: 108, bottom: 44, left: 54, right: 54 }, maxZoom: stays.length ? 14.5 : 12.8, duration });
    };
    whole(0);
    wide.current = () => whole(still() ? 0 : 700);
    // The flag flies to the side where no price hides it, or above them on a taller pole.
    const on = map.current, sign = flag.current.element;
    const lean = () => {
      const foot = on.project([lng, lat]);
      const hidden = [0, 0];
      for (const { at: spot } of stays) {
        if (!spot) continue;
        const { x, y } = on.project(spot), dx = x - foot.x, dy = y - foot.y;
        if (dy < -72 || dy > -4) continue;
        [0, -40].forEach((from, side) => { hidden[side] += Math.max(0, Math.min(from + 40, dx + 42) - Math.max(from, dx - 42)); });
      }
      sign.toggleAttribute("data-tall", Math.min(...hidden) > 10);
      sign.toggleAttribute("data-left", hidden[1] < hidden[0]);
      // A long name stays whole at the edge of the map.
      const half = (sign.querySelector("b")?.offsetWidth ?? 0) / 2 + 8, wide = on.getContainer().clientWidth;
      const push = foot.x < 0 || foot.x > wide || half * 2 > wide ? 0 : Math.max(0, half - foot.x) - Math.max(0, foot.x + half - wide);
      sign.style.setProperty("--push", `${Math.round(push)}px`);
    };
    lean();
    on.on("moveend", lean);
    return () => { on.off("moveend", lean); made.forEach((marker) => marker.remove()); all.clear(); };
  }, [ready, stays, venue.name, lng, lat, listed]);

  // Touching the map offers that point as the place to look around.
  const movable = Boolean(onPlace);
  useEffect(() => {
    const on = map.current;
    if (!ready || !on || !movable) return;
    let offer: any = null;
    const touch = (e: any) => {
      offer?.remove();
      const at: Spot = [Number(e.lngLat.lng.toFixed(5)), Number(e.lngLat.lat.toFixed(5))];
      const here = Object.assign(document.createElement("button"), { type: "button", className: css.here, textContent: "Look around here" });
      here.addEventListener("click", (click) => { click.stopPropagation(); offer?.remove(); offer = null; setSlug(""); calls.current.onPlace?.(at); });
      offer = new gl.current.Marker({ element: here, anchor: "bottom" }).setLngLat(at).addTo(on);
    };
    on.on("click", touch);
    return () => { on.off("click", touch); offer?.remove(); };
  }, [ready, movable]);

  useEffect(() => { pins.current.forEach((pin, key) => { pin.toggleAttribute("data-on", key === slug); pin.setAttribute("aria-pressed", String(key === slug)); }); }, [slug, ready, stays]);

  // Before a stay is picked, each is tied to the place.
  useEffect(() => {
    if (!ready || !listed) return;
    map.current?.getSource("ties")?.setData({ type: "FeatureCollection", features: slug ? [] : stays.flatMap(({ at }) => (at ? [{ type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: [[lng, lat], at] } }] : [])) });
  }, [ready, listed, slug, stays, lng, lat]);
  // Nothing picked, no road left behind.
  useEffect(() => { if (ready && listed && !slug) for (const id of ["area", "way"]) map.current?.getSource(id)?.setData(shape(null)); }, [ready, listed, slug]);

  // A map that takes too long is said so. It still opens if it comes.
  useEffect(() => {
    if (ready || trouble) return;
    const late = setTimeout(() => setTrouble(navigator.onLine ? "slow" : "offline"), 25_000);
    return () => clearTimeout(late);
  }, [ready, trouble]);
  // Without a map the nearest stay is shown, with its drive.
  const nearest = stays[0]?.slug;
  useEffect(() => { if (trouble && nearest) setSlug((now) => now || nearest); }, [trouble, nearest]);
  useEffect(() => {
    if (trouble !== "offline" && trouble !== "slow") return;
    window.addEventListener("online", again);
    return () => window.removeEventListener("online", again);
  }, [trouble, again]);
  useEffect(() => {
    const on = map.current;
    if (!ready || !on) return;
    let last: ReturnType<typeof setTimeout> | undefined;
    const show = () => {
      clearTimeout(cap);
      on.off("idle", show);
      setStage("giving way");
      last = setTimeout(() => { setStage("open"); flag.current?.wave(2); }, still() ? 0 : 900);
    };
    const cap = setTimeout(show, 4000);
    on.once("idle", show);
    return () => { clearTimeout(cap); clearTimeout(last); on.off("idle", show); };
  }, [ready]);

  // The road to the venue, asked for once for each stay.
  const url = stay ? driveUrl(stay) : "";
  useEffect(() => {
    if (!slug || !url) return;
    const had = known.current.get(url);
    if (had) return setDrive({ slug, way: had });
    const stop = new AbortController(), late = setTimeout(() => stop.abort("late"), 12_000);
    fetch(url, { signal: stop.signal })
      .then((r) => { if (!r.ok) throw new Error(); return r.json(); })
      .then((found: Drive) => { known.current.set(url, found); setDrive({ slug, way: found }); })
      .catch(() => { if (!stop.signal.aborted || stop.signal.reason === "late") setDrive({ slug, way: null }); })
      .finally(() => clearTimeout(late));
    return () => { clearTimeout(late); stop.abort(); };
  }, [slug, url]);

  // Show the whole way, then drive it. The line under the map fills with the car.
  const spot = stay?.at, about = Boolean(stay?.approximate);
  useEffect(() => {
    const on = map.current;
    if (!ready || !on || !spot) return;
    const line: Spot[] = way?.way?.line ?? [];
    on.getSource("area").setData(shape(about ? { type: "Polygon", coordinates: [circle(spot, 0.5)] } : null));
    on.getSource("way").setData(road(line));
    const fill = (part: number) => strip.current?.style.setProperty("--go", String(part));
    fill(0);
    on.resize();
    on.fitBounds(boundsOf([[lng, lat], spot, ...line]), { padding: { top: 104, bottom: 92, left: 86, right: 86 }, maxZoom: 15.5, duration: still() ? 0 : 900 });
    if (line.length < 2) return;
    const minutes = way?.way?.minutes;
    const track = trackOf(line), element = Object.assign(document.createElement("div"), { className: css.car, innerHTML: CAR });
    // The part already driven lies over the map as one drawn line, uncovered as the car goes.
    const cover = document.createElementNS("http://www.w3.org/2000/svg", "svg"), driven = document.createElementNS("http://www.w3.org/2000/svg", "path");
    cover.setAttribute("class", css.trail);
    driven.setAttribute("pathLength", "1");
    cover.append(driven);
    const trail = (to: number) => { driven.style.strokeDashoffset = String(1 - to); };
    const lay = () => driven.setAttribute("d", `M${line.map((point) => { const { x, y } = on.project(point); return `${x.toFixed(1)} ${y.toFixed(1)}`; }).join("L")}`);
    let part = 0, facing = track.turn(0), here = track.at(0);
    // The browser alone moves the car, between pixels; the map is not drawn again for it.
    const put = () => { const { x, y } = on.project(here); element.style.transform = `translate3d(${x}px, ${y}px, 0) rotate(${facing}deg)`; };
    const drive = (to: number, passed: number) => {
      part = to;
      here = track.at(track.long * part);
      facing = ease(facing, track.turn(track.long * part), Math.min(1, passed / 110));
      put();
      fill(part);
      // Near the event the flag wakes; when the car is there it greets.
      if (part > 0.8) flag.current?.set(part === 1 ? "here" : "near", minutes);
    };
    if (still()) { drive(1, 1000); trail(1); } else { trail(0); put(); }
    const follow = () => { lay(); put(); };
    lay();
    on.getCanvas().after(cover);
    on.getCanvasContainer().append(element);
    on.on("move", follow);
    const lasts = Math.min(9000, Math.max(3600, 3000 + track.long * 450));
    let frame = 0, last = 0, gone = 0, drawn = 0;
    const step = (now: number) => {
      // A slow moment makes the car wait, never jump.
      const passed = last ? Math.min(60, now - last) : 0;
      last = now;
      if (!resting.current) gone += passed;
      const t = Math.min(1, gone / lasts);
      drive(t * t * (3 - 2 * t), passed);
      // The line behind it follows a few times a second: its end is under the car.
      if (t === 1 || now - drawn > TRAIL_MS) { drawn = now; trail(part); }
      if (t < 1) frame = requestAnimationFrame(step);
    };
    // It leaves when the map has settled, so the two never compete.
    let left = false;
    const leave = () => { if (left) return; left = true; clearTimeout(soon); frame = requestAnimationFrame(step); };
    const soon = still() ? undefined : setTimeout(leave, 2200);
    if (!still()) on.once("idle", leave);
    return () => { left = true; clearTimeout(soon); cancelAnimationFrame(frame); on.off("idle", leave); on.off("move", follow); element.remove(); cover.remove(); flag.current?.set(""); };
  }, [ready, spot, about, way, run, lng, lat]);

  const turn = (by: number) => pick(stays[(at + by + stays.length) % stays.length]);
  return createPortal(
    <div className={css.back} onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div ref={box} className={css.pop} data-foot={listed || undefined} data-one={stay ? "" : undefined} role="dialog" aria-modal="true" aria-label={`Map of stays near ${venue.name}`} tabIndex={-1}>
        <div className={css.map} data-map="" data-shown={stage !== "opening" || undefined}>
          <button type="button" className={css.leave} aria-label={listed ? (stay ? "All of them" : back) : undefined} title={listed ? (stay ? "All of them" : back) : undefined} onClick={listed && stay ? leaveOne : onClose}><ArrowLeft aria-hidden />{listed ? null : back}</button>
          <div ref={hold} />
          {trouble && !ready ? (
            <div className={css.sorry} role="status">
              <i aria-hidden><MapPinOff /></i>
              <b>{TROUBLE[trouble].title}</b><span>{TROUBLE[trouble].note}</span>
              {trouble === "cannot" ? null : <button type="button" onClick={() => { box.current?.focus({ preventScroll: true }); again(); }}><RotateCw aria-hidden />Try again</button>}
            </div>
          ) : stage !== "open" ? (
            <span className={css.opening} role="status">
              <span className="sr-only">Opening the map</span><i aria-hidden />
              <svg viewBox="0 0 88 88" aria-hidden><circle cx="44" cy="44" r="42" /><circle cx="44" cy="44" r="42" pathLength={100} /><ellipse cx="44" cy="61" rx="8" ry="3" /><ellipse cx="44" cy="61" rx="7" ry="2.5" /><g><path d="M44 60C37 51 31.5 45.5 31.5 38a12.5 12.5 0 0 1 25 0C56.5 45.5 51 51 44 60Z" /><circle cx="44" cy="38" r="4.8" /></g></svg>
            </span>
          ) : null}
          {stay && stays.length > 1 ? <div className={css.turn}><button type="button" aria-label="Stay before" onClick={() => turn(-1)}><ChevronLeft aria-hidden /></button><span>{at + 1} of {stays.length}</span><button type="button" aria-label="Next stay" onClick={() => turn(1)}><ChevronRight aria-hidden /></button></div> : null}
        </div>
        {stay ? (
          <div className={css.card} key={stay.slug}>
            <div className={css.who}>
              <span className={css.photo}>{stay.image ? <Image src={stay.image} alt="" fill sizes="80px" unoptimized={!stay.image.includes("res.cloudinary.com")} /> : <BedDouble aria-hidden />}</span>
              <p><b>{stay.title}</b><span><strong>{price(stay)}</strong> {each ?? `for ${nights.split(",")[0]}`}</span></p>
            </div>
            <div className={css.drive}>
              <p className="sr-only" aria-live="polite">{!way ? "Finding the road" : way.way ? `${stay.approximate ? "About " : ""}${way.way.km} km, about ${way.way.minutes} minutes by car to ${venue.name}` : `${distance(stay)} in a straight line`}</p>
              <div className={css.trip} aria-hidden>
                <b>{stay.approximate ? <small data-before>about</small> : null}{way?.way ? way.way.km : stay.km}<small>km</small></b>
                <div ref={strip} className={css.strip} data-wait={!way || undefined}><i /><span><em />{way && !way.way ? null : <s><Car /></s>}</span><i /></div>
                {way?.way ? <b>{way.way.minutes}<small>min</small></b> : null}
              </div>
              <div className={css.note}>
                <span data-quiet={!way || Boolean(way.way) || undefined}>{!way ? "Finding the road" : way.way ? driveNote : "In a straight line, the road was not found"}</span>
                {way?.way && ready ? <button type="button" aria-label="Drive again" onClick={() => setRun(run + 1)}><RotateCw aria-hidden /><span>Drive again</span></button> : null}
              </div>
            </div>
            {onDetails
              ? <div className={`${css.ways} ${wired}`}><button type="button" aria-haspopup="dialog" onClick={() => onDetails(stay)}><Eye aria-hidden />See details</button><Wire /><Link href={bookHref(stay)} className={lit}>{book}</Link></div>
              : <div className={css.ways} data-one><Link href={bookHref(stay)}>{book}</Link></div>}
          </div>
        ) : foot ? foot : trouble && !ready ? null : <p className={css.hint}><span className="sr-only">Touch a price to see the drive to {venue.name}</span><span aria-hidden><i><Tag /><Pointer /></i><s><Car /></s><i><FlagIcon /></i></span></p>}
      </div>
    </div>,
    document.body,
  );
}
