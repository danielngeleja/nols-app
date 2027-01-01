"use client";
import type { ReactNode } from "react";
import { useMemo, useRef, useState, useEffect, useCallback } from "react";
import { twMerge } from "tailwind-merge";
import { Check, Home, Building, Building2, TreePine, Hotel, HelpCircle, Car, Shield, Bus, Bed, BedDouble, BedSingle, CheckCircle2, AlertCircle, MapPin,
  Navigation, Crosshair, Users, X, ArrowRight, ImageIcon, Loader2, Hospital, Pill, Plane, Fuel, Route, Building as BuildingIcon, Lock, ExternalLink, Edit2, Clock, Bell, CalendarRange } from "lucide-react";
import axios from "axios";import { rememberSentListing } from "@/lib/sentListing";
import apiClient from "@/lib/apiClient";
import { ownerPropertyPath, resolveOwnerPropertyRef } from "@/lib/ownerPropertyRefs";
import { REGIONS, REGION_BY_ID } from "@/lib/tzRegions";
import { REGIONS_FULL_DATA } from "@/lib/tzRegionsFull";
import { aggregateBedroomBeds, bedsRequired, countPropertyBedrooms, declaredGuestCapacity, hasCompleteBedrooms, leaseListingCapacity, leaseUnitCapacity, furnishingGap, supplyAnswers, SUPPLY_ITEMS, suppliedItemsOf, tenantBringsOf, type SupplyKey, monthlyBathroomItems, monthlyRoomAmenities, monthlyRoomInventory, NO_SUPPLIED_BEDS, sleepingCapacity, type BedKey, type BedroomLayout } from "@/lib/listingInventory";
import { floorAnswer, floorsAnswered } from "@/lib/unitFloors";
import { bookingModeOfEntries, defaultBookingModeForPropertyType, isRoomOnlyPropertyType, isSeparateUnitEntry } from "@/lib/propertyBookingMode";
import { TotalsStep } from "./TotalsStep";
import { PhotosStep } from "./PhotosStep";
import { readPhotoAreas, roomPhotoPending, unitPhotoCoverage, type PhotoArea } from "@/lib/photoAreas";
import { readElectricityRule, type ElectricityRule } from "@/lib/electricityRule";
import { ROOM_ITEMS, UNIT_AMENITY_ITEMS, RoomsStep } from "./RoomsStep";
import LeasePreviewDialog, { leaseRulesPayload, livingRuleLines } from "@/components/longStay/LeasePreviewDialog";
import { LongStayApiBaseContext, OWNER_LONG_STAY_API } from "@/components/longStay/longStayApiBase";
import { MonthlyInventory } from "./MonthlyInventory";
import payout from "@/components/owner-payouts/owner-payouts.module.css";
import { SubmitIssueDialog } from "./SubmitIssueDialog";
import Popup from "@/components/ui/Popup";
import { addUploadFailure, issueFrom, STEP, photosWithoutRoomText, stepBlocker, todayEat, type ListingIssue, type MissingItem } from "./listingIssue";
import { EMPTY_LONG_STAY_TERMS, LongStayTermsCard, RentalModeSwitch, longStayTermsComplete, longStayTermsForServer, longStayTermsForUnit, longStayTermsFromServer, longStayTermsWithOccupancy, type LongStayTermsDraft } from "./LongStayTermsCard";
import { cleanFloorUses, parseFloorUses, type FloorUses } from "./floorUses";
import { ServicesStep } from "./ServicesStep";
import { ReviewStep } from "./ReviewStep";
import EventHireListingStep, { type EventListingHandle } from "@/components/events/EventHireListingStep";
import type { EventTerms } from "@/components/events/eventHireTypes";
import { AddPropertySection } from "./AddPropertySection";
import { StepFooter, StepNamesContext } from "./StepFooter";
import { listingStepOrder } from "./listingFlow";
import { ListingSetupStep, NightlyOffering } from "./ListingSetupStep";
import { restoreListingStep } from "./listingFlow";
import { readEventOwner } from "@/lib/salesPortfolioToken";
import { BasicsStep } from "./BasicsStep";
import { ResumeDraftScreen } from "./ResumeDraftScreen";
import "@/styles/add-property.css";

const api = apiClient;
function authify() {}

type BookingMode = "ROOM" | "ENTIRE_UNIT" | "UNITS";
const PROPERTY_TYPES = ["Villa","Apartment","Hotel","Lodge","Condo","Guest House","Bungalow","Cabin","Homestay","Townhouse","House","Other"] as const;

// Icon mapping for property types
const PROPERTY_TYPE_ICONS: Record<string, React.ComponentType<{ className?: string }>> = {
  "Villa": Building2,
  "Apartment": Building,
  "Hotel": Hotel,
  "Lodge": TreePine,
  "Condo": Building2,
  "Guest House": Home,
  "Bungalow": Home,
  "Cabin": TreePine,
  "Homestay": Home,
  "Townhouse": Building2,
  "House": Home,
  "Other": HelpCircle,
};

// Border and color mapping for property types
const PROPERTY_TYPE_STYLES: Record<string, { border: string; leftBorder: string; text: string; bg: string; hoverBorder: string }> = {
  "Villa":       { border: "border-blue-400",    leftBorder: "border-l-blue-400",    text: "text-blue-400",    bg: "from-[#1c2128] to-blue-900/30",    hoverBorder: "hover:border-blue-400" },
  "Apartment":   { border: "border-purple-400",  leftBorder: "border-l-purple-400",  text: "text-purple-400",  bg: "from-[#1c2128] to-purple-900/30",  hoverBorder: "hover:border-purple-400" },
  "Hotel":       { border: "border-amber-400",   leftBorder: "border-l-amber-400",   text: "text-amber-400",   bg: "from-[#1c2128] to-amber-900/30",   hoverBorder: "hover:border-amber-400" },
  "Lodge":       { border: "border-green-400",   leftBorder: "border-l-green-400",   text: "text-green-400",   bg: "from-[#1c2128] to-green-900/30",   hoverBorder: "hover:border-green-400" },
  "Condo":       { border: "border-indigo-400",  leftBorder: "border-l-indigo-400",  text: "text-indigo-400",  bg: "from-[#1c2128] to-indigo-900/30",  hoverBorder: "hover:border-indigo-400" },
  "Guest House": { border: "border-pink-400",    leftBorder: "border-l-pink-400",    text: "text-pink-400",    bg: "from-[#1c2128] to-pink-900/30",    hoverBorder: "hover:border-pink-400" },
  "Bungalow":    { border: "border-orange-400",  leftBorder: "border-l-orange-400",  text: "text-orange-400",  bg: "from-[#1c2128] to-orange-900/30",  hoverBorder: "hover:border-orange-400" },
  "Cabin":       { border: "border-emerald-400", leftBorder: "border-l-emerald-400", text: "text-emerald-400", bg: "from-[#1c2128] to-emerald-900/30", hoverBorder: "hover:border-emerald-400" },
  "Homestay":    { border: "border-rose-400",    leftBorder: "border-l-rose-400",    text: "text-rose-400",    bg: "from-[#1c2128] to-rose-900/30",    hoverBorder: "hover:border-rose-400" },
  "Townhouse":   { border: "border-cyan-400",    leftBorder: "border-l-cyan-400",    text: "text-cyan-400",    bg: "from-[#1c2128] to-cyan-900/30",    hoverBorder: "hover:border-cyan-400" },
  "House":       { border: "border-teal-400",    leftBorder: "border-l-teal-400",    text: "text-teal-400",    bg: "from-[#1c2128] to-teal-900/30",    hoverBorder: "hover:border-teal-400" },
  "Other":       { border: "border-slate-400",   leftBorder: "border-l-slate-400",   text: "text-slate-400",   bg: "from-[#1c2128] to-slate-800/40",   hoverBorder: "hover:border-slate-400" },
};
const HOTEL_STAR_OPTIONS = [
  { value: "", label: "Select rating" },
  { value: "basic", label: "Basic accommodations" },
  { value: "simple", label: "Simple and affordable" },
  { value: "moderate", label: "Moderate quality" },
  { value: "high", label: "High-end comfort" },
  { value: "luxury", label: "Luxury and exceptional service" },
];

const BED_ICONS: Record<string, React.ComponentType<{ className?: string }>> = {
  "twin": BedSingle,
  "full": BedDouble,
  "queen": Bed,
  "king": BedDouble,
};

/** Facilities config */
type FacilityType =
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
const REACH_MODES = ["Walking","Boda","Public Transport","Car/Taxi"] as const;
type ReachMode = typeof REACH_MODES[number];

/* Utility functions - moved up for use in components */
function numOrEmpty(v: string|number){ if (v === "" || v == null) return ""; const n = Number(v); return Number.isFinite(n) ? n : ""; }
function numOrNull(v: any){ return v==="" || v==null ? null : Number(v); }

/**
 * Split a saved check-in/out window back into its two dropdowns. Saving joins
 * them as "14:00 – 22:00", "From 14:00" or "Until 11:00" (see fmtWindow), so
 * reading must split them again; putting the whole string in "from" lost the
 * "until" time and re-wrapped it on every save ("From 14:00 – 22:00"). Taking
 * the times out by pattern also repairs windows already saved that way.
 */
export function parseRuleWindow(raw: unknown): { from: string; to: string } {
  const text = String(raw ?? "").trim();
  const times = (text.match(/\b\d{1,2}:\d{2}\b/g) || []).map((t) => t.padStart(5, "0"));
  if (times.length >= 2) return { from: times[0], to: times[1] };
  if (times.length === 1) return /^\s*until\b/i.test(text) ? { from: "", to: times[0] } : { from: times[0], to: "" };
  return { from: "", to: "" };
}
function splitComma(s:string){ return s.split(",").map(x=>x.trim()).filter(Boolean); }
function inferBasePrice(rooms: any[]){ 
  const prices = rooms.map(r => {
    // Try multiple possible field names for price
    const price = r.pricePerNight || r.price || 0;
    const numPrice = Number(price);
    return numPrice > 0 ? numPrice : 0;
  }).filter(n => n > 0); 
  return prices.length ? Math.min(...prices) : null;
}
function toServerType(t: string){
  const map: Record<string, string> = { "Guest House":"GUEST_HOUSE", "Townhouse":"TOWNHOUSE", "Other":"OTHER" };
  const up = t.toUpperCase().replace(/\s+/g,"_");
  return (map[t] ?? up);
}

function normalizePhotoUrls(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value.filter((item): item is string => typeof item === "string" && item.trim().length > 0);
  }
  if (typeof value === "string") {
    try {
      const parsed = JSON.parse(value);
      return Array.isArray(parsed)
        ? parsed.filter((item): item is string => typeof item === "string" && item.trim().length > 0)
        : [];
    } catch {
      return value.trim() ? [value.trim()] : [];
    }
  }
  return [];
}

type NearbyFacility = {
  id: string;
  type: FacilityType;
  name: string;
  ownership: "Public/Government" | "Private" | "";
  distanceKm: number | "";
  reachableBy: ReachMode[];
  url?: string;
  pointCode?: string;
  lat?: number;
  lng?: number;
  distanceKind?: "straight_line";
};

/** Facilities mini-components - FacilityRow defined after type */
// Small inline SVGs for walking and motorbike when lucide doesn't expose those icons in this package version
const PAGE_WRAPPER_CLASS = "add-property-view" as const;
const PAGE_LAYOUT_CLASS = "add-property-layout" as const;
const PAGE_SHELL_CLASS = "add-property-shell" as const;
const STEPPER_WRAPPER_CLASS = "add-property-stepper" as const;
const SIDEBAR_CARD_CLASS = "add-property-sidebar-card" as const;
type RoomEntry = {
  monthlyRent?: number;
  code?: string;
  roomType: string;
  beds: Record<BedKey, number>;
  roomsCount: number;
  /** Optional floor/location metadata used by visualization */
  floors?: number[];
  /** For multi-storey buildings: rooms count per floor (key = floor index; 0 = Ground) */
  floorDistribution?: Record<number, number>;
  smoking: "yes" | "no";
  bathPrivate: "yes" | "no";
  bathItems: string[];
  towelColor: string;
  otherAmenities: string[];
  /** Semi-furnished: the main items the tenant brings. Absent when never asked. */
  tenantBrings?: SupplyKey[];
  amenities?: string[]; // Older saved room inventory can use this field.
  roomDescription: string;
  roomImages: string[];
  roomPhotoAreas?: Record<string, PhotoArea>;
  pricePerNight: number;
  /** Stored values only: a separate-unit type is ENTIRE_UNIT plus unitStyle "UNIT". */
  bookingMode?: "ROOM" | "ENTIRE_UNIT";
  unitStyle?: "UNIT";
  bedrooms?: BedroomLayout[];
  maxGuestsPerUnit?: number;
  includedGuests?: number;
  extraGuestFee?: number;
};
type ServicesState = {
  parking: "no"|"free"|"paid";
  parkingPrice: number | "";
  parkingPeriod?: "month";
  parkingSpaces?: number;
  parkingCovered?: boolean;
  breakfastIncluded: boolean;
  breakfastAvailable: boolean;
  restaurant: boolean;
  bar: boolean;
  pool: boolean;
  sauna: boolean;
  laundry: boolean;
  roomService: boolean;
  privateChef: boolean;
  security24: boolean;
  firstAid: boolean;
  fireExtinguisher: boolean;
  onSiteShop: boolean;
  nearbyMall: boolean;
  socialHall: boolean;
  sportsGames: boolean;
  gym: boolean;
  playground: boolean;
  cleaningService: boolean;
  distanceHospital: number | "";
  nearPetrolStation?: boolean;
  petrolStationName?: string;
  petrolStationDistance?: number | "";
  nearBusStation?: boolean;
  busStationName?: string;
  busStationDistance?: number | "";
};

// Helper function to normalize names for matching (handles special chars, case, whitespace)
function normalizeName(name: string): string {
  return name.toLowerCase()
    .replace(/[''""]/g, "'") // Normalize different quote types
    .replace(/\s+/g, " ") // Normalize whitespace
    .trim();
}

// Helper function to create region slug from name
function createRegionSlug(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");
}


/**
 * Where the wizard loads, saves and submits a listing. The owner's own listing
 * is the default. A sales partner listing for an owner (assisted listing) uses
 * the same wizard and the same server handlers through a scoped endpoint, so
 * the listing steps exist once.
 */
export type ListingWizardAdapter = {
  mode: "owner" | "assisted";
  /** Loads the listing being edited. Owner mode reads ?id= from the address instead. */
  load?: () => Promise<any>;
  /** Saves the whole listing and returns its id. */
  save: (propertyId: number | null, body: any) => Promise<number | null>;
  submit: (propertyId: number) => Promise<void>;
  /** Where a submitted listing leads. An owner goes there at once; a partner reads the success dialog first. */
  doneHref: () => string;
  doneLabel?: string;
  doneNote?: string;
  /** The partner's success dialog. */
  successTitle?: string;
  successTimeline?: string;
  successSteps?: string[];
  /** Browser draft key; per listing in assisted mode. */
  draftStorageKey: string;
  /** Owner mode offers "resume a draft"; assisted mode always edits one listing. */
  allowResume: boolean;
  /**
   * Where the long-stay helpers live (eligibility, quote, lease preview). Owner
   * mode uses the owner's own; an assisted listing passes its scoped endpoints
   * so a partner can write monthly terms once NoLSAF allows it (section 15).
   */
  longStayApiBase?: string;
  /** Assisted mode: where a partner asks NoLSAF to switch long stay on. */
  longStayRequestHref?: string;
  /** Scoped event endpoints for the assisted listing's optional child section. */
  eventHireApiBase?: string;
};

export const OWNER_LISTING_ADAPTER: ListingWizardAdapter = {
  mode: "owner",
  save: async (propertyId, body) => {
    if (propertyId) {
      await apiClient.put(`/api/owner/properties/${propertyId}`, body);
      return propertyId;
    }
    // An owner who came from an event's owner page is counted for it.
    const eventOwner = readEventOwner();
    const created = await apiClient.post("/api/owner/properties", eventOwner ? { ...(body as object), eventOwner } : body);
    const id = Number((created.data as { id?: number })?.id);
    return Number.isFinite(id) && id > 0 ? id : null;
  },
  submit: async (propertyId) => {
    const resp = await apiClient.post(`/api/owner/properties/${propertyId}/submit`);
    if (resp.status !== 200 && resp.status !== 204) throw new Error(`Unexpected response: ${resp.status}`);
  },
  // Straight to Awaiting approval, where the listing just sent is marked.
  doneHref: () => "/owner/properties/pending",
  draftStorageKey: "property_draft",
  allowResume: true,
};

export default function PropertyListingWizard({ adapter = OWNER_LISTING_ADAPTER }: { adapter?: ListingWizardAdapter } = {}) {
  useEffect(()=>{ authify(); },[]);

  const [propertyId, setPropertyId] = useState<number|null>(null);
  const [eventHireIncluded, setEventHireIncluded] = useState(false);
  const [eventDraftTerms, setEventDraftTerms] = useState<EventTerms>();
  const [eventSummary, setEventSummary] = useState("Event hire can be completed later.");
  const [eventSubmissionNote, setEventSubmissionNote] = useState("");
  const eventListingRef = useRef<EventListingHandle>(null);
  const [systemCommission, setSystemCommission] = useState<number | null>(null);
  const [savedCommissionOverride, setSavedCommissionOverride] = useState<number | null>(null);

  useEffect(() => {
    let active = true;
    api.get("/api/public/support/system-settings")
      .then((response) => {
        const settings = response.data?.data ?? response.data;
        const percent = Number(settings?.commissionPercent);
        if (active && Number.isFinite(percent) && percent >= 0 && percent <= 100) setSystemCommission(percent);
      })
      .catch(() => {});
    return () => { active = false; };
  }, []);
  const [loadingProperty, setLoadingProperty] = useState(false);
  // When the listing being edited was last saved on the server (assisted mode
  // restores a newer browser draft over it).
  const loadedUpdatedAtRef = useRef<string | null>(null);
  
  // Auto-save state
  const [autoSaveStatus, setAutoSaveStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const autoSaveTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const checkAbortRef = useRef<AbortController | null>(null);
  const DRAFT_STORAGE_KEY = adapter.draftStorageKey;
  const [showResumeDraft, setShowResumeDraft] = useState(false);
  const [localDraft, setLocalDraft] = useState<any | null>(null);
  const [serverDrafts, setServerDrafts] = useState<Array<{ id: number; title?: string; updatedAt?: string }>>([]);
  
  const [showSubmitConfirm, setShowSubmitConfirm] = useState(false);
  const [sending, setSending] = useState(false);
  const sendingRef = useRef(false);
  const [showSubmissionSuccess, setShowSubmissionSuccess] = useState(false);
  // Actionable card for the server-side pin↔address mismatch returned by /submit.
  const [submitMismatch, setSubmitMismatch] = useState<{ message: string; mismatches: string[]; detected: any } | null>(null);
  // Any other refused submit: shown as a card, never a browser alert.
  const [submitIssue, setSubmitIssue] = useState<ListingIssue | null>(null);
  // A date fixed inside the issue dialog must reach payload() before the listing is sent again.
  const [resubmit, setResubmit] = useState(false);

  // Load existing property if ID is provided in query params
  useEffect(() => {
    const loadProperty = async () => {
      if (typeof window === 'undefined') return;
      
      const urlParams = new URLSearchParams(window.location.search);
      const idParam = adapter.load ? "assisted" : urlParams.get('id');
      
      if (idParam && !propertyId) {
        // ?id= carries the opaque pp_ reference (an old numeric link still works).
        const id = adapter.load ? 0 : (await resolveOwnerPropertyRef(idParam)) ?? NaN;
        if (!isNaN(id)) {
          if (!adapter.load && /^\d+$/.test(idParam)) {
            void ownerPropertyPath(id).then((path) => {
              const ref = path.split("/").pop();
              if (!ref || /^\d+$/.test(ref)) return;
              const url = new URL(window.location.href);
              url.searchParams.set("id", decodeURIComponent(ref));
              window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}${url.hash}`);
            });
          }
          setLoadingProperty(true);
          try {
            const property = adapter.load ? await adapter.load() : (await api.get(`/api/owner/properties/${id}`)).data;
            
            if (property) {
              setPropertyId(property.id);
              loadedUpdatedAtRef.current = property.updatedAt ?? null;
              
              // Load basic info
              if (property.title) setTitle(property.title);
              if (property.type) {
                setType(property.type);
                const defaultMode = defaultBookingModeForPropertyType(property.type);
                setBookingMode(defaultMode);
                setRoomType(defaultMode === "ENTIRE_UNIT" ? property.type : "Single");
                setRoomsCount(defaultMode === "ENTIRE_UNIT" ? 1 : "");
              }
              if (property.rentalMode === "LONG_STAY") {
                setRentalMode("LONG_STAY");
                const terms = longStayTermsFromServer(property.longStay);
                if (terms) setLongStayTerms(terms);
              }
              if (property.hotelStar) setHotelStar(property.hotelStar);
              if (property.buildingType) setBuildingType(property.buildingType);
              if (typeof property.totalFloors === "number") setTotalFloors(property.totalFloors);
              if (property.regionId) setRegionId(property.regionId);
              if (property.district) setDistrict(property.district);
              if (property.ward) setWard(property.ward);
              if (property.street) setStreet(property.street);
              if (property.zip) setZip(property.zip);
              const _lat = parseFloat(String(property.latitude));
              const _lng = parseFloat(String(property.longitude));
              if (Number.isFinite(_lat)) setLatitude(_lat);
              if (Number.isFinite(_lng)) setLongitude(_lng);
              setLocationLocked(Boolean(property.locationVerifiedAt));
              if (property.description) setDesc(property.description);
              if (property.totalBedrooms) setTotalBedrooms(property.totalBedrooms);
              if (property.totalBathrooms) setTotalBathrooms(property.totalBathrooms);
              if (property.maxGuests) setMaxGuests(property.maxGuests);

              // Load house rules (for public display: check-in/out, pets, smoking, etc.)
              if (property.houseRules) {
                try {
                  const hr =
                    typeof property.houseRules === "string"
                      ? JSON.parse(property.houseRules)
                      : property.houseRules;
                  if (hr && typeof hr === "object" && !Array.isArray(hr)) {
                    const hrObj = typeof hr === "object" && hr !== null ? hr : {};
                    setHouseRules((prev) => {
                      const prevObj = typeof prev === "object" && prev !== null ? prev : {
                        checkInFrom: "",
                        checkInTo: "",
                        checkOutFrom: "",
                        checkOutTo: "",
                        petsAllowed: null,
                        petsNote: "",
                        smokingNotAllowed: null,
                        other: "",
                      };
                      // The server stores each window as one string ("14:00 – 22:00");
                      // split it back into the From and Until dropdowns.
                      const savedIn = (hrObj as any).checkIn ? parseRuleWindow((hrObj as any).checkIn) : null;
                      const savedOut = (hrObj as any).checkOut ? parseRuleWindow((hrObj as any).checkOut) : null;
                      return {
                        ...prevObj,
                        checkInFrom: savedIn ? savedIn.from : String(prevObj.checkInFrom || ""),
                        checkInTo: savedIn ? savedIn.to : String((prevObj as any).checkInTo || ""),
                        checkOutFrom: savedOut ? savedOut.from : String(prevObj.checkOutFrom || ""),
                        checkOutTo: savedOut ? savedOut.to : String((prevObj as any).checkOutTo || ""),
                      petsAllowed:
                          typeof (hrObj as any).pets === "boolean" ? (hrObj as any).pets : prevObj.petsAllowed,
                        petsNote: String((hrObj as any).petsNote || prevObj.petsNote || ""),
                      // In public UI, houseRules.smoking is treated as "Smoking Not Allowed" when true.
                      smokingNotAllowed:
                          typeof (hrObj as any).smoking === "boolean"
                            ? (hrObj as any).smoking
                            : prevObj.smokingNotAllowed,
                        other: String((hrObj as any).other || prevObj.other || ""),
                        smokingPolicy: ["outside", "none", "allowed"].includes((hrObj as any).smokingPolicy) ? (hrObj as any).smokingPolicy : "",
                        overnightGuests: ["allowed", "limited", "none"].includes((hrObj as any).overnightGuests) ? (hrObj as any).overnightGuests : "",
                        overnightNights: Number((hrObj as any).overnightNights) || 7,
                        quietFrom: String((hrObj as any).quietHours || "").split(" to ")[0] || "",
                        quietTo: String((hrObj as any).quietHours || "").split(" to ")[1] || "",
                        electricity: readElectricityRule((hrObj as any).electricity),
                      };
                    });
                  }
                } catch (e) {
                  console.error("Error parsing houseRules:", e);
                }
              }
              
              // Load photos
              const imageUrls = Array.isArray(property.images)
                ? property.images.map((img: any) => img.url || img).filter(Boolean)
                : [];
              const legacyPhotoUrls = normalizePhotoUrls((property as any).photos);
              // The saved photos list keeps the owner's order (cover first) and drops removed
              // photos; image rows are in upload order. Use the list whenever it holds web URLs.
              const orderedPhotoUrls = legacyPhotoUrls.filter((u) => /^https?:\/\//i.test(u));
              const nextPhotoUrls = orderedPhotoUrls.length ? orderedPhotoUrls : imageUrls.length ? imageUrls : legacyPhotoUrls;
              if (nextPhotoUrls.length) {
                applyLoadedPropertyPhotos(nextPhotoUrls);
              }
              setPhotoAreas(readPhotoAreas((property as any).photoAreas));
              
              // Load rooms
              if (property.roomsSpec) {
                try {
                  const rooms = typeof property.roomsSpec === 'string' 
                    ? JSON.parse(property.roomsSpec) 
                    : property.roomsSpec;
                  if (Array.isArray(rooms)) {
                    setSavedRooms(rooms);
                    if (rooms.length > 0) {
                      const savedMode = bookingModeOfEntries(rooms);
                      setBookingMode(savedMode);
                      // Separate units: the form starts empty, ready for the next unit type.
                      setRoomType(savedMode === "UNITS" ? "" : rooms[0]?.roomType || (savedMode === "ENTIRE_UNIT" ? property.type || "Villa" : "Single"));
                    }
                  }
                } catch (e) {
                  console.error("Error parsing roomsSpec:", e);
                }
              }
              
              // Load services
              if (property.services) {
                try {
                  const services = typeof property.services === 'string' 
                    ? JSON.parse(property.services) 
                    : property.services;
                  if (services) {
                    const customCommission = Number(services.commissionPercent);
                    if (services.commissionPercent != null && Number.isFinite(customCommission) && customCommission >= 0 && customCommission <= 100) {
                      setSavedCommissionOverride(customCommission);
                    }
                    setServices({
                      parking: services.parking || "no",
                      parkingPrice: services.parkingPrice || "",
                      parkingPeriod: services.parkingPeriod === "month" ? "month" : undefined,
                      parkingSpaces: Number(services.parkingSpaces) || undefined,
                      parkingCovered: typeof services.parkingCovered === "boolean" ? services.parkingCovered : undefined,
                      breakfastIncluded: services.breakfastIncluded || false,
                      breakfastAvailable: services.breakfastAvailable || false,
                      restaurant: services.restaurant || false,
                      bar: services.bar || false,
                      pool: services.pool || false,
                      sauna: services.sauna || false,
                      laundry: services.laundry || false,
                      roomService: services.roomService || false,
                      privateChef: services.privateChef || false,
                      security24: services.security24 || false,
                      firstAid: services.firstAid || false,
                      fireExtinguisher: services.fireExtinguisher || false,
                      onSiteShop: services.onSiteShop || false,
                      nearbyMall: services.nearbyMall || false,
                      socialHall: services.socialHall || false,
                      sportsGames: services.sportsGames || false,
                      gym: services.gym || false,
                      playground: services.playground || false,
                      cleaningService: services.cleaningService || false,
                      distanceHospital: services.distanceHospital || "",
                    });
                    // Restore top-level toggles stored inside services
                    if (services.acceptGroupBookings)
                      setAcceptGroupBooking(true);
                    else if (Array.isArray(services.tags) && services.tags.includes("Group stay"))
                      setAcceptGroupBooking(true);
                    if (services.freeCancellation) setFreeCancellation(true);
                  }
                } catch (e) {
                  console.error("Error parsing services:", e);
                }
              }
              
              // Load nearby facilities
              if (property.services) {
                try {
                  const services = typeof property.services === 'string' 
                    ? JSON.parse(property.services) 
                    : property.services;
                  if (services && services.nearbyFacilities && Array.isArray(services.nearbyFacilities)) {
                    setNearbyFacilities(services.nearbyFacilities);
                  }
                  setFloorUses(parseFloorUses(services));
                } catch (e) {
                  console.error("Error parsing nearbyFacilities:", e);
                }
              }
            }
          } catch (error) {
            console.error("Error loading property:", error);
            setSubmitIssue({ kind: "reload" });
          } finally {
            setLoadingProperty(false);
          }
        }
      }
    };
    
    loadProperty();
  }, [propertyId]);

  // collapses — only the active step is expanded to keep focus.
  // By default show only the first step; others are hidden until navigated.
  const [showBasics, setShowBasics] = useState(true);
  const [showSetup, setShowSetup] = useState(false);
  const [showRooms, setShowRooms] = useState(false);
  const [showServices, setShowServices] = useState(false);
  const [showPhotos, setShowPhotos] = useState(false);
  const [showReview, setShowReview] = useState(false);
  const [showTotals, setShowTotals] = useState(false);

  // basics / location
  const [title, setTitle] = useState("");
  const [type, setType] = useState<string>("");
  const [otherType, setOtherType] = useState<string>("");
  const isHotel = type === "Hotel";
  // default empty so placeholder "Select rating" is shown until user selects
  const [hotelStar, setHotelStar] = useState("");

  // ✅ Region/district now sourced from helper
  const [regionId, setRegionId] = useState<string>("");
  const [district, setDistrict] = useState<string>("");
  const [ward, setWard] = useState<string>("");
  const regionName = useMemo(() => REGION_BY_ID[regionId]?.name ?? "", [regionId]);
  
  // Get districts from REGIONS_FULL_DATA to ensure all regions work consistently
  const districts = useMemo(() => {
    if (!regionId) return [];
    
    // Find the region in full data
    const regionData = REGIONS_FULL_DATA.find((r: any) => {
      const regionSlug = createRegionSlug(r.name);
      return regionSlug === regionId;
    });
    
    if (!regionData || !regionData.districts) {
      return [];
    }
    
    // Return district names
    return regionData.districts.map((d: any) => d.name);
  }, [regionId]);
  
  const wards = useMemo(() => {
    // Get wards from REGIONS_FULL_DATA using actual Tanzania locations database
    if (!regionId || !district) return [];
    
    // Find the region in full data
    const regionData = REGIONS_FULL_DATA.find((r: any) => {
      const regionSlug = createRegionSlug(r.name);
      return regionSlug === regionId;
    });
    
    if (!regionData) {
      return [];
    }
    
    // Find the district using normalized matching
    const districtData = regionData.districts?.find((d: any) => 
      normalizeName(d.name) === normalizeName(district)
    );
    
    if (!districtData || !districtData.wards) {
      return [];
    }
    
    // Return ward names
    return districtData.wards.map((w: any) => w.name);
  }, [regionId, district]);

  // Get ward postcode when ward is selected
  const selectedWardPostcode = useMemo(() => {
    if (!regionId || !district || !ward) return null;
    
    // Try to find region - check both slug matching and direct name matching
    let regionData = REGIONS_FULL_DATA.find((r: any) => {
      const regionSlug = createRegionSlug(r.name);
      return regionSlug === regionId;
    });
    
    // Fallback: try direct name match (case-insensitive)
    if (!regionData) {
      regionData = REGIONS_FULL_DATA.find((r: any) => 
        normalizeName(r.name) === normalizeName(regionId) || 
        r.name.toUpperCase() === regionId.toUpperCase()
      );
    }
    
    if (!regionData) {
      return null;
    }
    
    const districtData = regionData.districts?.find((d: any) => 
      normalizeName(d.name) === normalizeName(district)
    );
    
    if (!districtData || !districtData.wards) {
      return null;
    }
    
    const wardData = districtData.wards.find((w: any) => 
      normalizeName(w.name) === normalizeName(ward)
    );
    
    if (!wardData) {
      return null;
    }
    
    // Get postcode - prefer postcode field, fallback to code; normalize to string|null
    const rawPostcode = wardData.postcode ?? wardData.code ?? null;
    const postcodeStr = rawPostcode && String(rawPostcode).trim() !== "" ? String(rawPostcode).trim() : null;
    return postcodeStr;
  }, [regionId, district, ward]);

  // Get streets for the selected ward
  const streets = useMemo(() => {
    if (!regionId || !district || !ward) return [];
    
    const regionData = REGIONS_FULL_DATA.find((r: any) => {
      const regionSlug = createRegionSlug(r.name);
      return regionSlug === regionId;
    });
    
    if (!regionData) return [];
    
    const districtData = regionData.districts?.find((d: any) => 
      normalizeName(d.name) === normalizeName(district)
    );
    
    if (!districtData || !districtData.wards) return [];
    
    const wardData = districtData.wards.find((w: any) => 
      normalizeName(w.name) === normalizeName(ward)
    );
    
    return wardData?.streets || [];
  }, [regionId, district, ward]);

  const [street, setStreet] = useState("");
  const [apartment] = useState("");
  const [city, setCity] = useState("");
  const [zip, setZip] = useState("");
  // Building layout (used for visualization + room placement)
  const [buildingType, setBuildingType] = useState<string>("");
  const [totalFloors, setTotalFloors] = useState<number | "">("");
  const [latitude, setLatitude] = useState<number | "">("");
  /** NoLSAF verified the pin: shown locked; the server refuses any move. */
  const [locationLocked, setLocationLocked] = useState(false);
  const [longitude, setLongitude] = useState<number | "">("");
  // pin/region consistency
  const [pinRegionMismatch, setPinRegionMismatch] = useState<string | null>(null);
  const [checkingPinLocation, setCheckingPinLocation] = useState(false);
  const [showMismatchModal, setShowMismatchModal] = useState(false);
  const [manualLat, setManualLat] = useState("");
  const [manualLng, setManualLng] = useState("");
  const [manualPinError, setManualPinError] = useState(false);
  const [freeCancellation, setFreeCancellation] = useState<boolean>(false);
  const [paymentModes, setPaymentModes] = useState<string[]>([]);

  // Auto-fill zip code when ward is selected (if postcode is available)
  // Always update zip when ward changes to ensure it's synced with the selected ward
  useEffect(() => {
    if (selectedWardPostcode) {
      setZip(selectedWardPostcode);
    } else if (ward && !selectedWardPostcode) {
      // Clear zip if ward is selected but has no postcode
      setZip("");
    } else if (!ward) {
      // Clear zip when ward is cleared
      setZip("");
    }
  }, [selectedWardPostcode, ward]);




  // overall counts + description
  const [totalBedrooms, setTotalBedrooms] = useState<number | "">("");
  const [totalBathrooms, setTotalBathrooms] = useState<number | "">("");
  const [maxGuests, setMaxGuests] = useState<number | "">("");
  const [desc, setDesc] = useState("");
  const [acceptGroupBooking, setAcceptGroupBooking] = useState<boolean>(false);
  const [houseRules, setHouseRules] = useState<string | {
    checkInFrom: string;
    checkInTo: string;
    checkOutFrom: string;
    checkOutTo: string;
    petsAllowed: boolean | null;
    petsNote: string;
    smokingNotAllowed: boolean | null; // aligns with public property UI (true => Not Allowed)
    other: string;
    // Long stay living rules (written into the lease)
    smokingPolicy?: "" | "outside" | "none" | "allowed";
    overnightGuests?: "" | "allowed" | "limited" | "none";
    overnightNights?: number;
    quietFrom?: string;
    quietTo?: string;
    /** Nightly stays: who pays for electricity (lib/electricityRule.ts). */
    electricity?: ElectricityRule;
  }>({
    checkInFrom: "",
    checkInTo: "",
    checkOutFrom: "",
    checkOutTo: "",
    petsAllowed: null,
    petsNote: "",
    smokingNotAllowed: null,
    other: "",
    smokingPolicy: "",
    overnightGuests: "",
    overnightNights: 7,
    quietFrom: "",
    quietTo: "",
  });
  const [leasePreviewOpen, setLeasePreviewOpen] = useState(false);

  // property photos (controlled here)
  const [photos, setPhotos] = useState<string[]>([]);
  const [photosUploading, setPhotosUploading] = useState<boolean[]>([]);
  const photosRef = useRef<string[]>([]);
  useEffect(()=>{ photosRef.current = photos; }, [photos]);
  // Which area of the home each photo shows, keyed by photo URL (lib/photoAreas.ts).
  const [photoAreas, setPhotoAreas] = useState<Record<string, PhotoArea>>({});
  const photosWithoutRoom = photos.filter((url) => !photoAreas[url]).length;
  // Counts the times someone tried to go on; each one opens the photos that still have no room.
  const [askRooms, setAskRooms] = useState(0);
  const setPhotoArea = useCallback((url: string, area: PhotoArea | null) => {
    setPhotoAreas((prev) => {
      const next = { ...prev };
      if (area) next[url] = area;
      else delete next[url];
      return next;
    });
  }, []);
  
  // Refs for progress bars to avoid inline styles
  const photosProgressBarRef = useRef<HTMLDivElement>(null);
  const stepProgressBarRef = useRef<HTMLDivElement>(null);

  // room-type mini form
  const [roomType, setRoomType] = useState("Single");
  const [bookingMode, setBookingMode] = useState<BookingMode>("ROOM");
  const [unitBedrooms, setUnitBedrooms] = useState<BedroomLayout[]>([
    { name: "Bedroom 1", beds: { twin: 0, full: 0, queen: 0, king: 0 }, sleeps: 0 },
  ]);
  const [beds, setBeds] = useState<Record<BedKey, number>>({ twin: 0, full: 0, queen: 0, king: 0 });
  const [roomMaxGuests, setRoomMaxGuests] = useState<number | "">("");
  const [roomsCount, setRoomsCount] = useState<number | "">("");
  // Room placement (only used when buildingType === "multi_storey")
  const [roomFloors, setRoomFloors] = useState<number[]>([]);
  const [roomFloorDistribution, setRoomFloorDistribution] = useState<Record<number, number>>({});
  const [floorUses, setFloorUses] = useState<FloorUses>({});
  const [smoking, setSmoking] = useState<"yes"|"no">("no");
  const [bathPrivate, setBathPrivate] = useState<"yes"|"no">("yes");
  const [bathItems, setBathItems] = useState<string[]>([]);
  const [towelColor, setTowelColor] = useState("");
  const [otherAmenities, setOtherAmenities] = useState<string[]>([]);
  const [otherAmenitiesText, setOtherAmenitiesText] = useState("");
  const [tenantBrings, setTenantBrings] = useState<SupplyKey[]>([]);
  const [roomDescription, setRoomDescription] = useState("");
  const [roomImages, setRoomImages] = useState<string[]>([]);
  const [roomPhotoAreas, setRoomPhotoAreas] = useState<Record<string, PhotoArea>>({});
  const [roomImageSaved, setRoomImageSaved] = useState<boolean[]>([]);
  const [roomImageUploading, setRoomImageUploading] = useState<boolean[]>([]);
  const roomImagesRef = useRef<string[]>([]);
  useEffect(()=>{ roomImagesRef.current = roomImages; }, [roomImages]);
  // const roomImageInput = useRef<HTMLInputElement>(null);
  const [pricePerNight, setPricePerNight] = useState<number | "">("");
  const [unitPricingMode, setUnitPricingMode] = useState<"FLAT" | "EXTRA_GUEST">("FLAT");
  const [unitIncludedGuests, setUnitIncludedGuests] = useState<number | "">("");
  const [unitExtraGuestFee, setUnitExtraGuestFee] = useState<number | "">("");
  const [savedRooms, setSavedRooms] = useState<RoomEntry[]>([]);

  // Long stay (docs/LONG_STAY_RENTALS.md): offered only to owners NoLSAF
  // switched on, for home types. The server enforces the same rules.
  const [rentalMode, setRentalMode] = useState<"NIGHTLY" | "LONG_STAY">("NIGHTLY");
  const [longStayTerms, setLongStayTerms] = useState<LongStayTermsDraft>(EMPTY_LONG_STAY_TERMS);
  const [longStayEligibility, setLongStayEligibility] = useState<{ granted: boolean; paused: boolean; refusal: string | null; bookingsOpen: boolean; propertyTypes: string[] } | null>(null);
  const longStayApiBase = adapter.longStayApiBase ?? (adapter.mode === "owner" ? OWNER_LONG_STAY_API : null);
  useEffect(() => {
    if (!longStayApiBase) return;
    let active = true;
    apiClient.get(`${longStayApiBase}/eligibility`)
      .then((response) => { if (active) setLongStayEligibility(response.data); })
      .catch(() => { if (active) setLongStayEligibility(null); });
    return () => { active = false; };
  }, [longStayApiBase]);
  const isLongStay = rentalMode === "LONG_STAY";
  const unfurnished = isLongStay && longStayTerms.furnished === "UNFURNISHED";
  // Preview and submit the inventory for the selected furnishing level while
  // preserving the original draft if the owner switches back.
  const definedRooms = useMemo(() => isLongStay
    ? savedRooms.map(room => monthlyRoomInventory(room, unfurnished))
    : savedRooms, [isLongStay, savedRooms, unfurnished]);
  const listedAmenities = isLongStay ? monthlyRoomAmenities(otherAmenities, unfurnished) : otherAmenities;
  const listedBathItems = isLongStay ? monthlyBathroomItems(bathItems, unfurnished) : bathItems;
  // Saved layouts that do not yet hold what the chosen furnishing promises.
  const furnishingIssues = isLongStay ? definedRooms.flatMap(room => {
    const gap = furnishingGap(room, longStayTerms.furnished);
    const bedless = longStayTerms.furnished === "FURNISHED" && (room.bookingMode === "ENTIRE_UNIT" && room.bedrooms?.length ? room.bedrooms : [room]).some(b => !Object.values(b.beds ?? {}).some(count => Number(count) > 0));
    const needs = [bedless ? "a bed in every bedroom" : null, gap?.needs].filter(Boolean).join(" and ");
    return needs ? [{ name: room.roomType || "Your home", needs }] : [];
  }) : [];
  const setAsideItems = unfurnished ? savedRooms.reduce((sum, room) => sum + suppliedItemsOf(room).length, 0) : 0;
  const furnishingMissing = isLongStay && longStayTerms.furnished == null;
  const splitMonthly = isLongStay && bookingMode !== "ENTIRE_UNIT";
  const [pickedMonthly, setPickedMonthly] = useState(0);
  const monthlyIndex = Math.min(pickedMonthly, Math.max(0, definedRooms.length - 1));
  const selectedRoom = splitMonthly ? definedRooms[monthlyIndex] : undefined;
  const bedroomCapacity = leaseListingCapacity(definedRooms);
  const unitCapacity = leaseUnitCapacity(selectedRoom ?? definedRooms[0]);
  const occupancyTerms = longStayTermsWithOccupancy(longStayTerms, bedroomCapacity);
  const rentEditorTerms: LongStayTermsDraft = selectedRoom
    ? { ...occupancyTerms, monthlyRent: selectedRoom.monthlyRent || "" }
    : occupancyTerms;
  const selectedTerms = longStayTermsForUnit(rentEditorTerms, unitCapacity);
  const setMonthlyPrice = (idx: number, rent: number | "") => setSavedRooms(list =>
    list.map((room, i) => i === idx ? { ...room, monthlyRent: rent || undefined } : room));
  const monthlyRatesReady = !splitMonthly || (definedRooms.length > 0 && definedRooms.every(r =>
    Number.isSafeInteger(r.monthlyRent) && Number(r.monthlyRent) > 0 && Number(r.monthlyRent) <= 200_000_000));
  const listingTerms: LongStayTermsDraft = splitMonthly && monthlyRatesReady
    ? { ...occupancyTerms, monthlyRent: Math.min(...definedRooms.map(r => Number(r.monthlyRent))) }
    : occupancyTerms;
  const includeEventStep = eventHireIncluded && !isLongStay;
  const stepOrder = listingStepOrder(includeEventStep);
  const canOfferLongStay = Boolean(longStayApiBase)
    && Boolean(longStayEligibility?.granted && !longStayEligibility.paused)
    && Boolean(longStayEligibility?.propertyTypes?.includes(toServerType(type)));
  // Assisted listing, home type fits, but NoLSAF has not switched long stay on:
  // point the partner at the request instead of hiding Monthly silently.
  const longStayAskHref = adapter.longStayRequestHref
    && longStayEligibility
    && !longStayEligibility.granted
    && !longStayEligibility.paused
    && longStayEligibility.propertyTypes?.includes(toServerType(type))
    ? adapter.longStayRequestHref
    : null;

  const changePropertyType = (nextType: string) => {
    setType(nextType);
    if (definedRooms.length > 0) return;
    const nextMode = defaultBookingModeForPropertyType(nextType);
    setBookingMode(nextMode);
    setRoomFloors([]); setRoomFloorDistribution({});
    setRoomType(nextMode === "ENTIRE_UNIT" ? nextType : "Single");
    setRoomsCount(nextMode === "ENTIRE_UNIT" ? 1 : "");
  };
  // Saved group loaded back into the room form for editing (null = a new group)
  const [editingRoomIndex, setEditingRoomIndex] = useState<number | null>(null);
  // The question asked before saved work or typing is lost, in our own popup.
  const [roomAsk, setRoomAsk] = useState<{ title: string; note: string; stay: string; go: string; danger?: boolean; act: () => void } | null>(null);
  // The room form as it was when a saved group was opened: only a difference counts as a change.
  const [roomFormLoads, setRoomFormLoads] = useState(0);
  const roomFormOpened = useRef<string | null>(null);

  // One entire unit can contain multiple bedrooms; a hotel room is one bedroom.
  const autoTotalBedrooms = useMemo(() => {
    return countPropertyBedrooms(definedRooms);
  }, [definedRooms]);

  useEffect(() => {
    setTotalBedrooms((prev) => (prev === autoTotalBedrooms ? prev : autoTotalBedrooms));
  }, [autoTotalBedrooms]);

  // Auto-calculate a starting guest capacity from the actual bed sizes.
  const autoMaxGuests = useMemo(() => {
    const totalBeds = (definedRooms || []).reduce((sum, r: any) => {
      const roomsCount = Number(r?.roomsCount) || 0;
      const beds = r?.beds || {};
      const placesPerUnit = r.bookingMode === "ENTIRE_UNIT" && Array.isArray(r.bedrooms)
        ? declaredGuestCapacity(r.bedrooms)
        : Number(r.maxGuestsPerUnit) > 0 ? Number(r.maxGuestsPerUnit) : sleepingCapacity(beds);
      return sum + placesPerUnit * roomsCount;
    }, 0);
    // Ensure at least 1 guest (backend requirement: > 0)
    return Math.max(1, totalBeds);
  }, [definedRooms]);
  const hasDeclaredInventory = definedRooms.length > 0 && definedRooms.every((room) => Number(room.maxGuestsPerUnit) > 0);

  useEffect(() => {
    if (hasDeclaredInventory && maxGuests !== autoMaxGuests) {
      setMaxGuests(autoMaxGuests);
    } else if (maxGuests === "" || maxGuests === 0) {
      setMaxGuests(autoMaxGuests);
    }
  }, [autoMaxGuests, hasDeclaredInventory, maxGuests]);

  // Reset room placement state when building layout changes away from multi-storey
  useEffect(() => {
    if (buildingType !== "multi_storey") {
      setRoomFloors([]);
      setRoomFloorDistribution({});
    }
  }, [buildingType]);

  // services (added nearbyFacilities)
  const [services, setServices] = useState<ServicesState>({
    parking: "no",
    parkingPrice: "",
    breakfastIncluded: false, breakfastAvailable: false,
    restaurant: false, bar: false,
    pool: false, sauna: false,
    laundry: false, roomService: false, privateChef: false,
    security24: false, firstAid: false, fireExtinguisher: false,
    onSiteShop: false, nearbyMall: false,
    socialHall: false, sportsGames: false,
    gym: false, playground: false, cleaningService: false,
    distanceHospital: "", // legacy; can keep for compatibility
  });
  const [nearbyFacilities, setNearbyFacilities] = useState<NearbyFacility[]>([]);

  // helpers
  const changeBed = (k: BedKey, d: number)=> setBeds(b=>({ ...b, [k]: Math.max(0, (b[k]??0)+d) }));
  const toggleStr = (arr: string[], setArr:(v:string[])=>void, v: string)=> {
    const s = new Set(arr);
    if (s.has(v)) s.delete(v);
    else s.add(v);
    setArr(Array.from(s));
  };

  // Inline validation state for Basics
  const [touchedBasics, setTouchedBasics] = useState<Record<string, boolean>>({});
  const [announcement, setAnnouncement] = useState<string>("");

  // Stepper refs + progress overlay (declared early so autosave can include step position)
  const stepperContainerRef = useRef<HTMLDivElement | null>(null);
  const sectionRefs = useRef<Array<HTMLElement | null>>([]);
  const progressHeight = 0;
  const [currentStep, setCurrentStep] = useState(0);
  const [visitedSteps, setVisitedSteps] = useState<Set<number>>(new Set([0])); // Start with step 0 visited
  
  // Auto-save to localStorage (debounced) - defined after all state variables
  const autoSaveDraft = useCallback(() => {
    if (autoSaveTimeoutRef.current) {
      clearTimeout(autoSaveTimeoutRef.current);
    }
    
    autoSaveTimeoutRef.current = setTimeout(() => {
      try {
        const draftData = {
          title, type, otherType, hotelStar,
          buildingType,
          totalFloors,
          regionId, district, ward, street, city, zip,
          latitude: typeof latitude === 'number' ? latitude : '',
          longitude: typeof longitude === 'number' ? longitude : '',
          desc, totalBedrooms, totalBathrooms, maxGuests,
          houseRules,
          photos: (photos || []).map((p: any) => {
            if (typeof p === 'string' && p.startsWith('data:')) return ''; // strip base64
            const { preview, ...rest } = p || {};
            if (typeof preview === 'string' && preview.startsWith('data:')) return rest;
            return p;
          }).filter(Boolean),
          photoAreas,
          definedRooms: savedRooms, services, nearbyFacilities,
          roomType, bookingMode, unitBedrooms, beds, roomMaxGuests, roomsCount, smoking, bathPrivate,
          pricePerNight, unitPricingMode, unitIncludedGuests, unitExtraGuestFee,
          roomFloors,
          roomFloorDistribution,
          floorUses,
          acceptGroupBooking, freeCancellation, paymentModes,
          rentalMode, longStayTerms,
          currentStep,
          flowVersion: 3,
          savedPropertyId: propertyId,
          eventHireIncluded, eventDraftTerms,
          visitedSteps: Array.from(visitedSteps),
          timestamp: new Date().toISOString(),
        };
        
        localStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(draftData));
        setAutoSaveStatus('saved');
        
        // Reset status after 2 seconds
        setTimeout(() => setAutoSaveStatus('idle'), 2000);
      } catch (error) {
        console.error('Auto-save failed:', error);
        setAutoSaveStatus('error');
        setTimeout(() => setAutoSaveStatus('idle'), 3000);
      }
    }, 2000); // Debounce: save 2 seconds after last change
  }, [
    title, type, otherType, hotelStar,
    buildingType, totalFloors,
    regionId, district, ward, street, city, zip,
    latitude, longitude, desc, totalBedrooms, totalBathrooms, maxGuests,
    photos, photoAreas, savedRooms, services, nearbyFacilities,
    roomType, bookingMode, unitBedrooms, beds, roomMaxGuests, roomsCount, smoking, bathPrivate, roomFloors, roomFloorDistribution, floorUses,
    pricePerNight, unitPricingMode, unitIncludedGuests, unitExtraGuestFee,
    acceptGroupBooking, freeCancellation, paymentModes,
    houseRules,
    rentalMode, longStayTerms, propertyId, eventHireIncluded, eventDraftTerms,
    currentStep, visitedSteps,
  ]);
  
  // Trigger auto-save on form changes (and step changes so we can resume where user reached)
  useEffect(() => {
    // Don't auto-save if loading existing property
    if (loadingProperty) return;
    
    // Don't auto-save empty forms
    if (!title && !regionId && photos.length === 0 && !type && !buildingType) return;
    
    setAutoSaveStatus('saving');
    autoSaveDraft();
    
    return () => {
      if (autoSaveTimeoutRef.current) {
        clearTimeout(autoSaveTimeoutRef.current);
      }
    };
  }, [autoSaveDraft, loadingProperty, title, type, buildingType, totalFloors, regionId, photos.length, currentStep]);
  
  // Resume experience (no browser confirm): show a clean resume screen instead.
  useEffect(() => {
    if (typeof window === "undefined") return;
    if (!adapter.allowResume) return;
    if (propertyId || loadingProperty) return; // Skip if loading existing property

    const urlParams = new URLSearchParams(window.location.search);
    const idParam = urlParams.get("id");
    if (idParam) return; // editing a server draft
    
    try {
      const savedDraft = localStorage.getItem(DRAFT_STORAGE_KEY);
      if (savedDraft) {
        const draft = JSON.parse(savedDraft);
        const draftAge = new Date().getTime() - new Date(draft.timestamp).getTime();
        const daysOld = draftAge / (1000 * 60 * 60 * 24);
        
        // Only restore if draft is less than 7 days old
        if (daysOld < 7) {
          setLocalDraft(draft);
          setShowResumeDraft(true);
        } else {
          // Clear old drafts
          localStorage.removeItem(DRAFT_STORAGE_KEY);
        }
      }
    } catch (error) {
      console.error('Error loading draft:', error);
    }
  }, [propertyId, loadingProperty]);

  // Fetch server drafts to show in the resume screen
  useEffect(() => {
    if (typeof window === "undefined") return;
    if (!adapter.allowResume) return;
    if (propertyId || loadingProperty) return;
    const urlParams = new URLSearchParams(window.location.search);
    const idParam = urlParams.get("id");
    if (idParam) return;

    (async () => {
      try {
        const r = await api.get("/api/owner/properties/mine", { params: { status: "DRAFT", pageSize: 5 } });
        const items = ((r.data as any)?.items ?? []) as any[];
        const normalized = Array.isArray(items)
          ? items
              .map((it) => ({
                id: Number(it?.id),
                title: it?.title ?? it?.name ?? "",
                updatedAt: it?.updatedAt ?? it?.updated_at ?? it?.timestamp ?? it?.lastEdited ?? "",
              }))
              .filter((x) => Number.isFinite(x.id) && x.id > 0)
          : [];
        setServerDrafts(normalized);
        if (normalized.length > 0) setShowResumeDraft(true);
      } catch {
        // ignore (resume screen can still show local draft)
      }
    })();
  }, [propertyId, loadingProperty]);
  
  // Clear draft on successful submission
  const clearDraft = useCallback(() => {
    localStorage.removeItem(DRAFT_STORAGE_KEY);
    setAutoSaveStatus('idle');
  }, []);

  const validateBasics = () => {
    const missing: string[] = [];
    if (title.trim().length < 3) missing.push('Property name');
    if (!type) missing.push('Property type');
    if (!buildingType) missing.push('Building layout');
    if (buildingType === "multi_storey") {
      const floorsNum = Number(totalFloors);
      if (!floorsNum || floorsNum < 2) missing.push('Total floors (min 2)');
    }
    if (!regionId) missing.push('Region');
    if (!district) missing.push('District');
    if (!ward) missing.push('Ward');
    if (street.trim().length === 0) missing.push('Street address');
    // Only require zip code if a postcode is available (some regions don't have postcodes in source data)
    // If selectedWardPostcode exists, zip must be filled; otherwise it's optional
    if (selectedWardPostcode && (!zip || zip.trim().length === 0)) {
      missing.push('Zip code');
    }
    if (typeof latitude !== 'number' || typeof longitude !== 'number') {
      missing.push('Exact location pin (drag the map)');
    }

    if (missing.length) {
      // mark fields as touched so inline errors appear
      const touchedFields: Record<string, boolean> = { title: true, type: true, buildingType: true, regionId: true, district: true, ward: true, street: true };
      if (selectedWardPostcode) touchedFields.zip = true;
      if (buildingType === "multi_storey") touchedFields.totalFloors = true;
      setTouchedBasics((t) => ({ ...t, ...touchedFields }));
      setAnnouncement(`Please complete: ${missing.join(', ')}.`);
      return false;
    }
    return true;
  };


  // ── Reverse-geocoding pin-vs-region consistency check ─────────────────────
  // Called whenever the owner moves the map pin.  Calls Mapbox reverse-
  // geocoding and compares the returned region name to the selected regionId.
  // A mismatch sets a warning banner and also blocks final submission.
  async function checkPinConsistency(lat: number, lng: number): Promise<void> {
    if (!regionId) { setPinRegionMismatch(null); return; }

    // Cancel any previous in-flight request to avoid stale results
    if (checkAbortRef.current) checkAbortRef.current.abort();
    const controller = new AbortController();
    checkAbortRef.current = controller;

    const token =
      (process.env.NEXT_PUBLIC_MAPBOX_TOKEN as string) ||
      (process.env.NEXT_PUBLIC_MAPBOX_ACCESS_TOKEN as string) ||
      '';
    if (!token) return;

    setCheckingPinLocation(true);
    setPinRegionMismatch(null);

    try {
      // Ask for "region" and "place" types so we get the administrative region back
      const url =
        'https://api.mapbox.com/geocoding/v5/mapbox.places/' +
        lng + ',' + lat +
        '.json?types=region,place&limit=1&access_token=' + token;
      const resp = await fetch(url, { signal: controller.signal });
      if (controller.signal.aborted) return;
      if (!resp.ok) { setCheckingPinLocation(false); return; }

      const data = await resp.json();
      const feature = data.features?.[0];
      if (!feature) { setCheckingPinLocation(false); return; }

      const contexts: Array<{ id: string; text: string }> = feature.context || [];
      // Collect all text labels (feature + all parent contexts)
      const allTexts: string[] = [
        feature.text || '',
        ...contexts.map((ctx: any) => String(ctx.text || '')),
      ];
      const combinedLower = allTexts.join(' ').toLowerCase();

      // Normalise selected regionId for word-level comparison
      // "DAR-ES-SALAAM" → ["dar", "es", "salaam"]; "ARUSHA" → ["arusha"]
      const selectedWords: string[] = regionId
        .toLowerCase()
        .replace(/-/g, ' ')
        .split(/\s+/)
        .filter((w: string) => w.length > 1);

      const mismatch =
        selectedWords.length > 0 &&
        !selectedWords.every((w: string) => combinedLower.includes(w));

      if (mismatch) {
        // Pick the most descriptive Mapbox label to show in the inline warning
        const regionCtxText: string =
          contexts.find((ctx) => ctx.id?.startsWith('region'))?.text ||
          contexts.find((ctx) => ctx.id?.startsWith('place'))?.text ||
          feature.text ||
          'an unknown area';
        // Pretty-format the selected region (e.g. "Dar Es Salaam")
        const selectedLabel: string = (regionName || regionId.replace(/-/g, ' '))
          .toLowerCase()
          .replace(/\b\w/g, (ch: string) => ch.toUpperCase());
        setPinRegionMismatch(
          'Your pin appears to be in "' + regionCtxText +
          '" \u2014 you selected region "' + selectedLabel + '". ' +
          'Please move the pin to match your selected region, or update your Region selection.'
        );
      } else {
        setPinRegionMismatch(null);
      }
    } catch (err: any) {
      if (err?.name === 'AbortError') return; // cancelled — ignore
      setPinRegionMismatch(null); // network failure — fail open (do not block)
    } finally {
      if (!controller.signal.aborted) setCheckingPinLocation(false);
    }
  }

  // Re-run whenever the pin or the selected Region changes
  useEffect(() => {
    if (typeof latitude !== 'number' || typeof longitude !== 'number') {
      setPinRegionMismatch(null);
      return;
    }
    if (latitude === 0 && longitude === 0) { setPinRegionMismatch(null); return; }
    // checkPinConsistency reads regionId + regionName from its closure;
    // those are listed in deps so the effect re-runs when region selection changes.
    checkPinConsistency(latitude, longitude);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [latitude, longitude, regionId]);

  const baseRoomStepError = isRoomOnlyPropertyType(type) && definedRooms.some((room) => room.bookingMode === "ENTIRE_UNIT")
    ? `${type} listings need room inventory. Remove the saved whole-place unit and add the rooms guests book.`
    : definedRooms.length < 1
    ? bookingMode === "ENTIRE_UNIT" ? "Complete the bedroom details, then save the entire unit before continuing." : bookingMode === "UNITS" ? "Save at least one unit type before continuing." : "Save at least one room type before continuing."
    : definedRooms.some((room) => room.bookingMode === "ENTIRE_UNIT" && !hasCompleteBedrooms(room.bedrooms, !isLongStay || bedsRequired(longStayTerms.furnished)))
      ? `Every bedroom in the saved unit needs a name, ${!isLongStay || bedsRequired(longStayTerms.furnished) ? "a bed, and " : "and "}declared capacity. Edit the unit to complete it.`
      : furnishingIssues.length
      ? `${furnishingIssues[0].name} needs ${furnishingIssues[0].needs}. Edit it, or change the furnishing in Listing setup.`
      : editingRoomIndex !== null ? (bookingMode === "UNITS" ? "Save or cancel your unit edits before continuing." : "Save or cancel your room edits before continuing.") : null;
  const roomStepError = baseRoomStepError ?? (isLongStay && definedRooms.some(room =>
    room.bookingMode === "ENTIRE_UNIT" && !unitPhotoCoverage(room.roomImages ?? [], readPhotoAreas(room.roomPhotoAreas)).ready)
    ? "Edit each saved layout to add two photos of the bedroom, living area and bathroom."
    : splitMonthly && new Set(definedRooms.map(room => room.roomType.trim().toLowerCase())).size !== definedRooms.length
    ? "Give each entry a distinct name, such as Apartment A1 and Apartment A2, or group identical units by quantity."
    : !monthlyRatesReady
    ? "Enter a monthly rent in whole TZS for each saved type."
    : isLongStay && !longStayTermsComplete(listingTerms) ? "Complete the monthly rent and terms."
    : !isLongStay && definedRooms.some(room => Number(room.pricePerNight) < 5000) ? "Set nightly prices for all saved rooms or units." : null);

  const changeRentalMode = (next: "NIGHTLY" | "LONG_STAY") => {
    if (next === rentalMode) return;
    setServices((prev: any) => ({ ...(prev || {}), parkingPeriod: next === "LONG_STAY" ? "month" : undefined }));
    setRentalMode(next);
  };

  /** Shows what is unfinished before a later step; true when the move must stop. */
  const blockedBefore = (target: number) => {
    const issue = stepBlocker(currentStep, target, {
      furnishingMissing,
      roomError: roomStepError,
      servicesDone: servicesCompleted,
      parkingPriceMissing: services?.parking === "paid" && !(Number(services?.parkingPrice) > 0),
      bathroomsMissing: !(Number(totalBathrooms) > 0),
      guestsMissing: !(Number(maxGuests) > 0),
      photoCount: photos.length,
      photosWithoutRoom,
    });
    // On the photos step itself, open the photos that need a room instead of a message about them.
    if (issue?.kind === "step" && issue.step === STEP.photos && currentStep === STEP.photos) setAskRooms((n) => n + 1);
    else if (issue) setSubmitIssue(issue);
    return issue !== null;
  };

  const goToNextStep = () => {
    if (currentStep < 7) {
      if (currentStep === 0) {
        const ok = validateBasics();
        if (!ok) return;
      }
      if (currentStep === 1 && isLongStay && !canOfferLongStay) return;
      if (blockedBefore(currentStep + 1)) return;
      const nextStep = stepOrder[stepOrder.indexOf(currentStep) + 1];
      if (nextStep == null) return;
      setVisitedSteps(prev => new Set([...prev, nextStep]));
      setCurrentStep(nextStep);
      scrollToStep(nextStep, true);
    }
  };

  
  const goToPreviousStep = () => {
    if (currentStep > 0) {
      const prevStep = stepOrder[stepOrder.indexOf(currentStep) - 1] ?? 0;
      setCurrentStep(prevStep);
      scrollToStep(prevStep);
    }
  };

  const scrollToStep = (i: number, skipValidation = false) => {
    if (i === 6 && !includeEventStep && !skipValidation) i = 7;
    // Validate the current step before any forward jump
    if (!skipValidation && i > currentStep) {
      if (currentStep === 1 && isLongStay && !canOfferLongStay) return;
      if (currentStep === 0) {
        const ok = validateBasics();
        if (!ok) return;
      }
      if (blockedBefore(i)) return;
    }
    // Mark step as visited
    setVisitedSteps(prev => new Set([...prev, i]));
    setCurrentStep(i);
    // Open only the target step
    setShowBasics(i === 0);
    setShowSetup(i === 1);
    setShowRooms(i === 2);
    setShowServices(i === 3);
    setShowTotals(i === 4);
    setShowPhotos(i === 5);
    setShowReview(i === 7);
    // Announce opened step for screen readers
    const stepNames = ['Basic details','Listing setup','Room & Bathroom','Services','Totals & Description','Property Photos','Event hire','Review & Submit'];
    setAnnouncement(`Opened ${stepNames[i]}`);

    // small timeout to allow expand animation / layout before scrolling
    setTimeout(() => {
      const el = sectionRefs.current[i];
      if (el && 'scrollIntoView' in el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    }, 60);
  };

  // Update current step when sections change
  useEffect(() => {
    if (showBasics) setCurrentStep(0);
    else if (showSetup) setCurrentStep(1);
    else if (showRooms) setCurrentStep(2);
    else if (showServices) setCurrentStep(3);
    else if (showTotals) setCurrentStep(4);
    else if (showPhotos) setCurrentStep(5);
    else if (showReview) setCurrentStep(7);
  }, [showBasics, showSetup, showRooms, showServices, showTotals, showPhotos, showReview]);

  type CloudinarySig = {
    timestamp: number;
    apiKey: string;
    signature: string;
    folder: string;
    cloudName: string;
  };

  async function uploadToCloudinary(file: File, folder: string) {
    authify();
    // Step 1: Get a signed upload token from our API (uses cookie auth via GET)
    const signRes = await api.get(`/api/uploads/cloudinary/sign`, { params: { folder } });
    const { cloudName, apiKey, timestamp, signature } = signRes.data as {
      cloudName: string; apiKey: string; timestamp: number; folder: string; signature: string;
    };
    // Step 2: Upload directly to Cloudinary (no server auth needed)
    const fd = new FormData();
    fd.append("file", file);
    fd.append("folder", folder);
    fd.append("api_key", apiKey);
    fd.append("timestamp", String(timestamp));
    fd.append("signature", signature);
    fd.append("overwrite", "true");
    const cloudRes = await axios.post(
      `https://api.cloudinary.com/v1_1/${cloudName}/image/upload`,
      fd,
    );
    return (cloudRes.data as { secure_url: string }).secure_url;
  }

  const applyLoadedPropertyPhotos = useCallback((nextPhotos: string[]) => {
    setPhotos(nextPhotos);
    setPhotosUploading(nextPhotos.map(() => false));
  }, []);

  const onPickPropertyPhotos = async (files: FileList | File[] | null, area?: PhotoArea | null) => {
    if (!files) return;
    const chosen = Array.from(files);
    if (!chosen.length) return;

    const localBlobs = chosen.map((file) => URL.createObjectURL(file));
    setPhotos((prev) => [...prev, ...localBlobs]);
    // A photo added from an area slot ("Kitchen") arrives already labelled.
    // The label follows the photo from its local preview to its uploaded URL.
    if (area) setPhotoAreas((prev) => ({ ...prev, ...Object.fromEntries(localBlobs.map((b) => [b, area])) }));
    const moveArea = (from: string, to: string | null) => setPhotoAreas((prev) => {
      if (!(from in prev)) return prev;
      const next = { ...prev };
      if (to) next[to] = next[from];
      delete next[from];
      return next;
    });
    setPhotosUploading((prev) => [...prev, ...Array(localBlobs.length).fill(true)]);

    chosen.forEach((file, i) => {
      const blobUrl = localBlobs[i];
      uploadToCloudinary(file, "properties").then((url) => {
        moveArea(blobUrl, url);
        setPhotos((prev) => {
          const idx = prev.indexOf(blobUrl);
          if (idx === -1) return prev;
          const copy = [...prev];
          copy[idx] = url;
          return copy;
        });
        setPhotosUploading((prev) => {
          const idx = photosRef.current.indexOf(blobUrl);
          if (idx === -1) return prev;
          const copy = [...prev];
          copy[idx] = false;
          return copy;
        });
      }).catch((err) => {
        console.error("Property photo upload failed", err);
        moveArea(blobUrl, null);
        setPhotos((prev) => prev.filter((u) => u !== blobUrl));
        setPhotosUploading((prev) => {
          const idx = photosRef.current.indexOf(blobUrl);
          return idx === -1 ? prev : prev.filter((_, j) => j !== idx);
        });
        setSubmitIssue((current) => addUploadFailure(current, err?.response?.status === 401));
      }).finally(() => {
        try { URL.revokeObjectURL(blobUrl); } catch {}
      });
    });
  };

  const onPickRoomImages = async (files: FileList | null, area?: PhotoArea) => {
    if (!files) return;
    const chosen = Array.from(files).slice(0, 6);
    const localBlobs = chosen.map(f => URL.createObjectURL(f));
    if (area) setRoomPhotoAreas(previous => ({ ...previous, ...Object.fromEntries(localBlobs.map(src => [src, area])) }));
    const movePhotoArea = (from: string, to?: string) => setRoomPhotoAreas(previous => {
      const selectedArea = previous[from];
      if (!selectedArea) return previous;
      const next = { ...previous };
      delete next[from];
      if (to) next[to] = selectedArea;
      return next;
    });
    setRoomImages(prev => [...prev, ...localBlobs]);
    setRoomImageSaved(prev => [...prev, ...Array(localBlobs.length).fill(false)]);
    setRoomImageUploading(prev => [...prev, ...Array(localBlobs.length).fill(true)]);

    chosen.forEach((file, i) => {
      const blobUrl = localBlobs[i];
      uploadToCloudinary(file, "properties/rooms").then(url => {
        movePhotoArea(blobUrl, url);
        const uploadedIndex = roomImagesRef.current.indexOf(blobUrl);
        setRoomImages(prev => {
          const idx = prev.indexOf(blobUrl);
          if (idx === -1) return prev;
          const copy = [...prev];
          copy[idx] = url;
          return copy;
        });
        setRoomImageUploading(prev => {
          if (uploadedIndex === -1) return prev;
          const copy = [...prev];
          copy[uploadedIndex] = false;
          return copy;
        });
        setRoomImageSaved(prev => {
          if (uploadedIndex === -1) return prev;
          const copy = [...prev];
          copy[uploadedIndex] = true;
          return copy;
        });
      }).catch(err => {
        movePhotoArea(blobUrl);
        console.error("Room image upload failed", err);
        // Remove the failed blob and clear its uploading state
        setRoomImages(prev => prev.filter(u => u !== blobUrl));
        setRoomImageSaved(prev => { const idx = roomImagesRef.current.indexOf(blobUrl); return idx === -1 ? prev : prev.filter((_, j) => j !== idx); });
        setRoomImageUploading(prev => { const idx = roomImagesRef.current.indexOf(blobUrl); return idx === -1 ? prev : prev.filter((_, j) => j !== idx); });
        setSubmitIssue((current) => addUploadFailure(current, err?.response?.status === 401));
      }).finally(() => {
        try { URL.revokeObjectURL(blobUrl); } catch {}
      });
    });
  };

  const addRoomType = () => {
    const errs: string[] = [];
    // A separate unit is a whole place with a count, so the whole-place rules apply.
    const whole = bookingMode !== "ROOM";
    if (whole && isRoomOnlyPropertyType(type)) errs.push(`${type} listings must be set up by room.`);
    if (!roomType.trim()) errs.push(bookingMode === "UNITS" ? "Name this unit type, for example 2-bedroom apartment." : whole ? "Unit type is required." : "Room type is required.");
    if (!roomsCount || Number(roomsCount) <= 0) errs.push(whole ? "Number of units is required." : "Rooms count is required.");
    if (isLongStay && whole) {
      if (roomImages.some((src, index) => roomPhotoPending(src, roomImageUploading[index]))) errs.push("Wait for the photos to finish uploading.");
      else if (!unitPhotoCoverage(roomImages, roomPhotoAreas).ready) errs.push("Add at least two photos each for the bedroom, living area and bathroom.");
    } else if (roomImages.length < 3) errs.push("Add at least three photos.");
    if (!isLongStay && Number(pricePerNight) < 5000) errs.push("Nightly price must be at least TZS 5,000.");
    const requireBeds = !isLongStay || bedsRequired(longStayTerms.furnished);
    const semi = isLongStay && longStayTerms.furnished === "SEMI";
    if (whole && !hasCompleteBedrooms(unitBedrooms, requireBeds)) {
      errs.push(`Give every bedroom a name, ${requireBeds ? "at least one bed, and " : "and "}a declared capacity.`);
    }
    const declaredUnitCapacity = whole ? declaredGuestCapacity(unitBedrooms) : 0;
    if (bookingMode === "ROOM" && requireBeds && Object.values(beds).every((n) => Number(n) <= 0)) errs.push("Add at least one bed.");
    // Each semi-furnished bedroom answers for its own wardrobe; the shared list only says there is one.
    const amenities = Array.from(new Set([...listedAmenities, ...splitComma(otherAmenitiesText)])).filter(item => !(semi && whole && SUPPLY_ITEMS.WARDROBE.test(item)))
      .concat(semi && whole && unitBedrooms.some(room => room.wardrobe) ? ["Wardrobes"] : []);
    const furnishingNeed = isLongStay ? furnishingGap({ tenantBrings, bookingMode: whole ? "ENTIRE_UNIT" : "ROOM", ...(whole ? { bedrooms: unfurnished ? [] : unitBedrooms } : { beds: unfurnished ? undefined : beds }), otherAmenities: amenities }, longStayTerms.furnished) : null;
    if (furnishingNeed) errs.push(furnishingNeed.text);
    if (bookingMode === "ROOM" && (!Number.isInteger(Number(roomMaxGuests)) || Number(roomMaxGuests) < 1 || Number(roomMaxGuests) > 99)) errs.push("Declare how many guests can sleep in one room.");
    const sellableCapacity = whole ? declaredUnitCapacity : Number(roomMaxGuests);
    if (!isLongStay && unitPricingMode === "EXTRA_GUEST" &&
      (!Number.isInteger(Number(unitIncludedGuests)) || Number(unitIncludedGuests) < 1 || Number(unitIncludedGuests) >= sellableCapacity || Number(unitExtraGuestFee) <= 0)) {
      errs.push("Set how many guests the base rate includes and a positive fee per additional guest.");
    }
    if (bookingMode === "ROOM" && buildingType === "multi_storey") {
      if (roomFloors.length === 0) errs.push("Select at least one floor for this room type.");
      const total = roomFloors.reduce((sum, f) => sum + (roomFloorDistribution[f] || 0), 0);
      if (Number(roomsCount) > 0 && total !== Number(roomsCount)) {
        errs.push("Floor distribution must add up to the total number of rooms.");
      }
    }
    if (whole && buildingType === "multi_storey" && !floorsAnswered({ units: bookingMode === "UNITS", count: Number(roomsCount) || 0, total: Number(totalFloors) || 1, floors: roomFloors, spread: roomFloorDistribution })) errs.push(bookingMode === "UNITS" && Number(roomsCount) > 1 ? "Place every unit on its floor." : "Say which floor it is on.");
    if (errs.length) {
      setSubmitIssue({ kind: "list", title: errs.length === 1 ? "One thing to fix" : `${errs.length} things to fix`, text: "Then save it again.", items: errs });
      return;
    }

    const unitBeds = whole ? aggregateBedroomBeds(unitBedrooms) : beds;
    const entry: RoomEntry = {
      ...(editingRoomIndex !== null && definedRooms[editingRoomIndex]?.monthlyRent ? { monthlyRent: definedRooms[editingRoomIndex].monthlyRent } : {}),
      ...(editingRoomIndex !== null && definedRooms[editingRoomIndex]?.code ? { code: definedRooms[editingRoomIndex].code } : {}),
      roomType: roomType.trim(), beds: unitBeds, roomsCount: bookingMode === "ENTIRE_UNIT" ? 1 : Number(roomsCount),
      bookingMode: whole ? "ENTIRE_UNIT" : "ROOM",
      ...(bookingMode === "UNITS" ? { unitStyle: "UNIT" as const } : {}),
      ...(whole ? {
        bedrooms: unitBedrooms.map((room) => ({ name: room.name.trim(), beds: { ...room.beds }, sleeps: Number(room.sleeps),
          ...(semi && { wardrobe: Boolean(room.wardrobe), tenantBrings: room.tenantBrings ?? [] }) })),
        maxGuestsPerUnit: declaredUnitCapacity,
        includedGuests: unitPricingMode === "EXTRA_GUEST" ? Number(unitIncludedGuests) : declaredUnitCapacity,
        extraGuestFee: unitPricingMode === "EXTRA_GUEST" ? Number(unitExtraGuestFee) : 0,
      } : {
        maxGuestsPerUnit: Number(roomMaxGuests),
        includedGuests: unitPricingMode === "EXTRA_GUEST" ? Number(unitIncludedGuests) : Number(roomMaxGuests),
        extraGuestFee: unitPricingMode === "EXTRA_GUEST" ? Number(unitExtraGuestFee) : 0,
      }),
      ...(bookingMode === "ROOM" && buildingType === "multi_storey"
        ? { floors: roomFloors, floorDistribution: roomFloorDistribution }
        : bookingMode === "ROOM" && buildingType === "single_storey"
          ? { floors: [0], floorDistribution: { 0: Number(roomsCount) } }
          : whole && buildingType === "multi_storey"
            ? { floors: roomFloors, ...(Object.keys(roomFloorDistribution).length ? { floorDistribution: roomFloorDistribution } : {}) }
            : {}),
      smoking, bathPrivate, bathItems, towelColor,
      otherAmenities: amenities,
      ...(semi && { tenantBrings: supplyAnswers({ bookingMode: whole ? "ENTIRE_UNIT" : "ROOM", beds: unitBeds, tenantBrings, otherAmenities: amenities }).filter(answer => answer.brings).map(answer => answer.key) }),
      roomDescription, roomImages,
      ...(isLongStay && whole && { roomPhotoAreas: Object.fromEntries(roomImages.filter(src => roomPhotoAreas[src]).map(src => [src, roomPhotoAreas[src]])) }),
      pricePerNight: isLongStay ? 0 : Number(pricePerNight || 0)
    };
    // Editing replaces the group in place; otherwise it is a new group
    if (editingRoomIndex !== null && editingRoomIndex < definedRooms.length) {
      const at = editingRoomIndex;
      setSavedRooms(list => list.map((r, i) => (i === at ? entry : r)));
    } else {
      if (splitMonthly) setPickedMonthly(definedRooms.length);
      setSavedRooms(list => [...list, entry]);
    }
    if (bookingMode === "ENTIRE_UNIT") {
      const capacity = declaredUnitCapacity;
      const previousUnit = editingRoomIndex !== null ? definedRooms[editingRoomIndex] : null;
      const previousCapacity = previousUnit?.maxGuestsPerUnit ?? 1;
      setMaxGuests((current) => current === "" || current <= 1 || current === previousCapacity ? Math.max(1, capacity) : current);
    }
    setEditingRoomIndex(null);
    resetRoomForm();
    // Ready for the next layout: no name carried over, one unit to start.
    if (bookingMode === "UNITS") { setRoomType(""); setRoomsCount(1); }
  };

  const resetRoomForm = () => {
    setBeds({ twin:0, full:0, queen:0, king:0 });
    setRoomMaxGuests("");
    setUnitBedrooms([{ name: "Bedroom 1", beds: { twin: 0, full: 0, queen: 0, king: 0 }, sleeps: 0 }]);
    setUnitPricingMode("FLAT"); setUnitIncludedGuests(""); setUnitExtraGuestFee("");
    setRoomsCount(""); setSmoking("no"); setBathPrivate("yes");
    setRoomFloors([]); setRoomFloorDistribution({});
    setBathItems([]); setTowelColor(""); setOtherAmenities([]); setTenantBrings([]);
    setOtherAmenitiesText(""); setRoomDescription(""); setRoomImages([]); setRoomPhotoAreas({});
    setRoomImageSaved([]); setRoomImageUploading([]);
    setPricePerNight("");
  };

  const roomFormPrint = JSON.stringify([
    bookingMode, roomType, roomsCount, beds, unitBedrooms, roomMaxGuests, unitPricingMode, unitIncludedGuests, unitExtraGuestFee,
    smoking, bathPrivate, roomFloors, roomFloorDistribution, bathItems, towelColor, otherAmenities, otherAmenitiesText, tenantBrings,
    roomDescription, roomImages, roomPhotoAreas, pricePerNight,
  ]);
  const latestRoomFormPrint = useRef(roomFormPrint);
  latestRoomFormPrint.current = roomFormPrint;
  useEffect(() => { roomFormOpened.current = latestRoomFormPrint.current; }, [roomFormLoads]);

  /** True only when leaving the room form would lose something. */
  const roomFormHasUnsaved = () => {
    if (editingRoomIndex !== null) return roomFormPrint !== roomFormOpened.current;
    // A new group starts at one unit when whole units are let, and a name alone is quick to type again.
    const startCount = bookingMode === "ROOM" ? roomsCount === "" : roomsCount === "" || Number(roomsCount) === 1;
    // Beds sit in the room itself or in a unit's bedrooms: only the set on screen counts.
    const sleeping = bookingMode === "ROOM"
      ? roomMaxGuests !== "" || Object.values(beds).some((n) => Number(n) > 0)
      : unitBedrooms.length > 1 || unitBedrooms.some((room) => Number(room.sleeps) > 0 || room.wardrobe || Boolean(room.tenantBrings?.length) || Object.values(room.beds).some((n) => Number(n) > 0));
    return !startCount || sleeping || roomImages.length > 0 || pricePerNight !== "" ||
      unitPricingMode === "EXTRA_GUEST" || unitIncludedGuests !== "" || unitExtraGuestFee !== "" ||
      bathItems.length > 0 || otherAmenities.length > 0 || tenantBrings.length > 0 || otherAmenitiesText.trim() !== "" || roomDescription.trim() !== "";
  };

  /** Puts a saved group back into the room form, exactly as it was saved */
  const loadRoomIntoForm = (r: RoomEntry) => {
    setRoomFormLoads((n) => n + 1);
    setBookingMode(isSeparateUnitEntry(r) ? "UNITS" : r.bookingMode === "ENTIRE_UNIT" ? "ENTIRE_UNIT" : "ROOM");
    setRoomType(r.roomType || (isSeparateUnitEntry(r) ? "" : r.bookingMode === "ENTIRE_UNIT" ? type : "Single"));
    setUnitBedrooms(Array.isArray(r.bedrooms) && r.bedrooms.length
      ? r.bedrooms.map((bedroom, index) => ({ name: bedroom.name || `Bedroom ${index + 1}`, beds: { twin: Number(bedroom.beds?.twin) || 0, full: Number(bedroom.beds?.full) || 0, queen: Number(bedroom.beds?.queen) || 0, king: Number(bedroom.beds?.king) || 0 }, sleeps: Number(bedroom.sleeps) || 0, wardrobe: bedroom.wardrobe, tenantBrings: bedroom.tenantBrings }))
      : [{ name: "Bedroom 1", beds: { twin: 0, full: 0, queen: 0, king: 0 }, sleeps: 0 }]);
    setUnitPricingMode(Number(r.extraGuestFee) > 0 ? "EXTRA_GUEST" : "FLAT");
    setUnitIncludedGuests(Number(r.includedGuests) || "");
    setUnitExtraGuestFee(Number(r.extraGuestFee) || "");
    setBeds({ twin: Number(r.beds?.twin) || 0, full: Number(r.beds?.full) || 0, queen: Number(r.beds?.queen) || 0, king: Number(r.beds?.king) || 0 });
    setRoomMaxGuests(Number(r.maxGuestsPerUnit) || "");
    setRoomsCount(Number(r.roomsCount) || "");
    setSmoking(r.smoking === "yes" ? "yes" : "no");
    setBathPrivate(r.bathPrivate === "no" ? "no" : "yes");
    if (buildingType === "multi_storey") {
      const dist: Record<number, number> = {};
      for (const [k, v] of Object.entries(r.floorDistribution || {})) {
        const f = Number(k);
        if (Number.isFinite(f) && Number(v) > 0) dist[f] = Number(v);
      }
      const { floors, whole } = floorAnswer(r, Number(totalFloors) || 1);
      setRoomFloors(whole ? floors : Object.keys(dist).map(Number).sort((a, b) => a - b));
      setRoomFloorDistribution(dist);
    } else {
      setRoomFloors([]); setRoomFloorDistribution({});
    }
    setBathItems(Array.isArray(r.bathItems) ? r.bathItems : []);
    setTowelColor(r.towelColor || "");
    const amenities = Array.isArray(r.otherAmenities) ? r.otherAmenities : [];
    setOtherAmenities(amenities.filter((a) => ROOM_ITEMS.includes(a) || UNIT_AMENITY_ITEMS.includes(a)));
    setOtherAmenitiesText(amenities.filter((a) => !ROOM_ITEMS.includes(a) && !UNIT_AMENITY_ITEMS.includes(a)).join(", "));
    setTenantBrings(Array.isArray(r.tenantBrings) ? r.tenantBrings : []);
    setRoomDescription(r.roomDescription || "");
    const imgs = Array.isArray(r.roomImages) ? r.roomImages : [];
    setRoomImages(imgs);
    setRoomPhotoAreas(readPhotoAreas(r.roomPhotoAreas));
    setRoomImageSaved(imgs.map(() => true));
    setRoomImageUploading(imgs.map(() => false));
    setPricePerNight(Number(r.pricePerNight) || "");
    window.setTimeout(showRoomForm, 0);
  };

  const showRoomForm = () => document.getElementById("rooms-step-start")?.scrollIntoView({ behavior: "smooth", block: "start" });

  /** Opens a saved group in the form, asking first only when typing would be lost. */
  const replaceRoomForm = (next: RoomEntry, open: () => void) => {
    if (!roomFormHasUnsaved()) { open(); return; }
    const current = roomType.trim();
    const editing = editingRoomIndex !== null;
    setRoomAsk({
      title: editing ? `Leave ${current || "this one"} without saving?` : `Leave ${bookingMode === "UNITS" && current ? current : "the new one"} without saving?`,
      note: editing ? "Your changes to it will be lost. It stays as you last saved it." : "What you filled in is not saved yet and will be lost.",
      stay: "Keep editing", go: `Open ${next.roomType}`, act: open,
    });
  };

  const editRoom = (index: number) => {
    const r = definedRooms[index];
    if (!r) return;
    // Already open: go back to it, with everything typed so far.
    if (editingRoomIndex === index) { showRoomForm(); return; }
    replaceRoomForm(r, () => {
      loadRoomIntoForm(r);
      setEditingRoomIndex(index);
      if (splitMonthly) setPickedMonthly(index);
    });
  };

  const duplicateRoom = (index: number) => {
    const r = definedRooms[index];
    if (!r) return;
    replaceRoomForm(r, () => {
      loadRoomIntoForm(r);
      setEditingRoomIndex(null);
    });
  };

  const removeRoom = (index: number) => {
    const r = definedRooms[index];
    if (!r) return;
    const count = Number(r.roomsCount) || 1;
    const noun = r.bookingMode === "ENTIRE_UNIT" ? "unit" : "room";
    setRoomAsk({
      title: `Remove ${r.roomType}?`,
      note: `${count === 1 ? `This ${noun}` : `All ${count} ${noun}s`}, with the photos and price, will be taken off this listing. You cannot undo this.`,
      stay: "Keep it", go: "Remove", danger: true, act: () => dropRoom(index),
    });
  };

  const dropRoom = (index: number) => {
    setSavedRooms(list => list.filter((_, i) => i !== index));
    setPickedMonthly(current => current > index ? current - 1 : current);
    if (editingRoomIndex === index) {
      setEditingRoomIndex(null);
      resetRoomForm();
    } else if (editingRoomIndex !== null && editingRoomIndex > index) {
      setEditingRoomIndex(editingRoomIndex - 1);
    }
    if (definedRooms.length === 1) {
      const defaultMode = defaultBookingModeForPropertyType(type);
      setBookingMode(defaultMode);
      setRoomFloors([]); setRoomFloorDistribution({});
      setRoomType(defaultMode === "ENTIRE_UNIT" ? type : "Single");
      setRoomsCount(defaultMode === "ENTIRE_UNIT" ? 1 : "");
    }
  };

  const cancelRoomEdit = () => {
    setEditingRoomIndex(null);
    resetRoomForm();
  };

  const payload = () => {
    // Map hotelStar string values to numbers for backend validation
    const hotelStarMap: Record<string, number | null> = {
      "": null,
      "basic": 1,
      "simple": 2,
      "moderate": 3,
      "high": 4,
      "luxury": 5,
    };
    
    // Send regionId - prefer numeric code if available, otherwise use slug (string)
    // Database stores regionId as VARCHAR(50), so both formats work
    const regionData = REGION_BY_ID[regionId];
    const regionCode = regionData?.code ? Number(regionData.code) : undefined;
    
    const fmtWindow = (from: string, to: string) => {
      const f = String(from || "").trim();
      const t = String(to || "").trim();
      if (f && t) return `${f} – ${t}`;
      if (f) return `From ${f}`;
      if (t) return `Until ${t}`;
      return "";
    };

    const houseRulesObj = (() => {
      const hr = typeof houseRules === "object" && houseRules !== null ? houseRules : {
        checkInFrom: "",
        checkInTo: "",
        checkOutFrom: "",
        checkOutTo: "",
        petsAllowed: null,
        petsNote: "",
        smokingNotAllowed: null,
        other: "",
      };
      const checkIn = fmtWindow(hr.checkInFrom || "", hr.checkInTo || "");
      const checkOut = fmtWindow(hr.checkOutFrom || "", hr.checkOutTo || "");

      const out: any = {};
      if (checkIn) out.checkIn = checkIn;
      if (checkOut) out.checkOut = checkOut;
      if (typeof hr.petsAllowed === "boolean") out.pets = hr.petsAllowed;
      if (hr.petsNote && typeof hr.petsNote === "string" && hr.petsNote.trim()) out.petsNote = hr.petsNote.trim();
      // In public UI, houseRules.smoking === true means "Smoking Not Allowed"
      if (typeof hr.smokingNotAllowed === "boolean") out.smoking = hr.smokingNotAllowed;
      if (hr.other && typeof hr.other === "string" && hr.other.trim()) out.other = hr.other.trim();
      // Long stay living rules, read by the lease (lib/longStay/lease.ts leaseRulesFrom).
      const living = leaseRulesPayload(hr);
      if (living?.smokingPolicy) { out.smokingPolicy = living.smokingPolicy; out.smoking = living.smokingPolicy !== "allowed"; }
      if (living?.overnightGuests) { out.overnightGuests = living.overnightGuests; if (living.overnightGuests === "limited") out.overnightNights = living.overnightNights; }
      if (living?.quietHours) out.quietHours = living.quietHours;
      // Nightly stays only: a long stay sets its bills in the monthly terms.
      const electricity = readElectricityRule((hr as any).electricity);
      if (!isLongStay && electricity.mode !== "INCLUDED") out.electricity = electricity;

      return Object.keys(out).length ? out : null;
    })();

    return {
      title,
      type: toServerType(type),
      buildingType: buildingType || null,
      totalFloors:
        buildingType === "multi_storey"
          ? (Number(totalFloors) >= 2 ? Number(totalFloors) : null)
          : buildingType === "single_storey"
            ? 1
            : null,
      description: desc || null,
      // location - send numeric code if available (for regions with codes), otherwise send slug
      ...(regionId ? { regionId: regionCode || regionId } : {}),
      regionName: regionName || undefined,
      district: district || undefined,
      ward: ward || null,
      street: street || null,
      apartment: apartment || null,
      city: city || undefined,
      zip: zip || undefined,
      latitude: latitude ? Number(latitude) : null,
      longitude: longitude ? Number(longitude) : null,

      photos,
      // Only finished uploads that are still on the listing.
      photoAreas: Object.fromEntries(
        Object.entries(photoAreas).filter(([url]) => /^https?:\/\//i.test(url) && photos.includes(url))
      ),

      // hotelStar must be a number (1-5) or null, not a string
      hotelStar: isHotel && hotelStar && hotelStar !== "" ? (hotelStarMap[hotelStar] ?? null) : null,

      roomsSpec: definedRooms.map(({ monthlyRent, ...room }) => splitMonthly ? { ...room, monthlyRent, pricePerNight: 0 } : room),

      totalBedrooms: numOrNull(totalBedrooms),
      totalBathrooms: totalBathrooms === "" || totalBathrooms == null ? 0 : Number(totalBathrooms),
      maxGuests: hasDeclaredInventory
        ? Math.max(1, autoMaxGuests)
        : maxGuests === "" || maxGuests == null || Number(maxGuests) <= 0 ? Math.max(1, autoMaxGuests) : Number(maxGuests),
      houseRules: houseRulesObj,

      // Long stay: sent only when the owner can choose it. Incomplete terms are
      // not sent (the server would refuse the whole save); submit checks them.
      ...(canOfferLongStay || isLongStay
        ? isLongStay
          // The choice is saved at once; the terms go with it once complete (submit still needs them).
          ? { rentalMode: "LONG_STAY", longStay: monthlyRatesReady && longStayTermsComplete(listingTerms) ? longStayTermsForServer(listingTerms) : null }
          : { rentalMode: "NIGHTLY" }
        : {}),

      // Backend expects services as JSON: can be array of strings OR object with nearbyFacilities
      // Send as object to preserve full nearbyFacilities data (name, distance, etc.) AND all service properties
      services: (() => {
        const servicesObj: any = {
          ...(savedCommissionOverride !== null ? { commissionPercent: savedCommissionOverride } : {}),
          // Include all service properties so they can be displayed in admin view
          // Only include properties that have been explicitly set (not default/empty values)
          ...(isLongStay || (services.parking && services.parking !== 'no') ? { parking: services.parking || "no" } : {}),
          ...(services.parking === 'paid' && services.parkingPrice ? { parkingPrice: services.parkingPrice } : {}),
          ...(isLongStay && (services.parking === "free" || services.parking === "paid") ? {
            parkingPeriod: "month",
            parkingSpaces: services.parkingSpaces || 1,
            parkingCovered: services.parkingCovered ?? false,
          } : {}),
          ...(services.breakfastIncluded ? { breakfastIncluded: true } : {}),
          ...(services.breakfastAvailable ? { breakfastAvailable: true } : {}),
          ...(services.restaurant ? { restaurant: true } : {}),
          ...(services.bar ? { bar: true } : {}),
          ...(services.pool ? { pool: true } : {}),
          ...(services.sauna ? { sauna: true } : {}),
          ...(services.laundry ? { laundry: true } : {}),
          ...(services.roomService ? { roomService: true } : {}),
          ...(services.privateChef ? { privateChef: true } : {}),
          ...(services.security24 ? { security24: true } : {}),
          ...(services.firstAid ? { firstAid: true } : {}),
          ...(services.fireExtinguisher ? { fireExtinguisher: true } : {}),
          ...(services.onSiteShop ? { onSiteShop: true } : {}),
          ...(services.nearbyMall ? { nearbyMall: true } : {}),
          ...(services.socialHall ? { socialHall: true } : {}),
          ...(services.sportsGames ? { sportsGames: true } : {}),
          ...(services.gym ? { gym: true } : {}),
          ...(isLongStay && services.playground ? { playground: true } : {}),
          ...(isLongStay && services.cleaningService ? { cleaningService: true } : {}),
          ...(acceptGroupBooking ? { acceptGroupBookings: true } : {}),
          ...(freeCancellation ? { freeCancellation: true } : {}),
        // Service tags array for filtering/searching
        tags: Array.from(
          new Set<string>([
            ...servicesToArray(services),
            ...nearbyFacilitiesToServiceTags(nearbyFacilities),
            ...(freeCancellation ? ["Free cancellation"] : []),
            ...(acceptGroupBooking ? ["Group stay"] : []),
            ...paymentModes.map((m) => `Payment: ${m}`),
          ])
        ),
        };
        
        // Full nearbyFacilities array with all details (name, distance, type, etc.)
        if (nearbyFacilities.length > 0) {
          servicesObj.nearbyFacilities = nearbyFacilities;
        }

        // What each floor holds besides rooms (reception, restaurant, offices...)
        const cleanedFloorUses = buildingType === "multi_storey" ? cleanFloorUses(floorUses, Number(totalFloors)) : {};
        if (Object.keys(cleanedFloorUses).length > 0) {
          servicesObj.floorUses = cleanedFloorUses;
        }
        
        return servicesObj;
      })(),

      basePrice: inferBasePrice(definedRooms),
      currency: "TZS",
    };
  };

  function nearbyFacilitiesToServiceTags(list: NearbyFacility[]): string[] {
    const map: Record<string, string> = {
      Hospital: "Near hospital",
      Pharmacy: "Near pharmacy",
      Polyclinic: "Near polyclinic",
      Clinic: "Near clinic",
      "Police station": "Near police station",
      Airport: "Near airport",
      "Bus station": "Near bus station",
      "Train station": "Near train station",
      "Petrol station": "Near petrol station",
      "Shopping mall": "Near shopping mall",
      "Main road": "Near main road",
    };
    const tags = new Set<string>();
    for (const f of list || []) {
      const t = map[String((f as any)?.type || "")];
      if (t) tags.add(t);
    }
    return Array.from(tags);
  }

  function servicesToArray(s: ServicesState): string[] {
    const out: string[] = [];
    if (s.parking === "free") out.push("Free parking");
    if (s.parking === "paid") out.push(`Paid parking (${numOrEmpty(s.parkingPrice)} TZS)`);
    if (s.breakfastIncluded) out.push("Breakfast included");
    if (s.breakfastAvailable) out.push("Breakfast available");
    if (s.restaurant) out.push("Restaurant");
    if (s.bar) out.push("Bar");
    if (s.pool) out.push("Pool");
    if (s.sauna) out.push("Sauna");
    if (s.laundry) out.push("Laundry");
    if (s.roomService) out.push("Room service");
    if (s.privateChef) out.push("Private chef");
    if (s.security24) out.push("24h security");
    if (s.firstAid) out.push("First aid");
    if (s.fireExtinguisher) out.push("Fire extinguisher");
    if (s.onSiteShop) out.push("On-site shop");
    if (s.nearbyMall) out.push("Nearby mall");
    if (s.socialHall) out.push("Social hall");
    if (s.sportsGames) out.push("Sports & games");
    if (s.gym) out.push("Gym");
    if (isLongStay && s.playground) out.push("Children's play area");
    if (isLongStay && s.cleaningService) out.push("Cleaning service");
    if (numOrEmpty(s.distanceHospital)) {
      out.push("Near hospital");
      out.push(`Hospital distance ${numOrEmpty(s.distanceHospital)} km`);
    }
    return out.filter(Boolean);
  }

  const completeEnough =
    title.trim().length >= 3 &&
    !!regionId &&
    !!district &&
    typeof latitude === 'number' &&
    typeof longitude === 'number' &&
    photos.length >= 3 &&
    !photosWithoutRoom &&
    !furnishingMissing &&
    !roomStepError &&
    // if this is a Hotel, ensure a star rating was chosen
    (!isHotel || (typeof hotelStar === "string" && hotelStar !== ""));

  async function ensureEventProperty(): Promise<number> {
    if (propertyId) return propertyId;
    const id = await adapter.save(null, payload());
    if (!id) throw new Error("Could not save the property draft. Please try again.");
    setPropertyId(id);
    return id;
  }

  function submitForReview() {
    if (!completeEnough) {
      const items: Array<MissingItem | null> = [
        title.trim().length < 3 ? { label: "Property name", step: STEP.basics } : null,
        !regionId || !district ? { label: "Region and district", step: STEP.basics } : null,
        typeof latitude !== "number" || typeof longitude !== "number" ? { label: "Exact pin on the map", step: STEP.basics } : null,
        isHotel && !hotelStar ? { label: "Hotel star rating", step: STEP.basics } : null,
        furnishingMissing ? { label: "Furnishing", step: STEP.setup } : null,
        !furnishingMissing && roomStepError ? { label: roomStepError, step: STEP.rooms } : null,
        photos.length < 3 ? { label: `Photos: ${photos.length} of 3 added`, step: STEP.photos } : null,
        photosWithoutRoom ? { label: photosWithoutRoomText(photosWithoutRoom), step: STEP.photos } : null,
      ];
      setSubmitIssue({ kind: "missing", items: items.filter((item): item is MissingItem => item !== null) });
      return;
    }
    // Drafts often sit for a while; catch a passed date before sending anything.
    if (isLongStay && longStayTerms.availableFrom && longStayTerms.availableFrom < todayEat()) {
      setSubmitIssue({ kind: "date", date: longStayTerms.availableFrom, late: false });
      return;
    }
    // The owner-placed pin is authoritative — a region mismatch no longer blocks
    // submission (Mapbox's TZ admin data is unreliable). The inline banner still
    // surfaces the warning during editing, but it's advisory only.
    setShowSubmitConfirm(true);
  }

  async function executeSubmit() {
    if (sendingRef.current) return;
    sendingRef.current = true;
    setSending(true);
    let leaving = false;
    try {
      let id: number | null = await adapter.save(propertyId, payload());
      if (id && !propertyId) setPropertyId(id);
      if (!id && adapter.mode === "owner") {
        const fetchedId = await refetchLatestId();
        if (fetchedId) { id = fetchedId; setPropertyId(fetchedId); }
      }
      if (!id || !Number.isFinite(id)) {
        setSubmitIssue({ kind: "retry", title: "NoLSAF could not save this", text: "Your work is still here. Try again in a moment." });
        return;
      }
      let eventNote = "";
      if (includeEventStep) {
        const message = await eventListingRef.current?.submit();
        setEventSubmissionNote(eventNote = message ?? "Accommodation submitted. You can finish event hire from the property's event hire page.");
      }
      await adapter.submit(id);
      clearDraft();
      if (adapter.mode === "owner") {
        rememberSentListing({ id, note: eventNote });
        leaving = true;
        window.location.assign(adapter.doneHref());
        return;
      }
      setShowSubmissionSuccess(true);
    } catch (e:any) {
      const data = e?.response?.data;
      const url = e?.config?.url || "unknown";
      const method = e?.config?.method?.toUpperCase() || "unknown";
      const status = e?.response?.status;
      // Structured location-mismatch from /submit → show an actionable card
      // (which field is off + a jump to the location step) instead of an alert.
      if (status === 400 && data && (Array.isArray(data.mismatches) || data.detectedLocation)) {
        setSubmitMismatch({
          message: typeof data.error === "string" ? data.error : "The property pin does not match the selected address fields.",
          mismatches: Array.isArray(data.mismatches) ? data.mismatches : [],
          detected: data.detectedLocation ?? null,
        });
        return;
      }
      console.warn(`[listing submit] ${status || "network error"} ${method} ${url}`, data);
      setSubmitIssue(issueFrom({ status, data, availableFrom: longStayTerms.availableFrom }));
    } finally {
      // While the page is leaving, the button keeps saying so.
      if (!leaving) {
        sendingRef.current = false;
        setSending(false);
        setShowSubmitConfirm(false);
      }
    }
  }

  useEffect(() => {
    if (!resubmit) return;
    setResubmit(false);
    void executeSubmit();
    // Runs once per request, on the render that already holds the fixed date.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resubmit]);

  async function refetchLatestId(): Promise<number | undefined> {
    const r = await api.get("/api/owner/properties/mine", { params: { status: "DRAFT", pageSize: 1 } });
    const items = (r.data as any)?.items;
    return Array.isArray(items) ? items[0]?.id : undefined;
  }

  /* UI below */

  const restoreLocalDraft = (fromDraft?: any) => {
    const draft = fromDraft ?? localDraft;
    if (!draft) return;
    // Apply values
    if (draft.title) setTitle(draft.title);
    if (draft.type) {
      setType(draft.type);
      const defaultMode = defaultBookingModeForPropertyType(draft.type);
      setBookingMode(defaultMode);
      setRoomType(defaultMode === "ENTIRE_UNIT" ? draft.type : "Single");
      setRoomsCount(defaultMode === "ENTIRE_UNIT" ? 1 : "");
    }
    if (draft.otherType) setOtherType(draft.otherType);
    if (draft.hotelStar) setHotelStar(draft.hotelStar);
    if (draft.buildingType) setBuildingType(draft.buildingType);
    if (draft.totalFloors !== undefined && draft.totalFloors !== null && draft.totalFloors !== "") {
      const n = typeof draft.totalFloors === "number" ? draft.totalFloors : parseFloat(draft.totalFloors);
      setTotalFloors(Number.isFinite(n) ? n : "");
    }
    if (draft.roomType) setRoomType(draft.roomType);
    if (draft.bookingMode === "ENTIRE_UNIT" || draft.bookingMode === "ROOM" || draft.bookingMode === "UNITS") setBookingMode(draft.bookingMode);
    if (Array.isArray(draft.unitBedrooms) && draft.unitBedrooms.length) setUnitBedrooms(draft.unitBedrooms);
    if (draft.beds) setBeds(draft.beds);
    if (draft.roomMaxGuests !== undefined) setRoomMaxGuests(draft.roomMaxGuests);
    if (draft.roomsCount !== undefined) setRoomsCount(draft.roomsCount);
    if (draft.pricePerNight !== undefined) setPricePerNight(draft.pricePerNight);
    if (draft.unitPricingMode === "FLAT" || draft.unitPricingMode === "EXTRA_GUEST") setUnitPricingMode(draft.unitPricingMode);
    if (draft.unitIncludedGuests !== undefined) setUnitIncludedGuests(draft.unitIncludedGuests);
    if (draft.unitExtraGuestFee !== undefined) setUnitExtraGuestFee(draft.unitExtraGuestFee);
    if (draft.smoking) setSmoking(draft.smoking);
    if (draft.bathPrivate) setBathPrivate(draft.bathPrivate);
    if (Array.isArray(draft.roomFloors)) setRoomFloors(draft.roomFloors);
    if (draft.roomFloorDistribution && typeof draft.roomFloorDistribution === "object") setRoomFloorDistribution(draft.roomFloorDistribution);
    if (draft.regionId) setRegionId(draft.regionId);
    if (draft.district) setDistrict(draft.district);
    if (draft.ward) setWard(draft.ward);
    if (draft.street) setStreet(draft.street);
    if (draft.city) setCity(draft.city);
    if (draft.zip) setZip(draft.zip);
    if (draft.latitude) setLatitude(typeof draft.latitude === "number" ? draft.latitude : parseFloat(draft.latitude) || "");
    if (draft.longitude) setLongitude(typeof draft.longitude === "number" ? draft.longitude : parseFloat(draft.longitude) || "");
    if (draft.desc) setDesc(draft.desc);
    if (draft.totalBedrooms) setTotalBedrooms(draft.totalBedrooms);
    if (draft.totalBathrooms) setTotalBathrooms(draft.totalBathrooms);
    if (draft.maxGuests) setMaxGuests(draft.maxGuests);
    if (draft.houseRules && typeof draft.houseRules === "object" && draft.houseRules !== null && !Array.isArray(draft.houseRules)) {
      setHouseRules((prev) => {
        const prevObj = typeof prev === "object" && prev !== null ? prev : {
          checkInFrom: "",
          checkInTo: "",
          checkOutFrom: "",
          checkOutTo: "",
          petsAllowed: null,
          petsNote: "",
          smokingNotAllowed: null,
          other: "",
        };
        return { ...prevObj, ...(draft.houseRules as Record<string, any>) };
      });
    }
    if (draft.photos) applyLoadedPropertyPhotos(normalizePhotoUrls(draft.photos));
    if (draft.photoAreas) setPhotoAreas(readPhotoAreas(draft.photoAreas));
    if (draft.definedRooms && Array.isArray(draft.definedRooms)) setSavedRooms(draft.definedRooms);
    if (draft.services) setServices(draft.services);
    if (draft.nearbyFacilities && Array.isArray(draft.nearbyFacilities)) setNearbyFacilities(draft.nearbyFacilities);
    if (draft.floorUses && typeof draft.floorUses === "object") setFloorUses(parseFloorUses({ floorUses: draft.floorUses }));
    if (draft.acceptGroupBooking !== undefined) setAcceptGroupBooking(draft.acceptGroupBooking);
    if (draft.freeCancellation !== undefined) setFreeCancellation(draft.freeCancellation);
    if (draft.paymentModes && Array.isArray(draft.paymentModes)) setPaymentModes(draft.paymentModes);
    // Monthly (long stay) is remembered even before its terms are complete.
    if (draft.rentalMode === "LONG_STAY") {
      setRentalMode("LONG_STAY");
      if (draft.longStayTerms && typeof draft.longStayTerms === "object") setLongStayTerms({ ...EMPTY_LONG_STAY_TERMS, ...draft.longStayTerms });
    }

    if (typeof draft.eventHireIncluded === "boolean") setEventHireIncluded(draft.eventHireIncluded);
    if (draft.eventDraftTerms && typeof draft.eventDraftTerms === "object") setEventDraftTerms(draft.eventDraftTerms);
    if (Number.isInteger(draft.savedPropertyId) && draft.savedPropertyId > 0) setPropertyId(draft.savedPropertyId);
    const restoreStep = (value: unknown) => restoreListingStep(value, draft.flowVersion);
    const savedStep = restoreStep(draft.currentStep);
    const step = draft.rentalMode === "LONG_STAY" && draft.longStayTerms?.furnished == null
      ? Math.min(savedStep, STEP.setup)
      : savedStep;
    const visited = Array.isArray(draft.visitedSteps)
      ? new Set<number>([0, ...(draft.flowVersion !== 2 && step > 0 ? [1] : []), ...draft.visitedSteps.map(restoreStep)])
      : new Set<number>(Array.from({ length: step + 1 }, (_, i) => i));
    setVisitedSteps(visited);
    setShowResumeDraft(false);

    // flip into the last step smoothly; skip validation (draft may already be partially filled)
    setTimeout(() => scrollToStep(step === 6 && !draft.eventHireIncluded ? 7 : step, true), 50);
  };

  const continueServerDraft = useCallback((id: number) => {
    if (typeof window === "undefined") return;
    void ownerPropertyPath(id).then((path) => {
      window.location.href = `/owner/properties/add?id=${path.split("/").pop()}`;
    });
  }, []);

  // Assisted mode edits one listing that already exists on the server, and the
  // server copy only changes on submit. Progress made since lives in this
  // browser, keyed to the listing: put it back when it is newer.
  const restoredAssistedDraftRef = useRef(false);
  useEffect(() => {
    if (adapter.allowResume || restoredAssistedDraftRef.current) return;
    if (!propertyId || loadingProperty || typeof window === "undefined") return;
    restoredAssistedDraftRef.current = true;
    try {
      const saved = localStorage.getItem(DRAFT_STORAGE_KEY);
      if (!saved) return;
      const draft = JSON.parse(saved);
      const draftAt = new Date(draft?.timestamp ?? 0).getTime();
      const serverAt = new Date(loadedUpdatedAtRef.current ?? 0).getTime();
      if (Number.isFinite(draftAt) && draftAt > serverAt) restoreLocalDraft(draft);
    } catch {
      // A broken browser draft is ignored; the server copy stays.
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [propertyId, loadingProperty]);

  const startNewListing = useCallback(() => {
    if (typeof window === "undefined") return;
    localStorage.removeItem(DRAFT_STORAGE_KEY);
    window.location.href = "/owner/properties/add";
  }, []);

  // The long form titles the page the owner is on. The short form labels the
  // stepper pill and the "Next" hint, so the thing they are told is coming is
  // spelled the same as the button they will click. Defined together because
  // these two drifted apart once already ("Rooms" against "Room & bathroom").
  const stepTitles = ["Basic details", "Listing setup", "Room & bathroom", "Services", "Totals & description", "Property photos", "Event hire", "Review & submit"] as const;
  const stepShortTitles = ["Basic details", "Listing setup", "Rooms", "Services", "Totals", "Photos", "Event hire", "Review"] as const;
  // One line of purpose per step. The header used to repeat the step name and
  // the word "Pending" six times and say nothing about the work itself.
  const stepBlurbs = [
    "Name the place and pin exactly where guests will find it.",
    "Choose how you offer the property and what each booking includes.",
    "Set up the rooms, beds and bathrooms guests can book.",
    isLongStay ? "What the tenant gets with the home, and what is nearby." : "Tell guests what you offer on the property and nearby.",
    isLongStay ? "What it holds, how you describe it, and the living rules." : "What it holds, how you describe it, and the house rules.",
    isLongStay ? "Tenants look at the photos first. Show every room." : "Guests look at the photos first. Show every room.",
    "Add optional event details for this accommodation property, with a separate review.",
    "Check everything, then send it to NoLSAF for review.",
  ] as const;

  const servicesCompleted = useMemo(() => {
    const s: any = services || {};
    const anyNearby = (nearbyFacilities?.length ?? 0) > 0;

    // If parking is set to paid, require a valid price to consider the step complete.
    const parkingPaidOk = s.parking !== "paid" || Number(s.parkingPrice) > 0;

    const anyOnProperty =
      s.parking !== "no" ||
      !!s.breakfastIncluded ||
      !!s.breakfastAvailable ||
      !!s.restaurant ||
      !!s.bar ||
      !!s.pool ||
      !!s.sauna ||
      !!s.laundry ||
      !!s.roomService ||
      !!s.privateChef ||
      !!s.security24 ||
      !!s.firstAid ||
      !!s.fireExtinguisher ||
      !!s.onSiteShop ||
      !!s.nearbyMall ||
      !!s.socialHall ||
      !!s.sportsGames ||
      !!s.gym ||
      (isLongStay && (!!s.playground || !!s.cleaningService));

    return (anyNearby || anyOnProperty) && parkingPaidOk;
  }, [services, nearbyFacilities, isLongStay]);

  // Check if Totals step is completed
  const totalsCompleted = useMemo(() => {
    const bathroomsOk = typeof totalBathrooms === "number" && totalBathrooms > 0;
    const guestsOk = typeof maxGuests === "number" && maxGuests > 0;
    // Description is optional but nice to have
    return bathroomsOk && guestsOk;
  }, [totalBathrooms, maxGuests]);

  if (loadingProperty) {
    return (
      <div className="min-h-[400px] flex items-center justify-center px-4" role="status" aria-live="polite">
        <style>{`@keyframes nolsLoadSlide{0%{transform:translateX(-100%)}100%{transform:translateX(250%)}}`}</style>
        <div className="w-full max-w-[260px] text-center">
          <div className="mx-auto mb-5 h-11 w-11 rounded-lg bg-[#02665e]/10 flex items-center justify-center">
            <svg viewBox="0 0 24 24" className="h-5 w-5 text-[#02665e]" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M3 10.5 12 4l9 6.5" />
              <path d="M5.5 9v10.5h13V9" />
              <path d="M10 19.5v-5h4v5" />
            </svg>
          </div>
          <div className="text-[15px] font-semibold text-gray-900">Opening your property</div>
          <div className="relative mt-4 h-[3px] w-full overflow-hidden rounded-full bg-gray-200">
            <span
              className="absolute inset-y-0 left-0 w-2/5 rounded-full bg-[#02665e]"
              style={{ animation: "nolsLoadSlide 1.1s ease-in-out infinite" }}
            />
          </div>
        </div>
      </div>
    );
  }

  if (showResumeDraft) {
    return (
      <ResumeDraftScreen
        localDraft={localDraft}
        serverDrafts={serverDrafts}
        stepTitles={stepTitles}
        onContinueLocal={() => restoreLocalDraft()}
        onContinueServer={continueServerDraft}
        onStartNew={startNewListing}
        onDismiss={() => setShowResumeDraft(false)}
      />
    );
  }

  const currentStepTitle = stepTitles[currentStep] || "Add property";

  const hasHotelStar = !isHotel || (typeof hotelStar === "string" && hotelStar !== "");
  const stepsMeta = [
    { index: 0, title: stepShortTitles[0], completed: title.trim().length >= 3 && !!regionId && !!district && typeof latitude === 'number' && typeof longitude === 'number' && hasHotelStar },
    { index: 1, title: stepShortTitles[1], completed: !isLongStay || (canOfferLongStay && !furnishingMissing) },
    { index: 2, title: stepShortTitles[2], completed: !roomStepError },
    { index: 3, title: stepShortTitles[3], completed: servicesCompleted },
    { index: 4, title: stepShortTitles[4], completed: totalsCompleted },
    { index: 5, title: stepShortTitles[5], completed: photos.length >= 3 && !photosWithoutRoom },
    { index: 6, title: stepShortTitles[6], completed: visitedSteps.has(6) },
    { index: 7, title: stepShortTitles[7], completed: false },
  ].filter((step) => stepOrder.includes(step.index));

  const totalDefinedRooms = definedRooms.reduce((sum, room) => sum + (Number(room?.roomsCount) || 0), 0);
  const totalBedsAcrossRooms = definedRooms.reduce((sum, room) => {
    const counts = room?.beds || {};
    const perRoomBeds = (Number(counts?.twin) || 0) + (Number(counts?.full) || 0) + (Number(counts?.queen) || 0) + (Number(counts?.king) || 0);
    return sum + perRoomBeds * (Number(room?.roomsCount) || 0);
  }, 0);
  const photosNeeded = Math.max(0, 5 - photos.length);


  return (
    <LongStayApiBaseContext.Provider value={longStayApiBase ?? OWNER_LONG_STAY_API}>
    <StepNamesContext.Provider value={{ prev: stepShortTitles[stepOrder[stepOrder.indexOf(currentStep) - 1]], next: stepShortTitles[stepOrder[stepOrder.indexOf(currentStep) + 1]] }}>
    <div id="addPropertyView" className={PAGE_WRAPPER_CLASS}>
      <div aria-live="polite" className="sr-only" role="status">{announcement}</div>
      <div className={PAGE_LAYOUT_CLASS}>
        <div className={PAGE_SHELL_CLASS}>
          <section className={STEPPER_WRAPPER_CLASS}>
            <div className="w-full relative space-y-4" ref={stepperContainerRef} data-progress={progressHeight}>
              <header className="ap-head">
                <div className="ap-head-top">
                  <div className="min-w-0">
                    <h1 className="ap-title">{currentStepTitle}</h1>
                    <p className="ap-sub">{stepBlurbs[currentStep]}</p>
                  </div>
                  {/* What is on the listing so far, and whether it is saved */}
                  <div className="ap-kicker">
                    {autoSaveStatus !== "idle" ? (
                      <span className={`ap-save${autoSaveStatus === "saved" ? " is-saved" : autoSaveStatus === "saving" ? "" : " is-error"}`}>
                        {autoSaveStatus === "saving" ? (<><span className="ap-save-spinner" />Saving</>)
                          : autoSaveStatus === "saved" ? (<><CheckCircle2 className="h-3.5 w-3.5" /> Saved</>)
                          : (<><AlertCircle className="h-3.5 w-3.5" /> Save failed</>)}
                      </span>
                    ) : null}
                    {totalDefinedRooms > 0 ? <span><Home className="h-3.5 w-3.5" aria-hidden /><strong>{totalDefinedRooms}</strong> {totalDefinedRooms === 1 ? "room" : "rooms"}</span> : null}
                    {totalBedsAcrossRooms > 0 ? <span><Bed className="h-3.5 w-3.5" aria-hidden /><strong>{totalBedsAcrossRooms}</strong> {totalBedsAcrossRooms === 1 ? "bed" : "beds"}</span> : null}
                    {photos.length > 0 ? <span><ImageIcon className="h-3.5 w-3.5" aria-hidden /><strong>{photos.length}</strong> {photos.length === 1 ? "photo" : "photos"}</span> : null}
                    <span>{adapter.mode === "assisted" ? "Listing for the owner, step" : "Step"} <strong>{stepOrder.indexOf(currentStep) + 1}</strong> of {stepOrder.length}</span>
                  </div>
                </div>

                {/* One line of stops carries the progress. Names show from tablet
                    up; on a phone the title above already names the step. */}
                <nav className="ap-rail" aria-label={`Step ${stepOrder.indexOf(currentStep) + 1} of ${stepOrder.length}`}>
                  <ol style={{ gridTemplateColumns: `repeat(${stepOrder.length}, minmax(0, 1fr))` }}>
                    {stepsMeta.map((s) => {
                      const isActive = currentStep === s.index;
                      const isVisited = visitedSteps.has(s.index);
                      const isDone = s.completed && isVisited;
                      const state = `${isDone ? " is-done" : isVisited && !isActive ? " is-open" : ""}${isActive ? " is-active" : ""}`;
                      return (
                        <li key={s.index} className={`ap-step${state}`}>
                          <button
                            type="button"
                            disabled={!isVisited && !isActive}
                            onClick={() => scrollToStep(s.index)}
                            className="ap-node"
                            aria-current={isActive ? "step" : undefined}
                            title={isActive || isDone || !isVisited ? s.title : `${s.title}: not finished yet`}
                          >
                            <span className="ap-node-dot">
                              {isDone && !isActive ? <Check className="h-3.5 w-3.5" aria-hidden /> : stepOrder.indexOf(s.index) + 1}
                            </span>
                            <span className="ap-node-name">{s.title}</span>
                          </button>
                        </li>
                      );
                    })}
                  </ol>
                </nav>
              </header>
              <div className="min-w-0">
                <main className="relative">
                  <div className="relative w-full space-y-4">
        {/* BASICS */}
        <BasicsStep
          isVisible={showBasics}
          ref={(el) => {
            sectionRefs.current[0] = el;
          }}
          currentStep={currentStep}
          goToPreviousStep={goToPreviousStep}
          goToNextStep={goToNextStep}
          title={title}
          setTitle={setTitle}
          type={type}
          setType={changePropertyType}
          otherType={otherType}
          setOtherType={setOtherType}
          hotelStar={hotelStar}
          setHotelStar={setHotelStar}
          buildingType={buildingType}
          setBuildingType={setBuildingType}
          totalFloors={totalFloors}
          setTotalFloors={setTotalFloors}
          touchedBasics={touchedBasics}
          setTouchedBasics={setTouchedBasics}
          PROPERTY_TYPES={PROPERTY_TYPES}
          PROPERTY_TYPE_ICONS={PROPERTY_TYPE_ICONS}
          PROPERTY_TYPE_STYLES={PROPERTY_TYPE_STYLES}
          HOTEL_STAR_OPTIONS={HOTEL_STAR_OPTIONS}
          regionId={regionId}
          setRegionId={setRegionId}
          district={district}
          setDistrict={setDistrict}
          ward={ward}
          setWard={setWard}
          street={street}
          setStreet={setStreet}
          city={city}
          setCity={setCity}
          zip={zip}
          setZip={setZip}
          selectedWardPostcode={selectedWardPostcode}
          latitude={latitude}
          setLatitude={setLatitude}
          longitude={longitude}
          setLongitude={setLongitude}
          locationLocked={locationLocked}
          districts={districts}
          wards={wards}
          streets={streets}
          REGIONS={REGIONS}
        />

        <ListingSetupStep
          isVisible={showSetup}
          sectionRef={(el) => { sectionRefs.current[1] = el; }}
          monthly={isLongStay}
          furnishing={longStayTerms.furnished}
          onFurnishingChange={(furnished) => setLongStayTerms(current => ({ ...current, furnished }))}
          furnishingIssues={furnishingIssues}
          setAsideItems={setAsideItems}
          propertyType={type}
          bookingMode={bookingMode}
          savedNames={definedRooms.map(room => room.roomType || "Unnamed")}
          onBookingModeChange={(mode) => {
            setBookingMode(mode);
            // Rooms start on the ground floor; a home must be placed by its owner.
            setRoomFloors([]); setRoomFloorDistribution({});
            setRoomType(mode === "ENTIRE_UNIT" ? (type || "Villa") : mode === "UNITS" ? "" : "Single");
            setRoomsCount(mode === "ROOM" ? "" : 1);
          }}
          onPrev={goToPreviousStep}
          onNext={goToNextStep}
          eventHire={adapter.mode === "owner" || adapter.eventHireApiBase ? includeEventStep : undefined}
          onEventHireChange={setEventHireIncluded}
          rentalModeSlot={canOfferLongStay || isLongStay ? (
            <RentalModeSwitch
              value={rentalMode}
              onChange={changeRentalMode}
              lockedReason={!canOfferLongStay && isLongStay ? (longStayEligibility?.refusal || "Long stays are not available for this listing type.") : null}
            />
          ) : longStayAskHref ? (
            <div className="ap-setup-rental-row">
              <div className="ap-setup-booking-options">
                <NightlyOffering />
                <a href={longStayAskHref} className="ap-setup-request-chip">
                  <CalendarRange className="ap-setup-booking-icon" aria-hidden />
                  <span className="ap-setup-copy"><strong>Monthly rental</strong><small>Opens once NoLSAF switches it on</small></span>
                  <span className="ap-setup-chip-action">Request <ArrowRight aria-hidden /></span>
                </a>
              </div>
            </div>
          ) : null}
        />

        {/* ROOM TYPES */}
        <RoomsStep
          monthly={isLongStay}
          furnishing={longStayTerms.furnished}
          longStaySlot={isLongStay ? (
            <div className="ap-step-ground ap-rent-sheet">
                {selectedRoom && <MonthlyInventory rooms={definedRooms} selected={monthlyIndex} select={setPickedMonthly} change={setMonthlyPrice}
                  layoutActions={bookingMode === "UNITS" ? { edit: editRoom, remove: removeRoom, editingIndex: editingRoomIndex } : undefined} />}
                {(!splitMonthly || selectedRoom) && <LongStayTermsCard value={rentEditorTerms} unitLabel={selectedRoom?.roomType} layouts={selectedRoom ? definedRooms.map(room => room.roomType) : undefined} selected={monthlyIndex} onSelect={setPickedMonthly} occupancy={{ capacity: bedroomCapacity, unitCapacity }} onChange={next => {
                  if (selectedRoom) setMonthlyPrice(monthlyIndex, next.monthlyRent);
                  setLongStayTerms(next);
                }} bookingsOpen={Boolean(longStayEligibility?.bookingsOpen)} onPreviewLease={() => setLeasePreviewOpen(true)} />}
            </div>
          ) : null}
          isVisible={showRooms}
          sectionRef={(el) => {
            sectionRefs.current[2] = el;
          }}
          currentStep={currentStep}
          goToPreviousStep={goToPreviousStep}
          goToNextStep={goToNextStep}
          buildingType={buildingType}
          propertyType={type}
          bookingMode={bookingMode}
          unitBedrooms={unitBedrooms}
          setUnitBedrooms={setUnitBedrooms}
          totalFloors={totalFloors}
          roomType={roomType}
          setRoomType={setRoomType}
          beds={unfurnished ? NO_SUPPLIED_BEDS : beds}
          changeBed={changeBed as any}
          roomMaxGuests={roomMaxGuests}
          setRoomMaxGuests={setRoomMaxGuests}
          roomsCount={roomsCount}
          setRoomsCount={setRoomsCount}
          roomFloors={roomFloors}
          setRoomFloors={setRoomFloors}
          roomFloorDistribution={roomFloorDistribution}
          setRoomFloorDistribution={setRoomFloorDistribution}
          floorUses={floorUses}
          setFloorUses={setFloorUses}
          smoking={smoking}
          setSmoking={setSmoking}
          bathPrivate={bathPrivate}
          setBathPrivate={setBathPrivate}
          bathItems={listedBathItems}
          setBathItems={setBathItems}
          towelColor={towelColor}
          setTowelColor={setTowelColor}
          otherAmenities={listedAmenities}
          setOtherAmenities={setOtherAmenities}
          otherAmenitiesText={otherAmenitiesText}
          setOtherAmenitiesText={setOtherAmenitiesText}
          tenantBrings={tenantBrings}
          setTenantBrings={setTenantBrings}
          roomDescription={roomDescription}
          setRoomDescription={setRoomDescription}
          roomImages={roomImages}
          roomPhotoAreas={roomPhotoAreas}
          setRoomPhotoArea={(src, area) => setRoomPhotoAreas(previous => ({ ...previous, [src]: area }))}
          onPickRoomImages={onPickRoomImages}
          setRoomImages={setRoomImages}
          roomImageSaved={roomImageSaved}
          setRoomImageSaved={setRoomImageSaved}
          roomImageUploading={roomImageUploading}
          setRoomImageUploading={setRoomImageUploading}
          pricePerNight={pricePerNight}
          setPricePerNight={setPricePerNight}
          commissionPercent={savedCommissionOverride ?? systemCommission}
          unitPricingMode={unitPricingMode}
          setUnitPricingMode={setUnitPricingMode}
          unitIncludedGuests={unitIncludedGuests}
          setUnitIncludedGuests={setUnitIncludedGuests}
          unitExtraGuestFee={unitExtraGuestFee}
          setUnitExtraGuestFee={setUnitExtraGuestFee}
          addRoomType={addRoomType}
          editingRoomIndex={editingRoomIndex}
          onEditRoom={editRoom}
          onDuplicateRoom={duplicateRoom}
          onRemoveRoom={removeRoom}
          onCancelRoomEdit={cancelRoomEdit}
          definedRooms={definedRooms}
          numOrEmpty={numOrEmpty}
          toggleStr={toggleStr as any}
          BED_ICONS={BED_ICONS as any}
        />

        {/* SERVICES */}
        <ServicesStep
          isVisible={showServices}
          sectionRef={(el) => {
            sectionRefs.current[3] = el;
          }}
          currentStep={currentStep}
          goToPreviousStep={goToPreviousStep}
          goToNextStep={goToNextStep}
          services={services as any}
          monthly={isLongStay}
          propertyType={type}
          propertyLatitude={latitude}
          propertyLongitude={longitude}
          setServices={setServices as any}
          numOrEmpty={numOrEmpty}
          nearbyFacilities={nearbyFacilities as any}
          setNearbyFacilities={setNearbyFacilities as any}
        />

        {/* totals + description */}
        <TotalsStep
          isVisible={showTotals}
          sectionRef={(el) => {
            sectionRefs.current[4] = el;
          }}
          totalBedrooms={totalBedrooms}
          totalBathrooms={totalBathrooms}
          setTotalBathrooms={setTotalBathrooms}
          maxGuests={maxGuests}
          setMaxGuests={setMaxGuests}
          declaredInventoryGuests={hasDeclaredInventory ? autoMaxGuests : null}
          privateBathrooms={definedRooms.reduce((sum, room) => sum + (room.bathPrivate === "yes" ? Number(room.roomsCount) || 0 : 0), 0)}
          area={[ward, district].map((name) => name.trim().toLowerCase().replace(/(^|[\s-])\p{L}/gu, (c) => c.toUpperCase())).filter(Boolean).join(", ")}
          nearby={nearbyFacilities.map((place) => place.name).filter(Boolean)}
          desc={desc}
          setDesc={setDesc}
          acceptGroupBooking={acceptGroupBooking}
          setAcceptGroupBooking={setAcceptGroupBooking}
          houseRules={houseRules as any}
          setHouseRules={setHouseRules as any}
          monthly={isLongStay}
          onPreviewLease={() => setLeasePreviewOpen(true)}
          goToPreviousStep={goToPreviousStep}
          goToNextStep={goToNextStep}
          currentStep={currentStep}
        />

        {/* PROPERTY PHOTOS */}
        <PhotosStep
          isVisible={showPhotos}
          sectionRef={(el) => { sectionRefs.current[5] = el; }}
          photos={photos}
          photosUploading={photosUploading}
          pickPropertyPhotos={onPickPropertyPhotos}
          photoAreas={photoAreas}
          setPhotoArea={setPhotoArea}
          monthly={isLongStay}
          askRooms={askRooms}
          setPhotos={setPhotos}
          setPhotosUploading={setPhotosUploading}
          goToPreviousStep={goToPreviousStep}
          goToNextStep={goToNextStep}
          currentStep={currentStep}
        />

        {includeEventStep ? <AddPropertySection as="section" sectionRef={(el) => { sectionRefs.current[6] = el; }} isVisible={currentStep === 6} className="add-property-step-surface">
          <EventHireListingStep ref={eventListingRef} active={currentStep === 6} propertyId={propertyId} apiBase={adapter.eventHireApiBase} audience={adapter.mode} ensureProperty={ensureEventProperty} draftTerms={eventDraftTerms} onDraftChange={setEventDraftTerms} onSummary={setEventSummary} />
          <StepFooter onPrev={goToPreviousStep} onNext={goToNextStep} nextLabel="Continue to review" />
        </AddPropertySection> : null}

        {showReview && includeEventStep ? <div className="ap-setup"><h2 className="m-0 text-base font-semibold">Event hire · Separate review</h2><p className="ap-setup-note">{eventSummary}</p><p className="ap-setup-note">Accommodation can be approved while event hire needs changes. Event hire cannot become available before its accommodation property is approved.</p></div> : null}

        {/* REVIEW */}
        <ReviewStep
          isVisible={showReview}
          sectionRef={(el) => {
            sectionRefs.current[7] = el;
          }}
          goToPreviousStep={goToPreviousStep}
          submitForReview={submitForReview}
          submitDisabled={!completeEnough}
          stepsMeta={stepsMeta}
          completeEnough={completeEnough}
          onStepClick={(stepIndex) => {
            scrollToStep(stepIndex, true);
          }}
          reviewData={{
            title: title || "",
            type: type || "",
            location: {
              district: district || undefined,
              regionName: regionName || undefined,
              street: street || undefined,
              city: city || undefined,
            },
            rooms: definedRooms.map((r) => ({
              roomType: r.roomType,
              bookingMode: r.bookingMode,
              unitStyle: r.unitStyle,
              bedrooms: r.bedrooms,
              roomImages: r.roomImages,
              maxGuestsPerUnit: r.maxGuestsPerUnit,
              includedGuests: r.includedGuests,
              extraGuestFee: r.extraGuestFee,
              roomsCount: r.roomsCount,
              pricePerNight: r.pricePerNight,
              floors: r.floors,
              floorDistribution: r.floorDistribution || undefined,
            })),
            buildingType: buildingType || "",
            totalFloors: totalFloors || "",
            floorUses: buildingType === "multi_storey" ? cleanFloorUses(floorUses, Number(totalFloors)) : {},
            currency: "TZS",
            photos,
            description: desc,
            bedrooms: totalBedrooms,
            bathrooms: totalBathrooms,
            maxGuests: hasDeclaredInventory ? autoMaxGuests : maxGuests,
            longStay: isLongStay ? {
              terms: selectedTerms,
              unitLabel: selectedRoom?.roomType,
              // The listing card carries the lowest rent, like the public site does
              cardRent: Number(listingTerms.monthlyRent) || 0,
              severalRents: splitMonthly && new Set(definedRooms.map((r) => r.monthlyRent)).size > 1,
              inventory: splitMonthly ? <MonthlyInventory rooms={definedRooms} selected={monthlyIndex} select={setPickedMonthly} /> : undefined,
              parking: (() => {
                const sv: any = services || {};
                if (!sv.parking || sv.parking === "no") return "No parking";
                const spaces = Number(sv.parkingSpaces) || 1;
                const kind = `${sv.parkingCovered ? "Covered" : "Open"}, ${spaces} car${spaces === 1 ? "" : "s"}`;
                return sv.parking === "free" ? `${kind}, in the rent` : `${kind}, ${Number(sv.parkingPrice) ? `TZS ${Number(sv.parkingPrice).toLocaleString("en-US")} a month` : "extra each month"}`;
              })(),
              rules: livingRuleLines(leaseRulesPayload(houseRules)),
              onPreviewLease: () => setLeasePreviewOpen(true),
              onEditTerms: () => scrollToStep(2, true),
            } : null,
          }}
        />
                  </div>
                </main>
              </div>
            </div>
          </section>

        </div>
      </div>

      {/* The full lease, readable from the terms card, the living rules and the review (long stay only). */}
      {isLongStay ? <LeasePreviewDialog open={leasePreviewOpen} onClose={() => setLeasePreviewOpen(false)} terms={longStayTermsForServer(selectedTerms)} roomLet={selectedRoom?.roomType} supplied={suppliedItemsOf(selectedRoom ?? definedRooms[0])} brings={longStayTerms.furnished === "SEMI" ? tenantBringsOf(selectedRoom ?? definedRooms[0]) : undefined} houseRules={leaseRulesPayload(houseRules)} homeTitle={title} /> : null}

      {/* Submission Success Modal */}
      {showSubmissionSuccess && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-6 bg-black/60 backdrop-blur-sm animate-in fade-in duration-200"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setShowSubmissionSuccess(false);
              setTimeout(() => {
                window.location.href = adapter.doneHref();
              }, 300);
            }
          }}
        >
          <div className="bg-white rounded-lg shadow-2xl max-w-sm w-full overflow-hidden animate-in zoom-in-95 slide-in-from-bottom-4 duration-300">
            {/* Header */}
            <div className="px-5 pt-5 pb-4 text-center">
              <div className="flex items-center justify-center w-12 h-12 mx-auto mb-3 rounded-md bg-[#e3f3ed]">
                <CheckCircle2 className="w-6 h-6 text-[#02665e]" />
              </div>
              <h2 className="text-base font-bold text-[#063f3a]">{adapter.successTitle}</h2>
            </div>

            {/* Review Timeline */}
            <div className="mx-5 rounded-lg bg-[#f7fbf9] border border-solid border-[#c9d9d3] p-3 mb-2">
              <div className="flex items-start gap-2.5">
                <Clock className="w-4 h-4 text-[#566b65] flex-shrink-0 mt-0.5" />
                <div className="flex-1">
                  <p className="text-xs font-bold text-[#063f3a] mb-0.5">Review Timeline</p>
                  <p className="text-[11px] text-[#304d46] leading-relaxed">
                    {adapter.successTimeline}
                  </p>
                </div>
              </div>
            </div>

            {/* What Happens Next */}
            <div className="mx-5 rounded-lg bg-[#f7fbf9] border border-solid border-[#c9d9d3] p-3 mb-2">
              <div className="flex items-start gap-2.5">
                <Bell className="w-4 h-4 text-[#566b65] flex-shrink-0 mt-0.5" />
                <div className="flex-1">
                  <p className="text-xs font-bold text-[#063f3a] mb-1">What Happens Next?</p>
                  <ul className="text-[11px] text-[#304d46] space-y-0.5 list-disc list-inside">
                    {(adapter.successSteps ?? []).map((step) => <li key={step}>{step}</li>)}
                  </ul>
                </div>
              </div>
            </div>

            {/* Status note */}
            <div className="mx-5 rounded-lg bg-[#f7fbf9] border border-solid border-[#c9d9d3] p-2.5 mb-4">
              <p className="text-[10px] text-[#566b65] text-center">
                {eventSubmissionNote ? <span className="mb-3 block">{eventSubmissionNote}</span> : null}
                {adapter.doneNote}
              </p>
            </div>

            {/* Action Button */}
            <div className="px-5 pb-5">
              <button
                onClick={() => {
                  setShowSubmissionSuccess(false);
                  setTimeout(() => {
                    window.location.href = adapter.doneHref();
                  }, 300);
                }}
                className="border-0 w-full h-10 rounded-lg bg-[#02665e] text-sm font-bold text-white shadow-sm hover:bg-[#03786f] transition"
              >
                {adapter.doneLabel}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Region Mismatch Modal ── */}
      {showMismatchModal && (
        <div
          className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-50 p-6 animate-in fade-in duration-200"
          onClick={() => setShowMismatchModal(false)}
        >
          <div
            className="bg-white rounded-lg shadow-2xl max-w-sm w-full p-5 animate-in zoom-in-95 slide-in-from-bottom-4 duration-300"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-label="Location mismatch"
          >
            {/* Header */}
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-2.5">
                <div className="h-8 w-8 rounded-lg bg-[#e3f3ed] flex items-center justify-center">
                  <MapPin className="h-4 w-4 text-[#02665e]" />
                </div>
                <h3 className="text-sm font-bold text-[#063f3a]">Location Mismatch</h3>
              </div>
              <button
                type="button"
                onClick={() => setShowMismatchModal(false)}
                className="p-1 rounded-lg text-[#566b65] hover:text-[#063f3a] hover:bg-[#eef6f3] transition"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Mismatch details */}
            <div className="rounded-lg bg-[#f7fbf9] border border-solid border-[#c9d9d3] p-3 mb-3">
              <div className="flex items-start gap-2">
                <AlertCircle className="w-3.5 h-3.5 text-[#b4622a] mt-0.5 flex-shrink-0" />
                <p className="text-xs text-[#304d46] leading-relaxed">{pinRegionMismatch}</p>
              </div>
            </div>

            {/* Manual coordinate entry */}
            <div className="rounded-lg bg-[#f7fbf9] border border-solid border-[#c9d9d3] p-3 mb-3">
              <h4 className="text-[11px] font-bold text-[#063f3a] mb-2 flex items-center gap-1.5">
                <Crosshair className="w-3 h-3 text-[#566b65]" />
                Enter Coordinates Manually
              </h4>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[10px] font-semibold text-[#566b65] mb-1">Lat</label>
                  <input
                    type="number"
                    step="any"
                    value={manualLat}
                    onChange={(e) => { setManualLat(e.target.value); setManualPinError(false); }}
                    className="w-full h-8 rounded-lg border border-solid border-[#9ab7ac] bg-white px-2.5 text-xs text-[#063f3a] placeholder-[#7d928b] focus:outline-none focus:ring-1 focus:ring-[#02665e] focus:border-[#02665e]"
                    placeholder="-6.7924"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-semibold text-[#566b65] mb-1">Lng</label>
                  <input
                    type="number"
                    step="any"
                    value={manualLng}
                    onChange={(e) => { setManualLng(e.target.value); setManualPinError(false); }}
                    className="w-full h-8 rounded-lg border border-solid border-[#9ab7ac] bg-white px-2.5 text-xs text-[#063f3a] placeholder-[#7d928b] focus:outline-none focus:ring-1 focus:ring-[#02665e] focus:border-[#02665e]"
                    placeholder="39.2083"
                  />
                </div>
              </div>
              {manualPinError ? <p role="alert" className="m-0 mt-2 text-xs font-medium text-[#8a4526]">Use a Lat from -90 to 90 and a Lng from -180 to 180.</p> : null}
            </div>

            {/* Actions */}
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => {
                  setShowMismatchModal(false);
                  scrollToStep(0);
                }}
                className="flex-1 h-9 rounded-lg border border-solid border-[#9ab7ac] bg-white text-xs font-semibold text-[#063f3a] hover:bg-[#eef6f3] transition"
              >
                Move Pin on Map
              </button>
              <button
                type="button"
                onClick={() => {
                  const lat = parseFloat(manualLat);
                  const lng = parseFloat(manualLng);
                  if (!isNaN(lat) && !isNaN(lng) && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180) {
                    setLatitude(lat);
                    setLongitude(lng);
                    setPinRegionMismatch(null);
                    setShowMismatchModal(false);
                  } else {
                    setManualPinError(true);
                  }
                }}
                className="flex-1 h-9 rounded-lg bg-[#02665e] text-xs font-semibold text-white hover:bg-[#03786f] transition shadow-sm"
              >
                Apply Coordinates
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Custom submission confirmation modal */}
      {(showSubmitConfirm || sending) && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-6">
          <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={() => { if (!sending) setShowSubmitConfirm(false); }} />
          <div
            className="relative w-full max-w-sm rounded-lg bg-white shadow-2xl overflow-hidden animate-in zoom-in-95 slide-in-from-bottom-4 duration-300"
          >
            {/* Header */}
            <div className="px-5 pt-5 pb-4">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#e3f3ed] mb-3">
                <CheckCircle2 className="h-4 w-4 text-[#02665e]" />
              </div>
              <h2 className="text-sm font-bold text-[#063f3a] leading-tight">Submit for review?</h2>
              <p className="mt-1 text-xs text-[#566b65]">You won&apos;t be able to edit while it&apos;s pending approval.</p>
            </div>
            {/* Body */}
            <div className="mx-5 rounded-lg bg-[#f7fbf9] border border-solid border-[#c9d9d3] p-3 mb-4 space-y-2">
              <div className="flex items-start gap-2">
                <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#02665e]" />
                <span className="text-xs text-[#304d46]">Our team will verify your property details</span>
              </div>
              <div className="flex items-start gap-2">
                <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#02665e]" />
                <span className="text-xs text-[#304d46]">You&apos;ll be notified by email once approved</span>
              </div>
            </div>
            {/* Actions */}
            <div className="flex gap-2 px-5 pb-5">
              <button
                type="button"
                onClick={() => setShowSubmitConfirm(false)}
                disabled={sending}
                className="disabled:opacity-50 flex-1 h-9 rounded-lg border border-solid border-[#9ab7ac] bg-white text-xs font-semibold text-[#063f3a] hover:bg-[#eef6f3] transition"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={executeSubmit}
                disabled={sending}
                aria-live="polite"
                className="disabled:opacity-70 border-0 flex-1 h-9 rounded-lg bg-[#02665e] text-xs font-bold text-white shadow-sm hover:bg-[#03786f] transition"
              >
                {sending ? "Sending..." : "Yes, submit"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Submit Location Mismatch Modal ── */}
      {submitMismatch && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-6 bg-black/60 backdrop-blur-sm animate-in fade-in duration-200"
          onClick={(e) => { if (e.target === e.currentTarget) setSubmitMismatch(null); }}
        >
          <div
            className="relative w-full max-w-md rounded-lg bg-white shadow-2xl overflow-hidden animate-in zoom-in-95 slide-in-from-bottom-4 duration-300"
            role="dialog"
            aria-modal="true"
            aria-label="Location mismatch"
          >
            {/* Header */}
            <div className="flex items-center justify-between px-5 pt-5 pb-3">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#e3f3ed]">
                  <MapPin className="h-4 w-4 text-[#02665e]" />
                </div>
                <h2 className="text-sm font-bold text-[#063f3a]">Location needs a quick fix</h2>
              </div>
              <button
                type="button"
                onClick={() => setSubmitMismatch(null)}
                className="p-1 rounded-lg text-[#566b65] hover:text-[#063f3a] hover:bg-[#eef6f3] transition"
                aria-label="Close"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="px-5 pb-5 space-y-3">
              <p className="text-xs leading-relaxed text-[#304d46]">
                The map pin doesn&rsquo;t line up with the address you selected. Fix either the pin or the address fields, then submit again.
              </p>

              {/* Which fields are off */}
              {submitMismatch.mismatches.length > 0 ? (
                <div className="rounded-lg bg-[#f7fbf9] border border-solid border-[#c9d9d3] p-3 space-y-2">
                  {submitMismatch.mismatches.map((m, i) => (
                    <div key={i} className="flex items-start gap-2">
                      <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#b4622a]" />
                      <span className="text-[11px] leading-relaxed text-[#304d46]">{m}</span>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="rounded-lg bg-[#f7fbf9] border border-solid border-[#c9d9d3] p-3">
                  <div className="flex items-start gap-2">
                    <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#b4622a]" />
                    <span className="text-[11px] leading-relaxed text-[#304d46]">{submitMismatch.message}</span>
                  </div>
                </div>
              )}

              {/* Reassurance: nothing is lost */}
              <div className="flex items-start gap-2 rounded-lg bg-[#f7fbf9] border border-solid border-[#c9d9d3] p-2.5">
                <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#02665e]" />
                <span className="text-[11px] leading-relaxed text-[#566b65]">
                  Everything you&rsquo;ve entered stays saved. You&rsquo;ll come straight back here to submit.
                </span>
              </div>

              {/* Actions */}
              <div className="flex gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setSubmitMismatch(null)}
                  className="flex-1 h-9 rounded-lg border border-solid border-[#9ab7ac] bg-white text-xs font-semibold text-[#063f3a] hover:bg-[#eef6f3] transition"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => { setSubmitMismatch(null); scrollToStep(0, true); }}
                  className="border-0 flex-1 h-9 rounded-lg bg-[#02665e] text-xs font-bold text-white shadow-sm hover:bg-[#03786f] transition"
                >
                  Edit location
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      <Popup open={roomAsk !== null} onClose={() => setRoomAsk(null)} title={roomAsk?.title ?? ""} note={roomAsk?.note}
        foot={<>
          <button type="button" className="ap-btn" onClick={() => setRoomAsk(null)}>{roomAsk?.stay}</button>
          <button type="button" className={`ap-btn ${roomAsk?.danger ? "is-danger" : "is-primary"}`} onClick={() => { roomAsk?.act(); setRoomAsk(null); }}>{roomAsk?.go}</button>
        </>} />

      {/* ── Submit refused (anything other than a location mismatch) ── */}
      {submitIssue ? (
        <SubmitIssueDialog
          issue={submitIssue}
          onClose={() => setSubmitIssue(null)}
          onStep={(step) => { setSubmitIssue(null); scrollToStep(step, true); if (step === STEP.photos) setAskRooms((n) => n + 1); }}
          onRetry={() => { setSubmitIssue(null); setResubmit(true); }}
          onDate={(day) => { setSubmitIssue(null); setLongStayTerms((terms) => ({ ...terms, availableFrom: day })); setResubmit(true); }}
          requestHref={adapter.longStayRequestHref}
          leaveHref={adapter.mode === "assisted" ? adapter.doneHref() : undefined}
        />
      ) : null}
    </div>
    </StepNamesContext.Provider>
    </LongStayApiBaseContext.Provider>
  );
}



/** Facilities mini-components */
