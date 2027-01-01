"use client";

import { useEffect, useMemo, useState, type ComponentType, type ReactNode } from "react";
import {
  Ban,
  Bandage,
  Beer,
  Car,
  Check,
  ChevronDown,
  Plus,
  Coffee,
  Dumbbell,
  FireExtinguisher,
  Gamepad,
  Package,
  PartyPopper,
  Shield,
  Store,
  Thermometer,
  UtensilsCrossed,
  Wallet,
  WashingMachine,
  Waves,
  Sun,
  Warehouse,
} from "lucide-react";
import { AddPropertySection } from "./AddPropertySection";
import { NearbyPlacesCard } from "./NearbyPlacesCard";
import { StepFooter } from "./StepFooter";
import css from "./ServicesStep.module.css";

type Icon = ComponentType<{ className?: string }>;

/** On-site services only. Amenities inside a booked unit are set in the Rooms step. */
const SERVICE_GROUPS: { label: string; items: { key: string; label: string; hint: string; Icon: Icon }[] }[] = [
  {
    label: "Dining",
    items: [
      { key: "restaurant", label: "Restaurant", hint: "On-site restaurant available for guests", Icon: UtensilsCrossed },
      { key: "bar", label: "Bar", hint: "Bar or lounge area available for guests", Icon: Beer },
    ],
  },
  {
    label: "Wellness and fitness",
    items: [
      { key: "pool", label: "Swimming pool", hint: "Swimming pool available on the property", Icon: Waves },
      { key: "sauna", label: "Sauna or spa", hint: "Sauna or steam room available", Icon: Thermometer },
      { key: "gym", label: "Gym", hint: "Gym or fitness center available on-site", Icon: Dumbbell },
    ],
  },
  {
    label: "Housekeeping",
    items: [
      { key: "laundry", label: "Laundry service", hint: "Staff or a laundry provider washes guests' clothes", Icon: WashingMachine },
      { key: "roomService", label: "Room service", hint: "Room service available for food and other requests", Icon: Package },
      { key: "privateChef", label: "Private chef", hint: "A chef can prepare meals for guests; disclose any extra charge", Icon: UtensilsCrossed },
    ],
  },
  {
    label: "Safety",
    items: [
      { key: "security24", label: "24h security", hint: "24/7 security personnel on-site", Icon: Shield },
      { key: "firstAid", label: "First aid", hint: "First aid kit or medical assistance available", Icon: Bandage },
      { key: "fireExtinguisher", label: "Fire extinguisher", hint: "Fire extinguishers and fire safety equipment available", Icon: FireExtinguisher },
    ],
  },
  {
    label: "Shopping",
    items: [
      { key: "onSiteShop", label: "On-site shop", hint: "Shop or convenience store on the property", Icon: Store },
    ],
  },
  {
    label: "Events and sport",
    items: [
      { key: "socialHall", label: "Event hall", hint: "Social hall or event space available", Icon: PartyPopper },
      { key: "sportsGames", label: "Sports and games", hint: "Sports facilities or game room available", Icon: Gamepad },
    ],
  },
];

const HOTEL_PRIORITY = new Set(["restaurant", "bar", "roomService", "laundry", "pool", "gym", "security24", "firstAid", "fireExtinguisher"]);
const HOME_PRIORITY = new Set(["pool", "laundry", "sportsGames", "security24", "firstAid", "fireExtinguisher"]);
const HOTEL_TYPES = new Set(["Hotel", "Lodge", "Guest House"]);

const PARKING: { v: "no" | "free" | "paid"; label: string; Icon: Icon }[] = [
  { v: "no", label: "No parking", Icon: Ban },
  { v: "free", label: "Free parking", Icon: Car },
  { v: "paid", label: "Paid parking", Icon: Wallet },
];
/** Long stay: a tenant parks every day, so parking is part of the rent or a monthly extra. */
const PARKING_MONTHLY: { v: "no" | "free" | "paid"; label: string; Icon: Icon }[] = [
  { v: "no", label: "No parking", Icon: Ban },
  { v: "free", label: "Included in the rent", Icon: Car },
  { v: "paid", label: "Extra each month", Icon: Wallet },
];

/** Long stay: what a tenant can use in the compound or building, not hotel services. */
const HOME_FACILITY_GROUPS: typeof SERVICE_GROUPS = [
  {
    label: "In the compound",
    items: [
      { key: "pool", label: "Swimming pool", hint: "A pool the tenant can use", Icon: Waves },
      { key: "gym", label: "Gym", hint: "A gym in the building or compound", Icon: Dumbbell },
      { key: "playground", label: "Children's play area", hint: "A safe place for children to play", Icon: PartyPopper },
      { key: "sportsGames", label: "Sports court", hint: "Basketball, tennis or a games room", Icon: Gamepad },
    ],
  },
  {
    label: "Services for the tenant",
    items: [
      { key: "security24", label: "Guard on duty, 24 hours", hint: "A guard at the gate day and night", Icon: Shield },
      { key: "cleaningService", label: "Cleaning service", hint: "Cleaning the tenant can book; say in the description if it costs extra", Icon: Package },
      { key: "laundry", label: "Laundry service", hint: "Someone can wash clothes for the tenant", Icon: WashingMachine },
    ],
  },
  {
    label: "Safety",
    items: [
      { key: "fireExtinguisher", label: "Fire extinguisher", hint: "Fire extinguishers in the home or building", Icon: FireExtinguisher },
      { key: "firstAid", label: "First aid kit", hint: "A first aid kit in the home", Icon: Bandage },
    ],
  },
];

/** A question on the left, its choices on the right. */
export function AskRow({ name, note, children }: { name: string; note?: string; children: ReactNode }) {
  return <div className={css.row}><div className={css.name}>{name}{note ? <small>{note}</small> : null}</div><div className="min-w-0">{children}</div></div>;
}

/** Questions side by side where there is room, one under another where there is not. */
export function Columns({ count, children }: { count: number; children: ReactNode }) {
  return <div className={css.columns} data-count={count > 4 ? 3 : count}>{children}</div>;
}

/** One choice out of a few. */
export function Choices<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: ReadonlyArray<{ v: T; label: string; Icon: Icon; /** A "no": its icon is red and stays when picked */ no?: boolean }>; onChange: (v: T) => void }) {
  return (
    <div className={css.taps} role="radiogroup" aria-label={label}>
      {options.map(({ v, label: text, Icon, no }) => (
        <button key={v} type="button" role="radio" aria-checked={value === v} className={css.tap} data-no={no || undefined} onClick={() => onChange(v)}>
          {value === v && !no ? <Check aria-hidden /> : <Icon aria-hidden />}{text}
        </button>
      ))}
    </div>
  );
}

/** A sheet-metal roof seen from the front: ridge, ribs running down, and the eave over the cars. */
function CarportRoof() {
  const ribs = 30, top = (n: number) => 26 + (548 / ribs) * n, foot = (n: number) => (600 / ribs) * n;
  return (
    <svg className={css.roof} viewBox="0 0 600 50" preserveAspectRatio="none" aria-hidden>
      <polygon points="26,5 574,5 600,42 0,42" fill="#02665e" />
      {Array.from({ length: ribs }, (_, n) => (
        <g key={n}>
          <polygon points={`${top(n)},5 ${top(n + 0.42)},5 ${foot(n + 0.42)},42 ${foot(n)},42`} fill="#14897d" />
          <polygon points={`${top(n + 0.42)},5 ${top(n + 0.56)},5 ${foot(n + 0.56)},42 ${foot(n + 0.42)},42`} fill="#014a44" />
        </g>
      ))}
      <rect x="22" y="0" width="556" height="7" rx="2" fill="#063f3a" />
      <rect x="22" y="0" width="556" height="2.5" rx="1.2" fill="#3a9c90" />
      <rect x="0" y="41" width="600" height="8" fill="#063f3a" />
      <rect x="0" y="41" width="600" height="2" fill="#3a9c90" />
    </svg>
  );
}

function ParkedCar() {
  return (
    <svg viewBox="0 0 40 78" aria-hidden focusable="false">
      <rect x="1" y="15" width="4" height="13" rx="2" fill="#063f3a" /><rect x="35" y="15" width="4" height="13" rx="2" fill="#063f3a" />
      <rect x="1" y="50" width="4" height="13" rx="2" fill="#063f3a" /><rect x="35" y="50" width="4" height="13" rx="2" fill="#063f3a" />
      <rect x="3" y="3" width="34" height="72" rx="11" fill="#02665e" />
      <path d="M9 25q11-7 22 0l-2.5 9q-8.500-3-17 0z" fill="#cfe6de" /><path d="M10 62q10 5 20 0l-2-7q-8 2.500-16 0z" fill="#cfe6de" />
      <rect x="11" y="35" width="18" height="19" rx="4" fill="#03786f" />
      <path d="M8 9.500q2-3 6-3.500M32 9.500q-2-3-6-3.500" fill="none" stroke="#f5d58a" strokeWidth="2.500" strokeLinecap="round" />
    </svg>
  );
}

export function ServicesStep({
  isVisible,
  sectionRef,
  currentStep,
  goToPreviousStep,
  goToNextStep,
  services,
  setServices,
  propertyType,
  propertyLatitude,
  propertyLongitude,
  numOrEmpty,
  nearbyFacilities,
  setNearbyFacilities,
  monthly = false,
}: {
  isVisible: boolean;
  sectionRef: (el: HTMLElement | null) => void;
  currentStep: number;
  goToPreviousStep: () => void;
  goToNextStep: () => void;
  services: any;
  setServices: (updater: (prev: any) => any) => void;
  propertyType: string;
  propertyLatitude: number | "";
  propertyLongitude: number | "";
  numOrEmpty: (v: any) => number | "";
  nearbyFacilities: any[];
  setNearbyFacilities: (updater: (prev: any[]) => any[]) => void;
  /** Long stay: parking by the month and facilities a tenant lives with. */
  monthly?: boolean;
}) {
  const [showMoreServices, setShowMoreServices] = useState(false);
  const hotelStyle = HOTEL_TYPES.has(propertyType);
  const priorityKeys = hotelStyle ? HOTEL_PRIORITY : HOME_PRIORITY;
  const priorityGroups = SERVICE_GROUPS.map((group) => ({ ...group, items: group.items.filter((item) => priorityKeys.has(item.key)) })).filter((group) => group.items.length > 0);
  const moreGroups = SERVICE_GROUPS.map((group) => ({ ...group, items: group.items.filter((item) => !priorityKeys.has(item.key)) })).filter((group) => group.items.length > 0);
  const onSiteCount = useMemo(() => {
    const s: any = services || {};
    return SERVICE_GROUPS.reduce((sum, g) => sum + g.items.filter((i) => !!s[i.key]).length, 0) + (s.breakfastIncluded || s.breakfastAvailable ? 1 : 0);
  }, [services]);
  // What is behind "More services", so the owner knows whether to open it.
  const moreItems = moreGroups.flatMap((group) => group.items);
  const moreTotal = moreItems.length + (!hotelStyle ? 1 : 0);
  const morePreview = moreItems.slice(0, 3).map((item) => item.label).join(", ");
  const moreCount = moreGroups.reduce((sum, group) => sum + group.items.filter((item) => !!services?.[item.key]).length, 0) + (!hotelStyle && (services?.breakfastIncluded || services?.breakfastAvailable) ? 1 : 0);
  const breakfastChoice = services?.breakfastIncluded ? "included" : services?.breakfastAvailable ? "extra" : "none";

  useEffect(() => {
    if (services?.breakfastIncluded && services?.breakfastAvailable) {
      setServices((previous: any) => ({ ...previous, breakfastAvailable: false }));
    }
  }, [services?.breakfastIncluded, services?.breakfastAvailable, setServices]);

  const breakfastPicker = (
    <AskRow name="Breakfast">
      <Choices label="Breakfast" value={breakfastChoice} onChange={(value) => setServices((previous: any) => ({ ...previous, breakfastIncluded: value === "included", breakfastAvailable: value === "extra" }))}
        options={[{ v: "none", label: "Not offered", Icon: Ban }, { v: "included", label: "In the nightly price", Icon: Coffee }, { v: "extra", label: "For an extra charge", Icon: Wallet }]} />
    </AskRow>
  );

  const renderGroups = (groups: typeof SERVICE_GROUPS) => <Columns count={groups.length}>{groups.map((group) => (
    <AskRow key={group.label} name={group.label}>
      <div className={css.taps} role="group" aria-label={group.label}>
        {group.items.map(({ key, label, hint, Icon }) => {
          const on = !!services?.[key];
          return <label key={key} className={css.tap} data-on={on || undefined} title={hint}>
            <input type="checkbox" checked={on} onChange={(event) => setServices((previous: any) => ({ ...previous, [key]: event.target.checked }))} />
            {on ? <Check aria-hidden /> : <Icon aria-hidden />}{label}
          </label>;
        })}
      </div>
    </AskRow>
  ))}</Columns>;

  const parking = services?.parking || "no";
  const parkingPrice = services?.parkingPrice;
  const parkingSpaces = Number(services?.parkingSpaces) || 1;
  const needsPrice = parking === "paid" && !(Number(parkingPrice) > 0);
  const parkingOptions = monthly ? PARKING_MONTHLY : PARKING;
  // Monthly listings price parking per month; the period is saved so it is shown right everywhere.
  const setParking = (patch: Record<string, unknown>) => setServices((s: any) => ({ ...s, ...patch, ...(monthly ? { parkingPeriod: "month" } : { parkingPeriod: undefined }) }));
  const homeFacilityCount = HOME_FACILITY_GROUPS.reduce((sum, g) => sum + g.items.filter((i) => !!services?.[i.key]).length, 0);

  return (
    <AddPropertySection as="section" sectionRef={sectionRef} isVisible={isVisible} className="add-property-step-surface">
      {isVisible && (
        <div className="w-full">
          <div className="ap-step-ground">
            {/* ---------------------------------------------------------------
                1. Parking
               --------------------------------------------------------------- */}
            <section className="ap-card">
              <header className="ap-card-head">
                <span className="ap-card-head-no">1</span>
                <div className="ap-card-head-copy">
                  <h3 className="ap-card-title">{monthly ? "Parking for the tenant" : "Parking"}</h3>
                  <p className="ap-card-sub">{monthly ? "Can the tenant park a car at the home every day?" : "Can guests park at the property?"}</p>
                </div>
                <span className={`ap-card-tag${parking === "no" || needsPrice ? " is-todo" : ""}`}>
                  {parking === "no" ? (
                    "None"
                  ) : needsPrice ? "Price needed" : (
                    <>
                      <Check className="h-3.5 w-3.5" aria-hidden />
                      {parking === "free"
                        ? (monthly ? `In the rent${parkingSpaces > 1 ? `, ${parkingSpaces} cars` : ""}` : "Free")
                        : Number(parkingPrice) > 0
                          ? `TZS ${Number(parkingPrice).toLocaleString("en-US")} a ${monthly ? "month" : "day"}`
                          : "Paid"}
                    </>
                  )}
                </span>
              </header>
              <div className={css.rows}>
               <div className={monthly && parking !== "no" ? css.split : undefined}>
                <div className={!monthly && parking === "paid" ? css.columns : undefined} data-count={2}>
                <AskRow name={monthly ? "Who pays for it" : "Can guests park?"}>
                  <Choices label="Parking" value={parking} options={parkingOptions} onChange={(v) => setParking({ parking: v })} />
                </AskRow>
                {parking === "paid" ? (
                  <AskRow name={monthly ? "Price each month" : "Price a day"} note={monthly && parkingSpaces > 1 ? "For all spaces" : undefined}>
                    <div className={css.price}>
                      <div className={`ap-price${Number(parkingPrice) > 0 ? " is-set" : ""}`}>
                        <span className="ap-price-unit">TZS</span>
                        <input type="text" inputMode="numeric" autoFocus data-field-focus="" aria-label={monthly ? "Parking price each month in TZS" : "Parking price a day in TZS"} placeholder={monthly ? "30,000" : "5,000"}
                          value={parkingPrice === "" || parkingPrice == null ? "" : Number(parkingPrice).toLocaleString("en-US")}
                          onChange={(e) => setParking({ parkingPrice: numOrEmpty(e.target.value.replace(/[^0-9]/g, "")) })} />
                      </div>
                    </div>
                    {monthly ? <p className={css.hint}>The tenant pays you, with the rent. NoLSAF does not collect it.</p> : null}
                  </AskRow>
                ) : null}
                {monthly && parking !== "no" ? (
                    <AskRow name="Kind of parking">
                      <Choices label="Kind of parking" value={services?.parkingCovered ? "covered" : "open"} onChange={(v) => setParking({ parkingCovered: v === "covered" })}
                        options={[{ v: "open", label: "Open", Icon: Sun }, { v: "covered", label: "Under a roof", Icon: Warehouse }]} />
                    </AskRow>
                ) : null}
                </div>
                {monthly && parking !== "no" ? (
                  <div className={css.picture}>
                    <AskRow name="Spaces for the tenant" note="Tap the last space they get">
                      <div className={css.lot} data-covered={services?.parkingCovered || undefined}>
                        {services?.parkingCovered ? <CarportRoof /> : null}
                        <div className={css.bays} role="radiogroup" aria-label="Parking spaces">
                          {[1, 2, 3, 4, 5, 6].map((count) => (
                            <button key={count} type="button" role="radio" aria-checked={parkingSpaces === count} aria-label={`${count} car${count === 1 ? "" : "s"}`} className={css.bay} onClick={() => setParking({ parkingSpaces: count })}>
                              {count <= parkingSpaces ? <ParkedCar /> : count}
                            </button>
                          ))}
                        </div>
                        <div className={css.lane} aria-hidden />
                      </div>
                      <p className={css.said}>Tenants read: <b>{`${services?.parkingCovered ? "Covered parking" : "Open parking"} for ${parkingSpaces} car${parkingSpaces === 1 ? "" : "s"}, ${parking === "free" ? "included in the rent" : Number(parkingPrice) > 0 ? `TZS ${Number(parkingPrice).toLocaleString("en-US")} a month` : "extra each month"}.`}</b></p>
                    </AskRow>
                  </div>
                ) : null}
               </div>
              </div>
            </section>

            {/* On-site services suggested for this property type; every other service remains available. */}
            <section className="ap-card">
              <header className="ap-card-head">
                <span className="ap-card-head-no">2</span>
                <div className="ap-card-head-copy">
                  <h3 className="ap-card-title">{monthly ? "Shared facilities" : "On-site services"}</h3>
                  <p className="ap-card-sub">{monthly ? "What the tenant can use in the compound. The home itself is set in Rooms." : `Select services guests can use at this ${propertyType ? propertyType.toLowerCase() : "property"}.`}</p>
                </div>
                {(monthly ? homeFacilityCount : onSiteCount) > 0 ? (
                  <span className="ap-card-tag">
                    <Check className="h-3.5 w-3.5" aria-hidden />
                    {monthly ? homeFacilityCount : onSiteCount} selected
                  </span>
                ) : (
                  <span className="ap-card-tag is-todo">Optional</span>
                )}
              </header>

              <div className={css.rows}>
              {monthly ? renderGroups(HOME_FACILITY_GROUPS) : <>
              {hotelStyle ? breakfastPicker : null}
              {renderGroups(priorityGroups)}
              <div className="ap-service-more">
                <button type="button" className={`ap-service-more-toggle${showMoreServices ? " is-open" : ""}`} aria-expanded={showMoreServices} onClick={() => setShowMoreServices((value) => !value)}>
                  <span className="ap-service-more-ico" aria-hidden><Plus className="h-4 w-4" /></span>
                  <span className="ap-service-more-copy">
                    <strong>{showMoreServices ? "Fewer services" : "More services"}</strong>
                    <small>{showMoreServices ? "Hide the extra list" : `${moreTotal} more to choose from${morePreview ? `, like ${morePreview}` : ""}`}</small>
                  </span>
                  {moreCount > 0 ? <span className="ap-service-more-badge"><Check className="h-3.5 w-3.5" aria-hidden />{moreCount} selected</span> : null}
                  <ChevronDown className="ap-service-more-chev h-4 w-4" aria-hidden />
                </button>
                {showMoreServices ? <div className="ap-service-more-content">{!hotelStyle ? breakfastPicker : null}{renderGroups(moreGroups)}</div> : null}
              </div>
              </>}
              </div>
              {services?.nearbyMall ? <div className="ap-service-legacy-mall"><span>“Mall nearby” was saved in the old service list. Add the named mall under Nearby places, then clear this old flag.</span><button type="button" onClick={() => setServices((previous: any) => ({ ...previous, nearbyMall: false }))}>Clear old flag</button></div> : null}
            </section>

            {/* ---------------------------------------------------------------
                3. Nearby places
               --------------------------------------------------------------- */}
            <NearbyPlacesCard places={nearbyFacilities as any} setPlaces={setNearbyFacilities as any} propertyLatitude={propertyLatitude} propertyLongitude={propertyLongitude} monthly={monthly} />
          </div>
        </div>
      )}

      {isVisible && (
        <StepFooter
          onPrev={goToPreviousStep}
          onNext={goToNextStep}
          prevDisabled={currentStep <= 0}
          nextDisabled={currentStep >= 6}
        />
      )}
    </AddPropertySection>
  );
}
