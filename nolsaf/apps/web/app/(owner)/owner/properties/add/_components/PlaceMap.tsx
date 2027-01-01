"use client";

/* The map inside the place popup: the home, the place, and a line between them. */

import { useEffect, useRef, useState } from "react";
import { Loader2, Search } from "lucide-react";
import { straightLineKm } from "@/lib/nearbyPlaceDistance";
import css from "./PlaceMap.module.css";

type Point = { lat: number; lng: number };
export type MapSpot = Point & { name?: string };
type Found = Point & { name: string; km: number; place: boolean };

/** Nearby means nearby: nothing further from the home can be seen, found or chosen. */
export const REACH_KM = 25;

/** West, south, east, north of the square that holds the circle */
function boundsAround(home: Point, km = REACH_KM): [number, number, number, number] {
  const dLat = km / 111.195, dLng = km / (111.195 * Math.cos((home.lat * Math.PI) / 180));
  return [home.lng - dLng, home.lat - dLat, home.lng + dLng, home.lat + dLat];
}
/** Everything outside the circle, to be shaded */
function outside(home: Point) {
  const [west, south, east, north] = boundsAround(home), [w, s, e, n] = boundsAround(home, 200);
  const ring = Array.from({ length: 97 }, (_, i) => { const a = (i / 96) * 2 * Math.PI; return [home.lng + ((east - west) / 2) * Math.cos(a), home.lat + ((north - south) / 2) * Math.sin(a)]; });
  return { type: "Feature", properties: {}, geometry: { type: "Polygon", coordinates: [[[w, s], [e, s], [e, n], [w, n], [w, s]], ring.reverse()] } };
}

const HOME = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 11.5 12 4l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/></svg>';

async function mapToken(): Promise<string> {
  const built = process.env.NEXT_PUBLIC_MAPBOX_TOKEN || process.env.NEXT_PUBLIC_MAPBOX_ACCESS_TOKEN;
  if (built) return built;
  const response = await fetch("/config/map-token", { cache: "no-store" });
  return response.ok ? String((await response.json())?.token || "") : "";
}

export default function PlaceMap({ home, spot, type, onPick, onMissing }: { home: Point; spot: Point | null; type: string; onPick: (spot: MapSpot) => void; onMissing: () => void }) {
  const box = useRef<HTMLDivElement>(null), map = useRef<any>(null), gl = useRef<any>(null), pin = useRef<any>(null), key = useRef("");
  const pickRef = useRef(onPick), spotRef = useRef(spot);
  const [state, setState] = useState<"loading" | "ready" | "missing">("loading");
  const [text, setText] = useState(""), [note, setNote] = useState(""), [found, setFound] = useState<Found[] | null>(null), [finding, setFinding] = useState(false);
  useEffect(() => { pickRef.current = onPick; });

  useEffect(() => {
    let gone = false;
    const slow = setTimeout(() => { if (!gone) setState((now) => (now === "ready" ? now : "missing")); }, 15000);
    (async () => {
      const token = await mapToken();
      if (!token) throw new Error("no map token");
      const [loaded]: any[] = await Promise.all([import("mapbox-gl"), import("mapbox-gl/dist/mapbox-gl.css")]);
      if (gone || !box.current) return;
      const mapbox = loaded.default ?? loaded;
      mapbox.accessToken = token;
      key.current = token;
      gl.current = mapbox;
      const at = spotRef.current;
      const view = map.current = new mapbox.Map({ container: box.current, style: "mapbox://styles/mapbox/streets-v12", center: [home.lng, home.lat], zoom: 14, projection: "mercator", maxBounds: boundsAround(home, REACH_KM + 2), dragRotate: false, pitchWithRotate: false, touchPitch: false });
      view.touchZoomRotate.disableRotation();
      view.addControl(new mapbox.NavigationControl({ showCompass: false }), "bottom-right");
      view.getCanvas().style.cursor = "crosshair";
      if (at) view.fitBounds([[Math.min(home.lng, at.lng), Math.min(home.lat, at.lat)], [Math.max(home.lng, at.lng), Math.max(home.lat, at.lat)]], { padding: { top: 96, right: 56, bottom: 40, left: 40 }, maxZoom: 15, animate: false });
      const mark = document.createElement("div");
      mark.className = css.home;
      mark.innerHTML = HOME;
      mark.title = "The home";
      new mapbox.Marker({ element: mark }).setLngLat([home.lng, home.lat]).addTo(view);
      view.on("load", () => {
        if (gone) return;
        clearTimeout(slow);
        view.addSource("outside", { type: "geojson", data: outside(home) });
        view.addLayer({ id: "outside", type: "fill", source: "outside", paint: { "fill-color": "#063f3a", "fill-opacity": 0.35 } });
        view.addSource("way", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
        view.addLayer({ id: "way", type: "line", source: "way", paint: { "line-color": "#02665e", "line-width": 2.5, "line-dasharray": [2, 1.5] } });
        setState("ready");
      });
      view.on("click", (event: any) => {
        // A place already named on the map brings its name and its exact spot along.
        const { x, y } = event.point;
        const wanted = type === "Main road" ? ["road"] : ["poi_label", "airport_label", "transit_stop_label"];
        const hit = view.queryRenderedFeatures([[x - 14, y - 14], [x + 14, y + 14]]).find((f: any) => wanted.includes(f.sourceLayer) && (f.properties?.name_en || f.properties?.name));
        const exact = hit?.geometry?.type === "Point" ? hit.geometry.coordinates : [event.lngLat.lng, event.lngLat.lat];
        setFound(null);
        if (straightLineKm(home, { lat: exact[1], lng: exact[0] }) > REACH_KM) return setNote(`That is more than ${REACH_KM} km from the home.`);
        setNote("");
        pickRef.current({ lat: Number(exact[1].toFixed(6)), lng: Number(exact[0].toFixed(6)), name: hit?.properties.name_en || hit?.properties.name || undefined });
        // Keep the pin out from under the search box
        if (y < 96) view.panBy([0, y - 96], { duration: 300 });
      });
    })().catch(() => { if (!gone) setState("missing"); });
    return () => { gone = true; clearTimeout(slow); pin.current = null; map.current?.remove(); map.current = null; };
    // The map is made once for each popup; the home cannot move while it is open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The chosen spot and its line home
  useEffect(() => {
    const view = map.current;
    if (state !== "ready" || !view) return;
    if (spot) {
      if (!pin.current) {
        const mark = document.createElement("div");
        mark.className = css.place;
        pin.current = new gl.current.Marker({ element: mark, anchor: "bottom" }).setLngLat([spot.lng, spot.lat]).addTo(view);
      } else pin.current.setLngLat([spot.lng, spot.lat]);
    } else { pin.current?.remove(); pin.current = null; }
    view.getSource("way")?.setData({ type: "FeatureCollection", features: spot ? [{ type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: [[home.lng, home.lat], [spot.lng, spot.lat]] } }] : [] });
  }, [state, spot, home.lat, home.lng]);

  const go = (to: Found) => {
    setFound(null);
    setText(to.name);
    map.current?.easeTo({ center: [to.lng, to.lat], zoom: 15.5, duration: 700 });
    // A place is chosen; an area or a street only brings the map there.
    if (to.place) pickRef.current({ lat: to.lat, lng: to.lng, name: to.name });
  };
  const find = async () => {
    const words = text.trim();
    if (words.length < 2 || finding) return;
    setFinding(true);
    setNote("");
    setFound(null);
    try {
      const ask = new URLSearchParams({ q: words.slice(0, 120), country: "tz", language: "en", limit: "6", proximity: `${home.lng.toFixed(2)},${home.lat.toFixed(2)}`, bbox: boundsAround(home).map((n) => n.toFixed(4)).join(","), access_token: key.current });
      const response = await fetch(`https://api.mapbox.com/search/searchbox/v1/forward?${ask}`);
      if (!response.ok) throw new Error("search failed");
      const items: Found[] = ((await response.json())?.features ?? []).flatMap((f: any) => {
        const [lng, lat] = f?.geometry?.coordinates ?? [], name = String(f?.properties?.name || "");
        if (!name || typeof lat !== "number" || typeof lng !== "number") return [];
        const km = straightLineKm(home, { lat, lng });
        return km > REACH_KM ? [] : [{ name, lat, lng, km, place: f.properties.feature_type === "poi" }];
      }).slice(0, 4);
      if (items.length === 1) go(items[0]);
      else if (items.length) setFound(items);
      else setNote(`Not found within ${REACH_KM} km. Move the map instead.`);
    } catch { setNote("Search did not work. Move the map instead."); }
    setFinding(false);
  };

  if (state === "missing") return <div className={css.missing}><p>The map did not load.</p><button type="button" className="ap-btn" onClick={onMissing}>Type it instead</button></div>;
  return (
    <div className={css.frame}>
      <div ref={box} className={css.map} role="application" aria-label="Map. Tap the place to choose it." />
      {state === "loading" ? <div className={css.loading}><Loader2 className="animate-spin" aria-hidden />Loading the map</div> : (
        <div className={css.search}>
          <Search aria-hidden />
          <input data-field-focus="" type="text" enterKeyHint="search" aria-label={`Find a place or a street within ${REACH_KM} km`} placeholder={`Find a place within ${REACH_KM} km`} value={text} onChange={(e) => { setText(e.target.value); setNote(""); setFound(null); }} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void find(); } }} />
          {text.trim().length > 1 ? <button type="button" disabled={finding} onClick={() => void find()}>{finding ? "Looking" : "Go"}</button> : null}
          {note ? <p role="status">{note}</p> : null}
          {found ? (
            <ul aria-label="Places found">
              {found.map((item) => <li key={`${item.lat},${item.lng}`}><button type="button" onClick={() => go(item)}><span>{item.name}</span><b>{item.km} km</b></button></li>)}
            </ul>
          ) : null}
        </div>
      )}
    </div>
  );
}
