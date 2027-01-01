"use client";

import { useState, useEffect, useCallback } from "react";
import type { ReactNode } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import DatePickerField from "@/components/DatePickerField";
import TicketLoader, { ticketArrive } from "@/components/booking/TicketLoader";
import AccountStep from "@/components/booking/AccountStep";
import { noteAct } from "@/lib/visitSteps";
import { fetchAccountSession } from "@/lib/accountSession";
import { bookingKey, keepBookingDetails, readBookingDetails, tourReturnPath } from "@/lib/bookingDetails";
import { readAgencyRef } from "@/lib/agencyRef";
import { readSalesPortfolioToken } from "@/lib/salesPortfolioToken";
import { TANZANIA_LOCATIONS } from "@/lib/tanzania-locations";
import {
  ChevronLeft,
  ChevronDown,
  ShieldCheck,
  Plane,
  BadgeCheck,
  CheckCircle2,
  Tag,
  Loader2,
  Lock,
  Minus,
  Plus,
} from "lucide-react";

// ── Helpers ───────────────────────────────────────────────────────────────────
function normalizeTzPhone(raw: string): string | null {
  let n = raw.replace(/[\s\-()]/g, "");
  const hasPlus = n.startsWith("+");
  n = (hasPlus ? "+" : "") + n.replace(/\+/g, "");
  if (n.startsWith("+255")) { /* ok */ }
  else if (n.startsWith("255") && n.length === 12) n = `+${n}`;
  else if (n.startsWith("0") && n.length === 10) n = `+255${n.slice(1)}`;
  else return null;
  if (!/^(\+255)(6|7|2)\d{8}$/.test(n)) return null;
  return n;
}

/** Nationality suggestions (same list as the stay booking): Tanzania and the region first, then common visitor origins. */
const NATIONALITIES = [
  "Tanzanian", "Kenyan", "Ugandan", "Rwandan", "Burundian", "Congolese", "Zambian", "Malawian", "Mozambican",
  "South Sudanese", "Somali", "Ethiopian", "Comorian", "South African", "Zimbabwean", "Botswanan", "Namibian",
  "Nigerian", "Ghanaian", "Egyptian", "Moroccan", "Algerian", "Tunisian", "Sudanese", "Senegalese", "Cameroonian",
  "Ivorian", "Malagasy", "Mauritian", "Angolan",
  "British", "American", "Canadian", "German", "French", "Italian", "Spanish", "Dutch", "Belgian", "Swiss",
  "Swedish", "Norwegian", "Danish", "Finnish", "Irish", "Polish", "Portuguese", "Russian", "Ukrainian", "Czech",
  "Austrian", "Chinese", "Indian", "Pakistani", "Japanese", "Korean", "Emirati", "Saudi", "Omani", "Qatari",
  "Israeli", "Turkish", "Iranian", "Australian", "New Zealander", "Brazilian", "Mexican", "Argentine",
];

/** Drop digits and collapse spaces; letters and punctuation stay as typed. */
function cleanNationality(value: string): string {
  return String(value ?? "").replace(/\d+/g, "").replace(/\s+/g, " ");
}

function isValidEmail(v: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);
}

function fmt(n: number, currency = "TZS"): string {
  return `${currency} ${Number(n).toLocaleString("en-US")}`;
}

// ── Types ─────────────────────────────────────────────────────────────────────
type Package = {
  id: string;
  name?: string;
  title?: string;
  description?: string;
  destination?: string;
  category?: string;
  duration?: string | number;
  pricePerPerson?: number;
  price?: number;
  currency?: string;
  minPax?: number;
  maxPax?: number;
  images?: string[];
};

type OperatorProfile = {
  companyName?: string;
  contactPhone?: string;
  contactEmail?: string;
  tagline?: string;
  logoUrl?: string;
  packageItems?: Package[];
  commissionPercent?: string | number;
};

type AgentData = {
  id: number;
  publicKey: string;
  profile: OperatorProfile;
};

// ── Component ─────────────────────────────────────────────────────────────────
const TANZANIA_INTERNATIONAL_AIRPORTS = TANZANIA_LOCATIONS.filter(
  (location) => location.category === "airport" && /international airport/i.test(location.label)
);

export default function TourConfirmPage() {
  const router = useRouter();
  const searchParams = useSearchParams();

  const agentKey = String(searchParams?.get("agentKey") || "").trim().toLowerCase();
  const packageId = searchParams?.get("packageId") || "";
  const travelersParam = searchParams?.get("travelers") || "";

  const [agent, setAgent] = useState<AgentData | null>(null);
  const [pkg, setPkg] = useState<Package | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [systemCommission, setSystemCommission] = useState(15);

  // Form state
  const [travelers, setTravelers] = useState(1);
  const [startDate, setStartDate] = useState("");
  const [guestName, setGuestName] = useState("");
  const [guestPhone, setGuestPhone] = useState("");
  const [guestEmail, setGuestEmail] = useState("");
  const [nationality, setNationality] = useState("");
  const [nationalityOpen, setNationalityOpen] = useState(false);
  const [nationalityCursor, setNationalityCursor] = useState(0);
  const [departureAirportId, setDepartureAirportId] = useState("");
  const [cancellationPolicyAccepted, setCancellationPolicyAccepted] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [prefilledFromAccount, setPrefilledFromAccount] = useState(false);
  /** Set when the guest came back from signing in: everything they typed is on the page again. */
  const [detailsKept, setDetailsKept] = useState(false);
  /** Where signing in must lead back to; while set, the account step is open. */
  const [accountNext, setAccountNext] = useState<string | null>(null);
  const tourKey = bookingKey({ get: (name) => ({ agentKey, packageId })[name] || null });

  // What was typed before signing in comes first; the account only fills what is still empty.
  useEffect(() => {
    const guest = tourKey ? readBookingDetails(tourKey)?.guest : undefined;
    if (!guest) return;
    setGuestName((v) => v || guest.name);
    setGuestPhone((v) => v || guest.phone);
    setGuestEmail((v) => v || guest.email);
    setNationality((v) => v || guest.nationality);
    if (guest.tour && guest.tour.date.slice(0, 10) >= new Date().toISOString().slice(0, 10)) setStartDate((v) => v || guest.tour!.date);
    setDepartureAirportId((v) => v || (guest.tour?.airport ?? ""));
    setDetailsKept(true);
  }, [tourKey]);

  // Signed-in guests: prefill name, phone, email and nationality, as the stay
  // booking does. Only empty fields are filled, so nothing typed is overwritten.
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
        if (name) setGuestName((v) => v || name);
        if (phone) setGuestPhone((v) => v || normalizeTzPhone(phone) || phone);
        if (email) setGuestEmail((v) => v || email);
        if (nat) setNationality((v) => v || cleanNationality(nat));
        if (name || phone || email) setPrefilledFromAccount(true);
      } catch {
        /* offline or signed out: the guest fills the form by hand */
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  // ── Load agent/package ────────────────────────────────────────────────────
  const loadAgent = useCallback(async () => {
    if (!/^[a-z0-9]{20,40}$/.test(agentKey) || !packageId) {
      setLoadError("Missing booking information. Please go back and select a package.");
      setLoading(false);
      return;
    }
    try {
      const res = await fetch(`/api/public/agents/${encodeURIComponent(agentKey)}`, { credentials: "include" });
      if (!res.ok) throw new Error("Operator not found");
      const data = await res.json();
      setAgent(data);
      const found = (data.profile?.packageItems as Package[] | undefined)?.find(
        (p, idx) => String(p.id ?? idx) === packageId
      );
      if (!found) throw new Error("Package not found");
      setPkg(found);
      // Default traveler count to minPax, or the count picked on the operator
      // profile, kept inside the package's group limits
      const minPax = Math.max(1, Number(found.minPax) || 1);
      const maxPax = Math.max(minPax, Number(found.maxPax) || Number.MAX_SAFE_INTEGER);
      const picked = Math.floor(Number(travelersParam));
      setTravelers(Number.isFinite(picked) && picked > 0 ? Math.min(maxPax, Math.max(minPax, picked)) : minPax);
    } catch (err: any) {
      setLoadError(err?.message || "Failed to load package information.");
    } finally {
      setLoading(false);
    }
  }, [agentKey, packageId, travelersParam]);

  useEffect(() => { void loadAgent(); }, [loadAgent]);

  useEffect(() => {
    let cancelled = false;

    async function loadSystemCommission() {
      try {
        const res = await fetch("/api/public/support/system-settings", { cache: "no-store" });
        if (!res.ok) return;
        const data = await res.json();
        const loaded = Number(data?.agentCommissionPercent ?? data?.commissionPercent ?? 15);
        if (!cancelled && Number.isFinite(loaded)) {
          setSystemCommission(Math.max(0, loaded));
        }
      } catch {
        // Keep default fallback.
      }
    }

    void loadSystemCommission();
    return () => {
      cancelled = true;
    };
  }, []);

  // ── Submit ────────────────────────────────────────────────────────────────
  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);

    if (!guestName.trim()) { setFormError("Please enter your full name."); return; }
    if (!startDate) { setFormError("Please select your preferred travel date."); return; }
    if (!guestPhone.trim()) { setFormError("Please enter your phone number."); return; }
    const phoneForApi = normalizeTzPhone(guestPhone);
    if (!phoneForApi) {
      setFormError("Please enter a valid phone number. Example: +255 7XX XXX XXX or 07XX XXX XXX.");
      return;
    }
    if (!guestEmail.trim()) { setFormError("Please enter your email address."); return; }
    if (!isValidEmail(guestEmail.trim())) {
      setFormError("Please enter a valid email address.");
      return;
    }
    if (!nationality.trim()) { setFormError("Please enter your nationality."); return; }
    if (!cancellationPolicyAccepted) { setFormError("Please review and accept the Tour Package Cancellation and Refund Policy."); return; }
    const minPax = Math.max(1, Number(pkg?.minPax) || 1);
    const maxPax = Math.max(minPax, Number(pkg?.maxPax) || minPax);
    if (travelers < minPax || travelers > maxPax) {
      setFormError(`Traveler count must be between ${minPax} and ${maxPax}.`);
      return;
    }

    setSubmitting(true);
    // The voucher and the plan live in the traveller's account, so it is asked for before a booking exists:
    // a tour booked without one would belong to nobody.
    const session = await fetchAccountSession({ cache: "no-store" }).catch(() => null);
    const signedOut = session?.status === 401;
    keepBookingDetails(tourKey, { name: guestName.trim(), phone: phoneForApi, email: guestEmail.trim(), nationality: nationality.trim(), sex: "", ride: null, tour: { date: startDate, airport: departureAirportId } }, signedOut);
    if (signedOut) {
      setAccountNext(tourReturnPath(window.location.search, travelers));
      setSubmitting(false);
      return;
    }

    const departureAirport = TANZANIA_INTERNATIONAL_AIRPORTS.find((airport) => airport.id === departureAirportId);
    try {
      const res = await fetch("/api/public/tour-bookings", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          operatorAgentId: agent?.id,
          packageId,
          travelerCount: travelers,
          startDate: startDate ? new Date(startDate).toISOString() : null,
          guestName: guestName.trim(),
          guestPhone: phoneForApi,
          guestEmail: guestEmail.trim(),
          nationality: nationality.trim(),
          notes: "",
          cancellationPolicyAccepted: true,
          metadata: {
            departureAirport: departureAirport
              ? {
                  id: departureAirport.id,
                  label: departureAirport.label,
                  shortLabel: departureAirport.shortLabel,
                  city: departureAirport.city,
                  iataCode: departureAirport.iataCode ?? null,
                  lat: departureAirport.lat,
                  lng: departureAirport.lng,
                }
              : null,
          },
          agencyRef: readAgencyRef(),
          salesPortfolioToken: readSalesPortfolioToken(),
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        const msg = data?.error || data?.message || "Failed to create booking";
        throw new Error(msg);
      }

      const tourBookingId = data.booking?.id;
      const accessToken = data.accessToken;
      if (!tourBookingId || !accessToken) throw new Error("Booking created but missing payment info.");

      router.push(
        `/public/booking/tour-payment?tourBookingId=${tourBookingId}&accessToken=${encodeURIComponent(accessToken)}`
      );
    } catch (err: any) {
      setFormError(err?.message || "Booking failed. Please try again.");
      noteAct("TROUBLE", "NOT_BOOKED");
      setSubmitting(false);
    }
  }

  // ── Price calculation ─────────────────────────────────────────────────────
  const baseUnitPrice = Number(pkg?.pricePerPerson || pkg?.price || 0);
  const profileCommission = Number(agent?.profile?.commissionPercent);
  const effectiveCommissionPercent = Number.isFinite(profileCommission)
    ? Math.max(0, profileCommission)
    : Math.max(0, systemCommission);
  const unitPrice = baseUnitPrice > 0
    ? Math.round(baseUnitPrice * (1 + effectiveCommissionPercent / 100) * 100) / 100
    : 0;
  const currency = pkg?.currency || "TZS";
  const total = unitPrice * travelers;
  const minPax = Math.max(1, Number(pkg?.minPax) || 1);
  const maxPax = Math.max(minPax, Number(pkg?.maxPax) || minPax);
  const pkgName = pkg?.name || pkg?.title || "Tour Package";

  // ── Render ────────────────────────────────────────────────────────────────
  if (loading) {
    const people = /^[1-9]\d{0,2}$/.test(travelersParam) ? Number(travelersParam) : 0;
    return <TicketLoader kind="tour" main={people ? `${people} ${people === 1 ? "traveller" : "travellers"}` : undefined} />;
  }

  if (loadError) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-[#f5faf9] px-4">
        <div className="bg-white rounded-lg border border-solid border-red-200 p-6 max-w-sm w-full text-center shadow-sm">
          <p className="text-sm text-red-600 mb-4">{loadError}</p>
          <button type="button" onClick={() => router.back()} className="cursor-pointer border-0 bg-transparent text-[#02665e] text-sm font-semibold underline">
            Go back
          </button>
        </div>
      </div>
    );
  }

  const inputCls =
    "block h-11 w-full max-w-full min-w-0 box-border rounded-lg border border-solid border-slate-300 bg-white px-3.5 text-[14px] text-slate-900 placeholder:text-slate-400 transition-colors hover:border-slate-400 focus:border-[#02665e] focus:outline-none focus:ring-4 focus:ring-[#02665e]/10";
  const labelCls = "mb-1.5 block text-[12.5px] font-medium text-slate-700";
  const durationLabel = pkg?.duration ? `${pkg.duration}${typeof pkg.duration === "number" || /^\d+$/.test(String(pkg.duration)) ? " days" : ""}` : "";
  const dateLabel = startDate
    ? new Date(startDate + "T00:00:00").toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric" })
    : "";
  const peopleLabel = `${travelers} ${travelers === 1 ? "traveller" : "travellers"}`;

  const sectionHead = (n: number, title: string, hint: string, extra?: ReactNode) => (
    <div className="flex items-start gap-3 px-5 pt-5 sm:px-6">
      <span className="inline-flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full bg-[#02665e] text-[12px] font-bold text-white">{n}</span>
      <div className="min-w-0 flex-1 leading-tight">
        <h3 className="m-0 text-[15px] font-semibold text-slate-900">{title}</h3>
        <p className="m-0 mt-1 text-[12.5px] text-slate-500">{hint}</p>
      </div>
      {extra}
    </div>
  );

  const trustItems = [
    { Icon: ShieldCheck, title: "Secure booking", desc: "Your details are encrypted" },
    { Icon: BadgeCheck, title: "Verified operator", desc: "Vetted by NoLSAF" },
    { Icon: Lock, title: "Payment protected", desc: "Secure mobile money payment" },
  ];

  // The trip as a ticket: the tour and its details on top, a tear line, then the price like a receipt.
  const tinyLabel = "m-0 text-[10.5px] font-semibold uppercase tracking-[0.08em] text-slate-400";
  const summaryCard = (
    <div className="relative rounded-2xl bg-white shadow-[0_1px_2px_rgba(15,23,42,0.06),0_18px_40px_-24px_rgba(15,23,42,0.35)]">
      {/* Ticket stub: the tour */}
      <div className="px-5 pb-5 pt-5">
        <div className="flex items-start gap-3">
          <span className="inline-flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-xl bg-[#02665e] text-white">
            <Tag className="h-5 w-5" aria-hidden />
          </span>
          <div className="min-w-0 flex-1">
            <h2 className="m-0 text-[17px] font-bold leading-snug tracking-tight text-slate-900">{pkgName}</h2>
            <p className="m-0 mt-1 text-[12.5px] text-slate-500">
              {[pkg?.destination, durationLabel, pkg?.category].filter(Boolean).join(" · ")}
            </p>
          </div>
        </div>
        {agent?.profile?.companyName ? (
          <p className="m-0 mt-3 inline-flex items-center gap-1.5 rounded-full bg-[#02665e]/[0.07] px-2.5 py-1 text-[11.5px] text-[#024d47]">
            <BadgeCheck className="h-3.5 w-3.5 text-[#02665e]" aria-hidden />
            By <span className="font-semibold">{agent.profile.companyName}</span>
          </p>
        ) : null}

        <div className="mt-4 grid grid-cols-2 gap-3 rounded-xl bg-slate-50 px-3.5 py-3">
          <div className="min-w-0">
            <p className={tinyLabel}>Travel date</p>
            {dateLabel ? (
              <p className="m-0 mt-1 truncate text-[13.5px] font-semibold text-slate-900">{dateLabel}</p>
            ) : (
              <p className="m-0 mt-1 text-[13.5px] font-semibold text-amber-700">Choose a date</p>
            )}
          </div>
          <div className="min-w-0 border-0 border-l border-solid border-slate-200 pl-3">
            <p className={tinyLabel}>Travellers</p>
            <p className="m-0 mt-1 text-[13.5px] font-semibold text-slate-900">{peopleLabel}</p>
          </div>
        </div>
      </div>

      {/* Tear line with notches cut into both edges */}
      <div className="relative h-0" aria-hidden>
        <span className="absolute -left-2.5 top-1/2 h-5 w-5 -translate-y-1/2 rounded-full bg-[#f6f8f7] shadow-[inset_-2px_0_3px_-2px_rgba(15,23,42,0.18)]" />
        <span className="absolute inset-x-4 top-0 border-0 border-t-2 border-dashed border-slate-200" />
        <span className="absolute -right-2.5 top-1/2 h-5 w-5 -translate-y-1/2 rounded-full bg-[#f6f8f7] shadow-[inset_2px_0_3px_-2px_rgba(15,23,42,0.18)]" />
      </div>

      {/* Receipt: the price */}
      <div className="px-5 pb-5 pt-5">
        {unitPrice > 0 ? (
          <>
            <div className="flex items-center justify-between gap-3 text-[13px] text-slate-600">
              <span>{fmt(unitPrice, currency)} × {peopleLabel}</span>
              <span className="tabular-nums">{fmt(total, currency)}</span>
            </div>
            <div className="mt-4 flex items-end justify-between gap-3">
              <div>
                <p className={tinyLabel}>Total</p>
                <p className="m-0 mt-1 text-[11.5px] text-slate-500">Paid on the next step</p>
              </div>
              <span className="text-[26px] font-bold leading-none tracking-tight tabular-nums text-[#02665e]">{fmt(total, currency)}</span>
            </div>
          </>
        ) : (
          <p className="m-0 text-[13px] text-slate-500">The operator confirms the price for your group.</p>
        )}
      </div>

      {/* Footer: what protects this booking */}
      <div className="hidden items-center justify-between gap-2 rounded-b-2xl border-0 border-t border-solid border-slate-100 bg-slate-50/80 px-5 py-3 lg:flex">
        {trustItems.map(({ Icon, title, desc }) => (
          <span key={title} title={desc} className="inline-flex items-center gap-1.5 text-[11.5px] font-medium text-slate-600">
            <Icon className="h-3.5 w-3.5 text-[#02665e]" aria-hidden />
            {title}
          </span>
        ))}
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-[#f6f8f7]">

      {/* ── Top bar: back, title, and where you are in the two steps ── */}
      <div className="sticky top-0 z-30 border-0 border-b border-solid border-slate-200/80 bg-white/95 backdrop-blur-sm">
        <div className="mx-auto flex h-16 max-w-6xl items-center gap-3 px-4 sm:px-6">
          <button
            type="button"
            aria-label="Back"
            onClick={() => router.back()}
            className="-ml-2 inline-flex h-10 w-10 cursor-pointer items-center justify-center rounded-full border-0 bg-transparent transition-colors hover:bg-slate-100 active:bg-slate-200"
          >
            <ChevronLeft className="h-5 w-5 text-slate-700" />
          </button>
          <div className="min-w-0 flex-1 leading-tight">
            <p className="m-0 truncate text-[15px] font-semibold text-slate-900">Confirm your booking</p>
            <p className="m-0 mt-0.5 truncate text-[12px] text-slate-500">{agent?.profile?.companyName || "Tour operator"}</p>
          </div>
          <ol className="m-0 flex flex-shrink-0 list-none items-center gap-2 p-0" aria-label="Booking steps">
            <li className="inline-flex items-center gap-1.5 text-[12.5px] font-semibold text-[#02665e]" aria-current="step">
              <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-[#02665e] text-[11px] text-white">1</span>
              <span className="hidden sm:inline">Details</span>
            </li>
            <li aria-hidden className="h-px w-6 bg-slate-300 sm:w-10" />
            <li className="inline-flex items-center gap-1.5 text-[12.5px] font-medium text-slate-400">
              <span className="box-border inline-flex h-6 w-6 items-center justify-center rounded-full border-[1.5px] border-solid border-slate-300 text-[11px]">2</span>
              <span className="hidden sm:inline">Payment</span>
            </li>
          </ol>
        </div>
      </div>

      <div className={`mx-auto max-w-6xl px-4 py-6 sm:px-6 lg:py-8 ${ticketArrive}`}>
        <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_380px] lg:items-start lg:gap-8 xl:gap-10">

          {/* ─── LEFT: Form ─── */}
          <div className="space-y-4">
            <div className="lg:hidden">{summaryCard}</div>

            <form onSubmit={handleSubmit} className="space-y-4">

              {/* ── 1: Trip ── */}
              <section className="rounded-2xl border border-solid border-slate-200 bg-white pb-5">
                {sectionHead(1, "Your trip", "How many are travelling, and when you would like to start.")}
                <div className="mt-4 px-5 sm:px-6">
                  <div className="flex items-center justify-between gap-3 rounded-xl bg-slate-50 px-4 py-3">
                    <div className="min-w-0 leading-tight">
                      <p className="m-0 text-[14px] font-semibold text-slate-900">Travellers</p>
                      <p className="m-0 mt-1 text-[12px] text-slate-500">
                        {minPax === maxPax ? `Fixed group of ${minPax}` : `This tour takes ${minPax} to ${maxPax}`}
                      </p>
                    </div>
                    {/* Preflight is off, so these buttons need their own background and border */}
                    <div className="inline-flex items-center gap-2">
                      <button
                        type="button"
                        aria-label="Fewer travellers"
                        onClick={() => setTravelers((v) => Math.max(minPax, v - 1))}
                        disabled={travelers <= minPax}
                        className="inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-full border border-solid border-slate-300 bg-white text-slate-700 transition-colors hover:border-[#02665e] hover:text-[#02665e] disabled:cursor-not-allowed disabled:border-slate-200 disabled:text-slate-300 disabled:hover:border-slate-200"
                      >
                        <Minus className="h-4 w-4" />
                      </button>
                      <span className="w-8 text-center text-[18px] font-bold tabular-nums text-slate-900" aria-live="polite">{travelers}</span>
                      <button
                        type="button"
                        aria-label="More travellers"
                        onClick={() => setTravelers((v) => Math.min(maxPax, v + 1))}
                        disabled={travelers >= maxPax}
                        className="inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-full border border-solid border-slate-300 bg-white text-slate-700 transition-colors hover:border-[#02665e] hover:text-[#02665e] disabled:cursor-not-allowed disabled:border-slate-200 disabled:text-slate-300 disabled:hover:border-slate-200"
                      >
                        <Plus className="h-4 w-4" />
                      </button>
                    </div>
                  </div>

                  <div className="mt-4">
                    <p className={labelCls}>
                      Travel date <span className="text-rose-500">*</span>
                    </p>
                    <DatePickerField
                      label="Select travel date"
                      value={startDate}
                      onChangeAction={(iso) => setStartDate(iso)}
                      min={new Date().toISOString().slice(0, 10)}
                      widthClassName="w-full"
                      allowPast={false}
                      squared
                      strongBorder
                    />
                  </div>
                </div>
              </section>

              {/* ── 2: Lead traveller ── (no overflow-hidden: the nationality list drops below the card) */}
              <section className="relative z-10 rounded-2xl border border-solid border-slate-200 bg-white pb-5">
                {sectionHead(
                  2,
                  "Lead traveller",
                  "We send the booking and trip updates to these details.",
                  detailsKept || prefilledFromAccount ? (
                    <span className="inline-flex flex-shrink-0 items-center gap-1 rounded-full bg-[#02665e]/[0.08] px-2.5 py-1 text-[11px] font-semibold text-[#02665e]">
                      <BadgeCheck className="h-3 w-3" aria-hidden />
                      {detailsKept ? "Your details are kept" : "From your account"}
                    </span>
                  ) : null,
                )}

                <div className="mt-4 grid grid-cols-1 gap-x-4 gap-y-4 px-5 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] sm:px-6">
                  <div className="min-w-0">
                    <label htmlFor="tour-name" className={labelCls}>Full name <span className="text-rose-500">*</span></label>
                    <input id="tour-name" type="text" value={guestName} onChange={(e) => setGuestName(e.target.value)} placeholder="As on your passport or ID" autoComplete="name" className={inputCls} />
                  </div>

                  <div className="min-w-0">
                    <label htmlFor="tour-phone" className={labelCls}>Phone number <span className="text-rose-500">*</span></label>
                    <input id="tour-phone" type="tel" value={guestPhone} onChange={(e) => setGuestPhone(e.target.value)} placeholder="07XX XXX XXX or +255 7XX XXX XXX" autoComplete="tel" className={inputCls} />
                    <p className="m-0 mt-1.5 text-[11.5px] leading-4 text-slate-500">Use the number you will pay with by mobile money.</p>
                  </div>

                  <div className="min-w-0">
                    <label htmlFor="tour-email" className={labelCls}>Email <span className="text-rose-500">*</span></label>
                    <input id="tour-email" type="email" value={guestEmail} onChange={(e) => setGuestEmail(e.target.value)} placeholder="you@example.com" autoComplete="email" required className={inputCls} />
                  </div>

                  {/* Nationality: type to search a known list, same as the stay booking; anything else is kept as typed ("Other") */}
                  {(() => {
                    const q = nationality.trim().toLowerCase();
                    const known = NATIONALITIES.some((n) => n.toLowerCase() === q);
                    const matches = (q
                      ? NATIONALITIES.filter((n) => n.toLowerCase().startsWith(q)).concat(
                          NATIONALITIES.filter((n) => !n.toLowerCase().startsWith(q) && n.toLowerCase().includes(q))
                        )
                      : NATIONALITIES.slice(0, 8)
                    ).slice(0, 7);
                    const showOther = q.length >= 2 && !known;
                    const options = [...matches, ...(showOther ? ["__other__"] : [])];
                    const pick = (value: string) => {
                      setNationality(cleanNationality(value));
                      setNationalityOpen(false);
                    };
                    return (
                      <div className="relative min-w-0">
                        <label htmlFor="tour-nationality" className={labelCls}>Nationality <span className="text-rose-500">*</span></label>
                        <span className="relative block">
                          <input
                            id="tour-nationality"
                            type="text"
                            role="combobox"
                            aria-expanded={nationalityOpen}
                            aria-controls="tour-nationality-options"
                            aria-autocomplete="list"
                            value={nationality}
                            autoComplete="off"
                            onFocus={() => {
                              setNationalityOpen(true);
                              setNationalityCursor(0);
                            }}
                            onBlur={() => window.setTimeout(() => setNationalityOpen(false), 120)}
                            onChange={(e) => {
                              setFormError(null);
                              setNationality(cleanNationality(e.target.value));
                              setNationalityOpen(true);
                              setNationalityCursor(0);
                            }}
                            onKeyDown={(e) => {
                              if (!nationalityOpen || options.length === 0) return;
                              if (e.key === "ArrowDown") {
                                e.preventDefault();
                                setNationalityCursor((c) => Math.min(options.length - 1, c + 1));
                              } else if (e.key === "ArrowUp") {
                                e.preventDefault();
                                setNationalityCursor((c) => Math.max(0, c - 1));
                              } else if (e.key === "Enter") {
                                e.preventDefault();
                                const chosen = options[nationalityCursor];
                                pick(chosen === "__other__" ? nationality : chosen);
                              } else if (e.key === "Escape") {
                                setNationalityOpen(false);
                              }
                            }}
                            placeholder="Search, e.g. Tanzanian"
                            className={`${inputCls} pr-16 ${known ? "border-[#02665e]/50" : ""}`}
                          />
                          {known ? (
                            <CheckCircle2 className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#02665e]" aria-hidden />
                          ) : nationality ? (
                            <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 rounded bg-slate-100 px-1.5 py-0.5 text-[10.5px] font-semibold text-slate-500">Other</span>
                          ) : null}
                        </span>

                        {nationalityOpen && options.length > 0 && (
                          <ul
                            id="tour-nationality-options"
                            role="listbox"
                            className="absolute left-0 right-0 top-full z-30 m-0 mt-1 max-h-64 list-none overflow-y-auto rounded-lg border border-solid border-slate-200 bg-white p-1 shadow-[0_18px_40px_-16px_rgba(15,23,42,0.35)]"
                          >
                            {options.map((opt, i) => {
                              const active = i === nationalityCursor;
                              const isOther = opt === "__other__";
                              return (
                                <li
                                  key={opt}
                                  role="option"
                                  aria-selected={active}
                                  onMouseDown={(e) => {
                                    e.preventDefault();
                                    pick(isOther ? nationality : opt);
                                  }}
                                  onMouseEnter={() => setNationalityCursor(i)}
                                  className={`flex cursor-pointer items-center justify-between gap-2 rounded-md px-3 py-2 text-[14px] ${
                                    active ? "bg-[#02665e]/[0.07] text-[#02665e]" : "text-slate-700"
                                  } ${isOther ? "mt-1 border-0 border-t border-solid border-slate-100" : ""}`}
                                >
                                  {isOther ? (
                                    <span className="min-w-0 truncate">
                                      Use <span className="font-semibold">&ldquo;{nationality.trim()}&rdquo;</span>
                                      <span className="ml-1.5 text-[12px] text-slate-400">Other</span>
                                    </span>
                                  ) : (
                                    <span className="min-w-0 truncate">{opt}</span>
                                  )}
                                  {!isOther && opt.toLowerCase() === q && <CheckCircle2 className="h-4 w-4 flex-none text-[#02665e]" aria-hidden />}
                                </li>
                              );
                            })}
                          </ul>
                        )}
                      </div>
                    );
                  })()}
                </div>
              </section>

              {/* ── 3: Pickup ── */}
              <section className="rounded-2xl border border-solid border-slate-200 bg-white pb-5">
                {sectionHead(
                  3,
                  "Pickup airport",
                  "Helps the operator plan your pickup.",
                  <span className="flex-shrink-0 rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-semibold text-slate-500">Optional</span>,
                )}
                <div className="relative mt-4 px-5 sm:px-6">
                  <Plane className="pointer-events-none absolute left-[34px] top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400 sm:left-[38px]" aria-hidden />
                  <select
                    id="departure-airport"
                    aria-label="Pickup airport"
                    value={departureAirportId}
                    onChange={(e) => setDepartureAirportId(e.target.value)}
                    className={`${inputCls} appearance-none pl-10 pr-10`}
                    style={{ appearance: "none", WebkitAppearance: "none", MozAppearance: "none", backgroundImage: "none" }}
                  >
                    <option value="">Select an airport</option>
                    {TANZANIA_INTERNATIONAL_AIRPORTS.map((airport) => (
                      <option key={airport.id} value={airport.id}>
                        {airport.label}
                      </option>
                    ))}
                  </select>
                  <ChevronDown className="pointer-events-none absolute right-[34px] top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400 sm:right-[38px]" aria-hidden />
                </div>
              </section>

              {formError && (
                <div className="flex items-start gap-2.5 rounded-xl border border-solid border-rose-200 bg-rose-50 px-4 py-3 text-[13.5px] text-rose-800">
                  <span className="mt-px inline-flex h-5 w-5 flex-shrink-0 items-center justify-center rounded-full bg-rose-500 text-[11px] font-bold text-white">!</span>
                  {formError}
                </div>
              )}

              {/* ── Confirm: policy, total, button ── */}
              <section className="rounded-2xl border border-solid border-slate-200 bg-white p-5 sm:p-6">
                {/* Policy acceptance as a real switch: preflight is off, so the native checkbox rendered invisible */}
                <div className="flex items-start gap-3">
                  <button
                    type="button"
                    role="switch"
                    aria-checked={cancellationPolicyAccepted}
                    aria-labelledby="policy-switch-label"
                    onClick={() => {
                      setFormError(null);
                      setCancellationPolicyAccepted((v) => !v);
                    }}
                    className={`relative mt-0.5 inline-flex h-6 w-11 flex-shrink-0 cursor-pointer items-center rounded-full border-0 p-0 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#02665e]/40 focus-visible:ring-offset-2 ${
                      cancellationPolicyAccepted ? "bg-[#02665e]" : "bg-slate-300"
                    }`}
                  >
                    <span className={`absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform duration-200 ${cancellationPolicyAccepted ? "translate-x-5" : "translate-x-0"}`} />
                  </button>
                  <div className="min-w-0 flex-1">
                    <p id="policy-switch-label" className="m-0 text-[14px] font-semibold leading-snug text-slate-900">
                      I accept the cancellation and refund policy
                    </p>
                    <p className="m-0 mt-1 text-[12.5px] leading-5 text-slate-500">
                      24-hour cooling-off, a partial refund window, some parts non-refundable, and rules once the tour starts.{" "}
                      <Link href="/cancellation-policy" target="_blank" className="font-semibold text-[#02665e] no-underline hover:underline">
                        Read the policy
                      </Link>
                    </p>
                  </div>
                </div>

                {unitPrice > 0 ? (
                  <div className="mt-5 flex items-end justify-between gap-3 border-0 border-t border-solid border-slate-100 pt-4 lg:hidden">
                    <div className="leading-tight">
                      <p className="m-0 text-[12.5px] text-slate-500">{fmt(unitPrice, currency)} × {peopleLabel}</p>
                      <p className="m-0 mt-1 text-[14px] font-semibold text-slate-900">Total</p>
                    </div>
                    <span className="text-[22px] font-bold leading-none tracking-tight tabular-nums text-slate-900">{fmt(total, currency)}</span>
                  </div>
                ) : null}

                <button
                  type="submit"
                  disabled={submitting || !cancellationPolicyAccepted}
                  className={`mt-5 flex h-14 w-full cursor-pointer items-center justify-center gap-2 rounded-xl border-0 text-[15.5px] font-semibold transition-all duration-150 active:scale-[0.99] disabled:cursor-not-allowed disabled:active:scale-100 ${
                    submitting
                      ? "bg-slate-400 text-white"
                      : cancellationPolicyAccepted
                        ? "bg-[#02665e] text-white shadow-[0_14px_28px_-16px_rgba(2,102,94,0.9)] hover:bg-[#024d47]"
                        : "bg-slate-100 text-slate-400"
                  }`}
                >
                  {submitting ? (
                    <>
                      <Loader2 className="h-5 w-5 animate-spin" />
                      Creating your booking…
                    </>
                  ) : (
                    <>
                      <Lock className="h-[18px] w-[18px]" />
                      Continue to payment
                      {unitPrice > 0 ? <span className="font-normal opacity-80">· {fmt(total, currency)}</span> : null}
                    </>
                  )}
                </button>
                {!cancellationPolicyAccepted && !submitting ? (
                  <p className="m-0 mt-2 text-center text-[12px] text-slate-500">Accept the policy above to continue.</p>
                ) : null}

                <div className="mt-4 flex flex-wrap items-center justify-center gap-x-5 gap-y-2 lg:hidden">
                  {trustItems.map(({ Icon, title }) => (
                    <span key={title} className="inline-flex items-center gap-1.5 text-[12px] text-slate-500">
                      <Icon className="h-3.5 w-3.5 text-[#02665e]" aria-hidden />
                      {title}
                    </span>
                  ))}
                </div>
              </section>
            </form>
          </div>{/* end left column */}

          {/* ─── RIGHT: sticky trip card (desktop) ─── */}
          <div className="hidden lg:block">
            <div className="sticky top-24 space-y-4">
              {summaryCard}
            </div>
          </div>

        </div>{/* end grid */}
      </div>
      {accountNext ? <AccountStep next={accountNext} name={pkgName} onClose={() => setAccountNext(null)} /> : null}
    </div>
  );
}
