"use client";

import Link from "next/link";
import Image from "next/image";
import { BedDouble, CalendarDays, Moon, MapPin, ImageIcon, Star } from "lucide-react";
import { motion } from "framer-motion";

import VerifiedIcon from "./VerifiedIcon";
import { getPropertyCommission, calculatePriceWithCommission } from "../lib/priceUtils";
import { PriceDisplay } from "./PriceDisplay";
import { formatMoney } from "../lib/money";
import { sizeText } from "../lib/homeSizes";
import { stayArea, type AddressParts } from "../lib/stayAddress";
import { propertyDetailHref } from "../lib/propertyNavigation";
import { eventVenueDetailHref } from "../lib/publicEventVenue";
import { furnishingKind, type FurnishingCard } from "../lib/furnishingView";
import FurnitureLine from "./longStay/FurnitureLine";
import furnishingCss from "./longStay/furnishing.module.css";

export type PublicApprovedPropertyCardData = AddressParts & {
  id?: number;
  slug: string;
  title: string;
  location: string;
  primaryImage: string | null;
  basePrice: number | null;
  currency: string | null;
  monthly?: { monthlyRent: number; currency: string; inspected: boolean; furnishing?: FurnishingCard | null };
  stayView?: "night" | "month";
  rentalMode?: "NIGHTLY" | "LONG_STAY";
  longStay?: { monthlyRent: number; currency: string; inspected: boolean; furnishing?: FurnishingCard | null } | null;
  services?: any;
  type?: string;
  /** Bedrooms in each kind of unit let here; 0 is a private room. */
  bedroomSizes?: number[];
  /** The size searched for; the price is then that unit's. */
  matchedBedrooms?: number;
  /** Guest rating from visible reviews; null or missing when there are none. */
  rating?: { average: number; count: number } | null;
};

function PropertyCardImage({
  src,
  alt,
  priorityImage,
  unoptimized = false,
}: {
  src: string;
  alt: string;
  priorityImage: boolean;
  unoptimized?: boolean;
}) {
  if (/^data:image\//i.test(src)) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={src} alt={alt} className="h-full w-full object-cover transition-transform duration-500 ease-out group-hover:scale-[1.08]" loading={priorityImage ? "eager" : "lazy"} />;
  }

  return (
    <Image
      src={src}
      alt={alt}
      fill
      sizes="(min-width: 1280px) 25vw, (min-width: 1024px) 33vw, (min-width: 640px) 50vw, 100vw"
      className="object-cover transition-transform duration-500 ease-out group-hover:scale-[1.08]"
      loading={priorityImage ? "eager" : "lazy"}
      priority={priorityImage}
      unoptimized={unoptimized || src.includes("cloudinary")}
    />
  );
}

export default function PublicApprovedPropertyCard({
  p,
  systemCommission = 0,
  priorityImage = false,
  resultsHref,
  eventVenue,
  byTheMonth = false,
}: {
  p: PublicApprovedPropertyCardData;
  systemCommission?: number;
  priorityImage?: boolean;
  resultsHref?: string;
  /** In a list of long stays every card has room for its furniture. */
  byTheMonth?: boolean;
  eventVenue?: {
    fromPrice: number | null;
    space: string | undefined;
    capacity: number;
  };
}) {
  const monthlyView = p.stayView === "month" && !!p.monthly;
  const rent = monthlyView ? p.monthly : p.longStay;
  const detail = propertyDetailHref(p.slug, resultsHref);
  const href = eventVenue
    ? eventVenueDetailHref(p.slug, resultsHref)
    : monthlyView ? detail + (detail.includes("?") ? "&" : "?") + "rental=long-stay" : detail;
  const rating = p.rating && p.rating.count > 0 && p.rating.average > 0 ? p.rating : null;
  const isLongStay = monthlyView || p.rentalMode === "LONG_STAY";

  const furnishing = !eventVenue && isLongStay ? rent?.furnishing : null, kind = furnishingKind(furnishing?.kind);

  const size = eventVenue ? "" : sizeText(p.type, p.bedroomSizes, p.matchedBedrooms);

  const dualStay = !eventVenue && Boolean(p.monthly);
  const stayLabel = dualStay ? "Nightly and monthly stays available" : "Long stay";

  // Calculate final price with commission (TZS — money of record).
  const finalPrice = !eventVenue && !isLongStay && p.basePrice
    ? calculatePriceWithCommission(p.basePrice, getPropertyCommission(p, systemCommission))
    : null;

  const PhotoPlaceholder = () => (
    <div className="absolute inset-0">
      {/* Soft “photo-like” background so you can preview layout before Cloudinary */}
      <div className="absolute inset-0 bg-[radial-gradient(circle_at_30%_20%,rgba(2,102,94,0.18),transparent_55%),radial-gradient(circle_at_75%_85%,rgba(2,132,199,0.12),transparent_55%),linear-gradient(135deg,#f8fafc,#e2e8f0)]" />
      <div className="absolute inset-0 bg-gradient-to-t from-black/0 via-black/0 to-white/35" />
      <div className="absolute inset-0 shadow-[inset_0_0_0_1px_rgba(15,23,42,0.06)]" />
      <div className="absolute inset-0 flex flex-col items-center justify-center text-slate-700">
        <div className="h-12 w-12 rounded-2xl bg-white/85 border border-slate-200 shadow-sm flex items-center justify-center">
          <ImageIcon className="w-6 h-6 text-slate-500" aria-hidden />
        </div>
        <div className="mt-2 text-sm font-semibold">Photo preview</div>
        <div className="text-xs text-slate-500">Approved photos will appear here</div>
      </div>
    </div>
  );

  return (
    <Link href={href} className="group no-underline text-slate-900 block" aria-label={`View ${p.title}`}>
      <motion.div
        className="rounded-2xl border border-slate-200 bg-white shadow-sm"
        whileHover={{ y: -5, boxShadow: "0 16px 40px rgba(2,6,23,0.13)" }}
        transition={{ duration: 0.22, ease: [0.2, 0.8, 0.2, 1] }}
      >
        {/* Title at top */}
        <div className="px-3 pt-3 sm:px-4 sm:pt-4">
          <div className="text-sm sm:text-base font-bold text-slate-900 truncate">{p.title}</div>
        </div>

        {/* Image with padding and rounded corners */}
        <div className="px-3 mt-2 sm:px-4 sm:mt-3">
          <div className="relative aspect-square bg-slate-100 rounded-2xl overflow-hidden">
            {p.primaryImage ? (
              <PropertyCardImage src={p.primaryImage} alt={p.title} priorityImage={priorityImage} unoptimized={Boolean(eventVenue)} />
            ) : (
              <PhotoPlaceholder />
            )}

            {!eventVenue?.space && (isLongStay || dualStay) ? (
              <span
                role="img"
                aria-label={stayLabel}
                title={stayLabel}
                className="absolute left-2 top-2 inline-flex h-7 items-center justify-center gap-2 rounded-full bg-[#034d47]/95 px-2.5 text-white shadow-sm ring-1 ring-inset ring-white/20 sm:left-3 sm:top-3"
              >
                {dualStay && <Moon aria-hidden className="size-4 fill-white/15" />}
                <CalendarDays aria-hidden className="size-4" />
              </span>
            ) : eventVenue?.space ? (
              <span className="absolute left-2 top-2 rounded-md bg-[#064d46] px-2 py-1 text-[11px] font-semibold text-white sm:left-3 sm:top-3">
                {eventVenue.space}
              </span>
            ) : null}
            {!isLongStay || rent?.inspected ? <VerifiedIcon /> : null}
            {kind ? <span className={furnishingCss.tag} data-kind={kind.key}>{kind.name}</span> : null}
          </div>
        </div>

        {/* Location, price and action button */}
        <div className="px-3 pb-3 sm:px-4 sm:pb-4 mt-2 sm:mt-3">
          {/* Location with the price, then bedrooms and rating with "per night", so every card is the same height. */}
          {/* The price stands right of the place, which may take two lines. A phone's half-width card has no room for both, so the price drops below, still on the right. */}
          <div className="flex flex-col gap-0.5 sm:min-h-[30px] sm:flex-row sm:justify-between sm:gap-2">
            <div className="min-w-0 sm:flex-1">
              <div className="flex items-start gap-1 text-[11px] leading-[15px] text-slate-600">
                <MapPin className="h-3.5 w-3.5 flex-shrink-0" aria-hidden />
                <span className="line-clamp-1 min-w-0 sm:line-clamp-2" title={stayArea(p)}>{stayArea(p)}</span>
              </div>
            </div>
            <div className="flex-shrink-0 text-right leading-4">
              {eventVenue ? (
                <span className="text-sm font-bold text-slate-900">
                  {eventVenue.fromPrice === null ? "On request" : formatMoney(eventVenue.fromPrice, "TZS")}
                </span>
              ) : isLongStay ? (
                <span className="text-sm font-bold text-[#07574f]">
                  {rent ? formatMoney(rent.monthlyRent, rent.currency) : "–"}
                </span>
              ) : (
                <PriceDisplay amountTzs={finalPrice} className="text-sm font-bold text-slate-900" showNote={false} />
              )}
            </div>
          </div>
          <div className="flex min-h-[17px] items-center justify-between gap-1.5 leading-4">
            <div className="flex min-w-0 flex-1 items-center gap-2 text-[11px] text-slate-500 sm:text-[11.5px]">
              {size ? (
                <span className="flex min-w-0 items-center gap-1 font-semibold text-slate-900 sm:gap-1.5" title={size}>
                  <BedDouble className="h-3.5 w-3.5 flex-shrink-0 text-[#02665e]" aria-hidden />
                  <span className="truncate">{(rating ? size.replace(/ bedrooms?$/, "") : size).replace(" and ", ", ")}</span>
                </span>
              ) : null}
              {rating ? (
                <span
                  role="img"
                  className="flex flex-shrink-0 items-center gap-1"
                  aria-label={`Rated ${rating.average.toFixed(1)} out of 5 from ${rating.count} ${rating.count === 1 ? "review" : "reviews"}`}
                >
                  <Star className="h-3.5 w-3.5 flex-shrink-0 fill-amber-400 text-amber-400" aria-hidden />
                  <span className="font-bold text-slate-900">{rating.average.toFixed(1)}</span>
                  <span className="hidden sm:inline">({rating.count})</span>
                </span>
              ) : null}
              {!!eventVenue?.capacity && (
                <p className="m-0 truncate text-[11px] text-slate-500">{eventVenue.capacity} guests</p>
              )}
            </div>
            {(!eventVenue || eventVenue.fromPrice !== null) && <div className={`flex-shrink-0 text-right text-[11px] ${isLongStay ? "text-[#49746b]" : "text-slate-500"}`}>{eventVenue ? "starting price" : isLongStay ? "per month" : size && p.matchedBedrooms == null && (p.bedroomSizes?.length ?? 0) > 1 ? <>lowest<span className="hidden sm:inline"> per night</span></> : "per night"}</div>}
          </div>

          {/* The floor is kept when nothing is known, so the row of cards stays level. */}
          {byTheMonth && isLongStay ? <div className="min-h-[29px] sm:min-h-[34px]">{furnishing ? <FurnitureLine items={furnishing.items} className={furnishingCss.onCard} /> : null}</div> : null}

          <div className="mt-3">
            <span className="inline-flex items-center justify-center w-full rounded-xl bg-[#02665e] text-white py-2 sm:py-2.5 text-xs sm:text-sm font-semibold transition-colors group-hover:bg-[#014e47]">
              {eventVenue ? "View venue" : "View details"}
            </span>
          </div>
        </div>
      </motion.div>
    </Link>
  );
}
