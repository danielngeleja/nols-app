"use client";

import { useEffect, useRef, useState, type ComponentType } from "react";
import { straightLineKm } from "@/lib/nearbyPlaceDistance";
import {
  AlertCircle,
  Bike,
  Building2,
  Bus,
  Car,
  Check,
  ChevronDown,
  ExternalLink,
  Footprints,
  Fuel,
  Hospital,
  Landmark,
  MapPin,
  Pencil,
  Pill,
  Plane,
  Plus,
  Route,
  Shield,
  Stethoscope,
  Store,
  Train,
  Trash2,
} from "lucide-react";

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
  { label: "Public places", types: ["Police station", "Conference center", "Stadium", "Shopping mall"] },
];

function PlaceTypeOptions({ lockedTypes, initialType }: { lockedTypes: Set<PlaceType>; initialType?: PlaceType }) {
  return GROUPS.map((group) => (
    <optgroup key={group.label} label={group.label}>
      {group.types.map((type) => (
        <option key={type} value={type} disabled={type !== initialType && lockedTypes.has(type) && !isCatalogType(type)}>
          {type}
        </option>
      ))}
    </optgroup>
  ));
}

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
  { mode: "Walking", label: "Walking", Icon: Footprints },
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

/* ------------------------------------------------------------------ form -- */
function PlaceForm({
  initial,
  isNew,
  lockedTypes,
  points,
  usedPointCodes,
  propertyLatitude,
  propertyLongitude,
  onSave,
  onCancel,
}: {
  initial: NearbyPlace;
  isNew: boolean;
  lockedTypes: Set<PlaceType>;
  points: PickupPoint[];
  usedPointCodes: Set<string>;
  propertyLatitude: number | "";
  propertyLongitude: number | "";
  onSave: (p: NearbyPlace) => void;
  onCancel: () => void;
}) {
  const [draft, setDraft] = useState<NearbyPlace>(initial);
  const [tried, setTried] = useState(false);
  // Typed text is kept as is ("2." while typing); the number follows it
  const [distanceText, setDistanceText] = useState(initial.distanceKm === "" ? "" : String(initial.distanceKm));
  const set = (patch: Partial<NearbyPlace>) => setDraft((d) => ({ ...d, ...patch }));
  const catalogOptions = points.filter((point) => point.category === CATALOG_CATEGORIES[draft.type]);
  const from = typeof propertyLatitude === "number" && typeof propertyLongitude === "number"
    ? { lat: propertyLatitude, lng: propertyLongitude } : null;
  const selectedPoint = draft.pointCode ? points.find((point) => point.id === draft.pointCode) : null;

  useEffect(() => {
    if (!draft.pointCode || typeof propertyLatitude !== "number" || typeof propertyLongitude !== "number") return;
    const point = points.find((item) => item.id === draft.pointCode);
    if (!point) return;
    const distanceKm = straightLineKm({ lat: propertyLatitude, lng: propertyLongitude }, { lat: point.lat, lng: point.lng });
    setDraft((current) => current.distanceKm === distanceKm && current.name === point.label
      ? current : { ...current, name: point.label, distanceKm, distanceKind: "straight_line" });
    setDistanceText(String(distanceKm));
  }, [draft.pointCode, points, propertyLatitude, propertyLongitude]);

  const nameError = (tried || draft.name.length > 0) && draft.name.trim().length < 2 ? "At least 2 characters" : "";
  const urlError = draft.url && !/^https?:\/\/.+/.test(draft.url) ? "Start with http:// or https://" : "";
  const distanceError = typeof draft.distanceKm === "number" && draft.distanceKm < 0 ? "Cannot be negative" : "";
  const canSave = draft.name.trim().length >= 2 && !urlError && !distanceError &&
    (!selectedPoint || (Boolean(from) && !usedPointCodes.has(draft.pointCode!)));

  const save = () => {
    setTried(true);
    if (!canSave) return;
    onSave({
      ...draft,
      pointCode: selectedPoint?.id,
      distanceKind: selectedPoint ? "straight_line" : undefined,
      name: draft.name.trim(),
      ownership: WITH_OWNERSHIP.includes(draft.type) ? draft.ownership : "",
      url: draft.url ? draft.url.trim() : undefined,
    });
  };

  return (
    <div className="ap-place-form">
      <div className="ap-nearby-type-field">
            <label className="ap-label" htmlFor={`place-type-${draft.id}`}>Type</label>
            <select
              id={`place-type-${draft.id}`}
              value={draft.type}
              onChange={(e) => {
                const t = e.target.value as PlaceType;
                setDistanceText("");
                set({ type: t, name: "", pointCode: undefined, distanceKm: "", distanceKind: undefined, ownership: WITH_OWNERSHIP.includes(t) ? draft.ownership : "" });
              }}
              className="ap-nearby-select"
            >
              <PlaceTypeOptions lockedTypes={lockedTypes} initialType={initial.type} />
            </select>
      </div>

      <div className={`ap-place-main${isCatalogType(draft.type) && catalogOptions.length > 0 && (!draft.pointCode || (points.length > 0 && !selectedPoint)) ? " has-name" : ""}${WITH_OWNERSHIP.includes(draft.type) ? " has-ownership" : ""}`}>
        {isCatalogType(draft.type) && catalogOptions.length > 0 ? <div>
          {<><label className="ap-label" htmlFor={`place-catalog-${draft.id}`}>{draft.type}</label>
            <div className="ap-place-select-wrap"><select id={`place-catalog-${draft.id}`} className="ap-nearby-select" value={draft.pointCode ?? ""} onChange={(event) => {
              const point = points.find((item) => item.id === event.target.value);
              if (!point) { setDistanceText(""); set({ pointCode: undefined, name: "", distanceKm: "", distanceKind: undefined }); return; }
              const distanceKm = from ? straightLineKm(from, { lat: point.lat, lng: point.lng }) : "";
              setDistanceText(distanceKm === "" ? "" : String(distanceKm));
              set({ pointCode: point.id, name: point.label, distanceKm, distanceKind: "straight_line" });
            }}><option value="">Enter a place manually</option>{catalogOptions.map((point) => <option key={point.id} value={point.id} disabled={point.id !== initial.pointCode && usedPointCodes.has(point.id)}>{point.label} · {point.city}</option>)}</select><ChevronDown className="h-4 w-4" aria-hidden="true" /></div>
          </>}
        </div> : null}
        {!draft.pointCode || (points.length > 0 && !selectedPoint) ? <div>
          <><label className="ap-label" htmlFor={`place-name-${draft.id}`}>
            Name <span className="text-red-300">*</span>
          </label>
          <input
            id={`place-name-${draft.id}`}
            value={draft.name}
            onChange={(e) => set({ name: e.target.value })}
            readOnly={Boolean(selectedPoint)}
            placeholder={PLACEHOLDERS[draft.type]}
            className={`ap-nearby-input${nameError ? " is-invalid" : ""}`}
          />
          {nameError ? <p className="ap-field-error">{nameError}</p> : null}</>
        </div> : null}
        <div>
          {selectedPoint ? <><span className="ap-label">From your property</span><div className="ap-place-distance-summary"><MapPin className="h-4 w-4" aria-hidden="true" /><strong>{from && distanceText ? `${distanceText} km` : "Set property pin"}</strong><small>{from ? "Straight-line distance" : "Needed to calculate distance"}</small></div></> : <><label className="ap-label" htmlFor={`place-distance-${draft.id}`}>Distance <span className="ap-label-opt">optional</span></label>
          <div className="ap-price">
            <input
              id={`place-distance-${draft.id}`}
              type="text"
              inputMode="decimal"
              value={distanceText}
              readOnly={Boolean(selectedPoint)}
              onChange={(e) => {
                const raw = e.target.value.replace(/[^0-9.]/g, "").replace(/(\..*)\./g, "$1");
                setDistanceText(raw);
                const n = Number(raw);
                set({ distanceKm: raw === "" || !Number.isFinite(n) ? "" : n });
              }}
              placeholder="2.5"
            />
            <span className="ap-price-unit">km</span>
          </div>
          {distanceError ? <p className="ap-field-error">{distanceError}</p> : null}</>}
        </div>
        {WITH_OWNERSHIP.includes(draft.type) ? (
          <div className="ap-nearby-ownership">
            <span className="ap-label">Ownership</span>
            <div className="ap-toggles" role="radiogroup" aria-label="Ownership">
              {(["Public/Government", "Private"] as const).map((o) => (
                <button
                  key={o}
                  type="button"
                  role="radio"
                  aria-checked={draft.ownership === o}
                  onClick={() => set({ ownership: draft.ownership === o ? "" : o })}
                  className={`ap-toggle${draft.ownership === o ? " is-on" : ""}`}
                >
                  {o === "Public/Government" ? "Public" : "Private"}
                </button>
              ))}
            </div>
          </div>
        ) : null}
      </div>

      <div className="ap-place-secondary">
        <div className="ap-place-reach-field">
          <span className="ap-label">Reachable by</span>
          <div className="ap-reach ap-place-reach" role="group" aria-label="Reachable by">
            {REACH.map(({ mode, label, Icon }) => {
              const on = draft.reachableBy.includes(mode);
              return (
                <button
                  key={mode}
                  type="button"
                  aria-pressed={on}
                  onClick={() => set({ reachableBy: on ? draft.reachableBy.filter((m) => m !== mode) : [...draft.reachableBy, mode] })}
                  className={`ap-toggle${on ? " is-on" : ""}`}
                >
                  {on ? <Check className="h-4 w-4" /> : <Icon className="h-4 w-4" />}
                  {label}
                </button>
              );
            })}
          </div>
        </div>
        <div className="ap-place-link-field">
          <label className="ap-label" htmlFor={`place-url-${draft.id}`}>Website or map link <span className="ap-label-opt">optional</span></label>
          <input id={`place-url-${draft.id}`} type="url" value={draft.url ?? ""} onChange={(e) => set({ url: e.target.value })} placeholder="https://" className={`ap-nearby-input${urlError ? " is-invalid" : ""}`} />
          {urlError ? <p className="ap-field-error">{urlError}</p> : null}
        </div>
      </div>

      <div className="ap-form-actions">
        <button type="button" onClick={onCancel} className="ap-btn-text">
          Cancel
        </button>
        <button type="button" onClick={save} disabled={tried && !canSave} className="ap-btn is-primary">
          <Check className="h-4 w-4" />
          {isNew ? "Add place" : "Save changes"}
        </button>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ card -- */
export function NearbyPlacesCard({
  places,
  setPlaces,
  propertyLatitude,
  propertyLongitude,
}: {
  places: NearbyPlace[];
  setPlaces: (updater: (prev: NearbyPlace[]) => NearbyPlace[]) => void;
  propertyLatitude: number | "";
  propertyLongitude: number | "";
}) {
  const [composing, setComposing] = useState<NearbyPlace | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [points, setPoints] = useState<PickupPoint[]>([]);
  const [catalogError, setCatalogError] = useState(false);
  const lockedTypes = new Set(places.map((p) => p.type));
  const editingPlace = places.find((place) => place.id === editingId);
  const activePlace = editingPlace ?? composing;
  const showEditor = adding || Boolean(editingPlace);
  const editorHeading = useRef<HTMLHeadingElement>(null);
  const firstTypeSelect = useRef<HTMLSelectElement>(null);
  const addButton = useRef<HTMLButtonElement>(null);

  const closeEditor = () => {
    setAdding(false);
    setEditingId(null);
    setComposing(null);
    addButton.current?.focus();
  };

  useEffect(() => {
    if (activePlace?.id) editorHeading.current?.focus();
    else if (adding) firstTypeSelect.current?.focus();
  }, [activePlace?.id, adding]);

  useEffect(() => {
    let active = true;
    fetch("/api/public/pickup-points", { cache: "no-store" })
      .then((response) => { if (!response.ok) throw new Error("Pickup point request failed"); return response.json(); })
      .then((data) => { if (active) setPoints(Array.isArray(data?.items) ? data.items : []); })
      .catch(() => { if (active) setCatalogError(true); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!points.length || typeof propertyLatitude !== "number" || typeof propertyLongitude !== "number") return;
    setPlaces((previous) => {
      let changed = false;
      const next = previous.map((place) => {
        if (!place.pointCode) return place;
        const point = points.find((item) => item.id === place.pointCode);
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
    <section className="ap-nearby-card">
      <header className="ap-nearby-head">
        <span className="ap-nearby-heading-icon"><MapPin size={19} aria-hidden /></span>
        <div className="ap-nearby-head-copy">
          <h3>Nearby places</h3>
          <p>Hospitals, transport and landmarks guests ask about.</p>
        </div>
        {places.length > 0 ? (
          <span className="ap-nearby-count">
            <Check className="h-3.5 w-3.5" aria-hidden />
            {places.length} added
          </span>
        ) : (
          <span className="ap-nearby-optional">Optional</span>
        )}
        <button ref={addButton} type="button" className="ap-nearby-add" aria-expanded={adding} onClick={() => {
          if (adding) { closeEditor(); return; }
          setEditingId(null);
          setAdding(true);
        }}>
          <Plus size={16} aria-hidden /> Add place
        </button>
      </header>

      {places.length > 0 ? (
        <div className="ap-place-tiles" aria-label="Saved nearby places">
          {places.map((p, idx) => {
            const Icon = TYPE_ICONS[p.type] || MapPin;
            const own = p.ownership ? (p.ownership === "Private" ? "Private" : "Public") : "";
            return (
              <div key={p.id ?? idx} className={`ap-place-tile${editingId === p.id ? " is-editing" : ""}`}>
                <div className="flex min-w-0 items-start gap-2.5">
                  <span className="ap-floor-no">
                    <Icon className="h-3.5 w-3.5" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="ap-nearby-saved-name" title={p.name}>{p.name}</p>
                    <p className="ap-nearby-saved-meta">
                      {p.type}
                      {own ? ` · ${own}` : ""}
                    </p>
                  </div>
                  <div className="flex flex-shrink-0 gap-1">
                    <button
                      type="button"
                      onClick={() => {
                        setComposing(null);
                        setAdding(false);
                        setEditingId(editingId === p.id ? null : p.id);
                      }}
                      className="ap-icon-btn is-sm"
                      title="Edit"
                      aria-label={`Edit ${p.name}`}
                    >
                      <Pencil className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (editingId === p.id) setEditingId(null);
                        setPlaces((list) => list.filter((_, i) => i !== idx));
                      }}
                      className="ap-icon-btn is-sm is-danger"
                      title="Remove"
                      aria-label={`Remove ${p.name}`}
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                </div>

                <div className="ap-place-foot">
                  {typeof p.distanceKm === "number" ? (
                    <span className="ap-place-dist">
                      <strong>{p.distanceKm}</strong> km{p.distanceKind === "straight_line" ? " straight line" : ""}
                    </span>
                  ) : (
                    <span className="ap-nearby-saved-meta">No distance</span>
                  )}
                  <span className="flex min-w-0 flex-1 items-center gap-1">
                    {REACH.filter((r) => p.reachableBy?.includes(r.mode)).map(({ mode, label, Icon: ModeIcon }) => (
                      <span key={mode} className="ap-reach-dot" title={label} aria-label={label}>
                        <ModeIcon className="h-3 w-3" />
                      </span>
                    ))}
                  </span>
                  {p.url ? (
                    <a href={p.url} target="_blank" rel="noopener noreferrer" className="ap-reach-dot is-link" title={p.url} aria-label="Open link">
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  ) : null}
                </div>
              </div>
            );
          })}
        </div>
      ) : null}

      <div className="ap-nearby-workspace">
        {showEditor && (
          <div className="ap-nearby-editor">
            <h4 ref={editorHeading} tabIndex={-1}>{editingPlace ? `Edit ${editingPlace.name}` : "New nearby place"}</h4>
            {activePlace ? (
                <PlaceForm
                  key={activePlace.id}
                  initial={activePlace}
                  isNew={!editingPlace}
                  lockedTypes={lockedTypes}
                  points={points}
                  usedPointCodes={new Set(places.filter((p) => p.id !== editingId).map((p) => p.pointCode).filter((value): value is string => Boolean(value)))}
                  propertyLatitude={propertyLatitude}
                  propertyLongitude={propertyLongitude}
                  onCancel={closeEditor}
                  onSave={(p) => {
                    setPlaces((list) => editingPlace ? list.map((place) => place.id === editingPlace.id ? p : place) : [...list, p]);
                    closeEditor();
                  }}
                />
            ) : (
              <div className="ap-nearby-type-field">
                <label className="ap-label" htmlFor="nearby-new-type">Place type</label>
                <select id="nearby-new-type" ref={firstTypeSelect} className="ap-nearby-select" value="" onChange={(event) => setComposing(emptyPlace(event.target.value as PlaceType))}>
                  <option value="" disabled>Choose a place type</option>
                  <PlaceTypeOptions lockedTypes={lockedTypes} />
                </select>
              </div>
            )}
          </div>
        )}
        {catalogError && <p className="ap-nearby-status" role="status">
            <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden />
            The transport directory is unavailable. You can still enter a place manually.
          </p>}
      </div>
    </section>
  );
}
