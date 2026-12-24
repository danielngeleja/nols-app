"use client";

import { useEffect, useRef, useState } from "react";
import "mapbox-gl/dist/mapbox-gl.css";
import { ROAD_WITHIN_M, type Point, type Road, type Stay } from "./model";
import css from "./events-admin.module.css";

export type MapPlace = { id: string; name: string; point: Point | null; open: boolean };
type Props = { places: MapPlace[]; active: string; radiusKm: number; stays: Stay[]; closeUp: boolean; road: Road; look: (Point & { id: string }) | null; onPick?: (point: Point) => void; onActive: (id: string) => void };

const EAST_AFRICA: [[number, number], [number, number]] = [[28.5, -11.8], [42, 4.8]];

/** The distance as a ring on the ground. */
function ring({ latitude, longitude }: Point, km: number): Array<[number, number]> {
  const lat = km / 111.2, lng = lat / Math.max(0.2, Math.cos((latitude * Math.PI) / 180));
  return Array.from({ length: 73 }, (_, i) => { const turn = (i / 72) * 2 * Math.PI; return [longitude + lng * Math.cos(turn), latitude + lat * Math.sin(turn)]; });
}
const shape = (geometry: object | null) => ({ type: "FeatureCollection", features: geometry ? [{ type: "Feature", properties: {}, geometry }] : [] });

/**
 * Every city of the event on one map. The chosen one shows its pin, how far
 * guests may sleep from it, and the stays that are really there.
 */
export default function StudioMap({ places, active, radiusKm, stays, closeUp, road, look, onPick, onActive }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<any>(null);
  const gl = useRef<any>(null);
  const pins = useRef<any[]>([]);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const act = useRef({ onPick, onActive });
  useEffect(() => { act.current = { onPick, onActive }; });
  const here = places.find((p) => p.id === active);
  const point = here?.point ?? null;

  useEffect(() => {
    let gone = false;
    void (async () => {
      try {
        let token = process.env.NEXT_PUBLIC_MAPBOX_TOKEN || process.env.NEXT_PUBLIC_MAPBOX_ACCESS_TOKEN || "";
        if (!token) token = String((await fetch("/config/map-token", { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).catch(() => null))?.token || "");
        if (!token) throw new Error("no token");
        const loaded: any = await import("mapbox-gl");
        if (gone || !box.current) return;
        gl.current = loaded.default ?? loaded;
        gl.current.accessToken = token;
        const made = new gl.current.Map({ container: box.current, style: "mapbox://styles/mapbox/light-v11", bounds: EAST_AFRICA, fitBoundsOptions: { padding: 30 }, attributionControl: false });
        made.addControl(new gl.current.AttributionControl({ compact: true }));
        made.addControl(new gl.current.NavigationControl({ showCompass: false }), "top-right");
        made.dragRotate.disable();
        made.touchZoomRotate.disableRotation();
        made.on("load", () => {
          if (gone) return;
          // Seen from above when close, so the gate or the start line can be pointed at.
          made.addSource("above", { type: "raster", url: "mapbox://mapbox.satellite", tileSize: 256 });
          made.addLayer({ id: "above", type: "raster", source: "above", layout: { visibility: "none" } }, made.getStyle().layers.find((l: any) => l.type === "symbol")?.id);
          made.addSource("gap", { type: "geojson", data: shape(null) });
          made.addSource("reach", { type: "geojson", data: shape(null) });
          made.addLayer({ id: "reach-fill", type: "fill", source: "reach", paint: { "fill-color": "#02665e", "fill-opacity": 0.07 } });
          made.addLayer({ id: "reach-line", type: "line", source: "reach", paint: { "line-color": "#02665e", "line-width": 1.5, "line-dasharray": [3, 2] } });
          made.addLayer({ id: "gap", type: "line", source: "gap", layout: { "line-cap": "round" }, paint: { "line-color": "#fff", "line-width": 3, "line-dasharray": [0.4, 2] } });
          made.addSource("stays", { type: "geojson", data: shape(null) });
          made.addLayer({ id: "stays", type: "circle", source: "stays", paint: { "circle-radius": ["case", ["==", ["get", "choice"], "FEATURED"], 8, 6], "circle-color": ["case", ["==", ["get", "choice"], "HIDDEN"], "#a3a3a3", "#02665e"], "circle-stroke-color": "#fff", "circle-stroke-width": 2 } });
          const tip = new gl.current.Popup({ closeButton: false, closeOnClick: false, offset: 10 });
          made.on("mousemove", "stays", (e: any) => { const f = e.features?.[0]; if (f) tip.setLngLat(f.geometry.coordinates).setText(f.properties.label).addTo(made); });
          made.on("mouseleave", "stays", () => tip.remove());
          setReady(true);
        });
        made.on("click", (e: any) => act.current.onPick?.({ latitude: Number(e.lngLat.lat.toFixed(6)), longitude: Number(e.lngLat.lng.toFixed(6)) }));
        map.current = made;
      } catch { if (!gone) setFailed(true); }
    })();
    const watch = new ResizeObserver(() => map.current?.resize());
    if (box.current) watch.observe(box.current);
    return () => { gone = true; watch.disconnect(); map.current?.remove(); map.current = null; };
  }, []);

  useEffect(() => {
    if (!ready) return;
    pins.current.forEach((pin) => pin.remove());
    pins.current = places.filter((p) => p.point).map((p) => {
      const on = p.id === active, element = document.createElement("button");
      element.type = "button";
      element.className = `${css.pin} ${on ? css.pinOn : ""} ${p.open ? "" : css.pinClosed}`;
      element.setAttribute("aria-label", p.name || "City");
      const name = document.createElement("span");
      name.textContent = p.name;
      element.append(name);
      element.addEventListener("click", (e) => { e.stopPropagation(); act.current.onActive(p.id); });
      const pin = new gl.current.Marker({ element, draggable: on && Boolean(act.current.onPick) }).setLngLat([p.point!.longitude, p.point!.latitude]).addTo(map.current);
      pin.on("dragend", () => { const at = pin.getLngLat(); act.current.onPick?.({ latitude: Number(at.lat.toFixed(6)), longitude: Number(at.lng.toFixed(6)) }); });
      return pin;
    });
  }, [ready, places, active]);

  useEffect(() => {
    if (!ready) return;
    map.current.getSource("reach").setData(shape(point && here?.open ? { type: "Polygon", coordinates: [ring(point, closeUp ? ROAD_WITHIN_M / 1000 : radiusKm)] } : null));
    map.current.setLayoutProperty("above", "visibility", closeUp ? "visible" : "none");
    map.current.setPaintProperty("reach-line", "line-color", closeUp ? "#fff" : "#02665e");
  }, [ready, point, radiusKm, here?.open, closeUp]);

  // From the pin to where a car can stop.
  useEffect(() => {
    if (!ready) return;
    map.current.getSource("gap").setData(shape(closeUp && point && road ? { type: "LineString", coordinates: [[point.longitude, point.latitude], road.at] } : null));
  }, [ready, closeUp, point, road]);

  useEffect(() => {
    if (!ready) return;
    map.current.getSource("stays").setData({ type: "FeatureCollection", features: stays.map((s) => ({ type: "Feature", properties: { choice: s.choice, label: `${s.title}, ${s.approximate ? "about " : ""}${s.km} km` }, geometry: { type: "Point", coordinates: [s.at.longitude, s.at.latitude] } })) });
  }, [ready, stays]);

  // Go to the pin, else to the city it belongs in, else show the region.
  const lat = point?.latitude, lng = point?.longitude;
  const seek = !point && look && look.id === active ? look : null;
  useEffect(() => {
    if (!ready) return;
    if (lat != null && lng != null) {
      const edge = ring({ latitude: lat, longitude: lng }, closeUp ? 0.16 : radiusKm);
      map.current.fitBounds([[edge[36][0], edge[54][1]], [edge[0][0], edge[18][1]]], { padding: 46, duration: 900, maxZoom: closeUp ? 17.5 : 14 });
    } else if (seek) map.current.flyTo({ center: [seek.longitude, seek.latitude], zoom: 11.5, duration: 1100 });
    else map.current.fitBounds(EAST_AFRICA, { padding: 30, duration: 700 });
  }, [ready, lat, lng, radiusKm, closeUp, seek]);

  return (
    <div className={css.mapBox}>
      <div ref={box} className={css.map} />
      {failed ? <p className={css.mapNote}>The map did not load. Search for the venue, or paste its two numbers.</p> : null}
      {ready && !point && here && onPick ? <p className={css.mapNote}>{here.name ? `Click the venue in ${here.name}` : "Choose the city, then click the venue"}</p> : null}
    </div>
  );
}
