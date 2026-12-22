"use client";

import Image from "next/image";
import Link from "next/link";
import { Building2, Clock3, MapPin, Star, Ticket } from "lucide-react";
import VerifiedIcon from "./VerifiedIcon";
import { slugifyProfile } from "@/lib/profileSlug";

export type PublicTourPackageItem = {
  id?: string;
  name?: string;
  title?: string;
  destination?: string;
  category?: string;
  pricePerPerson?: string | number;
  price?: string | number;
  currency?: string;
  status?: string;
  duration?: string;
  durationDays?: number;
  nights?: number;
};

export type PublicTourOperatorProfile = {
  companyName?: string;
  physicalLocation?: string;
  businessAddress?: string;
  operatingRegions?: string[];
  contactPhone?: string;
  companyLogoUrl?: string;
  gallery?: string[];
  classifiedPhotos?: Record<string, string[]>;
  services?: string[];
  addOns?: string[];
  tourismTypes?: string[];
  specializations?: string[];
  packageItems?: PublicTourPackageItem[];
  commissionPercent?: string | number;
  tripConfidence?: {
    score?: number;
    averageRating?: number;
    totalRatings?: number;
    completedTimelines?: number;
    completedTravellers?: number;
    topFeeling?: string | null;
    recentWindowDays?: number;
    allTime?: {
      totalRatings?: number;
      completedTimelines?: number;
      completedTravellers?: number;
    };
  };
};

function toFiniteNumber(value: unknown): number | null {
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

/** "ARUSHA / MONDULI" and "arusha" both read as "Arusha". */
function tidyPlace(value: string): string {
  return value
    .split(/\s*\/\s*/)[0]
    .trim()
    .toLowerCase()
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

/** The entire card is one link to the operator. */
export default function PublicTourOperatorCard({
  agentId,
  agentPublicKey,
  profile,
  packages,
  commissionPercent,
}: {
  agentId: number;
  agentPublicKey: string;
  profile: PublicTourOperatorProfile;
  packages: PublicTourPackageItem[];
  commissionPercent?: number;
}) {
  const numericAgentId = Number(agentId);
  const hasValidAgentId = Number.isFinite(numericAgentId) && numericAgentId > 0;
  const companyName = profile.companyName || "Approved Tour Operator";

  // Lead with a photo that sells the trip: attractions, then the gallery,
  // then vehicles; office shots only as a last resort. Proof is never public.
  const classified = profile.classifiedPhotos || {};
  const photo = [
    ...(classified.attractions || []),
    ...(profile.gallery || []),
    ...(classified.vehicles || []),
    ...(classified.office || []),
  ].find((url) => Boolean(url) && !(classified.proof || []).includes(url)) || null;

  const profileCommission = toFiniteNumber((profile as any)?.commissionPercent);
  const effectiveCommissionPercent = Math.max(0, profileCommission ?? toFiniteNumber(commissionPercent) ?? 0);

  // The price a traveller pays (package price plus the NoLSAF commission).
  const priced = packages
    .map((pkg) => ({
      pkg,
      currency: String(pkg.currency || "USD").toUpperCase(),
      price: Number(pkg.pricePerPerson || pkg.price || 0) * (1 + effectiveCommissionPercent / 100),
    }))
    .filter((entry) => Number.isFinite(entry.price) && entry.price > 0);
  const cheapest = priced.reduce<(typeof priced)[number] | null>((low, entry) => (!low || entry.price < low.price ? entry : low), null);
  const leadPackage = cheapest?.pkg || packages[0] || null;
  const leadDays = leadPackage?.durationDays
    ? `${leadPackage.durationDays} day${leadPackage.durationDays === 1 ? "" : "s"}`
    : leadPackage?.duration || null;
  const packageCount = packages.length;

  const regions = (profile.operatingRegions || []).filter(Boolean).map(tidyPlace);
  const where = Array.from(new Set(regions)).slice(0, 2).join(", ")
    || (leadPackage?.destination ? tidyPlace(leadPackage.destination) : "")
    || tidyPlace(profile.physicalLocation || profile.businessAddress || "Tanzania");

  const hasPublicKey = /^[a-z0-9]{20,40}$/.test(agentPublicKey);
  const href = hasValidAgentId && hasPublicKey
    ? `/public/tour-packages/operators/${agentPublicKey}/${slugifyProfile(companyName)}`
    : null;

  const rating = Number(profile.tripConfidence?.averageRating || 0);
  const ratingCount = Number(profile.tripConfidence?.totalRatings || 0);
  const hasRating = rating > 0 && ratingCount > 0;

  const card = (
    <div
      className="flex h-full min-w-0 flex-col rounded-lg border border-solid border-slate-200 bg-white shadow-sm transition-shadow group-hover:shadow-[0_8px_24px_rgba(2,70,65,0.12)]"
    >
      {/* Title at top, rating beside it */}
      <div className="flex items-center justify-between gap-2 px-3 pt-3 sm:px-4 sm:pt-4">
        <div title={companyName} className="min-w-0 truncate text-[13px] font-semibold tracking-tight text-slate-900 sm:text-[14px] sm:leading-6">{companyName}</div>
        {hasRating ? (
          <span className="inline-flex flex-shrink-0 items-center gap-0.5 text-xs font-bold text-slate-800" aria-label={`Rated ${rating.toFixed(1)} of 5 from ${ratingCount} ratings`}>
            <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" aria-hidden />
            {rating.toFixed(1)}
          </span>
        ) : null}
      </div>

      {/* Inset square photo with the shared verified badge */}
      <div className="mt-2 px-3 sm:mt-3 sm:px-4">
        <div className="relative aspect-square overflow-hidden rounded-md bg-slate-100">
          {photo ? (
            <Image
              src={photo}
              alt={companyName}
              fill
              sizes="(min-width: 1280px) 25vw, (min-width: 1024px) 33vw, (min-width: 640px) 50vw, 100vw"
              className="object-cover motion-safe:transition-transform motion-safe:duration-500 motion-safe:group-hover:scale-[1.035]"
              unoptimized
            />
          ) : (
            <div className="absolute inset-0 flex items-center justify-center bg-[radial-gradient(circle_at_30%_20%,rgba(2,102,94,0.18),transparent_55%),linear-gradient(135deg,#f8fafc,#e2e8f0)]">
              <Building2 className="h-10 w-10 text-slate-400" aria-hidden />
            </div>
          )}
          <VerifiedIcon className="!bg-white/95" />
          <div className="absolute inset-x-0 bottom-0 flex items-end gap-1.5 bg-gradient-to-t from-[#002e2c]/95 via-[#002e2c]/60 to-transparent px-2.5 pb-2.5 pt-8 text-white">
            <MapPin size={14} className="mb-px shrink-0 text-[#a5f3d4]" aria-hidden />
            <span title={where} className="line-clamp-2 text-xs font-semibold leading-4">{where}</span>
          </div>
        </div>
      </div>

      {/* Duration belongs to the package whose price is shown. */}
      <div className="mt-2 flex flex-1 flex-col px-3 pb-3 sm:mt-3 sm:px-4 sm:pb-4">
        <div className="flex items-center justify-between gap-1.5">
          <div className="min-w-0">
            <div className="flex items-center gap-1 text-xs font-semibold text-[#02665e]">
              <Ticket className="h-3.5 w-3.5 shrink-0" aria-hidden />
              <span>{packageCount} {packageCount === 1 ? "tour" : "tours"}</span>
            </div>
            {leadDays ? (
              <div className="mt-1 flex items-center gap-1 text-xs text-slate-600">
                <Clock3 className="h-3.5 w-3.5 flex-shrink-0" aria-hidden />
                <span title={leadDays} className="truncate">{leadDays}</span>
              </div>
            ) : null}
          </div>
          <div className="shrink-0 text-right tabular-nums">
            {cheapest ? (
              <>
                <div className="text-[13px] font-bold text-slate-900">
                  {packageCount > 1 && <span className="mr-1 text-[11px] font-normal text-slate-600">From</span>}
                  <span className="text-[11px] font-semibold text-slate-600">{cheapest.currency}</span> {Math.round(cheapest.price).toLocaleString("en-US")}
                </div>
                <div className="text-[11px] text-slate-600">per person</div>
              </>
            ) : (
              <div className="text-xs font-semibold text-slate-600">Price on request</div>
            )}
          </div>
        </div>

        <div className="mt-auto pt-3">
          <span
            className={`inline-flex w-full items-center justify-center gap-2 rounded-md py-2 text-xs font-semibold leading-4 transition-colors sm:py-2.5 sm:text-[13px] sm:leading-5 ${
              href ? "bg-[#02665e] text-white group-hover:bg-[#014e47]" : "bg-slate-100 text-slate-400"
            }`}
          >
            {href ? "Book & Pay" : "Not available"}
          </span>
        </div>
      </div>
    </div>
  );

  return href ? (
    <Link
      href={href}
      className="group block h-full min-w-0 rounded-lg text-slate-900 no-underline hover:no-underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#02665e]"
      aria-label={`Book a tour with ${companyName}, ${where}${leadDays ? `, ${leadDays}` : ""}${cheapest ? `, from ${cheapest.currency} ${Math.round(cheapest.price).toLocaleString("en-US")} per person` : ""}`}
    >
      {card}
    </Link>
  ) : (
    <div className="h-full">{card}</div>
  );
}
