"use client";

import React, { useState, useEffect, useRef, useSyncExternalStore, type CSSProperties } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowLeft, ArrowRight, BedDouble, BedSingle, Binoculars, Briefcase, Building, Building2, Bus, Calendar, Check, CheckCircle2, ChevronDown, Coffee, Gavel, GraduationCap, HeartHandshake, Hotel, House, HousePlus, ListChecks, MapPin, Megaphone, PartyPopper, PlaneLanding, Shapes, Sparkles, Sun, TentTree, TreePalm, TreePine, TriangleAlert, Trophy, Users, Wrench } from 'lucide-react';
import DatePicker from '@/components/ui/DatePicker';
import AccountStep from '@/components/booking/AccountStep';
import EventPicker from '@/components/groupstays/EventPicker';
import PassengerStep from '@/components/groupstays/PassengerStep';
import { Ask, BriefRail, Pick, PlaceFields, RoomLine, Stepper, placeLabel } from '@/components/groupstays/Parts';
import css from '@/components/groupstays/group-stays.module.css';
import { REGIONS as TZ_REGIONS } from '@/lib/tzRegions';
import { groupStayReturn, keepEventTrip } from '@/lib/eventTrip';
import { keepGroupList, takeGroupList } from '@/lib/groupStayList';
import { noteAct } from '@/lib/visitSteps';
import { eventReturn, goBackFromProperty } from '@/lib/propertyNavigation';
import { startRouteProgress } from '@/components/RouteProgress';
import { eventDays } from '@/lib/eventStays';
import { groupEventOptions, nightsFit, optionOfHref, type GroupEventOption } from '@/lib/groupEvents';
import { regionOfTown } from '@/lib/groupStayLink';
import { MAX_PEOPLE, passengerName, type Passenger } from '@/lib/passengerList';

const STEPS = [
  { label: 'Your group', title: 'Who is travelling, and where to?', sub: 'Only owners in your destination area will see this request.' },
  { label: 'The stay', title: 'Shape the stay', sub: 'Accommodation, people, rooms and dates, plus any extras.' },
  { label: 'Passenger list', title: 'Add your passenger list', sub: 'Optional. You can send the request without it.' },
  { label: 'Review', title: 'Review and send', sub: 'Check the brief, then send it to owners.' },
] as const;

const GROUP_TYPES = [
  { value: 'family', label: 'Family', Icon: House },
  { value: 'workers', label: 'Workers', Icon: Briefcase },
  { value: 'event', label: 'Event', Icon: PartyPopper },
  { value: 'students', label: 'Students', Icon: GraduationCap },
  { value: 'team', label: 'Team', Icon: Trophy },
  { value: 'safari_stay', label: 'Safari stay', Icon: Binoculars },
  { value: 'other', label: 'Other', Icon: Shapes },
] as const;

// Owners bid on the request, so the heading shows the three moves of a bid.
const BID_FLOW = [
  { Icon: Megaphone, title: 'You ask once' },
  { Icon: Gavel, title: 'Owners bid' },
  { Icon: CheckCircle2, title: 'You choose' },
] as const;

// The six most requested styles say what staying there is like.
const FEATURED_STAYS = [
  { value: 'hotel', label: 'Hotel', text: 'Reception, daily service, en-suite rooms', Icon: Hotel },
  { value: 'lodge', label: 'Lodge', text: 'Nature and safari settings, meals on site', Icon: TreePine },
  { value: 'guest_house', label: 'Guest house', text: 'Small, local and easy on the budget', Icon: House },
  { value: 'apartment', label: 'Apartment', text: 'Kitchens and living space, good for families', Icon: Building },
  { value: 'villa', label: 'Villa', text: 'A private house for the whole group', Icon: TreePalm },
  { value: 'hostel', label: 'Hostel', text: 'Shared dorms at the lowest price', Icon: BedSingle },
] as const;

// The less common styles stay one tap away.
const MORE_STAYS = [
  { value: 'homestay', label: 'Homestay', Icon: HeartHandshake },
  { value: 'bungalow', label: 'Bungalow', Icon: Sun },
  { value: 'cabin', label: 'Cabin', Icon: TentTree },
  { value: 'condo', label: 'Condo', Icon: Building2 },
  { value: 'townhouse', label: 'Townhouse', Icon: HousePlus },
  { value: 'house', label: 'House', Icon: House },
  { value: 'other', label: 'Other', Icon: Shapes },
] as const;

// Same values the API already stores; shown as a quality scale instead of a dropdown.
const HOTEL_TIERS = [
  { value: 'basic', label: 'Basic', stars: 1, text: 'Clean, simple rooms. Shared bathrooms are possible.' },
  { value: 'simple', label: 'Simple', stars: 2, text: 'Affordable private rooms with the basics covered.' },
  { value: 'moderate', label: 'Moderate', stars: 3, text: 'Comfortable en-suite rooms and reliable service.' },
  { value: 'high', label: 'High-end', stars: 4, text: 'Upscale rooms, good dining and extra amenities.' },
  { value: 'luxury', label: 'Luxury', stars: 5, text: 'Top-tier comfort, service and facilities.' },
] as const;

const EXTRAS = [
  { key: 'pickup', label: 'Airport pick-up', Icon: PlaneLanding },
  { key: 'transport', label: 'Transport', Icon: Bus },
  { key: 'meals', label: 'Meals', Icon: Coffee },
  { key: 'guide', label: 'Local guide', Icon: Users },
  { key: 'equipment', label: 'Equipment', Icon: Wrench },
] as const;

const titleCase = (v: string) => v.replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase());
import ComingSoonGate from './ComingSoonGate';

/** -- Service gate config --------------------------------------------------
 *  Set GATE_ENABLED to false when NoLSAF team is ready to open Group Stays.
 *  Nothing else needs to change — the modal simply won't appear.
 * ----------------------------------------------------------------------- */
// TEMP (testing): set back to `true` to restore the coming-soon gate before launch.
const GATE_ENABLED = false;
const GATE_LAUNCH_DATE = new Date('2026-06-25T00:00:00');

// Sending: when to say it is slow, and when to stop waiting for an answer.
const SLOW_AFTER_MS = 5_000;
const GIVE_UP_AFTER_MS = 45_000;

/** "6 to 8 Feb" */
const shortStay = (from: string, to: string) => {
  const day = (iso: string, month: boolean) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', ...(month ? { month: 'short' as const } : {}), timeZone: 'UTC' });
  return `${day(from, from.slice(0, 7) !== to.slice(0, 7))} to ${day(to, true)}`;
};
// The address does not change while the form is open.
const noChanges = () => () => {};

export default function GroupStaysCard({ onCloseAction }: { onCloseAction?: () => void }) {
  const DRAFT_KEY = 'groupStaysDraft.v1';
  // The link already filled in, in this tab: a refresh must not undo what the guest changed since.
  const LINK_KEY = 'groupStaysLink';
  const router = useRouter();
  // Opened from an event's page, so back leads there and says so.
  const fromEvent = useSyncExternalStore(noChanges, () => eventReturn(window.location.search), () => null);
  const [groupType, setGroupType] = useState<string>('');
  const [accommodationType, setAccommodationType] = useState<string>('');
  const [minHotelStarLabel, setMinHotelStarLabel] = useState<string>('');
  const [headcount, setHeadcount] = useState<number>(4);
  const [maleCount, setMaleCount] = useState<number>(2);
  const [femaleCount, setFemaleCount] = useState<number>(2);
  const [otherCount, setOtherCount] = useState<number>(0);
  const [checkInIso, setCheckInIso] = useState<string>('');
  const [checkOutIso, setCheckOutIso] = useState<string>('');
  const [roomSize, setRoomSize] = useState<number>(2);
  const [errors, setErrors] = useState<string[]>([]);
  const [hasSavedDraft, setHasSavedDraft] = useState<boolean>(false);
  const [draftNotice, setDraftNotice] = useState<string>('');

  // Coming-soon gate — only the open/close state lives here now
  const [showComingSoon, setShowComingSoon] = useState(false);

  // Use canonical TZ region/district data from `lib/tzRegions.ts`
  // `TZ_REGIONS` is an array of { id, name, districts }
  // Use `id` values for selects (stable for URLs/storage) and look up names when needed
  const getDistrictsFor = (regionId: string) => TZ_REGIONS.find(r => r.id === regionId)?.districts ?? [];
  const getRegionName = (id?: string | null) => id ? (TZ_REGIONS.find(r => r.id === id)?.name ?? id) : '';
  
  const [fromCountry, setFromCountry] = useState<string>('');
  const [fromRegion, setFromRegion] = useState<string>('');
  const [toRegion, setToRegion] = useState<string>('');
  const [toDistrict, setToDistrict] = useState<string>('');
  const [toWard, setToWard] = useState<string>('');
  const [toLocation, setToLocation] = useState<string>('');
  const [fromDistrict, setFromDistrict] = useState<string>('');
  // A listed event stands for the place: its key, the list, and whether the guest prefers to name the area.
  const [eventPick, setEventPick] = useState<string>('');
  const [eventList, setEventList] = useState<GroupEventOption[] | null>(null);
  const [byArea, setByArea] = useState<boolean>(false);
  const [fromWard, setFromWard] = useState<string>('');
  const [fromLocation, setFromLocation] = useState<string>('');

  // Countries list with EU as a special option
  const COUNTRIES = [
    { value: 'tanzania', label: 'Tanzania' },
    { value: 'eu', label: 'EU (European Union)' },
    { value: 'kenya', label: 'Kenya' },
    { value: 'uganda', label: 'Uganda' },
    { value: 'rwanda', label: 'Rwanda' },
    { value: 'burundi', label: 'Burundi' },
    { value: 'south-africa', label: 'South Africa' },
    { value: 'united-states', label: 'United States' },
    { value: 'united-kingdom', label: 'United Kingdom' },
    { value: 'canada', label: 'Canada' },
    { value: 'australia', label: 'Australia' },
    { value: 'india', label: 'India' },
    { value: 'china', label: 'China' },
    { value: 'japan', label: 'Japan' },
    { value: 'south-korea', label: 'South Korea' },
    { value: 'brazil', label: 'Brazil' },
    { value: 'mexico', label: 'Mexico' },
    { value: 'argentina', label: 'Argentina' },
    { value: 'egypt', label: 'Egypt' },
    { value: 'nigeria', label: 'Nigeria' },
    { value: 'ghana', label: 'Ghana' },
    { value: 'other', label: 'Other' },
  ];

  // Check if Tanzania is selected
  const isTanzaniaSelected = fromCountry === 'tanzania';

  const HOTEL_STAR_OPTIONS = [
    { value: '', label: 'Select rating' },
    { value: 'basic', label: 'Basic accommodations' },
    { value: 'simple', label: 'Simple and affordable' },
    { value: 'moderate', label: 'Moderate quality' },
    { value: 'high', label: 'High-end comfort' },
    { value: 'luxury', label: 'Luxury and exceptional service' },
  ] as const;

  const hotelStarLabelToNumber = (v: unknown): number | null => {
    const s = typeof v === 'string' ? v.trim().toLowerCase() : '';
    if (s === 'basic') return 1;
    if (s === 'simple') return 2;
    if (s === 'moderate') return 3;
    if (s === 'high') return 4;
    if (s === 'luxury') return 5;
    return null;
  };

  const hotelStarNumberToLabel = (n: unknown): string => {
    const num = Number(n);
    if (!Number.isFinite(num)) return '';
    if (num <= 1) return 'basic';
    if (num === 2) return 'simple';
    if (num === 3) return 'moderate';
    if (num === 4) return 'high';
    if (num >= 5) return 'luxury';
    return '';
  };

  // Calculate headcount from gender breakdown
  const calculatedHeadcount = maleCount + femaleCount + otherCount;
  // Update headcount when gender breakdown changes
  useEffect(() => {
    if (calculatedHeadcount > 0) {
      setHeadcount(calculatedHeadcount);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [maleCount, femaleCount, otherCount]);
  
  const [needsPrivateRoom, setNeedsPrivateRoom] = useState<boolean>(false);
  const [privateRoomCount, setPrivateRoomCount] = useState<number>(0);
  // The guests who sleep alone take a room each; the others share.
  const aloneCount = needsPrivateRoom ? Math.min(privateRoomCount, headcount) : 0;
  const roomsNeeded = aloneCount + Math.ceil((headcount - aloneCount) / (roomSize || 1));
  const [checkInPickerOpen, setCheckInPickerOpen] = useState(false);
  const [checkOutPickerOpen, setCheckOutPickerOpen] = useState(false);
  const [useDates, setUseDates] = useState<boolean>(true);
  const [currentStep, setCurrentStep] = useState<number>(1);
  const [showMoreStays, setShowMoreStays] = useState<boolean>(false);
  // Arrangements (Step 2)
  const [arrPickup, setArrPickup] = useState<boolean>(false);
  const [arrTransport, setArrTransport] = useState<boolean>(false);
  const [arrMeals, setArrMeals] = useState<boolean>(false);
  const [arrGuide, setArrGuide] = useState<boolean>(false);
  const [arrEquipment, setArrEquipment] = useState<boolean>(false);
  const [pickupLocation, setPickupLocation] = useState<string>('');
  const [pickupTime, setPickupTime] = useState<string>('');
  const [arrangementNotes, setArrangementNotes] = useState<string>('');
  const [roster, setRoster] = useState<Passenger[]>([]);
  // unknown: no answer came, so the request may or may not have arrived.
  const [sending, setSending] = useState<'idle' | 'sending' | 'slow' | 'sent' | 'unknown'>('idle');
  // Two very quick clicks arrive before the page has redrawn: this stops the second one.
  const inFlight = useRef(false);
  const busy = sending === 'sending' || sending === 'slow' || sending === 'sent';
  // Where to come back to, once the guest has an account to send from.
  const [accountNext, setAccountNext] = useState('');
  const keptList = useRef<Passenger[] | null>(null);
  const [showSuccess, setShowSuccess] = useState<boolean>(false);

  // Keep focus on the task: when the result screen replaces the form, scroll it
  // into view so the page doesn't appear to "jump to the footer".
  const successRef = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (showSuccess && successRef.current) {
      successRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }, [showSuccess]);

  const toIsoDate = (d: Date) => {
    const y = d.getUTCFullYear();
    const m = String(d.getUTCMonth() + 1).padStart(2, '0');
    const day = String(d.getUTCDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  };

  const addDaysIso = (iso: string, days: number) => {
    if (!iso) return '';
    const dt = new Date(iso);
    if (Number.isNaN(dt.getTime())) return '';
    dt.setUTCDate(dt.getUTCDate() + days);
    return toIsoDate(dt);
  };

  const isoDateToApiDateTime = (iso: string) => {
    if (!iso) return null;
    return `${iso}T00:00:00.000Z`;
  };

  const clearSavedDraft = () => {
    try {
      localStorage.removeItem(DRAFT_KEY);
    } catch {}
    setHasSavedDraft(false);
    setDraftNotice('Saved draft cleared.');
    window.setTimeout(() => setDraftNotice(''), 2500);
  };

  // Restore Step 1 + Step 2 draft (never restores roster)
  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      const raw = localStorage.getItem(DRAFT_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw) as any;
      if (!parsed || typeof parsed !== 'object') return;

      setGroupType(typeof parsed.groupType === 'string' ? parsed.groupType : '');
      setFromCountry(typeof parsed.fromCountry === 'string' ? parsed.fromCountry : '');
      setFromRegion(typeof parsed.fromRegion === 'string' ? parsed.fromRegion : '');
      setFromDistrict(typeof parsed.fromDistrict === 'string' ? parsed.fromDistrict : '');
      setFromWard(typeof parsed.fromWard === 'string' ? parsed.fromWard : '');
      setFromLocation(typeof parsed.fromLocation === 'string' ? parsed.fromLocation : '');
      setEventPick(typeof parsed.eventPick === 'string' ? parsed.eventPick : '');
      setByArea(parsed.byArea === true);
      setToRegion(typeof parsed.toRegion === 'string' ? parsed.toRegion : '');
      setToDistrict(typeof parsed.toDistrict === 'string' ? parsed.toDistrict : '');
      setToWard(typeof parsed.toWard === 'string' ? parsed.toWard : '');
      setToLocation(typeof parsed.toLocation === 'string' ? parsed.toLocation : '');

      setAccommodationType(typeof parsed.accommodationType === 'string' ? parsed.accommodationType : '');
      // Draft compatibility:
      // - new drafts store minHotelStarLabel (basic/simple/moderate/high/luxury)
      // - older drafts stored minHotelStar as a number (1-5)
      if (typeof parsed.minHotelStarLabel === 'string') {
        setMinHotelStarLabel(parsed.minHotelStarLabel);
      } else if (typeof parsed.minHotelStar === 'string') {
        setMinHotelStarLabel(parsed.minHotelStar);
      } else if (Number.isFinite(parsed.minHotelStar)) {
        setMinHotelStarLabel(hotelStarNumberToLabel(parsed.minHotelStar));
      } else {
        setMinHotelStarLabel('');
      }
      setMaleCount(Number.isFinite(parsed.maleCount) ? Math.max(0, Number(parsed.maleCount)) : 2);
      setFemaleCount(Number.isFinite(parsed.femaleCount) ? Math.max(0, Number(parsed.femaleCount)) : 2);
      setOtherCount(Number.isFinite(parsed.otherCount) ? Math.max(0, Number(parsed.otherCount)) : 0);
      setRoomSize(Number.isFinite(parsed.roomSize) ? Math.max(1, Number(parsed.roomSize)) : 2);
      setNeedsPrivateRoom(typeof parsed.needsPrivateRoom === 'boolean' ? parsed.needsPrivateRoom : false);
      setPrivateRoomCount(Number.isFinite(parsed.privateRoomCount) ? Math.max(0, Number(parsed.privateRoomCount)) : 0);
      setUseDates(typeof parsed.useDates === 'boolean' ? parsed.useDates : true);
      setCheckInIso(typeof parsed.checkInIso === 'string' ? parsed.checkInIso : '');
      setCheckOutIso(typeof parsed.checkOutIso === 'string' ? parsed.checkOutIso : '');

      setArrPickup(typeof parsed.arrPickup === 'boolean' ? parsed.arrPickup : false);
      setArrTransport(typeof parsed.arrTransport === 'boolean' ? parsed.arrTransport : false);
      setArrMeals(typeof parsed.arrMeals === 'boolean' ? parsed.arrMeals : false);
      setArrGuide(typeof parsed.arrGuide === 'boolean' ? parsed.arrGuide : false);
      setArrEquipment(typeof parsed.arrEquipment === 'boolean' ? parsed.arrEquipment : false);
      setPickupLocation(typeof parsed.pickupLocation === 'string' ? parsed.pickupLocation : '');
      setPickupTime(typeof parsed.pickupTime === 'string' ? parsed.pickupTime : '');
      setArrangementNotes(typeof parsed.arrangementNotes === 'string' ? parsed.arrangementNotes : '');

      const savedStep = Number.isFinite(parsed.currentStep) ? Number(parsed.currentStep) : 1;
      setCurrentStep(Math.min(2, Math.max(1, savedStep)));

      setHasSavedDraft(true);
      // "Book again" from the account page seeds this draft from the lapsed request
      const restored = parsed.rebook ? 'Filled from your earlier request. Pick new dates to continue.' : 'Your saved draft was restored.';
      setDraftNotice(restored);
      window.setTimeout(() => setDraftNotice((now) => (now === restored ? '' : now)), parsed.rebook ? 6000 : 3000);
    } catch {
      // If draft is corrupted, ignore it
      try { localStorage.removeItem(DRAFT_KEY); } catch {}
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // A link can carry the place, dates, people and kind of group, as Twiga's and the event pages' do. Runs after the
  // draft above, because what was just asked for beats what was saved.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    try {
      if (sessionStorage.getItem(LINK_KEY) === window.location.search && localStorage.getItem(DRAFT_KEY)) return;
    } catch { /* no storage: fill in from the link */ }
    const day = (key: string) => {
      const value = params.get(key) ?? '';
      return /^\d{4}-\d{2}-\d{2}$/.test(value) && value >= new Date().toISOString().slice(0, 10) ? value : '';
    };
    const region = TZ_REGIONS.find((r) => r.id === params.get('region'))?.id;
    const [checkIn, checkOut] = [day('checkIn'), day('checkOut')];
    // From an event page the list below picks that event; a link with only a place means the place.
    if (region || params.get('people')) { setEventPick(''); setByArea(!eventReturn(window.location.search)); }
    if (region) {
      setToRegion(region);
      setToDistrict(getDistrictsFor(region).find((d) => d === params.get('district')) ?? '');
      setToWard('');
      setToLocation('');
      setCurrentStep(1);
    } else if (params.get('people') && eventReturn(window.location.search)) {
      // The event's town is not one we can place: ask for it, never keep an older request's.
      setToRegion('');
      setToDistrict('');
      setToWard('');
      setToLocation('');
      setCurrentStep(1);
    }
    if (checkIn && checkOut > checkIn) {
      setUseDates(true);
      setCheckInIso(checkIn);
      setCheckOutIso(checkOut);
    }
    const kind = GROUP_TYPES.find((t) => t.value === params.get('type'))?.value;
    if (kind) setGroupType(kind);
    const people = /^\d{1,3}$/.test(params.get('people') ?? '') ? Number(params.get('people')) : 0;
    if (people > 0) {
      // The link says how many, not who: an even start, as the form's own, for the guest to correct.
      setMaleCount(Math.ceil(people / 2));
      setFemaleCount(Math.floor(people / 2));
      setOtherCount(0);
      // As many to a room as the page before counted, so its number of rooms stays the same here.
      if (/^[1-4]$/.test(params.get('share') ?? '')) setRoomSize(Number(params.get('share')));
      setDraftNotice(`${people} people filled in. Set who they are in the next step.`);
      window.setTimeout(() => setDraftNotice(''), 8000);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Back from signing in: the names return and the review opens again. The ref holds them if this effect runs twice.
  useEffect(() => {
    keptList.current ??= takeGroupList();
    if (!keptList.current) return;
    setRoster(keptList.current);
    setCurrentStep(4);
    setDraftNotice('Everything is as you left it. You can send it now.');
    const t = window.setTimeout(() => setDraftNotice(''), 6000);
    return () => window.clearTimeout(t);
  }, []);

  // Autosave Step 1 + Step 2 fields only (never saves roster)
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const t = window.setTimeout(() => {
      try {
        const draft = {
          currentStep: Math.min(2, Math.max(1, currentStep)),

          // Step 1
          groupType,
          fromCountry,
          fromRegion,
          fromDistrict,
          fromWard,
          fromLocation,
          toRegion,
          toDistrict,
          toWard,
          toLocation,
          eventPick,
          byArea,

          // Step 2
          accommodationType,
          minHotelStarLabel,
          maleCount,
          femaleCount,
          otherCount,
          roomSize,
          needsPrivateRoom,
          privateRoomCount,
          useDates,
          checkInIso,
          checkOutIso,
          arrPickup,
          arrTransport,
          arrMeals,
          arrGuide,
          arrEquipment,
          pickupLocation,
          pickupTime,
          arrangementNotes,
        };

        localStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
        setHasSavedDraft(true);
        sessionStorage.setItem(LINK_KEY, window.location.search);
        // The event page shows the same group and nights when the guest goes back to it.
        const event = eventReturn(window.location.search);
        if (event) keepEventTrip(event, { people: maleCount + femaleCount + otherCount, ...(useDates && checkInIso && checkOutIso ? { checkIn: checkInIso, checkOut: checkOutIso } : {}) });
      } catch {
        // ignore quota/unavailable storage
      }
    }, 450);

    return () => window.clearTimeout(t);
  }, [
    currentStep,
    groupType,
    fromCountry,
    fromRegion,
    fromDistrict,
    fromWard,
    fromLocation,
    toRegion,
    toDistrict,
    toWard,
    toLocation,
    eventPick,
    byArea,
    accommodationType,
    minHotelStarLabel,
    maleCount,
    femaleCount,
    otherCount,
    roomSize,
    needsPrivateRoom,
    privateRoomCount,
    useDates,
    checkInIso,
    checkOutIso,
    arrPickup,
    arrTransport,
    arrMeals,
    arrGuide,
    arrEquipment,
    pickupLocation,
    pickupTime,
    arrangementNotes,
  ]);

  // Everyone who comes from an event page chooses an event, as every group of the kind "Event" does.
  const wantsEvent = !byArea && (groupType === 'event' || Boolean(fromEvent));
  useEffect(() => {
    if (!wantsEvent || eventList) return;
    let live = true;
    fetch('/api/public/event-stays')
      .then((res) => (res.ok ? res.json() : null))
      .catch(() => null)
      .then((data) => {
        if (live) setEventList(groupEventOptions(Array.isArray(data?.items) ? data.items : [], new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Dar_es_Salaam' })));
      });
    return () => { live = false; };
  }, [wantsEvent, eventList]);
  // No events to list: the area is asked for instead.
  const byEvent = wantsEvent && (!eventList || eventList.length > 0);
  const pickedEvent = byEvent ? eventList?.find((o) => o.key === (eventPick || optionOfHref(eventList, fromEvent)?.key)) ?? null : null;
  const pickEvent = (option: GroupEventOption) => {
    setEventPick(option.key);
    if (!nightsFit({ checkIn: checkInIso, checkOut: checkOutIso }, option)) {
      setUseDates(true);
      setCheckInIso(option.nights.checkIn);
      setCheckOutIso(option.nights.checkOut);
    }
  };
  // Where the group goes: the event's town when it is a region or district we know.
  const eventTown = pickedEvent ? regionOfTown(pickedEvent.region, TZ_REGIONS) : null;
  const nameArea = () => {
    setByArea(true);
    if (eventTown) { setToRegion(eventTown.region); setToDistrict(eventTown.district ?? ''); setToWard(''); setToLocation(''); }
  };

  const collectValidationErrors = (opts?: { upToStep?: number }) => {
    const upToStep = opts?.upToStep ?? 4;
    const e: string[] = [];

    // Step 1 required fields
    if (upToStep >= 1) {
      if (!groupType) e.push('Group type is required.');
      if (!fromCountry) e.push('Country is required.');
      if (byEvent) {
        if (!pickedEvent) e.push('Choose the event you are going to.');
      } else {
        if (!toRegion) e.push('Destination region is required.');
        if (!toDistrict) e.push('Destination district is required.');
      }

      // If Tanzania is selected, origin region is required
      if (isTanzaniaSelected && !fromRegion) e.push('Region is required when Tanzania is selected.');
    }

    // Step 2 required fields
    if (upToStep >= 2) {
      if (!accommodationType) e.push('Accommodation type is required.');
      if (accommodationType === 'hotel' && !hotelStarLabelToNumber(minHotelStarLabel)) e.push('Hotel rating is required when accommodation type is Hotel.');
      if (calculatedHeadcount < 1) e.push('Add at least one person.');
      if (calculatedHeadcount > MAX_PEOPLE) e.push(`A group can have up to ${MAX_PEOPLE.toLocaleString('en-US')} people.`);
      if (roster.length > MAX_PEOPLE) e.push('The passenger list is too long.');
      if (needsPrivateRoom && (!privateRoomCount || privateRoomCount < 1)) e.push('Please specify how many private rooms are needed.');
      if (useDates && (!checkInIso || !checkOutIso)) e.push('Please select check-in and check-out dates.');
      if (checkInIso && checkOutIso && new Date(checkInIso) >= new Date(checkOutIso)) e.push('Check-out must be after check-in.');
    }

    return e;
  };

  // Check if all required fields are filled
  const isFormComplete = () => {
    // Step 1: Required fields
    if (!groupType) return false;
    if (!fromCountry) return false;
    if (byEvent ? !pickedEvent : !toRegion || !toDistrict) return false;
    
    // If Tanzania is selected, origin region is required
    if (isTanzaniaSelected && !fromRegion) return false;
    
    // Step 2: Accommodation type required
    if (!accommodationType) return false;

    // If Hotel is selected, rating is required
    if (accommodationType === 'hotel' && !hotelStarLabelToNumber(minHotelStarLabel)) return false;
    
    // Headcount must be at least 1 (default is 4, so this is usually satisfied)
    if (!headcount || headcount < 1) return false;
    
    // If private rooms are needed, count must be specified
    if (needsPrivateRoom && (!privateRoomCount || privateRoomCount < 1)) return false;
    
    // If using dates, both check-in and check-out must be selected
    if (useDates && (!checkInIso || !checkOutIso)) return false;
    
    return true;
  };

  // A mistake that has been put right disappears at once; the others stay.
  const checked = useRef(0);
  useEffect(() => {
    if (!checked.current) return;
    const open = collectValidationErrors({ upToStep: checked.current });
    setErrors((now) => (now.some((e) => !open.includes(e)) ? now.filter((e) => open.includes(e)) : now));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [groupType, fromCountry, fromRegion, toRegion, toDistrict, eventPick, byArea, accommodationType, minHotelStarLabel, calculatedHeadcount, needsPrivateRoom, privateRoomCount, useDates, checkInIso, checkOutIso]);

  const validate = () => {
    const e = collectValidationErrors();
    setErrors(e);
    return e.length === 0;
  };

  const validateUpToStep = (upToStep: number) => {
    const e = collectValidationErrors({ upToStep });
    checked.current = e.length ? upToStep : 0;
    setErrors(e);
    return e.length === 0;
  };

  const _handleCreate = async () => {
    if (inFlight.current || !validate()) return;
    inFlight.current = true;

    setSending('sending');
    setErrors([]);
    const stop = new AbortController();
    const slow = window.setTimeout(() => setSending('slow'), SLOW_AFTER_MS);
    const giveUp = window.setTimeout(() => stop.abort(), GIVE_UP_AFTER_MS);
    
    const payload = {
      groupType,
      fromCountry: fromCountry || null,
      fromRegion: isTanzaniaSelected ? fromRegion : null,
      fromDistrict: isTanzaniaSelected ? fromDistrict : null,
      fromWard: isTanzaniaSelected ? fromWard : null,
      fromLocation: isTanzaniaSelected ? fromLocation : null,
      ...(pickedEvent
        ? { event: { slug: pickedEvent.slug, city: pickedEvent.city }, toRegion: eventTown?.region ?? pickedEvent.region, toDistrict: eventTown?.district ?? null }
        : { toRegion, toDistrict, toWard, toLocation }),
      accommodationType,
      minHotelStarLabel: accommodationType === 'hotel' ? (minHotelStarLabel || null) : null,
      headcount: calculatedHeadcount,
      maleCount: maleCount > 0 ? maleCount : null,
      femaleCount: femaleCount > 0 ? femaleCount : null,
      otherCount: otherCount > 0 ? otherCount : null,
      needsPrivateRoom,
      privateRoomCount,
      checkin: useDates ? isoDateToApiDateTime(checkInIso) : null,
      checkout: useDates ? isoDateToApiDateTime(checkOutIso) : null,
      useDates,
      roomSize,
      roomsNeeded,
      arrangements: {
        pickup: arrPickup,
        transport: arrTransport,
        meals: arrMeals,
        guide: arrGuide,
        equipment: arrEquipment,
        pickupLocation: pickupLocation || null,
        pickupTime: pickupTime ? formatTimeTo12(pickupTime) : null,
        notes: arrangementNotes || null,
      },
      roster,
    };
    
    try {
      // Make API request to create group booking
      const response = await fetch('/api/group-bookings', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: stop.signal,
      });
      const data = await response.json().catch(() => null);

      if (!response.ok) {
        if (response.status === 401) {
          // The request belongs to an account: ask for it, then come back to this review with everything in place.
          keepGroupList(roster);
          setSending('idle');
          setAccountNext(groupStayReturn(window.location.search));
          return;
        }
        // Not our own answer (a gateway gave up): the request may still have arrived.
        if (!data && response.status >= 500) return setSending('unknown');
        setSending('idle');
        noteAct('TROUBLE', 'NOT_BOOKED');
        setErrors(response.status === 400 && Array.isArray(data?.details)
          ? [...new Set<string>(data.details.map((err: any) => String(err.message)))].slice(0, 5)
          : [data?.error || 'We could not send your request. Please try again.']);
        return;
      }

      try { localStorage.removeItem(DRAFT_KEY); } catch {}
      setHasSavedDraft(false);
      noteAct('SENT', 'Group stay');
      // The line runs to its end, then opens into the next screen.
      setSending('sent');
      if (!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) await new Promise((done) => window.setTimeout(done, 420));
      setSending('idle');
      setShowSuccess(true);
    } catch {
      // The connection was lost or took too long. Unless the guest is offline, the request may have arrived.
      if (navigator.onLine === false) {
        setSending('idle');
        setErrors(['You are offline. Check your connection, then send again.']);
      } else setSending('unknown');
    } finally {
      inFlight.current = false;
      window.clearTimeout(slow);
      window.clearTimeout(giveUp);
    }
  };


  const recommendRoomSize = (type: string, count: number) => {
    // Simple heuristics for recommendations
    const c = Math.max(0, Number(count) || 0);
    // if accommodation is dorm-style prefer larger rooms
    if (accommodationType === 'dorm' || accommodationType === 'hostel') {
      if (c >= 40) return 6;
      if (c >= 20) return 4;
      return 3;
    }
    switch (type) {
      case 'students':
        if (c >= 40) return 4;
        if (c >= 12) return 3;
        return 2;
      case 'workers':
        if (c >= 20) return 4;
        if (c >= 8) return 3;
        return 2;
      case 'family':
        return 2;
      case 'event':
        if (c >= 50) return 4;
        if (c >= 20) return 3;
        return 2;
      default:
        return 2;
    }
  };

  /* RecommendationBadge removed per request: no automatic recommendations shown */

  const formatTimeTo12 = (t?: string) => {
    if (!t) return '';
    // t expected in "HH:MM" (24-hour) format from input[type=time]
    const [hh, mm] = t.split(':');
    const H = Number(hh || '0');
    const M = mm || '00';
    const meridiem = H >= 12 ? 'PM' : 'AM';
    const hour12 = H % 12 === 0 ? 12 : H % 12;
    return `${String(hour12).padStart(2, '0')}:${M} ${meridiem}`;
  };
  const pickStay = (value: string) => {
    setAccommodationType(value);
    if (value !== 'hotel') setMinHotelStarLabel('');
  };
  // A restored draft with a less common style opens the "more types" row.
  useEffect(() => {
    if (accommodationType && !FEATURED_STAYS.some((f) => f.value === accommodationType)) setShowMoreStays(true);
  }, [accommodationType]);

  // Twiga's button never covers Back or Continue: whenever the two would meet, it stands above them.
  const footRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const root = document.documentElement;
    const clear = () => { delete root.dataset.stickyBar; root.style.removeProperty('--sticky-bar-lift'); };
    const lift = () => {
      const foot = footRef.current?.getBoundingClientRect();
      const h = window.innerHeight;
      if (!foot || foot.top > h || foot.bottom < h - 150 || foot.right < window.innerWidth - 180) return clear();
      root.dataset.stickyBar = 'always';
      root.style.setProperty('--sticky-bar-lift', `${Math.round(h - foot.top)}px`);
    };
    lift();
    const grown = new ResizeObserver(lift);
    if (footRef.current?.parentElement) grown.observe(footRef.current.parentElement);
    // Capture: the page itself may scroll inside another box.
    window.addEventListener('scroll', lift, { passive: true, capture: true });
    window.addEventListener('resize', lift);
    return () => { grown.disconnect(); window.removeEventListener('scroll', lift, { capture: true }); window.removeEventListener('resize', lift); clear(); };
  }, [showSuccess]);

  // Steps differ in height, so after a step change bring the new step's heading
  // into view; otherwise the page stays at the old scroll position (often the footer).
  // Only user navigation scrolls: restoring a draft on load must not move the page.
  const stepHeadingRef = useRef<HTMLDivElement | null>(null);
  const scrollOnStepChange = useRef(false);
  useEffect(() => {
    if (!scrollOnStepChange.current) return;
    scrollOnStepChange.current = false;
    const el = stepHeadingRef.current;
    if (!el) return;
    const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    el.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'start' });
  }, [currentStep]);

  const goToStep = (step: number) => {
    setErrors([]);
    setSending('idle');
    scrollOnStepChange.current = true;
    setCurrentStep(step);
  };

  // Going back is always allowed; going forward validates the steps in between.
  const jumpTo = (step: number) => {
    if (busy || step === currentStep) return;
    if (step < currentStep || validateUpToStep(step - 1)) goToStep(step);
  };

  const goBack = () => {
    // The last change may be younger than the autosave.
    if (fromEvent) keepEventTrip(fromEvent, { people: calculatedHeadcount, ...(useDates && checkInIso && checkOutIso ? { checkIn: checkInIso, checkOut: checkOutIso } : {}) });
    startRouteProgress();
    goBackFromProperty((href) => router.replace(href));
  };

  const groupTypeLabel = GROUP_TYPES.find((g) => g.value === groupType)?.label ?? '';
  const countryLabel = COUNTRIES.find((c) => c.value === fromCountry)?.label ?? '';
  const hotelLabel = HOTEL_STAR_OPTIONS.find((o) => o.value === minHotelStarLabel && o.value)?.label ?? '';
  // One or two short lines per finished step, shown under it in the rail.
  const accommodationLabel = accommodationType ? `${titleCase(accommodationType)}${hotelLabel ? `, ${hotelLabel.toLowerCase()}` : ''}` : '';
  const railSummaries: string[][] = [
    [
      groupTypeLabel ? `${groupTypeLabel}${countryLabel ? ` from ${countryLabel}` : ''}` : '',
      byEvent ? (pickedEvent ? `${pickedEvent.name}, ${pickedEvent.region}` : '') : toRegion ? [toDistrict, getRegionName(toRegion)].filter(Boolean).map(placeLabel).join(', ') : '',
    ].filter(Boolean),
    [
      accommodationLabel,
      accommodationType ? (roomSize === 1 ? 'A room each' : `${roomSize} to a room`) : '',
    ].filter(Boolean),
    [roster.length ? `${roster.length} ${roster.length === 1 ? 'name' : 'names'}` : 'No names yet'],
    [],
  ];

  const nights = checkInIso && checkOutIso ? Math.max(0, Math.round((new Date(checkOutIso).getTime() - new Date(checkInIso).getTime()) / 86400000)) : 0;
  const dayLabel = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
  const tierAt = HOTEL_TIERS.findIndex((t) => t.value === minHotelStarLabel);
  const stayText = [...FEATURED_STAYS].find((s) => s.value === accommodationType);
  const suggested = recommendRoomSize(groupType, headcount);
  const extras: Record<(typeof EXTRAS)[number]['key'], [boolean, React.Dispatch<React.SetStateAction<boolean>>]> = {
    pickup: [arrPickup, setArrPickup], transport: [arrTransport, setArrTransport], meals: [arrMeals, setArrMeals], guide: [arrGuide, setArrGuide], equipment: [arrEquipment, setArrEquipment],
  };
  const chosenExtras = EXTRAS.filter((x) => extras[x.key][0]);
  const place = (region: string, ...rest: string[]) => [...rest.filter(Boolean).reverse(), getRegionName(region)].filter(Boolean).map(placeLabel).join(', ');

  // The list is longer than the group: the group follows it, split as the list says when it says so.
  const groupFromList = (list: Passenger[]) => {
    const male = list.filter((p) => p.gender === 'Male').length, female = list.filter((p) => p.gender === 'Female').length;
    const known = male + female === list.length;
    setMaleCount(known ? male : Math.ceil(list.length / 2));
    setFemaleCount(known ? female : Math.floor(list.length / 2));
    setOtherCount(0);
  };

  if (showSuccess) {
    return (
      <section ref={successRef} className={css.page} aria-labelledby="group-stays-success">
        <div className={css.sheet}>
          <div className={css.sent}>
            <div className={css.scene} aria-hidden>
              <i className={css.wave} /><i className={css.wave} />
              {[[4, 12], [34, 80], [172, 80], [202, 12]].map(([left, top], i) => <span key={left} className={css.home} style={{ left, top, '--n': i } as CSSProperties}><House /></span>)}
              <span className={css.hub}><Check strokeWidth={3} /></span>
            </div>
            <h2 id="group-stays-success">Your request is on its way</h2>
            <p>{calculatedHeadcount} {calculatedHeadcount === 1 ? 'person' : 'people'}, {roomsNeeded} {roomsNeeded === 1 ? 'room' : 'rooms'}. Offers from owners appear in My Group Stays, and we tell you when they are ready.</p>
            <ol className={css.next}>
              {BID_FLOW.map(({ Icon, title }) => <li key={title}><span><Icon aria-hidden /></span>{title}</li>)}
            </ol>
            <div className={css.acts}>
              {fromEvent ? <button type="button" onClick={goBack} className={css.plain}><ArrowLeft aria-hidden />Back to the event</button> : null}
              <Link href="/account/group-stays" onClick={() => onCloseAction?.()} className={css.solid}>My Group Stays<ArrowRight aria-hidden /></Link>
            </div>
          </div>
        </div>
      </section>
    );
  }

  const briefRows = [
    { Icon: MapPin, step: 1, small: `${groupTypeLabel} from ${isTanzaniaSelected ? place(fromRegion, fromDistrict) || 'Tanzania' : countryLabel}`, main: pickedEvent ? pickedEvent.name : place(toRegion, toDistrict, toWard, toLocation), more: pickedEvent ? [pickedEvent.venue, pickedEvent.region, eventDays({ ...pickedEvent, expected: null })].filter(Boolean).join(' · ') : '' },
    { Icon: Calendar, step: 2, small: 'When', main: !useDates ? 'Flexible dates' : `${dayLabel(checkInIso || checkOutIso)} to ${dayLabel(checkOutIso || checkInIso)}`, more: useDates && nights ? `${nights} ${nights === 1 ? 'night' : 'nights'}` : '' },
    { Icon: BedDouble, step: 2, small: accommodationLabel, main: `${calculatedHeadcount} ${calculatedHeadcount === 1 ? 'person' : 'people'} in ${roomsNeeded} ${roomsNeeded === 1 ? 'room' : 'rooms'}`, more: [[maleCount && `${maleCount} male`, femaleCount && `${femaleCount} female`, otherCount && `${otherCount} other`].filter(Boolean).join(', '), roomSize === 1 ? 'a room each' : `${roomSize} to a room`, needsPrivateRoom ? `${privateRoomCount} private` : ''].filter(Boolean).join(' · ') },
    { Icon: Sparkles, step: 2, small: 'Included in the offers', main: chosenExtras.map((x) => x.label).join(', ') || 'Rooms only', more: [arrPickup ? [pickupLocation, formatTimeTo12(pickupTime)].filter(Boolean).join(', ') : '', arrangementNotes].filter(Boolean).join(' · ') },
    { Icon: ListChecks, step: 3, small: 'Passenger list', main: roster.length ? `${roster.length} ${roster.length === 1 ? 'name' : 'names'}` : 'No names yet', more: roster.length ? `${roster.slice(0, 3).map(passengerName).join(', ')}${roster.length > 3 ? ` and ${roster.length - 3} more` : ''}` : 'You can send without them.' },
  ];

  return (
    <section className={css.page} aria-labelledby="group-stays-heading">
      <ComingSoonGate enabled={GATE_ENABLED} open={showComingSoon} onClose={() => setShowComingSoon(false)} serviceName="Group Stays" launchDate={GATE_LAUNCH_DATE} />

      <div className={css.sheet}>
        <div className={css.top}>
          {fromEvent
            ? <button type="button" onClick={goBack} className={css.back}><ArrowLeft aria-hidden />Back to the event</button>
            : <Link href="/public" onClick={() => onCloseAction?.()} className={css.back}><ArrowLeft aria-hidden />Home</Link>}
          <div>
            <h1 id="group-stays-heading">One request for your whole group</h1>
            <p>Tell us once. Owners send their best offers and you pick one.</p>
          </div>
          <ol className={css.moves}>
            {BID_FLOW.map(({ Icon, title }) => <li key={title}><span><Icon aria-hidden /></span>{title}</li>)}
          </ol>
        </div>

        <div id="group-stay-builder" ref={stepHeadingRef} className={css.body}>
          <BriefRail labels={STEPS.map((s) => s.label)} current={currentStep} summaries={railSummaries} onJump={jumpTo} locked={busy} people={calculatedHeadcount} rooms={roomsNeeded} nights={!useDates ? 'Flexible' : nights ? shortStay(checkInIso, checkOutIso) : ''} />

          <div className={css.main}>
            <header>
              <h2>{STEPS[currentStep - 1].title}</h2>
              <p>{STEPS[currentStep - 1].sub}</p>
            </header>
            {draftNotice ? <p role="status" className={css.notice}><CheckCircle2 aria-hidden />{draftNotice}</p> : null}

            <div key={currentStep} className={css.step}>
              {currentStep === 1 ? <>
                <Ask Icon={Users} title="What kind of group?" need done={Boolean(groupType)}>
                  <div role="group" aria-label="Kind of group" className={css.chips}>
                    {GROUP_TYPES.map(({ value, label, Icon }) => (
                      <button key={value} type="button" aria-pressed={groupType === value} onClick={() => setGroupType(value)} className={css.chip}><Icon aria-hidden />{label}</button>
                    ))}
                  </div>
                </Ask>

                <Ask Icon={PlaneLanding} title="Where do you start from?" need done={Boolean(fromCountry && (!isTanzaniaSelected || fromRegion))}>
                  <div className={css.fields} style={{ marginBottom: isTanzaniaSelected ? 12 : 0 }}>
                    <Pick full id="from-country" label="Country" empty="Choose country" value={fromCountry} options={COUNTRIES} onChange={(v) => {
                      setFromCountry(v);
                      if (v !== 'tanzania') { setFromRegion(''); setFromDistrict(''); setFromWard(''); setFromLocation(''); }
                    }} />
                  </div>
                  {isTanzaniaSelected ? (
                    <PlaceFields id="from" place={{ region: fromRegion, district: fromDistrict, ward: fromWard, street: fromLocation }} onChange={(p) => { setFromRegion(p.region); setFromDistrict(p.district); setFromWard(p.ward); setFromLocation(p.street); }} />
                  ) : null}
                </Ask>

                <Ask Icon={MapPin} title={byEvent ? 'Which event?' : 'Where are you going?'} hint={byEvent ? 'Pick it and we find owners close to the venue.' : 'Owners in this district get your request.'} need done={byEvent ? Boolean(pickedEvent) : Boolean(toRegion && toDistrict)}>
                  {byEvent ? <EventPicker options={eventList} value={pickedEvent?.key ?? ''} onPick={pickEvent} onArea={nameArea} /> : <>
                    <PlaceFields id="to" needDistrict place={{ region: toRegion, district: toDistrict, ward: toWard, street: toLocation }} onChange={(p) => { setToRegion(p.region); setToDistrict(p.district); setToWard(p.ward); setToLocation(p.street); }} />
                    {byArea && (groupType === 'event' || fromEvent) && eventList?.length !== 0 ? <button type="button" onClick={() => setByArea(false)} className={css.link}>Choose from listed events</button> : null}
                  </>}
                </Ask>
              </> : null}

              {currentStep === 2 ? <>
                <Ask Icon={Building2} title="What kind of place?" need done={Boolean(accommodationType && (accommodationType !== 'hotel' || tierAt >= 0))}>
                  <div role="radiogroup" aria-label="Kind of place" className={css.chips}>
                    {[...FEATURED_STAYS, ...(showMoreStays ? MORE_STAYS : [])].map(({ value, label, Icon }) => (
                      <button key={value} type="button" role="radio" aria-checked={accommodationType === value} onClick={() => pickStay(value)} className={css.chip}><Icon aria-hidden />{label}</button>
                    ))}
                    {showMoreStays ? null : <button type="button" onClick={() => setShowMoreStays(true)} className={css.more}>More<ChevronDown aria-hidden /></button>}
                  </div>
                  {accommodationType === 'hotel' ? <>
                    <div role="radiogroup" aria-label="Lowest hotel standard you accept" className={css.scale}>
                      <i style={{ width: `${Math.max(0, tierAt) * 20}%` }} aria-hidden />
                      {HOTEL_TIERS.map((t, i) => (
                        <button key={t.value} type="button" role="radio" aria-checked={i === tierAt} data-in={i <= tierAt} onClick={() => setMinHotelStarLabel(t.value)}><span>{t.stars}</span>{t.label}</button>
                      ))}
                    </div>
                    <p key={minHotelStarLabel} className={css.told}>{tierAt >= 0 ? <><b>{HOTEL_TIERS[tierAt].label} or better.</b> {HOTEL_TIERS[tierAt].text}</> : 'Choose the lowest standard you accept.'}</p>
                  </> : stayText ? <p key={stayText.value} className={css.told}>{stayText.text}</p> : null}
                </Ask>

                <Ask Icon={BedDouble} title="Who is coming, and how do they sleep?" need done={calculatedHeadcount > 0} aside={`${calculatedHeadcount} ${calculatedHeadcount === 1 ? 'person' : 'people'}`}>
                  <div className={css.joined}>
                    {([['Male', maleCount, setMaleCount], ['Female', femaleCount, setFemaleCount], ['Other', otherCount, setOtherCount]] as const).map(([label, value, set]) => (
                      <div key={label} className={css.count}><label htmlFor={`count-${label}`}>{label}</label><Stepper id={`count-${label}`} label={label} value={value} onChange={set} /></div>
                    ))}
                  </div>
                  <div className={css.share}>
                    <span>People in one room{suggested <= 4 && suggested !== roomSize ? <button type="button" className={css.link} style={{ marginLeft: 8 }} onClick={() => setRoomSize(suggested)}>We suggest {suggested}</button> : null}</span>
                    <span role="radiogroup" aria-label="People in one room" className={css.seg}>
                      {[1, 2, 3, 4].map((n) => <button key={n} type="button" role="radio" aria-checked={roomSize === n} onClick={() => setRoomSize(n)}>{n}</button>)}
                    </span>
                  </div>
                  {calculatedHeadcount > 0 ? <RoomLine people={headcount} share={roomSize} alone={aloneCount} rooms={roomsNeeded} /> : null}
                  <div className={css.private}>
                    <span id="private-label">Some need a room alone</span>
                    {needsPrivateRoom ? <Stepper id="private-room-count" label="Private rooms" min={1} max={Math.min(100, Math.max(1, calculatedHeadcount))} value={privateRoomCount || 1} onChange={setPrivateRoomCount} /> : null}
                    <button type="button" role="switch" aria-checked={needsPrivateRoom} aria-labelledby="private-label" className={css.switch} onClick={() => { setPrivateRoomCount(needsPrivateRoom ? 0 : Math.max(1, privateRoomCount)); setNeedsPrivateRoom(!needsPrivateRoom); }} />
                  </div>
                </Ask>

                <Ask Icon={Calendar} title="When?" need={useDates} done={!useDates || nights > 0} aside={
                  <button type="button" className={css.link} onClick={() => { if (useDates) { setCheckInIso(''); setCheckOutIso(''); } setCheckInPickerOpen(false); setCheckOutPickerOpen(false); setUseDates(!useDates); }}>{useDates ? 'My dates are flexible' : 'Set dates'}</button>
                }>
                  {useDates ? (
                    <div className={css.dates}>
                      <div>
                        <button type="button" className={css.date} data-empty={!checkInIso} onClick={() => setCheckInPickerOpen(true)}><small>Check-in</small><b>{checkInIso ? dayLabel(checkInIso) : 'Add date'}</b></button>
                        {checkInPickerOpen ? <>
                          <div className={css.shade} onClick={() => setCheckInPickerOpen(false)} />
                          <div className={css.pop}><DatePicker selected={checkInIso || undefined} allowRange={false} onCloseAction={() => setCheckInPickerOpen(false)} onSelectAction={(s) => {
                            const date = Array.isArray(s) ? s[0] : s;
                            if (date) { setCheckInIso(date); if (checkOutIso && checkOutIso <= date) setCheckOutIso(''); }
                            setCheckInPickerOpen(false);
                          }} /></div>
                        </> : null}
                      </div>
                      <span className={css.nights}><span>{nights ? `${nights} ${nights === 1 ? 'night' : 'nights'}` : 'to'}</span></span>
                      <div>
                        <button type="button" className={css.date} data-empty={!checkOutIso} disabled={!checkInIso} onClick={() => setCheckOutPickerOpen(true)}><small>Check-out</small><b>{checkOutIso ? dayLabel(checkOutIso) : 'Add date'}</b></button>
                        {checkOutPickerOpen ? <>
                          <div className={css.shade} onClick={() => setCheckOutPickerOpen(false)} />
                          <div className={css.pop}><DatePicker selected={checkOutIso || undefined} allowRange={false} minDate={checkInIso ? addDaysIso(checkInIso, 1) : undefined} onCloseAction={() => setCheckOutPickerOpen(false)} onSelectAction={(s) => {
                            const date = Array.isArray(s) ? s[0] : s;
                            if (date) setCheckOutIso(date);
                            setCheckOutPickerOpen(false);
                          }} /></div>
                        </> : null}
                      </div>
                    </div>
                  ) : <p className={css.told} style={{ marginTop: 0 }}>Owners offer the nights they have free.</p>}
                </Ask>

                <Ask Icon={Sparkles} title="Anything to include?" hint="Optional. Owners add it to their offers." done={chosenExtras.length > 0}>
                  <div role="group" aria-label="Extras" className={css.chips}>
                    {EXTRAS.map(({ key, label, Icon }) => <button key={key} type="button" aria-pressed={extras[key][0]} onClick={() => extras[key][1]((v) => !v)} className={css.chip}><Icon aria-hidden />{label}</button>)}
                  </div>
                  {chosenExtras.length ? (
                    <div className={css.fields} style={{ marginTop: 12 }}>
                      {arrPickup ? <>
                        <label htmlFor="pickup-location" className={css.field}><span>Pick-up place</span><input id="pickup-location" type="text" maxLength={200} value={pickupLocation} onChange={(e) => setPickupLocation(e.target.value)} placeholder="Kilimanjaro Airport" className={css.input} /></label>
                        <label htmlFor="pickup-time" className={css.field}><span>Time</span><input id="pickup-time" type="time" value={pickupTime} onChange={(e) => setPickupTime(e.target.value)} className={css.input} /></label>
                      </> : null}
                      <label htmlFor="arrangement-notes" className={`${css.field} ${css.full}`}><span>Note for owners</span><textarea id="arrangement-notes" maxLength={2000} value={arrangementNotes} onChange={(e) => setArrangementNotes(e.target.value)} placeholder="Food needs, timing, anything special" className={css.input} /></label>
                    </div>
                  ) : null}
                </Ask>
              </> : null}

              {currentStep === 3 ? <PassengerStep list={roster} headcount={calculatedHeadcount} onChange={setRoster} onHeadcount={groupFromList} /> : null}

              {currentStep === 4 ? (
                <ul className={css.brief} data-sending={sending} aria-busy={busy}>
                  {briefRows.map(({ Icon, step, small, main, more }, i) => (
                    <li key={small} style={{ '--n': i } as CSSProperties}>
                      <span className={css.node}><Icon aria-hidden /></span>
                      <div><small>{small}</small><b>{main}</b>{more ? <em>{more}</em> : null}</div>
                      <button type="button" className={css.link} disabled={busy} aria-label={`Change: ${small}`} onClick={() => goToStep(step)}>Change</button>
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>

            {errors.length ? (
              <div role="alert" className={css.wrong} style={{ marginBottom: 16 }}><TriangleAlert aria-hidden /><div>{errors.map((er) => <div key={er}>{er}</div>)}</div></div>
            ) : null}

            {accountNext ? (
              <AccountStep
                next={accountNext}
                words={{ first: 'Request', last: 'Offers', icon: <Gavel aria-hidden />, title: 'Your request is saved', text: 'Sign in or create an account, and you come right back to send it. Offers from owners arrive in your account.' }}
                onClose={() => { setAccountNext(''); takeGroupList(); }}
              />
            ) : null}

            <div ref={footRef} className={css.foot} data-sending={sending}>
              {busy ? <i className={css.wire} aria-hidden /> : null}
              <button type="button" onClick={() => goToStep(Math.max(1, currentStep - 1))} disabled={currentStep === 1 || busy} data-first={currentStep === 1} className={css.plain}><ArrowLeft aria-hidden />Back</button>
              <p className={css.say} aria-live="polite">{sending === 'slow' ? 'Still sending, keep this page open' : sending === 'unknown' ? <>No answer yet. Check before sending again. <button type="button" className={css.link} onClick={() => void _handleCreate()}>Send again</button></> : null}</p>
              {hasSavedDraft && sending === 'idle' ? <span className={css.saved}>Saved on this device<button type="button" onClick={clearSavedDraft} className={css.link}>Clear</button></span> : null}
              {currentStep < 4 ? (
                <button type="button" className={css.solid} onClick={() => { if (validateUpToStep(currentStep)) goToStep(currentStep + 1); }}>{currentStep === 3 && !roster.length ? 'Skip for now' : 'Continue'}<ArrowRight aria-hidden /></button>
              ) : sending === 'unknown' ? (
                <Link href="/account/group-stays" className={css.solid}>My Group Stays<ArrowRight aria-hidden /></Link>
              ) : (
                <button type="button" className={css.solid} aria-disabled={busy} disabled={!busy && !isFormComplete()} onClick={() => { if (GATE_ENABLED) setShowComingSoon(true); else void _handleCreate(); }}>
                  <span className={css.horn} data-on={busy}><Megaphone aria-hidden /></span>{busy ? 'Sending' : 'Send to owners'}
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
