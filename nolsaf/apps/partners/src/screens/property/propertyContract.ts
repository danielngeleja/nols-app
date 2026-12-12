import { EMPTY_DRAFT, type PropertyDraft, type RoomSpec } from "./types";
import { bookingModeOfEntries, bookingModesForPropertyType } from "./bookingMode";
import { aggregateBedroomBeds, declaredGuestCapacity, hasCompleteBedrooms, sleepingCapacity } from "./listingInventory";
import { cleanFloorUses, parseFloorUses } from "./floorUses";
import { longStayTermsComplete, longStayTermsForServer, longStayTermsFromServer } from "./longStayTerms";
import { LONG_STAY_REQUIRED_AREAS, readPhotoAreas } from "./photoAreas";
import { getRegionCode, PROPERTY_TYPES } from "./data";
import { ruleBoolean, fromApiHouseRules, fromApiPaymentModes, fromApiRoomsSpec, toApiHouseRules, toApiRoomsSpec, toApiServices } from "./propertyAdapters";

export const freshPropertyDraft = (): PropertyDraft => JSON.parse(JSON.stringify(EMPTY_DRAFT));
const object = (v: unknown): Record<string, any> => { if (typeof v === "string") { try { return object(JSON.parse(v)); } catch { return {}; } } return v && typeof v === "object" && !Array.isArray(v) ? v : {}; };
const number = (v: unknown, fallback = 0) => v != null && v !== "" && Number.isFinite(Number(v)) ? Number(v) : fallback;
const integer = (v: unknown, min: number, max = Number.MAX_SAFE_INTEGER) => Number.isSafeInteger(Number(v)) && Number(v) >= min && Number(v) <= max;
export const propertyTypeLabel = (key: string) => PROPERTY_TYPES.find(t => t.key === key)?.label || key;
export const capacityOf = (r: RoomSpec) => r.bookingMode === "ENTIRE_UNIT" ? declaredGuestCapacity(r.bedrooms || []) : r.maxGuestsPerUnit ?? sleepingCapacity(r.beds);
export function inventoryTotals(rooms: RoomSpec[]) {
  return rooms.reduce((sum, r) => ({ bedrooms: sum.bedrooms + number(r.count) * (r.bookingMode === "ENTIRE_UNIT" ? r.bedrooms?.length || 0 : 1), guests: sum.guests + number(r.count) * capacityOf(r), units: sum.units + number(r.count) }), { bedrooms: 0, guests: 0, units: 0 });
}
export function hydrateProperty(value: unknown): PropertyDraft {
  const p = object(value); const row = p.data && !p.id ? object(p.data) : p;
  const services = Array.isArray(row.services) ? { tags: row.services } : object(row.services); const rooms = fromApiRoomsSpec(row.roomsSpec);
  const draft = freshPropertyDraft();
  for (const key of ["title", "type", "otherType", "buildingType", "regionName", "district", "ward", "street", "apartment", "city", "zip", "country", "description", "tourismSiteName"] as const) {
    if (row[key] != null) draft[key] = String(row[key]);
  }
  const namedType = PROPERTY_TYPES.find(t => t.key === draft.type || t.label.toLowerCase() === draft.type.toLowerCase());
  if (namedType) draft.type = namedType.key; else { draft.otherType = draft.type; draft.type = "OTHER"; }
  for (const key of ["totalFloors", "totalBedrooms", "totalBathrooms", "maxGuests", "latitude", "longitude"] as const) draft[key] = row[key] == null ? "" : String(row[key]);
  draft.hotelStar = ["basic", "simple", "moderate", "high", "luxury"][number(row.hotelStar) - 1] || String(row.hotelStar || "");
  draft.tourismSiteId = row.tourismSiteId == null ? null : number(row.tourismSiteId);
  draft.parkPlacement = row.parkPlacement === "INSIDE" || row.parkPlacement === "NEARBY" ? row.parkPlacement : "";
  draft.savedServices = services;
  const serviceKeys = new Set([...Object.keys(draft.services), "privateChef", "playground", "cleaningService", "parkingSpaces", "parkingCovered"]);
  draft.services = { ...draft.services, ...Object.fromEntries(Object.entries(services).filter(([key]) => serviceKeys.has(key))), parkingPrice: String(services.parkingPrice ?? ""), nearbyFacilities: Array.isArray(services.nearbyFacilities) ? services.nearbyFacilities.map((f: any, i: number) => ({ ...f, _localId: String(f._localId ?? `facility-${i}`), distanceKm: String(f.distanceKm ?? ""), reachableBy: Array.isArray(f.reachableBy) ? f.reachableBy : [] })) : [] };
  draft.roomsSpec = rooms;
  draft.bookingMode = bookingModeOfEntries(rooms);
  draft.rentalMode = row.rentalMode === "LONG_STAY" ? "LONG_STAY" : "NIGHTLY";
  draft.longStay = longStayTermsFromServer(row.longStay) || draft.longStay;
  draft.floorUses = parseFloorUses(services); draft.photoAreas = readPhotoAreas(row.photoAreas);
  draft.houseRules = fromApiHouseRules({ ...services, houseRules: row.houseRules || services.houseRules });
  draft.photos = Array.isArray(row.photos) ? row.photos.filter((url: unknown): url is string => typeof url === "string") : [];
  draft.acceptGroupBookings = Boolean(services.acceptGroupBookings) || (Array.isArray(services.tags) && services.tags.includes("Group stay"));
  const cancellation = ruleBoolean(services.freeCancellation);
  draft.freeCancellation = cancellation === true;
  draft.houseRules.cancellationPolicy = cancellation == null ? "" : cancellation ? "FREE" : "STANDARD";
  if (draft.rentalMode === "LONG_STAY") { const pets = ruleBoolean(object(object(row.longStay).residencyRules).petsAllowed); draft.houseRules.petsAllowed = pets; } draft.paymentModes = fromApiPaymentModes(services);
  return draft;
}

export function propertyHouseRules(draft: PropertyDraft) {
  const rules = { ...(toApiHouseRules(draft) || {}) }; const r = draft.houseRules;
  if (draft.rentalMode === "LONG_STAY") rules.pets = draft.longStay.petsAllowed;
  if (r.smokingPolicy) { rules.smokingPolicy = r.smokingPolicy; rules.smoking = r.smokingPolicy !== "allowed"; }
  if (r.overnightGuests) { rules.overnightGuests = r.overnightGuests; if (r.overnightGuests === "limited") rules.overnightNights = r.overnightNights; }
  if (r.quietFrom || r.quietTo) rules.quietHours = [r.quietFrom, r.quietTo].filter(Boolean).join(" to ");
  if (draft.rentalMode === "NIGHTLY" && r.electricity?.mode && r.electricity.mode !== "INCLUDED") rules.electricity = r.electricity;
  return rules;
}

export function propertyPayload(draft: PropertyDraft) {
  const totals = inventoryTotals(draft.roomsSpec); const monthly = draft.rentalMode === "LONG_STAY";
  const rooms = toApiRoomsSpec(draft.roomsSpec.map(r => ({ ...r, bookingMode: r.bookingMode || "ROOM", ...((r.bookingMode || "ROOM") === "ROOM" && draft.buildingType === "single_storey" ? { floors: [0], floorDistribution: { 0: Number(r.count) } } : {}), beds: r.bookingMode === "ENTIRE_UNIT" ? aggregateBedroomBeds(r.bedrooms || []) : r.beds, maxGuestsPerUnit: capacityOf(r), includedGuests: number(r.includedGuests, capacityOf(r)), extraGuestFee: number(r.extraGuestFee), pricePerNight: monthly ? "0" : r.pricePerNight })));
  const prices = rooms.map(r => r.pricePerNight).filter(price => price > 0);
  const managedTags = /^(Free parking|Paid parking|Breakfast included|Breakfast available|Restaurant|Bar|Pool|Sauna|Laundry|Room service|24h security|First aid|Fire extinguisher|On-site shop|Nearby mall|Social hall|Sports & games|Gym|Near |Free cancellation|Group stay|Payment:)/;
  const oldTags = Array.isArray(draft.savedServices.tags) ? draft.savedServices.tags.filter((tag): tag is string => typeof tag === "string" && !managedTags.test(tag)) : [];
  const generated = toApiServices(draft).tags;
  const tags = [...new Set([...oldTags, ...(Array.isArray(generated) ? generated : [])])];
  const services = { ...draft.savedServices, ...draft.services, tags, parkingPrice: draft.services.parking === "paid" ? number(draft.services.parkingPrice) : 0, acceptGroupBookings: draft.acceptGroupBookings, freeCancellation: draft.freeCancellation,
    paymentModes: draft.paymentModes, floorUses: cleanFloorUses(draft.floorUses, draft.buildingType === "multi_storey" ? number(draft.totalFloors) : 0), houseRules: propertyHouseRules(draft),
    parkingPeriod: monthly ? "month" : "day" };
  return {
    title: draft.title.trim(), type: draft.type === "OTHER" ? draft.otherType.trim() : draft.type,
    hotelStar: draft.type === "HOTEL" ? { basic: 1, simple: 2, moderate: 3, high: 4, luxury: 5 }[draft.hotelStar] || null : null,
    buildingType: draft.buildingType, totalFloors: draft.buildingType === "multi_storey" ? number(draft.totalFloors) : draft.buildingType === "single_storey" ? 1 : null,
    regionName: draft.regionName, regionId: getRegionCode(draft.regionName) || draft.regionName, district: draft.district, ward: draft.ward, street: draft.street, apartment: draft.apartment || null, city: draft.city, zip: draft.zip, country: draft.country,
    latitude: draft.latitude === "" ? null : number(draft.latitude), longitude: draft.longitude === "" ? null : number(draft.longitude),
    tourismSiteId: draft.tourismSiteId, parkPlacement: draft.parkPlacement || null,
    roomsSpec: rooms, services, houseRules: propertyHouseRules(draft),
    totalBedrooms: totals.bedrooms, totalBathrooms: number(draft.totalBathrooms), maxGuests: Math.max(1, totals.guests), description: draft.description,
    photos: draft.photos, photoAreas: Object.fromEntries(Object.entries(draft.photoAreas).filter(([url]) => draft.photos.includes(url))),
    basePrice: monthly ? 0 : prices.length ? Math.min(...prices) : null, currency: "TZS",
    rentalMode: draft.rentalMode, ...(monthly ? { longStay: longStayTermsComplete(draft.longStay) ? longStayTermsForServer(draft.longStay) : null } : {})
  };
}

export function validateInventoryEntry(room: RoomSpec, draft: PropertyDraft): string | null {
  const whole = room.bookingMode === "ENTIRE_UNIT"; const monthly = draft.rentalMode === "LONG_STAY";
  if (!(room.type === "Other" ? room.otherType : room.type).trim()) return "Name the room or unit type.";
  if (!integer(room.count, 1, 10000)) return "Enter a whole number of rooms or units, at least one.";
  if (Object.values(room.beds).some(n => !integer(n, 0))) return "Bed counts must be nonnegative whole numbers.";
  if (whole && room.bedrooms?.some(b => Object.values(b.beds).some(n => !integer(n, 0)))) return "Bedroom bed counts must be nonnegative whole numbers.";
  if (whole && !hasCompleteBedrooms(room.bedrooms)) return "Every bedroom needs a name, beds and a guest capacity.";
  if (!whole && !Object.values(room.beds).some(n => Number(n) > 0)) return "Add at least one bed.";
  if (!whole && !integer(room.maxGuestsPerUnit, 1, 99)) return "Declare a guest capacity of 1 to 99 per room.";
  if (room.photos.length < 3) return "Add at least three photos for each room or unit type.";
  if (!monthly && (!Number.isFinite(Number(room.pricePerNight)) || Number(room.pricePerNight) < 5000)) return "Nightly price must be at least TZS 5,000.";
  const capacity = capacityOf(room); const included = room.includedGuests ?? capacity; const fee = room.extraGuestFee ?? 0;
  if (!integer(included, 1, capacity) || !Number.isFinite(fee) || fee < 0 || (fee > 0 && included >= capacity)) return "Extra-guest pricing needs an included guest count below capacity and a positive fee.";
  if (!whole && draft.buildingType === "multi_storey") {
    const distribution = Object.entries(room.floorDistribution || {});
    if (!distribution.length || distribution.some(([floor, count]) => !integer(floor, 0, number(draft.totalFloors) - 1) || !integer(count, 1)) || distribution.reduce((sum, [, n]) => sum + n, 0) !== Number(room.count)) return "Assign every room to a valid floor; the floor counts must match the total.";
  }
  return null;
}

export function validatePropertyStep(step: number, d: PropertyDraft): string | null {
  if (step === 1) {
    if (d.title.trim().length < 3) return "Property name must have at least three characters.";
    if (!d.type || (d.type === "OTHER" && !d.otherType.trim())) return "Select and name the property type.";
    if (!d.buildingType || (d.buildingType === "multi_storey" && !integer(d.totalFloors, 2, 200))) return "Multi-storey buildings need a whole floor count between 2 and 200.";
    if (!d.regionName || !d.district || !d.ward || !d.street.trim()) return "Complete region, district, ward and street.";
    if (d.latitude === "" || d.longitude === "" || !Number.isFinite(Number(d.latitude)) || !Number.isFinite(Number(d.longitude)) || Math.abs(Number(d.latitude)) > 90 || Math.abs(Number(d.longitude)) > 180) return "Set a valid exact location using GPS, the map or coordinates.";
    if (d.type === "HOTEL" && !d.hotelStar) return "Select the hotel's star rating.";
    if (d.tourismSiteId && !d.parkPlacement) return "Choose whether the property is inside or near the tourism site.";
  }
  if (step === 2) {
    if (!bookingModesForPropertyType(propertyTypeLabel(d.type)).includes(d.bookingMode)) return "Choose a booking style supported by this property type.";
    if (d.rentalMode === "LONG_STAY" && (d.bookingMode !== "ENTIRE_UNIT" || d.eventHireIncluded)) return "A monthly rental must be one entire home, without event hire.";
  }
  if (step === 3) {
    if (!d.roomsSpec.length) return "Save at least one room or unit type.";
    if (d.bookingMode === "ENTIRE_UNIT" && (d.roomsSpec.length !== 1 || Number(d.roomsSpec[0].count) !== 1)) return "An entire-place listing has one home; choose separate units for multiple units.";
    for (const room of d.roomsSpec) { const error = validateInventoryEntry(room, d); if (error) return error; if ((d.bookingMode === "ROOM") !== (room.bookingMode !== "ENTIRE_UNIT") || (d.bookingMode === "UNITS") !== (room.unitStyle === "UNIT")) return "Saved room types do not match the selected booking style."; }
    if (d.rentalMode === "LONG_STAY" && !longStayTermsComplete(d.longStay)) return "Complete monthly rent, lease terms, bills, occupancy and availability date.";
    if (d.rentalMode === "LONG_STAY") {
      const today = new Date(Date.now() + 3 * 3600000).toISOString().slice(0, 10);
      if (d.longStay.availableFrom < today || d.longStay.availableFrom > new Date(Date.parse(`${today}T00:00:00Z`) + 365 * 86400000).toISOString().slice(0, 10)) return "Monthly availability must be today or within the next 12 months.";
    }
  }
  if (step === 4) {
    if (d.services.parking === "paid" && !(Number(d.services.parkingPrice) > 0)) return "Enter the paid parking price.";
    if (d.services.parkingSpaces != null && !integer(d.services.parkingSpaces, 0)) return "Parking spaces must be a nonnegative whole number.";
    for (const facility of d.services.nearbyFacilities) if (!facility.type || !facility.name.trim() || (facility.distanceKm !== "" && (!Number.isFinite(Number(facility.distanceKm)) || Number(facility.distanceKm) < 0))) return "Nearby facilities need a name, type and valid nonnegative distance.";
  }
  if (step === 5) {
    if (!integer(d.totalBathrooms, 1)) return "Enter the total number of bathrooms.";
    const rulesError = validateHouseRules(d); if (rulesError) return rulesError;
  }
  if (step === 6) {
    if (d.photos.length < 3) return "Upload at least three property photos.";
    if (d.rentalMode === "LONG_STAY") for (const area of LONG_STAY_REQUIRED_AREAS) if (!d.photos.some(url => d.photoAreas[url] === area)) return `Monthly homes need a labelled ${area.toLowerCase()} photo.`;
  }
  return null;
}

export function propertyReadiness(draft: PropertyDraft) {
  return [1, 2, 3, 4, 5, 6].map(step => ({ step, error: validatePropertyStep(step, draft) }));
}

export function validateHouseRules(d: PropertyDraft): string | null {
    for (const time of [d.houseRules.checkInFrom, d.houseRules.checkInTo, d.houseRules.checkOutFrom, d.houseRules.checkOutTo, d.houseRules.quietFrom, d.houseRules.quietTo]) if (time && !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return "Use 24-hour times such as 14:00.";
    if (d.rentalMode === "NIGHTLY" && d.houseRules.electricity?.mode === "LIMITED" && (!Number.isSafeInteger(Number(d.houseRules.electricity.freeUnitsPerDay)) || Number(d.houseRules.electricity.freeUnitsPerDay) < 1 || Number(d.houseRules.electricity.freeUnitsPerDay) > 1000)) return "Enter the included electricity units per day.";
    if (d.houseRules.electricity?.perDayTzs != null && (!Number.isFinite(d.houseRules.electricity.perDayTzs) || d.houseRules.electricity.perDayTzs < 0 || d.houseRules.electricity.perDayTzs > 500000 || !Number.isInteger(d.houseRules.electricity.perDayTzs))) return "Estimated daily electricity cost must be a whole amount from 0 to 500,000 TZS.";
    if (Boolean(d.houseRules.quietFrom) !== Boolean(d.houseRules.quietTo)) return "Enter both the start and end of quiet hours.";
    if (d.houseRules.overnightGuests === "limited" && !integer(d.houseRules.overnightNights, 1, 31)) return "Set the permitted visitor nights per month.";
  return null;
}
