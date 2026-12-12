import type { PropertyDraft } from "./types";
import { readElectricityRule } from "./electricityRule";
const HOTEL_STAR_TO_NUMBER: Record<string, number> = {
  basic: 1, simple: 2, moderate: 3, high: 4, luxury: 5,
};

export function numOrNull(value: unknown): number | null {
  if (value === "" || value == null) return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

export function inferBasePrice(rooms: PropertyDraft["roomsSpec"]): number | null {
  const prices = rooms
    .map((room) => Number(room.pricePerNight))
    .filter((price) => Number.isFinite(price) && price > 0);
  return prices.length ? Math.min(...prices) : null;
}

function fmtWindow(from: string, to = "") {
  const f = String(from || "").trim();
  const t = String(to || "").trim();
  if (f && t) return `${f} - ${t}`;
  if (f) return `From ${f}`;
  if (t) return `Until ${t}`;
  return "";
}

export function toApiHouseRules(d: PropertyDraft) {
  const out: Record<string, unknown> = {};
  const checkIn = fmtWindow(d.houseRules.checkInFrom, d.houseRules.checkInTo);
  const checkOut = fmtWindow(d.houseRules.checkOutFrom, d.houseRules.checkOutTo);
  if (checkIn) out.checkIn = checkIn;
  if (checkOut) out.checkOut = checkOut;
  if (typeof d.houseRules.petsAllowed === "boolean") out.pets = d.houseRules.petsAllowed;
  if (d.houseRules.petsNote.trim()) out.petsNote = d.houseRules.petsNote.trim();
  if (typeof d.houseRules.smokingNotAllowed === "boolean") out.smoking = d.houseRules.smokingNotAllowed;
  if (d.houseRules.other.trim()) out.other = d.houseRules.other.trim();
  return Object.keys(out).length ? out : null;
}

function nearbyFacilitiesToServiceTags(list: PropertyDraft["services"]["nearbyFacilities"]): string[] {
  const map: Record<string, string> = {
    Hospital: "Near hospital",
    Pharmacy: "Near pharmacy",
    Polyclinic: "Near polyclinic",
    Clinic: "Near clinic",
    "Police station": "Near police station",
    Airport: "Near airport",
    "Bus station": "Near bus station",
    "Petrol station": "Near petrol station",
    "Main road": "Near main road",
  };
  return Array.from(new Set((list || []).map((facility) => map[String(facility.type || "")]).filter(Boolean)));
}

function servicesToTags(s: PropertyDraft["services"]): string[] {
  const out: string[] = [];
  if (s.parking === "free") out.push("Free parking");
  if (s.parking === "paid") out.push(`Paid parking (${s.parkingPrice || 0} TZS)`);
  if (s.breakfastIncluded) out.push("Breakfast included");
  if (s.breakfastAvailable) out.push("Breakfast available");
  if (s.restaurant) out.push("Restaurant");
  if (s.bar) out.push("Bar");
  if (s.pool) out.push("Pool");
  if (s.sauna) out.push("Sauna");
  if (s.laundry) out.push("Laundry");
  if (s.roomService) out.push("Room service");
  if (s.security24) out.push("24h security");
  if (s.firstAid) out.push("First aid");
  if (s.fireExtinguisher) out.push("Fire extinguisher");
  if (s.onSiteShop) out.push("On-site shop");
  if (s.nearbyMall) out.push("Nearby mall");
  if (s.socialHall) out.push("Social hall");
  if (s.sportsGames) out.push("Sports & games");
  if (s.gym) out.push("Gym");
  return out;
}

export function toApiServices(d: PropertyDraft) {
  const s = d.services;
  const servicesObj: Record<string, unknown> = {
    ...(s.parking && s.parking !== "no" ? { parking: s.parking } : {}),
    ...(s.parking === "paid" && s.parkingPrice ? { parkingPrice: Number(s.parkingPrice) } : {}),
    ...(s.breakfastIncluded ? { breakfastIncluded: true } : {}),
    ...(s.breakfastAvailable ? { breakfastAvailable: true } : {}),
    ...(s.restaurant ? { restaurant: true } : {}),
    ...(s.bar ? { bar: true } : {}),
    ...(s.pool ? { pool: true } : {}),
    ...(s.sauna ? { sauna: true } : {}),
    ...(s.laundry ? { laundry: true } : {}),
    ...(s.roomService ? { roomService: true } : {}),
    ...(s.security24 ? { security24: true } : {}),
    ...(s.firstAid ? { firstAid: true } : {}),
    ...(s.fireExtinguisher ? { fireExtinguisher: true } : {}),
    ...(s.onSiteShop ? { onSiteShop: true } : {}),
    ...(s.nearbyMall ? { nearbyMall: true } : {}),
    ...(s.socialHall ? { socialHall: true } : {}),
    ...(s.sportsGames ? { sportsGames: true } : {}),
    ...(s.gym ? { gym: true } : {}),
    ...(d.acceptGroupBookings ? { acceptGroupBookings: true } : {}),
    ...(d.freeCancellation ? { freeCancellation: true } : {}),
  };

  const tags = Array.from(new Set([
    ...servicesToTags(s),
    ...nearbyFacilitiesToServiceTags(s.nearbyFacilities),
    ...(d.freeCancellation ? ["Free cancellation"] : []),
    ...(d.acceptGroupBookings ? ["Group stay"] : []),
    ...d.paymentModes.map((mode) => `Payment: ${mode}`),
  ]));
  if (tags.length) servicesObj.tags = tags;
  if (s.nearbyFacilities.length) servicesObj.nearbyFacilities = s.nearbyFacilities;
  return servicesObj;
}

export function ruleBoolean(...values: unknown[]): boolean | null {
  for (const value of values) {
    if (typeof value === "boolean") return value;
    if (value === "true") return true;
    if (value === "false") return false;
  }
  return null;
}
function ruleObject(value: unknown): Record<string, any> {
  if (typeof value === "string") { try { return ruleObject(JSON.parse(value)); } catch { return {}; } }
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, any> : {};
}
function ruleWindow(value: unknown): [string, string] {
  const text=String(value ?? "").trim();
  if (/^(until|by)\s+/i.test(text)) return ["",text.replace(/^(until|by)\s+/i,"").trim()];
  const parts=text.replace(/^from\s+/i,"").split(/\s*[–—-]\s*|\s+to\s+/i);
  return [parts[0]?.trim()||"",parts[1]?.trim()||""];
}
function hasServiceTag(services: Record<string, unknown>, expected: string) {
  const tags = services.tags;
  if (!Array.isArray(tags)) return false;
  const expectedKey = expected.trim().toLowerCase();
  return tags.some((tag) => typeof tag === "string" && tag.trim().toLowerCase() === expectedKey);
}

export function fromApiHouseRules(services: Record<string, unknown>): PropertyDraft["houseRules"] {
  const raw=ruleObject(services.houseRules), quiet=ruleWindow(raw.quietHours);
  const nights=Number(raw.overnightNights);
  const power=ruleObject(raw.electricity);
  return {
    checkInFrom:String(raw.checkInFrom ?? ruleWindow(raw.checkIn)[0]),
    checkInTo:String(raw.checkInTo ?? ruleWindow(raw.checkIn)[1]),
    checkOutFrom:String(raw.checkOutFrom ?? ruleWindow(raw.checkOut)[0]),
    checkOutTo:String(raw.checkOutTo ?? ruleWindow(raw.checkOut)[1]),
    smokingPolicy:["none","outside","allowed"].includes(raw.smokingPolicy)?raw.smokingPolicy:"",
    overnightGuests:["allowed","limited","none"].includes(raw.overnightGuests)?raw.overnightGuests:"",
    overnightNights:Number.isSafeInteger(nights)&&nights>0?nights:undefined,
    quietFrom:String(raw.quietFrom ?? quiet[0]),quietTo:String(raw.quietTo ?? quiet[1]),
    electricity:["INCLUDED","GUEST_PAYS","LIMITED"].includes(power.mode)?readElectricityRule(power):undefined,
    petsAllowed:ruleBoolean(raw.petsAllowed,raw.pets),petsNote:String(raw.petsNote??""),
    smokingNotAllowed:ruleBoolean(raw.smokingNotAllowed,raw.smoking),other:String(raw.other??"")
  };
}

export function fromApiPaymentModes(services: Record<string, unknown>) {
  if (Array.isArray(services.paymentModes)) return services.paymentModes.map(String);
  const tags = Array.isArray(services.tags) ? services.tags.map(String) : [];
  return tags
    .filter((tag) => tag.startsWith("Payment: "))
    .map((tag) => tag.replace(/^Payment:\s*/, ""))
    .filter(Boolean);
}

// The public property page and the web owner form read each room with a specific
// set of field names (roomType, roomsCount, bathItems, bathPrivate "yes"/"no",
// smoking "yes"/"no", otherAmenities, roomDescription, roomImages). The native
// wizard uses its own names (type, count, bathroomItems, bathroomPrivate bool,
// smokingAllowed bool, amenities, description, photos). We persist BOTH so the
// public page renders correctly AND the native wizard can still reload its draft.
export function toApiRoomsSpec(rooms: PropertyDraft["roomsSpec"]) {
  return rooms.map((r) => ({
    ...r, // keep native field names for the wizard's own reload/edit
    // web + public-page compatible aliases (derived fresh from native fields)
    roomType:        r.type === "Other" ? (r.otherType || r.type) : r.type,
    roomsCount:      Number(r.count) || 0,
    pricePerNight:   Number(r.pricePerNight) || 0,
    bathPrivate:     r.bathroomPrivate ? "yes" : "no",
    bathItems:       r.bathroomItems ?? [],
    smoking:         r.smokingAllowed ? "yes" : "no",
    otherAmenities:  r.amenities ?? [],
    roomDescription: r.description ?? "",
    roomImages:      r.photos ?? [],
  }));
}

// Inverse of toApiRoomsSpec: normalize whatever the API returns (could be in
// native names, web names, or both) back into a clean native RoomSpec so the
// wizard never crashes on a missing field (e.g. room.photos was undefined when
// a property was last saved by the web form, which uses roomImages).
export function fromApiRoomsSpec(raw: unknown): PropertyDraft["roomsSpec"] {
  if (typeof raw === "string") { try { raw = JSON.parse(raw); } catch { return []; } }
  if (!Array.isArray(raw)) return [];
  return raw.filter(r => r && typeof r === "object").map((r: any) => ({
    ...r,
    _localId:        String(r?._localId ?? Math.random().toString(36).slice(2)),
    type:            String(r?.roomType ?? r?.type ?? ""),
    otherType:       String(r?.otherType ?? ""),
    count:           String(r?.roomsCount ?? r?.count ?? "1"),
    beds: {
      twin:  Number(r?.beds?.twin)  || 0,
      full:  Number(r?.beds?.full)  || 0,
      queen: Number(r?.beds?.queen) || 0,
      king:  Number(r?.beds?.king)  || 0,
    },
    pricePerNight:   r?.pricePerNight != null ? String(r.pricePerNight) : "",
    bathroomPrivate: r?.bathPrivate != null ? r.bathPrivate !== "no" : typeof r?.bathroomPrivate === "boolean"
      ? r.bathroomPrivate
      : r?.bathPrivate === "no" ? false : true,
    smokingAllowed: r?.smoking != null ? r.smoking === "yes" : typeof r?.smokingAllowed === "boolean"
      ? r.smokingAllowed
      : r?.smoking === "yes",
    bathroomItems:   Array.isArray(r?.bathItems) ? r.bathItems
                   : Array.isArray(r?.bathroomItems) ? r.bathroomItems : [],
    amenities:       Array.isArray(r?.otherAmenities) ? r.otherAmenities
                   : Array.isArray(r?.amenities) ? r.amenities : [],
    description:     String(r?.roomDescription ?? r?.description ?? ""),
    photos:          Array.isArray(r?.roomImages) ? r.roomImages
                   : Array.isArray(r?.photos) ? r.photos : [],
  }));
}
