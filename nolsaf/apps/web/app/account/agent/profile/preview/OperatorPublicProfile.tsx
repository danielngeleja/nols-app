"use client";

import { useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";
import { createPortal } from "react-dom";
import Image from "next/image";
import Link from "next/link";
import {
  BadgeCheck,
  Building2,
  Bus,
  CalendarClock,
  Car,
  CarFront,
  Ship,
  Truck,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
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
  Award,
  Bird,
  Fish,
  Footprints,
  ShoppingBasket,
  Sprout,
  Plus,
  PawPrint,
  Plane,
  Tent,
  Waves,
  CreditCard,
  Eye,
  FileText,
  Image as ImageIcon,
  Landmark,
  LayoutGrid,
  Lock,
  MapPin,
  Mountain,
  Package,
  PlusCircle,
  Share2,
  ShieldCheck,
  Sparkles,
  Star,
  Users,
  Utensils,
  Wrench,
  X,
} from "lucide-react";
import "@/styles/photo-tour.css";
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
const TILE_MOTION =
  "motion-safe:transition-transform motion-safe:duration-200 motion-safe:ease-out motion-safe:hover:scale-[1.01] motion-safe:active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#02665e]/30 focus-visible:ring-offset-2 focus-visible:ring-offset-white";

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
  previewOnly = false,
}: {
  profile: PublicOperatorProfileData;
  logoUrl: string | null;
  verified: boolean;
  verification: { certificateId: string; approvedAt: string | null; verificationUrl: string | null } | null;
  bookingKey: string | null;
  displayPrice: (raw: unknown) => number;
  recommendedTour?: string | null;
  previewOnly?: boolean;
}) {
  const [lightbox, setLightbox] = useState<number | null>(null);
  const [aboutOpen, setAboutOpen] = useState(false);
  const [shareNote, setShareNote] = useState<string | null>(null);
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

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
      { key: "proof", label: "Permits and awards", urls: c.proof || [] },
    ];
    const all: string[] = [];
    const sections: Array<{ key: string; label: string; idxs: number[] }> = [];
    for (const group of groups) {
      const idxs: number[] = [];
      for (const url of group.urls) {
        if (!url || all.includes(url)) continue;
        idxs.push(all.length);
        all.push(url);
      }
      if (idxs.length) sections.push({ key: group.key, label: group.label, idxs });
    }
    return { photos: all, photoSections: sections };
  }, [p]);
  const hasMorePhotos = photos.length > 3;

  const [allPhotosOpen, setAllPhotosOpen] = useState(false);
  const [allPhotosShown, setAllPhotosShown] = useState(false);
  const [activeTourKey, setActiveTourKey] = useState<string>("attractions");
  const openAllPhotos = () => {
    setAllPhotosOpen(true);
    requestAnimationFrame(() => setAllPhotosShown(true));
  };
  const closeAllPhotos = () => {
    setAllPhotosShown(false);
    window.setTimeout(() => setAllPhotosOpen(false), 180);
  };
  const openFromGrid = (idx: number) => {
    setAllPhotosShown(false);
    setAllPhotosOpen(false);
    requestAnimationFrame(() => setLightbox(idx));
  };
  const scrollToPhotoSection = (key: string) => {
    setActiveTourKey(key);
    document.getElementById(`photo-tour-${key}`)?.scrollIntoView({ behavior: "smooth", block: "start" });
  };
  useEffect(() => {
    if (!allPhotosOpen && lightbox == null) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (lightbox != null) setLightbox(null);
        if (allPhotosOpen) closeAllPhotos();
      }
      if (lightbox != null && photos.length > 1) {
        if (e.key === "ArrowRight") setLightbox((i) => (i == null ? i : i >= photos.length - 1 ? 0 : i + 1));
        if (e.key === "ArrowLeft") setLightbox((i) => (i == null ? i : i <= 0 ? photos.length - 1 : i - 1));
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [allPhotosOpen, lightbox, photos.length]);
  // Keep the active thumbnail centred in the filmstrip
  useEffect(() => {
    if (lightbox == null) return;
    document.getElementById(`op-lb-thumb-${lightbox}`)?.scrollIntoView({ behavior: "smooth", inline: "center", block: "nearest" });
  }, [lightbox]);
  // Highlight the section being viewed in the index as the tour scrolls
  useEffect(() => {
    if (!allPhotosOpen) return;
    const root = document.getElementById("photo-tour-scroll");
    if (!root || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(
      (entries) => {
        const visible = entries.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        const key = visible[0]?.target.getAttribute("data-tour-key");
        if (key) setActiveTourKey(key);
      },
      { root, rootMargin: "-15% 0px -70% 0px", threshold: 0 },
    );
    root.querySelectorAll("[data-tour-key]").forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, [allPhotosOpen, photoSections]);

  const tours = p.packageItems || [];
  const recommendedIndex = recommendedTour == null ? -1 : tours.findIndex((tour, index) => String(tour.id ?? index) === recommendedTour);
  const priced = tours
    .map((pkg, index) => ({ pkg, index, price: displayPrice(pkg.pricePerPerson), currency: String(pkg.currency || "USD").toUpperCase() }))
    .filter((row) => Number.isFinite(row.price) && row.price > 0);
  const cheapest = priced.reduce<(typeof priced)[number] | null>((low, row) => (!low || row.price < low.price ? row : low), null);
  const money = (value: number, currency: string) => `${currency} ${Math.round(value).toLocaleString("en-US")}`;
  const bookHref = (pkg: PublicPackage, index: number) =>
    bookingKey ? `/public/booking/tour-confirm?agentKey=${encodeURIComponent(bookingKey)}&packageId=${encodeURIComponent(String(pkg.id ?? index))}` : null;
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
  const aboutLong = String(p.description || "").length > 360;

  const fleet = {
    units: (p.vehicles || []).reduce((sum, v) => sum + (Number(v.quantity) || 1), 0),
    seats: (p.vehicles || []).reduce((sum, v) => sum + (Number(v.quantity) || 1) * (Number(v.seatsPerVehicle) || 0), 0),
  };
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
  // Each figure carries one line of proof from the profile, and the tours
  // figure jumps to the booking panel.
  const guides = Number(p.guidesAvailable) || 0;
  const keyFacts = [
    typeof p.yearsInOperation === "number"
      ? { Icon: CalendarClock, value: `${p.yearsInOperation}+`, label: "years operating", detail: p.yearsInOperation > 0 ? `Since ${new Date().getFullYear() - p.yearsInOperation} or earlier` : "" }
      : null,
    typeof p.teamSize === "number"
      ? { Icon: Users, value: String(p.teamSize), label: p.teamSize === 1 ? "team member" : "team members", detail: guides ? `${guides} guide${guides === 1 ? "" : "s"}` : "" }
      : null,
    languages.length
      ? { Icon: Languages, value: String(languages.length), label: languages.length === 1 ? "language" : "languages", detail: languages.join(", ") }
      : null,
    tours.length
      ? { Icon: Package, value: String(tours.length), label: tours.length === 1 ? "tour" : "tours", detail: cheapest ? `From ${money(cheapest.price, cheapest.currency)}` : "", href: "#toursSection" }
      : null,
    p.vehicles?.length
      ? { Icon: Car, value: String(fleet.units), label: fleet.units === 1 ? "vehicle" : "vehicles", detail: fleet.seats ? `${fleet.seats} seats in total` : "" }
      : null,
  ].filter((f): f is { Icon: typeof Users; value: string; label: string; detail: string; href?: string } => Boolean(f));

  const share = async () => {
    const url = typeof window !== "undefined" ? window.location.href : "";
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
  const [detailsFor, setDetailsFor] = useState<number | null>(() => recommendedIndex >= 0 ? recommendedIndex : null);
  const selectedIdx = pickedTour ?? cheapest?.index ?? 0;
  const selected = tours[selectedIdx] || null;
  const selMin = Math.max(1, Number(selected?.minPax) || 1);
  const selMax = Math.max(selMin, Number(selected?.maxPax) || 20);
  const selTravellers = Math.min(selMax, Math.max(selMin, travellers));
  const selPrice = selected ? displayPrice(selected.pricePerPerson) : NaN;
  const selCurrency = String(selected?.currency || "USD").toUpperCase();
  const selHasPrice = Number.isFinite(selPrice) && selPrice > 0;
  const selHref = selected ? bookHref(selected, selectedIdx) : null;
  const pickTour = (index: number) => {
    setPickedTour(index);
    setTravellers(Math.max(1, Number(tours[index]?.minPax) || 1));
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

      {/* ── Header: who they are, the facts a traveller checks first, and proof of verification ── */}
      <div className="overflow-hidden rounded-lg border border-solid border-slate-300/80 bg-white">
        <div className="px-4 pb-4 pt-3 sm:px-6 sm:pb-5 sm:pt-4">
          <div className="mb-3 flex items-center justify-between gap-3">
            <Link href="/public/tour-packages" className="inline-flex items-center gap-1 text-[12.5px] font-semibold text-slate-500 no-underline hover:text-[#02665e]">
              <ChevronRight className="h-3.5 w-3.5 rotate-180" aria-hidden />
              All tours
            </Link>
            <div className="flex items-center gap-2">
              {shareNote ? <span className="text-[12px] font-semibold text-[#02665e]">{shareNote}</span> : null}
              <button
                type="button"
                onClick={share}
                aria-label="Share this operator"
                className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-md border border-solid border-slate-300 bg-white text-slate-600 transition-colors hover:border-slate-400 hover:text-[#02665e]"
              >
                <Share2 className="h-4 w-4" aria-hidden />
              </button>
            </div>
          </div>

          <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between lg:gap-8">
            {/* Identity */}
            <div className="flex min-w-0 items-center gap-3.5">
              {logoUrl ? (
                <span className="relative h-14 w-14 flex-shrink-0 overflow-hidden rounded-lg bg-white ring-1 ring-slate-200">
                  <Image src={logoUrl} alt={`${p.companyName} logo`} fill sizes="56px" className="object-contain p-1" unoptimized />
                </span>
              ) : null}
              <div className="min-w-0">
                <p className="m-0 text-[12px] font-medium text-[#02665e]">
                  Tour operator
                  {typeof p.yearsInOperation === "number" && p.yearsInOperation > 0 ? (
                    <span className="text-slate-400"> · {p.yearsInOperation}+ years in business</span>
                  ) : null}
                </p>
                <h1 className="m-0 mt-0.5 break-words text-[22px] font-bold leading-tight tracking-tight text-slate-900 sm:text-[28px]">{p.companyName || "Tour operator"}</h1>
                {/* The three facts a traveller checks first, as one line */}
                <p className="m-0 mt-1.5 flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1 text-[13px] text-slate-600">
                  {ratingCount > 0 ? (
                    <span className="inline-flex items-center gap-1">
                      <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" aria-hidden />
                      <span className="font-semibold tabular-nums text-slate-900">{rating.toFixed(1)}</span>
                      <span>{ratingWord(rating)}</span>
                      <span className="text-slate-400">({ratingCount} rating{ratingCount === 1 ? "" : "s"})</span>
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 font-medium text-[#02665e]">
                      <Sparkles className="h-3.5 w-3.5" aria-hidden /> New on NoLSAF
                    </span>
                  )}
                  {location ? (
                    <>
                      <span aria-hidden className="text-slate-300">·</span>
                      <span className="inline-flex min-w-0 items-center gap-1">
                        <MapPin className="h-3.5 w-3.5 flex-shrink-0 text-slate-400" aria-hidden />
                        <span className="truncate">{location}</span>
                      </span>
                    </>
                  ) : null}
                  {tours.length ? (
                    <>
                      <span aria-hidden className="text-slate-300">·</span>
                      <button
                        type="button"
                        onClick={scrollToTours}
                        className="inline-flex cursor-pointer items-center gap-1 border-0 bg-transparent p-0 text-[13px] font-semibold text-[#02665e] [font-family:inherit] hover:underline"
                      >
                        <Package className="h-3.5 w-3.5" aria-hidden />
                        {tours.length} tour{tours.length === 1 ? "" : "s"}
                      </button>
                    </>
                  ) : null}
                </p>
              </div>
            </div>

            {/* Verification: one slim proof strip */}
            {verified ? (
              <div className="flex w-full flex-none items-center gap-3 rounded-lg border border-solid border-[#02665e]/20 bg-[#02665e]/[0.04] px-3 py-2.5 sm:w-auto lg:max-w-[340px]">
                <span className="flex h-8 w-8 flex-none items-center justify-center rounded-md bg-[#02665e] text-white">
                  <ShieldCheck className="h-4 w-4" aria-hidden />
                </span>
                <div className="min-w-0 flex-1 leading-tight">
                  <p className="m-0 text-[13px] font-semibold text-slate-900">Verified by NoLSAF</p>
                  <p className="m-0 mt-0.5 truncate text-[11.5px] text-slate-500">
                    {verification?.certificateId ? (
                      <>Certificate <span className="font-medium tabular-nums text-slate-700">{verification.certificateId}</span></>
                    ) : (
                      "Company and profile checked before listing"
                    )}
                  </p>
                </div>
                {verification?.verificationUrl ? (
                  <a href={verification.verificationUrl} target="_blank" rel="noopener noreferrer" className="inline-flex flex-shrink-0 items-center gap-0.5 text-[12px] font-semibold text-[#02665e] no-underline hover:underline">
                    View <ChevronRight className="h-3.5 w-3.5" aria-hidden />
                  </a>
                ) : (
                  <Link href="/verification-policy" className="inline-flex flex-shrink-0 items-center gap-0.5 text-[12px] font-semibold text-[#02665e] no-underline hover:underline">
                    How we verify <ChevronRight className="h-3.5 w-3.5" aria-hidden />
                  </Link>
                )}
              </div>
            ) : null}
          </div>
        </div>
      </div>

      {/* ── Gallery: one large, two stacked ── */}
      {photos.length ? (
        <div className="mt-6 grid grid-cols-1 gap-3 overflow-hidden rounded-lg border border-solid border-slate-200 md:grid-cols-3">
          <button type="button" onClick={() => setLightbox(0)} aria-label="Open photo gallery" className={`relative aspect-[16/10] cursor-pointer overflow-hidden rounded-lg border-0 bg-slate-100 p-0 md:col-span-2 ${TILE_MOTION}`}>
            <Image src={photos[0]} alt={`${p.companyName} photo 1`} fill sizes="(min-width: 768px) 66vw, 100vw" className="object-cover" unoptimized priority />
            <div className="absolute inset-0 bg-gradient-to-t from-black/55 via-black/0 to-black/0" />
          </button>
          <div className="grid grid-cols-2 gap-3 bg-white p-3 md:grid-cols-1">
            {[1, 2].map((i) => {
              const opensTour = i === 2 && hasMorePhotos;
              return photos[i] ? (
                <button
                  key={i}
                  type="button"
                  onClick={() => (opensTour ? openAllPhotos() : setLightbox(i))}
                  aria-label={opensTour ? "View all photos" : `Open photo ${i + 1}`}
                  className={`relative aspect-[16/10] cursor-pointer overflow-hidden rounded-lg border-0 bg-slate-100 p-0 ${TILE_MOTION}`}
                >
                  <Image src={photos[i]} alt={`${p.companyName} photo ${i + 1}`} fill sizes="(min-width: 768px) 22vw, 50vw" className="object-cover" unoptimized priority />
                  {opensTour ? (
                    <div className="absolute bottom-3 right-3">
                      <div className="inline-flex items-center gap-1.5 rounded bg-black/60 px-2.5 py-1.5 shadow-sm ring-1 ring-white/10 backdrop-blur-sm">
                        <Eye className="h-3.5 w-3.5 flex-shrink-0 text-white/90" aria-hidden />
                        <span className="text-[11px] font-semibold leading-none text-white tabular-nums">{photos.length}</span>
                      </div>
                    </div>
                  ) : null}
                </button>
              ) : (
                <div key={i} className="relative aspect-[16/10] overflow-hidden rounded-lg bg-slate-100">
                  <div className="absolute inset-0 bg-[radial-gradient(circle_at_25%_25%,rgba(2,102,94,0.10),transparent_55%),linear-gradient(135deg,#f8fafc,#e2e8f0)]" />
                  <div className="absolute inset-0 shadow-[inset_0_0_0_1px_rgba(15,23,42,0.06)]" />
                  <div className="absolute inset-0 flex items-center justify-center">
                    <ImageIcon className="h-6 w-6 text-slate-400" aria-hidden />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ) : null}

      <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-3">
        {/* ── Main ── */}
        <div className="space-y-6 lg:col-span-2">
          {keyFacts.length ? (
            // Figures as small cards: icon, number, label, and one line of proof.
            // Hairline gaps form the grid; it reflows to 2 or 3 columns on small screens.
            <dl
              className={`m-0 grid gap-px overflow-hidden rounded-lg border border-solid border-slate-200 bg-slate-200 ${keyFacts.length === 1 ? "grid-cols-1" : "grid-cols-2"} ${keyFacts.length >= 5 ? "md:grid-cols-5" : keyFacts.length === 4 ? "md:grid-cols-4" : keyFacts.length === 3 ? "md:grid-cols-3" : ""}`}
            >
              {keyFacts.map(({ Icon, value, label, detail, href }, i) => {
                const lastAlone = keyFacts.length % 2 === 1 && i === keyFacts.length - 1;
                const body = (
                  <>
                    <span className="inline-flex h-8 w-8 flex-none items-center justify-center rounded-md bg-[#02665e]/[0.08] text-[#02665e] transition-colors group-hover:bg-[#02665e] group-hover:text-white">
                      <Icon className="h-4 w-4" strokeWidth={1.9} aria-hidden />
                    </span>
                    {/* dt before dd for valid markup; flex order shows the number first */}
                    <span className="flex min-w-0 flex-col">
                      <dt className="order-2 mt-1 truncate text-[11.5px] font-medium leading-tight text-slate-600">{label.charAt(0).toUpperCase() + label.slice(1)}</dt>
                      <dd className="order-1 m-0 text-[20px] font-bold leading-none tabular-nums text-slate-900">{value}</dd>
                      {detail ? <dd className="order-3 m-0 mt-0.5 truncate text-[11px] leading-tight text-slate-400" title={detail}>{detail}</dd> : null}
                    </span>
                  </>
                );
                return (
                  <div
                    key={`fact-${label}`}
                    className={`nols-entrance min-w-0 bg-white ${lastAlone && keyFacts.length > 1 ? "col-span-2 md:col-span-1" : ""}`}
                    style={{ animationDelay: `${i * 40}ms` }}
                  >
                    {href ? (
                      <a href={href} className="group flex h-full min-w-0 items-start gap-2.5 px-3 py-3 text-inherit no-underline transition-colors hover:bg-[#02665e]/[0.03]">
                        {body}
                        <ChevronRight className="ml-auto mt-1 h-3.5 w-3.5 flex-none text-slate-300 transition-transform group-hover:translate-x-0.5 group-hover:text-[#02665e]" aria-hidden />
                      </a>
                    ) : (
                      <div className="flex h-full min-w-0 items-start gap-2.5 px-3 py-3">{body}</div>
                    )}
                  </div>
                );
              })}
            </dl>
          ) : null}

          {p.description ? (
            <SectionCard
              icon={<FileText className="h-5 w-5" aria-hidden />}
              eyebrow="Operator overview"
              title={`About ${p.companyName || "this operator"}`}
              action={aboutLong ? (
                <button type="button" onClick={() => setAboutOpen((v) => !v)} aria-label={aboutOpen ? "Show less" : "Read more"} className="inline-flex h-9 w-9 flex-shrink-0 cursor-pointer items-center justify-center rounded-md border border-solid border-slate-200 bg-white text-slate-700 shadow-sm hover:bg-slate-50">
                  {aboutOpen ? <ChevronUp className="h-3.5 w-3.5" aria-hidden /> : <ChevronDown className="h-3.5 w-3.5" aria-hidden />}
                </button>
              ) : undefined}
            >
              <p className={`m-0 whitespace-pre-wrap text-[15px] leading-7 text-slate-700 ${aboutOpen || !aboutLong ? "" : "line-clamp-4"}`}>{p.description}</p>
              {aboutLong && !aboutOpen ? (
                <button type="button" onClick={() => setAboutOpen(true)} className="mt-1 cursor-pointer border-0 bg-transparent p-0 text-[13px] font-semibold text-[#02665e] hover:underline">Read more</button>
              ) : null}

              {/* Who you travel with: the languages they guide in and the kinds of trips they run */}
              {languages.length || p.tourismTypes?.length ? (
                <div className={`mt-5 grid grid-cols-1 gap-3 ${languages.length && p.tourismTypes?.length ? "md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]" : ""}`}>
                  {languages.length ? (
                    <section aria-label="Languages" className="min-w-0 rounded-xl border border-solid border-slate-200 bg-slate-50/60 p-3.5">
                      <div className="mb-2.5 flex items-baseline justify-between gap-2">
                        <h3 className="m-0 flex items-center gap-1.5 text-[12.5px] font-semibold text-slate-800">
                          <Languages className="h-3.5 w-3.5 text-[#02665e]" aria-hidden /> Guides in
                        </h3>
                        <span className="text-[11.5px] tabular-nums text-slate-400">{languages.length} {languages.length === 1 ? "language" : "languages"}</span>
                      </div>
                      <ul className="m-0 flex list-none flex-wrap gap-1.5 p-0">
                        {languages.map((lang) => (
                          <li key={lang} className="inline-flex min-w-0 items-center gap-2 rounded-lg bg-white py-1 pl-1 pr-2.5 text-[13px] font-medium text-slate-800 shadow-[0_1px_0_rgba(15,23,42,0.04)] ring-1 ring-inset ring-slate-200">
                            <span className="inline-flex h-6 min-w-6 items-center justify-center rounded-md bg-[#02665e]/[0.08] px-1 text-[10px] font-bold tracking-wide text-[#02665e]">{languageLook(lang).code}</span>
                            {lang}
                          </li>
                        ))}
                      </ul>
                    </section>
                  ) : null}
                  {p.tourismTypes?.length ? (
                    <section aria-label="Tour styles" className="min-w-0 rounded-xl border border-solid border-slate-200 bg-slate-50/60 p-3.5">
                      <div className="mb-2.5 flex items-baseline justify-between gap-2">
                        <h3 className="m-0 flex items-center gap-1.5 text-[12.5px] font-semibold text-slate-800">
                          <Compass className="h-3.5 w-3.5 text-[#02665e]" aria-hidden /> Tour styles
                        </h3>
                        <span className="text-[11.5px] tabular-nums text-slate-400">{p.tourismTypes.length} {p.tourismTypes.length === 1 ? "style" : "styles"}</span>
                      </div>
                      <ul className="m-0 grid list-none grid-cols-1 gap-1.5 p-0 sm:grid-cols-2">
                        {p.tourismTypes.map((t) => {
                          const { Icon, hex } = experienceLook(t);
                          return (
                            <li key={t} className="flex min-w-0 items-center gap-2.5 rounded-lg bg-white px-2 py-1.5 ring-1 ring-inset ring-slate-200 transition-colors hover:ring-slate-300">
                              <span className="inline-flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-md" style={{ backgroundColor: `${hex}14`, color: hex }}>
                                <Icon className="h-4 w-4" aria-hidden />
                              </span>
                              <span className="min-w-0 truncate text-[13px] font-semibold text-slate-800" title={t}>{t}</span>
                            </li>
                          );
                        })}
                      </ul>
                    </section>
                  ) : null}
                </div>
              ) : null}
            </SectionCard>
          ) : null}

          {hasOffer ? (
            <SectionCard icon={<Sparkles className="h-5 w-5" aria-hidden />} eyebrow="Included in their service" title="What this operator offers">
              <OfferOverview
                groups={[...serviceGroups, ...(otherServices.length ? [["Other services", otherServices] as [string, string[]]] : [])]}
                specialities={p.specializations || []}
                extras={p.addOns || []}
              />
            </SectionCard>
          ) : null}

          {sites.length ? (
            <SectionCard icon={<Mountain className="h-5 w-5" aria-hidden />} eyebrow="Where they guide" title="Parks and places covered">
              {/* Places grouped by kind, in the same strip style as the services */}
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
                    <p className="m-0 mb-3.5 text-[14px] text-slate-600">
                      <span className="font-semibold text-slate-900">{sites.length} place{sites.length === 1 ? "" : "s"}</span>
                      {kinds.length > 1 ? `: ${kinds.map((k) => plural(k.look.kind, k.places.length)).join(", ")}.` : "."}
                    </p>
                    <ul className="m-0 grid list-none grid-cols-1 gap-2.5 p-0 md:grid-cols-2">
                      {kinds.map(({ look: { Icon, kind, hex }, places }, i) => (
                        <li
                          key={kind}
                          className="nols-entrance min-w-0 rounded-lg border border-solid border-slate-200 bg-white px-3.5 py-3 transition-colors hover:border-slate-300"
                          style={{ animationDelay: `${Math.min(i, 6) * 50}ms` }}
                        >
                          <div className="mb-2 flex items-center justify-between gap-2">
                            <span className="flex min-w-0 items-center gap-1.5 text-[12.5px] font-semibold text-slate-900">
                              <Icon className="h-3.5 w-3.5 flex-shrink-0" style={{ color: hex }} aria-hidden />
                              <span className="truncate">{places.length === 1 ? kind : plural(kind, places.length).replace(/^\d+\s/, "").replace(/^./, (c) => c.toUpperCase())}</span>
                            </span>
                            <span className="flex-shrink-0 text-[11px] tabular-nums text-slate-400">{places.length}</span>
                          </div>
                          <ul className="m-0 flex list-none flex-wrap gap-1.5 p-0">
                            {places.map((place) => (
                              <li key={place} className="inline-flex min-w-0 items-center gap-1.5 rounded-md px-2 py-1 text-[12.5px] font-medium text-slate-800" style={{ backgroundColor: `${hex}12` }}>
                                <MapPin className="h-3 w-3 flex-shrink-0" style={{ color: hex }} aria-hidden />
                                <span className="min-w-0">{place}</span>
                              </li>
                            ))}
                          </ul>
                        </li>
                      ))}
                    </ul>
                  </>
                );
              })()}
            </SectionCard>
          ) : null}

          {p.vehicles?.length || p.tools?.length ? (
            <SectionCard
              icon={<Car className="h-5 w-5" aria-hidden />}
              eyebrow="On the road"
              title="Vehicles and equipment"
              action={fleet.units ? (
                <div className="hidden flex-shrink-0 text-right leading-tight sm:block">
                  <div className="text-[18px] font-black tabular-nums text-slate-900">{fleet.units}</div>
                  <div className="text-[11px] text-slate-500">vehicles{fleet.seats ? ` · ${fleet.seats} seats` : ""}</div>
                </div>
              ) : undefined}
            >
              {p.vehicles?.length ? (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {p.vehicles.map((v) => <VehicleCard key={v.id} vehicle={v} />)}
                </div>
              ) : null}
              {p.tools?.length ? (
                <div className={p.vehicles?.length ? "mt-5" : ""}>
                  <div className="mb-2.5 flex items-baseline justify-between gap-2">
                    <span className="text-[12px] font-semibold text-slate-500">On board and on hand</span>
                    <span className="text-[11.5px] tabular-nums text-slate-400">{p.tools.length} items</span>
                  </div>
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
                    {p.tools.map((tool) => {
                      const ToolIcon = toolIcon(tool);
                      return (
                        <div key={tool} className="flex min-w-0 items-center gap-2 rounded-lg bg-slate-50 px-2.5 py-2 ring-1 ring-inset ring-slate-200/80">
                          <span className="inline-flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-lg bg-white text-[#02665e] shadow-sm ring-1 ring-slate-200">
                            <ToolIcon className="h-3.5 w-3.5" aria-hidden />
                          </span>
                          <span className="min-w-0 text-[12.5px] font-medium leading-tight text-slate-700">{tool}</span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ) : null}
            </SectionCard>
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
            <div id="booking-card" className="scroll-mt-24 rounded-lg border border-solid border-slate-200 bg-white p-5 shadow-[0_18px_40px_-24px_rgba(2,40,36,0.35)]">
              <div className="flex items-baseline gap-1.5">
                <span className="text-[13px] text-slate-500">From</span>
                <span className="text-[24px] font-bold leading-none tracking-tight text-slate-900">{cheapest ? money(cheapest.price, cheapest.currency) : "On request"}</span>
                {cheapest ? <span className="text-[13px] text-slate-500">/ person</span> : null}
              </div>
              <p className="m-0 mt-1 text-[13px] text-slate-500">
                {tours.length === 1 ? "One tour package" : `${tours.length} tour packages`}
                {cheapest?.pkg.duration ? ` · from ${durationText(cheapest.pkg.duration)}` : ""}
              </p>
              {singleBookHref ? (
                <Link href={singleBookHref} className="mt-4 inline-flex h-12 w-full items-center justify-center gap-2 rounded-md bg-[#02665e] text-[15px] font-semibold text-white no-underline shadow-sm transition-colors hover:bg-[#014e47]">
                  Book this tour
                  <ChevronRight className="h-4 w-4" aria-hidden />
                </Link>
              ) : (
                <button type="button" onClick={scrollToTours} className="mt-4 inline-flex h-12 w-full cursor-pointer items-center justify-center gap-2 rounded-md border-0 bg-[#02665e] text-[15px] font-semibold text-white shadow-sm transition-colors hover:bg-[#014e47]">
                  {tours.length > 1 ? "Choose a tour" : "See the tour"}
                  <ChevronRight className="h-4 w-4" aria-hidden />
                </button>
              )}
              {previewOnly ? <p className="m-0 mt-2 text-center text-[12px] text-amber-700">Preview: booking opens on your live profile.</p> : null}
              <p className="m-0 mt-3 flex items-center justify-center gap-1.5 text-[12px] text-slate-500">
                <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" aria-hidden />
                Secure payment with NoLSAF-supported methods
              </p>

              {/* Phones and tablets: keep price and the next step one tap away */}
              {mounted
                ? createPortal(
                    <div className="fixed inset-x-0 bottom-[calc(60px+env(safe-area-inset-bottom,0px))] z-40 border-0 border-t border-solid border-slate-200 bg-white/95 px-4 py-2.5 shadow-[0_-8px_24px_-12px_rgba(15,23,42,0.18)] backdrop-blur md:bottom-0 lg:hidden">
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
            <div id="toursSection" className="scroll-mt-24 overflow-hidden rounded-lg border border-solid border-slate-200 bg-white shadow-[0_18px_40px_-24px_rgba(2,40,36,0.35)]">
              <div className="flex items-end justify-between gap-3 px-5 pt-5">
                <div className="min-w-0">
                  <h2 className="m-0 text-[18px] font-bold leading-tight tracking-tight text-slate-900">{tours.length > 1 ? "Choose your tour" : "Your tour"}</h2>
                  {recommendedTour && recommendedIndex < 0 ? (
                    <p className="m-0 mt-1 text-[12.5px] text-slate-600">The recommended tour is no longer listed. See the operator&apos;s available tours below.</p>
                  ) : null}
                  {tours.length > 1 && cheapest && new Set(priced.map((r) => r.currency)).size === 1 ? (
                    <p className="m-0 mt-1 text-[12.5px] text-slate-500">
                      From <span className="font-semibold text-slate-900">{money(cheapest.price, cheapest.currency)}</span> per person
                    </p>
                  ) : null}
                </div>
                {tours.length > 1 ? (
                  <span className="flex-shrink-0 rounded-full bg-slate-100 px-2.5 py-1 text-[11.5px] font-semibold tabular-nums text-slate-600">{tours.length} options</span>
                ) : null}
              </div>

              {/* Options: one decision, compared on duration and price */}
              {tours.length > 1 ? (() => {
                // Compare like with like: price per day only when every priced tour uses one currency.
                const daysOf = (pkg: PublicPackage) => Number(String(pkg.duration || "").match(/\d+/)?.[0]) || 0;
                const oneCurrency = new Set(priced.map((r) => r.currency)).size === 1;
                const perDay = priced
                  .filter((r) => daysOf(r.pkg) > 0)
                  .map((r) => ({ index: r.index, value: r.price / daysOf(r.pkg) }));
                const bestPerDay = oneCurrency && perDay.length > 1
                  ? perDay.reduce((low, r) => (r.value < low.value ? r : low))
                  : null;
                return (
                  <div role="radiogroup" aria-label="Tour packages" className="mx-5 mt-4 flex flex-col gap-2.5">
                    {tours.map((pkg, idx) => {
                      const active = idx === selectedIdx;
                      const price = displayPrice(pkg.pricePerPerson);
                      const hasPrice = Number.isFinite(price) && price > 0;
                      const currency = String(pkg.currency || "USD").toUpperCase();
                      const days = daysOf(pkg);
                      const isCheapest = Boolean(cheapest && cheapest.index === idx && priced.length > 1);
                      const isBestPerDay = Boolean(bestPerDay && bestPerDay.index === idx && !isCheapest);
                      const delta = hasPrice && oneCurrency && cheapest && !isCheapest && price > cheapest.price ? price - cheapest.price : 0;
                      const perDayText = hasPrice && days && oneCurrency ? `${money(price / days, currency)} a day` : "";
                      const priceText = hasPrice ? money(price, currency) : "On request";
                      const badge = isCheapest ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 ring-1 ring-inset ring-emerald-100">
                          <BadgeCheck className="h-3 w-3" aria-hidden /> Lowest price
                        </span>
                      ) : isBestPerDay ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-sky-50 px-2 py-0.5 text-[11px] font-semibold text-sky-700 ring-1 ring-inset ring-sky-100">
                          <Sparkles className="h-3 w-3" aria-hidden /> Best value per day
                        </span>
                      ) : null;
                      return (
                        <button
                          key={pkg.id || idx}
                          type="button"
                          role="radio"
                          aria-checked={active}
                          onClick={() => pickTour(idx)}
                          title={pkg.name || undefined}
                          className={[
                            "group box-border w-full cursor-pointer rounded-2xl border-0 bg-white text-left motion-safe:transition-all motion-safe:duration-300 motion-safe:ease-out",
                            "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#02665e]",
                            active
                              ? "px-4 py-4 shadow-[0_0_0_4px_rgba(2,102,94,0.08),0_16px_32px_-20px_rgba(2,102,94,0.55)] ring-[1.5px] ring-inset ring-[#02665e]"
                              : "px-4 py-3 ring-1 ring-inset ring-slate-200 hover:ring-slate-300 hover:shadow-[0_10px_24px_-20px_rgba(15,23,42,0.5)]",
                          ].join(" ")}
                        >
                          <span className="flex items-start gap-3">
                            {/* Radio */}
                            <span
                              className={`mt-[2px] flex h-5 w-5 flex-shrink-0 items-center justify-center rounded-full motion-safe:transition-all motion-safe:duration-200 ${
                                active ? "ring-[1.5px] ring-inset ring-[#02665e]" : "ring-[1.5px] ring-inset ring-slate-300 group-hover:ring-slate-400"
                              }`}
                              aria-hidden
                            >
                              <span className={`h-2.5 w-2.5 rounded-full bg-[#02665e] motion-safe:transition-transform motion-safe:duration-200 ${active ? "scale-100" : "scale-0"}`} />
                            </span>

                            <span className="min-w-0 flex-1">
                              <span className="flex items-start justify-between gap-3">
                                <span
                                  className={`min-w-0 font-semibold leading-snug text-slate-900 ${active ? "text-[15px]" : "text-[14px]"}`}
                                  style={{ display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden" }}
                                >
                                  {pkg.name || `Tour ${idx + 1}`}
                                </span>
                                {!active ? (
                                  <span className="flex-shrink-0 whitespace-nowrap text-[14px] font-semibold leading-snug tabular-nums text-slate-900">{priceText}</span>
                                ) : null}
                              </span>

                              <span className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[12px] leading-5 text-slate-500">
                                {pkg.destination ? (
                                  <span className="flex min-w-0 items-center gap-1">
                                    <MapPin className="h-3.5 w-3.5 flex-shrink-0 text-slate-400" aria-hidden />
                                    <span className="truncate">{pkg.destination}</span>
                                  </span>
                                ) : null}
                                {durationText(pkg.duration) ? (
                                  <span className="flex items-center gap-1">
                                    <Clock3 className="h-3.5 w-3.5 text-slate-400" aria-hidden />
                                    {durationText(pkg.duration)}
                                  </span>
                                ) : null}
                                {!active && (badge || delta) ? (
                                  <span className="ml-auto flex-shrink-0">
                                    {badge ? (
                                      <span className={`text-[11px] font-semibold ${isCheapest ? "text-emerald-700" : "text-sky-700"}`}>{isCheapest ? "Lowest price" : "Best value per day"}</span>
                                    ) : (
                                      <span className="text-[11px] tabular-nums text-slate-400">+{money(delta, currency)}</span>
                                    )}
                                  </span>
                                ) : null}
                              </span>

                              {active ? (
                                <span className="nols-entrance mt-3.5 block">
                                  <span className="flex items-end justify-between gap-3">
                                    <span className="flex items-baseline gap-1.5">
                                      <span className="whitespace-nowrap text-[24px] font-bold leading-none tracking-tight tabular-nums text-[#02665e]">{priceText}</span>
                                      {hasPrice ? <span className="text-[12px] text-slate-500">per person</span> : null}
                                    </span>
                                    {perDayText ? <span className="whitespace-nowrap text-[11.5px] tabular-nums text-slate-400">{perDayText}</span> : null}
                                  </span>
                                  {badge || delta ? (
                                    <span className="mt-2.5 flex flex-wrap items-center gap-2">
                                      {badge}
                                      {delta ? <span className="text-[11.5px] tabular-nums text-slate-500">{money(delta, currency)} more than the lowest</span> : null}
                                    </span>
                                  ) : null}
                                </span>
                              ) : null}
                            </span>
                          </span>
                        </button>
                      );
                    })}
                  </div>
                );
              })() : null}

              {/* The selected tour at a glance */}
              <div className="mt-4 border-0 border-t border-solid border-slate-100 px-5 pt-4">
                {tours.length === 1 ? (
                  <h3 className="m-0 mb-3 text-[16px] font-bold text-slate-900">{selected.name || "Tour"}</h3>
                ) : null}
                {/* The plan comes first: what you will actually do is the deciding detail. */}
                {selected.itinerary?.length ? (
                  <ItineraryPreview key={selected.id || selectedIdx} pkg={selected} onOpen={() => setDetailsFor(selectedIdx)} />
                ) : null}
                {tours.length > 1 ? (
                  <div className={`mb-2.5 text-[12px] font-semibold text-slate-500 ${selected.itinerary?.length ? "mt-4" : ""}`}>In this tour</div>
                ) : null}
                {(() => {
                  // Fixed cells, label over value: they line up in two even
                  // columns however long a value is, instead of wrapping chips.
                  const facts = [
                    durationText(selected.duration) ? { Icon: Clock3, label: "Duration", text: durationText(selected.duration) } : null,
                    groupText(selected) ? { Icon: Users, label: "Group size", text: groupText(selected) } : null,
                    selected.mode ? { Icon: Car, label: "Transport", text: selected.mode } : null,
                    selected.accommodation
                      ? { Icon: Landmark, label: "Stay", text: selected.accommodation }
                      : selected.mealPlan ? { Icon: Utensils, label: "Meals", text: selected.mealPlan } : null,
                  ].filter((c): c is { Icon: typeof Clock3; label: string; text: string } => Boolean(c));
                  if (!facts.length) return null;
                  return (
                    <dl className={`m-0 grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-solid border-slate-200 bg-slate-200 ${tours.length === 1 ? "mt-3" : ""}`}>
                      {facts.map(({ Icon, label, text }, i) => (
                        <div
                          key={label}
                          className={`flex min-w-0 items-start gap-2 bg-white px-2.5 py-2 ${facts.length % 2 === 1 && i === facts.length - 1 ? "col-span-2" : ""}`}
                        >
                          <Icon className="mt-0.5 h-3.5 w-3.5 flex-shrink-0 text-[#02665e]" aria-hidden />
                          <div className="min-w-0 leading-tight">
                            <dt className="text-[10.5px] text-slate-500">{label}</dt>
                            <dd className="m-0 mt-0.5 truncate text-[12.5px] font-semibold text-slate-900" title={text}>{text}</dd>
                          </div>
                        </div>
                      ))}
                    </dl>
                  );
                })()}
                {selected.included?.length ? (
                  <div className="mt-3 text-[11.5px] font-semibold text-slate-500">Included</div>
                ) : null}
                {selected.included?.length ? (
                  <ul className="m-0 mt-2 grid list-none grid-cols-2 gap-x-3 gap-y-2 p-0">
                    {selected.included.slice(0, 4).map((item) => (
                      <li key={item} className="flex min-w-0 items-center gap-1.5 text-[12.5px] text-slate-700">
                        <span className="inline-flex h-4 w-4 flex-shrink-0 items-center justify-center rounded-full bg-[#02665e]/10">
                          <Check className="h-2.5 w-2.5 text-[#02665e]" strokeWidth={3.2} aria-hidden />
                        </span>
                        <span className="truncate" title={item}>{item}</span>
                      </li>
                    ))}
                  </ul>
                ) : null}
                {/* With a plan, the timeline above already opens the details; without one, offer them here. */}
                {!selected.itinerary?.length ? (
                  <button
                    type="button"
                    onClick={() => setDetailsFor(selectedIdx)}
                    className="group mt-3 flex w-full cursor-pointer items-center gap-2.5 rounded-lg border border-solid border-[#02665e]/25 bg-[#02665e]/[0.04] px-2.5 py-2 text-left transition-colors hover:border-[#02665e]/45 hover:bg-[#02665e]/[0.07]"
                  >
                    <span className="inline-flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-md bg-[#02665e] text-white">
                      <FileText className="h-3.5 w-3.5" aria-hidden />
                    </span>
                    <span className="min-w-0 flex-1 leading-tight">
                      <span className="block text-[12.5px] font-semibold text-slate-900">Full tour details</span>
                      <span className="mt-0.5 block text-[11.5px] text-slate-500">Inclusions, meeting point and more</span>
                    </span>
                    <ChevronRight className="h-4 w-4 flex-shrink-0 text-[#02665e] transition-transform group-hover:translate-x-0.5" aria-hidden />
                  </button>
                ) : null}
                {discountText(selected) ? (
                  <div className="mt-3 flex items-center gap-1.5 rounded-md bg-[#02665e]/[0.07] px-2.5 py-1.5 text-[12px] font-semibold text-[#02665e]">
                    <BadgeCheck className="h-3.5 w-3.5 flex-shrink-0" aria-hidden />
                    {discountText(selected)}
                  </div>
                ) : null}
              </div>

              {/* Travellers and the estimated total */}
              <div className="mt-4 bg-slate-50/70 px-5 py-4">
                <div className="flex items-center justify-between gap-3">
                  <div className="leading-tight">
                    <div className="text-[13px] font-semibold text-slate-900">Travellers</div>
                    <div className="mt-0.5 text-[11.5px] text-slate-500">{selected.maxPax ? `Group of ${selMin} to ${selMax}` : `Minimum ${selMin}`}</div>
                  </div>
                  <div className="inline-flex items-center rounded-md border border-solid border-slate-300 bg-white">
                    <button type="button" aria-label="Fewer travellers" disabled={selTravellers <= selMin} onClick={() => setTravellers(selTravellers - 1)} className="inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-md border-0 bg-transparent text-lg font-semibold text-slate-700 disabled:cursor-not-allowed disabled:text-slate-300">−</button>
                    <span className="w-7 text-center text-[15px] font-bold tabular-nums text-slate-900" aria-live="polite">{selTravellers}</span>
                    <button type="button" aria-label="More travellers" disabled={selTravellers >= selMax} onClick={() => setTravellers(selTravellers + 1)} className="inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-md border-0 bg-transparent text-lg font-semibold text-slate-700 disabled:cursor-not-allowed disabled:text-slate-300">+</button>
                  </div>
                </div>
                {selHasPrice ? (
                  <div className="mt-3.5 flex items-end justify-between gap-3 border-0 border-t border-dashed border-slate-200 pt-3.5">
                    <div className="leading-tight">
                      <div className="text-[13px] font-semibold text-slate-900">Estimated total</div>
                      <div className="mt-0.5 text-[11.5px] tabular-nums text-slate-500">
                        {money(selPrice, selCurrency)} × {selTravellers} traveller{selTravellers === 1 ? "" : "s"}
                      </div>
                    </div>
                    <div className="text-[22px] font-black leading-none tabular-nums tracking-tight text-slate-900">{money(selPrice * selTravellers, selCurrency)}</div>
                  </div>
                ) : null}
                {selHref ? (
                  <Link
                    href={`${selHref}&travelers=${selTravellers}`}
                    className="mt-3 inline-flex h-12 w-full items-center justify-center gap-2 rounded-md bg-[#02665e] text-[15px] font-semibold text-white no-underline shadow-sm transition-colors hover:bg-[#014e47]"
                  >
                    Book this tour
                    <ChevronRight className="h-4 w-4" aria-hidden />
                  </Link>
                ) : (
                  <span className="mt-3 inline-flex h-12 w-full items-center justify-center rounded-md bg-slate-200 text-[13px] font-semibold text-slate-500">
                    {previewOnly ? "Booking opens on your live profile" : "Booking unavailable"}
                  </span>
                )}
                <p className="m-0 mt-2 flex items-center justify-center gap-1.5 text-[11.5px] text-slate-500">
                  <Lock className="h-3 w-3 text-emerald-600" aria-hidden />
                  Pick your date next. Final price confirmed at checkout.
                </p>
              </div>
            </div>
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

      {/* Lightbox: one photo, full screen, with a filmstrip (same as stay pages) */}
      {mounted && lightbox != null && photos[lightbox] ? createPortal((
        <div className="fixed inset-0 z-[2147483647] flex flex-col bg-[#0b0f12] text-white" style={{ isolation: "isolate" }} role="dialog" aria-modal="true" aria-label="Photo gallery">
          {/* Top bar */}
          <div className="flex items-center justify-between gap-3 px-4 py-3 sm:px-6">
            <div className="min-w-0 leading-tight">
              <div className="truncate text-sm font-bold text-white sm:text-[15px]">{p.companyName}</div>
              <div className="mt-0.5 text-xs text-white/60">
                <span className="font-semibold text-white/85">{lightbox + 1} / {photos.length}</span>
                {(() => {
                  const sec = photoSections.find((x) => x.idxs.includes(lightbox));
                  return sec && photoSections.length > 1 ? <span> · {sec.label}</span> : null;
                })()}
              </div>
            </div>
            <div className="flex flex-shrink-0 items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setLightbox(null);
                  openAllPhotos();
                }}
                className="hidden h-10 cursor-pointer items-center gap-2 rounded-md border-0 bg-white/10 px-4 text-[13px] font-semibold text-white transition-colors hover:bg-white/20 sm:inline-flex"
              >
                <LayoutGrid className="h-4 w-4" aria-hidden />
                All photos
              </button>
              <button type="button" onClick={() => setLightbox(null)} aria-label="Close photo gallery" className="inline-flex h-10 w-10 cursor-pointer items-center justify-center rounded-md border-0 bg-white/10 text-white transition-colors hover:bg-white/20">
                <X className="h-4 w-4" aria-hidden />
              </button>
            </div>
          </div>

          {/* Stage: the photo fills the height; empty space closes */}
          <div
            className="relative flex min-h-0 flex-1 items-center justify-center px-2 sm:px-20"
            onClick={(e) => {
              if (e.target === e.currentTarget) setLightbox(null);
            }}
          >
            <div className="relative h-full w-full max-w-6xl">
              <Image src={photos[lightbox]} alt={`${p.companyName} photo ${lightbox + 1}`} fill sizes="(min-width: 1280px) 1150px, 100vw" className="object-contain" unoptimized priority />
            </div>
            {photos.length > 1 ? (
              <>
                <button
                  type="button"
                  onClick={() => setLightbox((i) => (i == null ? i : i <= 0 ? photos.length - 1 : i - 1))}
                  aria-label="Previous photo"
                  className="absolute left-2 top-1/2 flex h-12 w-12 -translate-y-1/2 cursor-pointer items-center justify-center rounded-md border-0 bg-white/10 text-white transition-colors hover:bg-white/25 sm:left-5"
                >
                  <ChevronLeft className="h-6 w-6" aria-hidden />
                </button>
                <button
                  type="button"
                  onClick={() => setLightbox((i) => (i == null ? i : i >= photos.length - 1 ? 0 : i + 1))}
                  aria-label="Next photo"
                  className="absolute right-2 top-1/2 flex h-12 w-12 -translate-y-1/2 cursor-pointer items-center justify-center rounded-md border-0 bg-white/10 text-white transition-colors hover:bg-white/25 sm:right-5"
                >
                  <ChevronRight className="h-6 w-6" aria-hidden />
                </button>
              </>
            ) : null}
          </div>

          {/* Filmstrip */}
          {photos.length > 1 ? (
            <div className="px-4 pb-4 pt-3 sm:px-6">
              <div className="mx-auto flex max-w-6xl gap-2 overflow-x-auto py-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                {photos.map((src, i) => (
                  <button
                    key={`${src}-${i}`}
                    id={`op-lb-thumb-${i}`}
                    type="button"
                    onClick={() => setLightbox(i)}
                    aria-label={`View photo ${i + 1}`}
                    aria-current={i === lightbox ? "true" : undefined}
                    className={[
                      "relative h-14 w-20 flex-shrink-0 cursor-pointer overflow-hidden rounded-lg border-0 bg-white/5 p-0 transition-opacity sm:h-16 sm:w-24",
                      i === lightbox ? "opacity-100 ring-2 ring-white ring-offset-2 ring-offset-[#0b0f12]" : "opacity-45 hover:opacity-90",
                    ].join(" ")}
                  >
                    <Image src={src} alt="" fill sizes="96px" className="object-cover" unoptimized />
                  </button>
                ))}
              </div>
            </div>
          ) : null}
        </div>
      ), document.body) : null}

      {/* All photos: the photo tour, one section per photo category */}
      {mounted && allPhotosOpen ? createPortal((
        <div className="fixed inset-0 z-[2147483647] bg-white" style={{ isolation: "isolate" }} role="dialog" aria-modal="true" aria-label="All photos">
          <div
            className={[
              "relative flex h-dvh w-full flex-col overflow-hidden bg-white",
              "transition-opacity duration-200 ease-out motion-reduce:transition-none",
              allPhotosShown ? "opacity-100" : "opacity-0",
            ].join(" ")}
          >
            {/* Header */}
            <div className="border-0 border-b border-solid border-slate-200 bg-white">
              <div className="mx-auto flex w-full max-w-[1200px] items-center justify-between gap-3 px-4 py-3 sm:px-6">
                <div className="min-w-0 leading-tight">
                  <div className="truncate text-base font-bold text-slate-950 sm:text-lg">{p.companyName}</div>
                  <div className="mt-0.5 text-xs text-slate-500 sm:text-sm">
                    {photos.length.toLocaleString()} photos
                    {photoSections.length > 1 ? ` · ${photoSections.length} sections` : ""}
                  </div>
                </div>
                <button type="button" onClick={closeAllPhotos} aria-label="Close" className="inline-flex h-10 w-10 flex-shrink-0 cursor-pointer items-center justify-center rounded-md border border-solid border-slate-200 bg-white text-slate-700 shadow-sm hover:bg-slate-50">
                  <X className="h-4 w-4" aria-hidden />
                </button>
              </div>
            </div>

            <div id="photo-tour-scroll" className="flex-1 overflow-y-auto bg-white">
              {photoSections.length > 1 ? (
                <nav className="pt-chips" aria-label="Photo sections">
                  {photoSections.map((sec) => (
                    <button key={sec.key} type="button" onClick={() => scrollToPhotoSection(sec.key)} className={`pt-chip${activeTourKey === sec.key ? " is-active" : ""}`}>
                      {sec.label} · {sec.idxs.length}
                    </button>
                  ))}
                </nav>
              ) : null}

              <div className="pt-layout">
                {photoSections.length > 1 ? (
                  <nav className="pt-index" aria-label="Photo sections">
                    <p className="pt-index-title">Photo tour</p>
                    {photoSections.map((sec) => (
                      <button
                        key={sec.key}
                        type="button"
                        onClick={() => scrollToPhotoSection(sec.key)}
                        className={`pt-index-item${activeTourKey === sec.key ? " is-active" : ""}`}
                        aria-current={activeTourKey === sec.key ? "true" : undefined}
                      >
                        <span className="pt-index-thumb">
                          <Image src={photos[sec.idxs[0]]} alt="" fill sizes="56px" className="object-cover" unoptimized />
                        </span>
                        <span className="min-w-0">
                          <span className="pt-index-label">{sec.label}</span>
                          <span className="pt-index-count">{sec.idxs.length} photos</span>
                        </span>
                      </button>
                    ))}
                  </nav>
                ) : null}

                <div className={photoSections.length > 1 ? "" : "lg:col-span-2"}>
                  {photoSections.map((sec) => {
                    // Balanced blocks: trios alternate sides, then a pair or a single
                    const blocks: Array<{ kind: "trio" | "pair" | "single"; idxs: number[]; flip: boolean }> = [];
                    let at = 0;
                    let trios = 0;
                    while (sec.idxs.length - at >= 3) {
                      blocks.push({ kind: "trio", idxs: sec.idxs.slice(at, at + 3), flip: trios % 2 === 1 });
                      at += 3;
                      trios += 1;
                    }
                    const rest = sec.idxs.slice(at);
                    if (rest.length === 2) blocks.push({ kind: "pair", idxs: rest, flip: false });
                    if (rest.length === 1) blocks.push({ kind: "single", idxs: rest, flip: false });

                    return (
                      <section key={sec.key} id={`photo-tour-${sec.key}`} data-tour-key={sec.key} className="pt-section">
                        <div className="pt-section-head">
                          <h3 className="pt-section-title">{sec.label}</h3>
                          <span className="pt-section-rule" aria-hidden />
                          <span className="pt-section-count">{sec.idxs.length} photos</span>
                        </div>
                        {blocks.map((block, bi) => (
                          <div key={`${sec.key}-${bi}`} className={`pt-block pt-${block.kind}${block.flip ? " is-flip" : ""}`}>
                            {block.idxs.map((i, n) => {
                              const big = block.kind === "trio" ? n === 0 : block.kind === "single";
                              return (
                                <button key={`${sec.key}-${i}`} type="button" onClick={() => openFromGrid(i)} className="pt-tile" aria-label={`Open photo ${i + 1} of ${photos.length}`}>
                                  <Image
                                    src={photos[i]}
                                    alt={`${p.companyName} photo ${i + 1}`}
                                    fill
                                    sizes={big ? "(min-width: 1024px) 700px, 100vw" : "(min-width: 1024px) 340px, 50vw"}
                                    className="object-cover"
                                    unoptimized
                                  />
                                  <span className="pt-tile-num">{i + 1} / {photos.length}</span>
                                </button>
                              );
                            })}
                          </div>
                        ))}
                      </section>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        </div>
      ), document.body) : null}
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
  if (/cultur|heritage|history|city/.test(n)) return { Icon: Landmark, bg: "bg-rose-50", fg: "text-rose-700", hex: "#e11d48" };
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

/** "07:30" to minutes after midnight; null when there is no usable time. */
function clockMinutes(value: string): number | null {
  const m = String(value || "").match(/^(\d{1,2})[:.](\d{2})/);
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  return h < 24 && min < 60 ? h * 60 + min : null;
}

/**
 * The day-by-day plan as a compact, interactive strip in the booking panel:
 * one segment per day of the trip (planned days filled, unplanned ones
 * dashed), and the chosen day's activities placed on a time rail. Tap a day to
 * see its rhythm; the full plan is one click away.
 */
function ItineraryPreview({ pkg, onOpen }: { pkg: PublicPackage; onOpen: () => void }) {
  const byDay = new Map<number, ItineraryDay>();
  [...(pkg.itinerary || [])]
    .sort((a, b) => (Number(a.day) || 0) - (Number(b.day) || 0))
    .forEach((d, i) => byDay.set(Number(d.day) || i + 1, d));
  const planned = byDay.size;
  const tripDays = Math.max(planned, Math.max(0, ...byDay.keys()), Number(String(pkg.duration || "").match(/\d+/)?.[0]) || 0);
  const dayNumbers = Array.from({ length: tripDays }, (_, i) => i + 1);
  const [active, setActive] = useState<number>(() => dayNumbers.find((n) => byDay.has(n)) ?? 1);

  const day = byDay.get(active);
  const events = [...(day?.events || [])]
    .map((e) => ({ ...e, at: clockMinutes(e.startTime) }))
    .sort((a, b) => (a.at ?? 9999) - (b.at ?? 9999));
  const timed = events.filter((e) => e.at !== null) as Array<(typeof events)[number] & { at: number }>;
  // A daytime rail, widened only when the plan starts earlier or ends later.
  const railStart = Math.min(6 * 60, ...timed.map((e) => e.at));
  const railEnd = Math.max(20 * 60, ...timed.map((e) => e.at));
  const pos = (at: number) => ((at - railStart) / Math.max(1, railEnd - railStart)) * 100;
  const hourLabel = (mins: number) => `${String(Math.floor(mins / 60)).padStart(2, "0")}:00`;

  return (
    <section aria-label="Day by day plan" className="rounded-lg border border-solid border-slate-200 bg-white px-3 pb-3 pt-2.5">
      <div className="flex items-center justify-between gap-2">
        <span className="flex min-w-0 items-center gap-1.5 text-[12.5px] font-semibold text-slate-900">
          <Route className="h-3.5 w-3.5 flex-shrink-0 text-[#02665e]" aria-hidden />
          Day by day
          <span className="truncate font-normal text-slate-400">
            · {planned < tripDays ? `${planned} of ${tripDays} days planned` : `${tripDays} day${tripDays === 1 ? "" : "s"}`}
          </span>
        </span>
      </div>

      {/* One segment per day of the trip */}
      <div role="tablist" aria-label="Choose a day" className="mt-2 flex gap-1 overflow-x-auto pb-0.5 [scrollbar-width:none]">
        {dayNumbers.map((n) => {
          const has = byDay.has(n);
          const on = n === active;
          const count = byDay.get(n)?.events?.length || 0;
          return (
            <button
              key={n}
              type="button"
              role="tab"
              aria-selected={on}
              aria-label={`Day ${n}${has ? `, ${count} activit${count === 1 ? "y" : "ies"}` : ", not planned yet"}`}
              onClick={() => setActive(n)}
              className={[
                "relative box-border h-8 min-w-[34px] flex-1 cursor-pointer rounded-md p-0 text-[11.5px] font-bold tabular-nums transition-all duration-200",
                on
                  ? "border-0 bg-[#02665e] text-white shadow-[0_4px_12px_-6px_rgba(2,102,94,0.8)]"
                  : has
                    ? "border-0 bg-[#02665e]/[0.09] text-[#024d47] hover:bg-[#02665e]/[0.16]"
                    : "border border-dashed border-slate-300 bg-transparent text-slate-400 hover:border-slate-400",
              ].join(" ")}
            >
              {n}
              {/* How full the day is, as small ticks */}
              {has && count ? (
                <span className="absolute bottom-1 left-1/2 flex -translate-x-1/2 gap-[2px]" aria-hidden>
                  {Array.from({ length: Math.min(count, 4) }).map((_, i) => (
                    <span key={i} className={`h-[3px] w-[3px] rounded-full ${on ? "bg-white/80" : "bg-[#02665e]/50"}`} />
                  ))}
                </span>
              ) : null}
            </button>
          );
        })}
      </div>

      {/* The chosen day: title, then its activities on a time rail */}
      <div key={active} role="tabpanel" className="nols-entrance mt-2.5 min-w-0">
        {day ? (
          <>
            <div className="flex items-baseline justify-between gap-2">
              <span className="min-w-0 truncate text-[13px] font-semibold text-slate-900" title={day.title || undefined}>{day.title || `Day ${active}`}</span>
              {events.length ? <span className="flex-shrink-0 text-[11px] tabular-nums text-slate-400">{events.length} activit{events.length === 1 ? "y" : "ies"}</span> : null}
            </div>
            {timed.length ? (
              <div className="mt-2.5">
                <div className="relative h-4">
                  <span className="absolute inset-x-0 top-1/2 h-[3px] -translate-y-1/2 rounded-full bg-slate-100" aria-hidden />
                  <span
                    className="absolute top-1/2 h-[3px] -translate-y-1/2 rounded-full bg-[#02665e]/25"
                    style={{ left: `${pos(timed[0].at)}%`, width: `${Math.max(0, pos(timed[timed.length - 1].at) - pos(timed[0].at))}%` }}
                    aria-hidden
                  />
                  {timed.map((e) => (
                    <span
                      key={e.id || `${e.startTime}-${e.activity}`}
                      title={`${e.startTime} ${e.activity}`}
                      className="absolute top-1/2 h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-[#02665e] ring-2 ring-white"
                      style={{ left: `${pos(e.at)}%` }}
                    />
                  ))}
                </div>
                <div className="mt-0.5 flex justify-between text-[10px] tabular-nums text-slate-400" aria-hidden>
                  <span>{hourLabel(railStart)}</span>
                  <span>{hourLabel(Math.round((railStart + railEnd) / 120) * 60)}</span>
                  <span>{hourLabel(Math.ceil(railEnd / 60) * 60)}</span>
                </div>
              </div>
            ) : null}
            {events.length ? (
              <p className="m-0 mt-1.5 truncate text-[11.5px] text-slate-600">
                {events.slice(0, 3).map((e, i) => (
                  <span key={e.id || i}>
                    {i ? <span className="text-slate-300"> · </span> : null}
                    {e.startTime ? <span className="font-medium tabular-nums text-slate-500">{e.startTime} </span> : null}
                    {e.activity}
                  </span>
                ))}
                {events.length > 3 ? <span className="text-slate-400"> · +{events.length - 3}</span> : null}
              </p>
            ) : day.description ? (
              <p className="m-0 mt-1 line-clamp-2 text-[11.5px] text-slate-500">{day.description}</p>
            ) : null}
          </>
        ) : (
          <p className="m-0 text-[12px] text-slate-500">Day {active} is not planned yet. Ask the operator when you book.</p>
        )}
      </div>

      {/* The full itinerary is a deciding detail, so it gets a real button, not a corner link. */}
      <button
        type="button"
        onClick={onOpen}
        className="group mt-3 box-border flex w-full cursor-pointer items-center gap-2.5 rounded-lg border-[1.5px] border-solid border-[#02665e] bg-white px-3 py-2.5 text-left text-[13px] font-semibold text-[#02665e] transition-colors hover:bg-[#02665e]/[0.05] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#02665e]"
      >
        <FileText className="h-4 w-4 flex-shrink-0" aria-hidden />
        <span className="min-w-0 flex-1">{tripDays > 1 ? `See the full ${tripDays}-day plan` : "See the full plan"}</span>
        <ChevronRight className="h-4 w-4 flex-shrink-0 transition-transform group-hover:translate-x-0.5" aria-hidden />
      </button>
    </section>
  );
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

type PublicVehicle = PublicOperatorProfileData["vehicles"][number];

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
function vehicleModeLook(mode: string): { label: string; hint: string; Icon: typeof Check } {
  const m = mode.toLowerCase();
  if (/private/.test(m)) return { label: "Private", hint: "Only your group", Icon: Lock };
  if (/shared|group/.test(m)) return { label: "Shared", hint: "Ride with other travellers", Icon: Users };
  if (/schedul/.test(m)) return { label: "Scheduled", hint: "Set departure times", Icon: CalendarClock };
  if (/demand|request/.test(m)) return { label: "On request", hint: "Arranged when you book", Icon: Clock3 };
  if (/corporate|contract/.test(m)) return { label: "Corporate", hint: "Company and contract trips", Icon: Building2 };
  return { label: mode, hint: "", Icon: Route };
}

/** Ownership as a traveller would read it; unknown values are not shown. */
function vehicleOwnership(ownedBy: string): { label: string; strong: boolean } | null {
  const o = ownedBy.toLowerCase();
  if (/company|own fleet|self/.test(o)) return { label: "Operator's own vehicle", strong: true };
  if (/partner/.test(o)) return { label: "Partner vehicle", strong: false };
  if (/rent|hire/.test(o)) return { label: "Hired for your trip", strong: false };
  return null;
}

/**
 * Top-down seat plan: the cabin seen from above, front to the right, with the
 * driver's seat apart. Capacity is seen at a glance instead of read.
 */
function SeatPlan({ seats }: { seats: number }) {
  const perRow = seats <= 6 ? 2 : seats <= 12 ? 3 : 4;
  const rows: number[] = [];
  for (let left = seats; left > 0; left -= perRow) rows.push(Math.min(perRow, left));
  const seat = "h-3.5 w-3.5 rounded-[4px]";
  return (
    <div className="relative inline-flex min-w-0 items-center rounded-l-[10px] rounded-r-[20px] border-2 border-solid border-slate-300 bg-white py-1.5 pl-2 pr-3.5" aria-hidden>
      <div className="flex items-center gap-1.5">
        {rows.map((n, r) => (
          <div key={r} className="flex flex-col gap-1">
            {Array.from({ length: perRow }).map((_, s) => (
              <span key={s} className={`${seat} ${s < n ? "bg-[#02665e] transition-transform duration-200 group-hover:scale-105" : "bg-transparent"}`} />
            ))}
          </div>
        ))}
        <span className="mx-0.5 w-px self-stretch bg-slate-200" />
        <div className="flex flex-col gap-1">
          {Array.from({ length: perRow }).map((_, s) => (
            <span key={s} className={`${seat} ${s === 0 ? "bg-slate-300" : "bg-transparent"}`} />
          ))}
        </div>
      </div>
      {/* Windscreen */}
      <span className="absolute bottom-2 right-1 top-2 w-[3px] rounded-full bg-sky-200" />
    </div>
  );
}

function VehicleCard({ vehicle: v }: { vehicle: PublicVehicle }) {
  const quantity = Math.max(1, Number(v.quantity) || 1);
  const seats = Math.max(0, Math.min(14, Number(v.seatsPerVehicle) || 0));
  const Icon = vehicleIcon(v.type || "");
  const modes = String(v.serviceMode || "")
    .split(/\s*(?:,|\/|\band\b|&)\s*/i)
    .map((m) => m.trim())
    .filter(Boolean)
    .map(vehicleModeLook);
  const ownership = vehicleOwnership(String(v.ownedBy || ""));
  return (
    <article className="group flex min-w-0 flex-col rounded-xl border border-solid border-slate-200 bg-white p-4 transition-[border-color,box-shadow] duration-200 hover:border-slate-300 hover:shadow-[0_6px_20px_-12px_rgba(15,23,42,0.35)]">
      <div className="flex items-start gap-3">
        <span className="inline-flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-lg bg-[#02665e]/[0.08] text-[#02665e]">
          <Icon className="h-5 w-5" aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
          <h3 className="m-0 text-[15px] font-bold leading-snug text-slate-900">{v.type || "Tour vehicle"}</h3>
          <p className="m-0 mt-0.5 text-[12.5px] text-slate-500">
            <span className="font-semibold tabular-nums text-slate-700">{quantity}</span> {quantity === 1 ? "vehicle" : "vehicles"}
            {seats ? <> · <span className="font-semibold tabular-nums text-slate-700">{seats}</span> seats each</> : null}
          </p>
        </div>
      </div>

      {seats ? (
        <div className="mt-3.5 flex items-center justify-between gap-3 rounded-lg bg-slate-50 px-3 py-2.5">
          <SeatPlan seats={seats} />
          <div className="flex-shrink-0 text-right leading-tight">
            <div className="text-[20px] font-black tabular-nums text-slate-900">{seats * quantity}</div>
            <div className="text-[11px] text-slate-500">seats in total</div>
          </div>
          <span className="sr-only">{`${seats} passenger seats in each vehicle, ${seats * quantity} in total.`}</span>
        </div>
      ) : null}

      {modes.length ? (
        <ul className="m-0 mt-3 flex list-none flex-wrap gap-1.5 p-0">
          {modes.map(({ label, hint, Icon: ModeIcon }) => (
            <li key={label} className="inline-flex min-w-0 items-center gap-1.5 rounded-md bg-[#02665e]/[0.06] px-2 py-1 text-[11.5px] text-[#024d47]">
              <ModeIcon className="h-3.5 w-3.5 flex-shrink-0" aria-hidden />
              <span className="font-semibold">{label}</span>
              {hint ? <span className="text-[#024d47]/70">{hint}</span> : null}
            </li>
          ))}
        </ul>
      ) : null}

      {ownership ? (
        <p className={`m-0 mt-auto flex items-center gap-1.5 pt-3 text-[11.5px] font-medium ${ownership.strong ? "text-emerald-700" : "text-slate-500"}`}>
          {ownership.strong ? <ShieldCheck className="h-3.5 w-3.5" aria-hidden /> : <Car className="h-3.5 w-3.5" aria-hidden />}
          {ownership.label}
        </p>
      ) : null}
    </article>
  );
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

/**
 * "What this operator offers", read in three steps: the experiences they run
 * (an explorer: pick an experience, see every service in it), what they are
 * known for, and what can be added to a trip.
 */
function OfferOverview({ groups, specialities, extras }: { groups: Array<[string, string[]]>; specialities: string[]; extras: string[] }) {
  const serviceCount = groups.reduce((sum, [, items]) => sum + items.length, 0);
  const [active, setActive] = useState(0);
  const activeIdx = Math.min(active, Math.max(groups.length - 1, 0));
  const current = groups[activeIdx];
  const multi = groups.length > 1;
  return (
    <div>
      {groups.length && current ? (
        <div className="nols-entrance">
          <div className="mb-3 flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
            <span className="text-[32px] font-bold leading-none tracking-tight tabular-nums text-slate-900">{serviceCount}</span>
            <span className="text-[14px] leading-5 text-slate-600">
              service{serviceCount === 1 ? "" : "s"}
              {multi ? (
                <>
                  {" "}across <span className="font-semibold text-slate-900">{groups.length} experiences</span>
                </>
              ) : null}
              {extras.length ? `, plus ${extras.length} optional extra${extras.length === 1 ? "" : "s"}` : ""}
            </span>
          </div>

          {multi ? (
            <div className="mb-4 flex h-2 w-full gap-[3px]" aria-hidden>
              {groups.map(([group, items], i) => {
                const { hex } = experienceLook(group);
                return (
                  <span
                    key={group}
                    className="h-full rounded-full motion-safe:transition-all motion-safe:duration-300"
                    style={{ flexGrow: Math.max(items.length, 1), flexBasis: 0, backgroundColor: hex, opacity: i === activeIdx ? 1 : 0.28 }}
                  />
                );
              })}
            </div>
          ) : null}

          <div className={`grid grid-cols-1 gap-3 ${multi ? "md:grid-cols-[minmax(0,230px)_minmax(0,1fr)]" : ""}`}>
            {multi ? (
              <div role="tablist" aria-label="Experiences" className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1 md:mx-0 md:flex-col md:overflow-visible md:px-0 md:pb-0">
                {groups.map(([group, items], i) => {
                  const { Icon, hex } = experienceLook(group);
                  const on = i === activeIdx;
                  return (
                    <button
                      key={group}
                      type="button"
                      role="tab"
                      aria-selected={on}
                      onClick={() => setActive(i)}
                      className={`box-border flex min-w-[190px] flex-shrink-0 cursor-pointer items-center gap-2.5 rounded-xl border border-solid px-2.5 py-2 text-left motion-safe:transition-all motion-safe:duration-200 md:min-w-0 ${
                        on ? "bg-white shadow-[0_10px_28px_-16px_rgba(15,23,42,0.4)]" : "border-transparent bg-slate-50 hover:bg-slate-100"
                      }`}
                      style={on ? { borderColor: `${hex}59` } : undefined}
                    >
                      <span
                        className="inline-flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-lg motion-safe:transition-colors motion-safe:duration-200"
                        style={{ backgroundColor: on ? hex : `${hex}14` }}
                      >
                        <Icon className="h-4 w-4" style={{ color: on ? "#ffffff" : hex }} strokeWidth={2.2} aria-hidden />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className={`block truncate text-[13px] leading-5 ${on ? "font-semibold text-slate-900" : "font-medium text-slate-700"}`} title={group}>{group}</span>
                        <span className="block text-[11.5px] leading-4 tabular-nums text-slate-500">{items.length} service{items.length === 1 ? "" : "s"}</span>
                      </span>
                      <ChevronRight className="hidden h-4 w-4 flex-shrink-0 md:block" style={{ color: on ? hex : "#cbd5e1" }} aria-hidden />
                    </button>
                  );
                })}
              </div>
            ) : null}

            {(() => {
              const [group, items] = current;
              const { Icon, hex } = experienceLook(group);
              return (
                <div key={group} role={multi ? "tabpanel" : undefined} className="nols-entrance box-border min-w-0 rounded-2xl border border-solid border-slate-200 bg-white p-4 sm:p-5">
                  <div className="mb-4 flex items-center gap-3">
                    <span className="inline-flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-xl" style={{ backgroundColor: hex, boxShadow: `0 8px 18px -8px ${hex}99` }}>
                      <Icon className="h-5 w-5 text-white" strokeWidth={2.2} aria-hidden />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="m-0 truncate text-[17px] font-semibold leading-6 tracking-tight text-slate-900">{group}</p>
                      <p className="m-0 text-[12.5px] leading-5 text-slate-500">
                        {items.length ? `${items.length} service${items.length === 1 ? "" : "s"} included with this experience` : "Listed as an experience, with no services named yet"}
                      </p>
                    </div>
                    {multi ? (
                      <span className="hidden flex-shrink-0 text-[11.5px] tabular-nums text-slate-400 sm:inline">
                        {activeIdx + 1} of {groups.length}
                      </span>
                    ) : null}
                  </div>
                  {items.length ? (
                    <ul className="m-0 grid list-none grid-cols-1 gap-2 p-0 sm:grid-cols-2">
                      {items.map((item, i) => {
                        const ItemIcon = serviceIcon(item);
                        return (
                          <li
                            key={item}
                            className="nols-entrance group box-border flex min-w-0 items-center gap-3 rounded-xl border border-solid border-slate-100 bg-slate-50/70 px-3 py-2.5 motion-safe:transition-all motion-safe:duration-200 hover:border-slate-200 hover:bg-white hover:shadow-[0_6px_16px_-12px_rgba(15,23,42,0.35)]"
                            style={{ animationDelay: `${Math.min(i, 10) * 35}ms` }}
                          >
                            <span className="inline-flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full border border-solid border-slate-200 bg-white motion-safe:transition-transform motion-safe:duration-200 group-hover:scale-105">
                              <ItemIcon className="h-4 w-4" style={{ color: hex }} strokeWidth={2.2} aria-hidden />
                            </span>
                            <span className="min-w-0 text-[13.5px] font-medium leading-5 text-slate-800">{item}</span>
                          </li>
                        );
                      })}
                    </ul>
                  ) : null}
                </div>
              );
            })()}
          </div>
        </div>
      ) : null}

      {specialities.length || extras.length ? (
        <div className={`grid grid-cols-1 gap-2.5 ${specialities.length && extras.length ? "md:grid-cols-2" : ""} ${groups.length ? "mt-3" : ""}`}>
          {specialities.length ? (
            <div className="nols-entrance nols-delay-2 min-w-0 rounded-lg border border-solid border-slate-200 bg-white px-3.5 py-3">
              <div className="mb-2 flex items-center gap-1.5 text-[12.5px] font-semibold text-slate-900">
                <Award className="h-3.5 w-3.5 text-amber-600" aria-hidden /> Known for
              </div>
              <ul className="m-0 flex list-none flex-wrap gap-1.5 p-0">
                {specialities.map((item) => (
                  <li key={item} className="inline-flex min-w-0 items-center gap-1.5 rounded-md bg-amber-50 px-2 py-1 text-[12.5px] font-medium text-amber-900">
                    <Star className="h-3 w-3 flex-shrink-0 fill-amber-400 text-amber-400" aria-hidden />
                    <span className="min-w-0">{item}</span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          {extras.length ? (
            <div className="nols-entrance nols-delay-3 min-w-0 rounded-lg border border-solid border-slate-200 bg-white px-3.5 py-3">
              <div className="mb-2 flex items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 text-[12.5px] font-semibold text-slate-900">
                  <PlusCircle className="h-3.5 w-3.5 text-[#02665e]" aria-hidden /> Add to your trip
                </span>
                <span className="text-[11px] text-slate-400">Priced separately, ask when you book</span>
              </div>
              <ul className="m-0 flex list-none flex-wrap gap-1.5 p-0">
                {extras.map((item) => (
                  <li key={item} className="inline-flex min-w-0 items-center gap-1.5 rounded-md border border-dashed border-[#02665e]/30 bg-white px-2 py-1 text-[12.5px] text-slate-700">
                    <Plus className="h-3 w-3 flex-shrink-0 text-[#02665e]" strokeWidth={2.6} aria-hidden />
                    <span className="min-w-0">{item}</span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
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
