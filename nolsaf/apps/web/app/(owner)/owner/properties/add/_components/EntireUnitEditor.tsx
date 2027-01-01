import { useEffect, useMemo, useState, type CSSProperties, type ReactNode } from "react";
import { NightlyPriceDialog } from "./NightlyPriceDialog";
import { InfoTip } from "./InfoTip";
import { UnitFloors } from "./UnitFloors";
import { floorAnswer, floorsAnswered, floorWords } from "@/lib/unitFloors";
import { SupplyRow, SupplySplit } from "./SupplySplit";
import split from "./supply-split.module.css";
import { BedDouble, BedSingle, Banknote, Building2, Check, ChevronDown, Copy, DoorClosed, KeyRound, Layers, Minus, Plus, Pencil, Trash2, Users } from "lucide-react";
import { RoomPhotoSlots } from "./RoomPhotoSlots";
import { roomPhotoPending, unitPhotoCoverage, type PhotoArea } from "@/lib/photoAreas";
import payout from "@/components/owner-payouts/owner-payouts.module.css";
import { LONG_STAY_BATHROOM_FEATURES, LONG_STAY_BATHROOM_SUPPLIES, LONG_STAY_HOME_FURNISHINGS, LONG_STAY_KITCHEN_APPLIANCES, WATER_HEATER, bedsRequired, couldBeFurnished, declaredGuestCapacity, firstIncompleteBedroomIndex, hasCompleteBedrooms, isLongStaySuppliedFurnishing, isMainItem, furnishingGap, monthlyBathroomItems, monthlyRoomAmenities, openBedroomAnswers, supplyAnswers, type BedKey, type BedroomLayout, type Furnishing, type SupplyKey } from "@/lib/listingInventory";

const BED_TYPES: Array<{ key: BedKey; label: string; size: string }> = [
  { key: "twin", label: "Twin", size: "99 × 191 cm" },
  { key: "full", label: "Full", size: "137 × 191 cm" },
  { key: "queen", label: "Queen", size: "152 × 203 cm" },
  { key: "king", label: "King", size: "193 × 203 cm" },
];
const KITCHEN_TYPES = ["Private kitchen", "Kitchenette", "Shared kitchen"];
const KITCHEN_EQUIPMENT = ["Cooking allowed", "Stove", "Oven", "Refrigerator", "Cookware", "Dishes and cutlery", "Dining table", "Microwave", "Electric kettle"];
const KITCHEN_CHOICES = [
  { value: "", label: "No kitchen", detail: "No kitchen access" },
  { value: "Private kitchen", label: "Private kitchen", detail: "Only for this unit" },
  { value: "Kitchenette", label: "Kitchenette", detail: "Compact kitchen area" },
  { value: "Shared kitchen", label: "Shared kitchen", detail: "Shared with others" },
];
const LIVING_AMENITIES = ["Washing machine", "Balcony", "Private entrance", "Barbecue area", "Garden or courtyard"];

/**
 * A home rented for months is described the way a tenant judges a place to
 * live: the rooms, the kitchen, water and power, security and the
 * surroundings, not hotel extras like a phone or a coffee maker.
 */
const HOME_KITCHEN_CHOICES = [
  { value: "Private kitchen", label: "Full kitchen", detail: "Room to cook every day" },
  { value: "Kitchenette", label: "Kitchenette", detail: "A compact cooking corner" },
  { value: "", label: "No kitchen", detail: "No place to cook" },
];
const KITCHEN_FIXTURES = ["Kitchen cupboards", "Sink and worktop"];
const FIXED_FITTINGS = ["Built-in wardrobes", "Curtain rails", "Air conditioning", "Ceiling fans", WATER_HEATER];
const HOME_SPACES = ["Sitting room", "Dining area", "Balcony", "Store room", "Laundry area", "Servant quarter (DSQ)", "Private entrance", "Garden or courtyard"];
const HOME_GROUPS: Array<{ title: string; hint?: string; items: string[] }> = [
  { title: "Water, power and connectivity", items: ["Running water", "Water tank", "Borehole", "Own water meter", "Own LUKU meter", "Backup generator", "Solar power", "Fibre internet ready"] },
  { title: "Security", hint: "The guard is set in Services", items: ["Gated compound", "CCTV", "Burglar bars", "Electric fence", "Alarm system"] },
  { title: "Outside and around", hint: "Parking is set in Services", items: ["All-weather road", "Near public transport", "Near shops", "Rubbish collection"] },
];
const HOME_ITEMS = HOME_GROUPS.flatMap((g) => g.items);
export const UNIT_AMENITY_ITEMS = Array.from(new Set([
  ...KITCHEN_TYPES, ...KITCHEN_EQUIPMENT, ...LIVING_AMENITIES, ...KITCHEN_FIXTURES, ...FIXED_FITTINGS, ...HOME_SPACES,
  ...LONG_STAY_HOME_FURNISHINGS, ...LONG_STAY_KITCHEN_APPLIANCES, ...HOME_ITEMS, "Wardrobes",
]));

function FeatureDrawer({ title, summary, children, initiallyOpen = false }: {
  title: string;
  summary: string;
  children: ReactNode;
  initiallyOpen?: boolean;
}) {
  return (
    <details className="ap-feature-drawer" open={initiallyOpen}>
      <summary>
        <span className="ap-feature-node" aria-hidden />
        <strong>{title}</strong>
        <span className="ap-feature-summary">{summary}</span>
        <ChevronDown className="ap-feature-chevron" aria-hidden />
      </summary>
      <div className="ap-feature-content">{children}</div>
    </details>
  );
}

function featureCount(items: readonly string[], selected: string[]) {
  return items.filter(item => selected.includes(item)).length;
}

export function EntireUnitEditor({
  unitsMode = false, propertyType = "", setRoomType, roomsCount, setRoomsCount,
  roomType, bedrooms, setBedrooms,
  roomDescription, setRoomDescription, bathItems, setBathItems,
  otherAmenities, setOtherAmenities, otherAmenitiesText, setOtherAmenitiesText,
  tenantBrings, setTenantBrings,
  roomImages, roomPhotoAreas, setRoomPhotoArea, onPickRoomImages, setRoomImages, roomImageSaved, setRoomImageSaved,
  roomImageUploading, setRoomImageUploading, pricePerNight, setPricePerNight,
  commissionPercent,
  pricingMode, setPricingMode, includedGuests, setIncludedGuests, extraGuestFee, setExtraGuestFee,
  addRoomType, editingRoomIndex, onEditRoom, onRemoveRoom, onCancelRoomEdit,
  definedRooms, bathOptions, sharedOptions, monthly = false, furnishing = null,
  showSavedLayouts = true, totalFloors = 1, roomFloors = [], roomFloorDistribution = {}, onFloors,
}: {
  /** Floors in the building; the floor is asked from two up. */
  totalFloors?: number; roomFloors?: number[]; roomFloorDistribution?: Record<number, number>;
  onFloors?: (floors: number[], spread: Record<number, number>) => void;
  /** Separate units: several unit types, each with its own count of identical units. */
  unitsMode?: boolean;
  /** Property type, used to suggest a name such as "2-bedroom apartment". */
  propertyType?: string;
  setRoomType?: (value: string) => void;
  roomsCount?: number | "";
  setRoomsCount?: (value: number | "") => void;
  roomType: string;
  bedrooms: BedroomLayout[]; setBedrooms: (value: BedroomLayout[]) => void;
  roomDescription: string; setRoomDescription: (value: string) => void;
  bathItems: string[]; setBathItems: (value: string[]) => void;
  otherAmenities: string[]; setOtherAmenities: (value: string[]) => void;
  otherAmenitiesText: string; setOtherAmenitiesText: (value: string) => void;
  /** Semi-furnished: the main items the tenant brings, bedrooms aside. */
  tenantBrings: SupplyKey[]; setTenantBrings: (value: SupplyKey[]) => void;
  roomImages: string[]; onPickRoomImages: (files: FileList, area?: PhotoArea) => void;
  roomPhotoAreas: Record<string, PhotoArea>; setRoomPhotoArea: (src: string, area: PhotoArea) => void;
  setRoomImages: (updater: (prev: string[]) => string[]) => void;
  roomImageSaved: boolean[]; setRoomImageSaved: (updater: (prev: boolean[]) => boolean[]) => void;
  roomImageUploading: boolean[]; setRoomImageUploading: (updater: (prev: boolean[]) => boolean[]) => void;
  pricePerNight: number | ""; setPricePerNight: (value: number | "") => void;
  commissionPercent: number | null;
  pricingMode: "FLAT" | "EXTRA_GUEST"; setPricingMode: (value: "FLAT" | "EXTRA_GUEST") => void;
  includedGuests: number | ""; setIncludedGuests: (value: number | "") => void;
  extraGuestFee: number | ""; setExtraGuestFee: (value: number | "") => void;
  addRoomType: () => void; editingRoomIndex: number | null;
  onEditRoom: (index: number) => void; onRemoveRoom: (index: number) => void;
  onCancelRoomEdit: () => void; definedRooms: any[];
  bathOptions: string[]; sharedOptions: string[];
  /** Long stay: the home is let by the month, so there is no nightly price here. */
  monthly?: boolean;
  furnishing?: Furnishing | null;
  showSavedLayouts?: boolean;
}) {
  const [openBedroom, setOpenBedroom] = useState(0);
  // The nightly price is edited in a popup card; the section only shows the result.
  const [priceOpen, setPriceOpen] = useState(false);
  const guestCapacity = useMemo(() => declaredGuestCapacity(bedrooms), [bedrooms]);
  const kitchenType = KITCHEN_TYPES.find((item) => otherAmenities.includes(item)) ?? "";
  // Long stay speaks of a home and the people living there; nightly speaks of a unit and its guests.
  const people = monthly ? "people" : "guests";
  const kitchenChoices = monthly ? HOME_KITCHEN_CHOICES : KITCHEN_CHOICES;
  const unfurnished = monthly && furnishing === "UNFURNISHED";
  const semi = monthly && furnishing === "SEMI";
  const kitchenEquipment = KITCHEN_EQUIPMENT.filter(item => item !== "Cooking allowed");
  const suppliedFurnishings = Array.from(new Set([
    ...LONG_STAY_HOME_FURNISHINGS,
    ...(kitchenType ? LONG_STAY_KITCHEN_APPLIANCES : []),
    ...otherAmenities.filter(isLongStaySuppliedFurnishing),
  ]));
  useEffect(() => {
    if (kitchenType && !otherAmenities.includes("Cooking allowed")) setOtherAmenities([...otherAmenities, "Cooking allowed"]);
  }, [kitchenType, otherAmenities, setOtherAmenities]);
  const requireBeds = !monthly || bedsRequired(furnishing);
  const layout = { bookingMode: "ENTIRE_UNIT", bedrooms: unfurnished ? [] : bedrooms, tenantBrings, otherAmenities: [...otherAmenities, ...otherAmenitiesText.split(",")] };
  const furnishingNeed = monthly ? furnishingGap(layout, furnishing) : null;
  // The shared main items, counted for the drawer: bedrooms answer for themselves.
  const sharedAnswers = semi ? supplyAnswers(layout).filter(answer => answer.bedroom == null) : [];
  const sharedOpen = sharedAnswers.filter(answer => !answer.stays && !answer.brings).length;
  const otherSupplied = semi ? suppliedFurnishings.filter(item => !isMainItem(item) || (item === "Oven" && otherAmenities.includes("Stove"))) : suppliedFurnishings;
  const incompleteBedroom = firstIncompleteBedroomIndex(bedrooms, requireBeds, semi);
  const completedBedrooms = bedrooms.filter((bedroom) => firstIncompleteBedroomIndex([bedroom], requireBeds, semi) === -1).length;
  const bedroomsComplete = bedrooms.length > 0 && completedBedrooms === bedrooms.length;
  const selectedBedroomIndex = Math.max(0, Math.min(openBedroom, bedrooms.length - 1));
  const selectedBedroom = bedrooms[selectedBedroomIndex];
  const selectedBedroomName = selectedBedroom?.name.trim() || `Bedroom ${selectedBedroomIndex + 1}`;
  const pricingComplete = pricingMode === "FLAT" || (Number.isInteger(Number(includedGuests)) && Number(includedGuests) >= 1 && Number(includedGuests) < guestCapacity && Number(extraGuestFee) > 0);
  const unitCount = Number(roomsCount) || 0;
  const photosUploading = monthly && roomImages.some((src, index) => roomPhotoPending(src, roomImageUploading[index]));
  const photosReady = monthly ? !photosUploading && unitPhotoCoverage(roomImages, roomPhotoAreas, roomImageUploading).ready : roomImages.length >= 3;
  const floorsOk = floorsAnswered({ units: unitsMode, count: unitCount, total: totalFloors, floors: roomFloors, spread: roomFloorDistribution });
  const canSave = floorsOk && roomType.trim().length > 0 && hasCompleteBedrooms(bedrooms, requireBeds, semi) && !furnishingNeed && photosReady && (monthly || (Number(pricePerNight) >= 5000 && pricingComplete)) && (!unitsMode || unitCount >= 1);
  // Entire place: one unit, so the form closes once it is saved. Separate units:
  // the form stays open for the next unit type.
  const hasSavedUnit = !unitsMode && definedRooms.length > 0 && editingRoomIndex === null;
  const unitName = roomType.trim() || "unit";
  const layoutTitle = editingRoomIndex !== null ? "Edit this layout" : definedRooms.length > 0 ? "Add another layout" : "Unit layout";
  const connectedLayout = monthly && unitsMode;
  const featuresChosen = otherAmenities.filter(item => item !== "Cooking allowed").length + bathItems.length + otherAmenitiesText.split(",").filter(item => item.trim()).length;
  // Separate units add a "Unit type" card first, so the other cards shift by one.
  const n = (base: number) => (unitsMode ? base + 1 : base);

  // A unit always exists once you describe one: start the count at 1.
  useEffect(() => {
    if (unitsMode && (roomsCount === "" || roomsCount === undefined || Number(roomsCount) < 1)) setRoomsCount?.(1);
  }, [unitsMode, roomsCount, setRoomsCount]);

  // Names guests understand, built from what the owner lists. The first one
  // follows the bedrooms set below, so the name and the layout agree.
  const placeWord = (propertyType && propertyType !== "Other" ? propertyType : "Apartment").toLowerCase();
  const nameSuggestions = Array.from(new Set([
    bedrooms.length > 0 ? `${bedrooms.length}-bedroom ${placeWord}` : "",
    `Studio ${placeWord}`,
    `1-bedroom ${placeWord}`,
    `2-bedroom ${placeWord}`,
    `3-bedroom ${placeWord}`,
    "Penthouse",
  ].filter(Boolean))).slice(0, 5);

  // The name and the bedrooms describe the same unit, so they must agree.
  const namedBedrooms = (() => {
    const match = roomType.match(/(\d+)\s*-?\s*bed(room)?/i);
    return match ? Number(match[1]) : /\bstudio\b/i.test(roomType) ? 0 : null;
  })();
  const nameMismatch = unitsMode && namedBedrooms !== null && namedBedrooms > 0 && namedBedrooms !== bedrooms.length;
  const matchingName = `${bedrooms.length}-bedroom ${placeWord}`;
  const updateBedroom = (index: number, next: BedroomLayout) => {
    setOpenBedroom(index);
    setBedrooms(bedrooms.map((room, i) => i === index ? next : room));
  };
  const removeBedroom = (index: number) => {
    setBedrooms(bedrooms.filter((_, i) => i !== index));
    setOpenBedroom(selectedBedroomIndex >= index ? Math.max(0, selectedBedroomIndex - 1) : selectedBedroomIndex);
  };
  const addBedroom = () => {
    if (incompleteBedroom >= 0) {
      setOpenBedroom(incompleteBedroom);
      window.setTimeout(() => document.getElementById(`bedroom-panel-${incompleteBedroom}`)?.scrollIntoView({ behavior: "smooth", block: "center" }), 0);
      return;
    }
    const newIndex = bedrooms.length;
    setOpenBedroom(newIndex);
    setBedrooms([...bedrooms, { name: `Bedroom ${newIndex + 1}`, beds: { twin: 0, full: 0, queen: 0, king: 0 }, sleeps: 0 }]);
    window.setTimeout(() => document.getElementById(`bedroom-${newIndex}`)?.focus(), 0);
  };
  const toggle = (list: string[], setList: (value: string[]) => void, item: string) =>
    setList(list.includes(item) ? list.filter((value) => value !== item) : [...list, item]);

  // Same as previous: copy the amenities of the last saved unit type.
  const previousUnit = unitsMode ? definedRooms.filter((_, index) => index !== editingRoomIndex).at(-1) : undefined;
  // What the lists held before copying, so Undo copy puts them back exactly.
  const [copySnapshot, setCopySnapshot] = useState<{ other: string[]; bath: string[]; text: string; brings: SupplyKey[] } | null>(null);
  useEffect(() => { setCopySnapshot(null); }, [definedRooms.length, editingRoomIndex]);
  const undoCopy = () => {
    if (!copySnapshot) return;
    setOtherAmenities(copySnapshot.other);
    setBathItems(copySnapshot.bath);
    setOtherAmenitiesText(copySnapshot.text);
    setTenantBrings(copySnapshot.brings);
    setCopySnapshot(null);
  };
  const copyFrom = (unit: any) => {
    setCopySnapshot({ other: otherAmenities, bath: bathItems, text: otherAmenitiesText, brings: tenantBrings });
    if (semi) setTenantBrings(Array.isArray(unit?.tenantBrings) ? unit.tenantBrings : []);
    const known = new Set([...UNIT_AMENITY_ITEMS, ...sharedOptions]);
    const amenities: string[] = Array.isArray(unit?.otherAmenities) ? unit.otherAmenities : [];
    const saved = monthly ? monthlyRoomAmenities(amenities, unfurnished) : amenities;
    setOtherAmenities(Array.from(new Set(saved.filter((item) => known.has(item)))));
    setOtherAmenitiesText(saved.filter((item) => !known.has(item)).join(", "));
    const bathroom = Array.isArray(unit?.bathItems) ? unit.bathItems : [];
    setBathItems(monthly ? monthlyBathroomItems(bathroom, unfurnished) : bathroom.filter((item: string) => bathOptions.includes(item)));
  };
  const renderChecks = (items: readonly string[], list: string[], setList: (value: string[]) => void, label?: string) => (
    <div className="ap-checks" role={label ? "group" : undefined} aria-label={label}>
      {items.map(item => <label key={item} className={`ap-check${list.includes(item) ? " is-on" : ""}`}>
        <input type="checkbox" className="sr-only" checked={list.includes(item)} onChange={() => toggle(list, setList, item)} />
        <span>{item}</span>
      </label>)}
    </div>
  );
  const renderGroup = (title: string, items: readonly string[], list: string[], setList: (value: string[]) => void) => (
    <div>
      <span className="ap-label">{title}</span>
      {renderChecks(items, list, setList, title)}
    </div>
  );
  const renderDrawer = (title: string, items: readonly string[], list: string[], setList: (value: string[]) => void, hint?: string) => (
    <FeatureDrawer key={title} title={title} summary={`${featureCount(items, list)} selected`}>
      {hint && <p className={payout.soft}>{hint}</p>}
      {renderChecks(items, list, setList, title)}
    </FeatureDrawer>
  );
  const kitchenOptions = (
    <div className="ap-kitchen-choices" role="radiogroup" aria-label={monthly ? "Kitchen type" : "Kitchen access"}>
      {kitchenChoices.map(({ value, label, detail }) => <label key={label} className={`ap-kitchen-choice${kitchenType === value ? " is-on" : ""}`}>
        <input type="radio" className="sr-only" name="unit-kitchen-type" value={value} checked={kitchenType === value} onChange={() => {
          const kitchenOnly = monthly ? [...KITCHEN_FIXTURES, ...LONG_STAY_KITCHEN_APPLIANCES] : KITCHEN_EQUIPMENT;
          const kept = otherAmenities.filter(item => !KITCHEN_TYPES.includes(item) && item !== "Cooking allowed" && (value || !kitchenOnly.includes(item)));
          setOtherAmenities(value ? [...kept, value, "Cooking allowed"] : kept);
        }} />
        <span className="ap-kitchen-choice-copy"><strong>{label}</strong><small>{detail}</small></span>
        <span className="ap-kitchen-choice-mark" aria-hidden>{kitchenType === value && <Check className="h-3.5 w-3.5" />}</span>
      </label>)}
    </div>
  );
  const descriptionField = (
    <div className="mt-4">
      <label className="ap-label" htmlFor="unit-description">{unitsMode ? `Describe one ${unitName}` : monthly ? "Describe the home" : "Describe the whole place"}</label>
      <textarea id="unit-description" className="ap-input ap-textarea" rows={3} value={roomDescription} onChange={(event) => setRoomDescription(event.target.value)} placeholder={monthly ? "The neighbourhood, which floor, light and air, the compound, and why it is a good place to live" : "Layout, living areas, privacy and what guests can use"} />
    </div>
  );
  const layoutHelp = (
    <InfoTip label="What is a layout?" title="What is a layout?">
      <div className="it-rows">
        <div className="it-row"><span className="it-ico"><Layers className="h-4 w-4" /></span><div><strong>Same rooms, one layout</strong><span>4 identical flats? Add once, set 4 units.</span></div></div>
        <div className="it-row"><span className="it-ico"><Plus className="h-4 w-4" /></span><div><strong>Different rooms, new layout</strong><span>A penthouse gets its own.</span></div></div>
        <div className="it-row"><span className="it-ico"><KeyRound className="h-4 w-4" /></span><div><strong>{monthly ? "One lease, one unit" : "Guests book one unit"}</strong><span>The other units stay available.</span></div></div>
      </div>
      <div className="it-example" aria-label="Example: 4 two-bedroom flats and 1 penthouse make 2 layouts and 5 units">
        <span className="it-chip">2-bedroom flat <b>×4</b></span>
        <span className="it-chip">Penthouse <b>×1</b></span>
        <span className="it-sum">= 2 layouts, 5 units</span>
      </div>
    </InfoTip>
  );

  const unitNameFields = (
      <div className={connectedLayout ? "ap-card-body ap-rental-card ap-layout-card" : "ap-card-body"}>
        <div className={connectedLayout ? "ap-layout-columns" : "ap-unit-type-grid"}>
          <div className="min-w-0">
            <label className="ap-label" htmlFor="unit-type-name">{connectedLayout ? "Name tenants will see" : "Name guests will see"} <span className="text-[#9d4031]">*</span></label>
            <div className={connectedLayout ? "ap-layout-name-control" : undefined}>
              <input id="unit-type-name" className={`ap-input${roomType.trim() ? " is-set" : ""}`} aria-describedby={connectedLayout && nameMismatch ? "unit-name-note" : undefined} maxLength={100} value={roomType} onChange={(event) => setRoomType?.(event.target.value)} placeholder={nameSuggestions[0] || "e.g. 2-bedroom apartment"} />
              {connectedLayout && <select className="ap-layout-suggestions" aria-label="Suggested layout names" value="" onChange={(event) => setRoomType?.(event.target.value)}>
                <option value="" disabled>Suggestions</option>
                {nameSuggestions.map(name => <option key={name} value={name}>{name}</option>)}
              </select>}
            </div>
            {!monthly && <div className="ap-unit-name-chips" role="group" aria-label="Suggested names">
              {nameSuggestions.map((name) => <button key={name} type="button" aria-pressed={roomType.trim() === name} className={`ap-unit-name-chip${roomType.trim() === name ? " is-on" : ""}`} onClick={() => setRoomType?.(name)}>{name}</button>)}
            </div>}
            {nameMismatch ? (
              <p id={monthly ? "unit-name-note" : undefined} className="ap-unit-mismatch" role="status">
                {monthly ? `Name says ${namedBedrooms}. Layout has ${bedrooms.length} bedroom${bedrooms.length === 1 ? "" : "s"}.` : `The name says ${namedBedrooms} bedroom${namedBedrooms === 1 ? "" : "s"}, but ${bedrooms.length} ${bedrooms.length === 1 ? "is" : "are"} set below.`}
                <button type="button" onClick={() => setRoomType?.(matchingName)}>Use “{matchingName}”</button>
              </p>
            ) : null}
          </div>
          <div className="min-w-0">
            <label className="ap-label" htmlFor="unit-type-count">{connectedLayout ? "Identical units" : "Units with this layout"}</label>
            <div className={`ap-stepper${unitCount >= 1 ? " is-set" : ""}`}>
              <button type="button" className="ap-step-btn" aria-label="One fewer unit" disabled={unitCount <= 1} onClick={() => setRoomsCount?.(Math.max(1, unitCount - 1))}><Minus className="h-4 w-4" /></button>
              <input id="unit-type-count" type="text" inputMode="numeric" value={roomsCount ?? ""} placeholder="1" onChange={(event) => { const raw = event.target.value.replace(/[^0-9]/g, "").slice(0, 3); setRoomsCount?.(raw ? Math.max(1, Number(raw)) : ""); }} />
              <button type="button" className="ap-step-btn is-plus" aria-label="One more unit" disabled={unitCount >= 999} onClick={() => setRoomsCount?.(unitCount + 1)}><Plus className="h-4 w-4" /></button>
            </div>
            {!monthly && <p className="ap-unit-count-hint">
              {unitCount <= 1
                ? "Just this one. If other units look exactly the same, add them here."
                : `${unitCount} units look the same. Guests book one at a time, so ${unitCount} separate bookings fit on the same night.`}
            </p>}
          </div>
        </div>
        {connectedLayout && unitCount >= 1 && <div className="ap-unit-doors">
          <span className="ap-unit-doors-row" aria-hidden>
            {Array.from({ length: Math.min(unitCount, 12) }, (_, index) => <i key={index}><DoorClosed /></i>)}
            {unitCount > 12 && <b>+{unitCount - 12}</b>}
          </span>
          <p>{unitCount === 1 ? "One unit, one lease. If others look exactly the same, add them here." : `${unitCount} units look the same. Describe one and all ${unitCount} are set, each with its own lease.`}</p>
        </div>}
      </div>
  );
  // What the first unfinished bedroom still lacks, shown as short chips.
  const pendingBedroom = incompleteBedroom >= 0 ? bedrooms[incompleteBedroom] : undefined;
  const bedroomNeeds = pendingBedroom ? [
    !pendingBedroom.name.trim() ? "A name" : null,
    requireBeds && !BED_TYPES.some(bed => Number(pendingBedroom.beds[bed.key]) > 0) ? "A bed" : null,
    !(Number(pendingBedroom.sleeps) > 0) ? "How many people" : null,
    ...(semi ? openBedroomAnswers(pendingBedroom).map(key => key === "BED" ? pendingBedroom.bedStays ? "Which bed" : "Bed: stays or not" : "Wardrobe: stays or not") : []),
  ].filter((need): need is string => Boolean(need)) : [];

  const capacityField = selectedBedroom && (
    <div className="ap-bedroom-capacity">
      <div className="ap-bedroom-capacity-copy">
        <span className="ap-label">{monthly ? "People who can sleep here" : `How many ${people} can sleep here?`} <span className="text-[#9d4031]">*</span></span>
        {!monthly && <p className="ap-note">We add the bedroom capacities together.</p>}
      </div>
      <div className="ap-bedroom-quick-count" role="group" aria-label={`Capacity for ${selectedBedroom.name || `Bedroom ${selectedBedroomIndex + 1}`}`}>
        {[1, 2, 3, 4].map(count => <button key={count} type="button" className={Number(selectedBedroom.sleeps) === count ? "is-on" : ""} aria-pressed={Number(selectedBedroom.sleeps) === count} onClick={() => updateBedroom(selectedBedroomIndex, { ...selectedBedroom, sleeps: count })}>{count}</button>)}
        <label className="ap-bedroom-more-count">
          <span>Or type</span>
          <input type="text" inputMode="numeric" aria-label="Type bedroom capacity" value={selectedBedroom.sleeps || ""} placeholder="5+" onChange={(event) => {
            const raw = event.target.value.replace(/[^0-9]/g, "").slice(0, 2);
            updateBedroom(selectedBedroomIndex, { ...selectedBedroom, sleeps: raw ? Number(raw) : 0 });
          }} />
        </label>
      </div>
    </div>
  );

  const bedroomEditor = (
      <div className={monthly ? "ap-rental-card ap-bedroom-card" : "ap-card-body"}>
      <div className={monthly ? undefined : "ap-bedroom-workspace"}>
        <div className={monthly ? "ap-bedroom-scroll" : undefined}>
          <div className={monthly ? `${payout.road} ap-bedroom-road` : "ap-bedroom-list"} role="group"
            aria-label="Bedrooms" data-empty={monthly && !bedroomsComplete ? "" : undefined}
            style={monthly ? { "--stops": bedrooms.length + 1 } as CSSProperties : undefined}>
          {monthly ? <i className={payout.rail} aria-hidden /> : (
            <div className="ap-bedroom-list-heading"><strong>Bedrooms</strong><span>{completedBedrooms} of {bedrooms.length} complete</span></div>
          )}
          {bedrooms.map((bedroom, index) => {
            const bedsCount = unfurnished ? 0 : BED_TYPES.reduce((sum, bed) => sum + (Number(bedroom.beds[bed.key]) || 0), 0);
            const declared = Number.isInteger(Number(bedroom.sleeps)) && Number(bedroom.sleeps) > 0 ? Number(bedroom.sleeps) : 0;
            const ready = firstIncompleteBedroomIndex([bedroom], requireBeds, semi) === -1;
            const status = !bedroom.name.trim() ? "Name needed" : requireBeds && !bedsCount ? "Add a bed" : !declared ? "Set capacity" : semi && openBedroomAnswers(bedroom).length ? "Stays or not?" : unfurnished ? `Up to ${declared} ${people}` : bedsCount ? `${bedsCount} ${bedsCount === 1 ? "bed" : "beds"} · up to ${declared} ${people}` : `No bed supplied · up to ${declared} ${people}`;
            if (monthly) return (
              <button key={index} type="button" className={payout.stop} aria-pressed={selectedBedroomIndex === index}
                aria-controls="long-stay-bedroom-details" data-on={ready || undefined} onClick={() => setOpenBedroom(index)}>
                <i aria-hidden>{ready ? <Check /> : <BedDouble />}</i>
                <b>{bedroom.name.trim() || `Bedroom ${index + 1}`}</b>
                <span>{status}</span>
              </button>
            );
            return <div key={index} className={`ap-bedroom-list-row${selectedBedroomIndex === index ? " is-selected" : ""}`}>
              <button type="button" className="ap-bedroom-list-select" aria-current={selectedBedroomIndex === index ? "true" : undefined} onClick={() => setOpenBedroom(index)}><span className={`ap-bedroom-list-no${ready ? " is-ready" : ""}`}>{ready ? <Check className="h-3.5 w-3.5" aria-hidden /> : index + 1}</span><span className="ap-bedroom-list-copy"><strong>{bedroom.name.trim() || `Bedroom ${index + 1}`}</strong><small className={ready ? "" : "is-needed"}>{status}</small></span></button>
              {bedrooms.length > 1 && <button type="button" className="ap-bedroom-list-remove" aria-label={`Remove bedroom ${index + 1}`} onClick={() => removeBedroom(index)}><Trash2 className="h-4 w-4" /></button>}
            </div>;
          })}
          {monthly && <button type="button" className={`${payout.stop} ap-bedroom-next`} disabled={incompleteBedroom >= 0} aria-describedby={incompleteBedroom >= 0 ? "unit-bedroom-requirement" : undefined} onClick={addBedroom}>
            <i aria-hidden><Plus /></i>
            <b>Add bedroom</b>
            <span>{incompleteBedroom >= 0 ? `After Bedroom ${incompleteBedroom + 1}` : "If there is one more"}</span>
          </button>}
          </div>
        </div>
        {selectedBedroom && <div id={monthly ? "long-stay-bedroom-details" : undefined} className={monthly ? payout.part : undefined}>
          {monthly && <header className={payout.partTop}>
            <h4 className="ap-bedroom-detail-title">{selectedBedroomName}{unfurnished && <span>No beds supplied</span>}</h4>
            {bedrooms.length > 1 && <button type="button" className="ap-bedroom-remove" aria-label={`Remove ${selectedBedroomName}`} onClick={() => removeBedroom(selectedBedroomIndex)}><Trash2 aria-hidden /> Remove</button>}
          </header>}
          <div id={`bedroom-panel-${selectedBedroomIndex}`} className={monthly ? `ap-bedroom-fields${unfurnished ? " is-unfurnished" : ""}` : "ap-bedroom-editor"}>
          {!monthly && <div className="ap-bedroom-editor-head"><div><strong>Bedroom {selectedBedroomIndex + 1}</strong><span>Set the supplied beds and capacity for {people}.</span></div></div>}
          <div className="ap-bedroom-name">
            <label className="ap-label" htmlFor={`bedroom-${selectedBedroomIndex}`}>Bedroom name</label>
            <input id={`bedroom-${selectedBedroomIndex}`} className="ap-unit-bedroom-name-input" value={selectedBedroom.name} onChange={(event) => updateBedroom(selectedBedroomIndex, { ...selectedBedroom, name: event.target.value })} placeholder={`Bedroom ${selectedBedroomIndex + 1}`} />
          </div>
          {monthly && capacityField}
          {semi && <div className={`${split.rows} ${split.bedroom}`}>
            <SupplyRow item="BED" whole name={selectedBedroomName} value={selectedBedroom.tenantBrings?.includes("BED") ? "BRINGS" : selectedBedroom.bedStays || BED_TYPES.some(({ key }) => Number(selectedBedroom.beds[key]) > 0) ? "STAYS" : null}
              onChange={value => updateBedroom(selectedBedroomIndex, value === "STAYS"
                ? { ...selectedBedroom, bedStays: true, tenantBrings: selectedBedroom.tenantBrings?.filter(key => key !== "BED") }
                : { ...selectedBedroom, bedStays: false, beds: { twin: 0, full: 0, queen: 0, king: 0 }, tenantBrings: [...(selectedBedroom.tenantBrings ?? []).filter(key => key !== "BED"), "BED"] })} />
            <SupplyRow item="WARDROBE" whole name={selectedBedroomName} value={selectedBedroom.wardrobe ? "STAYS" : selectedBedroom.tenantBrings?.includes("WARDROBE") ? "BRINGS" : null}
              onChange={value => updateBedroom(selectedBedroomIndex, { ...selectedBedroom, wardrobe: value === "STAYS", tenantBrings: [...(selectedBedroom.tenantBrings ?? []).filter(key => key !== "WARDROBE"), ...(value === "BRINGS" ? ["WARDROBE" as const] : [])] })} />
          </div>}
          {!unfurnished && (!semi || (!selectedBedroom.tenantBrings?.includes("BED") && (selectedBedroom.bedStays || BED_TYPES.some(({ key }) => Number(selectedBedroom.beds[key]) > 0)))) && <>
          <span className="ap-label ap-bedroom-beds-label">{semi ? "Which bed stays?" : "Beds in this bedroom"}</span>
          <div className="ap-beds">{BED_TYPES.map(({ key, label, size }) => {
            const BedIcon = key === "twin" ? BedSingle : BedDouble;
            const bedCount = Number(selectedBedroom.beds[key]) || 0;
            const bedroomLabel = selectedBedroom.name || `bedroom ${selectedBedroomIndex + 1}`;
            const setCount = (next: number) => updateBedroom(selectedBedroomIndex, { ...selectedBedroom, beds: { ...selectedBedroom.beds, [key]: Math.max(0, next) } });
            return <div key={key} className={`ap-bed${bedCount > 0 ? " is-on" : ""}`}>
              <div className="ap-bed-top">
                <span className="ap-bed-ico"><BedIcon className="h-4 w-4" /></span>
                <span className="ap-bed-copy"><span className="ap-bed-name">{label} bed</span><span className="ap-bed-size">{size}</span></span>
              </div>
              <div className="ap-bed-step">
                <button type="button" className="ap-bed-step-btn" aria-label={`Remove one ${label.toLowerCase()} bed from ${bedroomLabel}`} disabled={bedCount === 0} onClick={() => setCount(bedCount - 1)}><Minus className="h-3.5 w-3.5" /></button>
                <span className="ap-bed-step-val" aria-live="polite">{bedCount}</span>
                <button type="button" className="ap-bed-step-btn is-plus" aria-label={`Add one ${label.toLowerCase()} bed to ${bedroomLabel}`} onClick={() => setCount(bedCount + 1)}><Plus className="h-3.5 w-3.5" /></button>
              </div>
            </div>;
          })}</div>
          </>}
          {!monthly && capacityField}
          </div>
        </div>}
      </div>
        {monthly ? (
          <div id="unit-bedroom-requirement" className={bedroomNeeds.length ? "ap-bedroom-needs" : "sr-only"} role="status">
            {bedroomNeeds.length ? <><span>{pendingBedroom?.name.trim() || `Bedroom ${incompleteBedroom + 1}`} still needs</span>{bedroomNeeds.map(need => <b key={need}>{need}</b>)}</> : "Bedrooms are complete. You can add another bedroom or continue."}
          </div>
        ) : <p id="unit-bedroom-requirement" className={`ap-note ap-bedroom-status mt-2${incompleteBedroom < 0 ? " text-[#02665e]" : ""}`} role="status">{incompleteBedroom >= 0 ? `Complete Bedroom ${incompleteBedroom + 1} with ${requireBeds ? "a name, a supplied bed, and its capacity" : "a name and its capacity"} before adding another bedroom or continuing.` : "Bedrooms are complete. You can add another bedroom or continue."}</p>}
        {!unfurnished && (monthly ? <div className="ap-bedroom-description">{descriptionField}</div> : descriptionField)}
      </div>
  );

  return <div className="ap-step-ground">
    {!hasSavedUnit && <>
    {unitsMode && <section className="ap-card">
      <header className="ap-card-head">
        <span className="ap-card-head-no">1</span>
        <div className="ap-card-head-copy">
          <h3 className="ap-card-title">{layoutTitle === "Unit layout" ? "Which units are these?" : layoutTitle}{monthly && layoutHelp}</h3>
          {!monthly && layoutHelp}
          <p className="ap-card-sub">Add one layout at a time. Units that look the same go together.</p>
        </div>
        {roomType.trim() ? <span className="ap-card-tag"><Check className="h-3.5 w-3.5" aria-hidden />{unitCount} × {roomType.trim()}</span> : <span className="ap-card-tag is-todo">Required</span>}
      </header>
      {unitNameFields}
    </section>}
    {totalFloors > 1 && onFloors ? <UnitFloors units={unitsMode} count={unitCount} total={totalFloors} name={unitName} floors={roomFloors} spread={roomFloorDistribution} onChange={onFloors} /> : null}
    <section className="ap-card">
      <header className="ap-card-head">
        <span className="ap-card-head-no">{n(1)}</span>
        <div className="ap-card-head-copy">
        <h3 className="ap-card-title">{unitsMode ? `Bedrooms in each ${unitName}` : requireBeds ? "Bedrooms and supplied beds" : semi ? "Bedrooms, and what stays in them" : "Bedrooms and capacity"}</h3>
        <p className="ap-card-sub">{unitsMode ? unitCount > 1 ? `Set them once. All ${unitCount} units of this layout get the same bedrooms.` : `Set the bedrooms of this unit. One ${monthly ? "lease" : "booking"} includes all of them.`
          : `One ${monthly ? "lease" : "booking"} includes every bedroom in this ${roomType || "place"}.`}</p>
        </div>
        <span className={`ap-card-tag${bedroomsComplete ? "" : " is-todo"}`}>{bedroomsComplete
          ? (unitsMode ? `Sleeps ${guestCapacity} per unit${unitCount > 1 ? ` · ${guestCapacity * unitCount} across ${unitCount}` : ""}` : `Sleeps ${guestCapacity} ${people} in total`)
          : `${bedrooms.length - completedBedrooms} ${bedrooms.length - completedBedrooms === 1 ? "bedroom needs" : "bedrooms need"} details`}</span>
        {!monthly && <button type="button" className="ap-btn ap-unit-add-button" aria-describedby={incompleteBedroom >= 0 ? "unit-bedroom-requirement" : undefined} onClick={addBedroom}><Plus className="h-4 w-4" aria-hidden /> Add bedroom</button>}
      </header>
      {bedroomEditor}
    </section>

    <section className="ap-card">
      <header className="ap-card-head">
        <span className="ap-card-head-no">{n(2)}</span>
        <div className="ap-card-head-copy">
          <h3 className="ap-card-title">{unitsMode ? `What is inside each ${unitName}?` : `What is inside this ${monthly ? "home" : "unit"}?`}</h3>
          <p className="ap-card-sub">{monthly ? "Only what tenants can use. NoLSAF checks it at the inspection." : "Select only amenities guests can actually use."}</p>
        </div>
        {featuresChosen > 0 && !furnishingNeed
          ? <span className="ap-card-tag"><Check className="h-3.5 w-3.5" aria-hidden />{featuresChosen} selected</span>
          : <span className="ap-card-tag is-todo">{furnishingNeed ? "Not finished" : "Nothing selected"}</span>}
      </header>
      <div className={monthly ? "ap-rental-card ap-home-features" : "ap-card-body"}>
      <div className={monthly ? "ap-feature-body" : "space-y-4"}>
        {previousUnit ? <div className={`ap-amenity-same${copySnapshot ? " is-copied" : ""}`}>
          {copySnapshot ? <Check aria-hidden /> : <Copy aria-hidden />}
          {copySnapshot
            ? <span>Copied from <strong>{String(previousUnit.roomType || "the previous unit")}</strong>. Untick anything that is different.</span>
            : <span>Same amenities as <strong>{String(previousUnit.roomType || "the previous unit")}</strong>?</span>}
          {copySnapshot
            ? <button type="button" className="ap-amenity-pack" onClick={undoCopy}>Undo copy</button>
            : <button type="button" className="ap-amenity-pack" onClick={() => copyFrom(previousUnit)}>Copy from previous</button>}
        </div> : null}
        {monthly ? <div className="ap-feature-line">
          <FeatureDrawer title="Kitchen" summary={kitchenChoices.find(choice => choice.value === kitchenType)?.label ?? kitchenType} initiallyOpen>
            {kitchenOptions}
          </FeatureDrawer>
          {semi && <FeatureDrawer title="Stays, or tenant brings?" initiallyOpen summary={sharedOpen ? `${sharedOpen} to answer` : `${sharedAnswers.filter(answer => answer.stays).length} stay, ${sharedAnswers.filter(answer => answer.brings).length} to bring`}>
            <SupplySplit keys={kitchenType ? ["SEATING", "TABLE", "COOKING", "FRIDGE"] : ["SEATING", "TABLE"]} whole name={unitName}
              items={otherAmenities} setItems={setOtherAmenities} text={otherAmenitiesText} setText={setOtherAmenitiesText} brings={tenantBrings} setBrings={setTenantBrings} />
            {!furnishingNeed && couldBeFurnished(layout) && <p className={split.said} role="status"><Check aria-hidden />Everything stays, so you can list this home as Furnished in Listing setup.</p>}
          </FeatureDrawer>}
          {renderDrawer("Rooms and outdoor spaces", HOME_SPACES, otherAmenities, setOtherAmenities)}
          {renderDrawer("Fixed fittings", kitchenType ? [...FIXED_FITTINGS, ...KITCHEN_FIXTURES] : FIXED_FITTINGS, otherAmenities, setOtherAmenities)}
          {renderDrawer("Bathroom features", LONG_STAY_BATHROOM_FEATURES, bathItems, setBathItems)}
          {HOME_GROUPS.map(group => renderDrawer(group.title, group.items, otherAmenities, setOtherAmenities, group.hint))}
          {!unfurnished && (
            <FeatureDrawer title={semi ? "Other things that stay" : "Supplied furniture and appliances"} summary={!semi && furnishingNeed ? `Needs ${furnishingNeed.needs}` : `${featureCount(otherSupplied, otherAmenities) + featureCount(LONG_STAY_BATHROOM_SUPPLIES, bathItems)} selected`}>
              {renderChecks(otherSupplied, otherAmenities, setOtherAmenities, semi ? "Other things that stay" : "Supplied furniture and appliances")}
              {renderGroup("Bathroom items", LONG_STAY_BATHROOM_SUPPLIES, bathItems, setBathItems)}
            </FeatureDrawer>
          )}
          <FeatureDrawer title={unfurnished ? "Other fixed features" : "Other amenities"} summary={`${otherAmenitiesText.split(",").filter(item => item.trim()).length} entered`}>
            <div>
              <label className="ap-label" htmlFor="unit-other-amenities">Separate features with commas</label>
              <input id="unit-other-amenities" className="ap-input" value={otherAmenitiesText} onChange={(event) => setOtherAmenitiesText(event.target.value)} placeholder="e.g. guard house, rooftop terrace, play area" />
            </div>
          </FeatureDrawer>
        </div> : <>
          <div className="ap-kitchen-section">
            <span className="ap-label">Kitchen access</span>
            {kitchenOptions}
            {kitchenType && <div className="ap-kitchen-details">
              <p className="m-0 ap-note"><Check className="h-3.5 w-3.5 shrink-0" aria-hidden />Guests can cook in this kitchen.</p>
              {renderGroup("Available kitchen equipment", kitchenEquipment, otherAmenities, setOtherAmenities)}
            </div>}
          </div>
          {renderGroup("Living spaces", LIVING_AMENITIES, otherAmenities, setOtherAmenities)}
          {renderGroup("Other amenities in the unit", sharedOptions, otherAmenities, setOtherAmenities)}
          {renderGroup("Bathrooms", bathOptions, bathItems, setBathItems)}
        </>}
        {furnishingNeed && <p className="ap-feature-warning" role="alert">{furnishingNeed.text}</p>}
        {!monthly && <div><label className="ap-label" htmlFor="unit-other-amenities">Other amenities <span className="font-normal text-[#566b65]">Separate with commas</span></label><input id="unit-other-amenities" className="ap-input" value={otherAmenitiesText} onChange={(event) => setOtherAmenitiesText(event.target.value)} placeholder="e.g. barbecue, mosquito net" /></div>}
        {unfurnished && descriptionField}
      </div>
      </div>
    </section>

    <section className="ap-card">
      <header className="ap-card-head">
        <span className="ap-card-head-no">{n(3)}</span>
        <div className="ap-card-head-copy">
          <h3 className="ap-card-title">{monthly ? `Photos of ${unitsMode ? `one ${unitName}` : "the home"}` : unitsMode ? `Photos and price for one ${unitName}` : "Photos and price for the whole unit"}</h3>
          <p className="ap-card-sub">{monthly ? "2 or 3 views of the bedroom, living area and bathroom." : unitsMode ? "Photos of this unit type, and the nightly rate for one unit." : "Add at least three photos, then set your nightly rate."}</p>
        </div>
        {photosReady && (monthly || (Number(pricePerNight) >= 5000 && pricingComplete))
          ? <span className="ap-card-tag"><Check className="h-3.5 w-3.5" aria-hidden />{roomImages.length} photos</span>
          : <span className="ap-card-tag is-todo">Required</span>}
      </header>
      <div className={monthly ? "ap-rental-card ap-home-photos" : undefined}>
      <div className={monthly ? "ap-home-photo-layout" : "ap-split"}>
        <div className={monthly ? "ap-home-photo-main" : "ap-split-main"}>
          <RoomPhotoSlots monthly={monthly} images={roomImages} areas={roomPhotoAreas} onAreaChange={setRoomPhotoArea} onUpload={(files, area) => { if (files) onPickRoomImages(files, area); }} onRemove={(index) => { setRoomImages((prev) => prev.filter((_, i) => i !== index)); setRoomImageSaved((prev) => prev.filter((_, i) => i !== index)); setRoomImageUploading((prev) => prev.filter((_, i) => i !== index)); }} saved={roomImageSaved} uploading={roomImageUploading} />
        </div>
        {(() => {
          const priceSet = Number(pricePerNight) >= 5000;
          const priceReady = priceSet && pricingComplete;
          const ruleText = !priceSet
            ? (unitsMode ? `Set the nightly rate for one ${unitName}.` : "Set the price guests pay per night for the whole place.")
            : pricingMode === "EXTRA_GUEST"
              ? (pricingComplete
                ? `Covers ${includedGuests} guest${Number(includedGuests) === 1 ? "" : "s"}, then TZS ${Number(extraGuestFee).toLocaleString("en-US")} per extra guest`
                : "Extra guest fee not finished")
              : guestCapacity > 0 ? `Same price for up to ${guestCapacity} guests` : "Same price for every booking";
          const finishChecks = [
            ...(unitsMode ? [{ label: "Unit type and count", done: roomType.trim().length > 0 && unitCount >= 1 }] : []),
            ...(totalFloors > 1 ? [{ label: unitsMode && unitCount > 1 ? "Floor of every unit" : "Its floor", done: floorsOk }] : []),
            { label: requireBeds ? "Bedrooms and beds" : "Bedrooms and capacity", done: hasCompleteBedrooms(bedrooms, requireBeds, semi) },
            { label: monthly ? "2 photos in each required area" : "3 photos", done: photosReady },
            ...(monthly && (furnishing === "SEMI" || furnishing === "FURNISHED") ? [{ label: furnishing === "SEMI" ? "Stays or tenant brings, for each item" : "Seating, and a stove if there is a kitchen", done: !furnishingNeed }] : []),
            ...(!monthly ? [
              { label: "Nightly price", done: priceSet },
              { label: "Guest pricing", done: pricingComplete },
            ] : []),
          ];
          const doneCount = finishChecks.filter((item) => item.done).length;
          return <aside className={monthly ? "ap-home-photo-review" : "ap-split-side ap-unit-side"}>
            <div className={monthly ? "ap-home-photo-review-inner" : "ap-unit-side-inner"}>
            {!monthly && <div className={`ap-us-price${priceReady ? " is-set" : ""}${priceSet && !pricingComplete ? " is-warn" : ""}`}>
              <div className="ap-us-price-head">
                <span className="ap-us-price-ico" aria-hidden><Banknote /></span>
                <span className="ap-us-price-label">{unitsMode ? `Nightly rate, one ${unitName}` : "Nightly rate, whole place"} <span className="text-[#9d4031]">*</span></span>
                {priceSet ? <button type="button" className="ap-us-edit" onClick={() => setPriceOpen(true)}><Pencil aria-hidden />Edit</button> : null}
              </div>
              {priceSet ? <>
                <strong className="ap-us-price-value">TZS {Number(pricePerNight).toLocaleString("en-US")}<small>per night</small></strong>
                <span className="ap-us-price-rule">{ruleText}</span>
              </> : <>
                <span className="ap-us-price-rule">{ruleText}</span>
                <button type="button" className="ap-btn is-primary is-block ap-us-set" onClick={() => setPriceOpen(true)}><Banknote className="h-4 w-4" />Set price</button>
              </>}
            </div>}

            <div className="ap-us-progress">
              <div className="ap-us-progress-head">
                <span>{doneCount === finishChecks.length ? "Ready to save" : "Before you save"}</span>
                <b>{doneCount} of {finishChecks.length}</b>
              </div>
              <div className="ap-us-bar" aria-hidden><i style={{ width: `${Math.round((doneCount / Math.max(1, finishChecks.length)) * 100)}%` }} /></div>
              <ul className="ap-us-checks">
                {finishChecks.map((item) => (
                  <li key={item.label} className={item.done ? "is-done" : ""}>
                    <span className="ap-checklist-dot" aria-hidden>{item.done ? <Check className="h-3 w-3" /> : null}</span>
                    {item.label}
                    {monthly && <span className="sr-only">{item.done ? " complete" : " pending"}</span>}
                  </li>
                ))}
              </ul>
            </div>

            <div className="ap-unit-side-actions">
              <button type="button" className={monthly ? payout.go : "ap-btn is-primary is-block"} disabled={!canSave || (!unitsMode && definedRooms.length > 0 && editingRoomIndex === null)} onClick={addRoomType}><Check className="h-4 w-4" aria-hidden /> {unitsMode ? (editingRoomIndex !== null ? "Update unit type" : "Save unit type") : (editingRoomIndex !== null ? "Update entire unit" : "Save entire unit")}</button>
              {editingRoomIndex !== null && <button type="button" className={monthly ? payout.ghost : "ap-btn is-block"} onClick={onCancelRoomEdit}>Cancel editing</button>}
            </div>
            </div>

            <NightlyPriceDialog
              open={priceOpen}
              onClose={() => setPriceOpen(false)}
              value={{ pricePerNight, pricingMode, includedGuests, extraGuestFee }}
              guestCapacity={guestCapacity}
              commissionPercent={commissionPercent}
              subject={unitsMode ? `One ${unitName}` : "Entire place"}
              priceLabel={unitsMode ? `Your rate for one ${unitName} per night` : "Your price per night"}
              note={unitsMode && unitCount > 1 && Number(pricePerNight) >= 5000 ? `All ${unitCount} units for one night: TZS ${(Number(pricePerNight) * unitCount).toLocaleString("en-US")} before the NoLSAF fee.` : null}
              onSave={(next) => {
                setPricePerNight(next.pricePerNight);
                setPricingMode(next.pricingMode);
                setIncludedGuests(next.includedGuests);
                setExtraGuestFee(next.extraGuestFee);
              }}
            />
          </aside>;
        })()}
      </div>
      </div>
    </section>

    </>}
    {showSavedLayouts && definedRooms.length > 0 && <section className="ap-card">
        <header className="ap-card-head"><span className="ap-card-head-no">{hasSavedUnit ? 1 : n(4)}</span><div className="ap-card-head-copy"><h3 className="ap-card-title">{unitsMode ? "Saved unit types" : "Saved whole unit"}</h3><p className="ap-card-sub">{unitsMode ? (monthly ? "Each lease takes one whole unit. The others stay available." : "Each booking takes one whole unit. The others stay available.") : (monthly ? "One lease takes every bedroom." : "A booking reserves every bedroom in this unit together.")}</p></div>{unitsMode ? <span className="ap-card-tag"><Check className="h-3.5 w-3.5" aria-hidden />{definedRooms.reduce((sum, unit) => sum + (Number(unit.roomsCount) || 0), 0)} units in total</span> : null}</header>
      <div className="ap-card-body space-y-2">{definedRooms.map((unit, index) => {
        const count = Number(unit.roomsCount) || 1;
        const nightly = Number(unit.pricePerNight) || 0;
        const photo = Array.isArray(unit.roomImages) ? unit.roomImages.find((src: unknown) => typeof src === "string" && /^https?:/.test(src)) : null;
        const bedroomCount = unit.bedrooms?.length ?? 0;
        const extraFee = Number(unit.extraGuestFee) > 0;
        const title = unitsMode ? unit.roomType : `Entire ${unit.roomType}`;
        return <div key={index} className={`ap-saved-unit${editingRoomIndex === index ? " is-editing" : ""}`}>
          <span className="ap-saved-unit-thumb" aria-hidden>
            {photo
              // eslint-disable-next-line @next/next/no-img-element
              ? <img src={photo} alt="" loading="lazy" />
              : <BedDouble className="h-5 w-5" />}
          </span>
          <div className="min-w-0 flex-1">
            <div className="ap-saved-unit-title">
              <strong>{title}</strong>
              {unitsMode ? <span className="ap-saved-unit-badge">{count} {count === 1 ? "unit" : "units"}</span> : null}
              {editingRoomIndex === index ? <span className="ap-saved-unit-badge is-editing">Editing</span> : null}
            </div>
            <div className="ap-saved-unit-facts">
              <span><BedDouble className="h-3.5 w-3.5" aria-hidden />{bedroomCount} bedroom{bedroomCount === 1 ? "" : "s"}</span>
              <span><Users className="h-3.5 w-3.5" aria-hidden />Sleeps {unit.maxGuestsPerUnit || "?"}</span>
              {totalFloors > 1 ? (() => { const { floors, whole } = floorAnswer(unit, totalFloors); return <span><Building2 className="h-3.5 w-3.5" aria-hidden />{whole ? "Whole building" : floorWords(floors) || "Floor not set"}</span>; })() : null}
              {monthly ? null : <span className="is-price"><Banknote className="h-3.5 w-3.5" aria-hidden />TZS {nightly.toLocaleString("en-US")}<small>/night{unitsMode ? " each" : ""}</small></span>}
              {!monthly && extraFee ? <span>Covers {unit.includedGuests}, +TZS {Number(unit.extraGuestFee).toLocaleString("en-US")} per extra guest</span> : null}
            </div>
          </div>
          {!monthly && unitsMode && count > 1 ? (
            <div className="ap-saved-unit-total">
              <span>All {count}, one night</span>
              <strong>TZS {(nightly * count).toLocaleString("en-US")}</strong>
            </div>
          ) : null}
          <div className="ap-saved-unit-actions">
            <button type="button" className="ap-saved-unit-btn" onClick={() => onEditRoom(index)} aria-label={unitsMode ? `Edit ${unit.roomType}` : "Edit whole unit"} title="Edit"><Pencil className="h-4 w-4" /></button>
            <button type="button" className="ap-saved-unit-btn is-danger" onClick={() => onRemoveRoom(index)} aria-label={unitsMode ? `Remove ${unit.roomType}` : "Remove whole unit"} title="Remove"><Trash2 className="h-4 w-4" /></button>
          </div>
        </div>;
      })}</div>
    </section>}
  </div>;
}
