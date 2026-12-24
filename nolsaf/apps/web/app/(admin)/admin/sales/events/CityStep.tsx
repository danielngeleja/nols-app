"use client";

import { useEffect, useMemo, useState } from "react";
import { Car, Loader2, MapPin, Plus, Search, Trash2 } from "lucide-react";
import CityInput from "@/components/sales/CityInput";
import { dialogField, dialogLabel, dialogSecondary } from "@/components/sales/SalesDialog";
import apiClient from "@/lib/apiClient";
import { shortDay, type KeyDay } from "@/lib/eventStays";
import { isoCountries } from "@/lib/isoCountries";
import { eachDay, MAX_KEY_DAYS, MAX_PLACES, newPlace, ROAD_WITHIN_M, type Form, type PlaceForm, type Point, type Road } from "./model";
import css from "./events-admin.module.css";

type Found = Point & { name: string; address: string; wide: boolean };
/** What the map calls a town, a district or a whole region: never exact enough for directions. */
const WIDE = ["country", "region", "postcode", "district", "place", "locality", "neighborhood"];

/** Search one country for a place. An empty list means nothing matched. */
export async function findPlaces(query: string, country: string, limit = 5, near: Point | null = null): Promise<Found[]> {
  const { data } = await apiClient.post("/api/geocoding/forward", { query: query.slice(0, 200), country, limit, ...(near ? { proximity: { lng: near.longitude, lat: near.latitude } } : {}) });
  return (data.features ?? []).filter((f: any) => Array.isArray(f.coordinates)).map((f: any) => ({ longitude: Number(f.coordinates[0]), latitude: Number(f.coordinates[1]), name: f.text, address: f.placeName, wide: WIDE.includes(String(f.id ?? "").split(".")[0]) }));
}

/** "-3.3349, 37.3404" as Google Maps copies it. */
function readPoint(value: string): Point | null {
  const match = /^\s*(-?\d{1,2}\.\d+)\s*[,\s]\s*(-?\d{1,3}\.\d+)\s*$/.exec(value);
  return match ? { latitude: Number(match[1]), longitude: Number(match[2]) } : null;
}

const WEEK = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const weekSlot = (day: string) => (new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7;

/** Say what happens, then tap the days it happens on. */
function KeyDays({ days, all, onChange }: { days: KeyDay[]; all: string[]; onChange: (days: KeyDay[]) => void }) {
  const [label, setLabel] = useState(days[0]?.label ?? "");
  const named = label.trim().length >= 2;
  const tap = (on: string) => {
    const now = days.find((d) => d.on === on);
    if (!now && (!named || days.length >= MAX_KEY_DAYS)) return;
    const rest = days.filter((d) => d.on !== on);
    onChange(now && (!named || now.label === label.trim()) ? rest : [...rest, { on, label: label.trim() }].sort((a, b) => a.on.localeCompare(b.on)));
  };
  const groups = [...new Set(days.map((d) => d.label))];
  return (
    <div>
      <label className={dialogLabel}>What happens in this city<input value={label} maxLength={40} placeholder="Group match" onChange={(e) => setLabel(e.target.value)} className={`${dialogField} h-10`} /></label>
      <p className="m-0 mt-2 text-xs text-neutral-600">{named ? "Now tap its days." : "Name it, then tap its days."} With none tapped, every event day counts.</p>
      <div className={css.week}>
        {WEEK.map((d) => <span key={d}>{d}</span>)}
        {all.map((day, i) => {
          const key = days.find((d) => d.on === day);
          return <button key={day} type="button" aria-pressed={Boolean(key)} aria-label={`${shortDay(day)}${key ? `, ${key.label}` : ""}`} title={key?.label} disabled={!key && !named} onClick={() => tap(day)} style={i === 0 ? { gridColumnStart: weekSlot(day) + 1 } : undefined}>{Number(day.slice(8))}{i === 0 || day.endsWith("-01") ? <small>{shortDay(day).split(" ")[1]}</small> : null}</button>;
        })}
      </div>
      {groups.length ? <ul className={css.groups}>{groups.map((g) => <li key={g}><button type="button" onClick={() => setLabel(g)}><b>{g}</b><span>{days.filter((d) => d.label === g).map((d) => shortDay(d.on)).join(", ")}</span></button></li>)}</ul> : null}
    </div>
  );
}

/** The cities of an event. The first is where the guest page opens. */
export default function CityStep({ form, place, openCountries, onEdit, onPlaces, onActive, road }: { form: Form; place: PlaceForm; openCountries: string[]; onEdit: (id: string, change: Partial<PlaceForm>) => void; onPlaces: (places: PlaceForm[]) => void; onActive: (id: string) => void; road: Road | undefined }) {
  const countries = useMemo(() => isoCountries(), []);
  const country = countries.find((c) => c.code === place.country)?.name ?? place.country;
  const sells = openCountries.includes(place.country);
  const [found, setFound] = useState<Found[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [note, setNote] = useState("");
  useEffect(() => { setFound(null); setNote(""); }, [place.id]);
  const edit = (change: Partial<PlaceForm>) => onEdit(place.id, change);

  const search = async () => {
    const typed = readPoint(place.venue);
    if (typed) { edit({ point: typed, venue: "" }); setNote("Pin placed. Now write the venue's name."); return; }
    setSearching(true); setNote("");
    try {
      const hits = await findPlaces([place.venue, place.region].filter(Boolean).join(", "), place.country, 5, place.point);
      setFound(hits);
      if (!hits.length) setNote("Not found. Click the venue on the map instead.");
    } catch { setNote("Search did not answer. Click the venue on the map instead."); }
    finally { setSearching(false); }
  };
  const all = form.known ? eachDay(form.startsOn, form.endsOn) : [];
  const input = `${dialogField} h-10`;

  return (
    <>
      <ol className={css.cityTabs}>
        {form.places.map((p) => {
          const open = openCountries.includes(p.country);
          return <li key={p.id} className={!open ? "" : p.point && p.venue.trim() ? css.good : css.noPin}><button type="button" aria-pressed={p.id === place.id} onClick={() => onActive(p.id)}>{p.region || "New city"}</button></li>;
        })}
        {form.places.length < MAX_PLACES ? <li><button type="button" className={css.add} onClick={() => { const next = newPlace({ country: place.country }); onPlaces([...form.places, next]); onActive(next.id); }}><Plus className="h-3.5 w-3.5" />Add city</button></li> : null}
      </ol>
      <div className="grid gap-3.5">
        <div className="grid grid-cols-2 gap-3">
          <label className={dialogLabel}>Country<select value={place.country} onChange={(e) => edit({ country: e.target.value, point: null })} className={input}>{countries.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}</select></label>
          <label className={dialogLabel}>City<CityInput country={place.country} value={place.region} onChange={(region) => edit({ region })} className={input} /></label>
        </div>
        <div>
          <label className={dialogLabel} htmlFor="venue">Stadium or start place</label>
          <div className="mt-1.5 flex gap-2">
            <input id="venue" value={place.venue} maxLength={160} onChange={(e) => { edit({ venue: e.target.value }); setFound(null); }} onKeyDown={(e) => { if (e.key === "Enter" && place.venue.trim()) { e.preventDefault(); void search(); } }} className={`${input} !mt-0 min-w-0 flex-1`} />
            <button type="button" disabled={searching || place.venue.trim().length < 3} onClick={() => void search()} className={`${dialogSecondary} !h-10`}>{searching ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Search className="h-3.5 w-3.5" />}Find</button>
          </div>
          {found?.length ? <ul className={css.found}>{found.map((f) => <li key={`${f.latitude}${f.longitude}`}><button type="button" onClick={() => { edit({ point: { latitude: f.latitude, longitude: f.longitude } }); setFound(null); setNote(f.wide ? "This is the whole area, not the venue. Click the gate or start line on the map." : "Pin placed. Drag it to the gate or start line."); }}><MapPin aria-hidden /><b>{f.name}{f.wide ? <em>Whole area</em> : null}</b><small>{f.address}</small></button></li>)}</ul> : null}
          <p aria-live="polite" className="m-0 mt-1.5 text-xs text-neutral-600">{note || (place.point ? "Drag the pin to the gate or start line." : sells ? "Find it, or click it on the map." : "")}</p>
          {place.point && road !== null ? (
            <div className={css.road} data-state={!road ? "wait" : road.metres > ROAD_WITHIN_M ? "far" : "good"} aria-live="polite">
              {!road ? <Loader2 className="animate-spin" aria-hidden /> : <Car aria-hidden />}
              <p>{!road ? "Checking the road" : <><b>{road.metres < 5 ? "On the road" : `${road.metres} m from a road`}</b><span>{road.metres > ROAD_WITHIN_M ? `Directions need ${ROAD_WITHIN_M} m or less` : "Directions will end here"}</span></>}</p>
              {road && road.metres > ROAD_WITHIN_M ? <button type="button" onClick={() => { edit({ point: { latitude: road.at[1], longitude: road.at[0] } }); setNote("Pin moved to the road. Drag it to the gate guests use."); }}>Move to road</button> : null}
            </div>
          ) : place.point && sells ? <p className="m-0 mt-2 text-xs text-amber-800">The road could not be checked. Look closely that the pin is at the gate.</p> : null}
        </div>
        {sells ? null : <p className="m-0 rounded-md bg-amber-50 px-3 py-2 text-xs leading-5 text-amber-900">NoLSAF does not book stays in {country} yet. The page names this city but offers no rooms there.</p>}
        {all.length > 1 ? <KeyDays key={place.id} days={place.days} all={all} onChange={(days) => edit({ days })} /> : null}
        {form.places.length > 1 ? <button type="button" onClick={() => { const rest = form.places.filter((p) => p.id !== place.id); onPlaces(rest); onActive(rest[0].id); }} className="inline-flex w-fit cursor-pointer items-center gap-1.5 border-0 bg-transparent p-0 text-xs font-semibold text-rose-700 [font-family:inherit] hover:underline"><Trash2 className="h-3.5 w-3.5" />Remove {place.region || "this city"}</button> : null}
      </div>
    </>
  );
}
