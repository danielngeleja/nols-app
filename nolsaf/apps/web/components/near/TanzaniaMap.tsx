"use client";

/**
 * The map beside the question. Pictures and not a live map: it opens at once on a
 * slow line and costs a phone nothing to keep on screen. It still flies, drags and
 * zooms: the picture there is moved and stretched, and a sharp one takes its place.
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent } from "react";
import { ArrowRight, Globe2, MapPin, Minus, Plus } from "lucide-react";
import { COUNTRY, TANZANIA, between, bunch, pictureOf, placeOn, pointAt, settled, shift, viewOf, zoomAround, type MapView, type Point, type Size, type Spot } from "@/lib/mapView";
import { SPOT_NAME, type NearPlace } from "@/lib/nearPlace";
import { KIND_ICONS, placeKey, type Town } from "./places";
import css from "./tanzania-map.module.css";

const TOKEN = process.env.NEXT_PUBLIC_MAPBOX_TOKEN ?? process.env.NEXT_PUBLIC_MAPBOX_ACCESS_TOKEN ?? "";
/** Names that would lie on a neighbour's go to another side of their dot. */
const SIDES: Record<string, string> = { Arusha: "left", Dodoma: "left", Morogoro: "below", Zanzibar: "up", "Dar es Salaam": "down" };
/** From here in, the towns give way to the places themselves. */
const NEAR = 7.4;
/** From here in, a touch means that very spot; before it, a touch means closer. */
const EXACT = 10.5;
const still = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

type Layer = { src: string; view: MapView; ready: boolean };
type Props = {
  towns: Town[]; /** The answer to a name, in place of the towns. */ found: NearPlace[] | null; /** The town that is open. */ here: string; lit: string; going: NearPlace | null;
  onTown: (name: string) => void; onPlace: (place: NearPlace) => void; onLight: (key: string) => void;
};

export default function TanzaniaMap({ towns, found, here, lit, going, onTown, onPlace, onLight }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<Size | null>(null);
  /** Where the map is going to stand. `now` is where it is this very moment. */
  const [view, setView] = useState<MapView | null>(null), now = useRef<MapView | null>(null);
  const [layers, setLayers] = useState<Layer[]>([]);
  const [spot, setSpot] = useState<Point | null>(null);
  const flight = useRef(0), rest = useRef(0), byHand = useRef<string | null>(null);

  useLayoutEffect(() => {
    const el = box.current; if (!el) return;
    const read = () => setSize((was) => { const width = el.clientWidth, height = el.clientHeight; return !width || !height || (was?.width === width && was.height === height) ? was : { width, height }; });
    read();
    let soon = 0;
    const watch = new ResizeObserver(() => { clearTimeout(soon); soon = window.setTimeout(read, 160); });
    watch.observe(el);
    return () => { clearTimeout(soon); watch.disconnect(); };
  }, []);

  const whole = useMemo(() => (size ? viewOf(COUNTRY, size, 10, 7) : null), [size]);

  /** Everything that is not Tanzania, drawn once over the whole country and moved with it. */
  const neighbours = useMemo(() => (whole && size ? `M-999 -999H${size.width + 999}V${size.height + 999}H-999Z M${TANZANIA.map((at) => { const { x, y } = placeOn(at, whole, size); return `${x.toFixed(1)} ${y.toFixed(1)}`; }).join("L")}Z` : ""), [size, whole]);
  const shaded = useRef(""); shaded.current = whole ? `${[...whole.at, whole.zoom].join()},` : "";

  /** Everything on the map put where it belongs in this look. */
  const paint = useCallback(() => {
    const el = box.current, look = now.current; if (!el || !look || !size) return;
    el.querySelectorAll<HTMLElement | SVGSVGElement>("[data-layer]").forEach((layer) => {
      const [lng, lat, zoom] = layer.dataset.layer!.split(",").map(Number), { x, y } = placeOn([lng, lat], look, size), scale = 2 ** (look.zoom - zoom);
      layer.style.transform = `translate(${x - size.width / 2}px, ${y - size.height / 2}px) scale(${scale})`;
      // The closer picture comes up as it grows to its size, and goes the same way.
      if (layer.dataset.layer === shaded.current) { layer.style.opacity = String(Math.min(1, Math.max(0, (NEAR - look.zoom) / 1.2))); return; }
      layer.style.opacity = layer.dataset.ready === undefined || scale > 48 ? "0" : String(Math.min(1, Math.max(0, (scale - 0.3) / 0.45)));
    });
    el.querySelectorAll<HTMLElement>("[data-at]").forEach((mark) => {
      const { x, y } = placeOn(mark.dataset.at!.split(",").map(Number) as Point, look, size);
      mark.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
    });
  }, [size]);
  useLayoutEffect(paint);

  /** Come to rest here: marks for this look, and a sharp picture of it. */
  const rests = useCallback((look: MapView) => {
    if (!size || !TOKEN) { setView(look); return; }
    const src = pictureOf(look, size, TOKEN, window.devicePixelRatio > 1, look.zoom < NEAR);
    setView(look);
    setLayers((was) => { const same = was.find((layer) => layer.src === src); return [...was.filter((layer) => layer !== same).slice(-3), same ?? { src, view: look, ready: false }]; });
  }, [size]);

  const stop = () => { cancelAnimationFrame(flight.current); clearTimeout(rest.current); };
  useEffect(() => stop, []);
  const fly = useCallback((to: MapView) => {
    stop();
    const goal = settled(to), from = now.current;
    rests(goal);
    if (!from || still()) { now.current = goal; paint(); return; }
    const long = Math.min(1250, 420 + Math.abs(goal.zoom - from.zoom) * 130), start = performance.now();
    const step = (at: number) => {
      const t = Math.min(1, Math.max(0, (at - start) / long)), part = t < 0.5 ? 4 * t ** 3 : 1 - (2 - 2 * t) ** 3 / 2;
      now.current = between(from, goal, part); paint();
      if (t < 1) flight.current = requestAnimationFrame(step);
    };
    flight.current = requestAnimationFrame(step);
  }, [paint, rests]);

  // Where the list asks the map to look. A town the visitor came to by hand is left as they hold it.
  const open = towns.find(({ name }) => name === here);
  const asked = going ? [going] : found ?? open?.places ?? null;
  const want = `${going ? "go" : found ? "found" : here}|${asked?.map(({ at }) => at.join()).join(";") ?? ""}`;
  const sized = useRef<Size | null>(null);
  useEffect(() => {
    if (!size || !whole) return;
    const fresh = sized.current !== size; sized.current = size;
    if (!fresh && !going && !found && byHand.current === here) return;
    byHand.current = null;
    const points = want.slice(want.indexOf("|") + 1).split(";").filter(Boolean).map((one) => one.split(",").map(Number) as Point);
    if (fresh) { stop(); now.current = null; setLayers([]); }
    setSpot(null);
    fly(points.length ? viewOf(points, size, Math.min(70, size.width / 6), points.length > 1 ? 13 : going ? 14 : 13) : whole);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `want` holds what is asked for
  }, [want, size, whole, fly]);

  /** The hand has let go. The list follows: the town in the middle opens, or the whole country again. */
  const letGo = useCallback((wait: number) => {
    clearTimeout(rest.current);
    rest.current = window.setTimeout(() => {
      if (!now.current || !size) return;
      const look = settled(now.current);
      now.current = look; rests(look);
      if (found || going) return;
      const middle = towns.map(({ name, at }) => { const { x, y } = placeOn(at, look, size); return { name, off: Math.hypot(x - size.width / 2, y - size.height / 2) }; }).sort((a, b) => a.off - b.off)[0];
      const name = look.zoom >= NEAR && middle && middle.off < Math.max(size.width, size.height) * 1.5 ? middle.name : "";
      byHand.current = name;
      if (name !== here) onTown(name);
    }, wait);
  }, [found, going, here, onTown, rests, size, towns]);

  const closer = useCallback((by: number, at?: Spot) => { if (now.current && size && whole && !going) { setSpot(null); fly(zoomAround(now.current, at ?? { x: size.width / 2, y: size.height / 2 }, by, size, whole.zoom)); letGo(1300); } }, [fly, going, letGo, size, whole]);

  // The wheel, which React would only let us listen to, not hold.
  useEffect(() => {
    const el = box.current; if (!el || !size || !whole || going) return;
    const turn = (e: WheelEvent) => {
      e.preventDefault(); if (!now.current) return;
      stop();
      const { left, top } = el.getBoundingClientRect(), by = -e.deltaY * (e.deltaMode ? 0.06 : e.ctrlKey ? 0.012 : 0.003);
      now.current = zoomAround(now.current, { x: e.clientX - left, y: e.clientY - top }, Math.max(-0.6, Math.min(0.6, by)), size, whole.zoom);
      paint(); letGo(220);
    };
    el.addEventListener("wheel", turn, { passive: false });
    return () => el.removeEventListener("wheel", turn);
  }, [going, letGo, paint, size, whole]);

  // One finger moves it, two bring it closer, a touch asks for that spot.
  const fingers = useRef(new Map<number, Spot>()), moved = useRef(0);
  const spotOf = (e: PointerEvent) => { const { left, top } = box.current!.getBoundingClientRect(); return { x: e.clientX - left, y: e.clientY - top }; };
  const down = (e: PointerEvent) => {
    if (going || e.button || (e.target as Element).closest("button")) return;
    box.current!.setPointerCapture(e.pointerId);
    if (!fingers.current.size) moved.current = 0;
    fingers.current.set(e.pointerId, spotOf(e)); stop();
  };
  const move = (e: PointerEvent) => {
    const before = fingers.current.get(e.pointerId); if (!before || !now.current || !size || !whole) return;
    const at = spotOf(e), other = [...fingers.current].find(([id]) => id !== e.pointerId)?.[1];
    moved.current += Math.hypot(at.x - before.x, at.y - before.y);
    if (moved.current < 5) return;
    fingers.current.set(e.pointerId, at);
    now.current = shift(now.current, (before.x - at.x) / (other ? 2 : 1), (before.y - at.y) / (other ? 2 : 1), size);
    if (other) {
      const apart = (one: Spot) => Math.max(12, Math.hypot(one.x - other.x, one.y - other.y));
      now.current = zoomAround(now.current, { x: (at.x + other.x) / 2, y: (at.y + other.y) / 2 }, Math.log2(apart(at) / apart(before)), size, whole.zoom);
    }
    paint();
  };
  const up = (e: PointerEvent) => {
    if (!fingers.current.delete(e.pointerId) || fingers.current.size || !now.current || !size) return;
    if (moved.current >= 5 || e.type === "pointercancel") return letGo(120);
    const at = spotOf(e);
    if (now.current.zoom < EXACT) closer(2.4, at); else setSpot(pointAt(at, now.current, size));
  };

  const ready = (src: string) => setLayers((was) => {
    const at = was.findIndex((layer) => layer.src === src);
    return at < 0 ? was : was.map((layer) => (layer.src === src ? { ...layer, ready: true } : layer));
  });
  // The one above is always the closer look, so it can come up over the wider.
  const stack = useMemo(() => [...layers].sort((a, b) => a.view.zoom - b.view.zoom), [layers]);
  const last = layers[layers.length - 1], flat = last?.ready && last.view.zoom < NEAR ? last : null;
  const places = going ? [going] : found ?? (view && view.zoom >= NEAR ? towns.flatMap((town) => town.places) : null);
  const marks = view && size && places ? bunch(places, view, size, 25) : [];
  const isLit = (name: string, all: NearPlace[]) => lit === name || all.some((place) => placeKey(place) === lit);
  const light = (key: string) => ({ onMouseEnter: () => onLight(key), onMouseLeave: () => onLight(""), onFocus: () => onLight(key), onBlur: () => onLight("") });

  return (
    <div className={css.map} ref={box} data-map="" data-going={going ? "" : undefined} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
      {/* eslint-disable @next/next/no-img-element -- the exact picture the map service draws */}
      {stack.map((layer) => (
        <div key={layer.src} className={css.layer} data-layer={[...layer.view.at, layer.view.zoom].join()} data-ready={layer.ready ? "" : undefined}>
          <img src={layer.src} alt="" draggable={false} onLoad={() => ready(layer.src)} />
        </div>
      ))}
      {size && neighbours ? <svg className={css.shade} data-layer={shaded.current} viewBox={`0 0 ${size.width} ${size.height}`} aria-hidden><path d={neighbours} fillRule="evenodd" /></svg> : null}
      {/* The map maker's name, clear of the shade that lies over it. */}
      {flat ? <img src={flat.src} alt="" className={css.maker} /> : null}
      {/* eslint-enable @next/next/no-img-element */}

      {view && size ? (
        <div className={css.marks}>
          {places ? marks.map(({ at, all }) => {
            const one = all[0], keys = all.map(placeKey), on = Boolean(going) || keys.includes(lit), Icon = KIND_ICONS[one.kind];
            const name = all.length > 1 ? all[keys.indexOf(lit)]?.name : one.name, side = placeOn(at, view, size).x > size.width * 0.6 ? "left" : undefined;
            return all.length > 1 ? (
              <button key={keys.join()} type="button" className={`${css.town} ${css.bunch}`} data-at={at.join()} data-on={on || undefined} data-side={side} aria-label={`${all.length} places here. Look closer`}
                onClick={() => { fly(viewOf(all.map((place) => place.at), size, Math.min(90, size.width / 5), 15.5)); letGo(1300); }}><i aria-hidden data-thread-end={on ? "" : undefined}>{all.length}</i>{name ? <b aria-hidden>{name}</b> : null}</button>
            ) : (
              <button key={keys[0]} type="button" className={css.spot} data-at={at.join()} data-on={on || undefined} data-side={side} disabled={Boolean(going)} aria-label={one.name} onClick={() => onPlace(one)} {...light(keys[0])}>
                <i aria-hidden data-thread-end={on ? "" : undefined}><Icon /></i>{on ? <b aria-hidden>{one.name}</b> : null}
              </button>
            );
          }) : towns.map(({ name, at, places: all }) => (
            <button key={name} type="button" className={css.town} data-at={at.join()} data-on={isLit(name, all) || undefined} data-side={SIDES[name]} aria-label={`${name}, ${all.length} ${all.length === 1 ? "place" : "places"}`} onClick={() => onTown(name)} {...light(name)}>
              <i aria-hidden data-thread-end={isLit(name, all) ? "" : undefined}>{all.length}</i><b aria-hidden>{name}</b>
            </button>
          ))}
          {spot && !going ? <button type="button" className={css.exact} data-at={spot.join()} onClick={() => onPlace({ name: SPOT_NAME, area: "", kind: "place", at: spot })}><i aria-hidden><MapPin /></i><b>Look around here<ArrowRight aria-hidden /></b></button> : null}
        </div>
      ) : null}
      {going ? null : (
        <>
          {whole && view && (view.zoom > whole.zoom + 0.3 || found) ? <button type="button" className={css.whole} onClick={() => { onTown(""); setSpot(null); fly(whole); }}><Globe2 aria-hidden />All Tanzania</button> : null}
          <div className={css.zoom}>
            <button type="button" aria-label="Closer" onClick={() => closer(1.6)}><Plus aria-hidden /></button>
            <button type="button" aria-label="Further" disabled={!whole || !view || view.zoom <= whole.zoom + 0.05} onClick={() => closer(-1.6)}><Minus aria-hidden /></button>
          </div>
        </>
      )}
    </div>
  );
}
