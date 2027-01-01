"use client";

import { useState, useEffect, useRef, useCallback, useMemo } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Image from "next/image";
import { readAgencyRef } from "@/lib/agencyRef";
import { readOwnEventVisit, readSalesPortfolioToken } from "@/lib/salesPortfolioToken";
import { discountedNightlyNet, roomDiscountPercent } from "@/lib/roomDiscount";
import { AlertCircle, BedDouble, Bike, Bus, Calendar, Car, CarFront, CarTaxiFront, Check, CheckCircle2, CircleAlert, Info, MapPin, Navigation, Plane, ShieldCheck, Ship, TrainFront, Users } from "lucide-react";
import TicketLoader from "@/components/booking/TicketLoader";
import AccountStep from "@/components/booking/AccountStep";
import { noteAct } from "@/lib/visitSteps";
import Bill, { type BillLine } from "@/components/booking/pay/Bill";
import PayButton from "@/components/booking/pay/PayButton";
import PayTicket, { PayPage } from "@/components/booking/pay/PayTicket";
import { BANK_PROVIDERS, CARDS, PAYMENT_METHODS } from "@/components/booking/pay/methods";
import pay from "@/components/booking/pay/pay.module.css";
import PageProblem from "@/components/ui/PageProblem";
import { fetchAccountSession } from "@/lib/accountSession";
import { bookingReturnPath, keepBookingDetails, readBookingDetails, type RideDetails, stayInAddress } from "@/lib/bookingDetails";
import { eventMoney } from "@/lib/eventStays";
import EventRunners from "./EventRunners";
import GuestFields from "./GuestFields";
import StayStrip from "./StayStrip";
import { titleCase } from "./names";
import css from "./confirm.module.css";
import { cameForEvent, type EventOffer, keepRunners, missingFor, NOBODY, readRunners, type Runner } from "@/lib/eventEntry";
import ElectricityAgreement from "@/components/booking/ElectricityAgreement";
import { guestPaysElectricity, readElectricityRule } from "@/lib/electricityRule";
import DatePicker from "../../../../components/ui/DatePicker";
import LocationPickerModal from "../../../../components/ui/LocationPickerModal";
import { TANZANIA_LOCATIONS } from "../../../../lib/tanzania-locations";
import { 
  getPropertyCommission, 
  calculatePriceWithCommission 
} from "../../../../lib/priceUtils";
import {
  calculateTransportFare,
  type Location,
  type TransportVehicleType,
  getVehicleTypeLabel,
} from "../../../../lib/transportFareCalculator";
import { useCurrency } from "@/contexts/CurrencyContext";
import { convertFromTzs, formatMoney } from "@/lib/money";

// Tanzania locations are imported from lib/tanzania-locations.ts

/** Every way to pay on the next page. */
const PAY_LOGOS = [...PAYMENT_METHODS.map((m) => ({ name: m.name, src: m.icon })), ...BANK_PROVIDERS.map((b) => ({ name: b.name, src: b.logo })), ...CARDS.map((c) => ({ name: c.name, src: c.logo }))];

/** Longest ride we price at checkout; anything further is treated as a wrong pickup or property pin. */
const MAX_RIDE_KM = 150;

/** Mapbox ids look like "poi.123", "address.9", "place.77". Whole cities, regions and countries are too vague for a pickup. */
function isVagueGeocodeId(id: unknown): boolean {
  const kind = String(id ?? "").split(".")[0];
  return kind === "place" || kind === "region" || kind === "country" || kind === "district" || kind === "postcode";
}

/** 95 min -> "1 h 35 min" */
function formatDuration(minutes: number): string {
  const m = Math.max(0, Math.round(minutes));
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  const rest = m % 60;
  return rest ? `${h} h ${rest} min` : `${h} h`;
}

/** Owners often type names in capitals; show "RRL HOTEL" as "Rrl Hotel" only when the whole value is uppercase. */
function softTitleCase(value: unknown): string {
  const s = String(value ?? "").trim();
  if (!s || s !== s.toUpperCase()) return s;
  return s
    .split(/\s+/)
    .map((w) => (w.length <= 3 ? w : w.charAt(0) + w.slice(1).toLowerCase().replace(/-(\w)/g, (_m, c: string) => ` ${c.toUpperCase()}`)))
    .join(" ");
}

type Property = {
  id: number;
  slug: string;
  title: string;
  type: string;
  regionName: string | null;
  district: string | null;
  city: string | null;
  primaryImage: string | null;
  basePrice: number | null;
  currency: string | null;
  maxGuests: number | null;
  totalBedrooms: number | null;
  totalBathrooms: number | null;
  latitude: number | null;
  longitude: number | null;
  roomsSpec?: any; // Room specifications array
  services?: any; // Can include commissionPercent override
};

type BookingData = {
  propertyId: number;
  checkIn: string;
  checkOut: string | null;
  adults: number;
  children: number;
  pets: number;
  rooms: number;
};

export default function BookingConfirmPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  // Currency display — presentation only. The actual charge is always in TZS.
  const { currency: displayCurrency, rates: fxRates } = useCurrency();
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // A sponsored event this place hosts on these nights: entries can be bought with the stay.
  const [eventOffer, setEventOffer] = useState<EventOffer | null>(null);
  const [runners, setRunners] = useState<Runner[]>([]);
  const [runnersChecked, setRunnersChecked] = useState(false);
  const [property, setProperty] = useState<Property | null>(null);
  // Nightly stays where the guest pays for electricity must be ticked before paying.
  const [electricityAccepted, setElectricityAccepted] = useState(false);
  const electricityRule = useMemo(() => {
    const parse = (v: any) => { if (typeof v !== "string") return v; try { return JSON.parse(v); } catch { return null; } };
    const services = parse((property as any)?.services);
    const rules = parse(services?.houseRules);
    return readElectricityRule(rules?.electricity);
  }, [property]);
  const [bookingData, setBookingData] = useState<BookingData | null>(null);
  const [systemCommission, setSystemCommission] = useState<number>(0);

  const availabilityAbortRef = useRef<AbortController | null>(null);
  const availabilityDebounceRef = useRef<NodeJS.Timeout | null>(null);
  const [availabilityState, setAvailabilityState] = useState<{
    status: "idle" | "checking" | "available" | "unavailable";
    message?: string;
  }>({ status: "idle" });
  
  // Guest information form
  const [guestName, setGuestName] = useState("");
  const [guestPhone, setGuestPhone] = useState("");
  const [guestEmail, setGuestEmail] = useState("");
  const [phoneTouched, setPhoneTouched] = useState(false);
  const [emailTouched, setEmailTouched] = useState(false);
  const [nationality, setNationality] = useState("");
  const [sex, setSex] = useState<"Male" | "Female" | "Other" | "">("");
  const [ageGroup] = useState<"Adult" | "Child" | "">("Adult");
  const specialRequests = "";
  /** Set when details were prefilled from the signed-in account */
  const [prefilledFromAccount, setPrefilledFromAccount] = useState(false);
  /** Set when the guest came back from signing in: everything they typed is on the page again. */
  const [detailsKept, setDetailsKept] = useState(false);
  /** Where signing in must lead back to; while set, the account step is open. */
  const [accountNext, setAccountNext] = useState<string | null>(null);
  const [rideToRestore, setRideToRestore] = useState<RideDetails | null>(null);
  const propertyKey = searchParams?.get("property") ?? "";

  // What was typed before signing in comes first; the account only fills what is still empty.
  useEffect(() => {
    const kept = readBookingDetails(propertyKey || undefined);
    if (!kept || !propertyKey) return;
    const { guest } = kept;
    setGuestName((v) => v || guest.name);
    setGuestPhone((v) => v || guest.phone);
    setGuestEmail((v) => v || guest.email);
    setNationality((v) => v || guest.nationality);
    setSex((v) => v || (["Male", "Female", "Other"].includes(guest.sex) ? (guest.sex as "Male" | "Female" | "Other") : ""));
    setPhoneTouched(Boolean(guest.phone));
    setEmailTouched(Boolean(guest.email));
    setRideToRestore(guest.ride);
    setDetailsKept(true);
  }, [propertyKey]);

  // Signed-in guests: prefill name, phone, email (and nationality/gender when on file).
  // Only empty fields are filled, so nothing the guest typed is overwritten.
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const res = await fetch("/api/account/me", { credentials: "include", cache: "no-store" });
        if (!res.ok) return; // not signed in: leave the form empty
        const json = await res.json().catch(() => null);
        const me = json?.data ?? json ?? null;
        if (!alive || !me || typeof me !== "object") return;
        const name = String(me.fullName || me.name || "").trim();
        const phone = String(me.phone || "").trim();
        const email = String(me.email || "").trim();
        const nat = String(me.nationality || "").trim();
        const g = String(me.gender || "").trim().toLowerCase();
        if (name) setGuestName((v) => v || name);
        if (phone) setGuestPhone((v) => v || normalizeTzPhoneForApi(phone) || sanitizePhoneInput(phone));
        if (email) setGuestEmail((v) => v || email);
        if (nat) setNationality((v) => (v ? v : sanitizeNationalityInput(nat)));
        if (g) setSex((v) => (v ? v : g.startsWith("m") ? "Male" : g.startsWith("f") ? "Female" : "Other"));
        if (name || phone || email) {
          setPhoneTouched(Boolean(phone));
          setEmailTouched(Boolean(email));
          setPrefilledFromAccount(true);
        }
      } catch {
        /* offline or signed out: the guest fills the form by hand */
      }
    })();
    return () => {
      alive = false;
    };
  }, []);
  
  // Transportation
  const [includeTransport, setIncludeTransport] = useState(false);
  const [transportGate, setTransportGate] = useState<{ enabled: boolean; reason: string | null } | null>(null);
  const [transportVehicleType, setTransportVehicleType] = useState<TransportVehicleType>("CAR");
  const [pickupMode, setPickupMode] = useState<"current" | "arrival" | "manual">("current");
  const [pickupMethodChosen, setPickupMethodChosen] = useState(false);
  const [pickupPresetId, setPickupPresetId] = useState<string>("");
  const [locationPickerOpen, setLocationPickerOpen] = useState(false);
  const pickupAddressRef = useRef<HTMLInputElement | null>(null);
  const [currentPickupNeedsConfirm, setCurrentPickupNeedsConfirm] = useState(false);
  const [currentPickupConfirmed, setCurrentPickupConfirmed] = useState(false);
  const [transportOriginAddress, setTransportOriginAddress] = useState("");
  const [transportOriginLat, setTransportOriginLat] = useState<number | null>(null);
  const [transportOriginLng, setTransportOriginLng] = useState<number | null>(null);
  const [transportFare, setTransportFare] = useState<number | null>(null);
  const [calculatingFare, setCalculatingFare] = useState(false);
  const [transportPickupError, setTransportPickupError] = useState<string | null>(null);
  // Flexible arrival fields
  const [arrivalType, setArrivalType] = useState<"FLIGHT" | "BUS" | "TRAIN" | "FERRY" | "OTHER" | "">("");
  const [arrivalNumber, setArrivalNumber] = useState("");
  const [transportCompany, setTransportCompany] = useState("");
  const [pickupLocation, setPickupLocation] = useState("");
  const [arrivalDate, setArrivalDate] = useState<string>("");
  const [arrivalTimeHour, setArrivalTimeHour] = useState<string>("");
  const [arrivalTimeMinute, setArrivalTimeMinute] = useState<string>("");
  const [arrivalDatePickerOpen, setArrivalDatePickerOpen] = useState(false);
  const [checkInPickerOpen, setCheckInPickerOpen] = useState(false);
  const [checkOutPickerOpen, setCheckOutPickerOpen] = useState(false);


  const checkInBtnRef = useRef<HTMLButtonElement>(null);
  const checkOutBtnRef = useRef<HTMLButtonElement>(null);
  const arrivalDateBtnRef = useRef<HTMLButtonElement>(null);

  const [selectedRoomCode, setSelectedRoomCode] = useState<string | null>(null);
  const [selectedRoomIndex, setSelectedRoomIndex] = useState<number | null>(null);

  const requiresArrivalInfo = includeTransport && pickupMode === "arrival" && !!pickupPresetId;
  const arrivalTypeLocked = requiresArrivalInfo;

  function sanitizePhoneInput(value: string): string {
    const raw = String(value ?? "");
    const keep = raw.replace(/[^0-9+\s-]/g, "");
    const compact = keep.replace(/-/g, " ").replace(/\s+/g, " ");
    // Allow '+' only at the first character.
    return compact.replace(/\+/g, (m, offset) => (offset === 0 ? m : ""));
  }

  function normalizeTzPhoneForApi(value: string): string | null {
    const raw = String(value ?? "").trim();
    if (!raw) return null;

    // Keep only digits (+ allowed but removed for digit parsing)
    const compact = raw.replace(/\s+/g, "").replace(/-/g, "");
    const digits = compact.replace(/^\+/, "").replace(/\D+/g, "");

    // Accept: 9 digits => assume TZ local without leading 0
    if (digits.length === 9) return `+255${digits}`;

    // Accept: 0XXXXXXXXX
    if (digits.length === 10 && digits.startsWith("0")) return `+255${digits.slice(1)}`;

    // Accept: 255XXXXXXXXX or +255XXXXXXXXX
    if (digits.length === 12 && digits.startsWith("255")) return `+255${digits.slice(3)}`;

    return null;
  }

  function isValidEmail(value: string): boolean {
    const v = String(value ?? "").trim();
    if (!v) return true;
    // Simple, practical email validation (server still validates).
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);
  }

  function sanitizeNationalityInput(value: string): string {
    const raw = String(value ?? "");
    // Remove digits; keep letters/spaces/punctuation the user might reasonably type.
    const noDigits = raw.replace(/\d+/g, "");
    return noDigits.replace(/\s+/g, " ");
  }

  const normalizedPhoneForApi = normalizeTzPhoneForApi(guestPhone);
  const normalizedEmailForApi = guestEmail.trim().replace(/\s+/g, "");
  const phoneInlineError = phoneTouched && !normalizedPhoneForApi ? "Enter a valid phone (e.g., +2557XXXXXXXX, 07XXXXXXXX, or 7XXXXXXXX)." : null;
  const emailInlineError = emailTouched && normalizedEmailForApi && !isValidEmail(normalizedEmailForApi) ? "Enter a valid email address." : null;

  const getRoomCodeForAvailabilityCheck = useCallback((): string | null => {
    if (selectedRoomCode) return selectedRoomCode;
    if (selectedRoomIndex === null) return null;

    const spec: any = (property as any)?.roomsSpec;
    let roomTypes: any[] = [];
    if (spec && typeof spec === "object") {
      if (Array.isArray(spec)) roomTypes = spec;
      else if (Array.isArray((spec as any).rooms)) roomTypes = (spec as any).rooms;
    }

    const rt = roomTypes?.[selectedRoomIndex];
    const rawKey = String(rt?.code ?? rt?.roomCode ?? rt?.roomType ?? rt?.type ?? rt?.name ?? rt?.label ?? "").trim();
    return rawKey || null;
  }, [property, selectedRoomCode, selectedRoomIndex]);

  const roomsSpecForDeps = (property as any)?.roomsSpec;

  // Load system commission settings (fallback when property has no override)
  useEffect(() => {
    let mounted = true;
    const load = async () => {
      try {
        const res = await fetch(`/api/public/support/system-settings`, { cache: "no-store" });
        if (res.ok) {
          const json = await res.json();
          if (mounted && json?.commissionPercent !== undefined) {
            const commission = Number(json.commissionPercent);
            setSystemCommission(isNaN(commission) ? 0 : commission);
          }
        }
      } catch {
        // Silently fail - will use 0 as default
      }
    };
    load();
    return () => {
      mounted = false;
    };
  }, []);

  // Admin-controlled transport coverage gate for this property's area.
  useEffect(() => {
    if (!property?.id) return;
    let mounted = true;
    const load = async () => {
      try {
        const res = await fetch(`/api/public/service-availability/transport?propertyId=${property.id}`, { cache: "no-store" });
        if (res.ok) {
          const json = await res.json();
          if (mounted) setTransportGate({ enabled: !!json.enabled, reason: json.reason ?? null });
        }
      } catch {
        // Fail closed: leave transportGate null, which the toggle treats as locked.
      }
    };
    load();
    return () => {
      mounted = false;
    };
  }, [property?.id]);

  const transportLocked = transportGate === null || !transportGate.enabled;

  useEffect(() => {
    if (transportLocked) setIncludeTransport(false);
  }, [transportLocked]);

  // A kept ride opens again once this area is known to have rides; its details follow below.
  useEffect(() => {
    if (!rideToRestore || transportGate === null) return;
    if (!transportGate.enabled) { setRideToRestore(null); return; }
    setIncludeTransport(true);
    setPickupMode(rideToRestore.mode as typeof pickupMode);
  }, [rideToRestore, transportGate]);

  useEffect(() => {
    // Get booking data from URL params
    const propertySlug = searchParams?.get("property");
    const checkIn = searchParams?.get("checkIn");
    const checkOut = searchParams?.get("checkOut");
    const adults = searchParams?.get("adults") || "1";
    const children = searchParams?.get("children") || "0";
    const pets = searchParams?.get("pets") || "0";
    const rooms = searchParams?.get("rooms") || "1";
    const roomCode = searchParams?.get("roomCode");
    const roomIndex = searchParams?.get("roomIndex");

    if (!propertySlug || propertySlug.length > 220) {
      setError("Missing or invalid property link");
      setLoading(false);
      return;
    }

    // Set selected room code or index if provided
    if (roomCode) {
      setSelectedRoomCode(roomCode);
      setSelectedRoomIndex(null);
    } else if (roomIndex) {
      const index = Number(roomIndex);
      if (!isNaN(index) && index >= 0) {
        setSelectedRoomIndex(index);
        setSelectedRoomCode(null);
      }
    }

    // Resolve the opaque public key first. The numeric ID remains internal and
    // is only used after the approved property has been returned by the API.
    fetchProperty(propertySlug, {
      checkIn: checkIn || "",
      checkOut: checkOut || "",
      adults: Number(adults) || 1,
      children: Number(children) || 0,
      pets: Number(pets) || 0,
      rooms: Math.max(1, Number(rooms) || 1),
    });
  }, [searchParams]);

  // Cleanup availability checks on unmount
  useEffect(() => {
    return () => {
      if (availabilityDebounceRef.current) clearTimeout(availabilityDebounceRef.current);
      if (availabilityAbortRef.current) availabilityAbortRef.current.abort();
    };
  }, []);

  // Re-check availability when dates/room selection changes (pre-payment validation)
  useEffect(() => {
    if (!bookingData?.propertyId) return;

    const checkInRaw = bookingData.checkIn;
    const checkOutRaw = bookingData.checkOut;

    if (!checkInRaw || !checkOutRaw) {
      setAvailabilityState({ status: "idle" });
      return;
    }

    const checkInDate = new Date(checkInRaw);
    const checkOutDate = new Date(checkOutRaw);
    if (isNaN(checkInDate.getTime()) || isNaN(checkOutDate.getTime()) || checkOutDate <= checkInDate) {
      setAvailabilityState({ status: "idle" });
      return;
    }

    if (availabilityDebounceRef.current) clearTimeout(availabilityDebounceRef.current);
    if (availabilityAbortRef.current) availabilityAbortRef.current.abort();

    setAvailabilityState({ status: "checking" });
    availabilityDebounceRef.current = setTimeout(async () => {
      const controller = new AbortController();
      availabilityAbortRef.current = controller;

      try {
        const roomCode = getRoomCodeForAvailabilityCheck();
        const response = await fetch("/api/public/availability/check", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: controller.signal,
          body: JSON.stringify({
            propertyId: bookingData.propertyId,
            checkIn: checkInRaw,
            checkOut: checkOutRaw,
            roomCode: roomCode || null,
          }),
        });

        const contentType = response.headers.get("content-type") || "";
        const payload = contentType.includes("application/json") ? await response.json() : null;

        if (!response.ok) {
          const msg =
            payload?.error ||
            payload?.message ||
            `Availability check failed (HTTP ${response.status})`;
          setAvailabilityState({ status: "unavailable", message: msg });
          return;
        }

        const available = !!payload?.available;
        if (available) {
          setAvailabilityState({ status: "available" });
        } else if (payload?.closed?.message) {
          // The property closed these dates. Say that, rather than implying the
          // rooms are taken when they are not.
          setAvailabilityState({ status: "unavailable", message: payload.closed.message });
        } else {
          const summary = payload?.summary;
          const msg =
            typeof summary?.totalAvailableRooms === "number" && typeof summary?.totalAvailableBeds === "number"
              ? summary.totalAvailableRooms === 0 && summary.totalAvailableBeds === 0
                ? "No availability for these dates (0 rooms, 0 beds)."
                : `Limited availability: ${summary.totalAvailableRooms} rooms, ${summary.totalAvailableBeds} beds.`
              : "No availability for these dates.";
          setAvailabilityState({ status: "unavailable", message: msg });
        }
      } catch (err: any) {
        if (err?.name === "AbortError") return;
        setAvailabilityState({
          status: "unavailable",
          message: "Could not verify availability right now. Please try again.",
        });
      }
    }, 350);
  }, [
    bookingData?.propertyId,
    bookingData?.checkIn,
    bookingData?.checkOut,
    selectedRoomCode,
    selectedRoomIndex,
    roomsSpecForDeps,
    getRoomCodeForAvailabilityCheck,
  ]);

  async function fetchProperty(
    propertySlug: string,
    initialBooking: Omit<BookingData, "propertyId">,
  ) {
    try {
      // Add timeout to prevent hanging requests (15 seconds should be enough)
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 15000);
      
      const response = await fetch(`/api/public/properties/${encodeURIComponent(propertySlug)}`, {
        signal: controller.signal,
        cache: 'no-store', // Don't cache this request
        headers: {
          'Accept': 'application/json',
        },
      });
      
      clearTimeout(timeoutId);
      
      if (!response.ok) {
        // Handle specific error cases
        if (response.status === 404) {
          throw new Error("Property not found or not approved for public viewing");
        } else if (response.status === 400) {
          throw new Error("Invalid property link");
        } else if (response.status >= 500) {
          throw new Error(`Server error: Please try again later`);
        } else {
          const errorData = await response.json().catch(() => ({}));
          throw new Error(errorData.error || errorData.message || `Failed to fetch property (${response.status})`);
        }
      }

      const data = await response.json().catch((parseErr) => {
        throw new Error(`Invalid response from server: ${parseErr?.message || 'Unknown error'}`);
      });
      
      // API returns { property: {...} } so we need to extract the property object
      const propertyData = data.property || data;
      
      // Validate property data structure
      if (!propertyData || typeof propertyData !== 'object' || !propertyData.id) {
        throw new Error('Invalid property data received from server');
      }
      
      setProperty(propertyData);
      setBookingData({ ...initialBooking, propertyId: Number(propertyData.id) });
      setError(null);
    } catch (err: any) {
      // Handle AbortError (timeout)
      if (err.name === 'AbortError') {
        setError('Request timed out. Please check your connection and try again.');
      } else if (err?.message) {
        setError(err.message);
      } else {
        setError("Failed to load property. Please try again.");
      }
      
      setProperty(null);
    } finally {
      setLoading(false);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (guestPaysElectricity(electricityRule) && !electricityAccepted) {
      setError("Tick the electricity box to confirm you will buy LUKU tokens during your stay.");
      return;
    }
    setSubmitting(true);

    if (!bookingData || !property) {
      setError("Missing booking information");
      setSubmitting(false);
      return;
    }
    if (selectionCapacityExceeded) {
      setError(`This selection sleeps up to ${declaredCapacity * roomsQty} guests. Reduce the guest count or choose another room.`);
      setSubmitting(false);
      return;
    }

    // Validate dates
    if (!bookingData.checkIn || !bookingData.checkOut) {
      setError("Please select check-in and check-out dates");
      setSubmitting(false);
      return;
    }

    // Validate dates are valid
    const checkInDate = new Date(bookingData.checkIn);
    const checkOutDate = new Date(bookingData.checkOut);
    if (isNaN(checkInDate.getTime()) || isNaN(checkOutDate.getTime())) {
      setError("Please enter valid dates");
      setSubmitting(false);
      return;
    }

    // Validate check-out is after check-in
    if (checkOutDate <= checkInDate) {
      setError("Check-out date must be after check-in date");
      setSubmitting(false);
      return;
    }

    // Pre-payment availability gate (server-side booking creation will still re-check under lock)
    if (availabilityState.status === "checking") {
      setError("Checking availability... please wait a moment.");
      setSubmitting(false);
      return;
    }
    if (availabilityState.status === "unavailable") {
      setError(availabilityState.message || "Selected dates are no longer available. Please choose different dates.");
      setSubmitting(false);
      return;
    }

    if (checkOutDate <= checkInDate) {
      setError("Check-out date must be after check-in date");
      setSubmitting(false);
      return;
    }

    const checkInRaw = bookingData.checkIn;
    const checkOutRaw = bookingData.checkOut;

    // Validate form
    if (!guestName.trim()) {
      setError("Please enter your full name");
      setSubmitting(false);
      return;
    }

    if (!guestPhone.trim()) {
      setError("Please enter your phone number");
      setSubmitting(false);
      return;
    }

    // Phone: normalize to TZ (+255XXXXXXXXX) and block invalid/short numbers before API
    const phoneForApi = normalizeTzPhoneForApi(guestPhone);
    if (!phoneForApi) {
      setError("Please enter a valid phone number. Example: +255 7XX XXX XXX or 07XX XXX XXX.");
      setSubmitting(false);
      return;
    }

    const unready = runners.findIndex((runner) => missingFor(runner));
    if (unready >= 0) {
      setRunnersChecked(true);
      setError(`Runner ${unready + 1} still needs ${missingFor(runners[unready])}.`);
      setSubmitting(false);
      return;
    }

    if (!sanitizeNationalityInput(nationality).trim()) {
      setError("Please enter your nationality");
      setSubmitting(false);
      return;
    }

    if (!sex) {
      setError("Please select your gender");
      setSubmitting(false);
      return;
    }

    // Email: optional, but if provided it must be valid
    const emailForApi = guestEmail.trim().replace(/\s+/g, "");
    if (emailForApi && !isValidEmail(emailForApi)) {
      setError("Please enter a valid email address.");
      setSubmitting(false);
      return;
    }

    if (includeTransport) {
      if (calculatingFare) {
        setError("Calculating transportation fare... please wait a moment.");
        setSubmitting(false);
        return;
      }

      if (pickupMode === "current" && currentPickupNeedsConfirm && !currentPickupConfirmed) {
        setError("Please confirm your detected pickup area before continuing.");
        setSubmitting(false);
        return;
      }

      if (transportOriginLat === null || transportOriginLng === null) {
        setError("Please select a pickup location for transportation (Current / Arrival / Type).");
        setSubmitting(false);
        return;
      }
      if (!transportOriginAddress.trim()) {
        setError("Please provide a pickup location name/address.");
        setSubmitting(false);
        return;
      }
      if (transportFare === null || !Number.isFinite(transportFare) || transportFare < 0) {
        setError("Transport fare is not ready yet. Please set a pickup location.");
        setSubmitting(false);
        return;
      }

      if (requiresArrivalInfo) {
        if (!arrivalType) {
          setError("Please confirm how you are arriving (Flight/Bus/etc).");
          setSubmitting(false);
          return;
        }
        if (!arrivalDate) {
          setError("Please select your arrival date.");
          setSubmitting(false);
          return;
        }
        if (!arrivalTimeHour) {
          setError("Please enter your arrival time (hour).");
          setSubmitting(false);
          return;
        }
        if (!arrivalTimeMinute) {
          setError("Please enter your arrival time (minute).");
          setSubmitting(false);
          return;
        }
        if (!pickupLocation.trim()) {
          setError("Please enter the specific pickup area/terminal (e.g., Terminal 1, Gate 3).");
          setSubmitting(false);
          return;
        }
      }
    }

    // Paying needs an account, so it is asked for here, before a booking exists. The booking then
    // belongs to the right person from the start and nothing is typed twice.
    const session = await fetchAccountSession({ cache: "no-store" }).catch(() => null);
    const signedOut = session?.status === 401;
    keepBookingDetails(propertyKey, {
      name: guestName.trim(), phone: phoneForApi, email: emailForApi, nationality, sex,
      ride: includeTransport ? {
        vehicle: transportVehicleType, mode: pickupMode, presetId: pickupPresetId, address: transportOriginAddress, lat: transportOriginLat, lng: transportOriginLng, confirmed: currentPickupConfirmed,
        arrivalType, arrivalNumber, company: transportCompany, area: pickupLocation, date: arrivalDate, hour: arrivalTimeHour, minute: arrivalTimeMinute,
      } : null,
    }, signedOut);
    if (signedOut) {
      setAccountNext(bookingReturnPath(window.location.search, bookingData, { code: selectedRoomCode, index: selectedRoomIndex }));
      setSubmitting(false);
      return;
    }

    try {
      // Prepare request body with proper formatting
      const requestBody = {
        propertyId: bookingData.propertyId,
        checkIn: checkInRaw,
        checkOut: checkOutRaw,
        guestName: guestName.trim(),
        guestPhone: phoneForApi,
        guestEmail: emailForApi || null,
        nationality: sanitizeNationalityInput(nationality).trim() || null,
        sex: sex || null,
        ageGroup: ageGroup || null,
        adults: bookingData.adults || 1,
        children: bookingData.children || 0,
        pets: bookingData.pets || 0,
        rooms: Math.max(1, Number(bookingData.rooms ?? 1)),
        roomCode: selectedRoomCode || getRoomCodeForAvailabilityCheck(), // Keep consistent with live availability checks
        specialRequests: specialRequests.trim() || null,
        includeTransport: includeTransport || false,
        transportPickupMode: includeTransport ? pickupMode : null,
        transportOriginLat: includeTransport && transportOriginLat !== null ? transportOriginLat : null,
        transportOriginLng: includeTransport && transportOriginLng !== null ? transportOriginLng : null,
        transportOriginAddress: includeTransport && transportOriginAddress.trim() ? transportOriginAddress.trim() : null,
        transportFare: includeTransport && transportFare !== null ? transportFare : null,
        transportVehicleType: includeTransport ? transportVehicleType : null,
        // Flexible arrival fields
        arrivalType: requiresArrivalInfo && arrivalType ? arrivalType : null,
        arrivalNumber: requiresArrivalInfo && arrivalNumber.trim() ? arrivalNumber.trim() : null,
        transportCompany: requiresArrivalInfo && transportCompany.trim() ? transportCompany.trim() : null,
        arrivalTime:
          requiresArrivalInfo && arrivalDate && (arrivalTimeHour || arrivalTimeMinute)
            ? (() => {
                const date = new Date(arrivalDate);
                date.setHours(parseInt(arrivalTimeHour || "0") || 0);
                date.setMinutes(parseInt(arrivalTimeMinute || "0") || 0);
                return date.toISOString();
              })()
            : requiresArrivalInfo && arrivalDate
              ? new Date(arrivalDate).toISOString()
              : null,
        pickupLocation: requiresArrivalInfo && pickupLocation.trim() ? pickupLocation.trim() : null,
        agencyRef: readAgencyRef(),
        salesPortfolioToken: readSalesPortfolioToken(),
        eventVisitToken: readOwnEventVisit(),
        // The guest ticked that they pay for electricity (only sent when they must).
        ...(guestPaysElectricity(electricityRule) ? { acceptElectricity: electricityAccepted } : {}),
        ...(forEvent ? { event: { programme: eventOffer!.key, runners } } : {}),
      };

      // Create booking
      const bookingResponse = await fetch(`/api/public/bookings`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(requestBody),
      });

      const isDev = process.env.NODE_ENV === "development";

      // Read body once as text, then try to parse JSON (more reliable for error handling).
      const bookingContentType = bookingResponse.headers.get("content-type") || "";
      const bookingBodyText = await bookingResponse.text();
      const bookingResult = (() => {
        if (!bookingBodyText) return null;
        if (!bookingContentType.includes("application/json")) return null;
        try {
          return JSON.parse(bookingBodyText);
        } catch {
          return null;
        }
      })();

      if (!bookingResponse.ok) {
        // Show detailed error message if available
        let errorMessage = (bookingResult as any)?.error || "Failed to create booking";
        
        // Add validation details if available
        if ((bookingResult as any)?.details && Array.isArray((bookingResult as any).details)) {
          const details = (bookingResult as any).details.map((d: any) => 
            `${d.path?.join('.') || 'field'}: ${d.message}`
          ).join(', ');
          errorMessage = `${errorMessage}. ${details}`;
        }
        
        // Add development message if available
        if ((bookingResult as any)?.message) {
          errorMessage = `${errorMessage}. ${(bookingResult as any).message}`;
        }

        // If server returned non-JSON or empty JSON, include HTTP status + raw body.
        if (!bookingResult) {
          const statusMsg = `HTTP ${bookingResponse.status}${bookingResponse.statusText ? ` ${bookingResponse.statusText}` : ""}`;
          const bodyMsg = bookingBodyText ? `Response: ${bookingBodyText}` : "";
          errorMessage = `${errorMessage}. ${statusMsg}${bodyMsg ? `. ${bodyMsg}` : ""}`;
        }
        
        if (isDev) {
          console.error("Booking creation failed:", {
            status: bookingResponse.status,
            statusText: bookingResponse.statusText,
            contentType: bookingContentType,
            error: bookingResult,
            bodyText: bookingBodyText,
            requestBody,
          });
        } else {
          console.error("Booking creation failed:", {
            status: bookingResponse.status,
            statusText: bookingResponse.statusText,
          });
        }
        
        throw new Error(errorMessage);
      }

      if (!bookingResult) {
        const statusMsg = `HTTP ${bookingResponse.status}${bookingResponse.statusText ? ` ${bookingResponse.statusText}` : ""}`;
        throw new Error(`Booking response was not valid JSON. ${statusMsg}${bookingBodyText ? ` Response: ${bookingBodyText}` : ""}`);
      }

      // Create invoice from booking
      const invoiceResponse = await fetch(`/api/public/invoices/from-booking`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          bookingId: bookingResult.bookingId,
          bookingAccessToken: bookingResult.bookingAccessToken,
        }),
      });

      // Read body once as text, then try to parse JSON.
      const invoiceContentType = invoiceResponse.headers.get("content-type") || "";
      const invoiceBodyText = await invoiceResponse.text();
      const invoiceResult = (() => {
        if (!invoiceBodyText) return null;
        if (!invoiceContentType.includes("application/json")) return null;
        try {
          return JSON.parse(invoiceBodyText);
        } catch {
          return null;
        }
      })();

      if (!invoiceResponse.ok) {
        // The room being unavailable is an ordinary outcome, not a failure to
        // report as one: the dates were taken, or the property closed them.
        // Surface the plain message the API already wrote for the guest,
        // without the HTTP noise appended below.
        if ((invoiceResult as any)?.code === "DRAFT_ROOM_UNAVAILABLE") {
          const availability = (invoiceResult as any)?.availability;
          throw new Error(
            (availability?.message as string)
              || (invoiceResult as any)?.message
              || "These dates are no longer available. Please choose different dates."
          );
        }

        // Show detailed error message if available
        let errorMessage = (invoiceResult as any)?.error || "Failed to create invoice";
        
        // Add validation details if available
        if ((invoiceResult as any)?.details && Array.isArray((invoiceResult as any).details)) {
          const details = (invoiceResult as any).details.map((d: any) => 
            `${d.path?.join('.') || 'field'}: ${d.message}`
          ).join(', ');
          errorMessage = `${errorMessage}. ${details}`;
        }
        
        // Add development message if available
        if ((invoiceResult as any)?.message) {
          errorMessage = `${errorMessage}. ${(invoiceResult as any).message}`;
        }

        if (!invoiceResult) {
          const statusMsg = `HTTP ${invoiceResponse.status}${invoiceResponse.statusText ? ` ${invoiceResponse.statusText}` : ""}`;
          const bodyMsg = invoiceBodyText ? `Response: ${invoiceBodyText}` : "";
          errorMessage = `${errorMessage}. ${statusMsg}${bodyMsg ? `. ${bodyMsg}` : ""}`;
        }
        
        // Log full error details for debugging
        if (isDev) {
          console.error("Invoice creation failed:", {
            status: invoiceResponse.status,
            statusText: invoiceResponse.statusText,
            contentType: invoiceContentType,
            error: invoiceResult,
            bodyText: invoiceBodyText,
            bookingId: bookingResult.bookingId,
          });
        } else {
          console.error("Invoice creation failed:", {
            status: invoiceResponse.status,
            statusText: invoiceResponse.statusText,
          });
        }
        
        throw new Error(errorMessage);
      }

      if (!invoiceResult) {
        const statusMsg = `HTTP ${invoiceResponse.status}${invoiceResponse.statusText ? ` ${invoiceResponse.statusText}` : ""}`;
        throw new Error(`Invoice response was not valid JSON. ${statusMsg}${invoiceBodyText ? ` Response: ${invoiceBodyText}` : ""}`);
      }

      if (!invoiceResult.accessToken) {
        throw new Error("Invoice access token was not returned. Please try again.");
      }

      // Redirect to payment page with invoice ID + access token
      const paymentParams = new URLSearchParams({
        invoiceId: String(invoiceResult.invoiceId),
        accessToken: String(invoiceResult.accessToken),
      });
      router.push(`/public/booking/payment?${paymentParams.toString()}`);
    } catch (err: any) {
      console.error("Booking submission error:", err);
      
      // Extract error message
      let errorMessage = "Failed to create booking. Please try again.";
      
      if (err?.message) {
        errorMessage = err.message;
      } else if (err instanceof Error) {
        errorMessage = err.message;
      } else if (typeof err === 'string') {
        errorMessage = err;
      }
      
      // Check for network errors
      if (err?.name === 'TypeError' && err?.message?.includes('fetch')) {
        errorMessage = "Network error. Please check your connection and try again.";
      }
      
      setError(errorMessage);
      noteAct("TROUBLE", "NOT_BOOKED");
      setSubmitting(false);
    }
  }

  // Calculate pricing
  const nights = bookingData && bookingData.checkIn && bookingData.checkOut
    ? Math.max(
        1,
        Math.ceil(
          (new Date(bookingData.checkOut).getTime() -
            new Date(bookingData.checkIn).getTime()) /
            (1000 * 60 * 60 * 24)
        )
      )
    : 0;

  const commissionPercent = getPropertyCommission(property, systemCommission);

  // Calculate price based on selected room or base price
  // Always show the room's price even when nights is 0, so users can see the price while selecting dates
  let basePricePerNight = property?.basePrice ? Number(property.basePrice) : 0;
  let selectedPricingRoom: any = null;
  
  // If a room is selected, use that room's price (this takes priority over basePrice)
  if (property?.roomsSpec) {
    let roomTypes: Array<any> = [];
    if (typeof property.roomsSpec === "object") {
      const spec = property.roomsSpec as any;
      if (Array.isArray(spec)) {
        roomTypes = spec;
      } else if (spec.rooms && Array.isArray(spec.rooms)) {
        roomTypes = spec.rooms;
      } else if (spec && typeof spec === 'object') {
        // Try to extract rooms from any object structure
        roomTypes = Object.values(spec).filter((item: any) => Array.isArray(item) ? item : null).flat();
      }
    }
    
    let selectedRoom: any = null;
    
    // Try to find room by code first, then fall back to name/type match.
    // buildBookingUrl() passes the bucket key (e.g. "Studio") which may match
    // rt.name or rt.roomType when the property has no explicit numeric room codes.
    if (selectedRoomCode) {
      for (let idx = 0; idx < roomTypes.length; idx++) {
        const rt = roomTypes[idx];
        const rtCode = rt?.code || rt?.roomCode;
        const rtType = String(rt?.roomType ?? rt?.type ?? rt?.name ?? rt?.label ?? "").trim();
        if (rtCode === selectedRoomCode || rtType === selectedRoomCode || (rtCode && selectedRoomCode.startsWith(String(rtCode) + "-"))) {
          selectedRoom = rt;
          break;
        }
      }
    }
    
    // If not found by code, try by index
    if (!selectedRoom && selectedRoomIndex !== null && selectedRoomIndex >= 0 && selectedRoomIndex < roomTypes.length) {
      selectedRoom = roomTypes[selectedRoomIndex];
    }
    if (!selectedRoom && !selectedRoomCode && selectedRoomIndex === null && roomTypes.length === 1) selectedRoom = roomTypes[0];
    
    if (selectedRoom) {
      selectedPricingRoom = selectedRoom;
      // Extract price using same logic as normalizeRoomSpec: r?.pricePerNight ?? r?.price
      const priceRaw = selectedRoom.pricePerNight ?? selectedRoom.price ?? null;
      if (priceRaw !== null && priceRaw !== undefined) {
        const numPrice = Number(priceRaw);
        // Check if price is valid and greater than 0
        if (Number.isFinite(numPrice) && numPrice > 0) {
          // Same as the server: the room's discount comes off the owner's net.
          basePricePerNight = discountedNightlyNet(numPrice, roomDiscountPercent(selectedRoom));
        } else if (Number.isFinite(numPrice) && numPrice === 0 && property?.basePrice) {
          // If room price is 0, fall back to basePrice
          basePricePerNight = Number(property.basePrice);
        }
      } else {
        // If no price found in room, fall back to basePrice
        if (property?.basePrice) {
          basePricePerNight = Number(property.basePrice);
        }
      }
    } else {
      if (property?.basePrice) {
        basePricePerNight = Number(property.basePrice);
      }
    }
  }

  const pricePerNight = calculatePriceWithCommission(basePricePerNight, commissionPercent);
  
  const roomsQty = Math.max(1, Number(bookingData?.rooms ?? 1));
  const guestCount = Number(bookingData?.adults || 1) + Number(bookingData?.children || 0);

  // A ride must fit the group: if the guest count grows past the chosen vehicle,
  // move to the vehicle that fits (car up to 4, van beyond).
  useEffect(() => {
    const seats: Record<TransportVehicleType, number> = { BODA: 1, BAJAJI: 3, CAR: 4, XL: 7, PREMIUM: 4 };
    const riders = Math.max(1, guestCount);
    if (seats[transportVehicleType] < riders && !(riders > 7 && transportVehicleType === "XL")) {
      setTransportVehicleType(riders <= 4 ? "CAR" : "XL");
    }
  }, [guestCount, transportVehicleType]);
  const includedGuests = Number(selectedPricingRoom?.includedGuests);
  const extraGuestFeeNet = Number(selectedPricingRoom?.extraGuestFee);
  const declaredCapacity = Number(selectedPricingRoom?.maxGuestsPerUnit);
  const selectionCapacityExceeded = Number.isInteger(declaredCapacity) && declaredCapacity > 0 && guestCount > declaredCapacity * roomsQty;
  const hasExtraGuestRate = Number.isInteger(includedGuests) && includedGuests >= 1 && Number.isFinite(extraGuestFeeNet) && extraGuestFeeNet > 0 &&
    (!Number.isInteger(declaredCapacity) || declaredCapacity <= 0 || includedGuests < declaredCapacity);
  const extraGuestCount = hasExtraGuestRate ? Math.max(0, guestCount - includedGuests * roomsQty) : 0;
  const extraGuestRate = hasExtraGuestRate ? calculatePriceWithCommission(extraGuestFeeNet, commissionPercent) : 0;
  const baseStaySubtotal = pricePerNight * nights * roomsQty;
  const extraGuestSubtotal = extraGuestCount * extraGuestRate * nights;
  const subtotal = Math.round((baseStaySubtotal + extraGuestSubtotal) * 100) / 100;
  // A stay for an event is never dearer than the owner promised, so its own price is used.
  const forEvent = Boolean(eventOffer && (runners.length || cameForEvent(eventOffer.slug)));
  const entriesAmount = forEvent ? runners.length * eventOffer!.fee : 0;
  const eventSaving = forEvent ? Math.max(0, Math.round((subtotal - eventOffer!.stay) * 100) / 100) : 0;
  const totalAmount = forEvent ? eventOffer!.stay : subtotal;
  const currency = property?.currency || "TZS"; // always TZS — settlement currency

  // Calculate total including transport
  const finalTotal = totalAmount + (includeTransport && transportFare !== null ? transportFare : 0) + entriesAmount;

  const runnersKey = `${property?.id ?? 0}:${bookingData?.checkIn ?? ""}`;
  useEffect(() => {
    const checkIn = bookingData?.checkIn, checkOut = bookingData?.checkOut;
    if (!property?.id || !checkIn || !checkOut) { setEventOffer(null); return; }
    const stop = new AbortController();
    const ask = new URLSearchParams({ property: String(property.id), checkIn, checkOut, rooms: String(roomsQty), guests: String(guestCount) });
    // The same room the booking will name, so the price shown is the price charged.
    const room = getRoomCodeForAvailabilityCheck();
    if (room) ask.set("room", room);
    fetch(`/api/public/event-entries/offer?${ask}`, { signal: stop.signal }).then((r) => (r.ok ? r.json() : null)).then((body) => setEventOffer(body?.event ?? null)).catch(() => { if (!stop.signal.aborted) setEventOffer(null); });
    return () => stop.abort();
  }, [property?.id, bookingData?.checkIn, bookingData?.checkOut, roomsQty, guestCount, getRoomCodeForAvailabilityCheck]);
  // Somebody who came from the event most likely runs, so one runner is ready to fill in.
  const offerSlug = eventOffer?.slug ?? null, offerOpen = Boolean(eventOffer && !eventOffer.soldOut);
  useEffect(() => {
    if (!offerSlug || !offerOpen) { setRunners([]); return; }
    setRunners((now) => (now.length ? now : readRunners(runnersKey) ?? (cameForEvent(offerSlug) ? [NOBODY] : [])));
  }, [offerSlug, offerOpen, runnersKey]);
  useEffect(() => { if (runners.length > guestCount) setRunners((now) => now.slice(0, guestCount)); }, [guestCount, runners.length]);

  // ── Display-currency conversion (presentation only — never changes what is charged) ──
  // If viewer has selected a non-TZS display currency, convert TZS amounts for display.
  // The actual charge remains in TZS; only the label changes.
  const isDisplayingForeign = displayCurrency !== "TZS";
  function fmtDisplay(amountTzs: number): { primary: string; note: string | null } {
    if (!isDisplayingForeign) {
      return { primary: `${amountTzs.toLocaleString()} TZS`, note: null };
    }
    const converted = convertFromTzs(amountTzs, displayCurrency, fxRates.tzsPerUnit);
    if (converted == null) return { primary: `${amountTzs.toLocaleString()} TZS`, note: null };
    return {
      primary: formatMoney(converted, displayCurrency),
      note: `~ ${amountTzs.toLocaleString()} TZS`,
    };
  }
  
  // Auto-calculate fare when transport is enabled and location is available
  useEffect(() => {
    const propertyLat = property?.latitude ?? null;
    const propertyLng = property?.longitude ?? null;
    const propertyCurrency = property?.currency || "TZS";
    const canCalculateFare =
      includeTransport &&
      transportOriginLat !== null &&
      transportOriginLng !== null &&
      propertyLat !== null &&
      propertyLng !== null &&
      (pickupMode !== "current" || currentPickupConfirmed);

    if (canCalculateFare) {
      const origin: Location = {
        latitude: transportOriginLat,
        longitude: transportOriginLng,
        address: transportOriginAddress,
      };

      const destination: Location = {
        latitude: propertyLat,
        longitude: propertyLng,
      };

      let fareAt: Date | undefined;
      if (requiresArrivalInfo && arrivalDate) {
        const d = new Date(arrivalDate);
        if (!isNaN(d.getTime())) {
          if (arrivalTimeHour) d.setHours(parseInt(arrivalTimeHour) || 0);
          if (arrivalTimeMinute) d.setMinutes(parseInt(arrivalTimeMinute) || 0);
          fareAt = d;
        }
      }

      try {
        const fare = calculateTransportFare(origin, destination, propertyCurrency, fareAt, transportVehicleType);
        // A ride to the property should be local. A very long route almost always means a wrong
        // pickup pin or a wrong property location, so never price it.
        if (fare.distance > MAX_RIDE_KM) {
          setTransportFare(null);
          setTransportPickupError(
            `That pickup is about ${Math.round(fare.distance)} km from the property, which is too far for a ride. Choose a pickup closer to the property, or check the address.`
          );
          return;
        }
        setTransportPickupError(null);
        setTransportFare(fare.total);
      } catch (err: any) {
        console.error("Fare calculation error:", err);
      }
    } else if (!includeTransport) {
      setTransportFare(null);
      setTransportOriginAddress("");
      setTransportOriginLat(null);
      setTransportOriginLng(null);
      setTransportVehicleType("CAR");
      setPickupMode("current");
      setPickupPresetId("");
      setCurrentPickupNeedsConfirm(false);
      setCurrentPickupConfirmed(false);
      setTransportPickupError(null);
    }
  }, [
    includeTransport,
    transportOriginLat,
    transportOriginLng,
    transportOriginAddress,
    transportVehicleType,
    property?.id,
    property?.latitude,
    property?.longitude,
    property?.currency,
    arrivalDate,
    arrivalTimeHour,
    arrivalTimeMinute,
    pickupMode,
    currentPickupConfirmed,
    requiresArrivalInfo,
  ]);

  // When switching pickup mode, reset coordinates so fare is recalculated from the chosen method
  useEffect(() => {
    if (!includeTransport) return;
    setTransportPickupError(null);
    setTransportFare(null);
    setTransportOriginLat(null);
    setTransportOriginLng(null);
    if (pickupMode !== "arrival") setPickupPresetId("");

    if (pickupMode !== "current") {
      setCurrentPickupNeedsConfirm(false);
      setCurrentPickupConfirmed(false);
    }

    // Leaving Arrival mode: clear arrival metadata so it doesn't force scheduling/validation.
    if (pickupMode !== "arrival") {
      setArrivalType("");
      setArrivalNumber("");
      setTransportCompany("");
      setPickupLocation("");
      setArrivalDate("");
      setArrivalTimeHour("");
      setArrivalTimeMinute("");
    }
  }, [pickupMode, includeTransport]);

  // Runs after the reset above, so a kept ride is filled in rather than cleared by it.
  useEffect(() => {
    if (!rideToRestore || !includeTransport || pickupMode !== rideToRestore.mode) return;
    const ride = rideToRestore;
    setPickupMethodChosen(true);
    setTransportVehicleType(ride.vehicle as TransportVehicleType);
    setPickupPresetId(ride.presetId);
    setTransportOriginAddress(ride.address);
    setTransportOriginLat(ride.lat);
    setTransportOriginLng(ride.lng);
    setCurrentPickupConfirmed(ride.confirmed);
    setCurrentPickupNeedsConfirm(ride.mode === "current" && !ride.confirmed && ride.lat !== null);
    setArrivalType(ride.arrivalType as typeof arrivalType);
    setArrivalNumber(ride.arrivalNumber);
    setTransportCompany(ride.company);
    setPickupLocation(ride.area);
    setArrivalDate(ride.date);
    setArrivalTimeHour(ride.hour);
    setArrivalTimeMinute(ride.minute);
    setRideToRestore(null);
  }, [rideToRestore, includeTransport, pickupMode]);
  
  // Function to calculate transport fare manually (when user clicks calculate)
  // (manual fare calculation removed; fare is auto-calculated when location is available)

  // Handle location access
  function handleGetLocation() {
    if (!navigator.geolocation) {
      setError("Geolocation is not supported by your browser");
      return;
    }

    setCalculatingFare(true);
    setTransportPickupError(null);
    setCurrentPickupNeedsConfirm(false);
    setCurrentPickupConfirmed(false);
    navigator.geolocation.getCurrentPosition(
      async (position) => {
        const lat = position.coords.latitude;
        const lng = position.coords.longitude;
        setTransportOriginLat(lat);
        setTransportOriginLng(lng);

        try {
          const resp = await fetch("/api/geocoding/public/reverse", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ lat, lng, limit: 1, types: ["address", "poi", "place"] }),
          });
          const contentType = resp.headers.get("content-type") || "";
          const payload = contentType.includes("application/json") ? await resp.json() : null;
          const best = payload?.features?.[0];
          const placeName = String(best?.placeName || best?.text || "").trim();

          if (resp.ok && placeName) {
            setTransportOriginAddress(placeName);
            setCurrentPickupNeedsConfirm(true);
            setCurrentPickupConfirmed(false);
          } else {
            // GPS coords are already set — address name is cosmetic. Never block on geocoding service failure.
            // Use coordinate string as address label so the fare calc and driver navigation both work.
            const coordLabel = `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
            setTransportOriginAddress(coordLabel);
            setCurrentPickupNeedsConfirm(false);
            setCurrentPickupConfirmed(true);
            setTransportPickupError(null);
          }
        } catch {
          // GPS coords are still valid; use them directly.
          const coordLabel = `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
          setTransportOriginAddress(coordLabel);
          setCurrentPickupNeedsConfirm(false);
          setCurrentPickupConfirmed(true);
          setTransportPickupError(null);
        } finally {
          setCalculatingFare(false);
        }
      },
      () => {
        setTransportPickupError("Unable to get your current location. You can select an arrival point (airport) or type a pickup address.");
        setCalculatingFare(false);
      }
    );
  }

  async function handleGeocodePickupAddress() {
    const q = transportOriginAddress.trim();
    if (!q) {
      setTransportPickupError("Please enter a pickup address or place name.");
      return;
    }

    setCalculatingFare(true);
    setTransportPickupError(null);
    try {
      const resp = await fetch("/api/geocoding/public/forward", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ query: q, country: "TZ", limit: 3 }),
      });

      const contentType = resp.headers.get("content-type") || "";
      const payload = contentType.includes("application/json") ? await resp.json() : null;

      if (!resp.ok) {
        // If the API geocoding service isn't configured (503), try calling Mapbox directly from the browser.
        if (resp.status === 503) {
          const browserToken =
            process.env.NEXT_PUBLIC_MAPBOX_TOKEN ||
            process.env.NEXT_PUBLIC_MAPBOX_ACCESS_TOKEN ||
            "";
          if (browserToken) {
            try {
              const mbResp = await fetch(
                `https://api.mapbox.com/geocoding/v5/mapbox.places/${encodeURIComponent(q)}.json?country=TZ&types=address,poi,place&limit=3&access_token=${browserToken}`
              );
              if (mbResp.ok) {
                const mbData = await mbResp.json();
                const mbFeatures: any[] = Array.isArray(mbData?.features) ? mbData.features : [];
                const mbBest = mbFeatures.find((f) => !isVagueGeocodeId(f?.id)) ?? null;
                if (!mbBest && mbFeatures.length > 0) {
                  setTransportPickupError("That is a whole area. Add a street, landmark or building so the driver knows where to meet you.");
                  return;
                }
                if (mbBest?.geometry?.coordinates) {
                  const [mbLng, mbLat] = mbBest.geometry.coordinates as [number, number];
                  if (Number.isFinite(mbLat) && Number.isFinite(mbLng)) {
                    setTransportOriginLat(mbLat);
                    setTransportOriginLng(mbLng);
                    const mbName = String(mbBest.place_name || mbBest.text || "").trim();
                    if (mbName) setTransportOriginAddress(mbName);
                    setTransportPickupError(null);
                    return;
                  }
                }
              }
            } catch {
              // browser fallback failed — fall through to error
            }
          }
        }
        const msg = payload?.error || payload?.message || `Geocoding failed (HTTP ${resp.status}). Try a more specific location name.`;
        setTransportPickupError(msg);
        return;
      }

      // Prefer a precise match (street, place of interest, neighbourhood) over a whole city or region,
      // whose centre point can be far from where the guest actually is.
      const features: any[] = Array.isArray(payload?.features) ? payload.features : [];
      const precise = features.find((f) => !isVagueGeocodeId(f?.id));
      const best = precise ?? features[0];
      if (best && !precise && isVagueGeocodeId(best?.id)) {
        setTransportPickupError(
          `"${String(best.placeName || q)}" is a whole area. Add a street, landmark or building so the driver knows where to meet you.`
        );
        return;
      }
      const coords = best?.coordinates;
      const lng = Array.isArray(coords) ? Number(coords[0]) : NaN;
      const lat = Array.isArray(coords) ? Number(coords[1]) : NaN;

      if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
        setTransportPickupError("We couldn't find that pickup location. Try a more specific place (e.g., street + area + city).");
        return;
      }

      setTransportOriginLat(lat);
      setTransportOriginLng(lng);
      const placeName = String(best?.placeName || "").trim();
      if (placeName) setTransportOriginAddress(placeName);
    } catch (e) {
      setTransportPickupError("Unable to look up that pickup location right now. Please try again.");
    } finally {
      setCalculatingFare(false);
    }
  }

  function handleSelectPickupPreset(id: string) {
    setPickupPresetId(id);
    const preset = TANZANIA_LOCATIONS.find((p) => p.id === id);
    if (!preset) {
      setTransportOriginLat(null);
      setTransportOriginLng(null);
      setTransportOriginAddress("");
      setArrivalType("");
      return;
    }
    setTransportOriginLat(preset.lat);
    setTransportOriginLng(preset.lng);
    setTransportOriginAddress(preset.label);
    setTransportPickupError(null);

    // Auto-fill arrival type based on selected pickup point.
    setArrivalType(preset.arrivalType);
  }

  if (loading) return <TicketLoader kind="stay" {...stayInAddress(searchParams)} />;
  if (!property) {
    return <PayPage back="/public/properties"><div className="public-container"><PageProblem what="stay to book" note={error} back={{ href: "/public/properties", label: "See stays" }} /></div></PayPage>;
  }

  const shown = (n: number) => (isDisplayingForeign ? fmtDisplay(n).primary : eventMoney(n, "TZS"));
  const inShillings = (n: number) => (isDisplayingForeign ? fmtDisplay(n).note : null);
  const nightWord = `${nights} ${nights === 1 ? "night" : "nights"}`, checking = availabilityState.status === "checking", taken = availabilityState.status === "unavailable";
  const places = [property.city, property.district, property.regionName].map((p) => titleCase(String(p || "").trim(), true)), place = places.filter((p, i) => p && places.findIndex((q) => q.toLowerCase() === p.toLowerCase()) === i).join(", ");
  const kind = String(property.type || "").toLowerCase().replace(/_/g, " ");
  // Separate units are whole places with a count, so they are said as units and never as "entire".
  const specs: any[] = Array.isArray(property.roomsSpec) ? property.roomsSpec : [], units = specs.some((u) => u?.bookingMode === "ENTIRE_UNIT" && u?.unitStyle === "UNIT"), entire = !units && specs.some((u) => u?.bookingMode === "ENTIRE_UNIT");
  const roomName = selectedPricingRoom && (selectedRoomCode || selectedRoomIndex !== null) ? String(selectedPricingRoom.roomType || selectedPricingRoom.name || selectedPricingRoom.label || "") : "";
  const roomWord = entire ? `Entire ${roomName || kind || "place"}` : `${roomsQty} ${units ? "unit" : "room"}${roomsQty === 1 ? "" : "s"}${roomName ? `, ${roomName}` : ""}`;
  const lines: BillLine[] = [{ label: "Stay", note: `${eventMoney(pricePerNight, "TZS")} x ${nightWord}${roomsQty > 1 ? ` x ${roomsQty} rooms` : ""}`, amount: shown(baseStaySubtotal) }];
  if (extraGuestCount > 0) lines.push({ label: "Additional guests", note: `${extraGuestCount} x ${eventMoney(extraGuestRate, "TZS")} x ${nightWord}`, amount: shown(extraGuestSubtotal) });
  if (eventSaving > 0) lines.push({ label: "Event price", note: "Lower on the nights of the event", amount: `less ${shown(eventSaving)}`, less: true });
  if (entriesAmount > 0) lines.push({ label: runners.length === 1 ? "Entry" : "Entries", note: `${runners.length} for ${eventOffer!.title}`, amount: shown(entriesAmount) });
  if (includeTransport && transportFare !== null) lines.push({ label: "Ride", note: `${getVehicleTypeLabel(transportVehicleType)} to the property`, amount: shown(transportFare) });
  const rideOpen = includeTransport && (calculatingFare || transportOriginLat === null || transportOriginLng === null || transportFare === null);
  // Free cancellation ends 24 hours before check-in, as the policy says.
  const cancelBy = bookingData?.checkIn && !isNaN(Date.parse(bookingData.checkIn)) ? new Date(Date.parse(bookingData.checkIn) - 86_400_000) : null;

  return (
    <PayPage back={`/public/properties/${property.slug}`}>
      <PayTicket label="Your booking" status="idle" first={{ label: "Your stay", Icon: BedDouble, now: true }} bill={
        <Bill title={titleCase(property.title)} kind={[kind, place].filter(Boolean).join(" in ")} photo={property.primaryImage} direct Blank={BedDouble} facts={[{ Icon: Users, text: `${guestCount} ${guestCount === 1 ? "guest" : "guests"}` }, { Icon: BedDouble, text: roomWord }]}
          lines={lines} total={shown(finalTotal)} small={inShillings(finalTotal)} paid={false} foot={<ul className={css.logos} aria-label="Ways to pay">{PAY_LOGOS.map((logo) => <li key={logo.src}><Image src={logo.src} alt={logo.name} fill sizes="44px" /></li>)}</ul>} />
      }>
        <StayStrip checkIn={bookingData?.checkIn} checkOut={bookingData?.checkOut} nights={nights} status={availabilityState.status} message={availabilityState.message} inRef={checkInBtnRef} outRef={checkOutBtnRef}
          onIn={() => setCheckInPickerOpen(true)} onOut={() => setCheckOutPickerOpen(true)} party={{ adults: bookingData?.adults || 1, children: bookingData?.children || 0, pets: bookingData?.pets || 0 }} onParty={(party) => { if (bookingData) setBookingData({ ...bookingData, ...party }); }}
          tooMany={selectionCapacityExceeded ? `This room sleeps ${declaredCapacity * roomsQty}. Choose fewer guests or another room.` : null} />
        {checkInPickerOpen && (
          <>
            <div className="fixed inset-0 z-40 bg-black/30" onClick={() => setCheckInPickerOpen(false)} />
            <div className="fixed left-1/2 top-1/2 z-[200] -translate-x-1/2 -translate-y-1/2">
              <DatePicker
                selected={bookingData?.checkIn || undefined}
                onSelectAction={(s) => {
                  const date = Array.isArray(s) ? s[0] : s;
                  if (bookingData && date) {
                    let newCheckOut: string | null = bookingData.checkOut;
                    if (newCheckOut && new Date(newCheckOut) <= new Date(date)) newCheckOut = null;
                    setBookingData({ ...bookingData, checkIn: date, checkOut: newCheckOut ?? null });
                  }
                  setCheckInPickerOpen(false);
                }}
                onCloseAction={() => setCheckInPickerOpen(false)}
                allowRange={false}
              />
            </div>
          </>
        )}
        {checkOutPickerOpen && (
          <>
            <div className="fixed inset-0 z-40 bg-black/30" onClick={() => setCheckOutPickerOpen(false)} />
            <div className="fixed left-1/2 top-1/2 z-[200] -translate-x-1/2 -translate-y-1/2">
              <DatePicker
                selected={bookingData?.checkOut || undefined}
                initialViewDate={bookingData?.checkIn || undefined}
                onSelectAction={(s) => {
                  const date = Array.isArray(s) ? s[0] : s;
                  if (bookingData && date) {
                    if (bookingData.checkIn && new Date(date) <= new Date(bookingData.checkIn)) {
                      setError("Check-out date must be after check-in date");
                      setCheckOutPickerOpen(false);
                      return;
                    }
                    setError(null);
                    setBookingData({ ...bookingData, checkOut: date });
                  }
                  setCheckOutPickerOpen(false);
                }}
                onCloseAction={() => setCheckOutPickerOpen(false)}
                allowRange={false}
                minDate={
                  bookingData?.checkIn
                    ? (() => {
                        const d = new Date(bookingData.checkIn);
                        d.setDate(d.getDate() + 1);
                        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
                      })()
                    : undefined
                }
              />
            </div>
          </>
        )}

        <form className={css.sheet} onSubmit={handleSubmit}>
          <div className={css.head}><h1>Who is checking in?</h1>{detailsKept || prefilledFromAccount ? <p><Check aria-hidden />{detailsKept ? "Your details are kept" : "From your account"}</p> : null}</div>
          <GuestFields guest={{ name: guestName, phone: guestPhone, email: guestEmail, nationality, sex }} phoneGood={Boolean(normalizedPhoneForApi)} phoneWrong={phoneInlineError} emailGood={Boolean(normalizedEmailForApi) && isValidEmail(normalizedEmailForApi)} emailWrong={emailInlineError}
            onChange={(change) => {
              setError(null);
              if (change.name !== undefined) setGuestName(change.name);
              if (change.phone !== undefined) setGuestPhone(sanitizePhoneInput(change.phone));
              if (change.email !== undefined) setGuestEmail(change.email.replace(/\s+/g, ""));
              if (change.nationality !== undefined) setNationality(sanitizeNationalityInput(change.nationality));
              if (change.sex !== undefined) setSex(change.sex);
            }}
            onPhoneDone={() => { setPhoneTouched(true); const normalized = normalizeTzPhoneForApi(guestPhone); if (normalized) setGuestPhone(normalized); }} onEmailDone={() => setEmailTouched(true)} />

          {eventOffer ? (
            <div className={css.part}>
              <EventRunners offer={eventOffer} runners={runners} guests={guestCount} first={{ name: guestName, phone: guestPhone }} checked={runnersChecked}
                onChange={(next) => { setError(null); setRunners(next); keepRunners(runnersKey, next); }} />
            </div>
          ) : null}

          <div className={css.part}>
            {transportLocked ? (
              <div className={css.ride} data-off role="note"><i aria-hidden><Car /></i><p><b>No rides here yet</b>{transportGate?.reason || "Your stay books as normal. Plan your own way for now."}</p></div>
            ) : (
              <button type="button" role="switch" aria-checked={includeTransport} className={css.ride} onClick={() => { setError(null); setIncludeTransport((value) => !value); }}>
                <i aria-hidden><Car /></i><p><b>Add a ride to the property</b>{includeTransport ? "Its fare is added to your total" : "From your place, airport, bus or ferry"}</p><s aria-hidden />
              </button>
            )}
            {includeTransport && !transportLocked && (
              <div className="mt-5">
                {(() => {
                  // Seats per vehicle decide what fits this booking's group.
                  const vehicles = [
                    { value: "BODA" as TransportVehicleType, Icon: Bike, label: "Boda", seats: 1, fits: "1 rider, a small bag" },
                    { value: "BAJAJI" as TransportVehicleType, Icon: CarTaxiFront, label: "Bajaji", seats: 3, fits: "Up to 3, small bags" },
                    { value: "CAR" as TransportVehicleType, Icon: Car, label: "Car", seats: 4, fits: "Up to 4, 2 suitcases" },
                    { value: "XL" as TransportVehicleType, Icon: Bus, label: "XL / Van", seats: 7, fits: "Up to 7, big bags" },
                    { value: "PREMIUM" as TransportVehicleType, Icon: CarFront, label: "Premium", seats: 4, fits: "Up to 4, extra comfort" },
                  ];
                  const riders = Math.max(1, guestCount);
                  const propertyLat: number | null = property?.latitude ?? null;
                  const propertyLng: number | null = property?.longitude ?? null;
                  const bestFit: TransportVehicleType = riders <= 4 ? "CAR" : "XL";
                  // A live price per vehicle once the pickup is known (same calculator as the total).
                  const pickupReady =
                    transportOriginLat !== null && transportOriginLng !== null && propertyLat !== null && propertyLng !== null &&
                    (pickupMode !== "current" || currentPickupConfirmed);
                  const fareAt = (() => {
                    if (!(requiresArrivalInfo && arrivalDate)) return undefined;
                    const d = new Date(arrivalDate);
                    if (isNaN(d.getTime())) return undefined;
                    if (arrivalTimeHour) d.setHours(parseInt(arrivalTimeHour) || 0);
                    if (arrivalTimeMinute) d.setMinutes(parseInt(arrivalTimeMinute) || 0);
                    return d;
                  })();
                  const quote = (type: TransportVehicleType) => {
                    if (!pickupReady) return null;
                    try {
                      const f = calculateTransportFare(
                        { latitude: transportOriginLat!, longitude: transportOriginLng! },
                        { latitude: propertyLat!, longitude: propertyLng! },
                        property?.currency || "TZS",
                        fareAt,
                        type,
                      );
                      return f.distance > MAX_RIDE_KM ? null : f;
                    } catch {
                      return null;
                    }
                  };
                  const modes = [
                    { mode: "current" as const, icon: <Navigation className="h-4 w-4" />, title: "My location", desc: "Use GPS now" },
                    { mode: "arrival" as const, icon: <Plane className="h-4 w-4" />, title: "Arrival point", desc: "Airport, bus or ferry" },
                    { mode: "manual" as const, icon: <MapPin className="h-4 w-4" />, title: "An address", desc: "Search a place" },
                  ];
                  const resetPickup = () => {
                    setTransportOriginAddress("");
                    setTransportOriginLat(null);
                    setTransportOriginLng(null);
                    setTransportFare(null);
                    setCurrentPickupConfirmed(false);
                    setCurrentPickupNeedsConfirm(false);
                    setPickupPresetId("");
                  };
                  const pinSet = transportOriginLat !== null && transportOriginLng !== null;
                  const vehicle = vehicles.find((v) => v.value === transportVehicleType);
                  const step = (n: number, done: boolean, active: boolean) => (
                    <span
                      className={`relative z-10 hidden h-7 w-7 flex-none sm:flex items-center justify-center rounded-full text-[12px] font-bold ring-4 ring-white ${
                        done ? "bg-[#02665e] text-white" : active ? "bg-white text-[#02665e] ring-offset-0 [box-shadow:inset_0_0_0_2px_#02665e]" : "bg-[#eef8f5] text-[#566b65]"
                      }`}
                    >
                      {done ? <CheckCircle2 className="h-4 w-4" aria-hidden /> : n}
                    </span>
                  );

                  return (
                    <ol className="relative m-0 list-none space-y-5 p-0">
                      {/* Rail connecting the three steps */}
                      <span aria-hidden className="absolute bottom-3 left-[13px] top-3 hidden w-0.5 rounded-full bg-[#eef8f5] sm:block" />

                      {/* 1. Vehicle */}
                      <li className="relative flex gap-3">
                        {step(1, Boolean(transportVehicleType), !transportVehicleType)}
                        <div className="min-w-0 flex-1">
                          <div className="flex items-baseline justify-between gap-2">
                            <p className="m-0 text-[14px] font-semibold text-[#063f3a]"><span className="mr-2 inline-flex h-5 w-5 items-center justify-center rounded-full bg-[#02665e] align-[1px] text-[12.5px] font-bold text-white sm:hidden">1</span>Choose your ride</p>
                            <p className="m-0 text-[12.5px] text-[#566b65]">
                              For {riders} guest{riders === 1 ? "" : "s"}
                              {pickupReady ? null : <span className="hidden text-[#566b65] sm:inline"> · prices show once pickup is set</span>}
                            </p>
                          </div>
                          <div className="mt-2.5 grid grid-cols-1 gap-1.5 sm:grid-cols-2" role="radiogroup" aria-label="Vehicle type">
                            {vehicles.map((v) => {
                              const on = transportVehicleType === v.value;
                              // Over 7 guests the van stays bookable for the first group.
                              const tooSmall = v.seats < riders && !(riders > 7 && v.value === "XL");
                              const best = !tooSmall && v.value === bestFit;
                              const q = tooSmall ? null : quote(v.value);
                              return (
                                <button
                                  key={v.value}
                                  type="button"
                                  role="radio"
                                  aria-checked={on}
                                  aria-disabled={tooSmall}
                                  disabled={tooSmall}
                                  title={tooSmall ? `Fits ${v.seats}, you are ${riders}` : undefined}
                                  onClick={() => setTransportVehicleType(v.value)}
                                  className={`group box-border flex min-w-0 items-center gap-3 rounded-lg border border-solid px-3 py-2.5 text-left transition-colors ${
                                    tooSmall
                                      ? "cursor-not-allowed border-[#cfe3dc] bg-[#eef8f5] opacity-60"
                                      : on
                                        ? "border-[#02665e] bg-[#02665e]/[0.05]"
                                        : "border-[#cfe3dc] bg-white hover:border-[#02665e]/40 hover:bg-[#eef8f5]"
                                  }`}
                                >
                                  <span className={`grid h-9 w-9 flex-none place-items-center rounded-md ${on ? "bg-[#02665e] text-white" : "bg-[#02665e]/[0.08] text-[#02665e]"}`}>
                                    <v.Icon className="h-[18px] w-[18px]" strokeWidth={1.9} aria-hidden />
                                  </span>
                                  <span className="min-w-0 flex-1">
                                    <span className="flex items-center gap-1.5">
                                      <span className={`truncate text-[13.5px] font-semibold ${on ? "text-[#02665e]" : "text-[#063f3a]"}`}>{v.label}</span>
                                      {best ? <span className="flex-none rounded bg-[#dff2ec] px-1.5 py-px text-[12px] font-semibold text-[#02665e]">Best fit</span> : null}
                                    </span>
                                    <span className="block truncate text-[12.5px] text-[#566b65]">{tooSmall ? `Fits ${v.seats}, too small for ${riders}` : v.fits}</span>
                                  </span>
                                  <span className="flex-none text-right">
                                    {q ? (
                                      <>
                                        <span className="block text-[13px] font-semibold tabular-nums text-[#063f3a]">{q.total.toLocaleString("en-US")} <span className="text-[12.5px] font-medium text-[#566b65]">{q.currency}</span></span>
                                        <span className="block text-[12.5px] tabular-nums text-[#566b65]">about {q.estimatedTime} min</span>
                                      </>
                                    ) : null}
                                  </span>
                                  <span className={`grid h-4 w-4 flex-none place-items-center rounded-full border-2 border-solid ${on ? "border-[#02665e]" : "border-[#a9cfc3]"}`} aria-hidden>
                                    {on ? <span className="h-2 w-2 rounded-full bg-[#02665e]" /> : null}
                                  </span>
                                </button>
                              );
                            })}
                          </div>
                          {riders > 7 ? (
                            <p className="m-0 mt-2 flex items-start gap-1.5 text-[12px] text-amber-800">
                              <AlertCircle className="mt-px h-3.5 w-3.5 flex-none" aria-hidden />
                              {riders} guests is more than one van carries. Book the van for the first group; others can follow by their own transport.
                            </p>
                          ) : null}
                        </div>
                      </li>

                      {/* 2. Pickup */}
                      <li className={`relative flex gap-3 ${transportVehicleType ? "" : "opacity-50"}`}>
                        {step(2, pinSet, Boolean(transportVehicleType) && !pinSet)}
                        <div className="min-w-0 flex-1">
                          <p className="m-0 text-[14px] font-semibold text-[#063f3a]"><span className="mr-2 inline-flex h-5 w-5 items-center justify-center rounded-full bg-[#02665e] align-[1px] text-[12.5px] font-bold text-white sm:hidden">2</span>Where should we pick you up?</p>
                          {!transportVehicleType ? (
                            <p className="m-0 mt-1 text-[12.5px] text-[#566b65]">Choose a ride first.</p>
                          ) : (
                            <>
                              {/* Method tabs */}
                              <div className="mt-2.5 grid grid-cols-3 gap-2" role="radiogroup" aria-label="Pickup method">
                                {modes.map((m) => {
                                  const on = pickupMethodChosen && pickupMode === m.mode;
                                  return (
                                    <button
                                      key={m.mode}
                                      type="button"
                                      role="radio"
                                      aria-checked={on}
                                      onClick={() => {
                                        if (pickupMode !== m.mode) resetPickup();
                                        setPickupMode(m.mode);
                                        setPickupMethodChosen(true);
                                      }}
                                      className={`group relative box-border flex min-w-0 flex-col items-center gap-1 rounded-lg border border-solid px-1 py-2.5 text-center sm:gap-1.5 sm:rounded-lg sm:px-2 sm:py-3 transition-all sm:flex-row sm:items-center sm:gap-2.5 sm:px-3 sm:text-left ${
                                        on
                                          ? "border-[#02665e] bg-[#02665e]/[0.05]"
                                          : "border-[#cfe3dc] bg-white hover:border-[#02665e]/40 hover:bg-[#eef8f5]"
                                      }`}
                                    >
                                      <span
                                        className={`flex h-8 w-8 flex-none items-center justify-center rounded-lg transition-colors sm:h-9 sm:w-9 ${
                                          on ? "bg-[#02665e] text-white" : "bg-[#02665e]/10 text-[#02665e] group-hover:bg-[#02665e]/15"
                                        }`}
                                      >
                                        {m.icon}
                                      </span>
                                      <span className="min-w-0 sm:flex-1">
                                        <span className={`block truncate text-[12px] font-semibold sm:text-[13px] ${on ? "text-[#02665e]" : "text-[#063f3a]"}`}>{m.title}</span>
                                        <span className="hidden truncate text-[12.5px] text-[#566b65] sm:block">{m.desc}</span>
                                      </span>
                                      <span className={`absolute right-1.5 top-1.5 grid h-4 w-4 place-items-center rounded-full border-2 border-solid sm:static sm:flex-none ${on ? "border-[#02665e]" : "border-[#a9cfc3]"}`} aria-hidden>
                                        {on ? <span className="h-2 w-2 rounded-full bg-[#02665e]" /> : null}
                                      </span>
                                    </button>
                                  );
                                })}
                              </div>
                              {!pickupMethodChosen && (
                                <p className="m-0 mt-2 text-[12px] text-[#566b65]">Pick one to set where the driver meets you.</p>
                              )}

                              {pickupMethodChosen && (
                                <div className="mt-3 space-y-2.5">
                                  {pickupMode === "current" && (
                                    <>
                                      {!currentPickupConfirmed && !currentPickupNeedsConfirm && (
                                        <button
                                          type="button"
                                          onClick={handleGetLocation}
                                          disabled={calculatingFare}
                                          className="flex h-11 w-full items-center justify-center gap-2 rounded-lg border-0 bg-[#02665e] text-[14px] font-semibold text-white transition-colors hover:bg-[#014e47] disabled:cursor-not-allowed disabled:opacity-60"
                                        >
                                          <Navigation className="h-4 w-4" />
                                          {calculatingFare ? "Finding you" : "Use my current location"}
                                        </button>
                                      )}
                                      {currentPickupConfirmed && (
                                        /* Say where the driver will come, not just that GPS worked */
                                        <div className="flex items-center gap-3 rounded-lg border border-solid border-[#02665e]/30 bg-[#02665e]/[0.04] px-3 py-2.5">
                                          <span className="grid h-8 w-8 flex-none place-items-center rounded-md bg-[#02665e] text-white">
                                            <MapPin className="h-4 w-4" aria-hidden />
                                          </span>
                                          <span className="min-w-0 flex-1">
                                            <span className="block text-[12.5px] font-semibold text-[#02665e]">Pickup set</span>
                                            <span className="block truncate text-[13.5px] font-medium text-[#063f3a]" title={transportOriginAddress || undefined}>
                                              {transportOriginAddress.trim() ||
                                                (transportOriginLat !== null && transportOriginLng !== null
                                                  ? `${transportOriginLat.toFixed(4)}, ${transportOriginLng.toFixed(4)}`
                                                  : "Your current location")}
                                            </span>
                                          </span>
                                          <button
                                            type="button"
                                            onClick={resetPickup}
                                            className="inline-flex h-8 flex-none items-center gap-1 rounded-md border border-solid border-[#cfe3dc] bg-white px-2.5 text-[12px] font-semibold text-[#02665e] hover:bg-[#eef8f5]"
                                          >
                                            <Navigation className="h-3.5 w-3.5" aria-hidden />
                                            Redo
                                          </button>
                                        </div>
                                      )}
                                      {currentPickupNeedsConfirm && transportOriginAddress.trim() && (
                                        <div className="rounded-lg border border-solid border-[#cfe3dc] bg-[#eef8f5] p-3">
                                          <p className="m-0 text-[12px] font-semibold text-[#566b65]">Is this where you are?</p>
                                          <p className="m-0 mt-0.5 break-words text-[14px] text-[#063f3a]">{transportOriginAddress}</p>
                                          <div className="mt-2.5 grid grid-cols-2 gap-2">
                                            <button
                                              type="button"
                                              onClick={() => {
                                                setCurrentPickupConfirmed(true);
                                                setCurrentPickupNeedsConfirm(false);
                                              }}
                                              className="h-10 rounded-lg border-0 bg-[#02665e] text-[13px] font-semibold text-white hover:bg-[#014e47]"
                                            >
                                              Yes, pick me up here
                                            </button>
                                            <button
                                              type="button"
                                              onClick={() => {
                                                resetPickup();
                                                setPickupMode("manual");
                                                window.setTimeout(() => pickupAddressRef.current?.focus(), 0);
                                              }}
                                              className="h-10 rounded-lg border border-solid border-[#a9cfc3] bg-white text-[13px] font-semibold text-[#566b65] hover:bg-[#eef8f5]"
                                            >
                                              Type it instead
                                            </button>
                                          </div>
                                        </div>
                                      )}
                                    </>
                                  )}

                                  {pickupMode === "arrival" && (
                                    <>
                                      <button
                                        type="button"
                                        onClick={() => setLocationPickerOpen(true)}
                                        className="group box-border flex w-full items-center gap-3 rounded-lg border border-solid border-[#a9cfc3] bg-white px-3.5 py-3 text-left transition-colors hover:border-[#02665e]/50"
                                      >
                                        {pickupPresetId && TANZANIA_LOCATIONS.find((p) => p.id === pickupPresetId) ? (
                                          (() => {
                                            const preset = TANZANIA_LOCATIONS.find((p) => p.id === pickupPresetId)!;
                                            const Glyph = preset.category === "airport" ? Plane : preset.category === "bus_terminal" ? Bus : Ship;
                                            return (
                                              <>
                                                <span className="flex h-9 w-9 flex-none items-center justify-center rounded-md bg-[#02665e]/10 text-[#02665e]"><Glyph className="h-4 w-4" aria-hidden /></span>
                                                <span className="min-w-0 flex-1">
                                                  <span className="line-clamp-2 block text-[14px] font-semibold leading-snug text-[#063f3a] sm:truncate">{preset.label}</span>
                                                  <span className="block text-[12px] text-[#566b65]">
                                                    {preset.city}
                                                    {preset.iataCode ? ` · ${preset.iataCode}` : ""}
                                                  </span>
                                                </span>
                                                <span className="text-[12.5px] font-semibold text-[#02665e]">Change</span>
                                              </>
                                            );
                                          })()
                                        ) : (
                                          <>
                                            <span className="flex h-9 w-9 flex-none items-center justify-center rounded-lg bg-[#eef8f5] text-[#566b65]">
                                              <Plane className="h-4 w-4" />
                                            </span>
                                            <span className="min-w-0 flex-1 text-[14px] text-[#566b65]">Choose airport, bus terminal or ferry port</span>
                                            <span className="text-[12.5px] font-semibold text-[#02665e]">Browse</span>
                                          </>
                                        )}
                                      </button>
                                      <LocationPickerModal
                                        open={locationPickerOpen}
                                        selectedId={pickupPresetId}
                                        onSelectAction={(id) => handleSelectPickupPreset(id)}
                                        onCloseAction={() => setLocationPickerOpen(false)}
                                      />
                                    </>
                                  )}

                                  {pickupMode === "manual" && (
                                    <div className="flex gap-2">
                                      <span className="relative block min-w-0 flex-1">
                                        <MapPin className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#566b65]" aria-hidden />
                                        <input
                                          type="text"
                                          ref={pickupAddressRef}
                                          value={transportOriginAddress}
                                          onChange={(e) => setTransportOriginAddress(e.target.value)}
                                          onKeyDown={(e) => {
                                            if (e.key === "Enter") {
                                              e.preventDefault();
                                              handleGeocodePickupAddress();
                                            }
                                          }}
                                          placeholder="e.g. Mlimani City Mall, Dar es Salaam"
                                          className="box-border h-11 w-full rounded-lg border border-solid border-[#a9cfc3] bg-white pl-10 pr-3 text-[14px] outline-none transition focus:border-[#02665e] focus:ring-4 focus:ring-[#02665e]/10"
                                          required={includeTransport}
                                        />
                                      </span>
                                      <button
                                        type="button"
                                        onClick={handleGeocodePickupAddress}
                                        disabled={calculatingFare || !transportOriginAddress.trim()}
                                        className="h-11 flex-none rounded-lg border-0 bg-[#02665e] px-4 text-[14px] font-semibold text-white transition-colors hover:bg-[#014e47] disabled:cursor-not-allowed disabled:opacity-40"
                                      >
                                        {calculatingFare ? "Finding" : "Find"}
                                      </button>
                                    </div>
                                  )}

                                  {transportPickupError && (
                                    <p className="m-0 flex items-start gap-1.5 rounded-lg bg-rose-50 px-3 py-2 text-[12.5px] font-medium text-rose-700">
                                      <AlertCircle className="mt-px h-3.5 w-3.5 flex-none" />
                                      {transportPickupError}
                                    </p>
                                  )}
                                </div>
                              )}
                            </>
                          )}
                        </div>
                      </li>

                      {/* 3. Route: pickup → property */}
                      <li className={`relative flex gap-3 ${pinSet ? "" : "opacity-50"}`}>
                        {step(3, false, pinSet)}
                        <div className="min-w-0 flex-1">
                          <p className="m-0 text-[14px] font-semibold text-[#063f3a]"><span className="mr-2 inline-flex h-5 w-5 items-center justify-center rounded-full bg-[#02665e] align-[1px] text-[12.5px] font-bold text-white sm:hidden">3</span>Your route</p>
                          <div className="mt-2 box-border rounded-lg border border-solid border-[#cfe3dc] bg-[#eef8f5] p-3">
                            <div className="grid grid-cols-[16px_minmax(0,1fr)_auto] items-center gap-x-2.5 gap-y-1">
                              <span className="flex h-4 w-4 items-center justify-center">
                                <span className="h-2.5 w-2.5 rounded-full border-2 border-solid border-[#02665e] bg-white" />
                              </span>
                              <span className="min-w-0">
                                <span className="block text-[12.5px] font-semibold text-[#566b65]">Pickup</span>
                                <span className={`block truncate text-[13.5px] ${pinSet ? "font-medium text-[#063f3a]" : "text-[#566b65]"}`}>
                                  {pinSet ? transportOriginAddress || `${transportOriginLat!.toFixed(4)}, ${transportOriginLng!.toFixed(4)}` : "Not set yet"}
                                </span>
                              </span>
                              {pinSet ? (
                                <a
                                  href={`https://maps.google.com/?q=${transportOriginLat},${transportOriginLng}`}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="text-[12px] font-semibold text-[#02665e] no-underline hover:underline"
                                >
                                  Map
                                </a>
                              ) : (
                                <span />
                              )}
                              <span className="flex h-5 w-4 justify-center" aria-hidden>
                                <span className="h-full w-0 border-0 border-l-2 border-dotted border-[#a9cfc3]" />
                              </span>
                              <span className="col-span-2 text-[12.5px] text-[#566b65]">{vehicle ? `${vehicle.label} · ${vehicle.fits}` : ""}</span>
                              <span className="flex h-4 w-4 items-center justify-center">
                                <MapPin className="h-4 w-4 text-[#02665e]" aria-hidden />
                              </span>
                              <span className="col-span-2 min-w-0">
                                <span className="block text-[12.5px] font-semibold text-[#566b65]">Drop-off</span>
                                <span className="block truncate text-[13.5px] font-medium text-[#063f3a]">{titleCase(property.title) || "Your stay"}</span>
                              </span>
                            </div>
                          </div>
                        </div>
                      </li>
                    </ol>
                  );
                })()}

                {/* Arrival details: a boarding-pass style card */}
                {pickupMode === "current" ? (
                  <p className="m-0 mt-4 flex items-start gap-2 rounded-lg bg-[#eef8f5] px-3.5 py-2.5 text-[12.5px] text-[#566b65]">
                    <Info className="mt-px h-3.5 w-3.5 flex-none text-[#566b65]" />
                    <span>
                      Instant pickup needs no arrival details. Choose <span className="font-semibold text-[#063f3a]">Arrival point</span> for a timed airport, bus or ferry pickup.
                    </span>
                  </p>
                ) : (
                  (() => {
                    const kinds = [
                      { value: "FLIGHT", Icon: Plane, label: "Flight", num: "Flight no.", numPh: "e.g. PW 715", co: "Airline", coPh: "e.g. Precision Air", spot: "Terminal or gate", spotPh: "e.g. Terminal 3, arrivals hall" },
                      { value: "BUS", Icon: Bus, label: "Bus", num: "Bus no.", numPh: "e.g. T 123 ABC", co: "Bus company", coPh: "e.g. Kilimanjaro Express", spot: "Station or platform", spotPh: "e.g. Magufuli Bus Terminal, bay 5" },
                      { value: "TRAIN", Icon: TrainFront, label: "Train", num: "Train no.", numPh: "e.g. SGR 102", co: "Operator", coPh: "e.g. TRC SGR", spot: "Station or platform", spotPh: "e.g. Dodoma SGR station, platform 2" },
                      { value: "FERRY", Icon: Ship, label: "Ferry", num: "Vessel", numPh: "e.g. Kilimanjaro VI", co: "Operator", coPh: "e.g. Azam Marine", spot: "Port or dock", spotPh: "e.g. Zanzibar port, gate B" },
                      { value: "OTHER", Icon: MapPin, label: "Other", num: "Reference", numPh: "Any reference number", co: "Company", coPh: "Company name", spot: "Pickup spot", spotPh: "Describe where to meet" },
                    ] as const;
                    const kind = kinds.find((k) => k.value === arrivalType);
                    const input =
                      "box-border h-11 w-full min-w-0 rounded-lg border border-solid border-[#a9cfc3] bg-white px-3 text-[14px] font-medium text-[#063f3a] outline-none transition placeholder:font-normal placeholder:text-[#566b65] hover:border-[#02665e] focus:border-[#02665e] focus:ring-4 focus:ring-[#02665e]/10 disabled:cursor-not-allowed disabled:bg-[#eef8f5]";
                    const lbl = (text: string, required = false) => (
                      <span className="mb-1 block text-[12.5px] font-semibold text-[#566b65]">
                        {text}
                        {required && <span className="ml-0.5 text-rose-500">*</span>}
                      </span>
                    );
                    const time = arrivalTimeHour !== "" && arrivalTimeMinute !== "" ? `${arrivalTimeHour.padStart(2, "0")}:${arrivalTimeMinute.padStart(2, "0")}` : "";
                    const dateText = arrivalDate
                      ? new Date(arrivalDate).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric" })
                      : "";

                    return (
                      <div className="mt-6 border-0 border-t border-solid border-[#dfebe7] pt-5">
                        {/* Header strip */}
                        <div className="flex items-center justify-between gap-3">
                          <div className="flex min-w-0 items-center gap-2.5">
                            <span className="flex h-8 w-8 flex-none items-center justify-center rounded-lg bg-[#02665e] text-white">
                              <Plane className="h-4 w-4" aria-hidden />
                            </span>
                            <div className="min-w-0">
                              <p className="m-0 text-[14px] font-semibold text-[#063f3a]">Arrival details</p>
                              <p className="m-0 truncate text-[12px] text-[#566b65]">So your driver is there when you land or arrive</p>
                            </div>
                          </div>
                          <span
                            className={`flex-none rounded-md px-2 py-0.5 text-[12px] font-bold ${
                              requiresArrivalInfo ? "bg-rose-50 text-rose-600" : "bg-[#dff2ec] text-[#566b65]"
                            }`}
                          >
                            {requiresArrivalInfo ? "Required" : "Optional"}
                          </span>
                        </div>

                        <div className="mt-4 space-y-4">
                          {/* Arriving by */}
                          <div>
                            {lbl("Arriving by", requiresArrivalInfo)}
                            {arrivalTypeLocked ? (
                              <p className="m-0 inline-flex items-center gap-2 rounded-lg bg-[#02665e]/[0.07] px-3 py-2 text-[14px] font-semibold text-[#02665e]">
                                {kind ? <kind.Icon className="h-4 w-4" aria-hidden /> : <MapPin className="h-4 w-4" aria-hidden />}
                                {kind?.label ?? "Other"}
                                <span className="text-[12.5px] font-normal text-[#02665e]/70">set from your pickup point</span>
                              </p>
                            ) : (
                              <div className="grid grid-cols-5 gap-1.5" role="radiogroup" aria-label="Arriving by">
                                {kinds.map((k) => {
                                  const on = arrivalType === k.value;
                                  return (
                                    <button
                                      key={k.value}
                                      type="button"
                                      role="radio"
                                      aria-checked={on}
                                      onClick={() => setArrivalType(k.value)}
                                      className={`box-border flex min-w-0 flex-col items-center gap-0.5 rounded-lg border border-solid py-2 text-[12px] font-semibold transition ${
                                        on ? "border-[#02665e] bg-[#02665e]/[0.06] text-[#02665e]" : "border-[#cfe3dc] bg-white text-[#566b65] hover:border-[#02665e]/40"
                                      }`}
                                    >
                                      <k.Icon className="h-[18px] w-[18px]" aria-hidden />
                                      <span className="w-full truncate text-center">{k.label}</span>
                                    </button>
                                  );
                                })}
                              </div>
                            )}
                          </div>

                          {/* Ticket row: number + company */}
                          <div className="grid gap-3 sm:grid-cols-2">
                            <label className="block min-w-0">
                              {lbl(kind?.num ?? "Number")}
                              <input
                                type="text"
                                value={arrivalNumber}
                                onChange={(e) => setArrivalNumber(e.target.value.toUpperCase())}
                                disabled={!arrivalType}
                                placeholder={kind?.numPh ?? "Choose how you arrive first"}
                                className={`${input} font-mono tracking-wide`}
                              />
                            </label>
                            <label className="block min-w-0">
                              {lbl(kind?.co ?? "Company")}
                              <input
                                type="text"
                                value={transportCompany}
                                onChange={(e) => setTransportCompany(e.target.value)}
                                disabled={!arrivalType}
                                placeholder={kind?.coPh ?? "Choose how you arrive first"}
                                className={input}
                              />
                            </label>
                          </div>

                          {/* When */}
                          <div className="grid grid-cols-[minmax(0,1fr)_128px] gap-3">
                            <div className="relative min-w-0">
                              {lbl("Arrival date", requiresArrivalInfo)}
                              <button
                                ref={arrivalDateBtnRef}
                                type="button"
                                onClick={() => setArrivalDatePickerOpen(true)}
                                className={`${input} flex items-center gap-2 text-left`}
                              >
                                <Calendar className="h-4 w-4 flex-none text-[#02665e]" aria-hidden />
                                <span className={`truncate ${dateText ? "" : "font-normal text-[#566b65]"}`}>{dateText || "Pick a date"}</span>
                              </button>
                              {arrivalDatePickerOpen && (
                                <>
                                  {/* Centred popup: the card clips overflow, so the calendar must not open inside it */}
                                  <div className="fixed inset-0 z-[190] bg-black/30" onClick={() => setArrivalDatePickerOpen(false)} />
                                  <div className="fixed left-1/2 top-1/2 z-[200] -translate-x-1/2 -translate-y-1/2">
                                    <DatePicker
                                      selected={arrivalDate}
                                      onSelectAction={(s) => {
                                        const date = Array.isArray(s) ? s[0] : s;
                                        setArrivalDate(date || "");
                                        setArrivalDatePickerOpen(false);
                                      }}
                                      onCloseAction={() => setArrivalDatePickerOpen(false)}
                                      allowRange={false}
                                      minDate={new Date().toISOString().split("T")[0]}
                                    />
                                  </div>
                                </>
                              )}
                            </div>
                            <label className="block min-w-0">
                              {lbl("Time", requiresArrivalInfo)}
                              {/* Native time picker, stored as hour and minute */}
                              <input
                                type="time"
                                value={time}
                                onChange={(e) => {
                                  const [h = "", m = ""] = e.target.value.split(":");
                                  setArrivalTimeHour(h);
                                  setArrivalTimeMinute(m);
                                }}
                                required={requiresArrivalInfo}
                                className={`${input} tabular-nums`}
                              />
                            </label>
                          </div>

                          {/* Where exactly */}
                          <label className="block min-w-0">
                            {lbl(kind?.spot ?? "Pickup spot", requiresArrivalInfo)}
                            <span className="relative block">
                              <MapPin className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#566b65]" aria-hidden />
                              <input
                                type="text"
                                value={pickupLocation}
                                onChange={(e) => setPickupLocation(e.target.value)}
                                placeholder={kind?.spotPh ?? "Where should the driver meet you?"}
                                required={requiresArrivalInfo}
                                className={`${input} pl-9`}
                              />
                            </span>
                            <span className="mt-1 block text-[12px] text-[#566b65]">The more exact, the faster your driver finds you.</span>
                          </label>

                          {/* Live recap */}
                          {(arrivalNumber || dateText || time) && (
                            <p className="m-0 flex flex-wrap items-center gap-x-2 gap-y-1 rounded-lg bg-[#02665e]/[0.06] px-3 py-2 text-[12.5px] text-[#02665e]">
                              <CheckCircle2 className="h-3.5 w-3.5 flex-none" aria-hidden />
                              <span className="font-semibold">Driver will meet</span>
                              {arrivalNumber && <span className="font-mono">{arrivalNumber}</span>}
                              {dateText && <span>· {dateText}</span>}
                              {time && <span>· {time}</span>}
                            </p>
                          )}
                        </div>
                      </div>
                    );
                  })()
                )}

                {includeTransport && transportOriginLat !== null && transportOriginLng !== null && !!property && (!property.latitude || !property.longitude) && (
                  <div className="mt-4 flex items-start gap-3 rounded-lg bg-amber-50 px-3.5 py-3 ring-1 ring-inset ring-amber-200">
                    <span className="flex h-7 w-7 flex-none items-center justify-center rounded-lg bg-amber-100 text-amber-700">
                      <AlertCircle className="h-4 w-4" aria-hidden />
                    </span>
                    <div className="min-w-0 text-[12.5px] leading-snug text-amber-900">
                      <p className="m-0 font-semibold">Estimated fare</p>
                      <p className="m-0 mt-0.5 text-amber-800">
                        This property&apos;s map location isn&apos;t set yet, so the fare shown is the minimum base rate. Your driver confirms the final fare.
                      </p>
                    </div>
                  </div>
                )}

                {calculatingFare && transportFare === null && <p className={css.counting} role="status"><s aria-hidden />Working out your fare</p>}

                {transportFare !== null && (() => {
                  const hasCoords =
                    transportOriginLat !== null &&
                    transportOriginLng !== null &&
                    !!property &&
                    property.latitude !== null &&
                    property.longitude !== null;
                  const fareAt = arrivalDate
                    ? (() => {
                        const d = new Date(arrivalDate);
                        if (isNaN(d.getTime())) return undefined;
                        if (arrivalTimeHour) d.setHours(parseInt(arrivalTimeHour) || 0);
                        if (arrivalTimeMinute) d.setMinutes(parseInt(arrivalTimeMinute) || 0);
                        return d;
                      })()
                    : undefined;
                  const fareDetail = hasCoords
                    ? calculateTransportFare(
                        { latitude: transportOriginLat!, longitude: transportOriginLng!, address: transportOriginAddress },
                        { latitude: property!.latitude!, longitude: property!.longitude! },
                        currency, fareAt, transportVehicleType
                      )
                    : null;
                  const distKm = fareDetail ? fareDetail.distance : null;
                  const etaMin = fareDetail ? fareDetail.estimatedTime : null;
                  const surgeAmount = fareDetail ? Math.max(0, fareDetail.total - fareDetail.subtotal) : 0;
                  return (
                    <div className="box-border overflow-hidden rounded-lg border border-solid border-[#cfe3dc] bg-white">
                      {/* Header */}
                      <div className="flex items-center justify-between gap-3 border-0 border-b border-solid border-[#dfebe7] px-4 py-3">
                        <p className="m-0 text-[14px] font-semibold text-[#063f3a]">Your ride</p>
                        <div className="flex items-center gap-1.5">
                          <span className="inline-flex items-center gap-1 rounded-md bg-[#02665e]/10 px-2 py-1 text-[12.5px] font-semibold text-[#02665e]">
                            <Car className="h-3.5 w-3.5" aria-hidden />
                            {getVehicleTypeLabel(transportVehicleType)}
                          </span>
                          <span
                            className="inline-flex items-center gap-1 rounded-md bg-[#dff2ec] px-2 py-1 text-[12.5px] font-semibold text-[#02665e]"
                            title="This fare is set now and won't change on the day"
                          >
                            <ShieldCheck className="h-3.5 w-3.5" aria-hidden />
                            Price locked
                          </span>
                        </div>
                      </div>

                      {/* Route */}
                      <div className="px-4 py-3.5">
                        <div className="grid grid-cols-[18px_minmax(0,1fr)] gap-x-3">
                          <span className="flex justify-center pt-1">
                            <span className="box-border block h-3.5 w-3.5 rounded-full border-[3px] border-solid border-[#02665e] bg-white" aria-hidden />
                          </span>
                          <div className="min-w-0 pb-3">
                            <p className="m-0 text-[12.5px] font-semibold text-[#566b65]">Pickup</p>
                            <p className="m-0 truncate text-[14px] font-semibold text-[#063f3a]">{transportOriginAddress || "Your current location"}</p>
                          </div>
                          <span className="flex justify-center" aria-hidden>
                            <span className="-mt-2 mb-1 block h-full w-0 border-0 border-l-2 border-dashed border-[#a9cfc3]" />
                          </span>
                          <div className="min-w-0 pb-2">
                            {(distKm !== null || etaMin !== null) && (
                              <p className="m-0 inline-flex items-center gap-2 rounded-md bg-[#eef8f5] px-2 py-0.5 text-[12px] font-medium text-[#566b65]">
                                {distKm !== null && <span className="tabular-nums">{distKm < 10 ? distKm.toFixed(1) : Math.round(distKm)} km</span>}
                                {distKm !== null && etaMin !== null && <span className="text-[#566b65]">·</span>}
                                {etaMin !== null && <span>about {formatDuration(etaMin)}</span>}
                              </p>
                            )}
                          </div>
                          <span className="flex justify-center pt-1">
                            <MapPin className="h-4 w-4 text-[#02665e]" aria-hidden />
                          </span>
                          <div className="min-w-0">
                            <p className="m-0 text-[12.5px] font-semibold text-[#566b65]">Drop-off</p>
                            <p className="m-0 truncate text-[14px] font-semibold text-[#063f3a]">{titleCase(property.title) || "Your stay"}</p>
                            {property?.city && (
                              <p className="m-0 truncate text-[12px] text-[#566b65]">
                                {[property.city, property.district].map(softTitleCase).filter((v, i, a) => v && a.indexOf(v) === i).join(", ")}
                              </p>
                            )}
                          </div>
                        </div>
                      </div>

                      {/* Fare */}
                      <div className="border-0 border-t border-solid border-[#dfebe7] bg-[#eef8f5] px-4 py-3.5">
                        {fareDetail && (
                          <dl className="m-0 space-y-1.5 text-[13px]">
                            <div className="flex justify-between gap-3">
                              <dt className="text-[#566b65]">Base fare</dt>
                              <dd className="m-0 tabular-nums text-[#566b65]">{fareDetail.baseFare.toLocaleString()} {currency}</dd>
                            </div>
                            <div className="flex justify-between gap-3">
                              <dt className="text-[#566b65]">Distance</dt>
                              <dd className="m-0 tabular-nums text-[#566b65]">{fareDetail.distanceFare.toLocaleString()} {currency}</dd>
                            </div>
                            <div className="flex justify-between gap-3">
                              <dt className="text-[#566b65]">Travel time</dt>
                              <dd className="m-0 tabular-nums text-[#566b65]">{fareDetail.timeFare.toLocaleString()} {currency}</dd>
                            </div>
                            {surgeAmount > 0 && (
                              <div className="flex justify-between gap-3">
                                <dt className="text-amber-700">Busy hours ×{fareDetail.surgeMultiplier.toFixed(1)}</dt>
                                <dd className="m-0 tabular-nums text-amber-700">+{surgeAmount.toLocaleString()} {currency}</dd>
                              </div>
                            )}
                          </dl>
                        )}
                        <div className={`flex items-end justify-between gap-3 ${fareDetail ? "mt-3 border-0 border-t border-dashed border-[#cfe3dc] pt-3" : ""}`}>
                          <div>
                            <p className="m-0 text-[13px] font-bold text-[#063f3a]">Ride fare</p>
                            <p className="m-0 text-[12.5px] text-[#566b65]">Added to your booking total</p>
                          </div>
                          <p className="m-0 text-[22px] font-extrabold leading-none tabular-nums text-[#02665e]">
                            {transportFare.toLocaleString()}
                            <span className="ml-1 text-[12px] font-bold">{currency}</span>
                          </p>
                        </div>
                      </div>
                    </div>
                  );
                })()}
              </div>
            )}
          </div>

          {guestPaysElectricity(electricityRule) ? <ElectricityAgreement rule={electricityRule} accepted={electricityAccepted} onChange={(value) => { setElectricityAccepted(value); setError(null); }} /> : null}
          {error ? <div className={pay.note} role="alert"><CircleAlert aria-hidden /><p>{error}</p></div> : null}
          <div className={css.last}>
            <PayButton submit verb="Continue," amount={shown(finalTotal)} retry={false} wait={0} busy={submitting ? "Creating your booking" : null} ready={!selectionCapacityExceeded && !checking && !taken && !rideOpen}
              next={taken ? "Choose other dates to continue" : checking ? "Checking your dates" : selectionCapacityExceeded ? "Too many guests for this room" : rideOpen ? "Finish your ride, or switch it off" : "Next, choose how to pay"} />
            <p><ShieldCheck aria-hidden />{!cancelBy ? "Free cancellation up to 24 hours before check-in" : cancelBy.getTime() > Date.now() ? `Free cancellation until ${cancelBy.toLocaleString("en-GB", { timeZone: "Africa/Dar_es_Salaam", weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })} EAT` : "Check-in is within 24 hours, so free cancellation is over"}</p>
          </div>
        </form>
      </PayTicket>
      {accountNext ? <AccountStep next={accountNext} name={property.title ?? ""} onClose={() => setAccountNext(null)} /> : null}
    </PayPage>
  );
}
