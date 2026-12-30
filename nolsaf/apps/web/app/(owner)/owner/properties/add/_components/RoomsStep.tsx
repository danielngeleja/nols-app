import type { ReactNode } from "react";
import Image from "next/image";
import type { Dispatch, SetStateAction } from "react";
import { AlertCircle, ArrowRight, Banknote, Check, ChevronDown, Cigarette, CigaretteOff, Copy, Info, Minus, Pencil, Plus, Trash2 } from "lucide-react";
import { BATHROOM_ICONS, OTHER_AMENITIES_ICONS } from "@/lib/amenityIcons";
import { useEffect, useMemo, useState } from "react";
import { AddPropertySection } from "./AddPropertySection";
import { StepFooter } from "./StepFooter";
import { FloorPlanner } from "./FloorPlanner";
import { RoomTypePicker } from "./RoomTypePicker";
import { RoomPhotoSlots } from "./RoomPhotoSlots";
import type { PhotoArea } from "@/lib/photoAreas";
import { EntireUnitEditor } from "./EntireUnitEditor";
import { SupplyRow, SupplySplit } from "./SupplySplit";
import split from "./supply-split.module.css";
import { NightlyPriceDialog } from "./NightlyPriceDialog";
import type { BedroomLayout, Furnishing, SupplyKey } from "@/lib/listingInventory";
import { LONG_STAY_BATHROOM_FEATURES, LONG_STAY_BATHROOM_SUPPLIES, WATER_HEATER, bedsRequired, couldBeFurnished, furnishingGap, isMainItem } from "@/lib/listingInventory";
import { isRoomOnlyPropertyType, type PropertyBookingMode } from "@/lib/propertyBookingMode";
import type { FloorUses } from "./floorUses";

export { UNIT_AMENITY_ITEMS } from "./EntireUnitEditor";

export const BATH_ITEMS = ["Free toiletries", "Toilet paper", "Shower", "Water Heater", "Toilet", "Hairdryer", "Trash Bin", "Toilet Brush", "Mirror", "Slippers", "Bathrobe", "Bath Mat", "Towel"];
export const ROOM_ITEMS = ["Free Wi-Fi", "Table", "Chair", "Iron", "TV", "Flat Screen TV", "PS Station", "Wardrobe", "Air Conditioning", "Mini Fridge", "Coffee Maker", "Phone", "Mirror", "Bedside Lamps", "Heating", "Desk", "Safe", "Clothes Rack", "Blackout Curtains", "Couches"];
const UNFURNISHED_ROOM_ITEMS = ["Free Wi-Fi", "Air Conditioning", "Mirror", "Heating"];
const MONTHLY_BATHROOM_ICONS = {
  ...BATHROOM_ICONS,
  "Fitted mirror": BATHROOM_ICONS.Mirror,
  [WATER_HEATER]: BATHROOM_ICONS["Water Heater"],
};

const ROOM_TYPE_GROUPS = [
  { label: "Room class", names: ["Standard", "Superior", "Deluxe", "Premium", "Executive", "Business", "Luxury"] },
  { label: "Suites", names: ["Suite", "Junior Suite", "Deluxe Suite", "Executive Suite", "Presidential Suite", "Royal Suite", "Penthouse Suite"] },
  { label: "Layout and occupancy", names: ["Single", "Double", "Twin", "Twin/Double", "Triple", "Quadruple", "Studio", "Family", "Dormitory room"] },
] as const;
const ROOM_TYPE_NAMES = new Set<string>([...ROOM_TYPE_GROUPS.flatMap((group) => group.names), "Other"]);


export function RoomsStep({
  longStaySlot = null,
  monthly = false,
  furnishing = null,
  isVisible,
  sectionRef,
  currentStep,
  goToPreviousStep,
  goToNextStep,
  buildingType,
  propertyType,
  bookingMode,
  unitBedrooms,
  setUnitBedrooms,
  totalFloors,
  roomType,
  setRoomType,
  beds,
  changeBed,
  roomMaxGuests,
  setRoomMaxGuests,
  roomsCount,
  setRoomsCount,
  roomFloors,
  setRoomFloors,
  roomFloorDistribution,
  setRoomFloorDistribution,
  floorUses,
  setFloorUses,
  smoking,
  setSmoking,
  bathPrivate,
  setBathPrivate,
  bathItems,
  setBathItems,
  towelColor,
  setTowelColor,
  otherAmenities,
  setOtherAmenities,
  otherAmenitiesText,
  setOtherAmenitiesText,
  tenantBrings,
  setTenantBrings,
  roomDescription,
  setRoomDescription,
  roomImages,
  roomPhotoAreas,
  setRoomPhotoArea,
  onPickRoomImages,
  setRoomImages,
  roomImageSaved,
  setRoomImageSaved,
  roomImageUploading,
  setRoomImageUploading,
  pricePerNight,
  setPricePerNight,
  commissionPercent,
  unitPricingMode,
  setUnitPricingMode,
  unitIncludedGuests,
  setUnitIncludedGuests,
  unitExtraGuestFee,
  setUnitExtraGuestFee,
  addRoomType,
  editingRoomIndex,
  onEditRoom,
  onDuplicateRoom,
  onRemoveRoom,
  onCancelRoomEdit,
  definedRooms,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  numOrEmpty,
  toggleStr,
  BED_ICONS,
}: {
  /** The monthly terms card, shown after the home is described. */
  longStaySlot?: ReactNode;
  /** Monthly rentals set rates in the inventory panel. */
  monthly?: boolean;
  furnishing?: Furnishing | null;
  isVisible: boolean;
  sectionRef: (el: HTMLElement | null) => void;
  currentStep: number;
  goToPreviousStep: () => void;
  goToNextStep: () => void;
  buildingType: string;
  propertyType: string;
  bookingMode: PropertyBookingMode;
  unitBedrooms: BedroomLayout[];
  setUnitBedrooms: (value: BedroomLayout[]) => void;
  totalFloors: number | "";
  roomType: string;
  setRoomType: (v: string) => void;
  beds: Record<string, number>;
  changeBed: (k: string, delta: number) => void;
  roomMaxGuests: number | "";
  setRoomMaxGuests: (v: number | "") => void;
  roomsCount: number | "";
  setRoomsCount: (v: number | "") => void;
  roomFloors: number[];
  setRoomFloors: Dispatch<SetStateAction<number[]>>;
  roomFloorDistribution: Record<number, number>;
  setRoomFloorDistribution: Dispatch<SetStateAction<Record<number, number>>>;
  floorUses: FloorUses;
  setFloorUses: Dispatch<SetStateAction<FloorUses>>;
  smoking: "yes" | "no";
  setSmoking: (v: "yes" | "no") => void;
  bathPrivate: "yes" | "no";
  setBathPrivate: (v: "yes" | "no") => void;
  bathItems: string[];
  setBathItems: (v: string[]) => void;
  towelColor: string;
  setTowelColor: (v: string) => void;
  otherAmenities: string[];
  setOtherAmenities: (v: string[]) => void;
  otherAmenitiesText: string;
  setOtherAmenitiesText: (v: string) => void;
  /** Semi-furnished: the main items the tenant brings. */
  tenantBrings: SupplyKey[];
  setTenantBrings: (v: SupplyKey[]) => void;
  roomDescription: string;
  setRoomDescription: (v: string) => void;
  roomImages: string[];
  roomPhotoAreas: Record<string, PhotoArea>;
  setRoomPhotoArea: (src: string, area: PhotoArea) => void;
  onPickRoomImages: (files: FileList, area?: PhotoArea) => void;
  setRoomImages: (updater: (prev: string[]) => string[]) => void;
  roomImageSaved: boolean[];
  setRoomImageSaved: (updater: (prev: boolean[]) => boolean[]) => void;
  roomImageUploading: boolean[];
  setRoomImageUploading: (updater: (prev: boolean[]) => boolean[]) => void;
  pricePerNight: number | "";
  setPricePerNight: (v: number | "") => void;
  commissionPercent: number | null;
  unitPricingMode: "FLAT" | "EXTRA_GUEST";
  setUnitPricingMode: (v: "FLAT" | "EXTRA_GUEST") => void;
  unitIncludedGuests: number | "";
  setUnitIncludedGuests: (v: number | "") => void;
  unitExtraGuestFee: number | "";
  setUnitExtraGuestFee: (v: number | "") => void;
  addRoomType: () => void;
  /** Index of the saved group being edited in the form, or null for a new group */
  editingRoomIndex: number | null;
  onEditRoom: (index: number) => void;
  onDuplicateRoom: (index: number) => void;
  onRemoveRoom: (index: number) => void;
  onCancelRoomEdit: () => void;
  definedRooms: any[];
  numOrEmpty: (v: any) => number | "";
  toggleStr: (arr: string[], setArr: (v: string[]) => void, item: string) => void;
  BED_ICONS: Record<string, any>;
}) {
  const [customRoomTypeSelected, setCustomRoomTypeSelected] = useState(false);
  // The room's nightly rate is edited in a popup card; the side panel shows the result.
  const [roomPriceOpen, setRoomPriceOpen] = useState(false);
  useEffect(() => {
    if (ROOM_TYPE_NAMES.has(roomType)) setCustomRoomTypeSelected(false);
  }, [roomType]);
  const customRoomType = customRoomTypeSelected || (roomType.trim().length > 0 && !ROOM_TYPE_NAMES.has(roomType));
  const bedsPerRoom = useMemo(() => {
    return Object.values(beds || {}).reduce((sum, n) => sum + (Number(n) || 0), 0);
  }, [beds]);
  const roomCountNum = typeof roomsCount === "number" ? roomsCount : 0;
  const selectedBedTypes = ["twin", "full", "queen", "king"].filter((key) => Number(beds?.[key]) > 0);
  const selectedBedsSummary = selectedBedTypes
    .map((key) => `${beds[key]} ${key.charAt(0).toUpperCase() + key.slice(1)}`)
    .join(" + ");
  const selectedBedTypeCount = selectedBedTypes.length;
  const shouldConfirmMixedBeds = roomCountNum > 1 && selectedBedTypeCount > 1;

  const roomTypeOk = String(roomType || "").trim().length > 0;
  const roomsCountOk = roomCountNum > 0;
  const unfurnished = monthly && furnishing === "UNFURNISHED";
  const requireBeds = !monthly || bedsRequired(furnishing);
  const bedsOk = !requireBeds || bedsPerRoom > 0;
  const roomImagesOk = (roomImages?.length ?? 0) >= 3;
  const MIN_PRICE = 5000; // Minimum price in TZS
  const priceOk = monthly || Number(pricePerNight) >= MIN_PRICE;

  // Whole homes answer for their floor themselves (UnitFloors); nothing is placed for them.
  const isMultiStorey = buildingType === "multi_storey" && bookingMode === "ROOM";
  const floorsCountNum = Number(totalFloors);
  const floorOptions = useMemo(() => {
    if (!isMultiStorey) return [];
    const n = Number.isFinite(floorsCountNum) ? floorsCountNum : 0;
    if (n < 2) return [];
    return Array.from({ length: n }, (_, i) => i); // 0 = Ground
  }, [isMultiStorey, floorsCountNum]);

  const floorLabel = (f: number) => {
    if (f === 0) return "Ground";
    const mod100 = f % 100;
    const mod10 = f % 10;
    const suffix = mod100 >= 11 && mod100 <= 13 ? "th" : mod10 === 1 ? "st" : mod10 === 2 ? "nd" : mod10 === 3 ? "rd" : "th";
    return `${f}${suffix}`;
  };

  const floorDistSum = useMemo(() => {
    return (roomFloors || []).reduce((sum, f) => sum + (Number(roomFloorDistribution?.[f]) || 0), 0);
  }, [roomFloors, roomFloorDistribution]);

  const floorsOk = !isMultiStorey || (roomFloors.length > 0 && roomsCountOk && floorDistSum === roomCountNum);
  const capacityOk = Number.isInteger(Number(roomMaxGuests)) && Number(roomMaxGuests) >= 1 && Number(roomMaxGuests) <= 99;
  const guestPricingOk = monthly || unitPricingMode === "FLAT" || (Number.isInteger(Number(unitIncludedGuests)) && Number(unitIncludedGuests) >= 1 && Number(unitIncludedGuests) < Number(roomMaxGuests) && Number(unitExtraGuestFee) > 0);
  const semi = monthly && furnishing === "SEMI";
  const layout = { bookingMode: "ROOM", beds, tenantBrings, otherAmenities: [...otherAmenities, ...otherAmenitiesText.split(",")] };
  const furnishingNeed = semi ? furnishingGap(layout, "SEMI") : null;
  const furnishingOk = !furnishingNeed;
  // "Stays" shows the bed picker; the bed itself is the answer once one is picked.
  const [bedStays, setBedStays] = useState(false);
  const bedAnswer = bedsPerRoom > 0 ? "STAYS" as const : tenantBrings.includes("BED") ? "BRINGS" as const : bedStays ? "STAYS" as const : null;
  const canAddRoomType = roomTypeOk && roomsCountOk && bedsOk && furnishingOk && capacityOk && guestPricingOk && roomImagesOk && priceOk && floorsOk;
  const roomSetupOk = roomTypeOk && roomsCountOk && bedsOk && floorsOk;
  const requiredChecks = [
    { label: "Room type", done: roomTypeOk },
    { label: requireBeds ? "Rooms, beds & guests" : "Rooms & capacity", done: roomsCountOk && bedsOk && capacityOk && floorsOk },
    ...(semi ? [{ label: "Stays or tenant brings, for each item", done: furnishingOk }] : []),
    { label: "3 photos", done: roomImagesOk },
    ...(monthly ? [] : [{ label: "Nightly price", done: priceOk }, { label: "Guest pricing", done: guestPricingOk }]),
  ];
  const completedChecks = requiredChecks.filter((item) => item.done).length;
  const savedRoomsTotal = (definedRooms || []).reduce((sum, r) => sum + (Number(r?.roomsCount) || 0), 0);
  const savedRoomTypeNames = Array.from(new Set((definedRooms || []).map((room) => String(room?.roomType || "").trim()).filter(Boolean)));

  // Initialize + keep distribution consistent
  useEffect(() => {
    if (!isMultiStorey) return;
    if (floorOptions.length === 0) return;

    // Default to Ground floor selected on first entry
    if ((roomFloors?.length ?? 0) === 0) {
      setRoomFloors([0]);
      setRoomFloorDistribution({ 0: roomCountNum || 0 });
      return;
    }

    // Prune floors that are no longer valid
    setRoomFloors((prev) => prev.filter((f) => floorOptions.includes(f)));
  }, [isMultiStorey, floorOptions, roomCountNum, roomFloors?.length, setRoomFloors, setRoomFloorDistribution]);

  useEffect(() => {
    if (!isMultiStorey) return;
    // Ensure distribution keys exist only for selected floors
    setRoomFloorDistribution((prev) => {
      const next: Record<number, number> = {};
      for (const f of roomFloors || []) next[f] = Number(prev?.[f]) || 0;
      return next;
    });
  }, [isMultiStorey, roomFloors, setRoomFloorDistribution]);

  useEffect(() => {
    if (!isMultiStorey) return;
    if (!roomCountNum || roomCountNum <= 0) return;
    if (!roomFloors || roomFloors.length === 0) return;

    // Adjust distribution to match roomCountNum (keep existing allocations as much as possible)
    setRoomFloorDistribution((prev) => {
      const next: Record<number, number> = {};
      for (const f of roomFloors) next[f] = Number(prev?.[f]) || 0;

      const current = roomFloors.reduce((sum, f) => sum + (next[f] || 0), 0);
      if (current === roomCountNum) return next;

      if (current === 0) {
        next[roomFloors[0]] = roomCountNum;
        return next;
      }

      if (current < roomCountNum) {
        next[roomFloors[0]] = (next[roomFloors[0]] || 0) + (roomCountNum - current);
        return next;
      }

      // current > roomCountNum: reduce from the last floor backwards
      let over = current - roomCountNum;
      for (let i = roomFloors.length - 1; i >= 0 && over > 0; i--) {
        const f = roomFloors[i];
        const take = Math.min(next[f] || 0, over);
        next[f] = (next[f] || 0) - take;
        over -= take;
      }
      return next;
    });
  }, [isMultiStorey, roomCountNum, roomFloors, setRoomFloorDistribution]);

  const [collapsed, setCollapsed] = useState<Set<number>>(() => new Set());
  useEffect(() => {
    // Collapse newly-added room types by default (keeps user-expanded ones expanded).
    setCollapsed((prev) => {
      const next = new Set(prev);
      for (let i = 0; i < (definedRooms?.length ?? 0); i++) next.add(i);
      return next;
    });
  }, [definedRooms?.length]);

  const [openDescriptions, setOpenDescriptions] = useState<Set<number>>(() => new Set());
  const toggleDescription = (idx: number) =>
    setOpenDescriptions((prev) => {
      const next = new Set(prev);
      if (next.has(idx)) next.delete(idx);
      else next.add(idx);
      return next;
    });

  const [openAmenities, setOpenAmenities] = useState<Set<string>>(() => new Set());
  const toggleAmenities = (key: string) =>
    setOpenAmenities((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  const toggleCollapsed = (idx: number) => {
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(idx)) next.delete(idx);
      else next.add(idx);
      return next;
    });
  };

  // Floor planner rows. The floors are the truth: each floor holds exactly the
  // number typed or stepped into it, nothing moves between floors on its own,
  // and the group's room count follows the sum. A floor joins the group with
  // its first room and leaves it at zero.
  const floorDist = (f: number) => Number(roomFloorDistribution?.[f] || 0);
  const setFloorCount = (f: number, n: number) => {
    const value = Math.max(0, Math.min(999, Math.floor(Number(n) || 0)));
    const next: Record<number, number> = {};
    for (const floor of roomFloors) next[floor] = floorDist(floor);
    if (value > 0) next[f] = value;
    else delete next[f];
    const used = Object.keys(next)
      .map(Number)
      .filter((floor) => next[floor] > 0)
      .sort((x, y) => x - y);
    const clean: Record<number, number> = {};
    for (const floor of used) clean[floor] = next[floor];
    const total = used.reduce((sum, floor) => sum + clean[floor], 0);
    setRoomFloors(used);
    setRoomFloorDistribution(clean);
    setRoomsCount(total > 0 ? total : "");
  };
  const canPlusFloor = (f: number) => floorDist(f) < 999;
  const plusFloor = (f: number) => setFloorCount(f, floorDist(f) + 1);
  const canMinusFloor = (f: number) => floorDist(f) > 0;
  const minusFloor = (f: number) => setFloorCount(f, floorDist(f) - 1);
  const spreadEvenly = () => {
    const used = [...roomFloors].sort((x, y) => x - y);
    if (used.length < 2 || roomCountNum < 2) return;
    const base = Math.floor(roomCountNum / used.length);
    let extra = roomCountNum - base * used.length;
    const next: Record<number, number> = {};
    for (const f of used) {
      next[f] = base + (extra > 0 ? 1 : 0);
      if (extra > 0) extra--;
    }
    setRoomFloorDistribution(next);
    setRoomFloors(used.filter((f) => next[f] > 0));
  };

  // Card numbers follow the cards actually shown: the floor card only exists
  // for a multi-storey building.
  const floorsNo = isMultiStorey ? 3 : null;
  const bathNo = isMultiStorey ? 4 : 3;
  const finishNo = bathNo + 1;
  const savedNo = finishNo + 1;


  const roomOnly = isRoomOnlyPropertyType(propertyType);
  const hasSavedWholeUnit = definedRooms.some((room) => room.bookingMode === "ENTIRE_UNIT");
  const modePicker = roomOnly && hasSavedWholeUnit ? <div className="mb-3 rounded-lg border border-solid border-[#e8c39b] bg-[#fdf2ea] px-3 py-2 text-sm text-[#8a4526]" role="alert">
    {propertyType} listings use individually bookable rooms. Remove the saved whole-place unit below, then add its room types.
  </div> : null;

  const amenityChecks = (options: readonly string[], selected: string[], onChange: (value: string[]) => void, icons: typeof BATHROOM_ICONS) => (
    <div className="ap-checks">
      {options.map(item => {
        const Icon = icons[item];
        const checked = selected.includes(item);
        return (
          <label key={item} className={`ap-check${checked ? " is-on" : ""}`}>
            <input type="checkbox" className="sr-only" checked={checked} onChange={() => toggleStr(selected, onChange, item)} />
            {Icon && <span className="ap-check-ico"><Icon className="h-3.5 w-3.5" /></span>}
            <span className="min-w-0 truncate">{item}</span>
          </label>
        );
      })}
    </div>
  );

  if ((bookingMode === "ENTIRE_UNIT" || bookingMode === "UNITS") && (!roomOnly || hasSavedWholeUnit)) return <AddPropertySection as="section" sectionRef={sectionRef} isVisible={isVisible} className="add-property-step-surface">
    {isVisible && <div className="w-full">{modePicker}<EntireUnitEditor
      unitsMode={bookingMode === "UNITS"} propertyType={propertyType}
      roomType={roomType} setRoomType={setRoomType}
      roomsCount={roomsCount} setRoomsCount={setRoomsCount}
      bedrooms={unitBedrooms} setBedrooms={setUnitBedrooms}
      roomDescription={roomDescription} setRoomDescription={setRoomDescription}
      bathItems={bathItems} setBathItems={setBathItems}
      otherAmenities={otherAmenities} setOtherAmenities={setOtherAmenities}
      otherAmenitiesText={otherAmenitiesText} setOtherAmenitiesText={setOtherAmenitiesText}
      tenantBrings={tenantBrings} setTenantBrings={setTenantBrings}
      roomImages={roomImages} onPickRoomImages={onPickRoomImages} setRoomImages={setRoomImages}
      roomPhotoAreas={roomPhotoAreas} setRoomPhotoArea={setRoomPhotoArea}
      roomImageSaved={roomImageSaved} setRoomImageSaved={setRoomImageSaved}
      roomImageUploading={roomImageUploading} setRoomImageUploading={setRoomImageUploading}
      pricePerNight={pricePerNight} setPricePerNight={setPricePerNight}
      commissionPercent={commissionPercent}
      pricingMode={unitPricingMode} setPricingMode={setUnitPricingMode}
      includedGuests={unitIncludedGuests} setIncludedGuests={setUnitIncludedGuests}
      extraGuestFee={unitExtraGuestFee} setExtraGuestFee={setUnitExtraGuestFee}
      addRoomType={addRoomType} editingRoomIndex={editingRoomIndex} onEditRoom={onEditRoom}
      showSavedLayouts={!(monthly && bookingMode === "UNITS" && longStaySlot)}
      onRemoveRoom={onRemoveRoom} onCancelRoomEdit={onCancelRoomEdit} definedRooms={definedRooms}
      bathOptions={BATH_ITEMS} sharedOptions={ROOM_ITEMS}
      monthly={monthly}
      furnishing={furnishing}
      totalFloors={buildingType === "multi_storey" ? Number(totalFloors) || 1 : 1} roomFloors={roomFloors} roomFloorDistribution={roomFloorDistribution}
      onFloors={(floors, spread) => { setRoomFloors(floors); setRoomFloorDistribution(spread); }}
    />{longStaySlot}</div>}
    {isVisible && <StepFooter onPrev={goToPreviousStep} onNext={goToNextStep} prevDisabled={currentStep <= 0} nextDisabled={currentStep >= 6} />}
  </AddPropertySection>;

  return (
    <AddPropertySection
      as="section"
      sectionRef={sectionRef}
      isVisible={isVisible}
      className="add-property-step-surface"
    >
      {isVisible && (
        <div className="w-full">
          {modePicker}
          <div id="rooms-step-start" className="ap-step-ground">
            {editingRoomIndex !== null && definedRooms[editingRoomIndex] ? (
              <div className="ap-block ap-editing">
                <span className="ap-floor-no">
                  <Pencil className="h-3.5 w-3.5" aria-hidden />
                </span>
                <p className="m-0 min-w-0 flex-1 text-[13px] text-[#304d46]">
                  Editing{" "}
                  <strong className="text-[#063f3a]">
                    {definedRooms[editingRoomIndex].roomsCount} × {definedRooms[editingRoomIndex].roomType}
                  </strong>
                  . Change anything below, then press Update.
                </p>
                <button type="button" onClick={onCancelRoomEdit} className="ap-btn">
                  Cancel
                </button>
              </div>
            ) : null}

            {/* ---------------------------------------------------------------
                1. The room group: what it is, how many, the house rule.
               --------------------------------------------------------------- */}
            <section className="ap-card">
              <header className="ap-card-head">
                <span className="ap-card-head-no">1</span>
                <div className="ap-card-head-copy">
                  <h3 className="ap-card-title">The room group</h3>
                  <p className="ap-card-sub">One group means identical rooms: same beds, photos and price.</p>
                </div>
                {roomTypeOk && roomsCountOk ? (
                  <span className="ap-card-tag">
                    <Check className="h-3.5 w-3.5" aria-hidden />
                    {roomCountNum} {roomType}
                  </span>
                ) : (
                  <span className="ap-card-tag is-todo">Required</span>
                )}
              </header>

              <div className="ap-card-body">
                <div className="ap-fields-3 ap-room-group-fields">
                  {/* Room type */}
                  <div>
                    <div className="ap-label-row">
                      <label htmlFor="room-type" className="ap-label">
                        Room type <span className="text-[#9d4031]">*</span>
                      </label>
                      <details className="group relative shrink-0">
                        <summary className="flex cursor-pointer list-none items-center gap-1 text-[11.5px] font-semibold text-[#566b65] hover:text-[#063f3a] [&::-webkit-details-marker]:hidden">
                          <Info className="h-3.5 w-3.5" />
                          Guide
                        </summary>
                        <div className="ap-room-type-guide absolute right-0 z-20 mt-2 w-80 max-w-[calc(100vw-3rem)] rounded-md border border-solid border-[#c9d9d3] bg-white p-3.5 shadow-[0_20px_50px_-20px_rgba(0,0,0,0.9)]">
                          <dl className="m-0 space-y-2 text-[12px]">
                            {[
                              ["Room class", "Standard, Deluxe and Executive describe the level or style of a room."],
                              ["Suite", "Use Junior, Executive or Presidential Suite when that is the name guests will book."],
                              ["Layout", "Single, Double, Twin and Family describe the room arrangement. Set the actual beds below."],
                              ["Custom", "Enter your own guest-facing name, such as Deluxe Twin Room with Sea View."],
                            ].map(([name, meaning]) => (
                              <div key={name} className="flex gap-2">
                                <dt className="w-20 shrink-0 font-bold text-[#063f3a]">{name}</dt>
                                <dd className="m-0 leading-relaxed text-[#566b65]">{meaning}</dd>
                              </div>
                            ))}
                          </dl>
                        </div>
                      </details>
                    </div>
                    <RoomTypePicker
                      value={customRoomType ? "__custom__" : roomType}
                      groups={ROOM_TYPE_GROUPS}
                      onChange={(value) => {
                        if (value === "__custom__") {
                          setCustomRoomTypeSelected(true);
                          setRoomType("");
                        } else {
                          setCustomRoomTypeSelected(false);
                          setRoomType(value);
                        }
                      }}
                    />
                    {customRoomType && <div className="mt-2">
                      <label htmlFor="custom-room-type" className="ap-label">Name shown to guests</label>
                      <input id="custom-room-type" className="ap-input" maxLength={100} value={roomType} onChange={(event) => setRoomType(event.target.value)} placeholder="e.g. Deluxe Twin Room with Sea View" />
                    </div>}
                  </div>

                  {/* How many. With floors, the floors are the truth and this is their sum. */}
                  {isMultiStorey && floorOptions.length > 0 ? (
                    <div>
                      <span className="ap-label">
                        Rooms in this group <span className="text-[#9d4031]">*</span>
                      </span>
                      <div className={`ap-sum${roomsCountOk ? " is-set" : ""}`} aria-live="polite">
                        <span className="ap-sum-value">{roomCountNum}</span>
                        <span className="ap-sum-note">{roomsCountOk ? "Total from floors" : "Add counts below"}</span>
                        <button
                          type="button"
                          className="ap-sum-link"
                          onClick={() => document.getElementById("rooms-floors")?.scrollIntoView({ behavior: "smooth", block: "start" })}
                        >
                          Set per floor
                          <ChevronDown className="h-3.5 w-3.5" aria-hidden />
                        </button>
                      </div>
                    </div>
                  ) : (
                  <div>
                    <label htmlFor="rooms-count" className="ap-label">
                      Rooms in this group <span className="text-[#9d4031]">*</span>
                    </label>
                    <div className="ap-stepper">
                      <button
                        type="button"
                        aria-label="Remove one room"
                        onClick={() => setRoomsCount(roomCountNum <= 1 ? "" : roomCountNum - 1)}
                        disabled={roomCountNum === 0}
                        className="ap-step-btn"
                      >
                        <Minus className="h-4 w-4" />
                      </button>
                      <input
                        id="rooms-count"
                        value={roomsCount as any}
                        onChange={(e) => setRoomsCount(numOrEmpty(e.target.value))}
                        type="number"
                        inputMode="numeric"
                        min={1}
                        placeholder="0"
                        className={roomsCountOk ? "is-set" : ""}
                      />
                      <button
                        type="button"
                        aria-label="Add one room"
                        onClick={() => setRoomsCount(roomCountNum + 1)}
                        className="ap-step-btn is-plus"
                      >
                        <Plus className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                  )}

                  {/* Smoking */}
                  <div>
                    <span className="ap-label">Indoor smoking</span>
                    <div className="ap-toggles is-seg" role="radiogroup" aria-label="Indoor smoking">
                      {[
                        { value: "no" as const, label: "Not allowed", icon: CigaretteOff },
                        { value: "yes" as const, label: "Allowed", icon: Cigarette },
                      ].map(({ value, label, icon: SmokingIcon }) => (
                        <button
                          key={value}
                          type="button"
                          role="radio"
                          aria-checked={smoking === value}
                          onClick={() => setSmoking(value)}
                          className={`ap-toggle${smoking === value ? " is-on" : ""}`}
                        >
                          <SmokingIcon className="h-4 w-4" aria-hidden />
                          {label}
                          {smoking === value ? <Check className="h-3.5 w-3.5 shrink-0" aria-hidden /> : null}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {!isMultiStorey ? (
                  <p className="m-0 ap-note mt-3">
                    <Info className="h-3.5 w-3.5 shrink-0" aria-hidden />
                    {buildingType === "separate_units"
                      ? "Separate units: rooms are spread across different units, with no floor levels."
                      : "All rooms are on the ground floor."}
                  </p>
                ) : null}
              </div>

              <div className="ap-card-body ap-room-description">
                <div className="ap-room-description-head">
                  <label htmlFor="room-description">What makes this room different?</label>
                  <span>Recommended</span>
                </div>
                <p id="room-description-help">Mention the view, layout or anything guests should know. No need to repeat beds and amenities.</p>
                <textarea
                  id="room-description"
                  value={roomDescription}
                  onChange={(e) => setRoomDescription(e.target.value)}
                  rows={2}
                  className="ap-input ap-textarea"
                  aria-describedby="room-description-help"
                  placeholder="e.g. A quiet, garden-facing room with a private balcony."
                />
              </div>
            </section>

            {/* ---------------------------------------------------------------
                2. Beds inside ONE room of this group.
               --------------------------------------------------------------- */}
            <section className="ap-card">
              <header className="ap-card-head">
                <span className="ap-card-head-no">2</span>
                <div className="ap-card-head-copy">
                  <h3 className="ap-card-title">{unfurnished ? "Room capacity" : semi ? "Bed & capacity" : monthly ? "Supplied beds & capacity" : "Bed layout & guest capacity"}</h3>
                  <p className="ap-card-sub">{unfurnished ? "No beds supplied. Set how many people each room can accommodate." : requireBeds ? "One room can have several bed types. Add the number of each below." : "Say if the bed stays, then set the room’s capacity."}</p>
                </div>
                {bedsOk && capacityOk && (!semi || bedsPerRoom > 0 || bedAnswer === "BRINGS") ? (
                  <span className="ap-card-tag">
                    <Check className="h-3.5 w-3.5" aria-hidden />
                    {unfurnished ? `Up to ${roomMaxGuests} people` : bedsPerRoom ? `${bedsPerRoom} ${bedsPerRoom === 1 ? "bed" : "beds"} · ${selectedBedTypeCount} ${selectedBedTypeCount === 1 ? "type" : "types"}` : "Tenant brings the bed"}
                  </span>
                ) : (
                  <span className="ap-card-tag is-todo">{!capacityOk ? "Set capacity" : semi && !bedAnswer ? "Does the bed stay?" : "Add beds"}</span>
                )}
              </header>

              <div className="ap-card-body space-y-3">
                {semi && <SupplyRow item="BED" whole={false} name={roomTypeOk ? roomType : "this room"} value={bedAnswer} onChange={value => {
                  setBedStays(value === "STAYS");
                  setTenantBrings([...tenantBrings.filter(key => key !== "BED"), ...(value === "BRINGS" ? ["BED" as const] : [])]);
                  if (value === "BRINGS") for (const key of selectedBedTypes) changeBed(key, -(Number(beds[key]) || 0));
                }} />}
                {!unfurnished && (!semi || bedAnswer === "STAYS") && <>
                {selectedBedTypes.length > 0 ? <div className="ap-bed-layout-summary" aria-live="polite" aria-atomic="true">
                  <span className="ap-bed-layout-label">In each room</span>
                  <ul aria-label="Selected bed combination">
                    {selectedBedTypes.map((key, index) => <li key={key}>
                      {index > 0 ? <span className="ap-bed-layout-plus" aria-hidden>+</span> : null}
                      <span className="ap-bed-layout-chip"><strong>{beds[key]}</strong>{key.charAt(0).toUpperCase() + key.slice(1)}{beds[key] === 1 ? " bed" : " beds"}</span>
                    </li>)}
                  </ul>
                </div> : null}
                <div className="ap-beds">
                  {[
                    { key: "twin", label: "Twin", size: "99 × 191 cm" },
                    { key: "full", label: "Full", size: "137 × 191 cm" },
                    { key: "queen", label: "Queen", size: "152 × 203 cm" },
                    { key: "king", label: "King", size: "193 × 203 cm" },
                  ].map(({ key: k, label, size }) => {
                    const BedIcon = BED_ICONS[k];
                    const bedCount = beds[k] ?? 0;
                    return (
                      <div key={k} className={`ap-bed${bedCount > 0 ? " is-on" : ""}`}>
                        <div className="ap-bed-top">
                          <span className="ap-bed-ico">{BedIcon ? <BedIcon className="h-4 w-4" /> : null}</span>
                          <span className="ap-bed-copy"><span className="ap-bed-name">{label} bed</span><span className="ap-bed-size">{size}</span></span>
                        </div>
                        <div className="ap-bed-step">
                          <button type="button" aria-label={`Remove one ${k} bed`} onClick={() => changeBed(k, -1)} disabled={bedCount === 0} className="ap-bed-step-btn">
                            <Minus className="h-3.5 w-3.5" />
                          </button>
                          <span className="ap-bed-step-val" aria-live="polite">{bedCount}</span>
                          <button type="button" aria-label={`Add one ${k} bed`} onClick={() => changeBed(k, 1)} className="ap-bed-step-btn is-plus">
                            <Plus className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
                </>}

                <div className="ap-bedroom-capacity ap-room-capacity">
                  <div className="ap-bedroom-capacity-copy">
                    <div className="ap-room-capacity-heading">
                      <label className="ap-label" htmlFor="room-max-guests">{unfurnished ? "People per room" : "Guests per room"} <span className="text-[#9d4031]">*</span></label>
                      <span className={`ap-room-capacity-status${capacityOk ? " is-set" : ""}`} aria-live="polite">{capacityOk ? <><Check className="h-3 w-3" aria-hidden />Set</> : "Required"}</span>
                    </div>
                    <p id="room-max-guests-help" className="ap-note">Applies to each room in this group.</p>
                  </div>
                  <div className="ap-bedroom-capacity-controls">
                    <div className={`ap-stepper ap-bedroom-capacity-stepper${capacityOk ? " is-set" : ""}`}>
                      <button type="button" className="ap-step-btn" aria-label="One fewer guest per room" disabled={Number(roomMaxGuests) <= 1} onClick={() => setRoomMaxGuests(Number(roomMaxGuests) - 1)}><Minus className="h-4 w-4" aria-hidden /></button>
                      <input id="room-max-guests" type="text" inputMode="numeric" required aria-required="true" aria-describedby="room-max-guests-help" value={roomMaxGuests} placeholder="Set" onChange={(event) => { const raw = event.target.value.replace(/[^0-9]/g, "").slice(0, 2); setRoomMaxGuests(raw ? Number(raw) : ""); }} />
                      <button type="button" className="ap-step-btn is-plus" aria-label="One more guest per room" disabled={Number(roomMaxGuests) >= 99} onClick={() => setRoomMaxGuests(Math.max(0, Number(roomMaxGuests) || 0) + 1)}><Plus className="h-4 w-4" aria-hidden /></button>
                    </div>
                    <span className="ap-bedroom-capacity-unit">{unfurnished ? "people" : "guests"}</span>
                  </div>
                </div>

                {shouldConfirmMixedBeds ? (
                  <p className="m-0 ap-note is-strong">
                    <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
                    <span>
                      <strong>Are these beds together in every room?</strong> This setup means all {roomCountNum} {roomType || "rooms"} contain{" "}
                      <strong>{selectedBedsSummary}</strong> each. If the beds belong to different rooms, save them as separate groups, for example 3 rooms with 1 Queen, then 2 rooms with 1 King.
                    </span>
                  </p>
                ) : null}
                {roomCountNum > 0 && !bedsOk ? (
                  <p className="m-0 ap-note is-strong">
                    <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden />
                    Room count is set but no beds yet. Add at least one bed.
                  </p>
                ) : null}
              </div>
            </section>

            {/* The building, floor by floor: this group's rooms and what else is there */}
            {isMultiStorey ? (
              <FloorPlanner
                id="rooms-floors"
                cardNo={floorsNo}
                totalFloors={floorOptions.length}
                roomType={roomTypeOk ? roomType : ""}
                roomCount={roomCountNum}
                roomFloors={roomFloors}
                distribution={roomFloorDistribution}
                definedRooms={definedRooms}
                floorUses={floorUses}
                setFloorUses={setFloorUses}
                onPlus={plusFloor}
                onMinus={minusFloor}
                canPlus={canPlusFloor}
                canMinus={canMinusFloor}
                onSetCount={setFloorCount}
                onSpreadEvenly={spreadEvenly}
              />
            ) : null}

            {/* ---------------------------------------------------------------
                Bathroom and what is inside the room.
               --------------------------------------------------------------- */}
            <section className="ap-card">
              <header className="ap-card-head">
                <span className="ap-card-head-no">{bathNo}</span>
                <div className="ap-card-head-copy">
                  <h3 className="ap-card-title">{monthly ? "Bathroom and room features" : "Bathroom and amenities"}</h3>
                  <p className="ap-card-sub">{monthly ? "Select the features tenants can use during the lease." : "Only what guests find inside this room."}</p>
                </div>
                <span className={`ap-card-tag${bathItems.length + otherAmenities.length > 0 ? "" : " is-todo"}`}>
                  {bathItems.length + otherAmenities.length > 0 ? `${bathItems.length + otherAmenities.length} selected` : "Optional"}
                </span>
              </header>

              <div className="ap-card-body">
                <div className="ap-fields-3">
                  <div className="sm:col-span-2">
                    <span className="ap-label">Bathroom</span>
                    <div className="ap-toggles is-seg" role="radiogroup" aria-label="Bathroom type">
                      {[
                        { value: "yes" as const, label: "Private", help: "Only this room" },
                        { value: "no" as const, label: "Shared", help: "Used by others" },
                      ].map((option) => (
                        <button
                          key={option.value}
                          type="button"
                          role="radio"
                          aria-checked={bathPrivate === option.value}
                          onClick={() => setBathPrivate(option.value)}
                          className={`ap-toggle${bathPrivate === option.value ? " is-on" : ""}`}
                        >
                          {option.label}
                          <span className="ap-toggle-help">{option.help}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                  {!monthly && <div>
                    <label htmlFor="towel-color" className="ap-label">Towel colour</label>
                    <input
                      id="towel-color"
                      value={towelColor}
                      onChange={(e) => setTowelColor(e.target.value)}
                      className={`ap-input${towelColor.trim() ? " is-set" : ""}`}
                      placeholder="e.g. white"
                    />
                  </div>}
                </div>
              </div>

              <div className="ap-card-body space-y-3">
                {monthly && <div>
                  <span className="ap-label">Fixed fittings</span>
                  {amenityChecks([WATER_HEATER], otherAmenities, setOtherAmenities, MONTHLY_BATHROOM_ICONS)}
                </div>}
                <div>
                  <span className="ap-label">{monthly ? "Bathroom features" : "In the bathroom"}</span>
                  {amenityChecks(monthly ? LONG_STAY_BATHROOM_FEATURES : BATH_ITEMS, bathItems, setBathItems, MONTHLY_BATHROOM_ICONS)}
                </div>
              </div>

              {semi && <div className="ap-card-body space-y-3">
                <span className="ap-label">Stays, or tenant brings?</span>
                <SupplySplit keys={["WARDROBE", "SEATING", "TABLE"]} whole={false} name={roomTypeOk ? roomType : "this room"}
                  items={otherAmenities} setItems={setOtherAmenities} text={otherAmenitiesText} setText={setOtherAmenitiesText} brings={tenantBrings} setBrings={setTenantBrings} />
                {furnishingNeed ? <p className="m-0 ap-note is-strong" role="status"><AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />{furnishingNeed.text}</p>
                  : couldBeFurnished(layout) ? <p className={split.said} role="status"><Check aria-hidden />Everything stays, so you can list this room as Furnished in Listing setup.</p> : null}
              </div>}

              <div className="ap-card-body">
                <span className="ap-label">{unfurnished ? "Room features" : "In the room"}</span>
                {amenityChecks(unfurnished ? UNFURNISHED_ROOM_ITEMS : semi ? ROOM_ITEMS.filter(item => !isMainItem(item)) : ROOM_ITEMS, otherAmenities, setOtherAmenities, OTHER_AMENITIES_ICONS)}
                {monthly && !unfurnished && <div className="mt-3">
                  <span className="ap-label">Supplied bathroom items</span>
                  {amenityChecks(LONG_STAY_BATHROOM_SUPPLIES, bathItems, setBathItems, MONTHLY_BATHROOM_ICONS)}
                </div>}
                <label htmlFor="room-extra-amenities" className="ap-label mt-3">
                  Something missing? <span className="font-normal text-[#566b65]">separate with commas</span>
                </label>
                <input
                  id="room-extra-amenities"
                  value={otherAmenitiesText}
                  onChange={(e) => setOtherAmenitiesText(e.target.value)}
                  className="ap-input"
                  placeholder={unfurnished ? "e.g. balcony, curtain rails" : "e.g. minibar, balcony, mosquito net"}
                />
              </div>
            </section>

            {/* ---------------------------------------------------------------
                Photos on the left, the rate and the save on the right: the
                last things to do before the group is saved.
               --------------------------------------------------------------- */}
            <section className="ap-card">
              <header className="ap-card-head">
                <span className="ap-card-head-no">{finishNo}</span>
                <div className="ap-card-head-copy">
                  <h3 className="ap-card-title">Photos and price</h3>
                  <p className="ap-card-sub">Add three photos, set the base rate and guest pricing, then save the group.</p>
                </div>
                <span className={`ap-card-tag${canAddRoomType ? "" : " is-todo"}`}>
                  {canAddRoomType ? (
                    <>
                      <Check className="h-3.5 w-3.5" aria-hidden />
                      Ready to save
                    </>
                  ) : (
                    `${requiredChecks.length - completedChecks} left`
                  )}
                </span>
              </header>

              <div className="ap-split">
                <div className="ap-split-main">
                  <RoomPhotoSlots
                    images={roomImages}
                    onUpload={(files) => {
                      if (files) onPickRoomImages(files);
                    }}
                    onRemove={(index) => {
                      setRoomImages((prev) => prev.filter((_, i) => i !== index));
                      setRoomImageSaved((prev) => prev.filter((_, i) => i !== index));
                      setRoomImageUploading((prev) => prev.filter((_, i) => i !== index));
                    }}
                    saved={roomImageSaved}
                    uploading={roomImageUploading}
                  />
                </div>

                <aside className="ap-split-side">
                  {!monthly && (() => {
                    const roomGuests = capacityOk ? Number(roomMaxGuests) : 0;
                    const roomName = roomTypeOk ? roomType : "room";
                    const ruleText = !priceOk
                      ? `Set the rate for one ${roomName} per night.`
                      : unitPricingMode === "EXTRA_GUEST"
                        ? (guestPricingOk
                          ? `Covers ${unitIncludedGuests} guest${Number(unitIncludedGuests) === 1 ? "" : "s"}, then TZS ${Number(unitExtraGuestFee).toLocaleString("en-US")} per extra guest`
                          : "Extra guest fee not finished")
                        : roomGuests > 0 ? `Same price for up to ${roomGuests} guests` : "Same price for every booking";
                    const allRooms = roomCountNum > 1 && priceOk
                      ? `All ${roomCountNum} rooms for one night: TZS ${(Number(pricePerNight) * roomCountNum).toLocaleString("en-US")} before the NoLSAF fee.`
                      : null;
                    return <>
                      <span className="ap-label">Nightly rate, one {roomName} <span className="text-[#9d4031]">*</span></span>
                      <div className={`ap-np-summary${priceOk && guestPricingOk ? " is-set" : ""}`}>
                        <span className="ap-np-summary-ico" aria-hidden><Banknote className="h-4 w-4" /></span>
                        <div className="min-w-0 flex-1">
                          <strong className="ap-np-summary-value">{priceOk ? `TZS ${Number(pricePerNight).toLocaleString("en-US")}` : "Not set"}{priceOk ? <small> per night</small> : null}</strong>
                          <span className={`ap-np-summary-rule${priceOk && !guestPricingOk ? " is-warn" : ""}`}>{ruleText}</span>
                          {allRooms ? <span className="ap-np-summary-rule">{allRooms}</span> : null}
                        </div>
                        <button type="button" className={`ap-btn${priceOk ? "" : " is-primary"}`} onClick={() => setRoomPriceOpen(true)}>
                          {priceOk ? <><Pencil className="h-4 w-4" />Edit</> : <><Banknote className="h-4 w-4" />Set rate</>}
                        </button>
                      </div>
                      <NightlyPriceDialog
                        open={roomPriceOpen}
                        onClose={() => setRoomPriceOpen(false)}
                        value={{ pricePerNight, pricingMode: unitPricingMode, includedGuests: unitIncludedGuests, extraGuestFee: unitExtraGuestFee }}
                        guestCapacity={roomGuests}
                        commissionPercent={commissionPercent}
                        subject={`One ${roomName}`}
                        priceLabel={`Your rate for one ${roomName} per night`}
                        note={allRooms}
                        onSave={(next) => {
                          setPricePerNight(next.pricePerNight);
                          setUnitPricingMode(next.pricingMode);
                          setUnitIncludedGuests(next.includedGuests);
                          setUnitExtraGuestFee(next.extraGuestFee);
                        }}
                      />
                    </>;
                  })()}

                  <ul className="ap-checklist is-stacked">
                    {requiredChecks.map((item) => (
                      <li key={item.label} className={item.done ? "is-done" : ""}>
                        <span className="ap-checklist-dot">{item.done ? <Check className="h-3 w-3" /> : null}</span>
                        {item.label}
                      </li>
                    ))}
                  </ul>
                  {isMultiStorey && roomsCountOk && !floorsOk ? (
                    <p className="m-0 ap-note is-strong">
                      <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
                      Rooms placed on floors must equal the number of rooms.
                    </p>
                  ) : null}

                  <button
                    type="button"
                    onClick={addRoomType}
                    disabled={!canAddRoomType}
                    className="ap-btn is-primary is-block"
                  >
                    {editingRoomIndex !== null ? "Update" : "Save"} {roomTypeOk ? `${roomType} ` : ""}group
                    <ArrowRight className="h-4 w-4" />
                  </button>
                </aside>
              </div>
            </section>

            {/* ---------------------------------------------------------------
                Saved room groups: review, edit, duplicate or remove.
               --------------------------------------------------------------- */}
            <section className="ap-card">
              <header className="ap-card-head">
                <span className="ap-card-head-no">{savedNo}</span>
                <div className="ap-card-head-copy">
                  <h3 className="ap-card-title">Saved room groups</h3>
                  <p className="ap-card-sub">
                    {definedRooms.length > 0
                      ? `${savedRoomsTotal} ${savedRoomsTotal === 1 ? "room" : "rooms"} in ${definedRooms.length} ${definedRooms.length === 1 ? "group" : "groups"}`
                      : "Each group you save lands here."}
                  </p>
                </div>
                {definedRooms.length > 0 ? (
                  <span className="ap-card-tag">
                    <Check className="h-3.5 w-3.5" aria-hidden />
                    {definedRooms.length} saved
                  </span>
                ) : (
                  <span className="ap-card-tag is-todo">None yet</span>
                )}
              </header>

              {definedRooms.length === 0 ? (
                <div className="ap-card-body">
                  <p className="m-0 ap-note">Nothing saved yet. Fill in the cards above and press Save group.</p>
                </div>
              ) : (
                <ul className="ap-floor-list">
                  {definedRooms.map((r, idx) => {
                    const isCollapsed = collapsed.has(idx);
                    const isEditing = editingRoomIndex === idx;
                    const dist = r?.floorDistribution && typeof r.floorDistribution === "object" ? (r.floorDistribution as Record<number, number>) : null;
                    const distLabel = dist
                      ? Object.keys(dist)
                          .map((k) => Number(k))
                          .filter((n) => Number.isFinite(n) && Number(dist[n]) > 0)
                          .sort((x, y) => x - y)
                          .map((f) => `${floorLabel(f)} ${dist[f] ?? 0}`)
                          .join(" · ")
                      : "";
                    const bedLabel = [
                      { key: "twin", label: "Twin" },
                      { key: "full", label: "Full" },
                      { key: "queen", label: "Queen" },
                      { key: "king", label: "King" },
                    ]
                      .filter(({ key }) => Number(r.beds?.[key]) > 0)
                      .map(({ key, label }) => `${r.beds[key]} ${label}`)
                      .join(" + ") || "No beds supplied";
                    const meta = [
                      bedLabel,
                      Number(r.maxGuestsPerUnit) > 0 ? `Sleeps ${r.maxGuestsPerUnit} per room` : "Capacity needed",
                      Number(r.extraGuestFee) > 0 ? `+TZS ${Number(r.extraGuestFee).toLocaleString("en-US")} per extra guest` : "Flat guest rate",
                      r.bathPrivate === "yes" ? "Private bath" : "Shared bath",
                      r.smoking === "yes" ? "Smoking" : "No smoking",
                      distLabel ? `Floors ${distLabel}` : "",
                    ].filter(Boolean).join(" · ");
                    const photos: string[] = Array.isArray(r.roomImages) ? r.roomImages : [];
                    const thumb = photos[0];
                    return (
                      <li key={idx} className={isEditing ? "ap-saved-item is-editing" : "ap-saved-item"}>
                        <div className="ap-saved">
                          <button
                            type="button"
                            onClick={() => toggleCollapsed(idx)}
                            className="ap-saved-main"
                            aria-expanded={!isCollapsed}
                          >
                            {thumb ? (
                              <span className="ap-saved-thumb">
                                {/^https?:\/\//i.test(thumb) ? (
                                  <Image src={thumb} alt="" width={64} height={48} className="h-full w-full object-cover" />
                                ) : (
                                  // eslint-disable-next-line @next/next/no-img-element
                                  <img src={thumb} alt="" className="h-full w-full object-cover" />
                                )}
                              </span>
                            ) : (
                              <span className="ap-floor-no">{String(r.roomType || "R").charAt(0)}</span>
                            )}
                            <span className="min-w-0 flex-1">
                              <span className="flex min-w-0 items-center gap-2">
                                <span className="truncate text-[13.5px] font-semibold text-[#063f3a]">
                                  {r.roomsCount} × {r.roomType}
                                </span>
                                {isEditing ? <span className="ap-card-tag is-todo">Editing</span> : null}
                              </span>
                              <span className="block truncate text-[11.5px] text-[#566b65]">{meta}</span>
                            </span>
                            {!monthly && Number(r.pricePerNight) > 0 ? (
                              <span className="ap-saved-price">
                                <strong>TZS {Number(r.pricePerNight).toLocaleString("en-US")}</strong>
                                <span>per night</span>
                              </span>
                            ) : null}
                            <ChevronDown className={`h-4 w-4 shrink-0 text-[#566b65] transition-transform ${isCollapsed ? "" : "rotate-180"}`} />
                          </button>

                          <div className="ap-saved-actions">
                            <button
                              type="button"
                              onClick={() => onEditRoom(idx)}
                              disabled={isEditing}
                              className="ap-icon-btn"
                              title="Edit this group"
                              aria-label={`Edit ${r.roomsCount} × ${r.roomType}`}
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => onDuplicateRoom(idx)}
                              className="ap-icon-btn"
                              title="Start a new group from this one"
                              aria-label={`Duplicate ${r.roomsCount} × ${r.roomType}`}
                            >
                              <Copy className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => onRemoveRoom(idx)}
                              className="ap-icon-btn is-danger"
                              title="Remove this group"
                              aria-label={`Remove ${r.roomsCount} × ${r.roomType}`}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>

                        {!isCollapsed ? (
                          <div className="ap-sheet">
                            {/* Photos: the cover large, the rest as a strip */}
                            <div className="ap-mosaic">
                              {photos.length === 0 ? (
                                <p className="m-0 ap-note">No photos for this group.</p>
                              ) : (
                                photos.slice(0, 5).map((u: string, i: number) => {
                                  const more = i === 4 && photos.length > 5 ? photos.length - 5 : 0;
                                  return (
                                    <div key={i} className={i === 0 ? "ap-mosaic-cover" : "ap-mosaic-thumb"}>
                                      {/^https?:\/\//i.test(u) ? (
                                        <Image src={u} alt={`${r.roomType} photo ${i + 1}`} fill sizes={i === 0 ? "420px" : "110px"} className="object-cover" />
                                      ) : (
                                        // eslint-disable-next-line @next/next/no-img-element
                                        <img src={u} alt={`${r.roomType} photo ${i + 1}`} className="absolute inset-0 h-full w-full object-cover" />
                                      )}
                                      {i === 0 ? <span className="ap-photo-tag">{photos.length} {photos.length === 1 ? "photo" : "photos"}</span> : null}
                                      {more > 0 ? <span className="ap-mosaic-more">+{more}</span> : null}
                                    </div>
                                  );
                                })
                              )}
                            </div>

                            <div className="ap-sheet-info">
                              {r.roomDescription ? (
                                <div>
                                  <p className={`m-0 text-[13px] leading-5 text-[#304d46] ${openDescriptions.has(idx) ? "" : "ap-clamp-2"}`}>
                                    {r.roomDescription}
                                  </p>
                                  {String(r.roomDescription).length > 160 ? (
                                    <button type="button" onClick={() => toggleDescription(idx)} className="ap-sum-link mt-1">
                                      {openDescriptions.has(idx) ? "Show less" : "Read more"}
                                    </button>
                                  ) : null}
                                </div>
                              ) : null}

                              <dl className="ap-spec">
                                <div><dt>Rooms</dt><dd>{r.roomsCount}</dd></div>
                                <div><dt>Beds per room</dt><dd>{bedLabel}</dd></div>
                                <div><dt>Bathroom</dt><dd>{r.bathPrivate === "yes" ? "Private" : "Shared"}</dd></div>
                                <div><dt>Smoking</dt><dd>{r.smoking === "yes" ? "Allowed" : "Not allowed"}</dd></div>
                                {r.towelColor ? <div><dt>Towel colour</dt><dd>{r.towelColor}</dd></div> : null}
                                {distLabel ? <div><dt>Floors</dt><dd>{distLabel}</dd></div> : null}
                                {!monthly && <>
                                  <div><dt>Nightly rate</dt><dd className="font-mono tabular-nums">TZS {Number(r.pricePerNight || 0).toLocaleString("en-US")}</dd></div>
                                  <div><dt>All rooms, one night</dt><dd className="font-mono tabular-nums">TZS {(Number(r.pricePerNight || 0) * Number(r.roomsCount || 0)).toLocaleString("en-US")}</dd></div>
                                </>}
                              </dl>

                              {[
                                { label: "In the bathroom", items: Array.isArray(r.bathItems) ? r.bathItems : [], icons: BATHROOM_ICONS },
                                { label: "In the room", items: Array.isArray(r.otherAmenities) ? r.otherAmenities : [], icons: OTHER_AMENITIES_ICONS },
                              ].map(({ label, items, icons }) =>
                                items.length ? (
                                  <div key={label}>
                                    <span className="ap-label">
                                      {label} <span className="font-normal text-[#566b65]">{items.length}</span>
                                    </span>
                                    <div className="flex flex-wrap gap-1">
                                      {(openAmenities.has(`${idx}-${label}`) ? items : items.slice(0, 6)).map((item: string) => {
                                        const Icon = (icons as any)[item];
                                        return (
                                          <span key={item} className="ap-chip-static">
                                            {Icon ? <Icon className="h-3 w-3" aria-hidden /> : null}
                                            {item}
                                          </span>
                                        );
                                      })}
                                      {items.length > 6 ? (
                                        <button type="button" onClick={() => toggleAmenities(`${idx}-${label}`)} className="ap-chip-static is-more">
                                          {openAmenities.has(`${idx}-${label}`) ? "Show less" : `+${items.length - 6} more`}
                                        </button>
                                      ) : null}
                                    </div>
                                  </div>
                                ) : null
                              )}

                            </div>
                          </div>
                        ) : null}
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>

          </div>
        </div>
      )}

      {isVisible && longStaySlot}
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
