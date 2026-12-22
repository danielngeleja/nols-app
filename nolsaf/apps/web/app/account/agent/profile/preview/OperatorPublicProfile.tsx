"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { createPortal } from "react-dom";
import Image from "next/image";
import Link from "next/link";
import {
  Building2,
  Bus,
  CalendarClock,
  Car,
  CarFront,
  Ship,
  Truck,
  Check,
  ChevronRight,
  Clock3,
  Compass,
  Camera,
  Download,
  HeartPulse,
  Languages,
  Radio,
  SatelliteDish,
  UserCheck,
  Wifi,
  Palmtree,
  Trees,
  Flag,
  Moon,
  Route,
  Sun,
  Sunrise,
  Bird,
  Fish,
  Footprints,
  ShoppingBasket,
  Sprout,
  PawPrint,
  Plane,
  Tent,
  Waves,
  CreditCard,
  Eye,
  FileText,
  Landmark,
  MapPin,
  Mountain,
  ShieldCheck,
  Users,
  Utensils,
  Wrench,
  X,
} from "lucide-react";
import { collectionToReturnTo } from "@/lib/collectionReturn";
import { tourLengthText, tourName, tourStops } from "@/lib/tourCardText";
import OperatorHero from "./OperatorHero";
import OperatorFleet from "./OperatorFleet";
import OperatorIntro from "./OperatorIntro";
import OperatorOffer from "./OperatorOffer";
import OperatorTours from "./OperatorTours";
import PhotoTour from "@/components/PhotoTour";
import { printTourItinerary } from "@/lib/tourItineraryPdf";

// ── Types: the slice of the operator profile this view reads ──────────────

type ItineraryEvent = { id: string; startTime: string; endTime: string; activity: string; difficulty: string };
type ItineraryDay = { id: string; day: number; title: string; description: string; events: ItineraryEvent[] };
export type PublicPackage = {
  id: string;
  name: string;
  description: string;
  destination: string;
  category: string;
  duration: string;
  minPax: string;
  maxPax: string;
  pricePerPerson: string;
  currency: string;
  discountFactor: string;
  discountType: string;
  discountValue: string;
  discountCondition: string;
  discountUnit: string;
  mode: string;
  accommodation: string;
  mealPlan: string;
  difficulty: string;
  meetingPoint: string;
  included: string[];
  excluded: string[];
  itinerary: ItineraryDay[];
  notes: string;
};
export type PublicOperatorProfileData = {
  companyName: string;
  description: string;
  physicalLocation: string;
  yearsInOperation?: number;
  teamSize?: number;
  languages?: string;
  operatingRegions: string[];
  registeredParks: string[];
  contactPhone: string;
  contactEmail: string;
  tourismTypes: string[];
  tools: string[];
  vehicles: Array<{ id: string; type: string; quantity: string; seatsPerVehicle: string; serviceMode: string; ownedBy: string }>;
  services: string[];
  serviceClassification?: Record<string, string[]>;
  specializations: string[];
  addOns: string[];
  packageItems: PublicPackage[];
  seasonalPrices: Array<{ id: string; seasonName: string; startMonth: string; endMonth: string; notes: string }>;
  maxTripsPerDay: string;
  minimumBookingNotice: string;
  guidesAvailable: string;
  peakSeasonAvailability: string;
  gallery: string[];
  classifiedPhotos: Record<string, string[]>;
  tripConfidence?: { averageRating?: number; totalRatings?: number };
};

const BRAND = "#02665e";

/** "ARUSHA / MONDULI" and "arusha" both read as "Arusha". */
function tidyPlace(value: string): string {
  return String(value || "")
    .split(/\s*\/\s*/)[0]
    .trim()
    .toLowerCase()
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

function ratingWord(value: number): string {
  if (value >= 4.5) return "Excellent";
  if (value >= 4) return "Very good";
  if (value >= 3.5) return "Good";
  if (value >= 3) return "Fair";
  return "Rated";
}

function durationText(value: string): string {
  const v = String(value || "").trim();
  if (!v) return "";
  if (/^\d+$/.test(v)) return `${v} day${v === "1" ? "" : "s"}`;
  // "4 Days" and "4 days" read the same everywhere
  return v.replace(/^(\d+)\s*(day|night|hour|week)s?$/i, (_, n: string, unit: string) => `${n} ${unit.toLowerCase()}${n === "1" ? "" : "s"}`);
}

function groupText(pkg: PublicPackage): string {
  if (pkg.minPax && pkg.maxPax) return `${pkg.minPax} to ${pkg.maxPax} people`;
  if (pkg.minPax) return `From ${pkg.minPax} people`;
  if (pkg.maxPax) return `Up to ${pkg.maxPax} people`;
  return "";
}

function discountText(pkg: PublicPackage): string | null {
  if (!pkg.discountFactor || !pkg.discountType || !pkg.discountValue) return null;
  const amount = pkg.discountType === "Fixed amount" ? `${pkg.currency} ${pkg.discountValue} off` : `${pkg.discountValue}% off`;
  const condition = String(pkg.discountCondition || "").trim();
  const unit = String(pkg.discountUnit || "").trim();
  if (!condition) return amount;
  if (!/^\d+$/.test(condition)) return `${amount} ${condition}`;
  if (unit === "Travelers" || pkg.discountFactor === "Large group size") return `${amount} for ${condition}+ travellers`;
  if (unit === "Days before travel" || pkg.discountFactor === "Early booking") return `${amount} booked ${condition}+ days ahead`;
  if (unit === "Completed previous bookings" || pkg.discountFactor === "Returning customer") return `${amount} after ${condition} trips`;
  return `${amount} for ${condition}+ ${unit.toLowerCase()}`;
}

/** What the profile already says about a photo group, so each stop of the photo tour tells something real. */
function photoFacts(group: string, p: PublicOperatorProfileData, sites: string[], location: string): string[] {
  if (group === "attractions") return Array.from(new Set(sites.map(tidyPlace).filter(Boolean))).slice(0, 4);
  if (group === "gallery") return (p.tourismTypes || []).slice(0, 3);
  if (group === "vehicles") {
    return (p.vehicles || []).filter((v) => v.type).slice(0, 3).map((v) => {
      const count = Number(v.quantity);
      const seats = Number(v.seatsPerVehicle);
      return `${count > 1 ? `${count} × ` : ""}${v.type}${seats > 0 ? `, ${seats} seats` : ""}`;
    });
  }
  if (group === "team") return [Number(p.teamSize) > 0 ? `${p.teamSize} ${Number(p.teamSize) === 1 ? "person" : "people"}` : "", String(p.languages || "").trim() ? `Speaks ${String(p.languages).trim()}` : ""].filter(Boolean);
  if (group === "office") return [tidyPlace(p.physicalLocation) || location, Number(p.yearsInOperation) > 0 ? `${p.yearsInOperation}+ years in business` : ""].filter(Boolean);
  return [];
}

/** Section card in the stay page's language: header band with icon, eyebrow and title. */
function SectionCard({ icon, eyebrow, title, children, action }: { icon: ReactNode; eyebrow: string; title: string; children: ReactNode; action?: ReactNode }) {
  return (
    <section className="overflow-hidden rounded-lg border border-solid border-slate-200 bg-white shadow-sm">
      <div className="flex items-start justify-between gap-4 border-0 border-b border-solid border-slate-100 bg-slate-50/70 px-5 py-4 sm:px-6">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="inline-flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-md bg-white text-[#02665e] shadow-sm ring-1 ring-[#02665e]/10">{icon}</span>
          <div className="min-w-0">
            <div className="text-xs font-bold tracking-[0.08em] text-[#02665e]">{eyebrow}</div>
            <h2 className="m-0 mt-1 text-lg font-semibold text-slate-950">{title}</h2>
          </div>
        </div>
        {action}
      </div>
      <div className="p-5 sm:p-6">{children}</div>
    </section>
  );
}

/**
 * Customer-facing operator profile, built as a sibling of the stay detail
 * page (public/properties/[slug]): header card with verification seal,
 * gallery, key facts, meaning-first section cards, a booking card in the side
 * column (and a booking bar on phones), and full-width tour cards laid out
 * like room cards: spec strip, highlights, price column with the action.
 */
export default function OperatorPublicProfile({
  profile: p,
  logoUrl,
  verified,
  verification,
  bookingKey,
  displayPrice,
  recommendedTour = null,
  fromCollection = false,
  previewOnly = false,
}: {
  profile: PublicOperatorProfileData;
  logoUrl: string | null;
  verified: boolean;
  verification: { certificateId: string; approvedAt: string | null; verificationUrl: string | null; checks?: string[] } | null;
  bookingKey: string | null;
  displayPrice: (raw: unknown) => number;
  recommendedTour?: string | null;
  /** A sales partner shared this tour: select it, but let the guest see the operator first. */
  fromCollection?: boolean;
  previewOnly?: boolean;
}) {
  const [lightbox, setLightbox] = useState<number | null>(null);
  const [expandedPlaceKinds, setExpandedPlaceKinds] = useState<string[]>([]);
  const [shareNote, setShareNote] = useState<string | null>(null);
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  // Twiga already lifts above sticky booking bars when this height is supplied.
  const stickyBarCleanup = useRef<(() => void) | null>(null);
  const liftChatAboveBar = useCallback((el: HTMLDivElement | null) => {
    stickyBarCleanup.current?.();
    stickyBarCleanup.current = null;
    const root = document.documentElement;
    if (!el) {
      delete root.dataset.stickyBar;
      root.style.removeProperty("--sticky-bar-lift");
      return;
    }
    const measure = () => {
      const top = el.getBoundingClientRect().top;
      root.style.setProperty("--sticky-bar-lift", `${Math.max(0, Math.round(window.innerHeight - top))}px`);
    };
    root.dataset.stickyBar = "1";
    measure();
    const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(measure) : null;
    observer?.observe(el);
    window.addEventListener("resize", measure);
    stickyBarCleanup.current = () => {
      observer?.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, []);

  // Photo tour sections, in the order a traveller cares about: where they go,
  // what they ride in, who guides them. Each photo belongs to its first section.
  const { photos, photoSections } = useMemo(() => {
    const c = p.classifiedPhotos || {};
    const groups: Array<{ key: string; label: string; urls: string[] }> = [
      { key: "attractions", label: "Trips and places", urls: c.attractions || [] },
      { key: "gallery", label: "Highlights", urls: p.gallery || [] },
      { key: "vehicles", label: "Vehicles", urls: c.vehicles || [] },
      { key: "team", label: "The team", urls: c.team || [] },
      { key: "office", label: "Office", urls: c.office || [] },
    ];
    // Proof is for NoLSAF's review. The API never sends it here; the operator's
    // own preview leaves it out too, so both show what travellers see.
    // The logo is saved with the photos but is not one.
    const reviewOnly = new Set([...(c.proof || []), ...(c.logo || []), ...(logoUrl ? [logoUrl] : [])]);
    const all: string[] = [];
    const sections: Array<{ key: string; label: string; idxs: number[] }> = [];
    for (const group of groups) {
      const idxs: number[] = [];
      for (const url of group.urls) {
        if (!url || reviewOnly.has(url) || url.includes("/agent-documents/") || all.includes(url)) continue;
        idxs.push(all.length);
        all.push(url);
      }
      if (idxs.length) sections.push({ key: group.key, label: group.label, idxs });
    }
    return { photos: all, photoSections: sections };
  }, [p, logoUrl]);

  const tours = p.packageItems || [];
  const recommendedIndex = recommendedTour == null ? -1 : tours.findIndex((tour, index) => String(tour.id ?? index) === recommendedTour);
  const priced = tours
    .map((pkg, index) => ({ pkg, index, price: displayPrice(pkg.pricePerPerson), currency: String(pkg.currency || "USD").toUpperCase() }))
    .filter((row) => Number.isFinite(row.price) && row.price > 0);
  const cheapest = priced.reduce<(typeof priced)[number] | null>((low, row) => (!low || row.price < low.price ? row : low), null);
  // The price card names the three best priced; ones without a price come last.
  const tourRows = tours
    .map((pkg, index) => { const price = displayPrice(pkg.pricePerPerson); return { pkg, index, price: Number.isFinite(price) && price > 0 ? price : 0, currency: String(pkg.currency || "USD").toUpperCase() }; })
    .sort((a, b) => (a.price || Infinity) - (b.price || Infinity) || a.index - b.index)
    .slice(0, 3);
  const money = (value: number, currency: string) => `${currency} ${Math.round(value).toLocaleString("en-US")}`;
  const bookHref = (pkg: PublicPackage, index: number) =>
    bookingKey ? `/public/booking/tour-confirm?agentKey=${encodeURIComponent(bookingKey)}&packageId=${encodeURIComponent(String(pkg.id ?? index))}` : null;
  const tourChoices = tours.map((pkg, index) => {
    const price = displayPrice(pkg.pricePerPerson);
    const plan = (pkg.itinerary || []).map((day, n) => ({ day: Number(day.day) || n + 1, title: String(day.title || "").trim(), activities: (day.events || []).filter((event) => event.activity).length })).sort((a, b) => a.day - b.day);
    return {
      key: String(pkg.id || index),
      name: pkg.name ? tourName(pkg.name) : `Tour ${index + 1}`,
      length: tourLengthText(pkg.duration) ?? durationText(pkg.duration),
      place: tourStops(pkg.destination || null).join(", "),
      price: Number.isFinite(price) && price > 0 ? price : null,
      currency: String(pkg.currency || "USD").toUpperCase(),
      days: tourDays(pkg),
      plan: plan.filter((day) => day.title),
      hasPlan: plan.length > 0,
      activities: plan.reduce((sum, day) => sum + day.activities, 0),
      transport: pkg.mode || "",
      stay: pkg.accommodation || "",
      meals: pkg.mealPlan || "",
      included: Array.from(new Set(pkg.included || [])),
      discount: discountText(pkg),
    };
  });
  const singleBookHref = tours.length === 1 ? bookHref(tours[0], 0) : null;

  const rating = Number(p.tripConfidence?.averageRating || 0);
  const ratingCount = Number(p.tripConfidence?.totalRatings || 0);
  const regions = Array.from(new Set((p.operatingRegions || []).map(tidyPlace).filter(Boolean)));
  const location = regions.slice(0, 3).join(", ") || tidyPlace(p.physicalLocation || "");
  const sites = (p.registeredParks?.length ? p.registeredParks : p.operatingRegions) || [];
  const serviceGroups = Object.entries(p.serviceClassification || {}).filter(([, list]) => list.length > 0);
  const grouped = new Set(serviceGroups.flatMap(([, list]) => list));
  const otherServices = (p.services || []).filter((s) => !grouped.has(s));
  const hasOffer = serviceGroups.length > 0 || otherServices.length > 0 || (p.specializations?.length ?? 0) > 0 || (p.addOns?.length ?? 0) > 0;
  const hasPlanning = Boolean(p.maxTripsPerDay || p.minimumBookingNotice || p.guidesAvailable || p.peakSeasonAvailability) || (p.seasonalPrices?.length ?? 0) > 0;
  const fleet = {
    units: (p.vehicles || []).reduce((sum, v) => sum + (Number(v.quantity) || 1), 0),
    seats: (p.vehicles || []).reduce((sum, v) => sum + (Number(v.quantity) || 1) * (Number(v.seatsPerVehicle) || 0), 0),
  };
  // The same kind reads as one line, however the operator split it up.
  const vehicleKinds = (p.vehicles || []).reduce<Array<{ type: string; count: number }>>((kinds, v) => {
    const type = String(v.type || "").trim() || "Vehicle", count = Number(v.quantity) || 1;
    const same = kinds.find((kind) => kind.type.toLowerCase() === type.toLowerCase());
    if (same) same.count += count; else kinds.push({ type, count });
    return kinds;
  }, []);
  const thisMonth = new Date().getMonth();
  const seasons = (p.seasonalPrices || [])
    .map((s) => {
      const start = monthIndex(s.startMonth);
      const end = monthIndex(s.endMonth);
      if (start == null || end == null) return null;
      const months: number[] = [];
      for (let m = start; ; m = (m + 1) % 12) {
        months.push(m);
        if (m === end || months.length >= 12) break;
      }
      const lower = String(s.seasonName || "").toLowerCase();
      const hex = /high|peak/.test(lower) ? "#f59e0b" : /mid|shoulder/.test(lower) ? "#38bdf8" : /low|green|rain/.test(lower) ? "#10b981" : "#02665e";
      return { id: s.id, name: s.seasonName || "Season", range: `${MONTHS[start]} to ${MONTHS[end]}`, months, hex, notes: s.notes };
    })
    .filter((s): s is NonNullable<typeof s> => Boolean(s));

  const languages = String(p.languages || "")
    .split(/\s*(?:,|\/|&|\band\b)\s*/i)
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => languageLook(l).name)
    .filter((l, i, all) => all.indexOf(l) === i);
  const guides = Number(p.guidesAvailable) || 0;

  const share = async () => {
    // The page itself, without the private visit code of whoever is sharing it.
    const link = new URL(window.location.href);
    link.searchParams.delete("sdv");
    link.searchParams.delete("from");
    const url = link.toString();
    try {
      if (navigator.share) {
        await navigator.share({ title: p.companyName, text: `Tours by ${p.companyName} on NoLSAF`, url });
        return;
      }
      await navigator.clipboard?.writeText(url);
      setShareNote("Link copied");
      window.setTimeout(() => setShareNote(null), 2000);
    } catch {}
  };

  const scrollToTours = () => document.getElementById("toursSection")?.scrollIntoView({ behavior: "smooth", block: "start" });

  // Tour chooser: one selected tour, a traveller count inside its group limits,
  // and an estimated total. Starts on the lowest-priced tour.
  const [pickedTour, setPickedTour] = useState<number | null>(() => recommendedIndex >= 0 ? recommendedIndex : null);
  const [travellers, setTravellers] = useState(1);
  const [detailsFor, setDetailsFor] = useState<number | null>(() => recommendedIndex >= 0 && !fromCollection ? recommendedIndex : null);
  const [collection, setCollection] = useState<string | null>(null);
  useEffect(() => { if (fromCollection) setCollection(collectionToReturnTo()); }, [fromCollection]);
  const selectedIdx = pickedTour ?? cheapest?.index ?? 0;
  const selected = tours[selectedIdx] || null;
  const selMin = Math.max(1, Number(selected?.minPax) || 1);
  const selMax = Math.max(selMin, Number(selected?.maxPax) || 20);
  const selTravellers = Math.min(selMax, Math.max(selMin, travellers));
  const selHref = selected ? bookHref(selected, selectedIdx) : null;
  const pickTour = (index: number) => {
    setPickedTour(index);
    setTravellers(selTravellers);
  };
  useEffect(() => {
    if (detailsFor == null) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setDetailsFor(null);
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener("keydown", onKey);
    };
  }, [detailsFor]);

  return (
    <div id="operator-public-profile">
      <style>{"#operator-public-profile, #operator-public-profile * { box-sizing: border-box; }"}</style>

      {/* ── Cover: who they are, NoLSAF's seal and the stops of the photo tour ── */}
      <OperatorHero
        name={p.companyName || "Tour operator"}
        logoUrl={logoUrl}
        years={Number(p.yearsInOperation) || 0}
        rating={ratingCount > 0 ? { value: rating, word: ratingWord(rating), count: ratingCount } : null}
        location={location}
        tourCount={tours.length}
        onSeeTours={scrollToTours}
        photos={photos}
        stops={photoSections.map((section) => ({ key: section.key, label: section.label, first: section.idxs[0] }))}
        onOpen={setLightbox}
        onShare={share}
        shareNote={shareNote}
        verified={Boolean(verified)}
        verification={verification}
        collection={collection}
        shared={fromCollection && recommendedIndex >= 0 ? { name: tourName(tours[recommendedIndex].name || "Your tour"), onItinerary: () => setDetailsFor(recommendedIndex) } : null}
      />

      <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-3">
        {/* ── Main ── */}
        <div className="space-y-6 lg:col-span-2">
          <OperatorIntro
            name={p.companyName || "this operator"}
            description={(p.description || "").trim()}
            styles={(p.tourismTypes || []).map((style) => { const { Icon, hex } = experienceLook(style); return { name: style, Icon, hex }; })}
            team={Number(p.teamSize) || 0}
            guides={guides}
            vehicles={vehicleKinds}
            seats={fleet.seats}
            onVehicles={() => document.getElementById("operator-vehicles")?.scrollIntoView({ behavior: "smooth", block: "start" })}
            onTrips={tours.length ? scrollToTours : undefined}
            languages={languages}
            joined={tours.length > 0}
          />

          {hasOffer ? (
            <OperatorOffer
              groups={[...serviceGroups, ...(otherServices.length ? [["Other services", otherServices] as [string, string[]]] : [])].map(([name, items]) => {
                const { Icon, hex } = experienceLook(name);
                return { name, Icon, hex, items: Array.from(new Set(items)).map((item) => ({ name: item, Icon: serviceIcon(item) })) };
              })}
              knownFor={Array.from(new Set(p.specializations || []))}
              extras={Array.from(new Set(p.addOns || []))}
            />
          ) : null}

          {sites.length ? (
            <section aria-labelledby="operator-places-title" className="overflow-hidden rounded-2xl border border-solid border-[#dce6dc] bg-white shadow-sm">
              {(() => {
                const byKind = new Map<string, { look: ReturnType<typeof placeLook>; places: string[] }>();
                for (const site of sites) {
                  const look = placeLook(site);
                  const entry = byKind.get(look.kind) ?? { look, places: [] };
                  entry.places.push(site === site.toUpperCase() ? tidyPlace(site) : site);
                  byKind.set(look.kind, entry);
                }
                const kinds = [...byKind.values()].sort((a, b) => b.places.length - a.places.length);
                const plural = (kind: string, n: number) => {
                  const k = kind.toLowerCase();
                  if (n === 1) return `1 ${k}`;
                  if (k === "national park") return `${n} national parks`;
                  if (k === "reserve") return `${n} reserves`;
                  if (k === "mountain") return `${n} mountains`;
                  if (k === "destination") return `${n} destinations`;
                  if (k === "lake and water") return `${n} lakes and rivers`;
                  if (k === "island and coast") return `${n} islands and coast`;
                  return `${n} ${k}`;
                };
                return (
                  <>
                    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 pb-2 pt-4 sm:px-5 sm:pt-5">
                      <div className="flex min-w-0 items-center gap-3">
                        <span className="flex h-8 w-8 flex-none items-center justify-center rounded-lg bg-[#eaf3ee] text-[#02665e]"><Mountain className="h-[17px] w-[17px]" aria-hidden /></span>
                        <div className="min-w-0"><div className="text-[10px] font-bold uppercase tracking-[0.13em] text-[#02665e]">Where they guide</div><h2 id="operator-places-title" className="m-0 text-[17px] font-semibold leading-snug text-slate-950">Parks and places covered</h2></div>
                      </div>
                      <span className="rounded-full bg-[#edf5ef] px-3 py-1 text-[11px] font-semibold tabular-nums text-[#245c47]">{sites.length} place{sites.length === 1 ? "" : "s"}</span>
                    </div>
                    <ul className="m-0 grid list-none grid-cols-1 gap-2.5 p-4 pt-2 sm:grid-cols-2 sm:px-5 sm:pb-5">
                      {kinds.map(({ look: { Icon, kind, hex }, places }, index) => {
                        const expanded = expandedPlaceKinds.includes(kind);
                        const orderedPlaces = [...places].sort((a, b) => placePreviewRank(a) - placePreviewRank(b));
                        const shown = expanded ? orderedPlaces : orderedPlaces.slice(0, 3);
                        const featured = kinds.length > 2 && index === 0 && places.length > 3;
                        return (
                          <li key={kind} className={`group relative min-w-0 overflow-hidden rounded-xl border border-solid p-3.5 motion-safe:transition-[transform,box-shadow] motion-safe:duration-200 motion-safe:hover:-translate-y-0.5 hover:shadow-[0_10px_22px_-17px_rgba(15,23,42,0.45)] sm:p-4 ${featured ? "sm:col-span-2" : ""}`} style={{ backgroundColor: `${hex}0b`, borderColor: `${hex}24` }}>
                            <div className="pointer-events-none absolute -right-10 -top-16 h-36 w-36 rounded-full border-2 opacity-[0.12]" style={{ borderColor: hex, boxShadow: `0 0 0 19px ${hex}12, 0 0 0 39px ${hex}0a` }} aria-hidden />
                            <div className="relative flex items-center gap-2.5">
                              <span className="flex h-8 w-8 flex-none items-center justify-center rounded-lg bg-white/80 shadow-sm"><Icon className="h-4 w-4" style={{ color: hex }} aria-hidden /></span>
                              <span className="min-w-0 flex-1 text-[11px] font-bold uppercase tracking-[0.09em] text-slate-600">{places.length === 1 ? kind : plural(kind, places.length).replace(/^\d+\s/, "").replace(/^./, (c) => c.toUpperCase())}</span>
                              <span className="text-[11px] font-semibold tabular-nums text-slate-500">{String(places.length).padStart(2, "0")}</span>
                            </div>
                            <div className={`relative mt-3 flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5 ${featured ? "sm:gap-x-5" : ""}`}>
                              {shown.map((place, placeIndex) => <span key={place} className={`inline-flex max-w-full items-center gap-1.5 leading-snug ${placeIndex === 0 ? "text-[16px] font-semibold text-slate-950" : "text-[12px] font-medium text-slate-700"}`}>
                                {placeIndex > 0 ? <span className="h-1 w-1 flex-none rounded-full" style={{ backgroundColor: hex }} aria-hidden /> : null}{place}
                              </span>)}
                              {places.length > 3 ? <button type="button" aria-expanded={expanded} onClick={() => setExpandedPlaceKinds((current) => {
                                return current.includes(kind) ? current.filter((value) => value !== kind) : [...current, kind];
                              })} className="rounded-md px-1 py-0.5 text-[12px] font-semibold motion-safe:transition-colors hover:bg-white/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#02665e]/40" style={{ color: hex }}>{expanded ? "Show less" : `+${places.length - 3} more`}</button> : null}
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  </>
                );
              })()}
            </section>
          ) : null}

          {p.vehicles?.length || p.tools?.length ? (
            <div id="operator-vehicles" className="scroll-mt-24">
              <OperatorFleet
                rows={(p.vehicles || []).map((v) => ({
                  id: v.id,
                  name: v.type || "Tour vehicle",
                  Icon: vehicleIcon(v.type || ""),
                  water: vehicleIcon(v.type || "") === Ship,
                  count: Math.max(1, Math.floor(Number(v.quantity)) || 1),
                  seats: Math.max(0, Math.floor(Number(v.seatsPerVehicle)) || 0),
                  modes: String(v.serviceMode || "").split(/\s*(?:,|\/|\band\b|&)\s*/i).map((mode) => mode.trim()).filter(Boolean).map(vehicleModeLook),
                  owner: vehicleOwnership(String(v.ownedBy || "")),
                }))}
                kit={Array.from(new Set(p.tools || [])).map((tool) => ({ name: tool, Icon: toolIcon(tool) }))}
              />
            </div>
          ) : null}

          {hasPlanning ? (
            <SectionCard icon={<CalendarClock className="h-5 w-5" aria-hidden />} eyebrow="Before you book" title="Planning your trip">
              {p.maxTripsPerDay || p.minimumBookingNotice || p.guidesAvailable || p.peakSeasonAvailability ? (
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {[
                    { label: "Book ahead", value: p.minimumBookingNotice ? (/^\d+$/.test(p.minimumBookingNotice.trim()) ? `${p.minimumBookingNotice.trim()} hours` : p.minimumBookingNotice) : "", Icon: CalendarClock, hint: "before the start" },
                    { label: "Guides", value: p.guidesAvailable ? `${p.guidesAvailable} guide${p.guidesAvailable === "1" ? "" : "s"}` : "", Icon: Users, hint: "on the team" },
                    { label: "Daily capacity", value: p.maxTripsPerDay ? `${p.maxTripsPerDay} tour${p.maxTripsPerDay === "1" ? "" : "s"}` : "", Icon: Route, hint: "run per day" },
                    { label: "Peak season", value: p.peakSeasonAvailability, Icon: Sun, hint: "availability" },
                  ].filter((row) => row.value).map(({ label, value, Icon, hint }) => (
                    <div key={label} className="min-w-0 rounded-lg border border-solid border-slate-200 bg-white px-3 py-3">
                      <div className="flex items-center gap-1.5 text-[12px] font-semibold text-slate-500">
                        <Icon className="h-3.5 w-3.5 text-[#02665e]" aria-hidden />
                        {label}
                      </div>
                      <div className="mt-1.5 text-[16px] font-bold leading-tight text-slate-900">{value}</div>
                      <div className="text-[11.5px] text-slate-500">{hint}</div>
                    </div>
                  ))}
                </div>
              ) : null}

              {/* Seasons on a 12-month ruler: when to go, at a glance */}
              {seasons.length ? (
                <div className="mt-4 rounded-lg border border-solid border-slate-200 bg-white p-3 sm:p-4">
                  <div className="grid grid-cols-[5.5rem_minmax(0,1fr)] gap-x-3 sm:grid-cols-[7.5rem_minmax(0,1fr)]">
                    <span />
                    <div className="grid grid-cols-12">
                      {MONTHS.map((m, i) => (
                        <span key={m} className={`text-center text-[10px] font-semibold ${i === thisMonth ? "text-[#02665e]" : "text-slate-400"}`}>
                          <span className="sm:hidden">{m[0]}</span>
                          <span className="hidden sm:inline">{m}</span>
                        </span>
                      ))}
                    </div>
                  </div>
                  <div className="mt-1.5 space-y-2">
                    {seasons.map((s) => (
                      <div key={s.id} className="grid grid-cols-[5.5rem_minmax(0,1fr)] items-center gap-x-3 sm:grid-cols-[7.5rem_minmax(0,1fr)]">
                        <div className="min-w-0 leading-tight">
                          <div className="truncate text-[12.5px] font-bold text-slate-900">{s.name}</div>
                          <div className="truncate text-[10.5px] text-slate-500">{s.range}</div>
                        </div>
                        <div className="relative grid h-7 grid-cols-12 overflow-hidden rounded-lg bg-slate-100">
                          {MONTHS.map((m, i) => (
                            <span
                              key={m}
                              className={`border-0 border-solid border-white/70 ${i ? "border-l" : ""}`}
                              style={s.months.includes(i) ? { backgroundColor: s.hex } : undefined}
                            />
                          ))}
                          <span aria-hidden className="absolute inset-y-0 w-0.5 bg-slate-900/70" style={{ left: `calc(${((thisMonth + 0.5) / 12) * 100}% - 1px)` }} />
                        </div>
                      </div>
                    ))}
                  </div>
                  <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
                    <span className="inline-flex items-center gap-1.5"><span className="h-3 w-0.5 bg-slate-900/70" />Now: {MONTHS[thisMonth]}</span>
                    {seasons.find((s) => s.months.includes(thisMonth)) ? (
                      <span className="font-semibold text-slate-700">It is {seasons.filter((s) => s.months.includes(thisMonth)).map((s) => s.name.toLowerCase()).join(" and ")} now</span>
                    ) : null}
                  </div>
                  {seasons.some((s) => s.notes) ? (
                    <ul className="m-0 mt-3 list-none space-y-1 border-0 border-t border-dashed border-slate-200 p-0 pt-2.5">
                      {seasons.filter((s) => s.notes).map((s) => (
                        <li key={s.id} className="flex items-start gap-2 text-[12.5px] text-slate-600">
                          <span className="mt-1.5 h-2 w-2 flex-shrink-0 rounded-full" style={{ backgroundColor: s.hex }} />
                          <span><span className="font-semibold text-slate-800">{s.name}: </span>{s.notes}</span>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </div>
              ) : null}
            </SectionCard>
          ) : null}
        </div>

        {/* ── Side: booking card, payments, contact ── */}
        <aside className="h-fit min-w-0 space-y-6">
          {tours.length ? (
            <div id="booking-card" className="relative scroll-mt-24 rounded-2xl bg-[#053b35] p-5 text-white lg:pl-8">
              {/* Where the route beside it arrives */}
              <span aria-hidden className="absolute -left-[18px] top-[26px] hidden h-9 w-9 place-items-center rounded-full border-2 border-solid border-[#053b35] bg-white text-[#02665e] lg:grid"><Flag className="h-4 w-4" /></span>
              <p className="m-0 text-[13px] leading-none text-white/80">{cheapest ? "From" : "Price"}</p>
              <p className="m-0 mt-1 flex flex-wrap items-baseline gap-x-2"><span className="text-[27px] font-bold leading-none tracking-tight tabular-nums">{cheapest ? money(cheapest.price, cheapest.currency) : "On request"}</span>{cheapest ? <span className="text-[14px] text-white/80">a person</span> : null}</p>

              {tours.length > 1 ? (
                <ul aria-label="Tours by price" className="m-0 mt-3.5 list-none p-0">
                  {tourRows.map(({ pkg, index, price, currency }) => (
                    <li key={index} className="border-0 border-t border-solid border-white/15">
                      <button type="button" onClick={() => { pickTour(index); scrollToTours(); }} className="group flex w-full cursor-pointer items-center gap-3 border-0 bg-transparent px-0 py-2 text-left text-white [font-family:inherit] focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-300">
                        <span className="min-w-0 flex-1"><span className="block truncate text-[14px] font-semibold group-hover:underline">{pkg.name || "Tour"}</span>{pkg.duration ? <span className="mt-0.5 flex items-center gap-2 text-[12px] text-white/80">{(tourDays(pkg) ?? 0) > 1 ? <span aria-hidden className="flex gap-[3px]">{Array.from({ length: Math.min(tourDays(pkg) ?? 0, 14) }, (_, n) => <span key={n} className="h-1.5 w-1.5 rounded-full bg-emerald-300" />)}</span> : null}{durationText(pkg.duration)}</span> : null}</span>
                        <span className="flex-none text-[13.5px] font-semibold tabular-nums">{price > 0 ? money(price, currency) : "On request"}</span>
                        <ChevronRight className="h-4 w-4 flex-none text-white/60 motion-safe:transition-transform group-hover:translate-x-0.5" aria-hidden />
                      </button>
                    </li>
                  ))}
                </ul>
              ) : cheapest?.pkg.duration ? <p className="m-0 mt-2 text-[13.5px] text-white/80">{durationText(cheapest.pkg.duration)}</p> : null}

              {singleBookHref ? (
                <Link href={singleBookHref} className="mt-3 inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-white text-[15px] font-bold text-[#02665e] no-underline hover:bg-emerald-50">
                  Book this tour
                  <ChevronRight className="h-4 w-4" aria-hidden />
                </Link>
              ) : (
                <button type="button" onClick={scrollToTours} className="mt-3 inline-flex h-11 w-full cursor-pointer items-center justify-center gap-2 rounded-xl border-0 bg-white text-[15px] font-bold text-[#02665e] [font-family:inherit] hover:bg-emerald-50">
                  {tours.length > tourRows.length ? `Compare all ${tours.length} tours` : tours.length > 1 ? "Compare the tours" : "See the tour"}
                  <ChevronRight className="h-4 w-4" aria-hidden />
                </button>
              )}
              {previewOnly ? <p className="m-0 mt-2 text-center text-[12.5px] text-amber-200">Preview: booking opens on your live profile.</p> : null}
              <p className="m-0 mt-2.5 flex items-center justify-center gap-1.5 text-[12px] text-white/80">
                <ShieldCheck className="h-4 w-4 text-emerald-300" aria-hidden /> Pay securely through NoLSAF
              </p>

              {/* Phones and tablets: keep price and the next step one tap away */}
              {mounted
                ? createPortal(
                    <div ref={liftChatAboveBar} className="fixed inset-x-0 bottom-[calc(60px+env(safe-area-inset-bottom,0px))] z-40 border-0 border-t border-solid border-slate-200 bg-white/95 px-4 py-2.5 shadow-[0_-8px_24px_-12px_rgba(15,23,42,0.18)] backdrop-blur md:bottom-0 lg:hidden">
                      <div className="mx-auto flex max-w-3xl items-center gap-3">
                        <div className="min-w-0 flex-1">
                          <p className="m-0 flex items-baseline gap-1 text-[15px] font-bold text-slate-900">
                            {cheapest ? <><span className="text-[12px] font-normal text-slate-500">From</span> {money(cheapest.price, cheapest.currency)}</> : "Price on request"}
                            {cheapest ? <span className="text-[12px] font-normal text-slate-500">/ person</span> : null}
                          </p>
                          <p className="m-0 truncate text-[12px] text-slate-500">{p.companyName}</p>
                        </div>
                        {singleBookHref ? (
                          <Link href={singleBookHref} className="inline-flex h-11 flex-none items-center gap-1.5 rounded-md bg-[#02665e] px-4 text-[14px] font-semibold text-white no-underline">Book now</Link>
                        ) : (
                          <button type="button" onClick={scrollToTours} className="inline-flex h-11 flex-none cursor-pointer items-center gap-1.5 rounded-md border-0 bg-[#02665e] px-4 text-[14px] font-semibold text-white">
                            {tours.length > 1 ? "Choose a tour" : "See the tour"}
                          </button>
                        )}
                      </div>
                    </div>,
                    document.body,
                  )
                : null}
            </div>
          ) : null}

          <div className="hidden rounded-lg border border-solid border-slate-200 bg-white p-5 lg:block">
            <div className="flex items-center gap-2">
              <span className="inline-flex h-9 w-9 items-center justify-center rounded-md bg-[#02665e]/10 text-[#02665e]">
                <CreditCard className="h-5 w-5" aria-hidden />
              </span>
              <h2 className="m-0 text-lg font-semibold text-slate-900">Payment methods</h2>
            </div>
            {/* Same rows as the stay page: method name left, the real brand marks right */}
            <div className="mt-4 grid grid-cols-1 gap-3">
              <PaymentRow label="Mobile money">
                <PaymentLogo src="/assets/M-pesa.png" alt="M-Pesa" />
                <PaymentLogo src="/assets/mix%20by%20yas.png" alt="Tigo Pesa (Yas)" />
                <PaymentLogo src="/assets/airtel_money.png" alt="Airtel Money" />
                <PaymentLogo src="/assets/halopesa.png" alt="HaloPesa" />
              </PaymentRow>
              <PaymentRow label="Card">
                <PaymentLogo src="/assets/visa_card.png" alt="Visa card" />
                <PaymentLogo src="/assets/Mastercard_Logo.png" alt="Mastercard" />
              </PaymentRow>
              <PaymentRow label="Bank transfer">
                <span className="inline-flex items-center justify-center rounded-md bg-white/90 p-1.5 shadow-sm ring-1 ring-black/5">
                  <Building2 className="h-6 w-6 flex-shrink-0 text-blue-600" aria-hidden />
                </span>
              </PaymentRow>
            </div>
          </div>

          {/* ── Tour chooser: pick one, see what matters, set travellers, book ── */}
          {selected ? (
            <OperatorTours
              tours={tourChoices}
              picked={selectedIdx}
              onPick={pickTour}
              onItinerary={setDetailsFor}
              money={money}
              travellers={selTravellers}
              least={selMin}
              most={selMax}
              group={groupText(selected) || `Up to ${selMax} people`}
              onTravellers={setTravellers}
              href={selHref}
              closed={previewOnly ? "Booking opens on your live profile" : "Booking unavailable"}
              shared={fromCollection ? recommendedIndex : -1}
              note={recommendedTour && recommendedIndex < 0 ? "The recommended tour is no longer listed." : undefined}
            />
          ) : null}
        </aside>
      </div>


      {/* Room for the phone booking bar so it never covers the last section */}
      {tours.length ? <div aria-hidden className="h-20 lg:hidden" /> : null}

      {/* Tour details: the summary on one side, the day-by-day timeline on the other */}
      {mounted && detailsFor != null && tours[detailsFor] ? createPortal(
        <TourDetailsModal
          pkg={tours[detailsFor]}
          operatorName={p.companyName || ""}
          priceText={(() => { const v = displayPrice(tours[detailsFor].pricePerPerson); return Number.isFinite(v) && v > 0 ? money(v, String(tours[detailsFor].currency || "USD").toUpperCase()) : null; })()}
          bookUrl={(() => {
            // Straight to checkout: the chosen traveller count if this is the selected tour, else its minimum
            const href = bookHref(tours[detailsFor], detailsFor);
            if (!href) return null;
            const count = detailsFor === selectedIdx ? selTravellers : Math.max(1, Number(tours[detailsFor].minPax) || 1);
            return `${href}&travelers=${count}`;
          })()}
          onClose={() => setDetailsFor(null)}
        />,
        document.body,
      ) : null}

      {/* The photos as a journey, one stop per photo group */}
      {mounted && lightbox != null && photos.length ? createPortal(
        <PhotoTour
          name={p.companyName || "Tour operator"}
          chapters={photoSections.map((section) => ({ key: section.key, label: section.label, facts: photoFacts(section.key, p, sites, location), photos: section.idxs.map((index) => photos[index]) }))}
          start={lightbox}
          onClose={() => setLightbox(null)}
          action={tours.length ? { label: "See tours", onClick: () => { setLightbox(null); requestAnimationFrame(scrollToTours); } } : undefined}
        />,
        document.body,
      ) : null}
    </div>
  );
}

/** Payment rows copied from the stay page (PaymentModePill / PaymentLogo). */
function PaymentLogo({ src, alt }: { src: string; alt: string }) {
  return (
    <span className="inline-flex items-center justify-center rounded-md bg-white p-1 ring-1 ring-black/5">
      <span className="relative block h-6 w-6">
        <Image src={src} alt={alt} fill sizes="24px" className="object-contain" />
      </span>
    </span>
  );
}

function PaymentRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div
      title={label}
      className="group box-border flex w-full min-w-0 select-none flex-wrap items-center justify-between gap-2 rounded-md border border-solid border-slate-200 bg-slate-50 px-3 py-2 text-slate-800 shadow-sm shadow-transparent hover:border-slate-300 hover:bg-white active:scale-[0.98] motion-safe:transition-all motion-safe:duration-200 motion-safe:ease-out motion-safe:hover:-translate-y-0.5 motion-safe:hover:shadow-sm"
    >
      <span className="whitespace-nowrap text-sm font-semibold text-slate-700">{label}</span>
      <span className="flex min-w-0 flex-wrap items-center justify-end gap-1.5">{children}</span>
    </div>
  );
}

/** Each experience gets an icon and colour that says what it is at a glance. */
function experienceLook(name: string): { Icon: typeof Check; bg: string; fg: string; hex: string } {
  const n = name.toLowerCase();
  if (/beach|marine|ocean|sea|island|zanzibar/.test(n)) return { Icon: Waves, bg: "bg-sky-50", fg: "text-sky-700", hex: "#0284c7" };
  if (/wildlife|safari|game/.test(n)) return { Icon: PawPrint, bg: "bg-amber-50", fg: "text-amber-700", hex: "#d97706" };
  if (/mountain|hik|trek|climb/.test(n)) return { Icon: Mountain, bg: "bg-emerald-50", fg: "text-emerald-700", hex: "#059669" };
  if (/city|town|day tour/.test(n) && !/cultur|heritage|history/.test(n)) return { Icon: Building2, bg: "bg-violet-50", fg: "text-violet-700", hex: "#7c3aed" };
  if (/cultur|heritage|history/.test(n)) return { Icon: Landmark, bg: "bg-rose-50", fg: "text-rose-700", hex: "#e11d48" };
  if (/camp|adventure/.test(n)) return { Icon: Tent, bg: "bg-lime-50", fg: "text-lime-700", hex: "#65a30d" };
  if (/common|transfer|airport|transport|service/.test(n)) return { Icon: Plane, bg: "bg-indigo-50", fg: "text-indigo-700", hex: "#4f46e5" };
  return { Icon: Compass, bg: "bg-[#02665e]/[0.08]", fg: "text-[#02665e]", hex: "#02665e" };
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "May", "may", "05" and "5" all read as index 4. */
function monthIndex(value: string): number | null {
  const v = String(value || "").trim().toLowerCase();
  if (!v) return null;
  if (/^\d{1,2}$/.test(v)) {
    const n = Number(v);
    return n >= 1 && n <= 12 ? n - 1 : null;
  }
  const i = MONTHS.findIndex((m) => v.startsWith(m.toLowerCase()));
  return i >= 0 ? i : null;
}


function tourDays(pkg: PublicPackage) {
  const match = durationText(pkg.duration).match(/^(\d+)\s*days?\b/i);
  return match ? Number(match[1]) : 0;
}


/**
 * Languages are typed freely by operators. Show the proper name and its
 * ISO 639-1 code (so Portuguese reads PT, not PO), fixing common spellings.
 */
const LANGUAGE_CODES: Array<[RegExp, string, string]> = [
  [/^english$/i, "English", "EN"],
  [/^(ki)?swahili$/i, "Swahili", "SW"],
  [/^fran(c|ç)ais$|^french$/i, "French", "FR"],
  [/^german$|^deutsch$/i, "German", "DE"],
  [/^spanish$|^espa(n|ñ)ol$/i, "Spanish", "ES"],
  [/^italian(o)?$/i, "Italian", "IT"],
  [/^portugu(e|ê)s(e)?$/i, "Portuguese", "PT"],
  [/^dutch$/i, "Dutch", "NL"],
  [/^russian$/i, "Russian", "RU"],
  [/^(mandarin|chinese)$/i, "Chinese", "ZH"],
  [/^japanese$/i, "Japanese", "JA"],
  [/^korean$/i, "Korean", "KO"],
  [/^arabic$/i, "Arabic", "AR"],
  [/^hindi$/i, "Hindi", "HI"],
  [/^hebrew$/i, "Hebrew", "HE"],
  [/^polish$/i, "Polish", "PL"],
  [/^swedish$/i, "Swedish", "SV"],
  [/^turkish$/i, "Turkish", "TR"],
];

function languageLook(raw: string): { name: string; code: string } {
  const value = raw.trim();
  for (const [pattern, name, code] of LANGUAGE_CODES) {
    if (pattern.test(value)) return { name, code };
  }
  const name = value.charAt(0).toUpperCase() + value.slice(1);
  return { name, code: name.slice(0, 2).toUpperCase() };
}

/** The right silhouette for the vehicle type. */
function vehicleIcon(type: string): typeof Check {
  const t = type.toLowerCase();
  if (/boat|ferry|dhow|ship/.test(t)) return Ship;
  if (/bus|coaster|minibus|van/.test(t)) return Bus;
  if (/truck|overland/.test(t)) return Truck;
  if (/suv|saloon|sedan|private car/.test(t)) return CarFront;
  return Car;
}

/** What each service mode means for the traveller, in plain words. */
function vehicleModeLook(mode: string): { label: string; hint: string } {
  const m = mode.toLowerCase();
  if (/private/.test(m)) return { label: "Private", hint: "Only your group" };
  if (/shared|group/.test(m)) return { label: "Shared", hint: "Ride with other travellers" };
  if (/schedul/.test(m)) return { label: "Scheduled", hint: "Set departure times" };
  if (/demand|request/.test(m)) return { label: "On request", hint: "Arranged when you book" };
  if (/corporate|contract/.test(m)) return { label: "Corporate", hint: "Company and contract trips" };
  return { label: mode, hint: "" };
}

/** Ownership as a traveller would read it; unknown values are not shown. */
function vehicleOwnership(ownedBy: string): { label: string; strong: boolean } | null {
  const o = ownedBy.toLowerCase();
  if (/company|own fleet|self/.test(o)) return { label: "Operator's own vehicle", strong: true };
  if (/partner/.test(o)) return { label: "Partner vehicle", strong: false };
  if (/rent|hire/.test(o)) return { label: "Hired for your trip", strong: false };
  return null;
}

/** An icon that says what each piece of equipment is. */
function toolIcon(name: string): typeof Check {
  const n = name.toLowerCase();
  if (/first.?aid|medical|medic/.test(n)) return HeartPulse;
  if (/satellite/.test(n)) return SatelliteDish;
  if (/radio|walkie/.test(n)) return Radio;
  if (/translat|language|interpret/.test(n)) return Languages;
  if (/photo|camera/.test(n)) return Camera;
  if (/camp|tent/.test(n)) return Tent;
  if (/driver/.test(n)) return Car;
  if (/guide/.test(n)) return UserCheck;
  if (/binocular|scope/.test(n)) return Eye;
  if (/wifi|internet/.test(n)) return Wifi;
  return Wrench;
}

/** Park, lake, island, mountain or town: each place type gets its own mark. */
function placeLook(name: string): { Icon: typeof Check; kind: string; hex: string } {
  const n = name.toLowerCase();
  if (/national park|\bnp\b|park/.test(n)) return { Icon: Trees, kind: "National park", hex: "#059669" };
  if (/conservation|reserve|sanctuary|game/.test(n)) return { Icon: PawPrint, kind: "Reserve", hex: "#d97706" };
  if (/lake|river|falls|spring/.test(n)) return { Icon: Waves, kind: "Lake and water", hex: "#0284c7" };
  if (/island|zanzibar|pemba|mafia|beach|coast/.test(n)) return { Icon: Palmtree, kind: "Island and coast", hex: "#0891b2" };
  if (/mount|kilimanjaro|meru|crater|hill/.test(n)) return { Icon: Mountain, kind: "Mountain", hex: "#7c3aed" };
  return { Icon: MapPin, kind: "Destination", hex: "#02665e" };
}

/** Familiar landmarks lead each category's short preview when the operator covers them. */
function placePreviewRank(name: string): number {
  const place = name.toLowerCase();
  if (place.includes("serengeti")) return 0;
  if (place.includes("kilimanjaro")) return 1;
  if (place.includes("zanzibar")) return 2;
  if (place.includes("ngorongoro")) return 3;
  return 4;
}

/** A service's own icon, so the list reads at a glance instead of as a checklist. Order matters. */
function serviceIcon(name: string): typeof Check {
  const n = name.toLowerCase();
  if (/airport|flight|pickup|pick-up|drop-off/.test(n)) return Plane;
  if (/cross-border|inter-city|road/.test(n)) return Route;
  if (/transfer|transport|shuttle/.test(n)) return Car;
  if (/night/.test(n)) return Moon;
  if (/bird/.test(n)) return Bird;
  if (/photo|film|camera/.test(n)) return Camera;
  if (/walk/.test(n)) return Footprints;
  if (/game drive/.test(n)) return CarFront;
  if (/migration|wildlife|safari/.test(n)) return PawPrint;
  if (/snorkel|diving|scuba|swim/.test(n)) return Waves;
  if (/fishing/.test(n)) return Fish;
  if (/boat|dhow|cruise|ferry|sail/.test(n)) return Ship;
  if (/island|beach|zanzibar/.test(n)) return Palmtree;
  if (/kilimanjaro|meru|trek|climb|summit/.test(n)) return Mountain;
  if (/hike|nature|forest/.test(n)) return Trees;
  if (/hotel|lodge|accommodation/.test(n)) return Building2;
  if (/camp/.test(n)) return Tent;
  if (/emergency|24\/7|medical|first aid/.test(n)) return HeartPulse;
  if (/insurance/.test(n)) return ShieldCheck;
  if (/visa|document|permit/.test(n)) return FileText;
  if (/meet|greet|guide/.test(n)) return UserCheck;
  if (/village|maasai|community|cultur/.test(n)) return Users;
  if (/spice|farm|coffee|garden/.test(n)) return Sprout;
  if (/cook|food|dining|meal/.test(n)) return Utensils;
  if (/market|shopping/.test(n)) return ShoppingBasket;
  if (/museum|landmark|histor|heritage/.test(n)) return Landmark;
  if (/city|sightseeing|town/.test(n)) return MapPin;
  return Check;
}

// ── Tour details: the timeline is the product ────────────────────────────

function toMinutes(value: string): number | null {
  const m = String(value || "").trim().match(/^(\d{1,2}):(\d{2})/);
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  return h <= 23 && min <= 59 ? h * 60 + min : null;
}

function lengthText(minutes: number): string {
  if (minutes <= 0) return "";
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (!h) return `${m} min`;
  return m ? `${h} h ${m} min` : `${h} h`;
}

/** Morning, afternoon or evening, each with its own mark and colour on the rail. */
function dayPart(minutes: number | null): { label: string; Icon: typeof Sun; dot: string; soft: string; text: string; hex: string } {
  if (minutes == null) return { label: "Anytime", Icon: Clock3, dot: "bg-slate-400", soft: "bg-slate-100", text: "text-slate-600", hex: "#94a3b8" };
  if (minutes < 12 * 60) return { label: "Morning", Icon: Sunrise, dot: "bg-amber-400", soft: "bg-amber-50", text: "text-amber-700", hex: "#f59e0b" };
  if (minutes < 17 * 60) return { label: "Afternoon", Icon: Sun, dot: "bg-sky-500", soft: "bg-sky-50", text: "text-sky-700", hex: "#0ea5e9" };
  return { label: "Evening", Icon: Moon, dot: "bg-indigo-500", soft: "bg-indigo-50", text: "text-indigo-700", hex: "#6366f1" };
}

function difficultyTone(value: string): string {
  const v = value.toLowerCase();
  if (/hard|challeng|strenuous|difficult/.test(v)) return "bg-rose-50 text-rose-700 ring-rose-200";
  if (/moderate|medium/.test(v)) return "bg-amber-50 text-amber-800 ring-amber-200";
  return "bg-emerald-50 text-emerald-700 ring-emerald-200";
}

/**
 * Full tour details. Left: what the tour is (facts, story, inclusions,
 * meeting point). Right: the journey as a real timetable, each day a stop on
 * one spine, each activity on a rail marked by time of day and length, so a
 * traveller sees exactly how their days are spent before paying.
 */
function TourDetailsModal({
  pkg,
  operatorName,
  priceText,
  bookUrl,
  onClose,
}: {
  pkg: PublicPackage;
  operatorName: string;
  priceText: string | null;
  bookUrl: string | null;
  onClose: () => void;
}) {
  const days = [...(pkg.itinerary || [])].sort((a, b) => (Number(a.day) || 0) - (Number(b.day) || 0));
  const [activeDay, setActiveDay] = useState(0);
  const [storyOpen, setStoryOpen] = useState(false);
  const [pdfBlocked, setPdfBlocked] = useState(false);
  const moments = days.reduce((sum, d) => sum + (d.events?.length || 0), 0);

  // The whole package on one print-ready document, so it can be saved as a PDF and reviewed offline.
  const savePdf = async () => {
    setPdfBlocked(false);
    const tripDays = Math.max(days.length, Number(String(pkg.duration || "").match(/\d+/)?.[0]) || 0);
    const ok = await printTourItinerary({
      name: pkg.name,
      operatorName,
      category: pkg.category,
      destination: pkg.destination,
      duration: durationText(pkg.duration),
      group: groupText(pkg),
      travel: pkg.mode,
      stay: pkg.accommodation,
      meals: pkg.mealPlan,
      difficulty: pkg.difficulty,
      meetingPoint: pkg.meetingPoint,
      priceText,
      discount: discountText(pkg),
      description: pkg.description || "",
      notes: pkg.notes || "",
      included: pkg.included || [],
      excluded: pkg.excluded || [],
      tripDays,
      days: days.map((d, i) => ({
        n: Number(d.day) || i + 1,
        title: d.title || "",
        description: d.description || "",
        events: (d.events || []).map((ev) => ({ startTime: ev.startTime || "", endTime: ev.endTime || "", activity: ev.activity || "", difficulty: ev.difficulty || "" })),
      })),
      pageUrl: window.location.href.split("#")[0],
    });
    if (!ok) setPdfBlocked(true);
  };

  // Keep the day tabs in step with the day being read
  useEffect(() => {
    const section = document.getElementById("tour-journey-scroll");
    // Large screens scroll the timeline column; phones scroll the whole body
    const root = section && section.scrollHeight > section.clientHeight + 1 ? section : section?.parentElement;
    if (!section || !root || typeof IntersectionObserver === "undefined" || !days.length) return;
    const io = new IntersectionObserver(
      (entries) => {
        const hit = entries.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0];
        const idx = Number(hit?.target.getAttribute("data-day-index"));
        if (Number.isFinite(idx)) setActiveDay(idx);
      },
      { root, rootMargin: "-20% 0px -65% 0px", threshold: 0 },
    );
    section.querySelectorAll("[data-day-index]").forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, [days.length]);

  const goToDay = (idx: number) => {
    setActiveDay(idx);
    document.getElementById(`tour-day-${idx}`)?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  // Journey summary from the itinerary itself
  const glance = (() => {
    if (!days.length) return null;
    const perDay = days.map((d) => d.events?.length || 0);
    const total = perDay.reduce((a, b) => a + b, 0);
    if (!total) return null;
    const all = days.flatMap((d) => d.events || []);
    const starts = all.map((e) => ({ m: toMinutes(e.startTime), t: e.startTime })).filter((x): x is { m: number; t: string } => x.m != null);
    const ends = all.map((e) => ({ m: toMinutes(e.endTime), t: e.endTime })).filter((x): x is { m: number; t: string } => x.m != null);
    const parts = [8 * 60, 13 * 60, 19 * 60].map((probe) => {
      const part = dayPart(probe);
      return { label: part.label, hex: part.hex, count: starts.filter((s) => dayPart(s.m).label === part.label).length };
    });
    const earliest = starts.length ? starts.reduce((a, b) => (b.m < a.m ? b : a)).t : "";
    const latest = ends.length ? ends.reduce((a, b) => (b.m > a.m ? b : a)).t : "";
    return { perDay, total, max: Math.max(1, ...perDay), parts, timed: starts.length, earliest, latest };
  })();

  const facts = [
    { label: "Duration", value: durationText(pkg.duration), Icon: Clock3 },
    { label: "Group", value: groupText(pkg), Icon: Users },
    { label: "Travel", value: pkg.mode, Icon: Car },
    { label: pkg.accommodation ? "Stay" : "Meals", value: pkg.accommodation || pkg.mealPlan, Icon: pkg.accommodation ? Landmark : Utensils },
  ];

  return (
    <div
      className="fixed inset-0 z-[2147483000] flex items-end justify-center bg-slate-950/55 backdrop-blur-[2px] sm:items-center sm:p-3"
      role="dialog"
      aria-modal="true"
      aria-label={pkg.name || "Tour details"}
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <div id="tour-details-modal" className="flex h-[96dvh] w-full max-w-7xl flex-col overflow-hidden rounded-t-lg bg-white shadow-2xl sm:h-[94dvh] sm:rounded-lg">
        <style>{"#tour-details-modal, #tour-details-modal * { box-sizing: border-box; }"}</style>

        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-0 border-b border-solid border-slate-100 px-5 py-2.5 sm:px-6">
          <div className="min-w-0">
            <div className="text-[11px] font-bold tracking-[0.08em] text-[#02665e]">{[pkg.category, pkg.destination].filter(Boolean).join(" · ") || "Tour package"}</div>
            <h2 className="m-0 mt-0.5 text-lg font-bold leading-tight tracking-tight text-slate-950 sm:text-xl">{pkg.name || "Tour"}</h2>
          </div>
          <div className="flex flex-shrink-0 items-center gap-2">
            {pdfBlocked ? <span className="hidden text-[11.5px] text-rose-600 sm:inline">Allow pop-ups to save the PDF</span> : null}
            <button
              type="button"
              onClick={savePdf}
              title="Opens a print-ready copy of the full itinerary. Choose Save as PDF."
              className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-md border border-solid border-[#02665e] bg-white px-3 text-[13px] font-semibold text-[#02665e] transition-colors hover:bg-[#02665e]/[0.05] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#02665e]"
            >
              <Download className="h-4 w-4" aria-hidden />
              <span className="hidden sm:inline">Save as PDF</span>
              <span className="sm:hidden">PDF</span>
            </button>
            <button type="button" onClick={onClose} aria-label="Close" className="inline-flex h-9 w-9 flex-shrink-0 cursor-pointer items-center justify-center rounded-md border border-solid border-slate-200 bg-white text-slate-700 hover:bg-slate-50">
              <X className="h-4 w-4" aria-hidden />
            </button>
          </div>
        </div>

        <div className="grid min-h-0 flex-1 grid-cols-1 overflow-y-auto lg:grid-cols-[minmax(0,340px)_minmax(0,1fr)] lg:overflow-hidden">
          {/* ── Left: what the tour is ── */}
          <aside className="space-y-3.5 border-0 border-b border-solid border-slate-100 bg-slate-50/60 px-5 py-3.5 sm:px-6 lg:overflow-y-auto lg:border-b-0 lg:border-r lg:px-4">
            {/* Facts: one compact strip */}
            <div className="grid grid-cols-2 overflow-hidden rounded-lg border border-solid border-slate-200 bg-white">
              {facts.map(({ label, value, Icon }, i) => (
                <div key={label} className={["flex min-w-0 items-start gap-2 border-0 border-solid border-slate-100 px-3 py-2", i % 2 === 1 ? "border-l" : "", i >= 2 ? "border-t" : ""].join(" ")}>
                  <Icon className="mt-0.5 h-3.5 w-3.5 flex-shrink-0 text-[#02665e]" aria-hidden />
                  <div className="min-w-0 leading-tight">
                    <div className="text-[11px] text-slate-500">{label}</div>
                    <div className="line-clamp-2 break-words text-[12.5px] font-semibold text-slate-800" title={value || ""}>{value || "Not set"}</div>
                  </div>
                </div>
              ))}
            </div>

            {/* The journey in one look: activity per day, and how the days are spent */}
            {glance ? (
              <div className="rounded-lg border border-solid border-slate-200 bg-white p-3">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-[12px] font-semibold text-[#02665e]">Journey at a glance</span>
                  <span className="text-[11px] tabular-nums text-slate-500">{glance.total} activit{glance.total === 1 ? "y" : "ies"}</span>
                </div>

                {/* Activity per day: tap a bar to jump to that day */}
                <div className="mt-2.5 flex h-16 items-end gap-1">
                  {glance.perDay.map((count, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => goToDay(idx)}
                      title={`Day ${days[idx]?.day || idx + 1}: ${count} activit${count === 1 ? "y" : "ies"}`}
                      className="group flex h-full min-w-0 flex-1 cursor-pointer flex-col items-center justify-end gap-1 border-0 bg-transparent p-0"
                    >
                      <span
                        className={`w-full max-w-[28px] rounded-md transition-colors ${idx === activeDay ? "bg-[#02665e]" : "bg-[#02665e]/25 group-hover:bg-[#02665e]/45"}`}
                        style={{ height: `${Math.max(10, (count / glance.max) * 100)}%` }}
                      />
                      <span className={`text-[10px] font-semibold tabular-nums ${idx === activeDay ? "text-[#02665e]" : "text-slate-400"}`}>D{days[idx]?.day || idx + 1}</span>
                    </button>
                  ))}
                </div>

                {/* Time of day split */}
                {glance.timed ? (
                  <div className="mt-3 border-0 border-t border-dashed border-slate-200 pt-2.5">
                    <div className="flex h-2 overflow-hidden rounded-full bg-slate-100">
                      {glance.parts.map((p) => (p.count ? <span key={p.label} style={{ width: `${(p.count / glance.timed) * 100}%`, background: p.hex }} /> : null))}
                    </div>
                    <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1">
                      {glance.parts.map((p) => (
                        <span key={p.label} className="inline-flex items-center gap-1 text-[11px] text-slate-600">
                          <span className="h-1.5 w-1.5 rounded-full" style={{ background: p.hex }} />
                          {p.label} <span className="font-semibold tabular-nums text-slate-900">{p.count}</span>
                        </span>
                      ))}
                    </div>
                  </div>
                ) : null}

                {glance.earliest || glance.latest ? (
                  <div className="mt-2.5 grid grid-cols-2 gap-2">
                    {glance.earliest ? (
                      <div className="rounded-lg bg-amber-50/70 px-2.5 py-1.5 leading-tight">
                        <div className="text-[11px] font-medium text-amber-800">Earliest start</div>
                        <div className="text-[13px] font-bold tabular-nums text-slate-900">{glance.earliest}</div>
                      </div>
                    ) : null}
                    {glance.latest ? (
                      <div className="rounded-lg bg-indigo-50/70 px-2.5 py-1.5 leading-tight">
                        <div className="text-[11px] font-medium text-indigo-800">Latest finish</div>
                        <div className="text-[13px] font-bold tabular-nums text-slate-900">{glance.latest}</div>
                      </div>
                    ) : null}
                  </div>
                ) : null}
              </div>
            ) : null}

            {/* Story: a short read, open on demand */}
            {pkg.description ? (
              <div>
                <p className={`m-0 whitespace-pre-wrap text-[13.5px] leading-6 text-slate-700 ${storyOpen ? "" : "line-clamp-3"}`}>{pkg.description}</p>
                {pkg.description.length > 160 ? (
                  <button type="button" onClick={() => setStoryOpen((v) => !v)} className="mt-1 cursor-pointer border-0 bg-transparent p-0 text-[12.5px] font-semibold text-[#02665e] hover:underline">
                    {storyOpen ? "Show less" : "Read more"}
                  </button>
                ) : null}
              </div>
            ) : null}

            {pkg.notes && pkg.notes.trim() !== String(pkg.description || "").trim() ? (
              <p className="m-0 rounded-lg bg-white px-3 py-2 text-[12.5px] leading-relaxed text-slate-600 ring-1 ring-slate-200">
                <span className="font-semibold text-slate-900">Operator note: </span>{pkg.notes}
              </p>
            ) : null}

            {/* Covered or not, as two tight rows of tags */}
            {pkg.included?.length || pkg.excluded?.length ? (
              <div className="overflow-hidden rounded-xl border border-solid border-slate-200 bg-white">
                {pkg.included?.length ? (
                  <div className="px-3.5 py-3">
                    <div className="mb-2.5 flex items-center justify-between gap-2">
                      <span className="flex items-center gap-2 text-[13px] font-semibold text-slate-900">
                        <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-emerald-600 text-white">
                          <Check className="h-3.5 w-3.5" strokeWidth={3} aria-hidden />
                        </span>
                        Included
                      </span>
                      <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold tabular-nums text-emerald-700">{pkg.included.length}</span>
                    </div>
                    <ul className="m-0 grid list-none grid-cols-2 gap-x-3 gap-y-2 p-0">
                      {pkg.included.map((item) => (
                        <li key={item} className="flex min-w-0 items-start gap-2 text-[12.5px] leading-[18px] text-slate-800">
                          <Check className="mt-0.5 h-3.5 w-3.5 flex-shrink-0 text-emerald-600" strokeWidth={2.8} aria-hidden />
                          <span className="min-w-0">{item}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
                {pkg.excluded?.length ? (
                  <div className={`bg-slate-50/80 px-3.5 py-3 ${pkg.included?.length ? "border-0 border-t border-solid border-slate-100" : ""}`}>
                    <div className="mb-2.5 flex items-center justify-between gap-2">
                      <span className="flex min-w-0 items-center gap-2 text-[13px] font-semibold text-slate-900">
                        <span className="inline-flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-full bg-white text-rose-500 ring-1 ring-inset ring-rose-200">
                          <X className="h-3.5 w-3.5" strokeWidth={3} aria-hidden />
                        </span>
                        <span className="min-w-0">
                          Not included
                          <span className="ml-1.5 text-[11.5px] font-normal text-slate-500">budget for these</span>
                        </span>
                      </span>
                      <span className="flex-shrink-0 rounded-full bg-white px-2 py-0.5 text-[11px] font-semibold tabular-nums text-slate-500 ring-1 ring-inset ring-slate-200">{pkg.excluded.length}</span>
                    </div>
                    <ul className="m-0 grid list-none grid-cols-2 gap-x-3 gap-y-2 p-0">
                      {pkg.excluded.map((item) => (
                        <li key={item} className="flex min-w-0 items-start gap-2 text-[12.5px] leading-[18px] text-slate-600">
                          <X className="mt-0.5 h-3.5 w-3.5 flex-shrink-0 text-rose-400" strokeWidth={2.8} aria-hidden />
                          <span className="min-w-0">{item}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
              </div>
            ) : null}

            {pkg.meetingPoint ? (
              <div className="flex items-center gap-2 text-[12.5px] text-slate-700">
                <MapPin className="h-3.5 w-3.5 flex-shrink-0 text-[#02665e]" aria-hidden />
                <span className="min-w-0"><span className="font-semibold text-slate-900">Meet at </span>{pkg.meetingPoint}</span>
              </div>
            ) : null}
          </aside>

          {/* ── Right: the journey ── */}
          <section id="tour-journey-scroll" className="relative min-w-0 lg:overflow-y-auto">
            <div className="sticky top-0 z-10 border-0 border-b border-solid border-slate-100 bg-white/95 px-5 pb-3 pt-3.5 backdrop-blur sm:px-6">
              <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
                <div className="min-w-0 leading-tight">
                  <h3 className="m-0 text-[16px] font-bold tracking-tight text-slate-950">Your journey, day by day</h3>
                  <p className="m-0 mt-1 text-[12px] text-slate-500">
                    {days.length ? `${days.length} day${days.length === 1 ? "" : "s"} planned` : "Itinerary shared after booking"}
                    {moments ? ` · ${moments} scheduled moment${moments === 1 ? "" : "s"}` : ""}
                  </p>
                </div>
                {/* NoLSAF's part in this plan, said once and plainly */}
                <div
                  title="Kept on record with your booking and followed live in your NoLSAF account. If the trip differs from this plan, NoLSAF steps in."
                  className="flex max-w-full items-center gap-1.5 rounded-md bg-[#02665e]/[0.07] py-0.5 pl-0.5 pr-2.5 ring-1 ring-inset ring-[#02665e]/15"
                >
                  <span className="inline-flex h-5 w-5 flex-shrink-0 items-center justify-center rounded-full bg-[#02665e] text-white">
                    <ShieldCheck className="h-3 w-3" aria-hidden />
                  </span>
                  <span className="min-w-0 truncate text-[11.5px] font-semibold text-[#024d47]">Protected by NoLSAF</span>
                  <span className="hidden text-[11px] text-[#02665e]/70 sm:inline">· tracked live</span>
                </div>
              </div>
              {days.length > 1 ? (
                <div className="mt-3 flex items-center justify-between gap-3">
                  <div className="min-w-0 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                    <div role="tablist" aria-label="Jump to a day" className="inline-flex gap-1 rounded-full bg-slate-100 p-1">
                      {days.map((day, idx) => {
                        const count = day.events?.length || 0;
                        const active = idx === activeDay;
                        return (
                          <button
                            key={day.id || idx}
                            type="button"
                            role="tab"
                            aria-selected={active}
                            onClick={() => goToDay(idx)}
                            title={day.title || undefined}
                            className={[
                              "inline-flex h-8 flex-shrink-0 cursor-pointer items-center gap-2 rounded-full border-0 pl-3.5 pr-1.5 text-[12.5px] font-semibold transition-all duration-200",
                              active ? "bg-white text-[#02665e] shadow-[0_2px_8px_-2px_rgba(15,23,42,0.2)]" : "bg-transparent text-slate-600 hover:text-slate-900",
                            ].join(" ")}
                          >
                            Day {day.day || idx + 1}
                            <span className={`inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1.5 text-[10.5px] font-bold tabular-nums ${active ? "bg-[#02665e] text-white" : "bg-white text-slate-500"}`}>{count}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                  <div className="hidden flex-shrink-0 items-center gap-3 text-[11px] text-slate-500 sm:flex">
                    {[dayPart(8 * 60), dayPart(13 * 60), dayPart(19 * 60)].map((part) => (
                      <span key={part.label} className="inline-flex items-center gap-1.5"><span className={`h-2 w-2 rounded-full ${part.dot}`} />{part.label}</span>
                    ))}
                  </div>
                </div>
              ) : null}
            </div>

            {days.length ? (
              <ol className="m-0 list-none px-5 pb-6 pt-4 sm:px-6">
                {days.map((day, idx) => {
                  const events = [...(day.events || [])].sort((a, b) => (toMinutes(a.startTime) ?? 9999) - (toMinutes(b.startTime) ?? 9999));
                  const starts = events.map((e) => toMinutes(e.startTime)).filter((v): v is number => v != null);
                  const ends = events.map((e) => toMinutes(e.endTime) ?? toMinutes(e.startTime)).filter((v): v is number => v != null);
                  const span = starts.length && ends.length ? `${events.find((e) => toMinutes(e.startTime) === Math.min(...starts))?.startTime} to ${events.find((e) => (toMinutes(e.endTime) ?? toMinutes(e.startTime)) === Math.max(...ends))?.endTime || ""}`.replace(/ to $/, "") : "";
                  const last = idx === days.length - 1;
                  return (
                    <li key={day.id || idx} id={`tour-day-${idx}`} data-day-index={idx} className="relative scroll-mt-32 pb-6 pl-14 sm:pl-16">
                      {/* The spine joining the days */}
                      {!last ? <span aria-hidden className="absolute bottom-0 left-[21px] top-12 w-0.5 bg-[repeating-linear-gradient(to_bottom,#cbd5e1_0_6px,transparent_6px_11px)] sm:left-[23px]" /> : null}
                      {/* Day marker */}
                      <span className="absolute left-0 top-0 flex h-11 w-11 flex-col items-center justify-center rounded-full bg-[#02665e] text-white shadow-[0_8px_18px_-10px_rgba(2,102,94,0.8)] sm:h-12 sm:w-12">
                        <span className="text-[10px] font-medium text-white/75">Day</span>
                        <span className="text-[17px] font-black leading-none tabular-nums">{String(day.day || idx + 1).padStart(2, "0")}</span>
                      </span>

                      <div className="overflow-hidden rounded-lg border border-solid border-slate-200 bg-white shadow-sm">
                        <div className="px-4 pb-3 pt-3.5 sm:px-5">
                          <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
                            <h4 className="m-0 text-[16px] font-bold leading-snug text-slate-900">{day.title || `Day ${day.day || idx + 1}`}</h4>
                            {span || events.length ? (
                              <span className="inline-flex items-center gap-1.5 rounded-md bg-slate-100 px-2.5 py-0.5 text-[11.5px] font-semibold tabular-nums text-slate-600">
                                <Clock3 className="h-3 w-3" aria-hidden />
                                {[span, events.length ? `${events.length} activit${events.length === 1 ? "y" : "ies"}` : ""].filter(Boolean).join(" · ")}
                              </span>
                            ) : null}
                          </div>
                          {day.description ? <p className="m-0 mt-1.5 text-[13.5px] leading-relaxed text-slate-600">{day.description}</p> : null}
                        </div>

                        {events.length ? (
                          <ol className="m-0 list-none border-0 border-t border-solid border-slate-100 bg-slate-50/50 px-4 py-3 sm:px-5">
                            {events.map((evt, n) => {
                              const start = toMinutes(evt.startTime);
                              const end = toMinutes(evt.endTime);
                              const part = dayPart(start);
                              const length = start != null && end != null && end > start ? lengthText(end - start) : "";
                              const lastEvt = n === events.length - 1;
                              return (
                                <li key={evt.id || n} className="relative grid grid-cols-[4.25rem_1.75rem_minmax(0,1fr)] items-start gap-x-2 sm:grid-cols-[4.75rem_1.75rem_minmax(0,1fr)]">
                                  {/* Time */}
                                  <div className="pt-2 text-right leading-tight">
                                    <div className="text-[13.5px] font-bold tabular-nums text-slate-900">{evt.startTime || "Flexible"}</div>
                                    {evt.endTime ? <div className="text-[11px] tabular-nums text-slate-400">to {evt.endTime}</div> : null}
                                  </div>
                                  {/* Rail: a time-of-day badge, joined to the next one by a line that shifts colour as the day moves on */}
                                  <div className="relative flex h-full justify-center">
                                    {!lastEvt ? (
                                      <span
                                        aria-hidden
                                        className="absolute -bottom-2 top-8 w-0.5 rounded-full opacity-60"
                                        style={{ background: `linear-gradient(to bottom, ${part.hex}, ${dayPart(toMinutes(events[n + 1]?.startTime || "")).hex})` }}
                                      />
                                    ) : null}
                                    <span
                                      title={part.label}
                                      className={`relative mt-1.5 inline-flex h-7 w-7 items-center justify-center rounded-full border-2 border-solid shadow-[0_4px_10px_-4px_rgba(15,23,42,0.35)] ${part.soft}`}
                                      style={{ borderColor: part.hex }}
                                    >
                                      <part.Icon className="h-3.5 w-3.5" style={{ color: part.hex }} strokeWidth={2.4} aria-hidden />
                                    </span>
                                  </div>
                                  {/* Activity */}
                                  <div className={`min-w-0 ${lastEvt ? "" : "pb-2.5"}`}>
                                    <div className="rounded-md bg-white px-3 py-2 ring-1 ring-slate-200/80 sm:px-3.5 sm:py-2.5">
                                      {/* Activity left, its tags right: the row reads edge to edge */}
                                      <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between sm:gap-3">
                                        <div className="min-w-0 text-[14px] font-semibold leading-snug text-slate-900">{evt.activity || "Activity"}</div>
                                        <div className="flex flex-shrink-0 flex-wrap items-center gap-1.5 sm:justify-end">
                                          <span className={`inline-flex items-center gap-1 rounded px-2 py-px text-[10.5px] font-semibold ${part.soft} ${part.text}`}>
                                            <part.Icon className="h-3 w-3" aria-hidden />
                                            {part.label}
                                          </span>
                                          {length ? <span className="rounded bg-slate-100 px-2 py-px text-[10.5px] font-semibold tabular-nums text-slate-600">{length}</span> : null}
                                          {evt.difficulty ? (
                                            <span className={`rounded px-2 py-px text-[10.5px] font-semibold ring-1 ring-inset ${difficultyTone(evt.difficulty)}`}>{evt.difficulty}</span>
                                          ) : null}
                                        </div>
                                      </div>
                                      {/* Where this sits in the day: a 06:00 to 22:00 ruler */}
                                      {start != null ? (() => {
                                        const from = 6 * 60;
                                        const range = 16 * 60;
                                        const left = Math.min(100, Math.max(0, ((start - from) / range) * 100));
                                        const width = end != null && end > start ? Math.max(2, Math.min(100 - left, ((end - start) / range) * 100)) : 2;
                                        return (
                                          <div className="mt-2 flex items-center gap-2" aria-hidden>
                                            <span className="text-[9.5px] tabular-nums text-slate-300">06</span>
                                            <div className="relative h-1.5 flex-1 overflow-hidden rounded-full bg-slate-100">
                                              {[25, 50, 75].map((tick) => <span key={tick} className="absolute top-0 h-full w-px bg-white" style={{ left: `${tick}%` }} />)}
                                              <span className={`absolute top-0 h-full rounded-full ${part.dot}`} style={{ left: `${left}%`, width: `${width}%` }} />
                                            </div>
                                            <span className="text-[9.5px] tabular-nums text-slate-300">22</span>
                                          </div>
                                        );
                                      })() : null}
                                    </div>
                                  </div>
                                </li>
                              );
                            })}
                          </ol>
                        ) : null}
                      </div>
                    </li>
                  );
                })}
                {/* Journey end */}
                <li className="relative pl-14 sm:pl-16">
                  <span className="absolute left-0 top-0 flex h-11 w-11 items-center justify-center rounded-md border-2 border-dashed border-[#02665e]/40 bg-[#02665e]/[0.06] text-[#02665e] sm:h-12 sm:w-12">
                    <Flag className="h-5 w-5" aria-hidden />
                  </span>
                  <div className="flex min-h-[44px] flex-col justify-center leading-tight sm:min-h-[48px]">
                    <div className="text-[14px] font-bold text-slate-900">End of tour</div>
                    <div className="text-[12px] text-slate-500">Your timeline stays in your NoLSAF account, live during the trip.</div>
                  </div>
                </li>
              </ol>
            ) : (
              <div className="px-5 py-10 text-center sm:px-7">
                <span className="mx-auto inline-flex h-12 w-12 items-center justify-center rounded-lg bg-[#02665e]/10 text-[#02665e]"><Route className="h-6 w-6" aria-hidden /></span>
                <p className="m-0 mt-3 text-[14px] font-semibold text-slate-900">Day plan coming from the operator</p>
                <p className="m-0 mt-1 text-[13px] text-slate-500">You will get the full timeline in your account once you book.</p>
              </div>
            )}
          </section>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between gap-3 border-0 border-t border-solid border-slate-100 bg-white px-5 py-2.5 sm:px-6">
          <div className="leading-tight">
            <div className="text-[18px] font-black tabular-nums text-slate-900">{priceText || "Price on request"}</div>
            {priceText ? <div className="text-[11.5px] text-slate-500">per person{durationText(pkg.duration) ? ` · ${durationText(pkg.duration)}` : ""}</div> : null}
          </div>
          {bookUrl ? (
            <Link href={bookUrl} className="inline-flex h-11 items-center gap-1.5 rounded-lg bg-[#02665e] px-6 text-[15px] font-semibold text-white no-underline shadow-sm hover:bg-[#014e47]">
              Continue to book
              <ChevronRight className="h-4 w-4" aria-hidden />
            </Link>
          ) : null}
        </div>
      </div>
    </div>
  );
}
