"use client";

import { useEffect, useState, useCallback, useRef } from "react";
import Image from "next/image";
import Link from "next/link";
import apiClient from "@/lib/apiClient";
import { ownerPropertyRefOrId, useOwnerPropertyHref } from "@/lib/ownerPropertyRefs";
import OwnerPropertyView from "@/components/owner-property/OwnerPropertyView";
import { 
  MapPin,
  Star,
  Eye,
  Building2,
  BedDouble,
  CalendarCheck,
  CalendarRange,
  Moon,
  Search,
  MessageSquare,
  ImageIcon,
  ArrowRight,
  Pencil,
  Plus,
  ArrowUpRight,
  QrCode,
  PartyPopper,
  MoreHorizontal,
  Trees
} from "lucide-react";
import VerifiedIcon from "@/components/VerifiedIcon";
import MonthlyAddonDialog from "@/components/longStay/MonthlyAddonDialog";

// Use same-origin calls + secure httpOnly cookie session.
const api = apiClient;

type Property = {
  id: number;
  nrmsBookingKey: string;
  title: string;
  status: string;
  type: string | null;
  photos?: string[];
  regionName?: string | null;
  district?: string | null;
  city?: string | null;
  ward?: string | null;
  country?: string | null;
  basePrice?: number | null;
  monthlyStatus?: string | null;
  rentalMode?: "NIGHTLY" | "LONG_STAY";
  offersEventHire?: boolean;
  longStay?: { monthlyRent: number; currency: string; minTermMonths: number } | null;
  currency?: string;
  roomsSpec?: any[];
  hotelStar?: string | null;
  services?: any;
  slug?: string;
  tourismSiteId?: number | null;
  parkPlacement?: "INSIDE" | "NEARBY" | null;
  tourismSite?: {
    id: number;
    slug: string;
    name: string;
    country: string;
  } | null;
};

type ReviewsData = {
  averageRating: number;
  totalReviews: number;
  reviews?: any[];
};

function fmtMoney(amount: number | null | undefined, currency?: string | null) {
  if (amount == null || !Number.isFinite(Number(amount))) return "—";
  const cur = currency || "TZS";
  try {
    return new Intl.NumberFormat(undefined, { 
      style: "currency", 
      currency: cur, 
      maximumFractionDigits: 0 
    }).format(Number(amount));
  } catch {
    return `${cur} ${Number(amount).toLocaleString()}`;
  }
}

/** "MAKUBURI", "DAR-ES-SALAAM" and "Dar es Salaam" become one tidy, de-duplicated line */
function tidyLocation(parts: Array<string | null | undefined>): string {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of parts) {
    const text = String(raw || "").trim();
    if (!text) continue;
    const key = text.toLowerCase().replace(/[^a-z]/g, "");
    if (!key || seen.has(key)) continue;
    seen.add(key);
    const isShouting = text === text.toUpperCase();
    const pretty = isShouting
      ? text
          .toLowerCase()
          .replace(/-/g, " ")
          .replace(/\b(\w)/g, (c) => c.toUpperCase())
          .replace(/\bEs\b/g, "es")
      : text;
    out.push(pretty);
  }
  return out.join(", ");
}

function buildPropertySlug(title: string, publicKey: string): string {
  const base = String(title || "")
    .toLowerCase()
    .trim()
    .replace(/['"]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/(^-|-$)/g, "");
  return base ? `${base}-${publicKey}` : publicKey;
}

export default function ApprovedProps() {
  // Re-renders the edit links once the opaque references land.
  useOwnerPropertyHref();
  const [list, setList] = useState<Property[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedPropertyId, setSelectedPropertyId] = useState<number | null>(null);
  // The card whose extra actions (public page, sticker, events) are open.
  const [moreFor, setMoreFor] = useState<number | null>(null);
  // The nightly listing whose "Also rent monthly" popup is open (section 16).
  const [revision, setRevision] = useState(0);
  const [monthlyFor, setMonthlyFor] = useState<Property | null>(null);
  const [reviewsMap, setReviewsMap] = useState<Record<number, ReviewsData>>({});
  const [query, setQuery] = useState("");
  const loadingReviewsRef = useRef<Record<number, boolean>>({});

  function normalizeItems(payload: any): any[] {
    if (Array.isArray(payload)) return payload;
    if (Array.isArray(payload?.items)) return payload.items;
    if (Array.isArray(payload?.data?.items)) return payload.data.items;
    if (Array.isArray(payload?.data)) return payload.data;
    return [];
  }

  const loadReviewsForProperty = useCallback(async (propertyId: number) => {
    // Prevent duplicate concurrent fetches using a ref to track loading per property
    if (loadingReviewsRef.current[propertyId]) return;
    loadingReviewsRef.current[propertyId] = true;
    
    try {
      const response = await api.get(`/api/property-reviews/${propertyId}`);
      const data = response.data;
      
      setReviewsMap(prev => ({
        ...prev,
        [propertyId]: {
          averageRating: data.averageRating || 0,
          totalReviews: data.totalReviews || 0,
          reviews: data.reviews || [],
        },
      }));
    } catch (err) {
      // Silently fail - reviews are optional
      setReviewsMap(prev => ({
        ...prev,
        [propertyId]: {
          averageRating: 0,
          totalReviews: 0,
          reviews: [],
        },
      }));
    } finally {
      loadingReviewsRef.current[propertyId] = false;
    }
  }, []);

  useEffect(() => {
    let mounted = true;

    const timer = setTimeout(() => {
      if (!mounted) return;
    api.get<any>("/api/owner/properties/mine", { params: { status: "APPROVED" } })
      .then(r => {
        if (!mounted) return;
        const properties = normalizeItems(r.data);
          
          // Add slugs to properties
          const propertiesWithSlugs = properties.map((p: any) => ({
            ...p,
            slug: buildPropertySlug(p.title, p.nrmsBookingKey),
          }));
          
          setList(propertiesWithSlugs);
          
          // Load reviews for all properties
          propertiesWithSlugs.forEach((property: Property) => {
            loadReviewsForProperty(property.id);
          });
      })
      .catch(() => {
        if (!mounted) return;
        setList([]);
      })
      .finally(() => {
        if (!mounted) return;
        setLoading(false);
      });
    }, 100);

    return () => {
      mounted = false;
      clearTimeout(timer);
    };
  }, [loadReviewsForProperty, revision]);

  // If a property is selected, show PropertyPreview
  if (selectedPropertyId) {
    return (
      <OwnerPropertyView
        propertyId={selectedPropertyId}
        slug={list.find((p: any) => p.id === selectedPropertyId)?.slug ?? null}
        onBack={() => setSelectedPropertyId(null)}
        onUpdated={() => {
          // Reload properties after update
          api.get<any>("/api/owner/properties/mine", { params: { status: "APPROVED" } })
            .then(r => {
              const properties = normalizeItems(r.data);
              const propertiesWithSlugs = properties.map((p: any) => ({
                ...p,
                slug: buildPropertySlug(p.title, p.nrmsBookingKey),
              }));
              setList(propertiesWithSlugs);
            })
            .catch(() => {});
        }}
      />
    );
  }

  const shell = "w-full min-w-0 space-y-5 px-3 pb-12 sm:px-5 lg:px-6";
  const styles = `
    #owner-properties, #owner-properties * { box-sizing: border-box; }
    @keyframes op-shimmer { 0% { background-position: -400px 0 } 100% { background-position: 400px 0 } }
    #owner-properties .op-sk { background: linear-gradient(90deg, #eef2f1 0%, #f8faf9 40%, #eef2f1 80%); background-size: 800px 100%; animation: op-shimmer 1.3s linear infinite; }
    #owner-properties .op-sk-dark { background: linear-gradient(90deg, rgba(255,255,255,.06) 0%, rgba(255,255,255,.14) 40%, rgba(255,255,255,.06) 80%); background-size: 800px 100%; animation: op-shimmer 1.3s linear infinite; }
  `;

  if (loading) {
    return (
      <div id="owner-properties" className={shell} aria-busy="true" aria-label="Loading properties">
        <style>{styles}</style>
        <div className="rounded-lg bg-[#012a26] px-5 pb-6 pt-6 sm:px-8 sm:pt-7">
          <div className="space-y-2.5">
            <div className="op-sk-dark h-3 w-28 rounded-full" />
            <div className="op-sk-dark h-8 w-52 rounded-lg" />
          </div>
          <div className="mt-6 grid grid-cols-2 gap-3 lg:grid-cols-4">{[0, 1, 2, 3].map((i) => <div key={i} className="op-sk-dark h-[72px] rounded-lg" />)}</div>
        </div>
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">{[0, 1, 2].map((i) => <div key={i} className="op-sk h-[340px] rounded-lg" />)}</div>
      </div>
    );
  }

  if (list.length === 0) {
    return (
      <div id="owner-properties" className={shell}>
        <style>{styles}</style>
        <section className="grid overflow-hidden rounded-lg border border-solid border-slate-300/80 bg-white md:grid-cols-2">
          <div className="p-8">
            <span className="grid h-12 w-12 place-items-center rounded-lg bg-[#012a26] text-[#5eead4]">
              <Building2 className="h-6 w-6" aria-hidden />
            </span>
            <p className="m-0 mt-4 text-xl font-bold text-slate-900">No approved properties yet</p>
            <p className="m-0 mt-1.5 max-w-sm text-sm leading-relaxed text-slate-500">
              Submit your first listing and the NoLSAF team reviews it. Approvals usually take 1 to 2 business days.
            </p>
          </div>
          <div className="flex flex-col justify-center gap-2.5 border-0 border-t border-solid border-slate-200 bg-slate-50 p-8 md:border-l md:border-t-0">
            <Link href="/owner/properties/add" className="group inline-flex h-12 items-center justify-between gap-2 rounded-md bg-[#012a26] pl-5 pr-2 text-sm font-bold text-white no-underline transition hover:bg-[#02665e]">
              Add your property
              <span className="grid h-8 w-8 place-items-center rounded-lg bg-[#5eead4] text-[#012a26]"><Plus className="h-4 w-4" aria-hidden /></span>
            </Link>
            <Link href="/owner/properties/pending" className="inline-flex h-12 items-center justify-between gap-2 rounded-md border border-solid border-slate-300 bg-white px-5 text-sm font-semibold text-slate-700 no-underline hover:bg-slate-100">
              See pending submissions <ArrowRight className="h-4 w-4 text-slate-400" aria-hidden />
            </Link>
          </div>
        </section>
      </div>
    );
  }

  // Portfolio figures for the header.
  const totalBookings = list.reduce((t, p) => t + Number((p as any)._count?.bookings ?? 0), 0);
  const rated = list.map((p) => reviewsMap[p.id]).filter((r) => r && r.totalReviews > 0) as ReviewsData[];
  const totalReviews = rated.reduce((t, r) => t + r.totalReviews, 0);
  const avgRating = totalReviews > 0 ? rated.reduce((t, r) => t + r.averageRating * r.totalReviews, 0) / totalReviews : null;
  const q = query.trim().toLowerCase();
  const visible = q
    ? list.filter((p) => [p.title, p.type, p.city, p.district, p.regionName, p.ward].filter(Boolean).some((v) => String(v).toLowerCase().includes(q)))
    : list;

  return (
    <div id="owner-properties" className={shell}>
      <style>{styles}</style>

      {/* ── Header band ── */}
      <header className="relative overflow-hidden rounded-lg bg-[#012a26] text-white">
        <div
          className="pointer-events-none absolute inset-0 opacity-[0.07]"
          style={{ backgroundImage: "linear-gradient(#fff 1px, transparent 1px), linear-gradient(90deg, #fff 1px, transparent 1px)", backgroundSize: "28px 28px", maskImage: "radial-gradient(ellipse at 85% 20%, #000 0%, transparent 65%)", WebkitMaskImage: "radial-gradient(ellipse at 85% 20%, #000 0%, transparent 65%)" }}
          aria-hidden
        />
        <div className="relative px-5 pb-6 pt-6 sm:px-8 sm:pt-7">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
            <div className="min-w-0">
              <p className="m-0 text-[12px] font-semibold text-[#9fd8cc]">Property owner</p>
              <h1 className="m-0 mt-1 text-[28px] font-bold leading-tight tracking-tight text-white sm:text-[32px]">My properties</h1>
              <p className="m-0 mt-1.5 max-w-xl text-sm text-white/60">Approved and live on NoLSAF. Preview a listing, edit it, or open its public page.</p>
            </div>
            <Link
              href="/owner/properties/add"
              className="inline-flex h-10 shrink-0 items-center gap-1.5 self-start rounded-md bg-[#5eead4] px-3.5 text-sm font-bold text-[#012a26] no-underline transition hover:bg-[#8ff3e1] sm:self-auto"
            >
              <Plus className="h-4 w-4" aria-hidden /> Add property
            </Link>
          </div>

          <div className="mt-6 grid grid-cols-2 gap-2.5 sm:gap-3 lg:grid-cols-4">
            {[
              { label: "Live properties", value: String(list.length), Icon: Building2 },
              { label: "Bookings", value: String(totalBookings), Icon: CalendarCheck },
              { label: "Guest rating", value: avgRating ? avgRating.toFixed(1) : "No reviews", Icon: Star },
              { label: "Reviews", value: String(totalReviews), Icon: MessageSquare },
            ].map((s) => (
              <div key={s.label} className="min-w-0 rounded-lg border border-solid border-white/10 bg-white/[0.04] px-4 py-3">
                <span className="flex items-center gap-1.5 text-[12px] font-medium text-white/60">
                  <s.Icon className="h-3.5 w-3.5 text-[#5eead4]" aria-hidden />
                  <span className="truncate">{s.label}</span>
                </span>
                <span className={`mt-1 block truncate font-bold tabular-nums ${s.value === "No reviews" ? "text-base text-white/40" : "text-2xl text-white"}`}>{s.value}</span>
              </div>
            ))}
          </div>
        </div>
      </header>

      {/* ── Toolbar ── */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="m-0 text-sm text-slate-600">
          <span className="font-bold text-slate-900">{visible.length}</span> {visible.length === 1 ? "property" : "properties"}
        </p>
        {list.length > 3 ? (
          <label className="relative block w-full sm:w-72">
            <span className="sr-only">Search properties</span>
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search name, type or area"
              className="h-10 w-full rounded-md border border-solid border-slate-300 bg-white pl-9 pr-3 text-sm text-slate-800 outline-none placeholder:text-slate-400 focus:border-[#02665e] focus:ring-2 focus:ring-[#02665e]/10"
            />
          </label>
        ) : null}
      </div>

      {visible.length === 0 ? (
        <div className="rounded-lg border border-dashed border-slate-300 bg-white px-6 py-10 text-center text-sm text-slate-500">No property matches that search.</div>
      ) : (
        <ul className="m-0 grid list-none gap-4 p-0 sm:grid-cols-2 xl:grid-cols-3">
          {visible.map((property) => {
            const location = tidyLocation([property.ward, property.city, property.district, property.regionName]);
            const primaryImage = Array.isArray(property.photos) && property.photos.length > 0 ? property.photos[0] : null;
            const photoCount = Array.isArray(property.photos) ? property.photos.length : 0;
            const reviews = reviewsMap[property.id] || { averageRating: 0, totalReviews: 0, reviews: [] };
            const hasReviews = reviews.totalReviews > 0;

            const isLongStay = property.rentalMode === "LONG_STAY";
            const bp = Number(property.basePrice) || 0;
            const roomPrices = Array.isArray(property.roomsSpec) ? (property.roomsSpec as any[]).map((r: any) => Number(r.pricePerNight) || 0).filter((v: number) => v > 0) : [];
            const effectiveBase = isLongStay ? Number(property.longStay?.monthlyRent) || 0 : bp > 0 ? bp : roomPrices.length > 0 ? Math.min(...roomPrices) : 0;
            const isFromRoom = !isLongStay && bp <= 0 && roomPrices.length > 0;
            const basePriceFormatted = effectiveBase > 0 ? fmtMoney(effectiveBase, isLongStay ? property.longStay?.currency : property.currency) : null;
            const roomTypes = Array.isArray(property.roomsSpec) ? property.roomsSpec.length : 0;

            const typeLabel = property.type
              ? String(property.type).replace(/_/g, " ").toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase())
              : "";
            const bookings = Number((property as any)._count?.bookings ?? 0);

            return (
              <li
                key={property.id}
                className="group flex min-w-0 flex-col overflow-hidden rounded-lg border border-solid border-slate-300/80 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04),0_12px_32px_-26px_rgba(15,23,42,0.4)] transition hover:-translate-y-0.5 hover:border-[#02665e]/40 hover:shadow-[0_22px_44px_-26px_rgba(1,42,38,0.5)]"
              >
                {/* Photo with the facts a guest sees first */}
                <div className="relative aspect-[16/10] overflow-hidden bg-slate-100">
                  {primaryImage ? (
                    <Image
                      src={primaryImage}
                      alt=""
                      fill
                      sizes="(min-width: 1280px) 33vw, (min-width: 640px) 50vw, 100vw"
                      className="object-cover transition-transform duration-500 group-hover:scale-[1.04]"
                    />
                  ) : (
                    <div className="absolute inset-0 grid place-items-center text-slate-400">
                      <ImageIcon className="h-8 w-8" aria-hidden />
                    </div>
                  )}
                  <div className="pointer-events-none absolute inset-x-0 bottom-0 h-24 bg-gradient-to-t from-black/60 to-transparent" aria-hidden />
                  <div className="absolute left-3 top-3 flex max-w-[calc(100%-4rem)] flex-wrap items-center gap-1.5">
                    {typeLabel ? (
                      <span className="rounded-md bg-white/95 px-2 py-1 text-[11px] font-bold text-slate-800 shadow-sm">{typeLabel}</span>
                    ) : null}
                    <span role="img" aria-label={isLongStay ? "Long stay" : "Nightly stay"} title={isLongStay ? "Long stay" : "Nightly stay"} className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-[#012a26]/90 text-[#5eead4] shadow-sm backdrop-blur-sm">
                      {isLongStay ? <CalendarRange className="h-4 w-4" aria-hidden /> : <Moon className="h-4 w-4" aria-hidden />}
                    </span>
                    {property.offersEventHire && !isLongStay ? <span title="Approved for accommodation and event hire" className="inline-flex items-center gap-1.5 rounded-md bg-amber-50/95 px-2 py-1 text-[11px] font-bold text-amber-900 shadow-sm backdrop-blur-sm"><PartyPopper className="h-3.5 w-3.5 shrink-0" aria-hidden />Stays &amp; events</span> : null}
                  </div>
                  {!isLongStay && <div className="absolute right-3 top-3 scale-90"><VerifiedIcon /></div>}
                  <div className="absolute inset-x-3 bottom-3 flex items-end justify-between gap-2 text-white">
                    <span className="inline-flex items-center gap-1 text-xs font-semibold">
                      {hasReviews ? (
                        <>
                          <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" aria-hidden />
                          {reviews.averageRating.toFixed(1)}
                          <span className="font-normal text-white/75">({reviews.totalReviews})</span>
                        </>
                      ) : (
                        <span className="font-normal text-white/80">No reviews yet</span>
                      )}
                    </span>
                    {photoCount > 0 ? (
                      <span className="inline-flex items-center gap-1 text-[11px] text-white/80">
                        <ImageIcon className="h-3.5 w-3.5" aria-hidden /> {photoCount}
                      </span>
                    ) : null}
                  </div>
                </div>

                {/* Body */}
                <div className="flex flex-1 flex-col p-4">
                  <p className="m-0 truncate text-base font-bold text-slate-900" title={property.title}>{property.title}</p>
                  <p className="m-0 mt-1 flex min-w-0 items-center gap-1 text-xs text-slate-500" title={location}>
                    <MapPin className="h-3.5 w-3.5 shrink-0 text-[#02665e]" aria-hidden />
                    <span className="truncate">{location || "Location not set"}</span>
                  </p>

                  <div className="mt-3 flex flex-wrap gap-1.5">
                    <span className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2 py-1 text-[11px] font-medium text-slate-700">
                      <CalendarCheck className="h-3 w-3 text-slate-400" aria-hidden />
                      {isLongStay ? (property.longStay?.minTermMonths ? `${property.longStay.minTermMonths}-month minimum` : "Whole home") : `${bookings} ${bookings === 1 ? "booking" : "bookings"}`}
                    </span>
                    {!isLongStay && roomTypes > 0 ? (
                      <span className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2 py-1 text-[11px] font-medium text-slate-700">
                        <BedDouble className="h-3 w-3 text-slate-400" aria-hidden /> {roomTypes} {roomTypes === 1 ? "room type" : "room types"}
                      </span>
                    ) : null}
                    {property.tourismSite?.name ? (
                      <span className="inline-flex min-w-0 max-w-full items-center gap-1 rounded-md bg-[#02665e]/[0.07] px-2 py-1 text-[11px] font-medium text-[#02665e]" title={property.tourismSite.name}>
                        <Trees className="h-3 w-3 shrink-0" aria-hidden />
                        <span className="truncate">{property.parkPlacement === "INSIDE" ? "Inside" : "Near"} {property.tourismSite.name}</span>
                      </span>
                    ) : null}
                  </div>

                  <div className="mt-auto pt-4">
                    <div className="flex items-baseline justify-between gap-2 border-0 border-t border-dashed border-slate-200 pt-3">
                      <span className="text-[11px] font-medium text-slate-500">{isLongStay ? "Monthly rent" : "Your rate"}</span>
                      {basePriceFormatted ? (
                        <span className="flex items-baseline gap-1">
                          {isFromRoom ? <span className="text-[11px] text-slate-400">From</span> : null}
                          <span className="text-lg font-bold tabular-nums text-[#02665e]">{basePriceFormatted}</span>
                          <span className="text-[11px] text-slate-400">{isLongStay ? "/ month" : "/ night"}</span>
                        </span>
                      ) : (
                        <span className="text-xs text-slate-400">No rate set</span>
                      )}
                    </div>
                    <div className="mt-3 flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setSelectedPropertyId(property.id)}
                        className="group/btn inline-flex h-10 flex-1 items-center justify-between gap-2 rounded-md border border-solid border-[#012a26] bg-[#012a26] pl-4 pr-1.5 text-sm font-bold text-white transition hover:bg-[#02665e]"
                      >
                        Preview
                        <span className="grid h-7 w-7 place-items-center rounded-lg bg-[#5eead4] text-[#012a26] transition group-hover/btn:translate-x-0.5">
                          <Eye className="h-3.5 w-3.5" aria-hidden />
                        </span>
                      </button>
                      <Link
                        href={`/owner/properties/add?id=${ownerPropertyRefOrId(property.id)}`}
                        className="inline-flex h-10 items-center gap-1.5 rounded-md border border-solid border-slate-300 bg-white px-3.5 text-sm font-semibold text-slate-700 no-underline transition hover:border-[#02665e]/40 hover:text-[#02665e]"
                      >
                        <Pencil className="h-3.5 w-3.5" aria-hidden /> Edit
                      </Link>
                      <button
                        type="button"
                        onClick={() => setMoreFor((current) => (current === property.id ? null : property.id))}
                        aria-expanded={moreFor === property.id}
                        aria-controls={`more-${property.id}`}
                        title="More actions"
                        aria-label="More actions"
                        className={`grid h-10 w-10 shrink-0 place-items-center rounded-md border border-solid bg-white transition ${moreFor === property.id ? "border-[#02665e] text-[#02665e]" : "border-slate-300 text-slate-600 hover:border-[#02665e]/40 hover:text-[#02665e]"}`}
                      >
                        <MoreHorizontal className="h-4 w-4" aria-hidden />
                      </button>
                    </div>
                    {moreFor === property.id ? (
                      <ul id={`more-${property.id}`} className="m-0 mt-2 list-none overflow-hidden rounded-md border border-solid border-slate-200 p-0">
                        {[
                          property.slug ? { href: `/public/properties/${property.slug}`, label: "Open the public page", Icon: ArrowUpRight, external: true } : null,
                          { href: `/owner/properties/${ownerPropertyRefOrId(property.id)}/sticker`, label: "Print a booking sticker", Icon: QrCode, external: false },
                          !isLongStay ? { href: `/owner/properties/${ownerPropertyRefOrId(property.id)}/events`, label: "Hire for events", Icon: PartyPopper, external: false } : null,
                        ].filter((item): item is { href: string; label: string; Icon: typeof QrCode; external: boolean } => Boolean(item)).map(({ href, label, Icon, external }) => (
                          <li key={label} className="border-0 border-t border-solid border-slate-100 first:border-t-0">
                            <Link
                              href={href}
                              {...(external ? { target: "_blank", rel: "noopener noreferrer" } : {})}
                              className="flex items-center gap-2.5 px-3 py-2.5 text-sm font-medium text-slate-700 no-underline transition hover:bg-slate-50 hover:text-[#02665e]"
                            >
                              <Icon className="h-4 w-4 shrink-0 text-slate-400" aria-hidden />
                              <span className="min-w-0 flex-1 truncate">{label}</span>
                              <ArrowRight className="h-3.5 w-3.5 shrink-0 text-slate-300" aria-hidden />
                            </Link>
                          </li>
                        ))}
                        {!isLongStay ? (
                          <li className="border-0 border-t border-solid border-slate-100">
                            <button
                              type="button"
                              onClick={() => setMonthlyFor(property)}
                              className="flex w-full cursor-pointer items-center gap-2.5 border-0 bg-white px-3 py-2.5 text-left text-sm font-medium text-slate-700 transition hover:bg-slate-50 hover:text-[#02665e]"
                            >
                              <CalendarRange className="h-4 w-4 shrink-0 text-slate-400" aria-hidden />
                              <span className="min-w-0 flex-1 truncate">{property.monthlyStatus ? "Manage monthly · " + property.monthlyStatus.toLowerCase() : "Also rent monthly"}</span>
                              <ArrowRight className="h-3.5 w-3.5 shrink-0 text-slate-300" aria-hidden />
                            </button>
                          </li>
                        ) : null}
                      </ul>
                    ) : null}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {monthlyFor ? (
        <MonthlyAddonDialog propertyKey={monthlyFor.nrmsBookingKey} propertyTitle={monthlyFor.title} onClose={() => { setMonthlyFor(null); setRevision(n => n + 1); }} />
      ) : null}
    </div>
  );
}
