"use client";

import { useEffect, useState, type ComponentType } from "react";
import { straightLineKm } from "@/lib/nearbyPlaceDistance";
import {
  AlertCircle, Bike, Building2, Bus, Car, Check, ChevronDown, Footprints, Fuel, Home, Hospital, Landmark, List as ListIcon, MapPin, Pencil, Pill, Plane, Route, Shield,
  Stethoscope, Store, Train, Trash2,
} from "lucide-react";
import Popup from "@/components/ui/Popup";
import PlaceMap, { REACH_KM, type MapSpot } from "./PlaceMap";
import css from "./ServicesStep.module.css";

/* The shape saved in services.nearbyFacilities. Kept identical to the page's NearbyFacility. */
export type PlaceType =
  | "Hospital"
  | "Pharmacy"
  | "Polyclinic"
  | "Clinic"
  | "Police station"
  | "Airport"
  | "Bus station"
  | "Train station"
  | "Petrol station"
  | "Conference center"
  | "Stadium"
  | "Shopping mall"
  | "Main road";
export type ReachMode = "Walking" | "Boda" | "Public Transport" | "Car/Taxi";
export type NearbyPlace = {
  id: string;
  type: PlaceType;
  name: string;
  ownership: "Public/Government" | "Private" | "";
  distanceKm: number | "";
  reachableBy: ReachMode[];
  url?: string;
  pointCode?: string;
  /** Where it stands, when it was chosen on the map */
  lat?: number;
  lng?: number;
  distanceKind?: "straight_line";
};

type PickupPoint = { id: string; label: string; city: string; lat: number; lng: number; category: string };
const CATALOG_CATEGORIES: Partial<Record<PlaceType, string>> = {
  Airport: "airport", "Bus station": "bus_terminal", "Train station": "train_station",
};
const isCatalogType = (type: PlaceType) => Boolean(CATALOG_CATEGORIES[type]);

type Icon = ComponentType<{ className?: string }>;

const GROUPS: { label: string; types: PlaceType[] }[] = [
  { label: "Medical", types: ["Hospital", "Pharmacy", "Polyclinic", "Clinic"] },
  { label: "Transport", types: ["Airport", "Bus station", "Train station", "Petrol station", "Main road"] },
  { label: "Around", types: ["Police station", "Conference center", "Stadium", "Shopping mall"] },
];

const TYPE_ICONS: Record<PlaceType, Icon> = {
  Hospital: Hospital,
  Pharmacy: Pill,
  Polyclinic: Stethoscope,
  Clinic: Stethoscope,
  "Police station": Shield,
  Airport: Plane,
  "Bus station": Bus,
  "Train station": Train,
  "Petrol station": Fuel,
  "Conference center": Landmark,
  Stadium: Building2,
  "Shopping mall": Store,
  "Main road": Route,
};

const PLACEHOLDERS: Record<PlaceType, string> = {
  Hospital: "e.g. Aga Khan Hospital",
  Pharmacy: "e.g. Medipharm Pharmacy",
  Polyclinic: "e.g. City Polyclinic",
  Clinic: "e.g. Community Health Clinic",
  "Police station": "e.g. Central Police Station",
  Airport: "e.g. Julius Nyerere International Airport",
  "Bus station": "e.g. Ubungo Bus Terminal",
  "Train station": "e.g. Dar es Salaam SGR Station",
  "Petrol station": "e.g. Total Petrol Station",
  "Conference center": "e.g. Mlimani City Conference Center",
  Stadium: "e.g. Benjamin Mkapa Stadium",
  "Shopping mall": "e.g. Mlimani City",
  "Main road": "e.g. Bagamoyo Road",
};

const WITH_OWNERSHIP: PlaceType[] = ["Hospital", "Pharmacy", "Polyclinic", "Clinic"];
const REACH: { mode: ReachMode; label: string; Icon: Icon }[] = [
  { mode: "Walking", label: "On foot", Icon: Footprints },
  { mode: "Boda", label: "Boda", Icon: Bike },
  { mode: "Public Transport", label: "Public transport", Icon: Bus },
  { mode: "Car/Taxi", label: "Car or taxi", Icon: Car },
];

function newId() {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  return Math.random().toString(36).slice(2);
}

function emptyPlace(type: PlaceType): NearbyPlace {
  return { id: newId(), type, name: "", ownership: "", distanceKm: "", reachableBy: [], url: undefined };
}

/** Where guests open the place on a map. Written for the owner, never typed. */
const MAP_LINK = "https://www.google.com/maps/search/?api=1&query=";
const FAR_ON_FOOT_KM = 5;
type Way = "list" | "map" | "type";

/** The popup for one place: from our list, from the map, or typed. */
function PlacePopup({ initial, isNew, points, usedPointCodes, from, onSave, onClose }: {
  initial: NearbyPlace;
  isNew: boolean;
  points: PickupPoint[];
  usedPointCodes: Set<string>;
  from: { lat: number; lng: number } | null;
  onSave: (p: NearbyPlace) => void;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState<NearbyPlace>({ ...initial, url: initial.url?.startsWith(MAP_LINK) ? undefined : initial.url });
  const [tried, setTried] = useState(false);
  const [all, setAll] = useState(false);
  // A name the owner wrote is never replaced by the one on the map
  const [ownName, setOwnName] = useState(!isNew);
  // Typed text is kept as is ("2." while typing); the number follows it
  const [distanceText, setDistanceText] = useState(initial.distanceKm === "" ? "" : String(initial.distanceKm));
  const set = (patch: Partial<NearbyPlace>) => setDraft((d) => ({ ...d, ...patch }));
  const listed = points.filter((point) => point.category === CATALOG_CATEGORIES[draft.type])
    .map((point) => ({ point, km: from ? straightLineKm(from, point) : null }))
    .sort((a, b) => (a.km ?? 0) - (b.km ?? 0) || a.point.label.localeCompare(b.point.label));
  const ways: { way: Way; label: string; Icon: Icon }[] = [
    ...(listed.length ? [{ way: "list" as const, label: "Our list", Icon: ListIcon }] : []),
    ...(from ? [{ way: "map" as const, label: "On map", Icon: MapPin }] : []),
    { way: "type" as const, label: "Type it", Icon: Pencil },
  ];
  const [picked, setPicked] = useState<Way | null>(isNew ? null : initial.pointCode ? "list" : initial.lat != null ? "map" : "type");
  const way = ways.some((item) => item.way === picked) ? (picked as Way) : ways[0].way;
  const selectedPoint = way === "list" ? points.find((point) => point.id === draft.pointCode) ?? null : null;
  const spot = way === "map" && draft.lat != null && draft.lng != null ? { lat: draft.lat, lng: draft.lng } : null;
  // The nearest three; the rest on request, or when the chosen one is further down.
  const near = all || listed.findIndex(({ point }) => point.id === draft.pointCode) > 2 ? listed : listed.slice(0, 3);
  const km = typeof draft.distanceKm === "number" ? draft.distanceKm : null;

  const nameError = tried && draft.name.trim().length < 2 ? (way === "list" ? "Choose one, or use another way above" : "Write its name") : "";
  const spotError = tried && way === "map" && !spot;
  const urlError = draft.url && !/^https?:\/\/.+/.test(draft.url) ? "Start with http:// or https://" : "";
  const canSave = draft.name.trim().length >= 2 && !urlError && (way !== "map" || Boolean(spot)) && (way !== "list" || (Boolean(selectedPoint && from) && !usedPointCodes.has(selectedPoint!.id)));

  const save = () => {
    setTried(true);
    if (!canSave) return;
    const at = selectedPoint ?? spot;
    onSave({
      ...draft,
      pointCode: selectedPoint?.id,
      lat: spot?.lat,
      lng: spot?.lng,
      distanceKind: at ? "straight_line" : undefined,
      name: draft.name.trim(),
      ownership: WITH_OWNERSHIP.includes(draft.type) ? draft.ownership : "",
      url: draft.url?.trim() || (at ? `${MAP_LINK}${at.lat},${at.lng}` : undefined),
    });
  };
  const change = (next: Way) => {
    if (next === way) return;
    setTried(false);
    setPicked(next);
    // From the list to the map: show the same place there. To typing: keep what is known.
    if (next === "map" && selectedPoint && km != null && km <= REACH_KM) return set({ pointCode: undefined, lat: selectedPoint.lat, lng: selectedPoint.lng });
    if (next === "type") return set({ pointCode: undefined, lat: undefined, lng: undefined });
    setDistanceText("");
    set({ pointCode: undefined, lat: undefined, lng: undefined, distanceKm: "", ...(next === "list" || way === "list" ? { name: "" } : {}) });
  };
  const pick = (at: MapSpot) => {
    if (!from) return;
    const far = straightLineKm(from, at);
    setDistanceText(String(far));
    set({ lat: at.lat, lng: at.lng, distanceKm: far, ...(ownName && draft.name.trim() ? {} : { name: at.name ?? "" }) });
  };

  return (
    <Popup open onClose={onClose} title={draft.type} note={isNew ? "Add one that is close by." : undefined}
      foot={<>
        <button type="button" className="ap-btn" onClick={onClose}>Cancel</button>
        <button type="button" className="ap-btn is-primary" onClick={save}><Check className="h-4 w-4" aria-hidden />{isNew ? "Add it" : "Save"}</button>
      </>}>
      <div className={css.form}>
        {ways.length > 1 ? (
          <div className={css.ways} role="radiogroup" aria-label="How to choose the place">
            {ways.map(({ way: value, label, Icon }) => <button key={value} type="button" role="radio" aria-checked={way === value} onClick={() => change(value)}><Icon aria-hidden />{label}</button>)}
          </div>
        ) : null}
        {way === "list" ? (
          <div className={css.field}>
            <div className={css.nearest} role="radiogroup" aria-label={draft.type}>
              {near.map(({ point, km }) => {
                const used = point.id !== initial.pointCode && usedPointCodes.has(point.id);
                return (
                  <button key={point.id} type="button" role="radio" aria-checked={draft.pointCode === point.id} disabled={used}
                    onClick={() => { setDistanceText(km == null ? "" : String(km)); set({ pointCode: point.id, name: point.label, distanceKm: km ?? "" }); }}>
                    <i aria-hidden>{draft.pointCode === point.id ? <Check /> : null}</i>
                    <span><strong>{point.label}</strong><small>{point.city}</small></span>
                    {used ? <small>Added</small> : km == null ? null : <b>{km} km</b>}
                  </button>
                );
              })}
              {near.length < listed.length ? <button type="button" className={css.more} onClick={() => setAll(true)}>Show {listed.length - near.length} further away<ChevronDown aria-hidden /></button> : null}
            </div>
            {from ? null : <p className={css.bad}>Set the pin of the home in Basic details first, so the distance can be worked out.</p>}
            {nameError ? <p className={css.bad}>{nameError}</p> : null}
          </div>
        ) : null}
        {way === "map" && from ? (
          <div>
            <PlaceMap home={from} spot={spot} type={draft.type} onPick={pick} onMissing={() => change("type")} />
            <p className={css.found} data-bad={spotError || undefined} data-set={spot ? "" : undefined} aria-live="polite">
              {spot && km != null ? <><Check aria-hidden /><b>{km} km</b> from the home, in a straight line</> : <><MapPin aria-hidden />Tap the place on the map</>}
            </p>
          </div>
        ) : null}
        {way !== "list" ? (
          <>
            <div className={css.field}>
              <label htmlFor="place-name">Name</label>
              <div className={css.input} data-bad={nameError || undefined}><input id="place-name" autoFocus={way === "type"} data-field-focus="" value={draft.name} maxLength={120} placeholder={PLACEHOLDERS[draft.type]} onChange={(e) => { setOwnName(true); set({ name: e.target.value }); }} /></div>
              {nameError ? <p className={css.bad}>{nameError}</p> : null}
            </div>
            {way === "type" || WITH_OWNERSHIP.includes(draft.type) ? (
              <div className={css.pair}>
                {way === "type" ? (
                  <div className={css.field}>
                    <label htmlFor="place-km">How far <em>optional</em></label>
                    <div className={css.input}>
                      <input id="place-km" data-field-focus="" type="text" inputMode="decimal" placeholder="2.5" value={distanceText} onChange={(e) => {
                        const raw = e.target.value.replace(/[^0-9.]/g, "").replace(/(\..*)\./g, "$1");
                        setDistanceText(raw);
                        const n = Number(raw);
                        set({ distanceKm: raw === "" || !Number.isFinite(n) ? "" : n });
                      }} />
                      <span>km</span>
                    </div>
                  </div>
                ) : null}
                {WITH_OWNERSHIP.includes(draft.type) ? (
                  <div className={css.field}>
                    <span>Run by <em>optional</em></span>
                    <div className={css.taps}>
                      {(["Public/Government", "Private"] as const).map((o) => (
                        <button key={o} type="button" aria-pressed={draft.ownership === o} className={css.tap} onClick={() => set({ ownership: draft.ownership === o ? "" : o })}>{o === "Private" ? "Private" : "Government"}</button>
                      ))}
                    </div>
                  </div>
                ) : null}
              </div>
            ) : null}
          </>
        ) : null}
        <div className={css.field}>
          <span>How to get there <em>choose all that work</em></span>
          <div className={css.reach} role="group" aria-label="How to get there">
            {REACH.filter(({ mode }) => mode !== "Walking" || km == null || km <= FAR_ON_FOOT_KM || draft.reachableBy.includes(mode)).map(({ mode, label, Icon }) => {
              const on = draft.reachableBy.includes(mode);
              return <button key={mode} type="button" aria-pressed={on} className={css.tap} onClick={() => set({ reachableBy: on ? draft.reachableBy.filter((m) => m !== mode) : [...draft.reachableBy, mode] })}>{on ? <Check aria-hidden /> : <Icon aria-hidden />}{label}</button>;
            })}
          </div>
        </div>
        <div className={css.field}>
          <label htmlFor="place-url">{way === "type" ? "Map or website link" : "Website"} <em>optional</em></label>
          <div className={css.input} data-bad={urlError || undefined}><input id="place-url" data-field-focus="" type="url" placeholder="https://" value={draft.url ?? ""} onChange={(e) => set({ url: e.target.value })} /></div>
          {urlError ? <p className={css.bad}>{urlError}</p> : way === "type" ? null : <p className={css.hint}>Left empty, we link the place on the map.</p>}
        </div>
      </div>
    </Popup>
  );
}

const WAYS: Record<ReachMode, string> = { Walking: "on foot", Boda: "by boda", "Public Transport": "by public transport", "Car/Taxi": "by car" };

/* ------------------------------------------------------------------ card -- */
export function NearbyPlacesCard({
  places,
  setPlaces,
  propertyLatitude,
  propertyLongitude,
  monthly = false,
}: {
  places: NearbyPlace[];
  setPlaces: (updater: (prev: NearbyPlace[]) => NearbyPlace[]) => void;
  propertyLatitude: number | "";
  propertyLongitude: number | "";
  monthly?: boolean;
}) {
  // The place in the popup: a new one, or the saved one at this position.
  const [open, setOpen] = useState<{ place: NearbyPlace; at: number | null } | null>(null);
  const [points, setPoints] = useState<PickupPoint[]>([]);
  const [catalogError, setCatalogError] = useState(false);
  const from = typeof propertyLatitude === "number" && typeof propertyLongitude === "number" ? { lat: propertyLatitude, lng: propertyLongitude } : null;
  // From the home outwards; a place without a distance goes last.
  const trail = places.map((place, at) => ({ place, at })).sort((a, b) => (typeof a.place.distanceKm === "number" ? a.place.distanceKm : Infinity) - (typeof b.place.distanceKm === "number" ? b.place.distanceKm : Infinity) || a.at - b.at);

  useEffect(() => {
    let active = true;
    fetch("/api/public/pickup-points", { cache: "no-store" })
      .then((response) => { if (!response.ok) throw new Error("Pickup point request failed"); return response.json(); })
      .then((data) => { if (active) setPoints(Array.isArray(data?.items) ? data.items : []); })
      .catch(() => { if (active) setCatalogError(true); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (typeof propertyLatitude !== "number" || typeof propertyLongitude !== "number") return;
    setPlaces((previous) => {
      let changed = false;
      const next = previous.map((place) => {
        const listed = place.pointCode ? points.find((item) => item.id === place.pointCode) : null;
        const point = listed ?? (!place.pointCode && place.lat != null && place.lng != null ? { lat: place.lat, lng: place.lng, label: place.name } : null);
        if (!point) return place;
        const distanceKm = straightLineKm({ lat: propertyLatitude, lng: propertyLongitude }, { lat: point.lat, lng: point.lng });
        if (place.distanceKm === distanceKm && place.name === point.label && place.distanceKind === "straight_line") return place;
        changed = true;
        return { ...place, name: point.label, distanceKm, distanceKind: "straight_line" as const };
      });
      return changed ? next : previous;
    });
  }, [points, propertyLatitude, propertyLongitude, setPlaces]);

  return (
    <section className="ap-card">
      <header className="ap-card-head">
        <span className="ap-card-head-no">3</span>
        <div className="ap-card-head-copy">
          <h3 className="ap-card-title">Nearby places</h3>
          <p className="ap-card-sub">What {monthly ? "tenants" : "guests"} ask about first. Tap one to add it.</p>
        </div>
        {places.length > 0 ? (
          <span className="ap-card-tag">
            <Check className="h-3.5 w-3.5" aria-hidden />
            {places.length} added
          </span>
        ) : (
          <span className="ap-card-tag is-todo">Optional</span>
        )}
      </header>
      <div className={css.rows}>
       <div className={trail.length ? css.split : undefined}>
        {trail.length ? (
          <ol className={css.trail} aria-label="Saved nearby places, nearest first">
            <li><span className={css.stop} data-home><Home aria-hidden /></span><strong>{monthly ? "The home" : "Your property"}</strong></li>
            {trail.map(({ place, at }) => {
              const PlaceIcon = TYPE_ICONS[place.type] || MapPin;
              const ways = REACH.filter((r) => place.reachableBy?.includes(r.mode)).map((r) => WAYS[r.mode]);
              return (
                <li key={place.id ?? at}>
                  <span className={css.stop}><PlaceIcon aria-hidden /></span>
                  <div className="min-w-0">
                    <strong>{place.name}</strong>
                    <small>
                      {[place.type, place.ownership === "Private" ? "private" : place.ownership ? "government" : null, ways.length ? new Intl.ListFormat("en-GB", { type: "disjunction" }).format(ways) : null].filter(Boolean).join(", ")}
                      {place.url ? <>{", "}<a href={place.url} target="_blank" rel="noopener noreferrer">see it</a></> : null}
                    </small>
                  </div>
                  {typeof place.distanceKm === "number"
                    ? <span className={css.far} title={place.distanceKind === "straight_line" ? "In a straight line" : undefined}>{place.distanceKm} km</span>
                    : <button type="button" className={css.far} data-missing onClick={() => setOpen({ place, at })}>Add distance</button>}
                  <span className={css.tools}>
                    <button type="button" aria-label={`Edit ${place.name}`} title="Edit" onClick={() => setOpen({ place, at })}><Pencil aria-hidden /></button>
                    <button type="button" aria-label={`Remove ${place.name}`} title="Remove" onClick={() => setPlaces((list) => list.filter((_, i) => i !== at))}><Trash2 aria-hidden /></button>
                  </span>
                </li>
              );
            })}
          </ol>
        ) : null}
        <div className={trail.length ? undefined : css.columns} data-count={3}>
        {GROUPS.map((group) => (
          <div key={group.label} className={css.row}>
            <div className={css.name}>{group.label}</div>
            <div className={css.taps}>
              {group.types.map((type) => {
                const PlaceIcon = TYPE_ICONS[type];
                const saved = places.findIndex((place) => place.type === type);
                // One of each, except stations and airports: a home can be near several.
                const edits = saved >= 0 && !isCatalogType(type);
                return (
                  <button key={type} type="button" className={css.tap} data-on={saved >= 0 || undefined} aria-label={edits ? `${type}, added. Edit it` : `Add ${type}`} onClick={() => setOpen(edits ? { place: places[saved], at: saved } : { place: emptyPlace(type), at: null })}>
                    {saved >= 0 ? <Check aria-hidden /> : <PlaceIcon aria-hidden />}{type}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
        </div>
       </div>
        {catalogError ? <p className={css.row}><span className="col-span-full flex items-center gap-2 text-[12px] text-[#566b65]"><AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden />The list of airports and stations did not load. You can still type them.</span></p> : null}
        {open ? (
          <PlacePopup key={open.place.id} initial={open.place} isNew={open.at === null} points={points} from={from}
            usedPointCodes={new Set(places.filter((_, i) => i !== open.at).map((p) => p.pointCode).filter((value): value is string => Boolean(value)))}
            onClose={() => setOpen(null)}
            onSave={(p) => { const { at } = open; setPlaces((list) => at === null ? [...list, p] : list.map((place, i) => (i === at ? p : place))); setOpen(null); }} />
        ) : null}
      </div>
    </section>
  );
}
