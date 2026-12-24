"use client";

/**
 * NoLScope: Tanzania trip cost estimator.
 *
 * Five steps (basics, destinations, activities, style, estimate) beside a live
 * "Your trip" panel. The page is built to show what NoLSAF knows about travel
 * here: the visa fee for your passport the moment you pick it, how each
 * destination fits your travel month (best, peak or off-peak), a route whose
 * order drives transport pricing, and an itemised estimate that opens every
 * line (park by park, leg by leg, night by night) instead of one number.
 */

import NolScopeGateway from "./NolScopeGateway";
import DatePickerField from "@/components/DatePickerField";
import { openAdminReportPrintWindow, renderAndPrintAdminReport, updateAdminReportPrintWindowStatus } from "@/lib/adminReportPrint";
import { useIsoCountries } from "@/lib/isoCountries";
import { buildEstimatePrintHtml } from "@/lib/nolscopeEstimatePrint";
import {
  ESTIMATE_CATEGORIES,
  MONTHS,
  cleanLabel,
  confidenceText,
  estimateInsights,
  estimatePrintInput,
  estimateReportPath,
  fmtDate,
  fmtUSD,
  monthRanges,
  nationalityLabel,
  parseMonths,
  passportCountries,
  seasonFit,
  type EstimateCategoryKey,
} from "@/lib/nolscopeEstimateReport";
import Link from "next/link";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  BedDouble,
  Binoculars,
  Building2,
  Bus,
  Ship,
  Calculator,
  Calendar,
  Car,
  Check,
  CheckCircle2,
  ChevronDown,
  Clock,
  Copy,
  Download,
  FileCheck,
  Globe,
  HandCoins,
  Info,
  Loader2,
  MapPin,
  Minus,
  Moon,
  Mountain,
  Pencil,
  Plane,
  Plus,
  Receipt,
  RefreshCw,
  Route,
  SlidersHorizontal,
  Shield,
  ShieldCheck,
  Sparkles,
  TentTree,
  Ticket,
  Trees,
  TriangleAlert,
  Users,
  Waves,
  X,
} from "lucide-react";

// ─── Types ─────────────────────────────────────────────────────────────────────

interface Destination {
  code: string;
  name: string;
  region: string;
  destinationType: string;
  description?: string;
  popularity: number;
  avgStayDays?: number;
  nearestCity?: string;
  mainAirport?: string;
  accessDifficulty?: string;
  bestMonths: number[];
  peakMonths: number[];
  offPeakMonths: number[];
  imageUrl?: string;
}

interface Activity {
  code: string;
  name: string;
  category: string;
  basePrice: number;
  priceUnit: string;
  duration?: string;
  description?: string;
  destinationCode?: string;
  destinationCodes?: string[];
}

function activityTotal(activity: Activity, adults: number) {
  const shared = activity.priceUnit === "per-vehicle" || activity.priceUnit === "per-group";
  return activity.basePrice * (shared ? 1 : adults);
}

interface VisaInfo {
  amount: number;
  currency: string;
  entries?: string;
  durationDays?: number;
  processingTime?: string;
  description?: string;
  fallback?: boolean;
}

interface BreakdownItem {
  total: number;
  range?: { min: number; max: number };
  detail?: any;
  note?: string;
}

interface EstimateResult {
  /** Opaque es_ reference for the shareable printable report; null when the estimate was not saved. */
  reference?: string | null;
  currency: string;
  travelers: { adults: number; children: number; total: number };
  totalDays: number;
  destinations: string[];
  season: string;
  tier: string;
  breakdown: {
    visa: BreakdownItem & { perAdult?: number; entries?: string; durationDays?: number; processingTime?: string };
    parkFees: BreakdownItem;
    transport: BreakdownItem;
    activities: BreakdownItem;
    accommodation: BreakdownItem;
    tips: BreakdownItem & { percent?: number };
    travelInsurance: BreakdownItem & { percent?: number };
    serviceCharge: BreakdownItem & { percent?: number };
  };
  totalMin: number;
  totalAvg: number;
  totalMax: number;
  perAdultAvg: number;
  confidence: number;
  appliedRules?: { ruleName: string; seasonName: string; multiplier: number; description?: string }[];
  dataFreshness?: {
    lastUpdatedAt: string | null;
    updatedBy: string;
    categories: {
      visaFees: string | null;
      parkFees: string | null;
      transport: string | null;
      activities: string | null;
      pricingRules: string | null;
    };
  };
}

interface DestinationEntry {
  code: string;
  days: number;
}

// ─── Constants ─────────────────────────────────────────────────────────────────

const BRAND = "#02665e";

/** ISO-3166-1 alpha-2 code to emoji flag (🌍 for XX/unknown) */
function countryFlag(code: string): string {
  if (!code || code === "XX" || code.length !== 2) return "🌍";
  return String.fromCodePoint(...code.toUpperCase().split("").map((c) => 0x1f1e6 + c.charCodeAt(0) - 65));
}

const TIERS = [
  { value: "budget", label: "Budget", sub: "Guesthouses and simple lodges", Icon: TentTree },
  { value: "standard", label: "Standard", sub: "Mid-range hotels and lodges", Icon: BedDouble },
  { value: "luxury", label: "Luxury", sub: "Premium camps and resorts", Icon: Sparkles },
];

const TRANSPORT_OPTIONS = [
  { value: "any", label: "Best available", Icon: Sparkles },
  { value: "shared-taxi", label: "Shared taxi", Icon: Users },
  { value: "private-car", label: "Private vehicle", Icon: Car },
  { value: "flight", label: "Flight", Icon: Plane },
  { value: "bus", label: "Bus", Icon: Bus },
  { value: "ferry", label: "Ferry", Icon: Ship },
];

const CATEGORY_ICONS: Record<CategoryKey, typeof Globe> = {
  visa: FileCheck,
  parkFees: Mountain,
  transport: Route,
  activities: Binoculars,
  accommodation: BedDouble,
  tips: HandCoins,
  travelInsurance: Shield,
  serviceCharge: Receipt,
};

/** Cost categories, in the order they appear, each with its own colour (shared with the printable report). */
const CATEGORIES = ESTIMATE_CATEGORIES.map((c) => ({ ...c, Icon: CATEGORY_ICONS[c.key] }));

type CategoryKey = EstimateCategoryKey;

const STEPS = [
  { label: "Trip basics", Icon: Globe },
  { label: "Destinations", Icon: MapPin },
  { label: "Activities", Icon: Sparkles },
  { label: "Style", Icon: Mountain },
  { label: "Estimate", Icon: Calculator },
];

// ─── Helpers ───────────────────────────────────────────────────────────────────

/** Each kind of place gets its own emblem and colour, so the cards are told apart at a glance. */
function destLook(dest: Destination): { Icon: typeof Globe; hex: string } {
  const t = dest.destinationType.toLowerCase();
  const n = dest.name.toLowerCase();
  if (n.includes("kilimanjaro") || n.includes("mount") || n.includes("meru")) return { Icon: Mountain, hex: "#7c3aed" };
  if (t.includes("island") || t.includes("beach") || t.includes("coast")) return { Icon: Waves, hex: "#0284c7" };
  if (n.includes("crater") || n.includes("ngorongoro") || t.includes("conservation")) return { Icon: Binoculars, hex: "#d97706" };
  if (t.includes("park") || t.includes("reserve")) return { Icon: Trees, hex: "#059669" };
  if (t.includes("city") || t.includes("town")) return { Icon: Building2, hex: "#475569" };
  return { Icon: Globe, hex: BRAND };
}

/** Each kind of activity keeps one colour everywhere it appears. */
function categoryLook(category: string): { hex: string } {
  const c = category.toLowerCase();
  if (c.includes("safari") || c.includes("wildlife") || c.includes("game")) return { hex: "#d97706" };
  if (c.includes("water") || c.includes("marine") || c.includes("beach") || c.includes("div")) return { hex: "#0284c7" };
  if (c.includes("cultur") || c.includes("heritage") || c.includes("history")) return { hex: "#e11d48" };
  if (c.includes("adventure") || c.includes("hik") || c.includes("trek") || c.includes("climb")) return { hex: "#7c3aed" };
  if (c.includes("food") || c.includes("culinary")) return { hex: "#ea580c" };
  return { hex: "#475569" };
}

function confidenceLabel(c: number) {
  const text = confidenceText(c);
  if (c >= 0.8) return { text, tone: "text-emerald-300" };
  if (c >= 0.6) return { text, tone: "text-amber-300" };
  return { text, tone: "text-rose-300" };
}

// ─── Main component ────────────────────────────────────────────────────────────

export default function NolScopeEstimator() {
  const estimatorRef = useRef<HTMLDivElement | null>(null);
  const [planning, setPlanning] = useState(false);
  const countries = useIsoCountries();
  const passports = useMemo(() => passportCountries(countries), [countries]);
  const [step, setStep] = useState(0);

  // Step 0: basics
  const [nationality, setNationality] = useState("");
  const [startDate, setStartDate] = useState("");
  const [adults, setAdults] = useState(2);
  const [children, setChildren] = useState(0);
  const [natSearch, setNatSearch] = useState("");
  const [natOpen, setNatOpen] = useState(false);
  const natBtnRef = useRef<HTMLButtonElement>(null);
  const [natPortalPos, setNatPortalPos] = useState<{ top: number; left: number; width: number } | null>(null);
  const [visa, setVisa] = useState<VisaInfo | null>(null);
  const [visaLoading, setVisaLoading] = useState(false);

  // Step 1: destinations
  const [destinations, setDestinations] = useState<DestinationEntry[]>([]);
  const [availableDests, setAvailableDests] = useState<Destination[]>([]);
  const [showSeasons, setShowSeasons] = useState(false);
  const [loadingDests, setLoadingDests] = useState(true);

  // Step 2: activities
  const [availableActivities, setAvailableActivities] = useState<Activity[]>([]);
  const [loadingActs, setLoadingActs] = useState(false);
  const [selectedActivities, setSelectedActivities] = useState<string[]>([]);
  const [activityFilter, setActivityFilter] = useState<string>("all");

  // Step 3: style
  const [tier, setTier] = useState("standard");
  const [transportPref, setTransportPref] = useState("any");

  // Step 4: result
  const [result, setResult] = useState<EstimateResult | null>(null);
  const [loadingEstimate, setLoadingEstimate] = useState(false);
  const [estimateError, setEstimateError] = useState("");

  const travelMonth = startDate ? new Date(`${startDate}T00:00:00`).getMonth() + 1 : null;

  // ── nationality dropdown position (portal, so no card clips it) ────────────
  const computeNatPos = useCallback(() => {
    const el = natBtnRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const width = Math.min(Math.max(260, rect.width), window.innerWidth - 16);
    const left = Math.max(8, Math.min(rect.left, window.innerWidth - width - 8));
    setNatPortalPos({ top: rect.bottom + 6, left, width });
  }, []);

  useEffect(() => {
    if (!natOpen) return;
    computeNatPos();
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (natBtnRef.current?.contains(t)) return;
      if (document.querySelector("[data-nat-portal]")?.contains(t)) return;
      setNatOpen(false);
    };
    window.addEventListener("resize", computeNatPos);
    window.addEventListener("scroll", computeNatPos, true);
    document.addEventListener("mousedown", onDown);
    return () => {
      window.removeEventListener("resize", computeNatPos);
      window.removeEventListener("scroll", computeNatPos, true);
      document.removeEventListener("mousedown", onDown);
    };
  }, [natOpen, computeNatPos]);

  // ── visa fee for the chosen passport, shown the moment it is picked ───────
  useEffect(() => {
    let alive = true;
    setVisa(null);
    if (!nationality) {
      setVisaLoading(false);
      return;
    }
    setVisaLoading(true);
    fetch(`/api/public/nolscope/visa-fee/${encodeURIComponent(nationality)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!alive || !d) return;
        setVisa({
          amount: Number(d.amount) || 0,
          currency: d.currency || "USD",
          entries: d.entries,
          durationDays: d.durationDays,
          processingTime: d.processingTime,
          description: d.description,
          fallback: Boolean(d.fallback),
        });
      })
      .catch(() => {})
      .finally(() => alive && setVisaLoading(false));
    return () => {
      alive = false;
    };
  }, [nationality]);

  // ── destinations ──────────────────────────────────────────────────────────
  useEffect(() => {
    fetch("/api/public/nolscope/destinations")
      .then((r) => r.json())
      .then((d) =>
        setAvailableDests(
          (d.destinations ?? []).map((r: any) => ({
            code: r.destinationCode ?? r.code,
            name: r.displayName ?? r.destinationName ?? r.name,
            region: r.region ?? r.country ?? "",
            destinationType: r.destinationType ?? "",
            description: r.description ?? undefined,
            popularity: r.popularity ?? 0,
            avgStayDays: r.avgStayDays ?? undefined,
            nearestCity: r.nearestCity ?? undefined,
            mainAirport: r.mainAirport ?? undefined,
            accessDifficulty: r.accessDifficulty ?? undefined,
            bestMonths: parseMonths(r.bestMonths),
            peakMonths: parseMonths(r.peakMonths),
            offPeakMonths: parseMonths(r.offPeakMonths),
            imageUrl: r.imageUrl ?? undefined,
          }))
        )
      )
      .catch(() => {})
      .finally(() => setLoadingDests(false));
  }, []);

  // ── activities for the chosen destinations ────────────────────────────────
  const destCodesKey = useMemo(() => [...new Set(destinations.map((d) => d.code))].sort().join("|"), [destinations]);
  useEffect(() => {
    const codes = destCodesKey ? destCodesKey.split("|") : [];
    if (!codes.length) {
      setAvailableActivities([]);
      setSelectedActivities([]);
      setLoadingActs(false);
      return;
    }
    let active = true;
    setLoadingActs(true);
    Promise.all(
      codes.map((c) =>
        fetch(`/api/public/nolscope/activities?dest=${encodeURIComponent(c)}`)
          .then((r) => r.json())
          .then((d) =>
            (d.activities ?? []).map((a: any) => ({
              code: a.activityCode ?? a.code,
              name: a.activityName ?? a.name,
              category: a.category ?? "",
              basePrice: Number(a.averageCost ?? a.basePrice ?? a.minCost) || 0,
              priceUnit: a.priceUnit ?? "per-person",
              duration: Number(a.durationHours) > 0 ? `${Number(a.durationHours)} hr` : a.duration ? cleanLabel(a.duration) : undefined,
              description: a.description,
              destinationCode: c,
              destinationCodes: [c],
            }))
          )
          .catch(() => [] as Activity[])
      )
    )
      .then((groups) => {
        if (!active) return;
        const seen = new Map<string, Activity>();
        const merged: Activity[] = [];
        for (const grp of groups) {
          for (const a of grp as Activity[]) {
            const key = a.code || a.name;
            const existing = seen.get(key);
            if (existing) {
              existing.destinationCodes = [...new Set([...(existing.destinationCodes ?? []), ...(a.destinationCodes ?? [])])];
            } else {
              seen.set(key, a);
              merged.push(a);
            }
          }
        }
        setAvailableActivities(merged);
        // Drop selections that no longer belong to any chosen destination
        setSelectedActivities((prev) => prev.filter((code) => merged.some((a) => a.code === code)));
      })
      .finally(() => { if (active) setLoadingActs(false); });
    return () => { active = false; };
  }, [destCodesKey]);

  // ── derived ───────────────────────────────────────────────────────────────
  const destByCode = useMemo(() => {
    const map = new Map<string, Destination>();
    for (const d of availableDests) map.set(d.code.toUpperCase(), d);
    return map;
  }, [availableDests]);

  const totalNights = destinations.reduce((s, d) => s + d.days, 0);
  const travellers = adults + children;

  const activitiesByDestination = useMemo(
    () =>
      destinations
        .map((dest) => {
          const code = dest.code.toUpperCase();
          const activities = availableActivities.filter((a) =>
            (a.destinationCodes ?? []).some((c) => String(c).toUpperCase() === code)
          );
          return {
            code,
            days: dest.days,
            name: destByCode.get(code)?.name ?? cleanLabel(code),
            activities,
            selectedCount: activities.filter((a) => selectedActivities.includes(a.code)).length,
          };
        })
        .filter((g) => g.activities.length > 0),
    [availableActivities, destByCode, destinations, selectedActivities]
  );

  // Kinds of activity on offer for this route, with counts, for the filter chips
  const activityCategories = useMemo(() => {
    const counts = new Map<string, number>();
    for (const a of availableActivities) counts.set(a.category || "Other", (counts.get(a.category || "Other") || 0) + 1);
    return [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([key, count]) => ({ key, label: cleanLabel(key), count }));
  }, [availableActivities]);

  // A filter left over from another route falls back to All
  useEffect(() => {
    if (activityFilter === "__chosen" && selectedActivities.length) return;
    if (activityFilter !== "all" && !activityCategories.some((c) => c.key === activityFilter)) setActivityFilter("all");
  }, [activityCategories, activityFilter, selectedActivities.length]);

  const selectedActivityCost = useMemo(
    () =>
      availableActivities
        .filter((a) => selectedActivities.includes(a.code))
        .reduce((sum, a) => sum + activityTotal(a, adults), 0),
    [availableActivities, selectedActivities, adults]
  );

  const canNext = useCallback((): boolean => {
    if (step === 0) return !!nationality && !!startDate && adults >= 1;
    if (step === 1) return destinations.length > 0 && destinations.every((d) => d.days >= 1);
    return step === 2 || step === 3;
  }, [step, nationality, startDate, adults, destinations]);

  // ── estimate ──────────────────────────────────────────────────────────────
  const runEstimate = useCallback(async () => {
    setLoadingEstimate(true);
    setEstimateError("");
    const started = Date.now();
    try {
      const res = await fetch("/api/public/nolscope/estimate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          nationality,
          destinations,
          startDate,
          travelers: { adults, children },
          transportPreference: transportPref,
          activities: selectedActivities,
          tier,
        }),
      });
      const data = await res.json();
      if (!res.ok) setEstimateError(data?.error ?? "We could not build this estimate.");
      else {
        // Let a fast response complete one orbit. Errors and reduced motion skip the delay.
        const remaining = 1800 - (Date.now() - started);
        if (remaining > 0 && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
          await new Promise(resolve => window.setTimeout(resolve, remaining));
        }
        setResult(data);
      }
    } catch {
      setEstimateError("Network error. Please try again.");
    } finally {
      setLoadingEstimate(false);
    }
  }, [nationality, destinations, startDate, adults, children, transportPref, selectedActivities, tier]);

  const focusEstimator = useCallback(() => {
    window.setTimeout(() => estimatorRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 0);
  }, []);

  const goNext = () => {
    if (step === 3) {
      setStep(4);
      focusEstimator();
      void runEstimate();
    } else {
      setStep((s) => Math.min(s + 1, 4));
      focusEstimator();
    }
  };

  const goBack = () => {
    setStep((s) => Math.max(s - 1, 0));
    focusEstimator();
  };

  const goTo = (target: number) => {
    // Jump back to any finished step from the step bar or the trip panel
    if (target >= step || loadingEstimate) return;
    setStep(target);
    focusEstimator();
  };

  const restart = () => {
    setNationality("");
    setStep(0);
    setResult(null);
    setEstimateError("");
    focusEstimator();
  };

  const toggleDestination = (code: string) =>
    setDestinations((ds) => (ds.some((d) => d.code === code) ? ds.filter((d) => d.code !== code) : [...ds, { code, days: destByCode.get(code.toUpperCase())?.avgStayDays || 3 }]));

  const setNights = (code: string, days: number) =>
    setDestinations((ds) => ds.map((d) => (d.code === code ? { ...d, days: Math.max(1, Math.min(30, days)) } : d)));

  const moveDestination = (index: number, dir: -1 | 1) =>
    setDestinations((ds) => {
      const next = [...ds];
      const target = index + dir;
      if (target < 0 || target >= next.length) return ds;
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });

  const selectedNat = nationality ? { label: nationalityLabel(nationality) } : undefined;
  const filteredNats = passports.filter(
    (n) => n.label.toLowerCase().includes(natSearch.toLowerCase()) || n.code.toLowerCase().includes(natSearch.toLowerCase())
  );

  // ── render ────────────────────────────────────────────────────────────────
  return (
    <div ref={estimatorRef} id="nolscope-estimator" className="w-full scroll-mt-24">
      <style>{"#nolscope-estimator, #nolscope-estimator * { box-sizing: border-box; } #nolscope-estimator :is(a,button) { text-decoration: none; }"}</style>

      <div hidden={planning}>
        {destinations.length > 0 && <button type="button" onClick={() => setPlanning(true)} className="mb-3 cursor-pointer border-0 bg-transparent text-sm font-semibold text-[#00665c]">Resume my estimate</button>}
        <NolScopeGateway passports={passports} places={availableDests} loading={loadingDests} onStart={(trip) => {
          setDestinations(trip.destinations);
          setStartDate(trip.startDate);
          setAdults(trip.adults);
          setChildren(0);
          setTier(trip.tier);
          setNationality(trip.nationality);
          setSelectedActivities([]);
          setTransportPref("any");
          setStep(0);
          setResult(null);
          setPlanning(true);
          focusEstimator();
        }} />
      </div>
      {planning && <>
      <button type="button" disabled={loadingEstimate} onClick={() => { setPlanning(false); focusEstimator(); }}
        className="mb-4 inline-flex items-center gap-2 border-0 bg-transparent text-sm font-semibold text-[#02665e] cursor-pointer">
        <ArrowLeft size={16} /> Back to trip ideas
      </button>
      <StepBar current={step} onJump={goTo} />

      <div className={`grid gap-6 ${step < 4 ? "lg:grid-cols-[minmax(0,1fr)_340px]" : ""}`}>
        {/* ── Step card ── */}
        <div className="min-w-0 overflow-hidden rounded-md border border-solid border-slate-300/80 bg-white shadow-[0_10px_30px_-24px_rgba(2,40,36,0.45)]">
          {/* Step 0: basics */}
          {step === 0 && (
            <StepPanel index={0} title="Who’s travelling?" sub="Your passport determines the visa and park fees we use.">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="min-w-0">
                  <FieldLabel>Passport country *</FieldLabel>
                  <button
                    ref={natBtnRef}
                    type="button"
                    onClick={() => {
                      setNatOpen((o) => !o);
                      computeNatPos();
                    }}
                    aria-expanded={natOpen}
                    aria-label={`Passport country, required, ${selectedNat?.label ?? "Select country"}`}
                    className="flex h-12 w-full cursor-pointer items-center gap-2.5 rounded-md border border-solid border-slate-300 bg-white px-3 text-left [font-family:inherit] transition hover:border-slate-400 focus:outline-none focus-visible:border-[#02665e] focus-visible:ring-4 focus-visible:ring-[#02665e]/10"
                  >
                    {selectedNat ? (
                      <span className="text-2xl leading-none" suppressHydrationWarning>{countryFlag(nationality)}</span>
                    ) : <Globe size={18} className="text-slate-500" aria-hidden />}
                    <span className={`min-w-0 flex-1 truncate text-sm ${selectedNat ? "font-semibold text-slate-800" : "text-slate-500"}`}>{selectedNat?.label ?? "Select country"}</span>
                    <ChevronDown className={`h-4 w-4 flex-shrink-0 text-slate-400 transition-transform ${natOpen ? "rotate-180" : ""}`} />
                  </button>
                  {typeof document !== "undefined" && natOpen && natPortalPos
                    ? createPortal(
                        // Portalled to <body>, outside the estimator's box-sizing scope, so every child sets border-box itself
                        <div
                          data-nat-portal
                          className="fixed z-[9999] box-border overflow-hidden rounded-md border border-solid border-slate-200 bg-white shadow-[0_18px_40px_-12px_rgba(15,23,42,0.35)] [&_*]:box-border"
                          style={{ top: natPortalPos.top, left: natPortalPos.left, width: natPortalPos.width }}
                        >
                          <div className="border-0 border-b border-solid border-slate-100 p-2">
                            <input
                              autoFocus
                              type="text"
                              value={natSearch}
                              onChange={(e) => setNatSearch(e.target.value)}
                              placeholder="Search country"
                              className="block h-10 w-full rounded-lg border border-solid border-slate-200 bg-slate-50 px-3 text-sm text-slate-800 placeholder:text-slate-400 focus:border-[#02665e]/40 focus:bg-white focus:outline-none"
                            />
                          </div>
                          <div className="max-h-64 overflow-y-auto p-1">
                            {filteredNats.map((n) => (
                              <button
                                key={n.code}
                                type="button"
                                onClick={() => {
                                  setNationality(n.code);
                                  setNatOpen(false);
                                  setNatSearch("");
                                }}
                                className={`flex w-full cursor-pointer items-center gap-3 rounded-lg border-0 px-3 py-2 text-left text-sm transition ${
                                  nationality === n.code ? "bg-[#02665e]/[0.07] font-semibold text-[#02665e]" : "bg-transparent text-slate-700 hover:bg-slate-50"
                                }`}
                              >
                                <span className="text-xl leading-none" suppressHydrationWarning>{countryFlag(n.code)}</span>
                                <span className="min-w-0 flex-1 truncate">{n.label}</span>
                                {nationality === n.code ? <CheckCircle2 className="h-4 w-4 text-[#02665e]" /> : null}
                              </button>
                            ))}
                          </div>
                        </div>,
                        document.body
                      )
                    : null}
                <InsightCard Icon={FileCheck} hex="#0f766e" title="Your visa">
                  {!selectedNat ? "Select your passport country to continue." : visaLoading && !visa ? (
                    <span className="text-slate-400">Checking visa rules</span>
                  ) : visa ? (
                    visa.amount > 0 ? (
                      <>
                        <span className="font-bold text-slate-900">{fmtUSD(visa.amount)}</span> per adult
                        {visa.entries ? `, ${cleanLabel(visa.entries).toLowerCase()} entry` : ""}
                        {visa.durationDays ? `, ${visa.durationDays} days` : ""}
                        {visa.processingTime ? ` · ${cleanLabel(visa.processingTime).toLowerCase()}` : ""}
                      </>
                    ) : (
                      <span className="font-semibold text-emerald-700">No visa fee for this passport</span>
                    )
                  ) : (
                    <span className="text-slate-400">Visa details unavailable</span>
                  )}
                </InsightCard>
                </div>

                <div>
                  <FieldLabel>Travel start date</FieldLabel>
                  <DatePickerField
                    label="Travel start date"
                    value={startDate}
                    onChangeAction={setStartDate}
                    min={new Date().toISOString().slice(0, 10)}
                    widthClassName="w-full"
                    size="md"
                    allowPast={false}
                    twoMonths={false}
                    strongBorder
                    squared
                  />
                  <InsightCard Icon={Calendar} hex="#0f766e" title="Season outlook">
                    {travelMonth && availableDests.length ? (
                      <>{availableDests.filter(d => d.bestMonths.includes(travelMonth)).length} of {availableDests.length} destinations list <strong>{MONTHS[travelMonth - 1]}</strong> among their best months.</>
                    ) : startDate ? (loadingDests ? "Checking seasons…" : "Season data unavailable") : "Choose a date to see seasonal matches."}
                  </InsightCard>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <CounterField label="Adults" sub="16 and over" value={adults} min={1} max={20} onChange={setAdults} />
                <CounterField label="Children" sub="under 16" value={children} min={0} max={10} onChange={setChildren} />
              </div>
            </StepPanel>
          )}

          {/* Step 1: destinations */}
          {step === 1 && (
            <StepPanel
              index={1}
              title="Where would you like to go?"
              sub="Select your stops and adjust the nights at each one."
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center gap-2 text-[13px] font-semibold text-[#02665e]" aria-live="polite">
                  <Route size={16} aria-hidden />
                  {destinations.length ? `${destinations.length} stop${destinations.length === 1 ? "" : "s"} · ${totalNights} night${totalNights === 1 ? "" : "s"}` : "Choose your first stop"}
                </span>
                <button type="button" aria-expanded={showSeasons} onClick={() => setShowSeasons(v => !v)}
                  className="inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-md border border-solid border-slate-200 bg-white px-3 text-xs font-semibold text-[#02665e] transition-colors hover:bg-emerald-50">
                  <Calendar size={15} aria-hidden />{showSeasons ? "Hide calendar" : "Compare months"}
                  <ChevronDown size={14} className={`motion-safe:transition-transform ${showSeasons ? "rotate-180" : ""}`} />
                </button>
              </div>
              {showSeasons && <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
                <span className="inline-flex items-center gap-1.5"><span className="h-2 w-3 rounded-sm bg-emerald-400" />Best months</span>
                <span className="inline-flex items-center gap-1.5"><span className="h-2 w-3 rounded-sm bg-amber-400" />Peak months</span>
                {travelMonth && <span>{MONTHS[travelMonth - 1]} is your travel month</span>}
              </div>}
              {loadingDests ? (
                <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                  {Array.from({ length: 4 }).map((_, i) => (
                    <div key={i} className="h-36 animate-pulse rounded-md bg-slate-100" />
                  ))}
                </div>
              ) : (
                <>
                  {/* items-start: an open card grows on its own, its row-mates keep their height */}
                  <div className="grid grid-cols-1 items-start gap-3 md:grid-cols-2 2xl:grid-cols-3">
                    {availableDests.map((dest) => {
                      const entry = destinations.find((d) => d.code === dest.code);
                      return (
                        <DestCard
                          key={dest.code}
                          dest={dest}
                          showSeasons={showSeasons}
                          month={travelMonth}
                          order={entry ? destinations.indexOf(entry) + 1 : 0}
                          days={entry?.days ?? 0}
                          onToggle={() => toggleDestination(dest.code)}
                          onDaysChange={(days) => setNights(dest.code, days)}
                        />
                      );
                    })}
                  </div>

                  {/* The route: order matters, transport is priced leg by leg */}
                  {destinations.length > 1 ? (
                    <div className="rounded-md border border-solid border-[#02665e]/20 bg-[#02665e]/[0.04] p-4">
                      <div className="flex items-center gap-2">
                        <Route className="h-4 w-4 text-[#02665e]" aria-hidden />
                        <p className="m-0 text-[14px] font-bold text-slate-900">Your route</p>
                        <span className="text-[12px] text-slate-500">· transport is priced between each stop, in this order</span>
                      </div>
                      <ol className="m-0 mt-3 list-none space-y-2 p-0">
                        {destinations.map((d, i) => (
                          <li key={d.code} className="flex items-center gap-3 rounded-md bg-white px-3 py-2 ring-1 ring-slate-200/80">
                            <span className="inline-flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full bg-[#02665e] text-[12px] font-black text-white">{i + 1}</span>
                            <span className="min-w-0 flex-1 truncate text-[14px] font-semibold text-slate-800">{destByCode.get(d.code.toUpperCase())?.name ?? d.code}</span>
                            <span className="text-[12px] tabular-nums text-slate-500">{d.days} night{d.days === 1 ? "" : "s"}</span>
                            <span className="flex gap-1">
                              <IconButton label="Move earlier" disabled={i === 0} onClick={() => moveDestination(i, -1)}>
                                <ArrowUp className="h-3.5 w-3.5" />
                              </IconButton>
                              <IconButton label="Move later" disabled={i === destinations.length - 1} onClick={() => moveDestination(i, 1)}>
                                <ArrowDown className="h-3.5 w-3.5" />
                              </IconButton>
                            </span>
                          </li>
                        ))}
                      </ol>
                    </div>
                  ) : null}
                </>
              )}
            </StepPanel>
          )}

          {/* Step 2: activities */}
          {step === 2 && (
            <StepPanel index={2} title="Which activities should we include?" sub="Optional. Select activities to estimate their cost. Nothing is booked.">
              {loadingActs ? (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {Array.from({ length: 4 }).map((_, i) => (
                    <div key={i} className="h-20 animate-pulse rounded-md bg-slate-100" />
                  ))}
                </div>
              ) : activitiesByDestination.length === 0 ? (
                <div className="rounded-lg border border-dashed border-slate-300 px-5 py-10 text-center">
                  <Sparkles className="mx-auto h-6 w-6 text-slate-300" />
                  <p className="m-0 mt-2 text-[14px] font-semibold text-slate-800">No activities listed for these places yet</p>
                  <p className="m-0 mt-1 text-[13px] text-slate-500">Continue for the base trip cost.</p>
                </div>
              ) : (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-[#edf8f4] px-3 py-2 text-[#07584f]">
                    <div aria-live="polite" aria-atomic="true">
                      <p className="m-0 text-sm font-semibold">
                        {selectedActivities.length
                          ? `${selectedActivities.length} selected · ${fmtUSD(selectedActivityCost)} estimated`
                          : "No activities added"}
                      </p>
                      <p className="m-0 text-xs leading-5">
                        Base prices for {adults} adult{adults === 1 ? "" : "s"} before seasonal adjustments.
                      </p>
                    </div>
                    {selectedActivities.length ? (
                      <button type="button" onClick={() => { setSelectedActivities([]); setActivityFilter("all"); }}
                        className="inline-flex min-h-9 cursor-pointer items-center gap-1 rounded border-0 bg-transparent px-2 text-xs font-semibold text-[#07584f] hover:bg-white">
                        <X size={14} aria-hidden /> Clear all
                      </button>
                    ) : (
                      <button type="button" onClick={goNext} className="inline-flex min-h-9 cursor-pointer items-center gap-1 rounded border-0 bg-transparent px-2 text-xs font-semibold text-[#07584f] hover:bg-white">
                        Skip activities <ArrowRight size={14} aria-hidden />
                      </button>
                    )}
                  </div>
                  {(activityCategories.length > 1 || selectedActivities.length > 0) && (
                    <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filter activities">
                      {[{ key: "all", label: "All", count: availableActivities.length },
                        ...activityCategories,
                        ...(selectedActivities.length ? [{ key: "__chosen", label: "Selected", count: selectedActivities.length }] : [])
                      ].map(c => (
                        <button key={c.key} type="button" aria-pressed={activityFilter === c.key} onClick={() => setActivityFilter(c.key)}
                          className="inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-md border-0 bg-slate-100 px-2.5 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-200 aria-pressed:bg-[#02665e] aria-pressed:text-white">
                          {c.key === "__chosen" && <Check size={13} aria-hidden />}
                          {c.label} <span className="font-normal tabular-nums">{c.count}</span>
                        </button>
                      ))}
                    </div>
                  )}
                  <div className="space-y-5">
                    {activitiesByDestination.map(group => {
                      const shown = group.activities.filter(a => activityFilter === "__chosen"
                        ? selectedActivities.includes(a.code)
                        : activityFilter === "all" || (a.category || "Other") === activityFilter);
                      if (!shown.length) return null;
                      return (
                        <section key={group.code} aria-label={group.name}>
                          <div className="mb-2 flex flex-wrap items-center justify-between gap-1">
                            <h3 className="m-0 flex items-center gap-1.5 text-sm font-semibold text-slate-900">
                              <MapPin size={15} className="shrink-0 text-[#02665e]" aria-hidden />{group.name}
                            </h3>
                            <span className="text-xs text-slate-600">
                              {group.days} {group.days === 1 ? "night" : "nights"}
                              {group.selectedCount > 0 && <strong className="text-[#02665e]"> · {group.selectedCount} selected</strong>}
                            </span>
                          </div>
                          <ul className="m-0 list-none overflow-hidden rounded-md border border-solid border-slate-200 p-0">
                            {shown.map(act => {
                              const selected = selectedActivities.includes(act.code);
                              const unit = act.priceUnit === "per-vehicle" ? "vehicle" : act.priceUnit === "per-group" ? "group" : "adult";
                              return (
                                <li key={act.code} className={`border-0 border-t border-solid border-slate-200 first:border-t-0 motion-safe:transition-colors ${selected ? "bg-[#f0faf6]" : "bg-white hover:bg-slate-50"}`}>
                                  <label className="flex cursor-pointer items-start gap-2.5 px-3 py-3">
                                    <input type="checkbox" className="peer sr-only" checked={selected}
                                      onChange={() => setSelectedActivities(prev => prev.includes(act.code) ? prev.filter(c => c !== act.code) : [...prev, act.code])} />
                                    <span aria-hidden className={`mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded border border-solid peer-focus-visible:ring-2 peer-focus-visible:ring-[#02665e] peer-focus-visible:ring-offset-2 ${selected ? "border-[#02665e] bg-[#02665e] text-white" : "border-slate-300 bg-white text-[#02665e]"}`}>
                                      {selected ? <Check size={14} strokeWidth={3} /> : <Plus size={14} />}
                                    </span>
                                    <span className="min-w-0 flex-1">
                                      <span className="block text-[13.5px] font-semibold leading-snug text-slate-900">{act.name}</span>
                                      <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-600">
                                        <span className="inline-flex items-center gap-1.5"><span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: categoryLook(act.category).hex }} />{cleanLabel(act.category || "Activity")}</span>
                                        {act.duration && <span className="inline-flex items-center gap-1"><Clock size={12} aria-hidden />{act.duration}</span>}
                                      </span>
                                    </span>
                                    <span className="shrink-0 text-right">
                                      <strong className="block text-sm tabular-nums text-[#07584f]">{fmtUSD(activityTotal(act, adults))}</strong>
                                      <span className="block text-[11px] text-slate-600">{unit === "adult" && adults > 1 ? `${adults} × ${fmtUSD(act.basePrice)}` : `per ${unit}`}</span>
                                    </span>
                                  </label>
                                  {act.description && <details className="group -mt-2 pb-2 pl-[42px] pr-3">
                                    <summary className="inline-flex min-h-7 cursor-pointer list-none items-center gap-1 text-xs font-medium text-[#02665e] [&::-webkit-details-marker]:hidden">
                                      Details <span className="sr-only">for {act.name}</span>
                                      <ChevronDown size={13} aria-hidden className="motion-safe:transition-transform group-open:rotate-180" />
                                    </summary>
                                    <p className="m-0 pb-1 text-xs leading-5 text-slate-600">{act.description}</p>
                                  </details>}
                                </li>
                              );
                            })}
                          </ul>
                        </section>
                      );
                    })}
                  </div>
                </>
              )}
            </StepPanel>
          )}

          {/* Step 3: style */}
          {step === 3 && (
            <StepPanel index={3} title="Stays and transport">
              <StyleChoices name="stay" title="Accommodation" options={TIERS} value={tier} onChange={setTier}
                detail={`${totalNights} ${totalNights === 1 ? "night" : "nights"} · ${adults} ${adults === 1 ? "adult" : "adults"}`} />
              <StyleChoices name="transport" title="Transport preference" options={TRANSPORT_OPTIONS} value={transportPref} onChange={setTransportPref}
                detail={destinations.length === 1 ? "Return transfer" : `${destinations.length - 1} ${destinations.length === 2 ? "transfer" : "transfers"}`} />
              <div className="rounded-md bg-[#eff8f5] px-3 py-2.5 text-[#174f49]">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] font-semibold">
                  <Route size={15} aria-hidden />
                  {destinations.map(({ code }, i) => (
                    <span key={code} className="inline-flex min-w-0 items-center gap-2">
                      {i > 0 && <ArrowRight size={14} className="shrink-0 text-[#398a7e]" aria-hidden />}
                      {destByCode.get(code.toUpperCase())?.name ?? cleanLabel(code)}
                    </span>
                  ))}
                </div>
                <p aria-live="polite" className="m-0 mt-1 text-xs leading-relaxed">
                  {transportPref === "any"
                    ? "We use the lowest average fare available for each leg."
                    : <>
                        {transportPref === "private-car"
                          ? "Private vehicle fares cover the group."
                          : `Fares are counted for ${travellers} traveller${travellers === 1 ? "" : "s"}.`}
                        {" "}If unavailable, we use the lowest average fare for that leg.
                      </>}
                </p>
              </div>
            </StepPanel>
          )}

          {/* Step 4: estimate */}
          {step === 4 && (
            <div className="p-5 sm:p-7">
              {loadingEstimate ? (
                <EstimateLoading nights={totalNights} stops={destinations.length} travellers={travellers} />
              ) : estimateError ? (
                <div className="py-12 text-center">
                  <TriangleAlert className="mx-auto h-8 w-8 text-rose-500" />
                  <p className="m-0 mt-3 font-semibold text-slate-900">{estimateError}</p>
                  <button
                    type="button"
                    onClick={() => void runEstimate()}
                    className="mt-4 inline-flex h-11 cursor-pointer items-center gap-2 rounded-md border-0 bg-[#02665e] px-5 text-sm font-semibold text-white hover:bg-[#014d47]"
                  >
                    <RefreshCw className="h-4 w-4" /> Try again
                  </button>
                </div>
              ) : result ? (
                <ResultView
                  result={result}
                  nationality={nationality}
                  destByCode={destByCode}
                  route={destinations}
                  startDate={startDate}
                  month={travelMonth}
                  transportPref={transportPref}
                  onChangeStyle={() => goTo(3)}
                  onRestart={restart}
                />
              ) : null}
            </div>
          )}

          {/* Navigation */}
          {step < 4 ? (
            <div className="flex items-center justify-between gap-3 border-0 border-t border-solid border-slate-100 bg-slate-50/60 px-5 py-4 sm:px-7">
              <button
                type="button"
                onClick={goBack}
                suppressHydrationWarning
                disabled={step === 0}
                className="inline-flex h-11 cursor-pointer items-center gap-1.5 rounded-lg border border-solid border-slate-300 bg-white px-4 text-sm font-semibold text-slate-700 [font-family:inherit] transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
              >
                <ArrowLeft className="h-4 w-4" /> Back
              </button>
              <span className="hidden text-[12px] text-slate-400 sm:block">Step {step + 1} of {STEPS.length}</span>
              <button
                type="button"
                onClick={goNext}
                suppressHydrationWarning
                disabled={!canNext()}
                className="inline-flex h-11 cursor-pointer items-center gap-1.5 rounded-lg border-0 bg-[#02665e] px-6 text-sm font-semibold text-white [font-family:inherit] transition hover:bg-[#014d47] disabled:cursor-not-allowed disabled:bg-[#02665e]/35"
              >
                {step === 3 ? (
                  <>
                    <Calculator className="h-4 w-4" /> Build my estimate
                  </>
                ) : step === 2 && selectedActivities.length === 0 ? (
                  <>
                    Skip activities <ArrowRight className="h-4 w-4" />
                  </>
                ) : (
                  <>
                    Continue <ArrowRight className="h-4 w-4" />
                  </>
                )}
              </button>
            </div>
          ) : null}
        </div>

        {/* ── Live trip panel ── */}
        {step < 4 ? (
          <aside className="h-fit space-y-3 lg:sticky lg:top-24">
            <TripPanel
              step={step}
              nationalityLabel={selectedNat?.label ?? ""}
              flag={selectedNat ? countryFlag(nationality) : ""}
              visa={visa}
              visaLoading={visaLoading}
              startDate={startDate}
              adults={adults}
              childCount={children}
              destinations={destinations}
              destByCode={destByCode}
              month={travelMonth}
              totalNights={totalNights}
              activityCount={selectedActivities.length}
              activityCost={selectedActivityCost}
              tier={tier}
              transportPref={transportPref}
              onJump={goTo}
            />
            <p className="m-0 flex items-start gap-2 px-1 text-[11.5px] leading-relaxed text-slate-500">
              <ShieldCheck className="mt-0.5 h-3.5 w-3.5 flex-shrink-0 text-[#02665e]" />
              Rates come from official park and immigration tariffs and operator surveys, kept by the NoLSAF Research Team.
            </p>
          </aside>
        ) : null}
      </div>
      </>}
    </div>
  );
}

// ─── Layout pieces ─────────────────────────────────────────────────────────────

function StepBar({ current, onJump }: { current: number; onJump: (i: number) => void }) {
  // A light progress stepper: square markers joined by lines that fill as you
  // pass each step. Finished steps are buttons back; the rest are plain labels.
  return (
    <nav aria-label="Estimate steps" className="mb-6 rounded-md border border-solid border-slate-300/80 bg-white px-3 py-3 sm:px-5">
      <ol className="m-0 flex list-none items-center p-0">
        {STEPS.map(({ label }, i) => {
          const done = i < current;
          const active = i === current;
          const last = i === STEPS.length - 1;
          return (
            <li key={label} className={`flex min-w-0 items-center ${last ? "" : "flex-1"}`}>
              <button
                type="button"
                onClick={() => onJump(i)}
                suppressHydrationWarning
                disabled={!done}
                aria-current={active ? "step" : undefined}
                aria-label={done ? `Back to ${label}` : `Step ${i + 1}: ${label}`}
                className={`group inline-flex min-w-0 items-center gap-2 rounded-md border-0 bg-transparent p-0.5 [font-family:inherit] ${done ? "cursor-pointer" : "cursor-default"}`}
              >
                <span
                  className={`inline-flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-md text-[11.5px] font-bold tabular-nums transition-colors ${
                    done
                      ? "bg-[#02665e] text-white group-hover:bg-[#014d47]"
                      : active
                        ? "bg-[#02665e] text-white ring-4 ring-[#02665e]/15"
                        : "border border-solid border-slate-300 bg-white text-slate-400"
                  }`}
                >
                  {done ? <Check className="h-3.5 w-3.5" strokeWidth={3} /> : i + 1}
                </span>
                <span
                  className={`hidden truncate text-[13px] font-semibold md:block ${active ? "text-slate-900" : ""} ${
                    done ? "text-[#02665e] group-hover:text-emerald-800" : active ? "" : "text-slate-400"
                  }`}
                >
                  {label}
                </span>
              </button>
              {!last && (
                <span aria-hidden className={`mx-2 h-px min-w-3 flex-1 sm:mx-3 ${done ? "bg-[#02665e]" : "bg-slate-200"}`} />
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

function StyleChoices({ name, title, detail, options, value, onChange }: {
  name: "stay" | "transport";
  title: string;
  detail: string;
  options: { value: string; label: string; sub?: string; Icon: typeof Globe }[];
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <fieldset className="m-0 min-w-0 border-0 p-0">
      <legend className="mb-2 w-full p-0">
        <span className="flex flex-wrap items-baseline justify-between gap-1">
          <span className="text-sm font-semibold text-slate-900">{title}</span>
          <span className="text-xs font-medium text-slate-500">{detail}</span>
        </span>
      </legend>
      <div className={`grid gap-2 sm:grid-cols-3 ${name === "stay" ? "grid-cols-1" : "grid-cols-2"}`}>
        {options.map(({ value: key, label, sub, Icon }) => {
          const selected = value === key;
          return (
            <label key={key} className={`relative flex min-h-11 min-w-0 cursor-pointer items-center gap-2 rounded-md border border-solid px-2.5 py-2 text-[13px] focus-within:ring-2 focus-within:ring-[#02665e]/30 motion-safe:transition-colors sm:px-3 ${
              selected ? "border-[#168477] bg-[#eff9f5] text-[#00594f]" : "border-slate-200 bg-white text-slate-800 hover:border-[#70b3a9]"
            }`}>
              <input type="radio" className="sr-only" name={`nolscope-${name}`} value={key} checked={selected} onChange={() => onChange(key)} />
              <Icon size={17} aria-hidden className={`shrink-0 ${sub ? "mt-0.5 self-start" : ""} ${selected ? "text-[#02665e]" : "text-slate-500"}`} />
              <span className="min-w-0 flex-1 leading-snug">
                <span className="block font-semibold">{label}</span>
                {sub && <span className="mt-0.5 block text-xs text-slate-600">{sub}</span>}
              </span>
              <span aria-hidden className={`inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-[#02665e] text-white motion-safe:transition-[opacity,transform] motion-safe:duration-200 ${sub ? "mt-0.5 self-start" : ""} ${selected ? "scale-100 opacity-100" : "scale-75 opacity-0"}`}>
                <Check size={11} strokeWidth={3} />
              </span>
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}

function StepPanel({ index, title, sub, children }: { index: number; title: string; sub?: string; children: React.ReactNode }) {
  return (
    <div>
      <div className="border-0 border-b border-solid border-slate-100 px-4 py-4 sm:px-5">
        <p className="m-0 mb-1 flex items-center gap-2 text-[12px] font-semibold text-[#02665e]"><span className="h-1.5 w-1.5 rounded-full bg-[#168477]" />{STEPS[index].label} · {index + 1} of {STEPS.length}</p>
        <h2 className="m-0 mt-0.5 text-[20px] font-bold leading-tight tracking-tight text-slate-950 sm:text-[22px]">{title}</h2>
        {sub ? <p className="m-0 mt-1 text-[13.5px] text-slate-500">{sub}</p> : null}
      </div>
      <div className="flex flex-col gap-4 p-4 sm:p-5">{children}</div>
    </div>
  );
}

function FieldLabel({ children }: { children: React.ReactNode }) {
  return <span className="mb-1.5 block text-[12.5px] font-semibold text-slate-600">{children}</span>;
}

function InsightCard({ Icon, hex, title, children }: { Icon: typeof Globe; hex: string; title: string; children: React.ReactNode }) {
  return (
    <div className="mt-2 flex items-start gap-2 px-0.5 py-1">
      <span className="mt-0.5 inline-flex shrink-0" style={{ color: hex }}>
        <Icon className="h-4 w-4" />
      </span>
      <div className="min-w-0 leading-snug">
        <p className="m-0 text-[11.5px] font-semibold text-slate-500">{title}</p>
        <p className="m-0 mt-0.5 text-[13px] text-slate-700">{children}</p>
      </div>
    </div>
  );
}

function IconButton({ label, disabled, onClick, children }: { label: string; disabled?: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      suppressHydrationWarning
      disabled={disabled}
      onClick={onClick}
      className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg border border-solid border-slate-200 bg-white text-slate-600 transition hover:border-[#02665e]/40 hover:text-[#02665e] disabled:cursor-not-allowed disabled:opacity-30"
    >
      {children}
    </button>
  );
}

function CounterField({ label, sub, value, min, max, onChange }: { label: string; sub?: string; value: number; min: number; max: number; onChange: (v: number) => void }) {
  return (
    <div className="flex items-center justify-between gap-2 rounded-md bg-[#f3f8f7] px-3 py-2.5">
      <div className="leading-tight">
        <span className="block text-[14px] font-semibold text-slate-800">{label}</span>
        {sub ? <span className="text-[11.5px] text-slate-600">{sub}</span> : null}
      </div>
      <div className="inline-flex items-center overflow-hidden rounded-md border border-solid border-slate-300 bg-white">
        <button
          type="button"
          aria-label={`Fewer ${label.toLowerCase()}`}
          onClick={() => onChange(Math.max(min, value - 1))}
          suppressHydrationWarning
          disabled={value <= min}
          className="inline-flex h-9 w-9 cursor-pointer items-center justify-center border-0 bg-transparent text-slate-700 transition-colors hover:bg-slate-50 hover:text-[#02665e] disabled:cursor-not-allowed disabled:bg-transparent disabled:text-slate-300"
        >
          <Minus className="h-4 w-4" />
        </button>
        <span className="flex h-9 w-9 items-center justify-center border-0 border-x border-solid border-slate-200 text-[15px] font-bold tabular-nums text-slate-900">{value}</span>
        <button
          type="button"
          aria-label={`More ${label.toLowerCase()}`}
          onClick={() => onChange(Math.min(max, value + 1))}
          suppressHydrationWarning
          disabled={value >= max}
          className="inline-flex h-9 w-9 cursor-pointer items-center justify-center border-0 bg-transparent text-slate-700 transition-colors hover:bg-slate-50 hover:text-[#02665e] disabled:cursor-not-allowed disabled:bg-transparent disabled:text-slate-300"
        >
          <Plus className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}

/** A 12-month strip: best months green, peak months amber, the travel month outlined. */
function MonthStrip({ dest, month }: { dest: Destination; month: number | null }) {
  if (!dest.bestMonths.length && !dest.peakMonths.length) return null;
  // Twelve small cells; the travel month is outlined in place, so there is no
  // floating marker to read around. The legend sits in the step header.
  return (
    <span className="mt-2 flex items-center gap-[3px]" aria-hidden>
      {MONTHS.map((m, i) => {
        const n = i + 1;
        const tone = dest.peakMonths.includes(n) ? "bg-amber-400" : dest.bestMonths.includes(n) ? "bg-emerald-400" : "bg-slate-200";
        const isTravel = month === n;
        return (
          <span
            key={m}
            title={m} className={`flex-1 rounded-[2px] text-center text-[10px] font-bold leading-5 text-slate-900 ${tone} ${isTravel ? "ring-1 ring-slate-800 ring-offset-1" : ""}`}
          >{m[0]}</span>
        );
      })}
    </span>
  );
}

function DestCard({
  showSeasons,
  dest,
  month,
  order,
  days,
  onToggle,
  onDaysChange,
}: {
  showSeasons: boolean;
  dest: Destination;
  month: number | null;
  order: number;
  days: number;
  onToggle: () => void;
  onDaysChange: (days: number) => void;
}) {
  const selected = order > 0;
  const { Icon } = destLook(dest);
  const fit = seasonFit(dest, month);
  const best = monthRanges(dest.bestMonths);
  const peak = monthRanges(dest.peakMonths);
  const typical = dest.avgStayDays || 0;
  return (
    <div
      className={`flex min-w-0 flex-col overflow-hidden rounded-md border border-solid motion-safe:transition-colors ${
        selected ? "border-[#168477] bg-[#f6fcfa]" : "border-slate-200 bg-white hover:border-[#70b3a9]"
      }`}
    >
      <button type="button" onClick={onToggle} aria-pressed={selected} className="flex w-full cursor-pointer flex-col border-0 bg-transparent p-0 text-left [font-family:inherit]">
        {dest.imageUrl ? (
          <span className="relative block h-28 w-full overflow-hidden bg-slate-100">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={dest.imageUrl} alt="" className="h-full w-full object-cover" loading="lazy" />
            <span className="absolute inset-0 bg-gradient-to-t from-black/40 to-transparent" />
          </span>
        ) : null}

        {/* Header: what the place is, and whether it is in the trip (its stop number when it is) */}
        <span className="flex w-full items-start gap-2.5 px-3 pb-2 pt-3">
          <span
            className={`inline-flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-md ${
              selected ? "bg-[#02665e] text-white" : "bg-[#02665e]/[0.07] text-[#02665e]"
            }`}
          >
            {selected ? <span className="text-[13px] font-bold tabular-nums">{order}</span> : <Icon className="h-[18px] w-[18px]" strokeWidth={1.9} />}
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-[14.5px] font-semibold leading-snug text-slate-900">{dest.name}</span>
            <span className="mt-0.5 block text-[12px] leading-snug text-slate-500">
              {[cleanLabel(dest.destinationType), dest.region, typical ? `${typical} ${typical === 1 ? "night" : "nights"} typical` : null].filter(Boolean).join(" · ")}
            </span>
          </span>
          <span
            className={`mt-0.5 inline-flex h-5 w-5 flex-shrink-0 items-center justify-center rounded-md border border-solid ${
              selected ? "border-[#02665e] bg-[#02665e] text-white" : "border-slate-300 bg-white"
            }`}
          >
            {selected ? <Check className="h-3.5 w-3.5" strokeWidth={3} /> : <Plus size={14} className="text-[#02665e]" />}
          </span>
        </span>

        {/* Season: how your month fits, when it is best, and the year at a glance */}
        <span className="block w-full px-3 pb-3">
          <span className="flex flex-wrap items-center justify-between gap-1.5">
            {fit ? (
              <span className={`rounded px-1.5 py-0.5 text-[11px] font-semibold ${fit.tone}`}>
                {month ? `${MONTHS[month - 1].slice(0, 3)} · ` : ""}{fit.label === "Shoulder month" ? "Mixed conditions" : fit.label}
              </span>
            ) : (
              <span className="text-[11.5px] text-slate-400">Pick a date to see the season</span>
            )}
            {showSeasons && best ? <span className="text-[11.5px] text-slate-500">Best {best}</span> : null}
          </span>
          {showSeasons && <><MonthStrip dest={dest} month={month} />{peak && <span className="sr-only">Peak months {peak}</span>}</>}
        </span>
      </button>

      {selected ? (
        <div className="flex items-center justify-between gap-3 border-0 border-t border-solid border-[#02665e]/15 bg-[#02665e]/[0.04] px-3.5 py-2.5">
          <span className="min-w-0">
            <span className="flex items-center gap-1.5 text-[13px] font-semibold text-slate-800">
              <Moon className="h-3.5 w-3.5 text-[#02665e]" aria-hidden /> Nights here
            </span>
            {typical ? (
              days === typical ? (
                <span className="mt-0.5 flex items-center gap-1 text-[11.5px] font-medium text-[#02665e]">
                  <Check className="h-3 w-3" strokeWidth={3} aria-hidden /> Typical stay
                </span>
              ) : (
                <span className="mt-0.5 flex items-center gap-1.5 text-[11.5px] text-slate-500">
                  Most stay {typical}
                  <button
                    type="button"
                    onClick={() => onDaysChange(typical)}
                    className="cursor-pointer border-0 bg-transparent p-0 text-[11.5px] font-semibold text-[#02665e] [font-family:inherit] hover:text-emerald-800"
                  >
                    Use {typical}
                  </button>
                </span>
              )
            ) : null}
          </span>
          <div className="inline-flex flex-shrink-0 items-center overflow-hidden rounded-md border border-solid border-slate-300 bg-white">
            <button type="button" aria-label="Fewer nights" onClick={() => onDaysChange(days - 1)} disabled={days <= 1} className="inline-flex h-8 w-8 cursor-pointer items-center justify-center border-0 bg-transparent text-slate-700 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:bg-transparent disabled:text-slate-300">
              <Minus className="h-3.5 w-3.5" />
            </button>
            <span className="flex h-8 w-9 items-center justify-center border-0 border-x border-solid border-slate-200 text-[14px] font-bold tabular-nums text-slate-900" aria-live="polite">
              {days}
            </span>
            <button type="button" aria-label="More nights" onClick={() => onDaysChange(days + 1)} disabled={days >= 30} className="inline-flex h-8 w-8 cursor-pointer items-center justify-center border-0 bg-transparent text-slate-700 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:bg-transparent disabled:text-slate-300">
              <Plus className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function TripPanel({
  step,
  nationalityLabel,
  flag,
  visa,
  visaLoading,
  startDate,
  adults,
  childCount,
  destinations,
  destByCode,
  month,
  totalNights,
  activityCount,
  activityCost,
  tier,
  transportPref,
  onJump,
}: {
  step: number;
  nationalityLabel: string;
  flag: string;
  visa: VisaInfo | null;
  visaLoading: boolean;
  startDate: string;
  adults: number;
  childCount: number;
  destinations: DestinationEntry[];
  destByCode: Map<string, Destination>;
  month: number | null;
  totalNights: number;
  activityCount: number;
  activityCost: number;
  tier: string;
  transportPref: string;
  onJump: (i: number) => void;
}) {
  const arrival = (offset: number, year = false) => {
    if (!startDate) return "";
    const date = new Date(`${startDate}T00:00:00Z`);
    date.setUTCDate(date.getUTCDate() + offset);
    return date.toLocaleDateString("en-GB", {
      day: "numeric", month: "short", year: year ? "numeric" : undefined, timeZone: "UTC",
    });
  };
  const transport = TRANSPORT_OPTIONS.find(o => o.value === transportPref);
  const edit = (target: number, label: string) => target < step ? (
    <button type="button" onClick={() => onJump(target)} aria-label={`Edit ${label}`}
      className="inline-flex h-8 cursor-pointer items-center gap-1 rounded border-0 bg-transparent px-1.5 text-xs font-semibold text-[#02665e] transition-colors hover:bg-[#e6f6f1]">
      <Pencil size={12} aria-hidden /> Edit
    </button>
  ) : null;

  return (
    <section className="overflow-hidden rounded-md border border-solid border-[#d5e4e0] bg-white text-[13px] leading-snug text-slate-800">
      <div className="bg-[#054b45] px-4 py-3 text-white">
        <div className="flex items-center justify-between gap-2">
          <h3 className="m-0 flex items-center gap-2 text-[15px] font-semibold"><Route size={16} aria-hidden />Estimate details</h3>
          <span className="inline-flex items-center gap-1 text-xs text-emerald-100">
            {totalNights ? <><Moon size={13} aria-hidden />{totalNights} {totalNights === 1 ? "night" : "nights"}</> : "Tanzania"}
          </span>
        </div>
        {startDate && <div className="mt-2 flex items-center gap-2 text-sm font-semibold tabular-nums">
          {arrival(0, !totalNights)}
          {totalNights > 0 && <>
            <span aria-hidden className="flex flex-1 items-center gap-1.5 text-emerald-200">
              <span className="h-px flex-1 bg-white/25" /><ArrowRight size={14} />
            </span>
            <span className="sr-only">to</span>{arrival(totalNights, true)}
          </>}
        </div>}
      </div>

      <div className="px-4 pb-3 pt-2">
        <div className="flex min-h-8 items-center justify-between gap-2">
          <strong className="flex items-center gap-2"><Users size={15} className="text-[#02665e]" aria-hidden />
            {adults} adult{adults === 1 ? "" : "s"}{childCount ? ` · ${childCount} child${childCount === 1 ? "" : "ren"}` : ""}
          </strong>
          {edit(0, "travellers, passport and dates")}
        </div>
        <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 text-xs text-slate-600">
          <span><span suppressHydrationWarning>{flag}</span> {nationalityLabel || "Passport country required"}</span>
          {nationalityLabel && <span>{visa ? (visa.amount > 0 ? `Adult visas · ${fmtUSD(visa.amount * adults)}` : "No visa fee") : visaLoading ? "Checking visa…" : "Visa fee unavailable"}</span>}
        </div>
      </div>

      <div className="border-0 border-y border-solid border-slate-100 bg-[#f7fbfa] px-4 pb-3 pt-2">
        <div className="flex min-h-8 items-center justify-between gap-2">
          <strong>Itinerary{destinations.length ? ` · ${destinations.length} stop${destinations.length === 1 ? "" : "s"}` : ""}</strong>
          {edit(1, "route and nights")}
        </div>
        {!destinations.length && <span className="text-xs text-slate-500">Choose your stops in Destinations.</span>}
        <ol className="m-0 list-none p-0">
          {destinations.map((d, i) => {
            const dest = destByCode.get(d.code.toUpperCase());
            const fit = dest ? seasonFit(dest, month) : null;
            const offset = destinations.slice(0, i).reduce((sum, stop) => sum + stop.days, 0);
            return (
              <li key={d.code} className="relative flex items-start gap-2.5 pb-3 last:pb-0">
                {i + 1 < destinations.length && <span aria-hidden className="absolute bottom-0 left-[9px] top-5 w-px bg-[#9bcac0]" />}
                <span className="relative inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#02665e] text-[11px] font-semibold text-white">{i + 1}</span>
                <span className="min-w-0 flex-1">
                  <span className="block break-words font-semibold leading-5">{dest?.name ?? d.code}</span>
                  <span className="text-xs text-slate-600">{startDate && `${arrival(offset)} · `}{d.days} {d.days === 1 ? "night" : "nights"}</span>
                </span>
                {fit && <span title={fit.text} className={`shrink-0 rounded px-1.5 py-0.5 text-[10.5px] font-medium ${fit.tone}`}>{fit.label === "Shoulder month" ? "Mixed" : fit.label.replace(" to go", "")}</span>}
              </li>
            );
          })}
        </ol>
      </div>

      <div className="space-y-2 px-4 py-3">
        <div className="flex items-center gap-2">
          <Sparkles size={15} className="shrink-0 text-[#02665e]" aria-hidden />
          <span className="min-w-0 flex-1">
            {activityCount ? <>{activityCount} {activityCount === 1 ? "activity" : "activities"} · <strong>≈ {fmtUSD(activityCost)}</strong></> : step > 2 ? "No activities added" : "Activities optional"}
          </span>
          {edit(2, "activities")}
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <span className="inline-flex items-center gap-2"><BedDouble size={15} className="text-[#02665e]" aria-hidden />{cleanLabel(tier)}</span>
          {transport && <span className="inline-flex items-center gap-2"><transport.Icon size={15} className="text-[#02665e]" aria-hidden />{transport.label}</span>}
        </div>
      </div>
    </section>
  );
}

function EstimateLoading({ nights, stops, travellers }: { nights: number; stops: number; travellers: number }) {
  return (
    <div role="status" className="flex flex-col items-center py-6 text-center sm:py-10">
      <svg aria-hidden viewBox="0 0 200 200" className="h-40 w-40 sm:h-48 sm:w-48" fill="none">
        <circle cx="100" cy="100" r="82" stroke="#b4d8cf" strokeDasharray="2 5" />
        <circle cx="100" cy="100" r="66" stroke="#e2f3ee" strokeWidth="8" />
        <circle cx="100" cy="100" r="59" fill="#043f3a" stroke="#168477" strokeWidth="3" />
        <g className="origin-center motion-safe:animate-spin motion-safe:[animation-duration:3.2s]">
          {Array.from({ length: 16 }, (_, i) => (
            <g key={i} transform={`rotate(${i * 22.5} 100 100)`}>
              <path d="M96 85 Q78 65 85 47 Q94 44 103 45 Q88 63 101 85Z" fill="#52bda7" />
              <path d="M96 85 Q78 65 85 47 Q87 46 91 46 Q83 63 96 85Z" fill="#b9f7dc" />
            </g>
          ))}
        </g>
        <circle cx="100" cy="100" r="16" fill="#0b6259" stroke="#d0f7e9" strokeWidth="2" />
        <circle cx="100" cy="100" r="6" fill="#b2f3d4" />
        <g className="origin-center motion-safe:animate-spin motion-safe:[animation-direction:reverse] motion-safe:[animation-duration:4s]">
          <circle cx="100" cy="100" r="66" stroke="#33a68e" strokeWidth="3" strokeDasharray="52 86.23" strokeLinecap="round" />
        </g>
        <g className="origin-center motion-safe:animate-spin motion-safe:[animation-duration:1.8s]">
          <path d="M18 100 A82 82 0 0 1 84 19.6" stroke="#088875" strokeWidth="2.5" strokeLinecap="round" />
          <g transform="translate(100 18) rotate(45)">
            <Plane x={-14} y={-14} size={28} strokeWidth={1.6} fill="#d1fae5" color="#005d52" />
          </g>
        </g>
      </svg>
      <h2 className="mb-1 mt-4 text-xl font-bold tracking-tight text-slate-950">Calculating your trip cost</h2>
      <p className="m-0 text-sm text-slate-600">{stops} {stops === 1 ? "stop" : "stops"} · {nights} {nights === 1 ? "night" : "nights"} · {travellers} {travellers === 1 ? "traveller" : "travellers"}</p>
    </div>
  );
}

// ─── Result ────────────────────────────────────────────────────────────────────

function ResultView({
  result,
  nationality,
  destByCode,
  route,
  startDate,
  month,
  transportPref,
  onChangeStyle,
  onRestart,
}: {
  result: EstimateResult;
  nationality: string;
  destByCode: Map<string, Destination>;
  route: DestinationEntry[];
  startDate: string;
  month: number | null;
  transportPref: string;
  onChangeStyle: () => void;
  onRestart: () => void;
}) {
  const [open, setOpen] = useState<CategoryKey | null>("parkFees");
  const [copied, setCopied] = useState(false);
  const [manualCopy, setManualCopy] = useState(false);
  const [stayIndex, setStayIndex] = useState(0);
  const [printing, setPrinting] = useState(false);
  const conf = confidenceLabel(result.confidence);
  const nat = { label: nationalityLabel(nationality) };
  const nameOf = (code: string) => destByCode.get(String(code).toUpperCase())?.name ?? cleanLabel(code);
  const pax = Math.max(1, result.travelers.total);
  const perPersonPerDay = result.totalAvg / pax / Math.max(1, result.totalDays);
  const spread = Math.max(1, result.totalMax - result.totalMin);
  const avgPos = Math.min(100, Math.max(0, ((result.totalAvg - result.totalMin) / spread) * 100));

  const amounts = CATEGORIES.map((c) => ({ ...c, amount: Number((result.breakdown as any)[c.key]?.total) || 0 }));
  const sum = amounts.reduce((s, a) => s + a.amount, 0) || 1;
  const biggest = [...amounts].sort((a, b) => b.amount - a.amount)[0];

  // What to know before booking, drawn from the estimate's own detail
  const insights = estimateInsights(result, nameOf);
  const reportUrl = result.reference && typeof window !== "undefined" ? new URL(estimateReportPath(result.reference), window.location.origin).toString() : null;

  const stop = route[stayIndex] ?? route[0];
  const stayQuery = stop ? nameOf(stop.code)
    .replace(/\s+(National Park|Conservation Area|Game Reserve|Nature Reserve|Archipelago|Islands?|Region|District|City)$/i, "")
    .replace(/^(Mount|Lake|River|Cape)\s+/i, "")
    .trim() : "";
  const staysHref = stayQuery ? `/public/properties?q=${encodeURIComponent(stayQuery)}` : "/public/properties";

  const copyLink = async () => {
    if (!reportUrl) return;
    try {
      await navigator.clipboard.writeText(reportUrl);
      setManualCopy(false);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setManualCopy(true);
    }
  };

  // Print on the shared NoLSAF report template: a proper document, not a screenshot of this page
  const printEstimate = async () => {
    if (printing) return;
    const w = openAdminReportPrintWindow();
    if (!w) {
      window.print(); // pop-up blocked: fall back to printing the page
      return;
    }
    setPrinting(true);
    try {
      updateAdminReportPrintWindowStatus(w, "prepare");
      const origin = window.location.origin;
      // The QR on the document reopens this exact estimate when it was saved
      const verifyUrl = reportUrl ?? `${origin}/public/nolscope`;
      let qrDataUrl: string | null = null;
      try {
        const QRCode = (await import("qrcode")).default;
        qrDataUrl = await QRCode.toDataURL(verifyUrl, { errorCorrectionLevel: "M", margin: 0, width: 320, color: { dark: "#073c35", light: "#ffffff" } });
      } catch {
        qrDataUrl = null;
      }
      updateAdminReportPrintWindowStatus(w, "preview");

      const html = buildEstimatePrintHtml(
        estimatePrintInput({
          result,
          route,
          startDate: startDate || null,
          month,
          transportPref,
          nationality,
          destByCode,
          logoUrl: new URL("/assets/NoLS2025-04.png", origin).toString(),
          verifyUrl,
          qrDataUrl,
          generatedAt: new Date(),
        })
      );
      await renderAndPrintAdminReport(w, html);
    } catch {
      if (!w.closed) w.close();
      window.print();
    } finally {
      setPrinting(false);
    }
  };

  return (
    <div className="flex flex-col gap-5">
      {/* ── Headline ── */}
      <div className="overflow-hidden rounded-md bg-[#024d47] text-white">
        <div className="grid gap-6 p-5 sm:p-6 md:grid-cols-[minmax(0,1fr)_240px] md:gap-8">
          <div className="min-w-0">
            <p className="m-0 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[12.5px] text-white/70">
              Estimated trip cost · {pax} traveller{pax === 1 ? "" : "s"} ·
              <span className="inline-flex items-center gap-1 text-white/90">
                <span suppressHydrationWarning>{countryFlag(nationality)}</span> {nat.label}
              </span>
            </p>
            <p className="m-0 mt-1.5 text-[40px] font-bold leading-none tracking-tight tabular-nums">{fmtUSD(result.totalAvg)}</p>

            {/* Range with the estimate marked on it */}
            <div className="mt-4 max-w-md">
              <div className="relative h-1.5 rounded-sm bg-white/15">
                <span className="absolute inset-y-0 left-0 rounded-sm bg-emerald-300/60" style={{ width: `${avgPos}%` }} />
                <span className="absolute top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white ring-2 ring-emerald-300" style={{ left: `${avgPos}%` }} />
              </div>
              <div className="mt-1.5 flex justify-between text-[11.5px] tabular-nums text-white/60">
                <span>Low {fmtUSD(result.totalMin)}</span>
                <span>High {fmtUSD(result.totalMax)}</span>
              </div>
            </div>

            <p className="m-0 mt-4 flex flex-wrap items-center gap-x-2 gap-y-1.5 text-[12px] text-white/75">
              <span>{result.totalDays} night{result.totalDays === 1 ? "" : "s"} · {cleanLabel(result.season)} season · {cleanLabel(result.tier)}</span>
              <span className={`rounded bg-white/10 px-1.5 py-0.5 text-[11px] font-semibold ${conf.tone}`}>{conf.text}</span>
            </p>
          </div>

          {/* Three figures that explain the total, divided by hairlines */}
          <dl className="m-0 grid grid-cols-3 self-center border-0 border-t border-solid border-white/10 pt-4 md:grid-cols-1 md:border-l md:border-t-0 md:pl-6 md:pt-0">
            {[
              { label: "Per adult", value: fmtUSD(result.perAdultAvg) },
              { label: "Per person, per day", value: fmtUSD(perPersonPerDay) },
              { label: "Biggest cost", value: biggest ? `${biggest.label} · ${Math.round((biggest.amount / sum) * 100)}%` : "None" },
            ].map((f, i) => (
              <div key={f.label} className={`min-w-0 ${i > 0 ? "border-0 border-l border-solid border-white/10 pl-3 md:border-l-0 md:border-t md:pl-0 md:pt-3" : ""} ${i < 2 ? "pr-3 md:pb-3 md:pr-0" : ""}`}>
                <dt className="truncate text-[11px] text-white/60">{f.label}</dt>
                <dd className="m-0 mt-0.5 truncate text-[15px] font-semibold tabular-nums text-white">{f.value}</dd>
              </div>
            ))}
          </dl>
        </div>

        {/* Where the money goes: one segmented bar, then a legend you can open */}
        <div className="border-0 border-t border-solid border-white/10 bg-black/10 px-5 py-4 sm:px-6">
          <div className="flex h-2 gap-[2px] overflow-hidden rounded-sm">
            {amounts.map((a) => (a.amount > 0 ? <span key={a.key} title={`${a.label}: ${fmtUSD(a.amount)}`} style={{ width: `${(a.amount / sum) * 100}%`, backgroundColor: a.hex }} /> : null))}
          </div>
          <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1.5">
            {amounts.filter((a) => a.amount > 0).map((a) => {
              const pct = (a.amount / sum) * 100;
              return (
                <button key={a.key} type="button" onClick={() => setOpen(a.key)} className="inline-flex cursor-pointer items-center gap-1.5 border-0 bg-transparent p-0 text-[11.5px] text-white/75 [font-family:inherit] hover:text-white">
                  <span className="h-2 w-2 rounded-[2px]" style={{ backgroundColor: a.hex }} />
                  {a.label} <span className="font-semibold tabular-nums text-white">{pct > 0 && pct < 1 ? "<1%" : `${Math.round(pct)}%`}</span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* ── Know before you book ── */}
      {(() => {
        // Split the engine's notes: legs we could not price become one list,
        // other cautions stay as bullets, and plain facts (rates applied,
        // fees included) drop to a quiet info line instead of a warning.
        const gaps: Array<[string, string]> = [];
        const cautions: string[] = [];
        const facts: string[] = [];
        for (const t of insights) {
          const m = t.match(/^No transport route found between (.+?) and (.+?)\./i);
          if (m) gaps.push([m[1], m[2]]);
          else if (/applied|included/i.test(t)) facts.push(t);
          else cautions.push(t);
        }
        if (!gaps.length && !cautions.length && !facts.length) return null;
        return (
          <div className="space-y-2">
            {gaps.length || cautions.length ? (
              <div className="rounded-lg border border-solid border-amber-300/70 bg-amber-50/70 px-4 py-3">
                <p className="m-0 flex items-center gap-2 text-[13.5px] font-semibold text-amber-950">
                  <TriangleAlert className="h-4 w-4 text-amber-600" aria-hidden /> Check before you book
                </p>
                {gaps.length ? (
                  <div className="mt-2">
                    <p className="m-0 text-[12.5px] text-amber-950/85">
                      Transport is not priced for {gaps.length === 1 ? "this leg" : `these ${gaps.length} legs`}. Ask operators for the fares:
                    </p>
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      {gaps.map(([from, to]) => (
                        <span key={`${from}-${to}`} className="inline-flex items-center gap-1 rounded bg-white px-2 py-0.5 text-[12px] font-medium text-amber-950 ring-1 ring-inset ring-amber-200">
                          {from} <ArrowRight className="h-3 w-3 text-amber-500" aria-hidden /> {to}
                        </span>
                      ))}
                    </div>
                  </div>
                ) : null}
                {cautions.length ? (
                  <ul className="m-0 mt-2 list-none space-y-1 p-0">
                    {cautions.map((t) => (
                      <li key={t} className="flex items-start gap-2 text-[12.5px] leading-relaxed text-amber-950/90">
                        <span className="mt-[7px] h-1 w-1 flex-shrink-0 rounded-full bg-amber-500" />
                        {t}
                      </li>
                    ))}
                  </ul>
                ) : null}
              </div>
            ) : null}
            {facts.length ? (
              <p className="m-0 flex items-start gap-2 px-1 text-[12px] leading-relaxed text-slate-500">
                <Info className="mt-0.5 h-3.5 w-3.5 flex-shrink-0 text-slate-400" aria-hidden />
                {facts.join(" · ")}
              </p>
            ) : null}
          </div>
        );
      })()}

      {/* ── Itemised breakdown: a cost table you can open line by line ── */}
      <div className="overflow-hidden rounded-md border border-solid border-slate-300/80 bg-white">
        <div className="flex items-baseline justify-between gap-3 border-0 border-b border-solid border-slate-100 px-4 py-3 sm:px-5">
          <p className="m-0 text-[15px] font-semibold text-slate-950">Line by line</p>
          <span className="text-[12px] text-slate-500">Open a line for the detail</span>
        </div>
        <ul className="m-0 list-none p-0">
          {amounts.map((cat) => {
            const item = (result.breakdown as any)[cat.key] as BreakdownItem | undefined;
            if (!item) return null;
            const isOpen = open === cat.key;
            const pct = (cat.amount / sum) * 100;
            // Transport at zero means legs we could not price, not free travel
            const unpriced = cat.key === "transport" && cat.amount === 0;
            return (
              <li key={cat.key} className="border-0 border-b border-solid border-slate-100 last:border-b-0">
                <button
                  type="button"
                  onClick={() => setOpen(isOpen ? null : cat.key)}
                  aria-expanded={isOpen}
                  className={`flex w-full cursor-pointer items-center gap-3 border-0 px-4 py-3 text-left [font-family:inherit] transition-colors sm:px-5 ${isOpen ? "bg-slate-50" : "bg-transparent hover:bg-slate-50/70"}`}
                >
                  <span className="h-2.5 w-2.5 flex-shrink-0 rounded-[3px]" style={{ backgroundColor: cat.hex }} aria-hidden />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[14px] font-medium text-slate-900">{cat.label}</span>
                    <span className="mt-1.5 block h-1 max-w-[320px] overflow-hidden rounded-sm bg-slate-100">
                      <span className="block h-full rounded-sm" style={{ width: `${pct}%`, backgroundColor: cat.hex }} />
                    </span>
                  </span>
                  <span className="w-11 flex-shrink-0 text-right text-[12px] tabular-nums text-slate-400">
                    {cat.amount > 0 ? (pct < 1 ? "<1%" : `${Math.round(pct)}%`) : ""}
                  </span>
                  <span className={`w-24 flex-shrink-0 text-right text-[14.5px] font-semibold tabular-nums ${unpriced ? "text-[12.5px] font-medium text-amber-700" : "text-slate-950"}`}>
                    {unpriced ? "Not priced" : fmtUSD(cat.amount)}
                  </span>
                  <ChevronDown className={`h-4 w-4 flex-shrink-0 text-slate-400 transition-transform ${isOpen ? "rotate-180" : ""}`} aria-hidden />
                </button>
                {isOpen ? (
                  <div className="border-0 border-t border-solid border-slate-100 bg-slate-50 px-4 pb-4 pt-3 sm:px-5 sm:pl-[42px]">
                    <CategoryDetail cat={cat.key} result={result} nameOf={nameOf} />
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
        <div className="flex items-baseline justify-between gap-3 border-0 border-t border-solid border-slate-200 bg-slate-50/60 px-4 py-3 sm:px-5">
          <span className="text-[13px] font-semibold text-slate-700">Estimated total</span>
          <span className="text-[16px] font-bold tabular-nums text-slate-950">{fmtUSD(result.totalAvg)}</span>
        </div>
      </div>

      {/* ── Seasonal pricing ── */}
      {result.appliedRules?.length ? (
        <div className="rounded-md border border-solid border-slate-300/80 bg-white p-4 sm:p-5">
          <p className="m-0 text-[15px] font-semibold text-slate-950">Seasonal pricing applied</p>
          <div className="mt-3 grid gap-2 sm:grid-cols-2">
            {result.appliedRules.map((r, i) => (
              <div key={i} className="rounded-lg bg-slate-50 p-3 ring-1 ring-slate-200/70">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[13px] font-bold text-slate-900">{cleanLabel(r.seasonName)}</span>
                  <span className={`rounded-md px-2 py-0.5 text-[11px] font-bold ${r.multiplier > 1 ? "bg-amber-100 text-amber-900" : r.multiplier < 1 ? "bg-emerald-100 text-emerald-800" : "bg-slate-200 text-slate-700"}`}>
                    {r.multiplier > 1 ? `+${Math.round((r.multiplier - 1) * 100)}%` : r.multiplier < 1 ? `${Math.round((r.multiplier - 1) * 100)}%` : "Standard rate"}
                  </span>
                </div>
                <p className="m-0 mt-1 text-[12.5px] leading-relaxed text-slate-600">{r.description || r.ruleName}</p>
              </div>
            ))}
          </div>
        </div>
      ) : null}

      {/* ── Where the numbers come from ── */}
      <div className="rounded-md border border-solid border-[#02665e]/20 bg-[#02665e]/[0.04] p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="m-0 flex items-center gap-2 text-[15px] font-semibold text-slate-950">
            <ShieldCheck className="h-5 w-5 text-[#02665e]" /> Where these numbers come from
          </p>
          {result.dataFreshness?.lastUpdatedAt ? (
            <span className="rounded bg-white px-2 py-0.5 text-[11.5px] font-semibold text-[#02665e] ring-1 ring-[#02665e]/20">
              Last verified {fmtDate(result.dataFreshness.lastUpdatedAt)}
            </span>
          ) : null}
        </div>
        <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3">
          {[
            { label: "Park fees", ts: result.dataFreshness?.categories?.parkFees },
            { label: "Visa fees", ts: result.dataFreshness?.categories?.visaFees },
            { label: "Transport", ts: result.dataFreshness?.categories?.transport },
            { label: "Activities", ts: result.dataFreshness?.categories?.activities },
            { label: "Seasonal rules", ts: result.dataFreshness?.categories?.pricingRules },
            { label: "Accommodation", ts: null as string | null, fixed: "NoLSAF verified" },
          ].map((row) => (
            <div key={row.label} className="rounded-lg bg-white px-3 py-2 ring-1 ring-slate-200/80">
              <p className="m-0 text-[12px] font-semibold text-slate-800">{row.label}</p>
              <p className="m-0 text-[11.5px] text-slate-500">{row.ts ? fmtDate(row.ts) : "fixed" in row && row.fixed ? row.fixed : "Not recorded"}</p>
            </div>
          ))}
        </div>
        <p className="m-0 mt-3 text-[12px] leading-relaxed text-slate-600">
          Sources: TANAPA official rates, Tanzania Immigration and operator market surveys, maintained by the NoLSAF Research Team. Final prices can change with availability, exchange rates and operator pricing.
        </p>
      </div>

      <section aria-label="Plan and save your trip" className="overflow-hidden rounded-md border border-solid border-[#d4e4df] bg-white">
        <div className="grid items-center gap-3 bg-[#063f3c] px-4 py-3 text-white lg:grid-cols-[minmax(0,1fr)_auto] lg:gap-6">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-xs font-semibold text-[#a7edd4]">
              <BedDouble size={16} aria-hidden />
              {route.length > 1 ? `Choose where to stay · ${route.length} stops` : "Your stay"}
            </div>
            <div role="group" aria-label="Stay destinations" className="mt-1 flex overflow-x-auto py-1 [scrollbar-color:#68ad9e_transparent] [scrollbar-width:thin]">
              {route.map((d, i) => {
                const selected = stayIndex === i;
                const checkIn = new Date(`${startDate}T00:00:00Z`);
                checkIn.setUTCDate(checkIn.getUTCDate() + route.slice(0, i).reduce((sum, leg) => sum + leg.days, 0));
                const date = startDate ? checkIn.toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" }) : "";
                return (
                  <button key={d.code} type="button" aria-pressed={selected} disabled={route.length === 1}
                    onClick={() => setStayIndex(i)}
                    className="group relative flex min-w-[128px] max-w-[212px] flex-1 cursor-pointer flex-col items-start gap-1 rounded border-0 bg-transparent p-0 text-left text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-emerald-200 disabled:max-w-none disabled:cursor-default disabled:opacity-100">
                    <span aria-hidden className="flex h-6 w-full items-center">
                      <span className={`w-2 border-0 border-t border-solid ${i ? "border-[#70b6a7]" : "border-transparent"}`} />
                      <span className={`grid h-5 w-5 shrink-0 place-items-center rounded-full text-[11px] font-bold motion-safe:transition-colors ${selected ? "bg-[#a3f5cf] text-[#053d37] ring-[3px] ring-[#a3f5cf]/15" : "border border-solid border-[#78b4a9] text-white group-hover:bg-white/15"}`}>
                        {selected ? <Check size={13} strokeWidth={3} /> : i + 1}
                      </span>
                      {i < route.length - 1 && <span className="flex-1 border-0 border-t border-dashed border-[#70b6a7]" />}
                    </span>
                    <span className={`px-2 text-[13px] font-semibold leading-snug ${selected ? "text-[#a3f5cf]" : "text-white"}`}>{nameOf(d.code)}</span>
                    <span className="px-2 pb-1 text-xs text-[#c7e1dd]">{date && `${date} · `}{d.days} {d.days === 1 ? "night" : "nights"}</span>
                  </button>
                );
              })}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 lg:max-w-[260px] lg:flex-col lg:items-stretch lg:border-0 lg:border-l lg:border-solid lg:border-white/20 lg:pl-5">
            <a href={staysHref} className="group inline-flex min-h-11 flex-auto items-center justify-center gap-2 rounded-md bg-[#a3f5cf] px-4 py-2 text-center text-[13px] font-bold text-[#053d37] transition-colors hover:bg-[#c4ffe2]">
              <span aria-live="polite">{stayQuery ? `Find stays in ${stayQuery}` : "Find verified stays"}</span>
              <ArrowRight size={16} className="shrink-0 motion-safe:transition-transform motion-safe:group-hover:translate-x-0.5" aria-hidden />
            </a>
            <Link href="/public/tour-packages" className="inline-flex min-h-10 flex-auto items-center justify-center gap-2 rounded-md border border-solid border-white/30 px-3 text-[13px] font-semibold text-white transition-colors hover:bg-white/10">
              <Ticket size={16} aria-hidden /> Compare tours
            </Link>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-1 border-0 border-t border-solid border-[#dfebe7] p-2 sm:flex sm:items-center">
          <ToolAction onClick={printEstimate} Icon={printing ? Loader2 : Download} busy={printing} label={printing ? "Preparing…" : "Print or save PDF"} />
          {reportUrl && <ToolAction onClick={copyLink} Icon={copied ? CheckCircle2 : Copy} label={copied ? "Link copied" : "Copy trip link"} />}
          <span className="hidden sm:block sm:flex-1" />
          <ToolAction onClick={onChangeStyle} Icon={SlidersHorizontal} label="Change style" />
          <ToolAction onClick={onRestart} Icon={RefreshCw} label="New estimate" />
        </div>
        {manualCopy && reportUrl && <label className="block px-4 pb-3 text-xs text-slate-600">
          Copy your estimate link
          <input readOnly value={reportUrl} onFocus={e => e.target.select()} className="mt-1 block w-full rounded border border-solid border-slate-200 p-2 text-sm" />
        </label>}
      </section>
    </div>
  );
}

function ToolAction({ onClick, Icon, label, busy = false }: {
  onClick: () => void;
  Icon: typeof Copy;
  label: string;
  busy?: boolean;
}) {
  return (
    <button type="button" onClick={onClick} disabled={busy}
      className="inline-flex min-h-10 cursor-pointer items-center justify-center gap-2 rounded border-0 bg-transparent px-1 text-[12.5px] font-semibold text-slate-700 transition-colors hover:bg-[#edf8f4] hover:text-[#02665e] disabled:cursor-wait sm:px-3">
      <Icon size={15} aria-hidden className={`shrink-0 text-[#02665e] ${busy ? "motion-safe:animate-spin" : ""}`} />
      <span aria-live="polite">{label}</span>
    </button>
  );
}

/** One category opened: the real rows behind its total. */
function CategoryDetail({ cat, result, nameOf }: { cat: CategoryKey; result: EstimateResult; nameOf: (code: string) => string }) {
  const b = result.breakdown as any;
  const range = b[cat]?.range as { min: number; max: number } | undefined;
  const Range = range ? (
    <p className="m-0 mt-2 text-[12px] text-slate-500">
      Likely range {fmtUSD(range.min)} to {fmtUSD(range.max)}
    </p>
  ) : null;
  const Note = ({ text }: { text?: string }) => (text ? <p className="m-0 mt-2 text-[12px] leading-relaxed text-slate-500">{text}</p> : null);

  if (cat === "visa") {
    const v = result.breakdown.visa;
    return (
      <div>
        <DetailGrid
          rows={[
            ["Per adult", fmtUSD(v.perAdult ?? 0)],
            ["Entry", cleanLabel(v.entries ?? "single")],
            ["Valid for", `${v.durationDays ?? 90} days`],
            ["Processing", cleanLabel(v.processingTime ?? "on arrival")],
          ]}
        />
        <Note text={v.note} />
      </div>
    );
  }

  if (cat === "parkFees") {
    const rows: any[] = Array.isArray(b.parkFees.detail) ? b.parkFees.detail : [];
    return (
      <div>
        {rows.length ? (
          <div className="space-y-2">
            {rows.map((p, i) => (
              <div key={i} className="rounded-md bg-white px-3 py-2.5 ring-1 ring-slate-200">
                <div className="flex items-baseline justify-between gap-3">
                  <span className="text-[13.5px] font-semibold text-slate-900">{p.parkName || nameOf(p.destination)}</span>
                  <span className="text-[13.5px] font-semibold tabular-nums">{fmtUSD(p.subtotal)}</span>
                </div>
                <p className="m-0 mt-1 text-[12px] text-slate-600">
                  {p.days} day{p.days === 1 ? "" : "s"} · {fmtUSD(p.adultFeePerDay)} per adult per day · {cleanLabel(p.rateCategory)} rate
                  {p.vehicleFee ? ` · vehicle ${fmtUSD(p.vehicleFee)}` : ""}
                  {p.guideFee ? ` · guide ${fmtUSD(p.guideFee)}` : ""}
                </p>
                {p.note ? <p className="m-0 mt-1 text-[11.5px] font-semibold text-amber-700">{p.note}</p> : null}
              </div>
            ))}
          </div>
        ) : (
          <p className="m-0 text-[12.5px] text-slate-500">No park entry on this route.</p>
        )}
        {Range}
        <Note text={b.parkFees.note} />
      </div>
    );
  }

  if (cat === "transport") {
    const legs: any[] = Array.isArray(b.transport.detail) ? b.transport.detail : [];
    return (
      <div>
        {legs.length ? (
          <ol className="m-0 list-none space-y-2 p-0">
            {legs.map((l, i) => (
              <li key={i} className={`rounded-md px-3 py-2.5 ring-1 ${l.status === "no-data" ? "bg-amber-50 ring-amber-200" : "bg-white ring-slate-200/80"}`}>
                <div className="flex items-baseline justify-between gap-3">
                  <span className="text-[13.5px] font-semibold text-slate-900">
                    {nameOf(l.from)} <span className="text-slate-400">to</span> {nameOf(l.to)}
                  </span>
                  <span className="text-[13.5px] font-semibold tabular-nums">{l.legCostAvg != null ? fmtUSD(l.legCostAvg) : "Not priced"}</span>
                </div>
                <p className="m-0 mt-1 text-[12px] text-slate-600">
                  {l.status === "no-data"
                    ? l.note
                    : [
                        l.type ? cleanLabel(l.type) : null,
                        l.provider || null,
                        l.durationHours ? `about ${l.durationHours} h` : null,
                        l.unitCostAvg != null ? `${fmtUSD(l.unitCostAvg)} ${l.priceUnit === "per-vehicle" ? "per vehicle" : "per person"}` : null,
                        l.bookingLeadDays ? `book ${l.bookingLeadDays} days ahead` : null,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                </p>
                {l.status !== "no-data" && l.note ? <p className="m-0 mt-1 text-[11.5px] text-slate-500">{l.note}</p> : null}
              </li>
            ))}
          </ol>
        ) : (
          <p className="m-0 text-[12.5px] text-slate-500">No transport legs priced.</p>
        )}
        {Range}
      </div>
    );
  }

  if (cat === "activities") {
    const acts: any[] = Array.isArray(b.activities.detail) ? b.activities.detail : [];
    return (
      <div>
        {acts.length ? (
          <div className="space-y-2">
            {acts.map((a, i) => (
              <div key={i} className="rounded-md bg-white px-3 py-2.5 ring-1 ring-slate-200">
                <div className="flex items-baseline justify-between gap-3">
                  <span className="text-[13.5px] font-semibold text-slate-900">{a.activityName}</span>
                  <span className="text-[13.5px] font-semibold tabular-nums">{fmtUSD(a.totalCostAvg)}</span>
                </div>
                <p className="m-0 mt-1 text-[12px] text-slate-600">
                  {fmtUSD(a.unitCostAvg)} {a.priceUnit === "per-vehicle" ? "per vehicle" : a.priceUnit === "per-group" ? "per group" : "per adult"}
                  {a.category ? ` · ${cleanLabel(a.category)}` : ""}
                </p>
                {a.includes ? (
                  <p className="m-0 mt-1 text-[11.5px] text-slate-500">
                    <span className="font-semibold text-slate-600">Includes:</span> {Array.isArray(a.includes) ? a.includes.join(", ") : String(a.includes)}
                  </p>
                ) : null}
                {a.requirements ? (
                  <p className="m-0 mt-0.5 text-[11.5px] text-slate-500">
                    <span className="font-semibold text-slate-600">Needs:</span> {Array.isArray(a.requirements) ? a.requirements.join(", ") : String(a.requirements)}
                  </p>
                ) : null}
              </div>
            ))}
          </div>
        ) : (
          <p className="m-0 text-[12.5px] text-slate-500">No activities added. Go back to add some for a fuller estimate.</p>
        )}
        {Range}
      </div>
    );
  }

  if (cat === "accommodation") {
    const stays: any[] = Array.isArray(b.accommodation.detail) ? b.accommodation.detail : [];
    return (
      <div>
        {stays.length ? (
          <div className="space-y-2">
            {stays.map((s, i) => (
              <div key={i} className="flex items-baseline justify-between gap-3 rounded-md bg-white p-3 ring-1 ring-slate-200/80">
                <span className="min-w-0">
                  <span className="block text-[13.5px] font-semibold text-slate-900">{nameOf(s.destination)}</span>
                  <span className="block text-[12px] text-slate-600">
                    {s.nights} night{s.nights === 1 ? "" : "s"} · {fmtUSD(s.perNightPerAdultAvg)} per adult per night · {cleanLabel(s.tier)}
                  </span>
                </span>
                <span className="text-[13.5px] font-semibold tabular-nums">{fmtUSD(s.subtotalAvg)}</span>
              </div>
            ))}
          </div>
        ) : null}
        {Range}
        <Note text={b.accommodation.note} />
      </div>
    );
  }

  if (cat === "tips") {
    const d = (b.tips.detail || {}) as Record<string, number | undefined>;
    const rows: Array<[string, string]> = [];
    if (d.safariGuidesDrivers) rows.push(["Safari guides and drivers", fmtUSD(d.safariGuidesDrivers)]);
    if (d.accommodationStaff) rows.push(["Lodge and hotel staff", fmtUSD(d.accommodationStaff)]);
    if (d.activityGuides) rows.push(["Activity guides", fmtUSD(d.activityGuides)]);
    return (
      <div>
        {rows.length ? <DetailGrid rows={rows} /> : null}
        {Range}
        <Note text={b.tips.note} />
      </div>
    );
  }

  if (cat === "travelInsurance") {
    return (
      <div>
        <DetailGrid rows={[["Share of trip cost", `${b.travelInsurance.percent ?? 6}%`]]} />
        {Range}
        <Note text={b.travelInsurance.note} />
      </div>
    );
  }

  return (
    <div>
      <DetailGrid rows={[["Planning fee", `${b.serviceCharge.percent ?? 5}% of the trip cost`]]} />
      {Range}
      <Note text={b.serviceCharge.note} />
    </div>
  );
}

function DetailGrid({ rows }: { rows: Array<[string, string]> }) {
  return (
    <dl className="m-0 grid grid-cols-2 gap-2 sm:grid-cols-4">
      {rows.map(([k, v]) => (
        <div key={k} className="rounded-md bg-white px-3 py-2 ring-1 ring-slate-200/80">
          <dt className="text-[11px] font-semibold text-slate-500">{k}</dt>
          <dd className="m-0 mt-0.5 text-[13.5px] font-bold text-slate-900">{v}</dd>
        </div>
      ))}
    </dl>
  );
}
