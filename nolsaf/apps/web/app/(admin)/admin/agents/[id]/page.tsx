"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import Image from "next/image";
import { useParams,
  useSearchParams } from "next/navigation";
import AdminRecordGate from "@/components/admin/AdminRecordGate";
import {
  ArrowLeft,
  Phone,
  Calendar,
  Building2,
  ShieldCheck,
  Bell,
  History,
  Clock,
  RefreshCw,
  Ban,
  CheckCircle2,
  Eye,
  Check,
  X,
  FileText,
  ChevronLeft,
  ChevronRight,
  ChevronsUpDown,
  ChevronUp,
  ChevronDown,
  ExternalLink,
  MapPin,
  Package,
  Handshake,
  ArrowRight,
  Lock,
  KeyRound,
  Printer,
} from "lucide-react";
import apiClient, { clearAuthToken } from "@/lib/apiClient";
import { useAdminHref } from "@/lib/adminRecordRefs";
import OperatorBehaviourPanel from "@/components/admin/OperatorBehaviourPanel";

const api = apiClient;

// Must mirror REQUIRED_DOCUMENTS in app/account/agent/documents/page.tsx (what the
// operator is asked to upload) and the list in admin/agents/page.tsx. The old list
// asked for a Vehicle Permit and NDA that no screen ever collects, so this record
// could never reach complete and never saw the National ID upload.
const REQUIRED_OPERATOR_DOC_TYPES = [
  "BRELA_CERTIFICATE",
  "TIN_NUMBER",
  "TOURISM_LICENSE",
  "BUSINESS_LICENCE",
  "NATIONAL_ID_OR_PASSPORT",
] as const;

// Same aliases the operator profile builder accepts (agent.assignments.ts).
const DOC_TYPE_ALIASES: Record<string, string> = {
  BUSINESS_REGISTRATION: "BRELA_CERTIFICATE",
  TIN_CERTIFICATE: "TIN_NUMBER",
  TOURISM_LICENCE: "TOURISM_LICENSE",
  BUSINESS_LICENSE: "BUSINESS_LICENCE",
  BUSINESS_LISENCE: "BUSINESS_LICENCE",
  NATIONAL_ID: "NATIONAL_ID_OR_PASSPORT",
  PASSPORT: "NATIONAL_ID_OR_PASSPORT",
};

const DOC_TYPE_LABELS: Record<string, string> = {
  BRELA_CERTIFICATE: "BRELA Certificate",
  TIN_NUMBER: "TIN Number",
  TOURISM_LICENSE: "Tourism License",
  BUSINESS_LICENCE: "Business Licence",
  NATIONAL_ID_OR_PASSPORT: "National ID / Passport",
};

const DOC_TYPE_HINTS: Record<string, string> = {
  BRELA_CERTIFICATE: "Business registration certificate",
  TIN_NUMBER: "Tax identification certificate",
  TOURISM_LICENSE: "Valid tourism operating licence, carries an expiry",
  BUSINESS_LICENCE: "Business licence, carries an expiry",
  NATIONAL_ID_OR_PASSPORT: "Representative's national ID or passport",
};

type DocState = "APPROVED" | "PENDING" | "REJECTED" | "MISSING";
const DOC_STATE: Record<DocState, { label: string; pill: string; bar: string; icon: string }> = {
  APPROVED: { label: "Approved", pill: "bg-emerald-50 text-emerald-700", bar: "bg-emerald-500", icon: "bg-emerald-600 text-white" },
  PENDING: { label: "Needs review", pill: "bg-amber-50 text-amber-700", bar: "bg-amber-400", icon: "bg-amber-50 text-amber-600" },
  REJECTED: { label: "Returned", pill: "bg-rose-50 text-rose-700", bar: "bg-rose-400", icon: "bg-rose-50 text-rose-600" },
  MISSING: { label: "Missing", pill: "bg-neutral-100 text-neutral-500", bar: "bg-neutral-200", icon: "bg-neutral-100 text-neutral-400" },
};

/** Days until a YYYY-MM-DD date; negative once it has passed. */
function daysUntil(dateOnly?: string | null) {
  const v = String(dateOnly || "").slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return null;
  const end = new Date(`${v}T23:59:59`).getTime();
  return Math.ceil((end - Date.now()) / 86_400_000);
}

// Operator data often arrives in capitals ("SALALAMASAKA TOUR COMPANY LIMITED").
// Title-case shouting values for display; short tokens like CBD or TIN stay as they are.
function niceCase(value: string | null | undefined) {
  const v = String(value ?? "").trim();
  if (!v || v === "-" || /[a-z]/.test(v)) return v;
  return v.split(/(\s+)/).map((w) => (w.trim().length <= 3 ? w : w.charAt(0) + w.slice(1).toLowerCase())).join("");
}

// "ARUSHA CBD, ARUSHA / ARUSHA CBD" -> "Arusha CBD, Arusha"
function uniquePlaces(...parts: Array<string | null | undefined>) {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of parts) {
    for (const piece of String(part ?? "").split(/[,/]/)) {
      const t = piece.trim();
      if (!t || t === "-" || seen.has(t.toLowerCase())) continue;
      seen.add(t.toLowerCase());
      out.push(niceCase(t));
    }
  }
  return out.join(", ");
}

function fmtLong(iso?: string | null) {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}

/** How far the operator got into their workspace (GET /api/admin/agents/:id accountSetup). */
type AccountAccess = {
  passwordSet: boolean;
  passwordSetAt: string | null;
  linkExpiresAt: string | null;
  linkActive: boolean;
  linkSentAt: string | null;
  linkResentCount: number;
  accountCreatedAt: string | null;
  emailVerified: boolean;
  twoFactorEnabled: boolean;
  firstSignInAt: string | null;
  lastSignInAt: string | null;
  lastSeenAt: string | null;
  activeSessions: number;
};

function fmtWhen(iso?: string | null) {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return `${d.toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Africa/Dar_es_Salaam" })} EAT`;
}

function fmtAgo(iso?: string | null) {
  if (!iso) return "";
  const minutes = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60_000));
  if (minutes < 2) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.floor(hours / 24);
  return `${days} day${days === 1 ? "" : "s"} ago`;
}

function AccountAccessCard({
  access,
  email,
  sending,
  result,
  onResend,
}: {
  access: AccountAccess;
  email: string | null;
  sending: boolean;
  result: { tone: "success" | "error"; text: string } | null;
  onResend: () => void;
}) {
  const signedIn = Boolean(access.firstSignInAt);
  const linkExpired = !access.passwordSet && !access.linkActive;
  const standing = access.passwordSet
    ? signedIn
      ? { label: "Active", tone: "bg-emerald-50 text-emerald-700 ring-emerald-200", line: `Last active ${fmtAgo(access.lastSeenAt || access.lastSignInAt)}` }
      : { label: "Never signed in", tone: "bg-amber-50 text-amber-800 ring-amber-200", line: "Password created, but no sign-in yet" }
    : linkExpired
      ? { label: "Link expired", tone: "bg-rose-50 text-rose-700 ring-rose-200", line: "They cannot get in until you send a new link" }
      : { label: "Waiting for password", tone: "bg-amber-50 text-amber-800 ring-amber-200", line: `Link works until ${fmtWhen(access.linkExpiresAt)}` };

  const steps: Array<{ label: string; done: boolean; when: string; note?: string; bad?: boolean }> = [
    { label: "Account created", done: Boolean(access.accountCreatedAt), when: fmtWhen(access.accountCreatedAt) },
    {
      label: "Setup link sent",
      done: access.passwordSet || Boolean(access.linkSentAt),
      when: access.passwordSet ? "Used" : fmtWhen(access.linkSentAt),
      note: access.linkResentCount ? `Resent ${access.linkResentCount} time${access.linkResentCount === 1 ? "" : "s"}` : undefined,
      bad: linkExpired,
    },
    {
      label: "Password created",
      done: access.passwordSet,
      when: access.passwordSet ? (access.passwordSetAt ? fmtWhen(access.passwordSetAt) : "Done, date not on record") : linkExpired ? "Link expired" : "Not yet",
      bad: linkExpired,
    },
    { label: "First sign-in", done: signedIn, when: signedIn ? fmtWhen(access.firstSignInAt) : "Not yet" },
  ];
  const doneCount = steps.filter((s) => s.done).length;

  return (
    <section className="min-w-0 overflow-hidden rounded-lg border border-solid border-neutral-200 bg-white">
      <div className="flex items-start justify-between gap-3 px-4 pb-3 pt-4">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="grid h-8 w-8 shrink-0 place-items-center rounded-md bg-[#02665e]/[0.08] text-[#02665e]"><KeyRound className="h-4 w-4" aria-hidden /></span>
          <div className="min-w-0">
            <p className="m-0 text-[13px] font-semibold text-neutral-900">Account access</p>
            <p className="m-0 truncate text-[11px] text-neutral-500">{standing.line}</p>
          </div>
        </div>
        <span className={`shrink-0 rounded px-1.5 py-0.5 text-[11px] font-semibold ring-1 ${standing.tone}`}>{standing.label}</span>
      </div>

      {/* Progress: four steps from invitation to first sign-in */}
      <div className="flex gap-1 px-4" aria-label={`${doneCount} of 4 access steps done`}>
        {steps.map((s) => (
          <span key={s.label} className={`h-1 flex-1 rounded-full ${s.done ? "bg-[#02665e]" : s.bad ? "bg-rose-400" : "bg-neutral-200"}`} />
        ))}
      </div>

      <ol className="m-0 mt-2 list-none px-2 pb-1">
        {steps.map((s) => (
          <li key={s.label} className="flex items-start gap-2.5 rounded-md px-2 py-1.5">
            <span className={`mt-0.5 grid h-4 w-4 shrink-0 place-items-center rounded-full ${s.done ? "bg-[#02665e] text-white" : s.bad ? "bg-rose-100 text-rose-600" : "bg-neutral-100 text-neutral-400"}`}>
              {s.done ? <Check className="h-2.5 w-2.5" strokeWidth={3} aria-hidden /> : s.bad ? <X className="h-2.5 w-2.5" strokeWidth={3} aria-hidden /> : <span className="h-1 w-1 rounded-full bg-current" />}
            </span>
            <div className="min-w-0 flex-1">
              <p className={`m-0 text-[12.5px] font-medium ${s.done ? "text-neutral-900" : "text-neutral-500"}`}>{s.label}</p>
              <p className={`m-0 text-[11px] ${s.bad ? "text-rose-700" : "text-neutral-500"}`}>
                {s.when}
                {s.note ? <span className="text-neutral-400"> · {s.note}</span> : null}
              </p>
            </div>
          </li>
        ))}
      </ol>

      <dl className="m-0 grid grid-cols-3 border-0 border-t border-solid border-neutral-100 text-center">
        {[
          { label: "Sessions", value: String(access.activeSessions), good: access.activeSessions > 0 },
          { label: "Two-step", value: access.twoFactorEnabled ? "On" : "Off", good: access.twoFactorEnabled },
          { label: "Email", value: access.emailVerified ? "Verified" : "Unverified", good: access.emailVerified },
        ].map((f, i) => (
          <div key={f.label} className={`px-2 py-2 ${i ? "border-0 border-l border-solid border-neutral-100" : ""}`}>
            <dt className="text-[10.5px] text-neutral-400">{f.label}</dt>
            <dd className={`m-0 text-[12px] font-semibold ${f.good ? "text-neutral-900" : "text-neutral-500"}`}>{f.value}</dd>
          </div>
        ))}
      </dl>

      {!access.passwordSet ? (
        <div className="border-0 border-t border-solid border-neutral-100 bg-neutral-50/70 px-4 py-3">
          <button
            type="button"
            onClick={onResend}
            disabled={sending || !email}
            className={`inline-flex h-8 w-full cursor-pointer items-center justify-center gap-1.5 rounded-md px-3 text-[12px] font-semibold transition disabled:cursor-not-allowed disabled:opacity-50 ${
              linkExpired ? "border-0 bg-[#02665e] text-white hover:bg-[#014e47]" : "border border-solid border-neutral-300 bg-white text-neutral-700 hover:border-[#02665e]/40 hover:text-[#02665e]"
            }`}
          >
            <RefreshCw className={`h-3.5 w-3.5 ${sending ? "animate-spin" : ""}`} aria-hidden />
            {sending ? "Sending" : linkExpired ? "Send a new setup link" : "Resend setup link"}
          </button>
          <p className="m-0 mt-1.5 text-center text-[11px] text-neutral-400">
            {email ? `Goes to ${email}. Any earlier link stops working.` : "No email on this account."}
          </p>
          {result ? (
            <p role="status" className={`m-0 mt-2 rounded-md px-3 py-2 text-[11px] ${result.tone === "success" ? "bg-emerald-50 text-emerald-800" : "bg-rose-50 text-rose-800"}`}>
              {result.text}
            </p>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}

// Tier colours shared with the tour operators register and the ladder editor.
const TIERS = [
  { key: "BRONZE", label: "Bronze", hex: "#e0a26f" },
  { key: "SILVER", label: "Silver", hex: "#cbd5e1" },
  { key: "GOLD", label: "Gold", hex: "#fbbf24" },
  { key: "PLATINUM", label: "Platinum", hex: "#a5b4fc" },
] as const;
const tierAt = (level?: string | null) => Math.max(0, TIERS.findIndex((t) => t.key === String(level || "").toUpperCase()));

// Tour booking states as the bookings endpoint normalises them.
const BOOKING_STATES: Record<string, { label: string; pill: string }> = {
  NEW: { label: "New", pill: "bg-sky-50 text-sky-700" },
  PENDING: { label: "Pending", pill: "bg-amber-50 text-amber-700" },
  IN_PROGRESS: { label: "In progress", pill: "bg-teal-50 text-teal-700" },
  COMPLETED: { label: "Completed", pill: "bg-emerald-50 text-emerald-700" },
  CANCELLED: { label: "Cancelled", pill: "bg-rose-50 text-rose-700" },
};

function unwrapApiData<T = any>(axiosData: any): T {
  return axiosData && typeof axiosData === "object" && "data" in axiosData ? (axiosData.data as T) : (axiosData as T);
}

function authify() {}

type Agent = {
  id: number;
  status: string;
  isAvailable: boolean;
  bio: string | null;
  areasOfOperation: string[];
  specializations: string[];
  operatorProfile?: {
    companyName?: string;
    physicalLocation?: string;
    operatingRegions?: string[];
    description?: string;
    tourismTypes?: string[];
    contactPhone?: string;
    contactEmail?: string;
  } | null;
  educationLevel: string | null;
  yearsOfExperience: number | null;
  level?: string;
  totalCompletedTrips?: number;
  totalRevenueGenerated?: number;
  financialSummary?: {
    paidCount: number;
    grossSum: number;
    commissionSum: number;
    netSum: number;
    disbursedSum?: number;
    awaitingCount?: number;
    awaitingGross?: number;
    commissionPercent: number;
    currency?: string;
  };
  promotionProgress?: {
    currentLevel: string;
    nextLevel: string | null;
    currentTrips: number;
    minTrips: number;
    currentRevenue: number;
    minRevenue: number;
    revenueCurrency?: string;
    currentRating: number | null;
    minRating: number | null;
    currentReviews: number;
    minReviews: number | null;
    tripsProgress: number;
    revenueProgress: number;
    ratingProgress: number;
    reviewsProgress: number;
    overallProgress: number;
    eligibleForPromotion: boolean;
  };
  suspendedAt?: string | null;
  suspensionReason?: string | null;
  /** Whether the operator has created a password yet (first sign-in). */
  accountSetup?: AccountAccess;
  languages?: string[];
  createdAt: string;
  user: {
    id: number;
    name: string | null;
    fullName?: string | null;
    email: string | null;
    phone: string | null;
    region?: string | null;
    district?: string | null;
    avatarUrl?: string | null;
  };
  maxActiveRequests: number;
  currentActiveRequests: number;
  accommodationCapability?: {
    workspace: "ACCOMMODATION";
    status: string | null;
    grantedAt: string | null;
    expiresAt: string | null;
    statusReason: string | null;
    identity: {
      id: number;
      status: string;
      verificationStatus: string;
    } | null;
    approvedEvidenceCount: number;
  };
};

type AgentDocument = {
  id: number;
  type: string | null;
  status: string;
  reason?: string | null;
  url?: string | null;
  unsafeUrl?: boolean;
  metadata?: { expiresOn?: string | null } | null;
  createdAt?: string;
  updatedAt?: string;
};

type AgentAdminNote = {
  id: number;
  text: string;
  createdAt: string;
  adminId: number;
  admin?: {
    id: number;
    name?: string | null;
    fullName?: string | null;
    email?: string | null;
  };
};

type Booking = {
  id: number;
  bookingCode?: string | null;
  paymentStatus?: string | null;
  payoutStatus?: string | null;
  travelerCount?: number | null;
  guestName: string;
  property: string;
  checkIn: string;
  checkOut: string;
  amount: number;
  platformFee: number;
  operatorPayout: number;
  status: string;
  createdAt: string;
};

function fmtMoney(value?: number | null, currency: string = "USD") {
  const n = Number(value ?? 0);
  try {
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency,
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(n);
  } catch {
    return `${currency} ${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  }
}

function initials(name: string | null | undefined) {
  const parts = String(name || "")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  const first = parts[0]?.[0] || "?";
  const second = parts.length > 1 ? parts[parts.length - 1]?.[0] : "";
  return (first + second).toUpperCase();
}



function stringList(value: unknown): string[] {
  return Array.isArray(value) ? value.map((item) => String(item || "").trim()).filter(Boolean) : [];
}

function slugifyProfile(name: string, agentId?: number | null) {
  const base = String(name || `agent-${agentId || "profile"}`)
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
  return `${base || "operator-profile"}${agentId ? `-${agentId}` : ""}`;
}

function SubmittedProfileCard({
  profile,
  reviewHref,
  reviewStatus,
  commissionPercent,
}: {
  profile: Record<string, any>;
  reviewHref: string;
  reviewStatus?: string;
  commissionPercent?: number | null;
}) {
  const [currentPhoto, setCurrentPhoto] = useState(0);
  const trackRef = useRef<HTMLDivElement>(null);
  const companyName = String(profile.companyName || "Submitted tour profile");
  const classified = profile.classifiedPhotos && typeof profile.classifiedPhotos === "object" ? (profile.classifiedPhotos as Record<string, unknown>) : {};
  const photos = [...stringList(classified.attractions), ...stringList(classified.proof).filter((url) => !url.includes("/agent-documents/")), ...stringList(classified.office), ...stringList(classified.vehicles)].slice(0, 6);
  const services = [...stringList(profile.services), ...stringList(profile.addOns), ...stringList(profile.tourismTypes)].filter((item, index, arr) => item && arr.indexOf(item) === index);
  const packages = Array.isArray(profile.packageItems) ? profile.packageItems : [];
  const packagePrices = packages
    .map((pkg: any) => ({ currency: String(pkg?.currency || "USD"), basePrice: Number(pkg?.pricePerPerson || pkg?.price || 0) }))
    .filter((pkg) => Number.isFinite(pkg.basePrice) && pkg.basePrice > 0)
    .sort((a, b) => a.basePrice - b.basePrice);
  const lowestBase = packagePrices[0] || null;
  const profileCommission = Number(
    profile?.commissionPercent ??
    (profile?.services && typeof profile.services === "object" ? (profile.services as any).commissionPercent : undefined)
  );
  const localCommissionRaw = Number(
    (Number.isFinite(profileCommission) ? profileCommission : undefined) ?? commissionPercent ?? 0
  );
  const effectiveCommissionPercent = Number.isFinite(localCommissionRaw) && localCommissionRaw > 0 ? localCommissionRaw : 0;
  const lowest = lowestBase
    ? {
        currency: lowestBase.currency,
        price: Math.round(lowestBase.basePrice * (1 + effectiveCommissionPercent / 100)),
        basePrice: lowestBase.basePrice,
      }
    : null;
  const contactPhone = String(profile.contactPhone || "").trim();
  const location = String(profile.physicalLocation || profile.businessAddress || stringList(profile.operatingRegions)[0] || "Location not set");
  const localReviewState = String(
    reviewStatus || profile.reviewStatus || (profile.review && (profile.review as Record<string, unknown>).status) || ""
  ).toUpperCase();
  const isVerified = localReviewState === "APPROVED";

  const goToPhoto = (nextIndex: number) => {
    const el = trackRef.current;
    if (!el || photos.length === 0) return;
    const clamped = Math.max(0, Math.min(nextIndex, photos.length - 1));
    el.scrollTo({ left: clamped * el.offsetWidth, behavior: "smooth" });
    setCurrentPhoto(clamped);
  };

  const onPhotoScroll = () => {
    const el = trackRef.current;
    if (!el || el.offsetWidth <= 0) return;
    setCurrentPhoto(Math.round(el.scrollLeft / el.offsetWidth));
  };

  return (
    <div className="rounded-2xl border border-solid border-neutral-200 bg-neutral-50 p-4">
      <p className="m-0 mb-3 text-[11px] font-semibold uppercase tracking-[0.1em] text-neutral-500">How customers see the card</p>

      <div className="mx-auto max-w-[420px] overflow-hidden rounded-2xl border border-solid border-neutral-200 bg-white shadow-sm">
        <div className="relative mx-3 mt-3 overflow-hidden rounded-xl bg-slate-100">
          {photos.length === 0 ? (
            <div className="flex h-52 items-center justify-center bg-gradient-to-br from-[#02665e] via-emerald-600 to-teal-400">
              <Building2 className="h-16 w-16 text-white/30" />
            </div>
          ) : (
            <>
              <div
                ref={trackRef}
                onScroll={onPhotoScroll}
                className="flex h-52 snap-x snap-mandatory overflow-x-auto"
                style={{ scrollbarWidth: "none", msOverflowStyle: "none" } as React.CSSProperties}
              >
                {photos.map((url, index) => (
                  <div key={index} className="relative h-52 w-full flex-none snap-start bg-slate-200">
                    <Image src={url} alt={`${companyName} photo ${index + 1}`} fill sizes="420px" className="object-cover" unoptimized />
                  </div>
                ))}
              </div>

              {photos.length > 1 && currentPhoto > 0 ? (
                <button
                  type="button"
                  onClick={() => goToPhoto(currentPhoto - 1)}
                  className="absolute left-2 top-1/2 -translate-y-1/2 flex items-center justify-center rounded-full bg-black/40 p-1.5 text-white backdrop-blur-sm transition hover:bg-black/60"
                  aria-label="Previous photo"
                >
                  <ChevronLeft className="h-4 w-4" aria-hidden />
                </button>
              ) : null}

              {photos.length > 1 && currentPhoto < photos.length - 1 ? (
                <button
                  type="button"
                  onClick={() => goToPhoto(currentPhoto + 1)}
                  className="absolute right-2 top-1/2 -translate-y-1/2 flex items-center justify-center rounded-full bg-black/40 p-1.5 text-white backdrop-blur-sm transition hover:bg-black/60"
                  aria-label="Next photo"
                >
                  <ChevronRight className="h-4 w-4" aria-hidden />
                </button>
              ) : null}

              {photos.length > 1 ? (
                <div className="absolute bottom-2.5 left-0 right-0 flex justify-center gap-1">
                  {photos.map((_, index) => (
                    <button
                      key={index}
                      type="button"
                      onClick={() => goToPhoto(index)}
                      aria-label={`Photo ${index + 1}`}
                      className={`h-1.5 rounded-full transition-all duration-200 ${index === currentPhoto ? "w-4 bg-white" : "w-1.5 bg-white/50"}`}
                    />
                  ))}
                </div>
              ) : null}
            </>
          )}
        </div>

        <div className="px-4 pb-4 pt-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-1 text-xs text-slate-500">
              <MapPin className="h-3 w-3 shrink-0 text-[#02665e]" aria-hidden />
              <span className="truncate">{location}</span>
            </div>
            {lowest ? (
              <div className="flex shrink-0 items-baseline gap-0.5">
                <span className="text-sm font-bold text-[#02665e]">{lowest.currency} {lowest.price.toLocaleString()}</span>
                <span className="text-[10px] text-slate-400">/ person</span>
              </div>
            ) : contactPhone ? (
              <div className="flex shrink-0 items-center gap-1 text-xs font-semibold text-[#02665e]">
                <Phone className="h-3.5 w-3.5" aria-hidden />
                {contactPhone}
              </div>
            ) : null}
          </div>

          <div className="my-3 h-px bg-slate-100" />

          {services.length > 0 ? (
            <div className="grid grid-cols-2 gap-x-2 gap-y-1.5">
              {services.slice(0, 4).map((service) => (
                <span
                  key={service}
                  className="truncate rounded-md border border-[#02665e]/20 bg-[#02665e]/5 px-2.5 py-1 text-[11px] font-medium text-[#02665e]"
                >
                  {service}
                </span>
              ))}
              {services.length > 4 ? (
                <span className="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-medium text-slate-500">
                  +{services.length - 4} more
                </span>
              ) : null}
            </div>
          ) : null}

          {packages.length > 0 ? (
            <div className="mt-2.5 flex items-center justify-between gap-2 text-[10px] font-semibold text-slate-400">
              <div className="flex min-w-0 items-center gap-1.5">
                <Package className="h-3 w-3 shrink-0 text-[#02665e]" aria-hidden />
                <span className="truncate">{packages.length} tour package{packages.length === 1 ? "" : "s"} available</span>
              </div>
              {isVerified ? (
                <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700">
                  <CheckCircle2 className="h-3.5 w-3.5" aria-hidden />
                  Verified
                </span>
              ) : null}
            </div>
          ) : null}
        </div>

        <div className="px-4 pb-4">
          <Link
            href={reviewHref}
            className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-[#02665e] py-2.5 text-xs font-bold text-white no-underline transition hover:bg-[#024d47]"
          >
            View full profile
            <ExternalLink className="h-3.5 w-3.5" aria-hidden />
          </Link>
        </div>
      </div>
    </div>
  );
}

export default function AdminAgentDetailPage() {
  const params = useParams<{ id?: string | string[] }>();
  return (
    <AdminRecordGate kind="agent" param={params?.id} backHref="/admin/agents">
      {(agentId) => <AdminAgentDetail agentId={agentId} />}
    </AdminRecordGate>
  );
}

function AdminAgentDetail({ agentId }: { agentId: number }) {
  const recordHref = useAdminHref();
  const searchParams = useSearchParams();

  const [agent, setAgent] = useState<Agent | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionLoading, setActionLoading] = useState(false);
  const [, setShowAccommodationForm] = useState(false);
  const [showAccommodationConfirmation, setShowAccommodationConfirmation] = useState(false);
  const [accommodationReason, setAccommodationReason] = useState("");
  const [accommodationLoading, setAccommodationLoading] = useState(false);
  const [accommodationMessage, setAccommodationMessage] = useState<{ tone: "success" | "error"; text: string } | null>(null);
  const [accommodationDetailOpen, setAccommodationDetailOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  useEffect(() => { setMounted(true); }, []);
  const [showSuspendForm, setShowSuspendForm] = useState(false);
  const [suspendReason, setSuspendReason] = useState("");
  const [showRestoreConfirmation, setShowRestoreConfirmation] = useState(false);
  const [restoreError, setRestoreError] = useState("");
  const [pageNotice, setPageNotice] = useState("");
  const [setupLinkSending, setSetupLinkSending] = useState(false);
  const [setupLinkResult, setSetupLinkResult] = useState<{ tone: "success" | "error"; text: string } | null>(null);
  const [showImpersonateForm, setShowImpersonateForm] = useState(false);
  const [impersonateReason, setImpersonateReason] = useState("");
  const [impersonateError, setImpersonateError] = useState("");
  const [showNotificationForm, setShowNotificationForm] = useState(false);
  const [notificationSubject, setNotificationSubject] = useState("");
  const [notificationMessage, setNotificationMessage] = useState("");
  const [notificationDestination, setNotificationDestination] = useState<"documents" | null>(null);
  const [sendingNotification, setSendingNotification] = useState(false);
  const [notificationSent, setNotificationSent] = useState<string | null>(null);
  // The "sent" confirmation is a moment, not a state: it clears itself.
  useEffect(() => {
    if (!notificationSent) return;
    const t = window.setTimeout(() => setNotificationSent(null), 6000);
    return () => window.clearTimeout(t);
  }, [notificationSent]);
  const [auditHistory, setAuditHistory] = useState<any[]>([]);
  const [auditLoading, setAuditLoading] = useState(false);
  const [tab, setTab] = useState<"overview" | "documents" | "notes" | "bookings" | "profile" | "behaviour">(
    searchParams.get("tab") === "profile" ? "profile" : searchParams.get("tab") === "behaviour" ? "behaviour" : "overview",
  );
  const [documents, setDocuments] = useState<AgentDocument[]>([]);
  const [docsLoading, setDocsLoading] = useState(false);
  const [docsError, setDocsError] = useState<string | null>(null);
  const [docActionLoadingId, setDocActionLoadingId] = useState<number | null>(null);
  const [rejectingDocId, setRejectingDocId] = useState<number | null>(null);
  const [rejectReason, setRejectReason] = useState("");
  const [notes, setNotes] = useState<AgentAdminNote[]>([]);
  const [notesLoading, setNotesLoading] = useState(false);
  const [notesError, setNotesError] = useState<string | null>(null);
  const [noteText, setNoteText] = useState("");
  const [savingNote, setSavingNote] = useState(false);
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [bookingsLoading, setBookingsLoading] = useState(false);
  const [bookingsError, setBookingsError] = useState<string | null>(null);
  const [bookingSearch, setBookingSearch] = useState("");
  const [bookingStatus, setBookingStatus] = useState("all");
  const [bookingPage, setBookingPage] = useState(1);
  const [bookingTotal, setBookingTotal] = useState(0);
  const [adminCommissionPercent, setAdminCommissionPercent] = useState<number | null>(null);
  const [tourCurrency, setTourCurrency] = useState<string>("USD");
  const [bookingSortBy, setBookingSortBy] = useState("createdAt");
  const [bookingSortDir, setBookingSortDir] = useState<"asc" | "desc">("desc");
  const pageSize = 25;

  const load = useCallback(async () => {
    if (!Number.isFinite(agentId) || agentId <= 0) {
      setError("Invalid tour operator id");
      setLoading(false);
      return;
    }

    try {
      setLoading(true);
      setError(null);
      authify();
      const r = await api.get<Agent>(`/api/admin/agents/${agentId}`);
      setAgent(unwrapApiData<Agent>(r.data));
      // Settings only fill in the default commission and currency; a failure here must
      // not blank a record that already loaded.
      try {
        const settingsResp = await api.get("/api/admin/settings");
        const settingsData = unwrapApiData<any>(settingsResp.data);
        const settingsPct = Number(settingsData?.agentCommissionPercent ?? settingsData?.commissionPercent);
        setAdminCommissionPercent(Number.isFinite(settingsPct) ? settingsPct : null);
        const settingsCurrency = String(settingsData?.agentCommissionCurrency || "").trim().toUpperCase();
        if (settingsCurrency) setTourCurrency(settingsCurrency);
      } catch {
        setAdminCommissionPercent(null);
      }
    } catch (err: any) {
      setError(err?.response?.data?.error || err?.message || "Failed to load tour operator details");
    } finally {
      setLoading(false);
    }
  }, [agentId]);

  useEffect(() => {
    void load();
  }, [load]);

  const loadAuditHistory = useCallback(async (targetUserId: number) => {
    try {
      setAuditLoading(true);
      const r = await api.get<any>(`/api/admin/audits?targetId=${targetUserId}`);
      const raw: any = r.data;
      const next =
        Array.isArray(raw)
          ? raw
          : (
              (Array.isArray(raw?.items) && raw.items) ||
              (Array.isArray(raw?.data) && raw.data) ||
              (Array.isArray(raw?.data?.items) && raw.data.items) ||
              []
            );
      setAuditHistory(next);
    } catch {
      setAuditHistory([]);
    } finally {
      setAuditLoading(false);
    }
  }, []);

  useEffect(() => {
    if (agent?.user?.id) {
      void loadAuditHistory(agent.user.id);
    }
  }, [agent?.user?.id, loadAuditHistory]);

  const loadDocuments = useCallback(async (targetAgentId: number) => {
    try {
      setDocsLoading(true);
      setDocsError(null);
      authify();
      const resp = await api.get(`/api/admin/agents/${targetAgentId}/documents`);
      const payload = unwrapApiData<{ documents: AgentDocument[] }>(resp.data);
      const docs = Array.isArray(payload?.documents) ? payload.documents : [];
      setDocuments(docs);
    } catch (err: any) {
      setDocuments([]);
      setDocsError(err?.response?.data?.error || err?.message || "Failed to load documents");
    } finally {
      setDocsLoading(false);
    }
  }, []);

  // Documents load with the page: the onboarding journey and next step depend on them.
  // Opening the Documents tab refreshes them.
  useEffect(() => {
    if (agent?.id) {
      void loadDocuments(agent.id);
    }
  }, [tab, agent?.id, loadDocuments]);

  const loadNotes = useCallback(async (targetAgentId: number) => {
    try {
      setNotesLoading(true);
      setNotesError(null);
      authify();
      const resp = await api.get(`/api/admin/agents/${targetAgentId}/notes`);
      const payload = unwrapApiData<{ notes: AgentAdminNote[] }>(resp.data);
      setNotes(Array.isArray(payload?.notes) ? payload.notes : []);
    } catch (err: any) {
      setNotes([]);
      setNotesError(err?.response?.data?.error || err?.message || "Failed to load admin notes");
    } finally {
      setNotesLoading(false);
    }
  }, []);

  useEffect(() => {
    if (tab === "notes" && agent?.id) {
      void loadNotes(agent.id);
    }
  }, [tab, agent?.id, loadNotes]);

  async function addNote() {
    if (!agent?.id) return;
    const text = noteText.trim();
    if (!text) return;
    try {
      setSavingNote(true);
      authify();
      await api.post(`/api/admin/agents/${agent.id}/notes`, { text });
      setNoteText("");
      await loadNotes(agent.id);
    } catch (err: any) {
      setPageNotice(err?.response?.data?.error || err?.message || "Failed to save note");
    } finally {
      setSavingNote(false);
    }
  }

  const loadBookings = useCallback(async (targetAgentId: number) => {
    try {
      setBookingsLoading(true);
      setBookingsError(null);
      authify();
      const queryParams: any = {
        page: String(bookingPage),
        pageSize: String(pageSize),
      };
      if (bookingStatus && bookingStatus !== "all") {
        queryParams.status = bookingStatus;
      }
      if (bookingSearch) {
        queryParams.search = bookingSearch;
      }
      const params = new URLSearchParams(queryParams);
      const resp = await api.get(`/api/admin/agents/${targetAgentId}/bookings?${params}`);
      const payload = unwrapApiData<{ bookings: Booking[]; total: number }>(resp.data);
      setBookings(Array.isArray(payload?.bookings) ? payload.bookings : []);
      setBookingTotal(payload?.total || 0);
    } catch (err: any) {
      setBookings([]);
      setBookingsError(err?.response?.data?.error || err?.message || "Failed to load bookings");
    } finally {
      setBookingsLoading(false);
    }
  }, [bookingPage, bookingSearch, bookingStatus]);

  useEffect(() => {
    if (tab === "bookings" && agent?.id) {
      void loadBookings(agent.id);
    }
  }, [tab, agent?.id, loadBookings]);

  const sortedBookings = useMemo(() => {
    const rows = [...bookings];
    const read = (b: Booking) => {
      switch (bookingSortBy) {
        case "id":
          return Number(b.id || 0);
        case "guest":
          return String(b.guestName || "").toLowerCase();
        case "property":
          return String(b.property || "").toLowerCase();
        case "checkIn":
          return new Date(b.checkIn || "").getTime() || 0;
        case "checkOut":
          return new Date(b.checkOut || "").getTime() || 0;
        case "amount":
          return Number(b.amount || 0);
        case "operatorPayout":
          return Number(b.operatorPayout || 0);
        case "platformFee":
          return Number(b.platformFee || 0);
        case "status":
          return String(b.status || "").toLowerCase();
        case "createdAt":
        default:
          return new Date(b.createdAt || "").getTime() || 0;
      }
    };

    rows.sort((a, b) => {
      const av = read(a);
      const bv = read(b);
      if (typeof av === "number" && typeof bv === "number") {
        return bookingSortDir === "asc" ? av - bv : bv - av;
      }
      const cmp = String(av).localeCompare(String(bv));
      return bookingSortDir === "asc" ? cmp : -cmp;
    });

    return rows;
  }, [bookings, bookingSortBy, bookingSortDir]);

  const handleBookingSortClick = (field: string) => {
    if (bookingSortBy === field) {
      setBookingSortDir((dir) => (dir === "asc" ? "desc" : "asc"));
      return;
    }
    setBookingSortBy(field);
    setBookingSortDir(field === "id" ? "desc" : "asc");
  };

  const renderBookingSortIcon = (field: string) => {
    if (bookingSortBy !== field) return <ChevronsUpDown className="h-3.5 w-3.5 text-gray-400" />;
    return bookingSortDir === "asc"
      ? <ChevronUp className="h-3.5 w-3.5 text-blue-600" />
      : <ChevronDown className="h-3.5 w-3.5 text-blue-600" />;
  };

  async function approveDocument(docId: number) {
    if (!agent?.id) return;
    try {
      setDocActionLoadingId(docId);
      authify();
      const resp = await api.patch(`/api/admin/agents/${agent.id}/documents/${docId}`, {
        status: "APPROVED",
      });
      const payload = unwrapApiData<{ doc?: AgentDocument }>(resp.data);
      if (payload?.doc) {
        setDocuments((prev) => prev.map((d) => (d.id === docId ? { ...d, ...payload.doc } : d)));
      }
      await loadDocuments(agent.id);
      await load();
    } catch (err: any) {
      setPageNotice(err?.response?.data?.error || err?.message || "Failed to approve document");
    } finally {
      setDocActionLoadingId(null);
    }
  }

  async function rejectDocument(docId: number) {
    if (!agent?.id) return;
    const reason = rejectReason.trim();
    if (reason.length < 5) {
      setPageNotice("Give the operator a reason of at least 5 characters so they know what to fix.");
      return;
    }
    try {
      setDocActionLoadingId(docId);
      await api.patch(`/api/admin/agents/${agent.id}/documents/${docId}`, { status: "REJECTED", reason });
      setRejectingDocId(null);
      setRejectReason("");
      await loadDocuments(agent.id);
      await load();
    } catch (err: any) {
      setPageNotice(err?.response?.data?.error || err?.message || "Failed to reject document");
    } finally {
      setDocActionLoadingId(null);
    }
  }

  async function suspendAgent() {
    if (!agent) return;
    if (!suspendReason.trim()) {
      setPageNotice("Please provide a reason for suspension.");
      return;
    }
    // The API needs 10+ characters and itself emails the notice and signs the operator out.
    if (suspendReason.trim().length < 10) {
      setPageNotice("The suspension reason needs at least 10 characters.");
      return;
    }
    try {
      setActionLoading(true);
      await api.post(`/api/admin/agents/${agent.id}/suspend`, { reason: suspendReason.trim() });
      setSuspendReason("");
      setShowSuspendForm(false);
      await load();
      if (agent.user.id) void loadAuditHistory(agent.user.id);
    } catch (err: any) {
      setPageNotice(err?.response?.data?.error || err?.response?.data?.message || "Failed to suspend tour operator");
    } finally {
      setActionLoading(false);
    }
  }

  function requestRestore() {
    if (actionLoading) return;
    setRestoreError("");
    setShowRestoreConfirmation(true);
  }

  async function restoreAgent() {
    if (!agent) return;
    try {
      setActionLoading(true);
      setRestoreError("");
      authify();
      await api.post(`/api/admin/agents/${agent.id}/restore`, { notes: "Restored by admin from detail page" });
      setShowRestoreConfirmation(false);
      await load();
      if (agent.user.id) void loadAuditHistory(agent.user.id);
    } catch (err: any) {
      setRestoreError(err?.response?.data?.error || err?.response?.data?.message || "Failed to restore tour operator");
    } finally {
      setActionLoading(false);
    }
  }

  async function activateAccommodationCapability() {
    if (!agent?.id) return;
    try {
      setAccommodationLoading(true);
      setAccommodationMessage(null);
      const response = await api.post(`/api/admin/agents/${agent.id}/accommodation-capability`, {
        ...(accommodationReason.trim() ? { reason: accommodationReason.trim() } : {}),
      });
      const payload = response.data as any;
      setAccommodationMessage({
        tone: "success",
        text: String(payload?.message || "Accommodation capability activated."),
      });
      setAccommodationReason("");
      setShowAccommodationForm(false);
      setShowAccommodationConfirmation(false);
      await load();
      if (agent.user.id) await loadAuditHistory(agent.user.id);
    } catch (err: any) {
      setAccommodationMessage({
        tone: "error",
        text: err?.response?.data?.error || err?.response?.data?.message || err?.message || "Accommodation capability could not be activated.",
      });
    } finally {
      setAccommodationLoading(false);
    }
  }

  function closeAccommodationDetails() {
    if (accommodationLoading) return;
    setAccommodationDetailOpen(false);
    setShowAccommodationForm(false);
    setShowAccommodationConfirmation(false);
    setAccommodationReason("");
  }

  function handleSuspendClick() {
    setShowSuspendForm(true);
    setSuspendReason("");
  }

  function cancelSuspend() {
    setShowSuspendForm(false);
    setSuspendReason("");
  }

  function handleNotificationToggle() {
    setNotificationSent(null);
    setShowNotificationForm((prev) => !prev);
  }

  // In-app only: lands in the operator's notification inbox, no email is sent.
  async function sendNotification() {
    if (!agent?.id || sendingNotification) return;
    const title = notificationSubject.trim();
    const message = notificationMessage.trim();
    if (title.length < 3 || message.length < 5) {
      setPageNotice("Add a title (3+ characters) and a message (5+ characters).");
      return;
    }
    try {
      setSendingNotification(true);
      await api.post(`/api/admin/agents/${agent.id}/notify`, { title, message, destination: notificationDestination });
      setNotificationSubject("");
      setNotificationMessage("");
      setNotificationDestination(null);
      setShowNotificationForm(false);
      setNotificationSent(title);
      if (agent.user.id) void loadAuditHistory(agent.user.id);
    } catch (err: any) {
      setPageNotice(err?.response?.data?.error || err?.response?.data?.message || err?.message || "Could not send the notification.");
    } finally {
      setSendingNotification(false);
    }
  }

  async function resendSetupLink() {
    if (!agent || setupLinkSending) return;
    setSetupLinkSending(true);
    setSetupLinkResult(null);
    try {
      const r = await api.post<any>(`/api/admin/agents/${agent.id}/resend-setup-link`);
      const expiresAt = r?.data?.data?.expiresAt ?? r?.data?.expiresAt ?? null;
      setSetupLinkResult({ tone: "success", text: `Sent to ${agent.user?.email || "their email"}. Any earlier link stopped working.` });
      setAgent((prev) => (prev && prev.accountSetup ? {
        ...prev,
        accountSetup: {
          ...prev.accountSetup,
          linkExpiresAt: expiresAt,
          linkActive: true,
          linkSentAt: new Date().toISOString(),
          linkResentCount: prev.accountSetup.linkResentCount + 1,
        },
      } : prev));
    } catch (err: any) {
      setSetupLinkResult({
        tone: "error",
        text: err?.response?.data?.error || err?.response?.data?.message || "The setup link could not be sent. Try again.",
      });
    } finally {
      setSetupLinkSending(false);
    }
  }

  function handleImpersonateClick() {
    setShowImpersonateForm(true);
    setImpersonateReason("");
    setImpersonateError("");
  }

  function cancelImpersonate() {
    setShowImpersonateForm(false);
    setImpersonateReason("");
    setImpersonateError("");
  }

  async function confirmImpersonate() {
    if (!agent) return;
    if (impersonateReason.trim().length < 10) {
      setImpersonateError("Enter a reason of at least 10 characters.");
      return;
    }
    if (String(agent.status).toUpperCase() !== "ACTIVE" || agent.suspendedAt) {
      setImpersonateError("Support sign-in is available only while this tour operator account is active.");
      return;
    }

    try {
      setActionLoading(true);
      setImpersonateError("");
      authify();
      const r = await api.post<{ ok: boolean; redirectTo: string; expiresIn: number }>(`/api/admin/agents/${agent.id}/impersonate`, {
        reason: impersonateReason.trim(),
      });
      const payload = unwrapApiData<{ ok: boolean; redirectTo: string; expiresIn: number }>(r.data);
      if (!payload?.ok || payload.redirectTo !== "/account/agent") throw new Error("Support session was not started");
      clearAuthToken();
      window.location.assign(payload.redirectTo);
    } catch (err: any) {
      setImpersonateError(err?.response?.data?.error || err?.response?.data?.message || err?.message || "Could not start the support session.");
    } finally {
      setActionLoading(false);
    }
  }

  const submittedProfile = useMemo(() => {
    if (!agent?.operatorProfile || typeof agent.operatorProfile !== "object") return null;
    return agent.operatorProfile;
  }, [agent?.operatorProfile]);

  const companyName = submittedProfile?.companyName || agent?.user.fullName || agent?.user.name || "-";
  const profileEmail = submittedProfile?.contactEmail || agent?.user.email || "-";
  const profilePhone = submittedProfile?.contactPhone || agent?.user.phone || "-";
  const profileRegion =
    Array.isArray(submittedProfile?.operatingRegions) && submittedProfile.operatingRegions.length > 0
      ? submittedProfile.operatingRegions[0]
      : agent?.user.region || "-";
  const profileDistrict = agent?.user.district || "-";
  const physicalLocation =
    submittedProfile?.physicalLocation || [agent?.user.region, agent?.user.district].filter(Boolean).join(", ") || "-";
  const tourismTypes =
    Array.isArray(submittedProfile?.tourismTypes) && submittedProfile.tourismTypes.length > 0
      ? submittedProfile.tourismTypes.join(", ")
      : Array.isArray(agent?.specializations) && agent.specializations.length > 0
        ? agent.specializations.join(", ")
        : "-";
  const areaOfOperation =
    Array.isArray(submittedProfile?.operatingRegions) && submittedProfile.operatingRegions.length > 0
      ? submittedProfile.operatingRegions.join(", ")
      : Array.isArray(agent?.areasOfOperation) && agent.areasOfOperation.length > 0
        ? agent.areasOfOperation.join(", ")
        : "-";
  const profileDescription = submittedProfile?.description || agent?.bio || "-";
  const auditItems = Array.isArray(auditHistory) ? auditHistory : [];
  const formatAuditActionLabel = (value: unknown) => {
    const action = String(value || "").toUpperCase().trim();
    if (!action) return "Unknown Action";
    if (action.includes("SUSPEND")) return "Suspend Agent";
    if (action.includes("RESTORE") || action.includes("UNSUSPEND")) return "Unsuspend Agent";
    if (action.includes("IMPERSONATE")) return "Impersonate Agent";
    if (action.includes("NOTIFY") || action.includes("NOTIFICATION")) return "Send Notification";
    if (action.includes("APPROVE")) return "Approve Agent";
    if (action.includes("REJECT")) return "Reject Agent";
    return action
      .toLowerCase()
      .split("_")
      .filter(Boolean)
      .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
      .join(" ");
  };
  const canonicalDocType = (value: string | null | undefined) => {
    const raw = String(value || "").trim().toUpperCase();
    if (!raw) return "";
    return DOC_TYPE_ALIASES[raw] || raw;
  };
  const requiredDocumentCards = useMemo(() => {
    return REQUIRED_OPERATOR_DOC_TYPES.map((requiredType) => {
      const latest = documents.find((d) => canonicalDocType(d.type) === requiredType);
      return {
        requiredType,
        doc: latest || null,
      };
    });
  }, [documents]);
  // A missing file is "Missing", not "Pending": pending means uploaded and waiting on us.
  const docRows = requiredDocumentCards.map(({ requiredType, doc }) => {
    const s = String(doc?.status || "").toUpperCase();
    const state: DocState = !doc ? "MISSING" : s === "APPROVED" ? "APPROVED" : s === "REJECTED" ? "REJECTED" : "PENDING";
    const expiresOn = doc?.metadata && typeof doc.metadata === "object" ? String(doc.metadata.expiresOn || "").slice(0, 10) || null : null;
    return { type: requiredType, label: DOC_TYPE_LABELS[requiredType] || requiredType, doc, state, expiresOn };
  });
  const financialSummary = useMemo(() => {
    // No guessing: without the server summary the strip shows zeros, not invented money.
    if (agent?.financialSummary) return agent.financialSummary;
    return { paidCount: 0, grossSum: 0, commissionSum: 0, netSum: 0, disbursedSum: 0, awaitingCount: 0, awaitingGross: 0, commissionPercent: 0, currency: tourCurrency };
  }, [agent, tourCurrency]);
  const financialCurrency = String(financialSummary.currency || tourCurrency || "USD").toUpperCase();
  const submittedProfileReviewStatus = String(
    (agent?.operatorProfile as any)?.reviewStatus || (agent?.operatorProfile as any)?.review?.status || "PENDING",
  ).toUpperCase();
  const submittedProfileReviewNote = String(
    (agent?.operatorProfile as any)?.reviewReason || (agent?.operatorProfile as any)?.review?.reason || "",
  ).trim();
  const submittedProfileRaw = submittedProfile && typeof submittedProfile === "object"
    ? (submittedProfile as Record<string, any>)
    : {};
  const submittedProfileSlug = String(
    submittedProfileRaw.profileSlug || slugifyProfile(String(submittedProfileRaw.companyName || companyName || "operator-profile"), agent?.id),
  );
  const submittedProfileReviewHref = agent?.id ? recordHref("agent", agent.id, { suffix: `/submitted-profile/${submittedProfileSlug}` }) : "#";
  const accommodationCapability = agent?.accommodationCapability;
  // Mirrors the server's activation rules, including the two blocks it refuses outright.
  const accommodationEligible = agent?.status === "ACTIVE"
    && submittedProfileReviewStatus === "APPROVED"
    && Number(accommodationCapability?.approvedEvidenceCount || 0) > 0
    && !agent?.suspendedAt
    && !["SUSPENDED", "REVOKED"].includes(String(accommodationCapability?.status || "").toUpperCase())
    && !(accommodationCapability?.identity && (String(accommodationCapability.identity.status || "").toUpperCase() !== "ACTIVE" || String(accommodationCapability.identity.verificationStatus || "").toUpperCase() === "REJECTED"));
  const accommodationUnexpired = !accommodationCapability?.expiresAt
    || new Date(accommodationCapability.expiresAt).getTime() > Date.now();
  const accommodationActive = String(accommodationCapability?.status || "").toUpperCase() === "ACTIVE"
    && String(accommodationCapability?.identity?.status || "").toUpperCase() === "ACTIVE"
    && agent?.status === "ACTIVE"
    && submittedProfileReviewStatus === "APPROVED"
    && !agent?.suspendedAt
    && accommodationUnexpired;

  // Onboarding journey: Hired, Documents, Profile, Partnerships
  const docsKnown = !docsLoading || documents.length > 0;
  const docsTotal = REQUIRED_OPERATOR_DOC_TYPES.length;
  const docsApproved = requiredDocumentCards.filter(({ doc }) => String(doc?.status || "").toUpperCase() === "APPROVED").length;
  const docsAwaitingReview = requiredDocumentCards.filter(({ doc }) => doc?.id && String(doc.status || "PENDING").toUpperCase() === "PENDING").length;
  const docsMissing = requiredDocumentCards.filter(({ doc }) => !doc).length;
  const isSuspended = Boolean(agent?.suspendedAt) || String(agent?.status || "").toUpperCase() === "SUSPENDED";
  const canImpersonateTourAgent = String(agent?.status || "").toUpperCase() === "ACTIVE" && !agent?.suspendedAt;
  const profileWord = submittedProfileReviewStatus === "APPROVED" ? "Approved" : submittedProfileReviewStatus === "REJECTED" ? "Rejected" : "In review";

  type StageState = "done" | "waiting" | "blocked" | "locked";
  const journey: Array<{ label: string; state: StageState; sub: string }> = [
    { label: "Hired", state: "done", sub: fmtLong(agent?.createdAt) || "Done" },
    {
      label: "Documents",
      state: docsApproved === docsTotal ? "done" : "waiting",
      sub: docsKnown ? `${docsApproved} of ${docsTotal} approved` : "Checking",
    },
    {
      label: "Profile",
      state: submittedProfileReviewStatus === "APPROVED" ? "done" : submittedProfileReviewStatus === "REJECTED" ? "blocked" : "waiting",
      sub: profileWord,
    },
    {
      label: "Partnerships",
      state: accommodationActive ? "done" : accommodationEligible ? "waiting" : "locked",
      sub: accommodationActive ? "Active" : accommodationEligible ? "Ready to activate" : "Locked",
    },
  ];
  const stagesDone = journey.filter((j) => j.state === "done").length;
  let leadingDone = 0;
  while (leadingDone < journey.length && journey[leadingDone].state === "done") leadingDone += 1;

  // The one thing an admin should do next, worked out from the state above
  const nextStep: { tone: "red" | "amber" | "teal" | "green"; title: string; text: string; action?: { label: string; run: () => void } } = isSuspended
    ? { tone: "red", title: "Account suspended", text: "The operator can't take tours. Restore the account once the issue is resolved.", action: { label: "Restore account", run: requestRestore } }
    : docsKnown && docsAwaitingReview > 0
      ? { tone: "amber", title: `Review ${docsAwaitingReview} uploaded ${docsAwaitingReview === 1 ? "document" : "documents"}`, text: "Uploaded and waiting for your approval.", action: { label: "Open documents", run: () => setTab("documents") } }
      : submittedProfileReviewStatus !== "APPROVED" && submittedProfileReviewStatus !== "REJECTED"
        ? { tone: "amber", title: "Review the submitted profile", text: "Approving it moves the operator toward hotel partnerships.", action: { label: "Review profile", run: () => setTab("profile") } }
        : docsKnown && docsMissing > 0
          ? { tone: "amber", title: `${docsMissing} ${docsMissing === 1 ? "document is" : "documents are"} missing`, text: "Ask the operator to upload the rest.", action: { label: "Send a reminder", run: () => {
            const missing = docRows.filter((r) => r.state === "MISSING").map((r) => r.label);
            setTab("overview");
            setNotificationSubject("Documents still needed to verify your company");
            setNotificationMessage(`We still need ${missing.join(", ")} to finish verifying your tour company on NoLSAF. Please upload ${missing.length === 1 ? "it" : "them"} from Documents in your account.`);
            setNotificationDestination("documents");
            setNotificationSent(null);
            setShowNotificationForm(true);
          } } }
          : submittedProfileReviewStatus === "REJECTED"
            ? { tone: "red", title: "Profile was rejected", text: "Waiting for the operator to fix it and resubmit.", action: { label: "View profile", run: () => setTab("profile") } }
            : !accommodationActive && accommodationEligible
              ? { tone: "teal", title: "Activate hotel partnerships", text: "Everything is approved. The operator can now partner with hotels.", action: { label: "Review and activate", run: () => { setTab("overview"); setAccommodationMessage(null); setShowAccommodationConfirmation(false); setAccommodationDetailOpen(true); } } }
              : !accommodationActive
                ? { tone: "amber", title: "Partnerships not ready", text: "Some requirements are still open.", action: { label: "See what is missing", run: () => { setTab("overview"); window.setTimeout(() => document.getElementById("hotel-partnerships")?.scrollIntoView({ behavior: "smooth", block: "center" }), 60); } } }
                : { tone: "green", title: "Fully onboarded", text: "Hired, documented, approved and partnering with hotels." };
  const NEXT_TONES = {
    red: { box: "border-red-200 bg-red-50", eyebrow: "text-red-700", title: "text-red-950", text: "text-red-800", button: "border-red-300 text-red-900 hover:bg-red-100" },
    amber: { box: "border-amber-200 bg-amber-50", eyebrow: "text-amber-700", title: "text-amber-950", text: "text-amber-800", button: "border-amber-300 text-amber-900 hover:bg-amber-100" },
    teal: { box: "border-emerald-200 bg-emerald-50", eyebrow: "text-emerald-700", title: "text-emerald-950", text: "text-emerald-800", button: "border-emerald-300 text-emerald-900 hover:bg-emerald-100" },
    green: { box: "border-emerald-200 bg-emerald-50", eyebrow: "text-emerald-700", title: "text-emerald-950", text: "text-emerald-800", button: "border-emerald-300 text-emerald-900 hover:bg-emerald-100" },
  } as const;
  const nextTone = NEXT_TONES[nextStep.tone];
  const displayName = niceCase(agent?.user.fullName || agent?.user.name) || `Tour Operator #${agent?.id ?? ""}`;
  const displayCompany = niceCase(companyName);
  const basedIn = uniquePlaces(physicalLocation, profileDistrict, profileRegion);

  // Submitted profile tab: review state, recorded change list and a quick count of what was sent.
  const reviewMeta = (submittedProfileRaw.review && typeof submittedProfileRaw.review === "object" ? submittedProfileRaw.review : {}) as Record<string, any>;
  const submittedOn = fmtLong(reviewMeta.submittedAt || submittedProfileRaw.submittedAt);
  const decidedOn = fmtLong(submittedProfileRaw.reviewedAt || reviewMeta.reviewedAt);
  const approvedOn = fmtLong(submittedProfileRaw.approvedAt);
  // public.agents.ts lists an operator only while the CURRENT status is APPROVED,
  // so an open review hides them from customers even if an older version was approved.
  const profileReview = submittedProfileReviewStatus === "APPROVED"
    ? { headline: "Approved and live", sub: `${decidedOn ? `Approved ${decidedOn}. ` : ""}This is the version customers see.`, tone: { border: "border-emerald-200", band: "bg-emerald-50/60", eyebrow: "text-emerald-700" } }
    : submittedProfileReviewStatus === "REJECTED"
      ? { headline: "Returned to the operator", sub: `${decidedOn ? `Returned ${decidedOn}. ` : ""}Hidden from customers until they fix it and you approve.`, tone: { border: "border-rose-200", band: "bg-rose-50/60", eyebrow: "text-rose-700" } }
      : { headline: "Waiting for your review", sub: `${submittedOn ? `Submitted ${submittedOn}. ` : ""}${approvedOn ? `Approved before on ${approvedOn}, but hidden from customers until you approve this version.` : "Hidden from customers until you approve."}`, tone: { border: "border-amber-200", band: "bg-amber-50/60", eyebrow: "text-amber-700" } };
  const recordedChanges = reviewMeta.changes && typeof reviewMeta.changes === "object" ? reviewMeta.changes as Record<string, any> : null;
  const profileChanges = recordedChanges
    ? (() => {
        const added = Array.isArray(recordedChanges.itemsAdded) ? recordedChanges.itemsAdded as Array<{ category: string; count: number; examples?: string[] }> : [];
        const removed = Array.isArray(recordedChanges.itemsRemoved) ? recordedChanges.itemsRemoved as Array<{ category: string; count: number; examples?: string[] }> : [];
        const modified = Array.isArray(recordedChanges.fieldsModified) ? (recordedChanges.fieldsModified as Array<{ field: string }>).map((f) => String(f.field)) : [];
        return { added, removed, modified, total: added.length + removed.length + modified.length };
      })()
    : null;
  const humanField = (key: string) => {
    const known: Record<string, string> = {
      packageItems: "Tour packages", classifiedPhotos: "Photos", operatingRegions: "Operating regions", tourismTypes: "Tourism types",
      services: "Services", addOns: "Add-ons", companyName: "Company name", description: "Description", physicalLocation: "Location",
      contactPhone: "Contact phone", contactEmail: "Contact email", vehicles: "Vehicles", languages: "Languages",
    };
    return known[key] || niceCase(key.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/_/g, " ").toLowerCase()).replace(/^./, (c) => c.toUpperCase());
  };
  const profilePhotos = (() => {
    const c = submittedProfileRaw.classifiedPhotos && typeof submittedProfileRaw.classifiedPhotos === "object" ? submittedProfileRaw.classifiedPhotos as Record<string, unknown> : {};
    return Object.values(c).reduce<number>((n, v) => n + stringList(v).filter((url) => !url.includes("/agent-documents/")).length, 0);
  })();
  const profilePackages = Array.isArray(submittedProfileRaw.packageItems) ? submittedProfileRaw.packageItems.length : 0;
  const profileServices = new Set([...stringList(submittedProfileRaw.services), ...stringList(submittedProfileRaw.addOns), ...stringList(submittedProfileRaw.tourismTypes)]).size;
  const profileGlance = [
    { label: "Photos", value: String(profilePhotos), empty: profilePhotos === 0 },
    { label: "Tour packages", value: String(profilePackages), empty: profilePackages === 0 },
    { label: "Services", value: String(profileServices), empty: profileServices === 0 },
    { label: "Regions", value: String(stringList(submittedProfileRaw.operatingRegions).length), empty: stringList(submittedProfileRaw.operatingRegions).length === 0 },
    { label: "Contact phone", value: String(submittedProfileRaw.contactPhone || "None"), empty: !submittedProfileRaw.contactPhone },
    { label: "Description", value: submittedProfileRaw.description ? `${String(submittedProfileRaw.description).trim().split(/\s+/).length} words` : "None", empty: !submittedProfileRaw.description },
  ];

  // Overview chips: tourism types and operating regions, de-duplicated.
  const splitList = (value: string) => Array.from(new Set(String(value || "").split(/[,/]/).map((s) => niceCase(s.trim())).filter((s) => s && s !== "-")));
  const tourismList = splitList(tourismTypes);
  const regionList = splitList(areaOfOperation);

  // What activation actually requires (lib/nrmsPartnerCapability.ts bridgeApprovedOperatorToAccommodation):
  // an active account, an approved profile and one approved document with a file. The
  // agency identity is NOT a prerequisite: activation creates and verifies it.
  const evidenceCount = Number(accommodationCapability?.approvedEvidenceCount || 0);
  const identity = accommodationCapability?.identity ?? null;
  const identityBlocked = Boolean(identity) && (String(identity?.status || "").toUpperCase() !== "ACTIVE" || String(identity?.verificationStatus || "").toUpperCase() === "REJECTED");
  const accessBlocked = ["SUSPENDED", "REVOKED"].includes(String(accommodationCapability?.status || "").toUpperCase());
  const partnershipChecks: Array<{ label: string; ok: boolean; detail: string; fix?: { label: string; run: () => void } }> = [
    {
      label: "Account active",
      ok: String(agent?.status || "").toUpperCase() === "ACTIVE" && !agent?.suspendedAt,
      detail: isSuspended ? "Suspended, restore it first" : String(agent?.status || "").toUpperCase() === "ACTIVE" ? "Active" : "Inactive",
    },
    {
      label: "Operator profile approved",
      ok: submittedProfileReviewStatus === "APPROVED",
      detail: submittedProfileReviewStatus === "APPROVED" ? "Approved" : submittedProfileReviewStatus === "REJECTED" ? "Returned, waiting for a resubmission" : "Waiting for your review",
      fix: submittedProfileReviewStatus === "APPROVED" ? undefined : { label: "Review profile", run: () => { setAccommodationDetailOpen(false); setTab("profile"); } },
    },
    {
      label: "Approved document on file",
      ok: evidenceCount > 0,
      detail: evidenceCount > 0 ? `${evidenceCount} approved ${evidenceCount === 1 ? "document" : "documents"}` : "Approve at least one uploaded document",
      fix: evidenceCount > 0 ? undefined : { label: "Open documents", run: () => { setAccommodationDetailOpen(false); setTab("documents"); } },
    },
  ];
  const checksDone = partnershipChecks.filter((c) => c.ok).length;
  // What activation will do with the agency identity, or why it cannot.
  const identityNote = accessBlocked
    ? { tone: "rose", text: "Partnership access was suspended or revoked before. It cannot be switched back on from here." }
    : identityBlocked
      ? { tone: "rose", text: "The existing agency identity is suspended or rejected and must be reviewed separately before activation." }
      : identity && String(identity.verificationStatus).toUpperCase() === "VERIFIED"
        ? { tone: "neutral", text: "Their agency identity is already verified and will be reused." }
        : identity
          ? { tone: "neutral", text: "Activation verifies their existing agency identity using the approved documents." }
          : { tone: "neutral", text: "Activation creates their agency identity from the approved company details and documents." };

  // Audit details arrive as text or as JSON; show the human parts only.
  const auditDetailText = (details: unknown) => {
    if (!details) return "";
    if (typeof details === "string") return details;
    if (typeof details === "object") {
      const d = details as Record<string, unknown>;
      const parts = [d.reason && `Reason: ${d.reason}`, d.notes && `Note: ${d.notes}`, d.caseRef && `Case ${d.caseRef}`].filter(Boolean);
      return parts.join(" · ");
    }
    return "";
  };

  // Tier climb, straight from the API's live promotion progress.
  const promo = agent?.promotionProgress;
  const tierIdx = tierAt(promo?.currentLevel || agent?.level);
  const tier = TIERS[tierIdx];
  const nextTier = promo?.nextLevel ? TIERS[tierAt(promo.nextLevel)] : null;
  const climbStep = 100 / (TIERS.length - 1);
  const climbPos = nextTier ? tierIdx * climbStep + (Math.min(100, Number(promo?.overallProgress || 0)) / 100) * climbStep : tierIdx * climbStep;
  // Commission as actually charged on paid bookings, which can differ from the configured rate.
  const effectiveRate = financialSummary.grossSum > 0 ? Math.round((financialSummary.commissionSum / financialSummary.grossSum) * 1000) / 10 : null;

  return (
    <div id="operator-detail" className="w-full min-w-0 space-y-4">
      {/* Preflight is disabled in this project; scope border-box so w-full pieces don't overflow */}
      <style>{`#operator-detail, #operator-detail * { box-sizing: border-box; }`}</style>
      {mounted && pageNotice && createPortal(
        <div role="alert" className="fixed bottom-4 right-4 z-[110] flex w-[calc(100vw-2rem)] max-w-sm items-start gap-3 rounded-xl border border-red-200 bg-white p-4 text-sm text-red-800 shadow-xl">
          <span className="min-w-0 flex-1">{pageNotice}</span>
          <button type="button" onClick={() => setPageNotice("")} aria-label="Dismiss message" className="shrink-0 rounded-md p-1 text-red-700 hover:bg-red-50">
            <X className="h-4 w-4" aria-hidden />
          </button>
        </div>,
        document.body,
      )}
      {mounted && agent && showRestoreConfirmation && createPortal(
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-neutral-950/60 p-4" role="presentation">
          <div role="alertdialog" aria-modal="true" aria-labelledby="restore-agent-title" aria-describedby="restore-agent-description" className="w-full max-w-md rounded-2xl border border-neutral-200 bg-white p-5 shadow-2xl sm:p-6">
            <div className="flex items-start gap-3">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700"><CheckCircle2 className="h-5 w-5" aria-hidden /></span>
              <div className="min-w-0">
                <h2 id="restore-agent-title" className="m-0 text-lg font-bold text-neutral-950">Restore tour operator?</h2>
                <p id="restore-agent-description" className="m-0 mt-2 text-sm leading-6 text-neutral-600">
                  Restore <strong className="break-words text-neutral-900">{displayName}</strong> and reinstate access to the tour operator account. This action is recorded in the audit trail.
                </p>
              </div>
            </div>
            {restoreError && <p role="alert" className="mt-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{restoreError}</p>}
            <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <button type="button" autoFocus onClick={() => setShowRestoreConfirmation(false)} disabled={actionLoading} className="rounded-lg border border-neutral-300 bg-white px-4 py-2.5 text-sm font-semibold text-neutral-700 hover:bg-neutral-50 disabled:opacity-50">Keep suspended</button>
              <button type="button" onClick={() => void restoreAgent()} disabled={actionLoading} className="rounded-lg bg-emerald-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-50">{actionLoading ? "Restoring..." : "Restore account"}</button>
            </div>
          </div>
        </div>,
        document.body,
      )}
      {loading ? (
        <AgentDetailSkeleton />
      ) : error || !agent ? (
        <div className="bg-red-50 rounded-xl border border-red-200 p-6 text-red-700">
          <div className="font-semibold">Failed to load tour operator details</div>
          <div className="mt-1 text-sm">{error || "Tour operator not found"}</div>
          <button
            type="button"
            onClick={() => void load()}
            className="mt-3 inline-flex items-center gap-2 rounded-lg border border-red-200 bg-white px-3 py-1.5 text-sm font-semibold"
          >
            <RefreshCw className="h-4 w-4" /> Retry
          </button>
        </div>
      ) : (
        <>
          {/* Identity band: who they are, and their climb toward the next tier */}
          <section className="relative overflow-hidden rounded-2xl bg-[#0b2420] text-white">
            <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(90%_120%_at_100%_0%,rgba(16,185,129,0.16)_0%,rgba(11,36,32,0)_60%)]" aria-hidden />
            <div className="relative grid min-w-0 gap-6 px-5 py-5 sm:px-6 sm:py-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,24rem)]">
              <div className="flex min-w-0 items-start gap-4">
                <div
                  className="relative h-16 w-16 shrink-0 overflow-hidden rounded-full bg-[#163a34]"
                  style={{ boxShadow: `0 0 0 2px #0b2420, 0 0 0 4px ${isSuspended ? "#fb7185" : tier.hex}` }}
                >
                  {agent.user.avatarUrl ? (
                    <Image src={agent.user.avatarUrl} alt="" fill unoptimized={/^https?:\/\//i.test(agent.user.avatarUrl)} className="object-cover" />
                  ) : (
                    <span className="flex h-full w-full items-center justify-center text-lg font-black text-emerald-200">{initials(agent.user.fullName || agent.user.name)}</span>
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <Link href="/admin/agents/tour-operators" className="inline-flex items-center gap-1 text-[11px] font-semibold text-white/45 no-underline transition hover:text-emerald-300">
                    <ArrowLeft className="h-3 w-3" aria-hidden /> Tour operators
                  </Link>
                  <h1 className="m-0 mt-1 break-words text-xl font-bold tracking-tight text-white sm:text-2xl">{displayName}</h1>
                  {displayCompany && displayCompany !== "-" && displayCompany !== displayName ? (
                    <p className="m-0 mt-0.5 break-words text-sm text-white/60">{displayCompany}</p>
                  ) : null}
                  <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[12px] text-white/55">
                    <span className="inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-[0.12em]" style={{ color: tier.hex, background: `${tier.hex}1f` }}>
                      <span className="h-1.5 w-1.5 rounded-full" style={{ background: tier.hex }} aria-hidden /> {tier.label}
                    </span>
                    {isSuspended ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-rose-500/15 px-2 py-0.5 text-[10px] font-bold text-rose-300"><Ban className="h-3 w-3" aria-hidden /> Suspended</span>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-emerald-300"><span className="h-1.5 w-1.5 rounded-full bg-emerald-400" aria-hidden /> {agent.isAvailable ? "Taking tours" : "Not taking tours"}</span>
                    )}
                    {basedIn ? <span className="inline-flex min-w-0 items-center gap-1"><MapPin className="h-3.5 w-3.5 shrink-0" aria-hidden /> {basedIn}</span> : null}
                    <span className="inline-flex items-center gap-1"><Calendar className="h-3.5 w-3.5 shrink-0" aria-hidden /> Joined {fmtLong(agent.createdAt)}</span>
                  </div>
                </div>
              </div>

              {/* The climb: where they sit on Bronze to Platinum, and what the next tier asks */}
              <div className="min-w-0 rounded-xl bg-white/[0.04] p-4 ring-1 ring-white/10">
                <div className="flex items-baseline justify-between gap-2">
                  <p className="m-0 text-[10px] font-bold uppercase tracking-[0.14em] text-white/45">Tier climb</p>
                  <p className="m-0 text-[11px] text-white/55">
                    {promo?.nextLevel ? (
                      <><span className="font-semibold tabular-nums" style={{ color: nextTier?.hex }}>{Math.round(promo.overallProgress)}%</span> to {nextTier?.label}</>
                    ) : promo ? "Top tier reached" : "No tier data"}
                  </p>
                </div>
                <div className="relative mt-4 h-1.5 rounded-full bg-white/10">
                  <span
                    className="absolute inset-y-0 left-0 rounded-full transition-all duration-700"
                    style={{ width: `${climbPos}%`, background: `linear-gradient(90deg, ${TIERS.map((t) => t.hex).join(", ")})`, opacity: 0.6 }}
                    aria-hidden
                  />
                  {TIERS.map((t, i) => (
                    <span
                      key={t.key}
                      className="absolute top-1/2 h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-solid"
                      style={{ left: `${(i / (TIERS.length - 1)) * 100}%`, borderColor: t.hex, background: i <= tierIdx ? t.hex : "#0b2420" }}
                      aria-hidden
                    />
                  ))}
                  <span
                    className="absolute top-1/2 grid h-6 w-6 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full bg-[#0b2420] text-[9px] font-bold text-white transition-all duration-700"
                    style={{ left: `${climbPos}%`, boxShadow: `0 0 0 2px ${tier.hex}` }}
                    title={`${displayName} on the climb`}
                  >
                    {initials(agent.user.fullName || agent.user.name)}
                  </span>
                </div>
                <div className="mt-2 flex justify-between text-[9px] font-bold uppercase tracking-[0.12em]">
                  {TIERS.map((t) => <span key={t.key} style={{ color: t.hex }}>{t.label}</span>)}
                </div>
                {promo?.nextLevel ? (
                  <dl className="m-0 mt-4 grid grid-cols-2 gap-x-4 gap-y-2.5">
                    {[
                      { label: "Completed tours", now: String(promo.currentTrips), need: String(promo.minTrips), pct: promo.tripsProgress },
                      { label: "NoLSAF commission", now: `$${Math.round(promo.currentRevenue).toLocaleString()}`, need: `$${Math.round(promo.minRevenue).toLocaleString()}`, pct: promo.revenueProgress },
                      { label: "Guest reviews", now: String(promo.currentReviews), need: String(promo.minReviews ?? 0), pct: promo.reviewsProgress },
                      { label: "Average rating", now: promo.currentRating != null ? promo.currentRating.toFixed(1) : "None", need: promo.minRating != null ? String(promo.minRating) : "0", pct: promo.ratingProgress },
                    ].map((c) => (
                      <div key={c.label} className="min-w-0">
                        <dt className="flex items-baseline justify-between gap-2 text-[11px] text-white/50">
                          <span className="truncate">{c.label}</span>
                          <span className="shrink-0 tabular-nums"><span className={c.pct >= 100 ? "font-semibold text-emerald-300" : "font-semibold text-white"}>{c.now}</span> / {c.need}</span>
                        </dt>
                        <dd className="m-0 mt-1 h-1 overflow-hidden rounded-full bg-white/10">
                          <span className="block h-full rounded-full transition-all duration-700" style={{ width: `${Math.min(100, c.pct)}%`, background: c.pct >= 100 ? "#34d399" : nextTier?.hex }} />
                        </dd>
                      </div>
                    ))}
                  </dl>
                ) : null}
              </div>
            </div>
          </section>

          {/* Onboarding and the next action, side by side */}
          <section className="grid min-w-0 overflow-hidden rounded-2xl border border-solid border-neutral-200 bg-white lg:grid-cols-[minmax(0,1fr)_20rem]">
            <ol className="relative m-0 grid list-none grid-cols-4 px-2 py-4 sm:px-5">
              <span className="absolute left-[12.5%] right-[12.5%] top-[30px] h-0.5 rounded-full bg-neutral-200" aria-hidden />
              <span
                className="absolute left-[12.5%] top-[30px] h-0.5 rounded-full bg-emerald-600 transition-all duration-500"
                style={{ width: `${(Math.max(0, leadingDone - 1) / (journey.length - 1)) * 75}%` }}
                aria-hidden
              />
              {journey.map((stage) => (
                <li key={stage.label} className="relative flex min-w-0 flex-col items-center px-1 text-center">
                  <span
                    className={[
                      "inline-flex h-7 w-7 items-center justify-center rounded-full",
                      stage.state === "done" ? "bg-emerald-600 text-white" : "",
                      stage.state === "waiting" ? "border-2 border-solid border-amber-400 bg-amber-50 text-amber-700" : "",
                      stage.state === "blocked" ? "border-2 border-solid border-red-300 bg-red-50 text-red-600" : "",
                      stage.state === "locked" ? "border-2 border-solid border-neutral-200 bg-white text-neutral-400" : "",
                    ].join(" ")}
                  >
                    {stage.state === "done" ? <Check className="h-4 w-4" strokeWidth={3} aria-hidden /> : stage.state === "waiting" ? <Clock className="h-3.5 w-3.5" aria-hidden /> : stage.state === "blocked" ? <X className="h-3.5 w-3.5" aria-hidden /> : <Lock className="h-3.5 w-3.5" aria-hidden />}
                  </span>
                  <span className="mt-1.5 text-[12px] font-bold text-neutral-800">{stage.label}</span>
                  <span className={`text-[11px] leading-tight ${stage.state === "waiting" ? "text-amber-700" : stage.state === "blocked" ? "text-red-600" : "text-neutral-400"}`}>{stage.sub}</span>
                </li>
              ))}
            </ol>
            <div className={`flex min-w-0 flex-col justify-center border-0 border-t border-solid border-neutral-100 p-4 lg:border-l lg:border-t-0 ${nextTone.box}`}>
              <p className={`m-0 text-[10px] font-bold uppercase tracking-[0.12em] ${nextTone.eyebrow}`}>{nextStep.tone === "green" ? "Status" : `Next step · ${stagesDone} of ${journey.length} done`}</p>
              <p className={`m-0 mt-1 text-[14px] font-bold leading-snug ${nextTone.title}`}>{nextStep.title}</p>
              <p className={`m-0 mt-0.5 text-[12px] leading-snug ${nextTone.text}`}>{nextStep.text}</p>
              {nextStep.action ? (
                <button
                  type="button"
                  onClick={nextStep.action.run}
                  className={`mt-2.5 inline-flex cursor-pointer items-center gap-1.5 self-start rounded-lg border border-solid bg-white px-3 py-1.5 text-[12px] font-bold transition ${nextTone.button}`}
                >
                  {nextStep.action.label} <ArrowRight className="h-3.5 w-3.5" aria-hidden />
                </button>
              ) : null}
            </div>
          </section>

          {/* Money: paid bookings only; unpaid bookings are counted apart */}
          <section aria-label="Money" className="grid min-w-0 grid-cols-2 gap-px overflow-hidden rounded-2xl border border-solid border-neutral-200 bg-neutral-200 lg:grid-cols-5">
            {[
              { label: "Paid bookings", value: String(financialSummary.paidCount), sub: "Guest paid, not cancelled", tone: "text-neutral-950" },
              { label: "Collected", value: fmtMoney(financialSummary.grossSum, financialCurrency), sub: "Gross from paid bookings", tone: "text-neutral-950" },
              { label: "NoLSAF commission", value: fmtMoney(financialSummary.commissionSum, financialCurrency), sub: effectiveRate != null ? `${effectiveRate}% of collected` : `${financialSummary.commissionPercent}% configured`, tone: "text-neutral-950" },
              { label: "Net to operator", value: fmtMoney(financialSummary.netSum, financialCurrency), sub: `${fmtMoney(financialSummary.disbursedSum ?? 0, financialCurrency)} paid out`, tone: "text-emerald-700" },
              { label: "Awaiting payment", value: String(financialSummary.awaitingCount ?? 0), sub: financialSummary.awaitingCount ? `${fmtMoney(financialSummary.awaitingGross ?? 0, financialCurrency)} not yet paid` : "Nothing outstanding", tone: financialSummary.awaitingCount ? "text-amber-600" : "text-neutral-400" },
            ].map((m) => (
              <div key={m.label} className="min-w-0 bg-white px-4 py-3 last:col-span-2 lg:last:col-span-1">
                <p className="m-0 text-[11px] font-semibold text-neutral-500">{m.label}</p>
                <p className={`m-0 mt-1 break-words text-lg font-black tabular-nums tracking-tight ${m.tone}`}>{m.value}</p>
                <p className="m-0 mt-0.5 truncate text-[11px] text-neutral-400">{m.sub}</p>
              </div>
            ))}
          </section>
          {/* Sections */}
          <nav aria-label="Operator sections" className="flex gap-1 overflow-x-auto rounded-2xl border border-solid border-neutral-200 bg-white px-2 shadow-[0_12px_35px_-32px_rgba(15,23,42,0.4)]">
            {[
              { key: "overview", label: "Overview" } as { key: string; label: string; badge?: string; dot?: boolean },
              { key: "documents", label: "Documents", badge: docsKnown ? `${docsApproved}/${docsTotal}` : "" },
              { key: "notes", label: "Notes" },
              { key: "profile", label: "Submitted profile", dot: submittedProfileReviewStatus !== "APPROVED" },
              { key: "bookings", label: "Bookings" },
              { key: "behaviour", label: "Behaviour" },
            ].map((item: { key: string; label: string; badge?: string; dot?: boolean }) => {
              const active = tab === (item.key as typeof tab);
              return (
                <button
                  key={item.key}
                  type="button"
                  aria-current={active ? "page" : undefined}
                  onClick={() => setTab(item.key as typeof tab)}
                  className={`shrink-0 cursor-pointer border-0 border-b-2 border-solid bg-transparent px-3.5 py-3 text-[13px] font-bold transition ${active ? "border-emerald-700 text-emerald-800" : "border-transparent text-neutral-500 hover:text-neutral-800"}`}
                >
                  {item.label}
                  {item.badge ? <span className="ml-1.5 rounded-full bg-neutral-100 px-1.5 py-px text-[10px] font-bold tabular-nums text-neutral-500">{item.badge}</span> : null}
                  {item.dot ? <span className="ml-1.5 inline-block h-1.5 w-1.5 rounded-full bg-amber-500 align-middle" aria-label="Needs review" /> : null}
                </button>
              );
            })}
          </nav>

          {tab === "overview" ? (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_22rem]">
            {/* Company dossier, from the operator's submitted profile */}
            <section className="min-w-0 self-start overflow-hidden rounded-2xl border border-solid border-neutral-200 bg-white">
              <div className="px-5 pb-4 pt-5">
                <p className="m-0 text-[11px] font-semibold uppercase tracking-[0.1em] text-neutral-500">Company</p>
                <h2 className="m-0 mt-1 break-words text-lg font-bold tracking-tight text-neutral-950">{displayCompany && displayCompany !== "-" ? displayCompany : "Company name not provided"}</h2>
                {tourismList.length || regionList.length ? (
                  <div className="mt-3 flex flex-wrap gap-1.5">
                    {tourismList.map((t) => (
                      <span key={`t-${t}`} className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-800">{t}</span>
                    ))}
                    {regionList.map((r) => (
                      <span key={`r-${r}`} className="inline-flex items-center gap-1 rounded-full bg-neutral-100 px-2.5 py-0.5 text-[11px] font-semibold text-neutral-600"><MapPin className="h-3 w-3" aria-hidden /> {r}</span>
                    ))}
                  </div>
                ) : null}
              </div>

              <dl className="m-0 grid grid-cols-1 gap-px border-0 border-y border-solid border-neutral-100 bg-neutral-100 sm:grid-cols-2">
                {[
                  { label: "Email", value: profileEmail, href: profileEmail && profileEmail !== "-" ? `mailto:${profileEmail}` : undefined },
                  { label: "Phone", value: profilePhone, href: profilePhone && profilePhone !== "-" ? `tel:${profilePhone}` : undefined },
                  { label: "Based in", value: basedIn },
                  { label: "Experience", value: agent.yearsOfExperience != null ? `${agent.yearsOfExperience} ${Number(agent.yearsOfExperience) === 1 ? "year" : "years"}` : "" },
                  { label: "Languages", value: (agent.languages ?? []).map((l) => niceCase(l)).join(", ") },
                  { label: "Request load", value: `${agent.currentActiveRequests ?? 0} of ${agent.maxActiveRequests ?? 0} active` },
                ].map((f) => {
                  const empty = !f.value || f.value === "-";
                  return (
                    <div key={f.label} className="min-w-0 bg-white px-5 py-3">
                      <dt className="text-[11px] text-neutral-500">{f.label}</dt>
                      <dd className="m-0 mt-0.5 break-words text-[13px] font-semibold text-neutral-900">
                        {empty ? <span className="font-medium text-neutral-400">Not provided</span> : f.href ? <a href={f.href} className="text-emerald-700 no-underline hover:underline">{f.value}</a> : f.value}
                      </dd>
                    </div>
                  );
                })}
              </dl>

              <div className="px-5 py-4">
                <p className="m-0 text-[11px] font-semibold uppercase tracking-[0.1em] text-neutral-500">About the company</p>
                <p className={`m-0 mt-1.5 whitespace-pre-line text-[13px] leading-6 ${profileDescription && profileDescription !== "-" ? "text-neutral-700" : "text-neutral-400"}`}>
                  {profileDescription && profileDescription !== "-" ? profileDescription : "The operator has not written a description yet."}
                </p>
              </div>
            </section>

            <div className="min-w-0 space-y-4">
              {/* While suspended, the reason sits where the admin will look first */}
              {isSuspended ? (
                <section className="rounded-2xl border border-solid border-rose-200 bg-rose-50/70 p-4">
                  <p className="m-0 flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.1em] text-rose-700"><Ban className="h-3.5 w-3.5" aria-hidden /> Suspended{agent.suspendedAt ? ` ${fmtLong(agent.suspendedAt)}` : ""}</p>
                  <p className="m-0 mt-1.5 text-[13px] leading-5 text-rose-950">{agent.suspensionReason || "No reason was recorded."}</p>
                  <button type="button" onClick={requestRestore} className="mt-3 inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border-0 bg-emerald-700 px-3 text-xs font-semibold text-white hover:bg-emerald-800">
                    <CheckCircle2 className="h-3.5 w-3.5" aria-hidden /> Restore account
                  </button>
                </section>
              ) : null}

              {/* Hotel partnerships: what activation needs, the fix for each gap, then one action */}
              <section id="hotel-partnerships" className="min-w-0 scroll-mt-24 overflow-hidden rounded-2xl border border-solid border-neutral-200 bg-white">
                <div className="flex items-center justify-between gap-3 px-4 pb-1 pt-4">
                  <p className="m-0 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.1em] text-neutral-500"><Handshake className="h-3.5 w-3.5 text-[#02665e]" aria-hidden /> Hotel partnerships</p>
                  <span className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[10px] font-bold ${accommodationActive ? "bg-emerald-50 text-emerald-700" : accommodationEligible ? "bg-amber-50 text-amber-700" : "bg-neutral-100 text-neutral-500"}`}>
                    <span className={`h-1.5 w-1.5 rounded-full ${accommodationActive ? "bg-emerald-500" : accommodationEligible ? "bg-amber-500" : "bg-neutral-400"}`} aria-hidden />
                    {accommodationActive ? "Active" : accommodationEligible ? "Ready to activate" : `${checksDone} of ${partnershipChecks.length} ready`}
                  </span>
                </div>
                <p className="m-0 px-4 pb-2 text-[11px] text-neutral-400">Lets this operator book hotels on NoLSAF. Each hotel still approves them separately.</p>

                {accommodationActive ? (
                  <div className="mx-4 mb-3 rounded-xl bg-emerald-50 px-3 py-2.5 text-xs text-emerald-900">
                    <span className="font-semibold">Active since {fmtLong(accommodationCapability?.grantedAt) || "activation"}.</span>
                    {accommodationCapability?.expiresAt ? <span className="block text-[11px] text-emerald-800">Runs until {fmtLong(accommodationCapability.expiresAt)}.</span> : null}
                  </div>
                ) : (
                  <ul className="m-0 list-none px-4">
                    {partnershipChecks.map((c) => (
                      <li key={c.label} className="flex items-center gap-2.5 border-0 border-b border-solid border-neutral-100 py-2.5 last:border-b-0">
                        <span className={`grid h-5 w-5 shrink-0 place-items-center rounded-full ${c.ok ? "bg-emerald-600 text-white" : "border-2 border-solid border-neutral-200 bg-white text-transparent"}`} aria-hidden>
                          {c.ok ? <Check className="h-3 w-3" strokeWidth={3} /> : null}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className={`block text-[13px] font-semibold ${c.ok ? "text-neutral-800" : "text-neutral-900"}`}>{c.label}</span>
                          <span className={`block text-[11px] ${c.ok ? "text-neutral-400" : "text-amber-700"}`}>{c.detail}</span>
                        </span>
                        {!c.ok && c.fix ? (
                          <button type="button" onClick={c.fix.run} className="shrink-0 cursor-pointer border-0 bg-transparent p-0 text-[11px] font-semibold text-[#02665e] hover:underline">{c.fix.label}</button>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                )}

                {!accommodationActive ? (
                  <p className={`m-0 mx-4 mt-1 rounded-lg px-3 py-2 text-[11px] leading-snug ${identityNote.tone === "rose" ? "bg-rose-50 text-rose-800" : "bg-neutral-50 text-neutral-500"}`}>{identityNote.text}</p>
                ) : null}

                <div className="px-4 pb-4 pt-3">
                  {accommodationActive ? (
                    <button type="button" onClick={() => setAccommodationDetailOpen(true)} className="inline-flex h-9 w-full cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-solid border-neutral-200 bg-white text-xs font-semibold text-neutral-700 transition hover:bg-neutral-50">
                      <Eye className="h-3.5 w-3.5" aria-hidden /> Partnership details
                    </button>
                  ) : accommodationEligible ? (
                    <button type="button" onClick={() => { setAccommodationDetailOpen(true); setShowAccommodationForm(true); setShowAccommodationConfirmation(false); setAccommodationMessage(null); }} className="inline-flex h-9 w-full cursor-pointer items-center justify-center gap-1.5 rounded-lg border-0 bg-[#0b2420] text-xs font-semibold text-white transition hover:bg-[#12342f]">
                      <Handshake className="h-3.5 w-3.5" aria-hidden /> Activate partnerships
                    </button>
                  ) : (
                    <p className="m-0 text-center text-[11px] text-neutral-400">Activation unlocks once every step above is ready.</p>
                  )}
                </div>
              </section>
              {mounted && accommodationDetailOpen && createPortal(
                <div
                  id="accommodation-capability-modal"
                  className="fixed inset-0 z-[90] flex items-center justify-center bg-neutral-950/55 p-3 backdrop-blur-sm sm:p-6"
                  role="dialog"
                  aria-modal="true"
                  aria-labelledby="accommodation-capability-title"
                  onMouseDown={(event) => { if (event.target === event.currentTarget) closeAccommodationDetails(); }}
                >
                  <style>{`#accommodation-capability-modal, #accommodation-capability-modal * { box-sizing: border-box; }`}</style>
                  <div className="relative flex max-h-[90vh] w-full max-w-md flex-col overflow-hidden rounded-2xl bg-white shadow-[0_32px_100px_-24px_rgba(0,0,0,.55)]">
                    <div className="flex shrink-0 items-start justify-between gap-3 border-0 border-b border-solid border-neutral-100 px-5 py-4">
                      <div className="min-w-0">
                        <p className="m-0 text-[11px] font-semibold uppercase tracking-[0.1em] text-neutral-500">Hotel partnerships</p>
                        <h2 id="accommodation-capability-title" className="m-0 mt-0.5 truncate text-base font-bold text-neutral-950">{accommodationActive ? displayCompany : `Activate for ${displayCompany}`}</h2>
                      </div>
                      <button type="button" onClick={closeAccommodationDetails} aria-disabled={accommodationLoading} className="grid h-8 w-8 shrink-0 cursor-pointer place-items-center rounded-lg border border-solid border-neutral-200 bg-white text-neutral-500 hover:bg-neutral-50 aria-disabled:pointer-events-none aria-disabled:opacity-50" aria-label="Close"><X className="h-4 w-4" /></button>
                    </div>

                    <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
                      {accommodationActive ? (
                        <dl className="m-0 space-y-2 text-xs">
                          <div className="flex justify-between gap-3"><dt className="text-neutral-500">Status</dt><dd className="m-0 font-semibold text-emerald-700">Active</dd></div>
                          <div className="flex justify-between gap-3"><dt className="text-neutral-500">Granted</dt><dd className="m-0 font-semibold text-neutral-900">{fmtLong(accommodationCapability?.grantedAt) || "Not recorded"}</dd></div>
                          <div className="flex justify-between gap-3"><dt className="text-neutral-500">Runs until</dt><dd className="m-0 font-semibold text-neutral-900">{fmtLong(accommodationCapability?.expiresAt) || "No end date"}</dd></div>
                          <div className="flex justify-between gap-3"><dt className="text-neutral-500">Agency identity</dt><dd className="m-0 font-semibold text-neutral-900">{niceCase(String(identity?.verificationStatus || "Not created").replace(/_/g, " "))}</dd></div>
                          <div className="flex justify-between gap-3"><dt className="text-neutral-500">Approved documents</dt><dd className="m-0 font-semibold tabular-nums text-neutral-900">{evidenceCount}</dd></div>
                          <p className="m-0 border-0 border-t border-solid border-neutral-100 pt-3 text-[11px] text-neutral-500">Each hotel relationship is approved separately in NRMS. Activating this did not connect any hotel.</p>
                        </dl>
                      ) : (
                        <>
                          <p className="m-0 text-xs leading-5 text-neutral-600">
                            This lets the operator partner with hotels using the KYC they already passed. No hotel is connected automatically. Each hotel still approves them.
                          </p>
                          <p className="m-0 mt-3 rounded-lg bg-neutral-50 px-3 py-2 text-[11px] text-neutral-600">{identityNote.text}</p>

                          {showAccommodationConfirmation ? (
                            <div className="mt-4 rounded-xl border border-solid border-amber-200 bg-amber-50/60 p-3.5">
                              <p className="m-0 text-xs font-semibold text-amber-950">Confirm activation for {displayCompany}?</p>
                              <p className="m-0 mt-1 text-[11px] text-amber-900">This is written to the audit trail{accommodationReason.trim() ? " with your note" : ""}.</p>
                              {accommodationReason.trim() ? <p className="m-0 mt-2 whitespace-pre-wrap rounded-lg bg-white px-3 py-2 text-[11px] text-neutral-700">{accommodationReason.trim()}</p> : null}
                            </div>
                          ) : (
                            <div className="mt-4">
                              <label className="block text-[11px] font-semibold text-neutral-700" htmlFor="accommodation-activation-reason">
                                Internal note <span className="font-normal text-neutral-400">(optional)</span>
                              </label>
                              <textarea
                                id="accommodation-activation-reason"
                                value={accommodationReason}
                                onChange={(event) => setAccommodationReason(event.target.value.slice(0, 300))}
                                placeholder="Why this operator is cleared for hotel partnerships"
                                className="mt-1.5 block min-h-[72px] w-full resize-y rounded-lg border border-solid border-neutral-200 bg-white px-3 py-2 text-xs text-neutral-900 outline-none focus:border-emerald-400 focus:ring-2 focus:ring-emerald-100"
                              />
                            </div>
                          )}
                        </>
                      )}

                      {accommodationMessage ? (
                        <p role="status" className={`m-0 mt-3 rounded-lg px-3 py-2 text-[11px] leading-5 ${accommodationMessage.tone === "success" ? "bg-emerald-50 text-emerald-900" : "bg-rose-50 text-rose-800"}`}>
                          {accommodationMessage.text}
                        </p>
                      ) : null}
                    </div>

                    {!accommodationActive ? (
                      <div className="flex shrink-0 justify-end gap-2 border-0 border-t border-solid border-neutral-100 bg-neutral-50/70 px-5 py-3">
                        {showAccommodationConfirmation ? (
                          <>
                            <button type="button" onClick={() => setShowAccommodationConfirmation(false)} aria-disabled={accommodationLoading} className="h-9 cursor-pointer rounded-lg border border-solid border-neutral-200 bg-white px-3 text-xs font-semibold text-neutral-700 hover:bg-neutral-50 aria-disabled:pointer-events-none aria-disabled:opacity-50">Back</button>
                            <button type="button" onClick={() => void activateAccommodationCapability()} aria-disabled={accommodationLoading || !accommodationEligible} className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg border-0 bg-[#0b2420] px-3.5 text-xs font-semibold text-white hover:bg-[#12342f] aria-disabled:pointer-events-none aria-disabled:opacity-50">
                              <ShieldCheck className="h-3.5 w-3.5" aria-hidden /> {accommodationLoading ? "Activating" : "Activate now"}
                            </button>
                          </>
                        ) : (
                          <>
                            <button type="button" onClick={closeAccommodationDetails} className="h-9 cursor-pointer rounded-lg border border-solid border-neutral-200 bg-white px-3 text-xs font-semibold text-neutral-700 hover:bg-neutral-50">Cancel</button>
                            <button type="button" onClick={() => { setShowAccommodationConfirmation(true); setAccommodationMessage(null); }} aria-disabled={!accommodationEligible} className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg border-0 bg-[#0b2420] px-3.5 text-xs font-semibold text-white hover:bg-[#12342f] aria-disabled:pointer-events-none aria-disabled:opacity-50">
                              Continue <ArrowRight className="h-3.5 w-3.5" aria-hidden />
                            </button>
                          </>
                        )}
                      </div>
                    ) : null}
                  </div>
                </div>,
                document.body
              )}

              {/* Account access: invited, link, password, sign-in, each with its date */}
              {agent.accountSetup ? (
                <AccountAccessCard
                  access={agent.accountSetup}
                  email={agent.user?.email ?? null}
                  sending={setupLinkSending}
                  result={setupLinkResult}
                  onResend={() => void resendSetupLink()}
                />
              ) : null}

              {/* Account actions: one row each, the form opens under its row */}
              <section className="min-w-0 overflow-hidden rounded-2xl border border-solid border-neutral-200 bg-white">
                <p className="m-0 px-4 pb-1 pt-4 text-[11px] font-semibold uppercase tracking-[0.1em] text-neutral-500">Account actions</p>
                <p className="m-0 px-4 pb-2 text-[11px] text-neutral-400">Every action here is written to the audit trail.</p>
                <div className="space-y-1 px-2 pb-2">
                  {/* Suspend or restore */}
                  {isSuspended ? (
                    <button type="button" onClick={requestRestore} aria-disabled={actionLoading} className="group flex w-full cursor-pointer items-center gap-3 rounded-lg border-0 bg-transparent px-2 py-2 text-left transition hover:bg-emerald-50/60 aria-disabled:pointer-events-none aria-disabled:opacity-50">
                      <span className="grid h-8 w-8 shrink-0 place-items-center rounded-md bg-emerald-50 text-emerald-700"><CheckCircle2 className="h-4 w-4" aria-hidden /></span>
                      <span className="min-w-0 flex-1"><span className="block text-[13px] font-semibold text-neutral-900">Restore account</span><span className="block text-[11px] text-neutral-500">Reinstates access and emails the operator</span></span>
                      <ChevronRight className="h-4 w-4 shrink-0 text-neutral-300" aria-hidden />
                    </button>
                  ) : (
                    <div>
                      <button type="button" onClick={() => (showSuspendForm ? cancelSuspend() : handleSuspendClick())} aria-expanded={showSuspendForm} className="group flex w-full cursor-pointer items-center gap-3 rounded-lg border-0 bg-transparent px-2 py-2 text-left transition hover:bg-rose-50/60">
                        <span className="grid h-8 w-8 shrink-0 place-items-center rounded-md bg-rose-50 text-rose-600"><Ban className="h-4 w-4" aria-hidden /></span>
                        <span className="min-w-0 flex-1"><span className="block text-[13px] font-semibold text-rose-700">Suspend operator</span><span className="block text-[11px] text-neutral-500">Signs them out and stops new tours</span></span>
                        <ChevronRight className={`h-4 w-4 shrink-0 text-neutral-300 transition ${showSuspendForm ? "rotate-90" : ""}`} aria-hidden />
                      </button>
                      {showSuspendForm ? (
                        <div className="mx-2 mb-2 mt-1 space-y-2 rounded-xl bg-rose-50/70 p-3">
                          <label htmlFor="suspend-reason" className="block text-[11px] font-semibold text-rose-900">Reason for suspension</label>
                          <textarea
                            id="suspend-reason"
                            maxLength={1000}
                            className="block min-h-[88px] w-full resize-y rounded-lg border border-solid border-rose-200 bg-white px-3 py-2 text-xs text-neutral-900 outline-none focus:border-rose-400 focus:ring-2 focus:ring-rose-100"
                            placeholder="Say clearly what happened. The operator reads this in the suspension email."
                            value={suspendReason}
                            onChange={(e) => setSuspendReason(e.target.value)}
                          />
                          <p className="m-0 flex justify-between gap-2 text-[11px] text-rose-800/80">
                            <span>They are signed out and emailed the notice automatically.</span>
                            <span className="shrink-0 tabular-nums">{suspendReason.trim().length < 10 ? `${10 - suspendReason.trim().length} more` : `${suspendReason.trim().length}/1000`}</span>
                          </p>
                          <div className="flex gap-2">
                            <button
                              type="button"
                              onClick={() => void suspendAgent()}
                              aria-disabled={actionLoading || suspendReason.trim().length < 10}
                              className="inline-flex h-8 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-lg border-0 bg-rose-600 px-3 text-xs font-semibold text-white hover:bg-rose-700 aria-disabled:pointer-events-none aria-disabled:opacity-50"
                            >
                              <Ban className="h-3.5 w-3.5" aria-hidden /> {actionLoading ? "Suspending" : "Confirm suspension"}
                            </button>
                            <button type="button" onClick={cancelSuspend} aria-label="Cancel suspension" className="grid h-8 w-8 shrink-0 cursor-pointer place-items-center rounded-lg border border-solid border-rose-200 bg-white text-rose-700 hover:bg-rose-50"><X className="h-4 w-4" /></button>
                          </div>
                        </div>
                      ) : null}
                    </div>
                  )}

                  {/* Printable, sealed record of everything this operator did */}
                  <Link
                    href={recordHref("agent", agent.id, { suffix: "/statement" })}
                    className="group flex w-full items-center gap-3 rounded-lg px-2 py-2 text-left no-underline transition hover:bg-neutral-50"
                  >
                    <span className="grid h-8 w-8 shrink-0 place-items-center rounded-md bg-[#02665e]/[0.08] text-[#02665e]"><Printer className="h-4 w-4" aria-hidden /></span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-[13px] font-semibold text-neutral-900">Operator statement</span>
                      <span className="block text-[11px] text-neutral-500">Sales, payouts, cases and behaviour, ready to print</span>
                    </span>
                    <ChevronRight className="h-4 w-4 shrink-0 text-neutral-300" aria-hidden />
                  </Link>

                  {/* Read-only support session */}
                  <div>
                    <button
                      type="button"
                      onClick={() => (showImpersonateForm ? cancelImpersonate() : handleImpersonateClick())}
                      aria-expanded={showImpersonateForm}
                      aria-disabled={!canImpersonateTourAgent}
                      className="group flex w-full cursor-pointer items-center gap-3 rounded-lg border-0 bg-transparent px-2 py-2 text-left transition hover:bg-neutral-50 aria-disabled:pointer-events-none aria-disabled:opacity-50"
                    >
                      <span className="grid h-8 w-8 shrink-0 place-items-center rounded-md bg-[#02665e]/[0.08] text-[#02665e]"><ShieldCheck className="h-4 w-4" aria-hidden /></span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-[13px] font-semibold text-neutral-900">Read-only support session</span>
                        <span className="block text-[11px] text-neutral-500">{canImpersonateTourAgent ? "See their workspace for 10 minutes" : `Needs an active account, this one is ${isSuspended ? "suspended" : String(agent.status || "inactive").toLowerCase()}`}</span>
                      </span>
                      <ChevronRight className={`h-4 w-4 shrink-0 text-neutral-300 transition ${showImpersonateForm ? "rotate-90" : ""}`} aria-hidden />
                    </button>
                    {showImpersonateForm ? (
                      <div className="mx-2 mb-2 mt-1 space-y-2 rounded-xl bg-neutral-50 p-3">
                        <label htmlFor="impersonate-reason" className="block text-[11px] font-semibold text-neutral-800">Why do you need to see their workspace?</label>
                        <textarea
                          id="impersonate-reason"
                          className="block min-h-[72px] w-full resize-y rounded-lg border border-solid border-neutral-200 bg-white px-3 py-2 text-xs text-neutral-900 outline-none focus:border-emerald-400 focus:ring-2 focus:ring-emerald-100"
                          placeholder="For example: operator reports their payout page is empty."
                          value={impersonateReason}
                          onChange={(e) => { setImpersonateReason(e.target.value); setImpersonateError(""); }}
                        />
                        <p className="m-0 text-[11px] text-neutral-500">Read-only, ends after 10 minutes, and is logged with your reason.</p>
                        {impersonateError ? <p role="alert" className="m-0 rounded-lg bg-rose-50 px-3 py-2 text-[11px] font-medium text-rose-800">{impersonateError}</p> : null}
                        <div className="flex gap-2">
                          <button
                            type="button"
                            onClick={() => void confirmImpersonate()}
                            aria-disabled={actionLoading || !canImpersonateTourAgent || impersonateReason.trim().length < 10}
                            className="inline-flex h-8 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-lg border-0 bg-[#0b2420] px-3 text-xs font-semibold text-white hover:bg-[#12342f] aria-disabled:pointer-events-none aria-disabled:opacity-50"
                          >
                            <ShieldCheck className="h-3.5 w-3.5" aria-hidden /> {actionLoading ? "Starting" : "Start session"}
                          </button>
                          <button type="button" onClick={cancelImpersonate} aria-label="Cancel support session" className="grid h-8 w-8 shrink-0 cursor-pointer place-items-center rounded-lg border border-solid border-neutral-200 bg-white text-neutral-500 hover:bg-neutral-100"><X className="h-4 w-4" /></button>
                        </div>
                      </div>
                    ) : null}
                  </div>

                  {/* In-app message */}
                  <div>
                    <button type="button" onClick={handleNotificationToggle} aria-expanded={showNotificationForm} className="group flex w-full cursor-pointer items-center gap-3 rounded-lg border-0 bg-transparent px-2 py-2 text-left transition hover:bg-neutral-50">
                      <span className="grid h-8 w-8 shrink-0 place-items-center rounded-md bg-[#02665e]/[0.08] text-[#02665e]"><Bell className="h-4 w-4" aria-hidden /></span>
                      <span className="min-w-0 flex-1"><span className="block text-[13px] font-semibold text-neutral-900">Send an in-app message</span><span className="block text-[11px] text-neutral-500">Lands in their notification inbox</span></span>
                      <ChevronRight className={`h-4 w-4 shrink-0 text-neutral-300 transition ${showNotificationForm ? "rotate-90" : ""}`} aria-hidden />
                    </button>
                    {notificationSent && !showNotificationForm ? (
                      <p role="status" className="m-0 mx-2 mb-2 flex items-start gap-2 rounded-xl bg-emerald-50 px-3 py-2 text-xs text-emerald-900">
                        <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" aria-hidden />
                        <span>Sent to the operator&apos;s notifications: <span className="font-semibold">{notificationSent}</span></span>
                      </p>
                    ) : null}
                    {showNotificationForm ? (
                      <div className="mx-2 mb-2 mt-1 space-y-2 rounded-xl bg-neutral-50 p-3">
                        <div>
                          <label htmlFor="notify-title" className="mb-1 block text-[11px] font-semibold text-neutral-800">Title</label>
                          <input
                            id="notify-title"
                            type="text"
                            maxLength={120}
                            className="block min-h-8 w-full rounded-lg border border-solid border-neutral-200 bg-white px-3 text-xs text-neutral-900 outline-none focus:border-emerald-400 focus:ring-2 focus:ring-emerald-100"
                            placeholder="What is this about?"
                            value={notificationSubject}
                            onChange={(e) => setNotificationSubject(e.target.value)}
                          />
                        </div>
                        <div>
                          <label htmlFor="notify-message" className="mb-1 block text-[11px] font-semibold text-neutral-800">Message</label>
                          <textarea
                            id="notify-message"
                            maxLength={2000}
                            className="block min-h-[88px] w-full resize-y rounded-lg border border-solid border-neutral-200 bg-white px-3 py-2 text-xs text-neutral-900 outline-none focus:border-emerald-400 focus:ring-2 focus:ring-emerald-100"
                            placeholder="Write the message the operator will read"
                            value={notificationMessage}
                            onChange={(e) => setNotificationMessage(e.target.value)}
                          />
                        </div>
                        <p className="m-0 text-[11px] text-neutral-500">
                          {notificationDestination === "documents" ? "Includes an \"Upload documents\" button to their Documents page. " : ""}No email is sent.
                        </p>
                        <div className="flex gap-2">
                          <button
                            type="button"
                            onClick={() => void sendNotification()}
                            aria-disabled={sendingNotification || notificationSubject.trim().length < 3 || notificationMessage.trim().length < 5}
                            className="inline-flex h-8 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-lg border-0 bg-[#0b2420] px-3 text-xs font-semibold text-white hover:bg-[#12342f] aria-disabled:pointer-events-none aria-disabled:opacity-50"
                          >
                            <Bell className="h-3.5 w-3.5" aria-hidden /> {sendingNotification ? "Sending" : "Send to inbox"}
                          </button>
                          <button type="button" onClick={() => { setShowNotificationForm(false); setNotificationDestination(null); }} aria-label="Cancel message" className="grid h-8 w-8 shrink-0 cursor-pointer place-items-center rounded-lg border border-solid border-neutral-200 bg-white text-neutral-500 hover:bg-neutral-100"><X className="h-4 w-4" /></button>
                        </div>
                      </div>
                    ) : null}
                  </div>
                </div>
              </section>

              {/* Audit trail */}
              <section className="min-w-0 overflow-hidden rounded-2xl border border-solid border-neutral-200 bg-white">
                <div className="flex items-center justify-between gap-2 px-4 pb-2 pt-4">
                  <p className="m-0 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.1em] text-neutral-500"><History className="h-3.5 w-3.5 text-[#02665e]" aria-hidden /> Audit trail</p>
                  {auditItems.length > 10 ? <span className="text-[11px] text-neutral-400">Latest 10 of {auditItems.length}</span> : null}
                </div>
                {auditLoading ? (
                  <p className="m-0 px-4 pb-5 pt-2 text-xs text-neutral-500">Loading history</p>
                ) : auditItems.length === 0 ? (
                  <p className="m-0 px-4 pb-5 pt-2 text-xs text-neutral-500">No admin actions on this account yet.</p>
                ) : (
                  <ol className="m-0 max-h-[420px] list-none overflow-y-auto px-4 pb-4 pt-1">
                    {auditItems.slice(0, 10).map((entry: any, idx: number) => {
                      const action = String(entry.action || "").toUpperCase();
                      const tone = action.includes("SUSPEND") ? "bg-rose-500" : action.includes("RESTORE") || action.includes("APPROVE") ? "bg-emerald-500" : action.includes("NOTIFY") ? "bg-sky-500" : "bg-neutral-300";
                      const detail = auditDetailText(entry.details);
                      return (
                        <li key={entry.id || idx} className="relative pb-3.5 pl-5 last:pb-0">
                          {idx < Math.min(auditItems.length, 10) - 1 ? <span className="absolute bottom-0 left-[4px] top-3 w-px bg-neutral-200" aria-hidden /> : null}
                          <span className={`absolute left-0 top-1.5 h-2.5 w-2.5 rounded-full ring-2 ring-white ${tone}`} aria-hidden />
                          <p className="m-0 text-[13px] font-semibold text-neutral-900">{formatAuditActionLabel(entry.action)}</p>
                          {detail ? <p className="m-0 mt-0.5 line-clamp-2 text-[11.5px] text-neutral-500">{detail}</p> : null}
                          <p className="m-0 mt-0.5 text-[11px] text-neutral-400">
                            {fmtLong(entry.createdAt)}, {new Date(entry.createdAt).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Africa/Dar_es_Salaam" })} EAT
                          </p>
                        </li>
                      );
                    })}
                  </ol>
                )}
              </section>
            </div>
          </div>
          ) : null}

          {tab === "documents" ? (
            <section className="min-w-0 overflow-hidden rounded-2xl border border-solid border-neutral-200 bg-white">
              {/* Checklist summary: one segment per required document */}
              <div className="flex flex-col gap-3 px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-5">
                <div className="min-w-0">
                  <p className="m-0 text-[11px] font-semibold uppercase tracking-[0.1em] text-neutral-500">Verification documents</p>
                  <p className="m-0 mt-1 text-lg font-bold tabular-nums text-neutral-900">
                    {docsApproved} of {docsTotal} approved
                  </p>
                  <p className="m-0 mt-0.5 text-xs text-neutral-500">The same five documents the operator is asked for in their account.</p>
                </div>
                <div className="min-w-0 sm:w-72">
                  <div className="flex gap-1" aria-hidden>
                    {docRows.map((row) => (
                      <span key={row.type} className={`h-2 flex-1 rounded-full ${DOC_STATE[row.state].bar}`} title={`${row.label}: ${DOC_STATE[row.state].label}`} />
                    ))}
                  </div>
                  <p className="m-0 mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-neutral-500">
                    {(["APPROVED", "PENDING", "REJECTED", "MISSING"] as const).map((s) => (
                      <span key={s} className="inline-flex items-center gap-1.5">
                        <span className={`h-2 w-2 rounded-full ${DOC_STATE[s].bar}`} aria-hidden />
                        {DOC_STATE[s].label} <span className="font-semibold tabular-nums text-neutral-800">{docRows.filter((r) => r.state === s).length}</span>
                      </span>
                    ))}
                  </p>
                </div>
              </div>

              {docsLoading && documents.length === 0 ? (
                <div className="border-0 border-t border-solid border-neutral-100 py-12 text-center text-sm text-neutral-500">Loading documents</div>
              ) : docsError ? (
                <div role="alert" className="m-4 rounded-xl border border-solid border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 sm:mx-5">{docsError}</div>
              ) : (
                <ul className="m-0 list-none p-0">
                  {docRows.map((row) => {
                    const st = DOC_STATE[row.state];
                    const doc = row.doc;
                    const busy = doc?.id != null && docActionLoadingId === doc.id;
                    const rejecting = doc?.id != null && rejectingDocId === doc.id;
                    const expiry = row.expiresOn ? daysUntil(row.expiresOn) : null;
                    return (
                      <li key={row.type} className="border-0 border-t border-solid border-neutral-100 px-4 py-3.5 sm:px-5">
                        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
                          <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-lg ${st.icon}`} aria-hidden>
                            {row.state === "APPROVED" ? <Check className="h-4 w-4" strokeWidth={3} /> : row.state === "REJECTED" ? <X className="h-4 w-4" /> : row.state === "PENDING" ? <Clock className="h-4 w-4" /> : <FileText className="h-4 w-4" />}
                          </span>
                          <div className="min-w-0 flex-1">
                            <p className="m-0 flex flex-wrap items-center gap-2 text-sm font-semibold text-neutral-900">
                              {row.label}
                              <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${st.pill}`}>{st.label}</span>
                            </p>
                            <p className="m-0 mt-0.5 text-[11px] text-neutral-500">
                              {!doc
                                ? DOC_TYPE_HINTS[row.type]
                                : row.state === "APPROVED"
                                  ? `Approved ${fmtLong(doc.updatedAt || doc.createdAt)}`
                                  : `Uploaded ${fmtLong(doc.createdAt)}`}
                              {expiry != null ? (
                                <span className={`ml-2 font-semibold ${expiry < 0 ? "text-rose-600" : expiry <= 60 ? "text-amber-600" : "text-neutral-500"}`}>
                                  {expiry < 0 ? `Expired ${fmtLong(row.expiresOn)}` : expiry <= 60 ? `Expires in ${expiry} ${expiry === 1 ? "day" : "days"}` : `Valid to ${fmtLong(row.expiresOn)}`}
                                </span>
                              ) : null}
                            </p>
                            {row.state === "REJECTED" && doc?.reason ? (
                              <p className="m-0 mt-1 text-[11px] text-rose-700">Returned: {doc.reason}</p>
                            ) : null}
                            {doc?.unsafeUrl ? (
                              <p className="m-0 mt-1 text-[11px] font-semibold text-amber-700">The file link is not from a trusted store, so it is hidden.</p>
                            ) : null}
                          </div>
                          <div className="flex shrink-0 flex-wrap items-center gap-2">
                            {doc?.url ? (
                              <a href={doc.url} target="_blank" rel="noopener noreferrer" className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-solid border-neutral-200 bg-white px-2.5 text-xs font-semibold text-neutral-700 no-underline hover:bg-neutral-50">
                                <Eye className="h-3.5 w-3.5" aria-hidden /> View
                              </a>
                            ) : null}
                            {doc?.id && row.state !== "APPROVED" ? (
                              <button
                                type="button"
                                onClick={() => void approveDocument(doc.id)}
                                aria-disabled={busy}
                                className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border-0 bg-emerald-700 px-2.5 text-xs font-semibold text-white hover:bg-emerald-800 aria-disabled:pointer-events-none aria-disabled:opacity-60"
                              >
                                <Check className="h-3.5 w-3.5" aria-hidden /> {busy && !rejecting ? "Approving" : "Approve"}
                              </button>
                            ) : null}
                            {doc?.id && row.state !== "REJECTED" && !rejecting ? (
                              <button
                                type="button"
                                onClick={() => { setRejectingDocId(doc.id); setRejectReason(""); }}
                                className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-solid border-rose-200 bg-white px-2.5 text-xs font-semibold text-rose-700 hover:bg-rose-50"
                              >
                                <X className="h-3.5 w-3.5" aria-hidden /> {row.state === "APPROVED" ? "Revoke" : "Return"}
                              </button>
                            ) : null}
                            {!doc ? (
                              <button
                                type="button"
                                onClick={() => {
                                  setTab("overview");
                                  setNotificationSubject(`Please upload your ${row.label}`);
                                  setNotificationMessage(`We still need your ${row.label} to finish verifying your tour company on NoLSAF. Please upload it from Documents in your account.`);
                                  setNotificationDestination("documents");
                                  setNotificationSent(null);
                                  setShowNotificationForm(true);
                                }}
                                className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-solid border-neutral-200 bg-white px-2.5 text-xs font-semibold text-neutral-700 hover:bg-neutral-50"
                              >
                                <Bell className="h-3.5 w-3.5" aria-hidden /> Ask to upload
                              </button>
                            ) : null}
                          </div>
                        </div>

                        {rejecting && doc?.id ? (
                          <div className="mt-3 rounded-xl bg-rose-50/70 p-3 sm:ml-12">
                            <label htmlFor={`reject-${doc.id}`} className="block text-[11px] font-semibold text-rose-900">What should the operator fix?</label>
                            <textarea
                              id={`reject-${doc.id}`}
                              value={rejectReason}
                              onChange={(e) => setRejectReason(e.target.value.slice(0, 2000))}
                              placeholder="For example: the licence is expired, please upload the renewed one."
                              className="mt-1.5 block min-h-[72px] w-full resize-y rounded-lg border border-solid border-rose-200 bg-white px-3 py-2 text-xs text-neutral-900 outline-none focus:border-rose-400 focus:ring-2 focus:ring-rose-100"
                            />
                            <div className="mt-2 flex justify-end gap-2">
                              <button type="button" onClick={() => { setRejectingDocId(null); setRejectReason(""); }} className="h-8 cursor-pointer rounded-lg border border-solid border-neutral-200 bg-white px-3 text-xs font-semibold text-neutral-700 hover:bg-neutral-50">Cancel</button>
                              <button
                                type="button"
                                onClick={() => void rejectDocument(doc.id)}
                                aria-disabled={busy || rejectReason.trim().length < 5}
                                className="h-8 cursor-pointer rounded-lg border-0 bg-rose-600 px-3 text-xs font-semibold text-white hover:bg-rose-700 aria-disabled:pointer-events-none aria-disabled:opacity-50"
                              >
                                {busy ? "Saving" : row.state === "APPROVED" ? "Revoke approval" : "Return to operator"}
                              </button>
                            </div>
                          </div>
                        ) : null}
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          ) : null}

          {tab === "notes" ? (
            <section className="min-w-0 overflow-hidden rounded-2xl border border-solid border-neutral-200 bg-white">
              <div className="flex items-center justify-between gap-2 px-5 pb-1 pt-4">
                <p className="m-0 text-[11px] font-semibold uppercase tracking-[0.1em] text-neutral-500">Team notes</p>
                <span className="text-[11px] text-neutral-400">{notesLoading && notes.length === 0 ? "Loading" : `${notes.length} ${notes.length === 1 ? "note" : "notes"}`}</span>
              </div>
              <p className="m-0 px-5 text-[11px] text-neutral-400">Only admins see these. The operator never does.</p>

              {/* Composer */}
              <div className="px-5 pb-4 pt-3">
                <div className="rounded-xl border border-solid border-neutral-200 bg-white transition focus-within:border-emerald-400 focus-within:ring-2 focus-within:ring-emerald-100">
                  <textarea
                    value={noteText}
                    onChange={(e) => setNoteText(e.target.value.slice(0, 4000))}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && (e.ctrlKey || e.metaKey) && noteText.trim() && !savingNote) {
                        e.preventDefault();
                        void addNote();
                      }
                    }}
                    aria-label="New note"
                    className="block min-h-[84px] w-full resize-y rounded-t-xl border-0 bg-transparent px-3.5 py-3 text-sm text-neutral-900 outline-none placeholder:text-neutral-400"
                    placeholder="What happened, what was decided, and what is next. For example: called the operator, renewed licence promised by Friday."
                  />
                  <div className="flex items-center justify-between gap-2 border-0 border-t border-solid border-neutral-100 px-3 py-2">
                    <span className="text-[11px] text-neutral-400">Ctrl + Enter to save{noteText.length > 3500 ? ` · ${4000 - noteText.length} left` : ""}</span>
                    <button
                      type="button"
                      onClick={() => void addNote()}
                      aria-disabled={savingNote || !noteText.trim()}
                      className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border-0 bg-[#0b2420] px-3 text-xs font-semibold text-white transition hover:bg-[#12342f] aria-disabled:pointer-events-none aria-disabled:opacity-40"
                    >
                      {savingNote ? "Saving" : "Add note"}
                    </button>
                  </div>
                </div>
              </div>

              {/* History */}
              {notesError ? (
                <div role="alert" className="mx-5 mb-4 rounded-xl border border-solid border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{notesError}</div>
              ) : notesLoading && notes.length === 0 ? (
                <p className="m-0 border-0 border-t border-solid border-neutral-100 px-5 py-8 text-center text-xs text-neutral-500">Loading notes</p>
              ) : notes.length === 0 ? (
                <div className="border-0 border-t border-solid border-neutral-100 px-6 py-10 text-center">
                  <span className="mx-auto inline-flex h-11 w-11 items-center justify-center rounded-2xl bg-[#0b2420] text-emerald-300"><FileText className="h-5 w-5" aria-hidden /></span>
                  <p className="m-0 mt-3 text-sm font-semibold text-neutral-800">No notes yet</p>
                  <p className="m-0 mt-1 text-xs text-neutral-500">Calls, promises and decisions about this operator belong here, so the next admin has the context.</p>
                </div>
              ) : (
                <ol className="m-0 list-none border-0 border-t border-solid border-neutral-100 px-5 py-4">
                  {notes.map((n, idx) => {
                    const author = n.admin?.fullName || n.admin?.name || n.admin?.email || "An admin";
                    return (
                      <li key={n.id} className="relative flex gap-3 pb-5 last:pb-0">
                        {idx < notes.length - 1 ? <span className="absolute bottom-0 left-[15px] top-9 w-px bg-neutral-200" aria-hidden /> : null}
                        <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-[#0b2420] text-[10px] font-bold text-emerald-200" aria-hidden>{initials(author)}</span>
                        <div className="min-w-0 flex-1">
                          <p className="m-0 flex flex-wrap items-baseline gap-x-2 text-xs">
                            <span className="font-semibold text-neutral-900">{niceCase(author)}</span>
                            <span className="text-neutral-400">
                              {new Date(n.createdAt).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Africa/Dar_es_Salaam" })} EAT
                            </span>
                          </p>
                          <p className="m-0 mt-1 whitespace-pre-wrap break-words text-[13px] leading-6 text-neutral-700">{n.text}</p>
                        </div>
                      </li>
                    );
                  })}
                  {notes.length >= 50 ? <li className="pt-3 text-center text-[11px] text-neutral-400">Showing the latest 50 notes.</li> : null}
                </ol>
              )}
            </section>
          ) : null}

          {tab === "profile" ? (
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_26rem]">
              <div className="min-w-0 space-y-4">
                {/* Decision: where the review stands and what customers see meanwhile */}
                <section className={`min-w-0 overflow-hidden rounded-2xl border border-solid ${profileReview.tone.border} bg-white`}>
                  <div className={`flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:justify-between ${profileReview.tone.band}`}>
                    <div className="min-w-0">
                      <p className={`m-0 text-[11px] font-bold uppercase tracking-[0.1em] ${profileReview.tone.eyebrow}`}>Profile review</p>
                      <p className="m-0 mt-1 text-base font-bold text-neutral-950">{profileReview.headline}</p>
                      <p className="m-0 mt-0.5 text-xs text-neutral-600">{profileReview.sub}</p>
                    </div>
                    <Link
                      href={submittedProfileReviewHref}
                      className="inline-flex h-9 shrink-0 items-center justify-center gap-1.5 self-start rounded-lg bg-[#0b2420] px-3.5 text-xs font-semibold text-white no-underline transition hover:bg-[#12342f] sm:self-auto"
                    >
                      {submittedProfileReviewStatus === "APPROVED" || submittedProfileReviewStatus === "REJECTED" ? "Open full profile" : "Open and decide"} <ArrowRight className="h-3.5 w-3.5" aria-hidden />
                    </Link>
                  </div>
                  {submittedProfileReviewNote ? (
                    <p className="m-0 border-0 border-t border-solid border-neutral-100 px-5 py-3 text-xs text-neutral-700">
                      <span className="font-semibold text-neutral-900">{submittedProfileReviewStatus === "REJECTED" ? "Reason given to the operator: " : "Review note: "}</span>{submittedProfileReviewNote}
                    </p>
                  ) : null}
                  <p className="m-0 flex items-start gap-2 border-0 border-t border-solid border-neutral-100 px-5 py-3 text-[11px] text-neutral-500">
                    <ShieldCheck className="mt-px h-3.5 w-3.5 shrink-0 text-[#02665e]" aria-hidden />
                    <span>Decisions are made on the full profile page. Rejecting needs a reason the operator will read, and every decision is written to the audit trail.</span>
                  </p>
                </section>

                {/* What changed in this submission, as recorded when the operator submitted */}
                <section className="min-w-0 overflow-hidden rounded-2xl border border-solid border-neutral-200 bg-white">
                  <div className="flex items-center justify-between gap-2 px-5 pb-2 pt-4">
                    <p className="m-0 text-[11px] font-semibold uppercase tracking-[0.1em] text-neutral-500">What changed</p>
                    {profileChanges ? <span className="text-[11px] text-neutral-400">{profileChanges.total} {profileChanges.total === 1 ? "change" : "changes"}</span> : null}
                  </div>
                  {!profileChanges ? (
                    <p className="m-0 px-5 pb-4 text-xs text-neutral-500">
                      {submittedProfileReviewStatus === "PENDING" ? "This submission did not record a change list." : "Change details are cleared once a decision is made. They return with the operator's next submission."}
                    </p>
                  ) : profileChanges.total === 0 ? (
                    <p className="m-0 px-5 pb-4 text-xs text-neutral-500">Submitted again with no differences from the last version.</p>
                  ) : (
                    <ul className="m-0 list-none px-5 pb-3">
                      {profileChanges.added.map((c) => (
                        <li key={`a-${c.category}`} className="flex items-start gap-2.5 border-0 border-b border-solid border-neutral-100 py-2 last:border-b-0">
                          <span className="mt-0.5 rounded bg-emerald-50 px-1.5 text-[10px] font-bold text-emerald-700">+{c.count}</span>
                          <span className="min-w-0 text-xs text-neutral-700"><span className="font-semibold text-neutral-900">{humanField(c.category)}</span> added{c.examples?.length ? <span className="text-neutral-500">: {c.examples.slice(0, 3).join(", ")}</span> : null}</span>
                        </li>
                      ))}
                      {profileChanges.removed.map((c) => (
                        <li key={`r-${c.category}`} className="flex items-start gap-2.5 border-0 border-b border-solid border-neutral-100 py-2 last:border-b-0">
                          <span className="mt-0.5 rounded bg-rose-50 px-1.5 text-[10px] font-bold text-rose-700">-{c.count}</span>
                          <span className="min-w-0 text-xs text-neutral-700"><span className="font-semibold text-neutral-900">{humanField(c.category)}</span> removed{c.examples?.length ? <span className="text-neutral-500">: {c.examples.slice(0, 3).join(", ")}</span> : null}</span>
                        </li>
                      ))}
                      {profileChanges.modified.length ? (
                        <li className="flex items-start gap-2.5 py-2">
                          <span className="mt-0.5 rounded bg-sky-50 px-1.5 text-[10px] font-bold text-sky-700">Edit</span>
                          <span className="min-w-0 text-xs text-neutral-700">{profileChanges.modified.map((f) => humanField(f)).join(", ")}</span>
                        </li>
                      ) : null}
                    </ul>
                  )}
                </section>

                {/* The submission at a glance */}
                <section className="min-w-0 overflow-hidden rounded-2xl border border-solid border-neutral-200 bg-white">
                  <p className="m-0 px-5 pb-2 pt-4 text-[11px] font-semibold uppercase tracking-[0.1em] text-neutral-500">In this submission</p>
                  <dl className="m-0 grid grid-cols-2 gap-px border-0 border-t border-solid border-neutral-100 bg-neutral-100 sm:grid-cols-3">
                    {profileGlance.map((f) => (
                      <div key={f.label} className="min-w-0 bg-white px-5 py-3">
                        <dt className="text-[11px] text-neutral-500">{f.label}</dt>
                        <dd className={`m-0 mt-0.5 truncate text-sm font-bold tabular-nums ${f.empty ? "text-neutral-300" : "text-neutral-900"}`}>{f.value}</dd>
                      </div>
                    ))}
                  </dl>
                </section>
              </div>

              {/* How the card looks to customers */}
              <div className="min-w-0">
                <SubmittedProfileCard
                  profile={submittedProfileRaw}
                  reviewHref={submittedProfileReviewHref}
                  reviewStatus={submittedProfileReviewStatus}
                  commissionPercent={adminCommissionPercent}
                />
              </div>
            </div>
          ) : null}

          {tab === "behaviour" && agent?.id ? <OperatorBehaviourPanel agentId={agent.id} /> : null}

          {tab === "bookings" ? (
            <section className="min-w-0 overflow-hidden rounded-2xl border border-solid border-neutral-200 bg-white">
              <div className="flex flex-col gap-3 border-0 border-b border-solid border-neutral-100 px-4 py-3 sm:flex-row sm:items-center sm:px-5">
                <input
                  type="text"
                  placeholder="Search by booking code, guest or destination"
                  aria-label="Search tour bookings"
                  value={bookingSearch}
                  onChange={(e) => {
                    setBookingSearch(e.target.value);
                    setBookingPage(1);
                  }}
                  className="block min-h-9 w-full min-w-0 flex-1 rounded-lg border border-solid border-neutral-200 bg-white px-3 text-xs text-neutral-900 outline-none transition placeholder:text-neutral-400 hover:border-neutral-300 focus:border-emerald-400 focus:ring-2 focus:ring-emerald-100"
                />
                <div className="flex flex-wrap gap-1" role="group" aria-label="Filter bookings by state">
                  {["all", "new", "pending", "in_progress", "completed", "cancelled"].map((s) => {
                    const on = bookingStatus === s;
                    return (
                      <button
                        key={s}
                        type="button"
                        aria-pressed={on}
                        onClick={() => {
                          setBookingStatus(s);
                          setBookingPage(1);
                        }}
                        className={`h-8 cursor-pointer rounded-lg border border-solid px-2.5 text-[11px] font-semibold transition ${on ? "border-[#0b2420] bg-[#0b2420] text-white" : "border-neutral-200 bg-white text-neutral-600 hover:border-neutral-300"}`}
                      >
                        {s === "all" ? "All" : BOOKING_STATES[s.toUpperCase()]?.label ?? s}
                      </button>
                    );
                  })}
                </div>
              </div>

              {bookingsError && (
                <div role="alert" className="m-4 rounded-xl border border-solid border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 sm:mx-5">{bookingsError}</div>
              )}

              {bookingsLoading ? (
                <div className="py-14 text-center text-sm text-neutral-500">Loading tour bookings</div>
              ) : bookings.length > 0 ? (
                <>
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[960px] border-collapse text-left text-xs">
                      <thead>
                        <tr className="border-0 border-b border-solid border-neutral-100">
                          {([
                            ["id", "Booking", "left"],
                            ["guest", "Guest", "left"],
                            ["property", "Trip", "left"],
                            ["checkIn", "Dates", "left"],
                            ["amount", "Gross", "right"],
                            ["platformFee", "Commission", "right"],
                            ["operatorPayout", "To operator", "right"],
                            ["status", "State", "left"],
                          ] as const).map(([key, label, align]) => (
                            <th key={key} className={`px-3 py-2.5 first:pl-5 last:pr-5 ${align === "right" ? "text-right" : ""}`}>
                              <button type="button" onClick={() => handleBookingSortClick(key)} className="inline-flex cursor-pointer items-center gap-1 border-0 bg-transparent p-0 text-[10px] font-bold uppercase tracking-wide text-neutral-400 hover:text-neutral-700">
                                {label} {renderBookingSortIcon(key)}
                              </button>
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {sortedBookings.map((booking) => {
                          const state = BOOKING_STATES[String(booking.status).toUpperCase()] ?? { label: booking.status.replace(/_/g, " "), pill: "bg-neutral-100 text-neutral-600" };
                          const paid = String(booking.paymentStatus || "").toUpperCase() === "PAID";
                          return (
                            <tr key={booking.id} className="border-0 border-b border-solid border-neutral-100 transition hover:bg-emerald-50/40">
                              <td className="px-3 py-3 pl-5">
                                <span className="block font-mono text-[11px] font-semibold text-neutral-800">{booking.bookingCode || "No code"}</span>
                                <span className="block text-[11px] text-neutral-400">Booked {fmtLong(booking.createdAt)}</span>
                              </td>
                              <td className="px-3 py-3">
                                <span className="block font-semibold text-neutral-800">{booking.guestName}</span>
                                {booking.travelerCount ? <span className="block text-[11px] text-neutral-400">{booking.travelerCount} {booking.travelerCount === 1 ? "traveler" : "travelers"}</span> : null}
                              </td>
                              <td className="max-w-[220px] truncate px-3 py-3 text-neutral-700">{booking.property}</td>
                              <td className="whitespace-nowrap px-3 py-3 text-neutral-600">
                                {booking.checkIn ? fmtLong(booking.checkIn) : "Not set"}
                                {booking.checkOut ? <span className="block text-[11px] text-neutral-400">to {fmtLong(booking.checkOut)}</span> : null}
                              </td>
                              <td className="whitespace-nowrap px-3 py-3 text-right">
                                <span className="block font-semibold tabular-nums text-neutral-900">{fmtMoney(booking.amount, financialCurrency)}</span>
                                <span className={`block text-[11px] font-semibold ${paid ? "text-emerald-600" : "text-amber-600"}`}>{paid ? "Paid" : "Not paid"}</span>
                              </td>
                              <td className="whitespace-nowrap px-3 py-3 text-right tabular-nums text-neutral-600">{fmtMoney(booking.platformFee, financialCurrency)}</td>
                              <td className="whitespace-nowrap px-3 py-3 text-right">
                                <span className="block font-semibold tabular-nums text-emerald-700">{fmtMoney(booking.operatorPayout, financialCurrency)}</span>
                                {booking.payoutStatus ? <span className="block text-[11px] text-neutral-400">{niceCase(String(booking.payoutStatus).replace(/_/g, " "))}</span> : null}
                              </td>
                              <td className="px-3 py-3 pr-5">
                                <span className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-bold ${state.pill}`}>{state.label}</span>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                  <div className="flex items-center justify-between gap-2 px-4 py-3 text-xs text-neutral-500 sm:px-5">
                    <span>
                      Showing <span className="font-bold text-neutral-800">{(bookingPage - 1) * pageSize + 1} to {Math.min(bookingPage * pageSize, bookingTotal)}</span> of <span className="font-bold text-neutral-800">{bookingTotal}</span>
                    </span>
                    {bookingTotal > pageSize ? (
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => setBookingPage((p) => Math.max(1, p - 1))}
                          aria-disabled={bookingPage <= 1}
                          className="h-8 cursor-pointer rounded-lg border border-solid border-neutral-200 bg-white px-2.5 font-bold text-neutral-600 hover:bg-neutral-50 aria-disabled:pointer-events-none aria-disabled:opacity-40"
                        >
                          Prev
                        </button>
                        <button
                          type="button"
                          onClick={() => setBookingPage((p) => (p * pageSize < bookingTotal ? p + 1 : p))}
                          aria-disabled={bookingPage * pageSize >= bookingTotal}
                          className="h-8 cursor-pointer rounded-lg border border-solid border-neutral-200 bg-white px-2.5 font-bold text-neutral-600 hover:bg-neutral-50 aria-disabled:pointer-events-none aria-disabled:opacity-40"
                        >
                          Next
                        </button>
                      </div>
                    ) : null}
                  </div>
                </>
              ) : (
                <div className="px-6 py-14 text-center">
                  <span className="mx-auto inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-[#0b2420] text-emerald-300">
                    <Package className="h-5 w-5" />
                  </span>
                  <p className="m-0 mt-3 text-sm font-semibold text-neutral-800">{bookingStatus === "all" && !bookingSearch ? "No tour bookings yet" : "No bookings match"}</p>
                  <p className="m-0 mt-1 text-xs text-neutral-500">{bookingStatus === "all" && !bookingSearch ? "Bookings for this operator's tours will appear here." : "Try another state or search."}</p>
                </div>
              )}
            </section>
          ) : null}
        </>
      )}
    </div>
  );
}

function AgentDetailSkeleton() {
  return (
    <div className="space-y-6 animate-pulse" aria-label="Loading operator details">
      <div className="bg-white rounded-xl border border-gray-200 p-4 sm:p-6 shadow-sm">
        <div className="flex items-center gap-4">
          <div className="h-9 w-9 rounded-lg bg-gray-200" />
          <div className="h-10 w-10 rounded-lg bg-gray-200" />
          <div className="min-w-0 flex-1 space-y-2">
            <div className="h-6 w-56 rounded bg-gray-200" />
            <div className="h-4 w-36 rounded bg-gray-100" />
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 space-y-6">
          <div className="bg-white rounded-xl border border-gray-200 p-4 sm:p-6 shadow-sm">
            <div className="h-5 w-56 rounded bg-gray-200 mb-2" />
            <div className="h-4 w-72 rounded bg-gray-100 mb-6" />
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {Array.from({ length: 8 }).map((_, i) => (
                <div key={i} className="space-y-2">
                  <div className="h-3 w-24 rounded bg-gray-100" />
                  <div className="h-4 w-full rounded bg-gray-200" />
                </div>
              ))}
            </div>
            <div className="mt-5 h-24 w-full rounded-lg bg-gray-100" />
          </div>

          <div className="bg-white rounded-xl border border-gray-200 p-4 sm:p-6 shadow-sm">
            <div className="h-5 w-40 rounded bg-gray-200 mb-2" />
            <div className="h-4 w-60 rounded bg-gray-100 mb-5" />
            <div className="space-y-3">
              <div className="h-12 w-full rounded-lg bg-gray-100" />
              <div className="h-12 w-full rounded-lg bg-gray-100" />
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="h-16 w-full rounded-lg bg-gray-100" />
                <div className="h-16 w-full rounded-lg bg-gray-100" />
              </div>
            </div>
          </div>
        </div>

        <div className="space-y-6">
          <div className="bg-white rounded-xl border border-gray-200 p-4 sm:p-6 shadow-sm">
            <div className="h-5 w-36 rounded bg-gray-200 mb-4" />
            <div className="space-y-3">
              <div className="h-10 w-full rounded-lg bg-gray-100" />
              <div className="h-10 w-full rounded-lg bg-gray-100" />
              <div className="h-10 w-full rounded-lg bg-gray-100" />
            </div>
          </div>
          <div className="bg-white rounded-xl border border-gray-200 p-4 sm:p-6 shadow-sm">
            <div className="h-5 w-28 rounded bg-gray-200 mb-4" />
            <div className="space-y-2">
              <div className="h-4 w-full rounded bg-gray-100" />
              <div className="h-4 w-4/5 rounded bg-gray-100" />
              <div className="h-4 w-3/5 rounded bg-gray-100" />
            </div>
          </div>
        </div>
      </div>

      <div className="bg-white rounded-xl border border-gray-200 p-4">
        <div className="flex flex-wrap gap-2">
          {Array.from({ length: 5 }).map((_, i) => (
            <div key={i} className="h-10 w-32 rounded-full bg-gray-100" />
          ))}
        </div>
      </div>
    </div>
  );
}
