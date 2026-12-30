"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import PropertyPreview from "@/components/PropertyPreview";
import LongStayReview, { type ReviewCheck } from "@/components/admin/properties/LongStayReview";
import { BadgeCheck, CalendarRange, Handshake, Hourglass, Loader2, MapPin, PencilLine, ScanEye, Search, Star, Users, Wrench, X, type LucideIcon } from "lucide-react";
import PageProblem from "@/components/ui/PageProblem";
import { FurnishingBadge } from "@/components/admin/properties/FurnishingReview";
import apiClient from "@/lib/apiClient";
import { useAdminQueryId } from "@/lib/adminRecordRefs";
import Image from "next/image";
import { 
  getPropertyCommission, 
  calculatePriceWithCommission 
} from "@/lib/priceUtils";
import { REGIONS } from "@/lib/tzRegions";
import { formatMoney } from "@/lib/money";
import css from "./previews.module.css";

// Use same-origin calls + secure httpOnly cookie session.
const api = apiClient;

type Property = {
  id: number;
  title: string;
  status: string;
  type: string | null;
  photos?: unknown;
  roomsSpec?: unknown;
  regionName?: string | null;
  district?: string | null;
  owner?: { id: number; name?: string | null; email?: string | null } | null;
  basePrice?: number | null;
  currency?: string;
  hotelStar?: string | null;
  services?: any; // Can contain commissionPercent and discountRules
  /** Listed by a sales partner for the owner (assisted listing). */
  assistedListing?: { status: string; partnerCode: string | null } | null;
  /** NIGHTLY or LONG_STAY (docs/LONG_STAY_RENTALS.md). */
  rentalMode?: string | null;
  longStay?: { monthlyRent: number; currency: string; furnished?: string | null } | null;
  location?: {
    regionName?: string | null;
    district?: string | null;
    city?: string | null;
  } | null;
};

function isSafeNextImageSrc(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const v = value.trim();
  if (!v) return false;
  if (/^data:image\//i.test(v)) return true;
  if (v.startsWith("/")) return true;
  if (v.startsWith("http://") || v.startsWith("https://")) return true;
  return false;
}

function canUseNextImageForSrc(src: string): boolean {
  if (src.startsWith("/")) return true;
  if (/^data:image\//i.test(src)) return false;

  if (!src.startsWith("http://") && !src.startsWith("https://")) return false;
  try {
    const url = new URL(src);
    const host = url.hostname;
    if (host === "localhost" || host === "127.0.0.1") return true;
    if (host === "res.cloudinary.com") return true;
    if (host === "img.youtube.com") return true;
    if (host === "api.mapbox.com") return true;
    if (host.endsWith(".mapbox.com")) return true;
    return false;
  } catch {
    return false;
  }
}

function normalizeRoomsSpec(value: unknown): any[] {
  if (Array.isArray(value)) return value;
  if (typeof value === "string") {
    try {
      const parsed = JSON.parse(value);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }
  return [];
}

function effectiveBasePrice(property: Pick<Property, "basePrice" | "roomsSpec">): number | null {
  const explicit = property.basePrice != null ? Number(property.basePrice) : NaN;
  if (Number.isFinite(explicit) && explicit > 0) return explicit;

  const roomPrices = normalizeRoomsSpec(property.roomsSpec)
    .map((room: any) => {
      const raw = room?.pricePerNight ?? room?.price ?? null;
      const value = Number(raw);
      return Number.isFinite(value) && value > 0 ? value : null;
    })
    .filter((value: number | null): value is number => value != null);

  return roomPrices.length ? Math.min(...roomPrices) : null;
}

/** Must match Property.type values stored by the owner flow (see prisma schema). */
const PROPERTY_TYPES = [
  { value: "HOTEL", label: "Hotel" },
  { value: "LODGE", label: "Lodge" },
  { value: "APARTMENT", label: "Apartment" },
  { value: "VILLA", label: "Villa" },
  { value: "GUEST_HOUSE", label: "Guest house" },
  { value: "BUNGALOW", label: "Bungalow" },
  { value: "CONDO", label: "Condo" },
  { value: "CABIN", label: "Cabin" },
  { value: "HOMESTAY", label: "Homestay" },
  { value: "TOWNHOUSE", label: "Townhouse" },
  { value: "HOUSE", label: "House" },
  { value: "OTHER", label: "Other" },
];

/** The road a listing takes to the public page, and the two ways it leaves it. */
const ROAD: Array<[string, string, LucideIcon]> = [["DRAFT", "Being written", PencilLine], ["PENDING", "To review", Hourglass], ["NEEDS_FIXES", "Back for fixes", Wrench], ["APPROVED", "Approved", BadgeCheck]];
const ASIDE: Array<[string, string]> = [["ALL", "All"], ["REJECTED", "Rejected"], ["SUSPENDED", "Suspended"]];
const STATUS: Record<string, string> = { DRAFT: "Draft", PENDING: "Waiting", APPROVED: "Approved", NEEDS_FIXES: "Needs fixes", REJECTED: "Rejected", SUSPENDED: "Suspended" };

const PAGE_SIZE = 24;

export default function PropertyPreviewsPage() {
  const [properties, setProperties] = useState<Property[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [selectedPropertyId, setSelectedPropertyId] = useState<number | null>(null);
  /** NIGHTLY or LONG_STAY for the open property, from the long-stay review (null until known). */
  const [selectedRentalMode, setSelectedRentalMode] = useState<string | null>(null);
  /** Long-stay readiness steps for the review progress bar. */
  const [selectedReviewChecks, setSelectedReviewChecks] = useState<ReviewCheck[]>([]);
  // The list already knows the rental mode, so the loading skeleton has the right shape at once.
  useEffect(() => {
    setSelectedRentalMode(properties.find((p) => p.id === selectedPropertyId)?.rentalMode ?? null);
    setSelectedReviewChecks([]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedPropertyId]);
  const [statusFilter, setStatusFilter] = useState<string>("PENDING");
  const [systemCommission, setSystemCommission] = useState<number>(0);
  /** Null until counted: a count that failed is unknown, never zero. */
  const [counts, setCounts] = useState<Record<string, number> | null>(null);
  const [failed, setFailed] = useState<unknown>(null);

  const [searchInput, setSearchInput] = useState<string>("");
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [regionFilter, setRegionFilter] = useState<string>("");
  const [typeFilter, setTypeFilter] = useState<string>("");
  const [rentalModeFilter, setRentalModeFilter] = useState("");
  const [ownerFilter, setOwnerFilter] = useState<string>("");
  const [districtFilter, setDistrictFilter] = useState<string>("");
  const [ownerQuery, setOwnerQuery] = useState<string>("");
  const [ownerMenuOpen, setOwnerMenuOpen] = useState(false);
  const [owners, setOwners] = useState<Array<{ id: number; name: string | null; email: string }>>([]);
  const [loadingOwners, setLoadingOwners] = useState(false);
  // Kept separately: the search results change as you type, the choice should not
  const [selectedOwner, setSelectedOwner] = useState<{ id: number; name: string | null; email: string } | null>(null);

  // Links from other pages open a property (?previewId=pp_...) or filter to an
  // owner (?ownerId=ow_...). Both carry references, never row ids.
  const [linked, setLinked] = useState<{ property: string | null; propertyParam: string; owner: string | null }>({ property: null, propertyParam: "previewId", owner: null });
  useEffect(() => {
    const query = new URLSearchParams(window.location.search);
    const propertyParam = query.has("previewId") ? "previewId" : "propertyId";
    setLinked({ property: query.get(propertyParam), propertyParam, owner: query.get("ownerId") });
  }, []);
  const linkedPropertyId = useAdminQueryId("property", linked.property, linked.propertyParam);
  const linkedOwnerId = useAdminQueryId("owner", linked.owner, "ownerId");
  useEffect(() => {
    if (linkedPropertyId) setSelectedPropertyId(linkedPropertyId);
  }, [linkedPropertyId]);
  useEffect(() => {
    if (!linkedOwnerId) return;
    setOwnerFilter(String(linkedOwnerId));
    setStatusFilter("ALL");
    api
      .get<{ owner?: { id: number; name: string | null; email: string } }>(`/api/admin/owners/${linkedOwnerId}`)
      .then((r) => { if (r.data?.owner) setSelectedOwner({ id: r.data.owner.id, name: r.data.owner.name, email: r.data.owner.email }); })
      .catch(() => undefined);
  }, [linkedOwnerId]);

  // Debounce typing so the API is not hit on every keystroke
  useEffect(() => {
    const id = window.setTimeout(() => setSearchQuery(searchInput.trim()), 300);
    return () => window.clearTimeout(id);
  }, [searchInput]);

  // Any filter change starts again from the first page
  useEffect(() => {
    setPage(1);
  }, [statusFilter, searchQuery, regionFilter, districtFilter, typeFilter, rentalModeFilter, ownerFilter]);

  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        const response = await api.get("/api/admin/settings");
        if (mounted && response.data?.commissionPercent !== undefined) {
          const commission = Number(response.data.commissionPercent);
          setSystemCommission(isNaN(commission) ? 0 : commission);
        }
      } catch {
        // Falls back to 0
      }
    })();
    return () => {
      mounted = false;
    };
  }, []);

  // Owner search runs on the server so every owner is reachable, not only the
  // newest page. Suspended owners are included: their properties still need review.
  useEffect(() => {
    if (!ownerMenuOpen) return;
    let cancelled = false;
    const id = window.setTimeout(async () => {
      try {
        setLoadingOwners(true);
        const q = ownerQuery.trim();
        const response = await api.get("/api/admin/owners", { params: { page: 1, pageSize: 20, ...(q ? { q } : {}) } });
        if (!cancelled) setOwners(Array.isArray(response.data?.items) ? response.data.items : []);
      } catch (err) {
        console.error("Failed to load owners:", err);
        if (!cancelled) setOwners([]);
      } finally {
        if (!cancelled) setLoadingOwners(false);
      }
    }, 250);
    return () => {
      cancelled = true;
      window.clearTimeout(id);
    };
  }, [ownerMenuOpen, ownerQuery]);

  /** Filters shared by the list and the status counts (status excluded for counts) */
  const propertyRequest = useRef<AbortController | null>(null);
  const countsRequest = useRef<AbortController | null>(null);
  const filterParams = useCallback(() => {
    const params: Record<string, string | number> = {};
    if (searchQuery) params.q = searchQuery;
    if (regionFilter) params.region = regionFilter;
    if (regionFilter && districtFilter) params.district = districtFilter;
    if (typeFilter) params.type = typeFilter;
    if (rentalModeFilter) params.rentalMode = rentalModeFilter;
    if (ownerFilter) params.ownerId = Number(ownerFilter);
    return params;
  }, [searchQuery, regionFilter, districtFilter, typeFilter, rentalModeFilter, ownerFilter]);

  const loadProperties = useCallback(async () => {
    propertyRequest.current?.abort();
    const controller = new AbortController();
    propertyRequest.current = controller;
    try {
      setLoading(true);
      const params: Record<string, string | number> = { ...filterParams(), page, pageSize: PAGE_SIZE };
      if (statusFilter !== "ALL") params.status = statusFilter;
      const response = await api.get("/api/admin/properties", { params, signal: controller.signal });
      if (controller.signal.aborted) return;
      const items: Property[] = response.data.items || [];
      setFailed(null);
      setTotal(Number(response.data.total) || items.length);
      // Page 1 replaces the list; later pages append ("Show more")
      setProperties((prev) => (page === 1 ? items : [...prev, ...items.filter((it) => !prev.some((p) => p.id === it.id))]));
    } catch (err: any) {
      if (controller.signal.aborted) return;
      console.error("Failed to load properties:", err);
      setFailed(err ?? new Error("failed"));
      if (page === 1) {
        setProperties([]);
        setTotal(0);
      }
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }, [filterParams, page, statusFilter]);

  const loadCounts = useCallback(async () => {
    countsRequest.current?.abort();
    const controller = new AbortController();
    countsRequest.current = controller;
    try {
      const r = await api.get<Record<string, number>>("/api/admin/properties/counts", { params: filterParams(), signal: controller.signal });
      if (!controller.signal.aborted && r?.data) {
        const next: Record<string, number> = { DRAFT: 0, PENDING: 0, APPROVED: 0, NEEDS_FIXES: 0, REJECTED: 0, SUSPENDED: 0, ...r.data };
        next.ALL = ["DRAFT", "PENDING", "APPROVED", "NEEDS_FIXES", "REJECTED", "SUSPENDED"].reduce((sum, k) => sum + (Number(next[k]) || 0), 0);
        setCounts(next);
      }
    } catch {
      // The list still works without them
      if (!controller.signal.aborted) setCounts(null);
    }
  }, [filterParams]);

  useEffect(() => {
    void loadProperties();
    return () => propertyRequest.current?.abort();
  }, [loadProperties]);

  useEffect(() => {
    void loadCounts();
    return () => countsRequest.current?.abort();
  }, [loadCounts]);

  const refreshAll = useCallback(async () => {
    setPage(1);
    await Promise.all([loadProperties(), loadCounts()]);
  }, [loadProperties, loadCounts]);

  const clearFilters = () => {
    setSearchInput("");
    setSearchQuery("");
    setRegionFilter("");
    setDistrictFilter("");
    setTypeFilter("");
    setRentalModeFilter("");
    setOwnerFilter("");
    setOwnerQuery("");
  };

  const hasActiveFilters = Boolean(searchQuery || regionFilter || districtFilter || typeFilter || rentalModeFilter || ownerFilter);

  const districts: string[] = (REGIONS.find((r) => r.id === regionFilter) as { districts?: string[] } | undefined)?.districts ?? [];
  const readAgain = () => { void loadProperties(); void loadCounts(); };

  if (selectedPropertyId) {
    return (
      <>
      <PropertyPreview
        propertyId={selectedPropertyId}
        mode="admin"
        rentalMode={selectedRentalMode}
        reviewChecks={selectedReviewChecks}
        reviewPending={selectedRentalMode === "LONG_STAY" && selectedReviewChecks.length === 0}
        adminTop={<LongStayReview propertyId={selectedPropertyId} expectLongStay={selectedRentalMode === "LONG_STAY"} onMode={setSelectedRentalMode} onChecks={setSelectedReviewChecks} />}
        onClose={() => setSelectedPropertyId(null)}
        onApproved={() => {
          setSelectedPropertyId(null);
          void refreshAll();
        }}
        onRejected={() => {
          setSelectedPropertyId(null);
          void refreshAll();
        }}
        onUpdated={async () => {
          await refreshAll();
          try {
            const response = await api.get("/api/admin/settings");
            if (response.data?.commissionPercent !== undefined) {
              const commission = Number(response.data.commissionPercent);
              setSystemCommission(isNaN(commission) ? 0 : commission);
            }
          } catch {
            // ignore
          }
        }}
      />
      </>
    );
  }

  return (
    <div className="space-y-4">
      <div className={css.desk}>
        <header className={css.head}>
          <h1>Property previews</h1>
          <p aria-live="polite">{loading ? "Reading" : failed ? "" : `${total.toLocaleString("en-US")} ${total === 1 ? "property" : "properties"} here`}</p>
          <div className={css.side} role="group" aria-label="Other lists">
            {ASIDE.map(([value, name]) => <button key={value} type="button" aria-pressed={statusFilter === value} onClick={() => setStatusFilter(value)}>{counts ? <b>{counts[value] ?? 0}</b> : null}{name}</button>)}
          </div>
        </header>

        <div className={css.road} role="group" aria-label="Status">
          {ROAD.map(([value, name, Icon]) => (
            <button key={value} type="button" data-step={value} data-need={(value === "PENDING" && counts?.PENDING) || undefined} aria-pressed={statusFilter === value} onClick={() => setStatusFilter(value)}>
              <i aria-hidden><Icon /></i><span>{counts ? <b>{counts[value] ?? 0}</b> : null}<small>{name}</small></span>
            </button>
          ))}
        </div>

        <div className={css.tools}>
          <label className={css.search}><Search aria-hidden /><input value={searchInput} onChange={(e) => setSearchInput(e.target.value)} placeholder="Name, area or owner" aria-label="Search properties" />{searchInput ? <button type="button" aria-label="Clear search" onClick={() => setSearchInput("")}><X aria-hidden /></button> : null}</label>
          <select value={regionFilter} data-on={regionFilter || undefined} aria-label="Region" onChange={(e) => { setRegionFilter(e.target.value); setDistrictFilter(""); }}><option value="">All regions</option>{REGIONS.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select>
          {districts.length ? <select value={districtFilter} data-on={districtFilter || undefined} aria-label="District" onChange={(e) => setDistrictFilter(e.target.value)}><option value="">All districts</option>{districts.map((d) => <option key={d} value={d}>{d}</option>)}</select> : null}
          <select value={typeFilter} data-on={typeFilter || undefined} aria-label="Property type" onChange={(e) => setTypeFilter(e.target.value)}><option value="">All types</option>{PROPERTY_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}</select>
          <select value={rentalModeFilter} data-on={rentalModeFilter || undefined} aria-label="Nightly or long stay" onChange={(e) => setRentalModeFilter(e.target.value)}><option value="">Nightly and long stay</option><option value="NIGHTLY">Nightly only</option><option value="LONG_STAY">Long stay only</option></select>
          {/* Owner: type to search instead of scrolling a long list */}
          <span className={css.owner} data-on={ownerFilter || undefined}>
            <Users aria-hidden />
            <input
              role="combobox" aria-expanded={ownerMenuOpen} aria-controls="preview-owners" aria-label="Owner" placeholder={ownerMenuOpen ? "Name or email" : "Any owner"}
              value={ownerMenuOpen ? ownerQuery : ownerFilter ? (selectedOwner ? selectedOwner.name || selectedOwner.email : "One owner") : ""}
              onFocus={() => { setOwnerMenuOpen(true); setOwnerQuery(""); }} onBlur={() => window.setTimeout(() => setOwnerMenuOpen(false), 120)} onChange={(e) => setOwnerQuery(e.target.value)}
            />
            {ownerFilter ? <button type="button" aria-label="Clear owner" onMouseDown={(e) => e.preventDefault()} onClick={() => { setOwnerFilter(""); setOwnerQuery(""); }}><X aria-hidden /></button> : null}
            {ownerMenuOpen ? (
              <ul id="preview-owners" role="listbox">
                {loadingOwners ? <li>Reading owners</li> : !owners.length ? <li>No owner matches</li> : owners.map((o) => (
                  <li key={o.id} role="option" aria-selected={String(o.id) === ownerFilter} onMouseDown={(e) => { e.preventDefault(); setOwnerFilter(String(o.id)); setSelectedOwner(o); setOwnerMenuOpen(false); }}>
                    <b>{o.name || o.email || "Name not set"}</b>{o.name && o.email ? <small>{o.email}</small> : null}
                  </li>
                ))}
              </ul>
            ) : null}
          </span>
          {hasActiveFilters ? <button type="button" className={css.clear} onClick={clearFilters}>Clear</button> : null}
          {loading && properties.length ? <Loader2 className={css.spin} aria-label="Reading" /> : null}
        </div>
        {failed && properties.length ? <p className={css.told} role="alert">The next properties could not be read. <button type="button" className={css.clear} onClick={readAgain}>Try again</button></p> : null}
      </div>

      {/* Results */}
      {loading && properties.length === 0 ? (
        <div className="flex items-center justify-center gap-3 rounded-xl border border-solid border-slate-200 bg-white py-14 text-slate-500">
          <Loader2 className="h-5 w-5 animate-spin text-[#02665e]" /> Loading properties
        </div>
      ) : failed && properties.length === 0 ? (
        <PageProblem what="properties" title="The properties did not open" cause={failed} onRetry={readAgain} />
      ) : properties.length === 0 ? (
        <div className="rounded-xl border border-solid border-slate-200 bg-white px-6 py-14 text-center">
          <p className="m-0 text-[15px] font-semibold text-slate-900">No properties found</p>
          <p className="m-0 mt-1 text-[13px] text-slate-500">
            {hasActiveFilters ? "Try another search or clear the filters." : "Nothing in this status yet."}
          </p>
          {hasActiveFilters && (
            <button
              type="button"
              onClick={clearFilters}
              className="mt-3 inline-flex h-9 items-center rounded-lg border-0 bg-[#02665e] px-4 text-[13px] font-semibold text-white hover:bg-[#014e47]"
            >
              Clear filters
            </button>
          )}
        </div>
      ) : (
        <>
          <div className={`grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 2xl:grid-cols-6 gap-5 ${loading ? "opacity-60" : ""}`}>
            {properties.map((property) => {
              const locationParts = [
                property.location?.city,
                property.location?.district || property.district,
                property.location?.regionName || property.regionName,
              ].filter(Boolean);
              const location = locationParts.join(", ") || "Area not set";

              const primaryPhoto = (() => {
                if (Array.isArray(property.photos)) {
                  return property.photos.find(isSafeNextImageSrc) ?? null;
                }
                if (isSafeNextImageSrc(property.photos)) return property.photos;
                return null;
              })();
              const isLongStay = property.rentalMode === "LONG_STAY";
              const displayBasePrice = isLongStay ? null : effectiveBasePrice(property);

              const hotelStarLabels: Record<string, string> = {
                basic: "1★",
                simple: "2★",
                moderate: "3★",
                high: "4★",
                luxury: "5★",
              };
              const starLabel = property.hotelStar ? hotelStarLabels[property.hotelStar] || null : null;

              return (
                <button
                  key={property.id}
                  onClick={() => setSelectedPropertyId(property.id)}
                  className="group bg-white rounded-2xl border border-solid border-slate-200 shadow-sm hover:shadow-md transition-shadow text-left"
                >
                  {/* Title (above image) */}
                  <div className="px-4 pt-4">
                    <div className="text-base font-bold text-slate-900 truncate">{property.title}</div>
                    {property.assistedListing ? (
                      <span
                        className="mt-1 inline-flex items-center gap-1 text-[11.5px] text-slate-500"
                        title="Listed by a sales partner for the owner. Check photos and details a little more closely."
                        aria-label={`Listed by sales partner ${property.assistedListing.partnerCode || ""}`}
                      >
                        <Handshake className="h-3.5 w-3.5 text-[#02665e]" aria-hidden />
                        <span className="font-mono tracking-tight">{property.assistedListing.partnerCode || "Sales partner"}</span>
                      </span>
                    ) : null}
                  </div>

                  {/* Image */}
                  <div className="px-4 mt-3">
                    <div className="relative aspect-square bg-slate-100 rounded-2xl overflow-hidden">
                      {primaryPhoto ? (
                        canUseNextImageForSrc(primaryPhoto) ? (
                          <Image
                            src={primaryPhoto}
                            alt=""
                            fill
                            sizes="(min-width: 1536px) 16vw, (min-width: 1024px) 25vw, (min-width: 640px) 50vw, 100vw"
                            className="object-cover group-hover:scale-105 transition-transform duration-200 rounded-2xl"
                          />
                        ) : (
                          <>
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img
                              src={primaryPhoto}
                              alt=""
                              className="object-cover group-hover:scale-105 transition-transform duration-200 rounded-2xl"
                              style={{ position: "absolute", inset: 0, width: "100%", height: "100%" }}
                            />
                          </>
                        )
                      ) : (
                        <div className="absolute inset-0 flex items-center justify-center bg-gradient-to-br from-slate-100 to-slate-200 rounded-2xl">
                          <span className="text-slate-400 text-sm">No image</span>
                        </div>
                      )}
                      <div className="absolute inset-0 bg-gradient-to-t from-black/10 via-black/0 to-transparent rounded-2xl pointer-events-none" />
                      {isLongStay ? (
                        <span className="absolute left-2 top-2 inline-flex items-center gap-1.5 rounded-md bg-[#064d46] px-2 py-1 text-[11px] font-semibold text-white">
                          <CalendarRange className="size-3.5 shrink-0" aria-hidden />Long stay
                        </span>
                      ) : null}
                    </div>
                  </div>

                  {/* Below image: location, type/status, price, and action */}
                  <div className="p-4">
                    <div className="flex flex-col gap-3">
                      <div className="flex items-center gap-1.5 text-xs text-slate-600">
                        <MapPin className="w-3.5 h-3.5 flex-shrink-0" />
                        <span className="truncate">{location}</span>
                      </div>

                      <div className="flex items-center justify-between gap-2">
                        {starLabel && property.type === "HOTEL" ? (
                          <div className="flex items-center gap-0.5">
                            {starLabel.split("").map((char, i) => (
                              <Star
                                key={i}
                                className={`w-3.5 h-3.5 ${char === "★" ? "fill-amber-400 text-amber-400" : "text-slate-400"}`}
                              />
                            ))}
                          </div>
                        ) : (
                          <span className="text-xs font-medium text-slate-500">{PROPERTY_TYPES.find((t) => t.value === property.type)?.label ?? "Property"}</span>
                        )}
                        <span className={css.state} data-status={property.status}>{STATUS[property.status] ?? property.status}</span>
                      </div>

                      {isLongStay ? <FurnishingBadge kind={property.longStay?.furnished} /> : null}
                      {isLongStay ? (
                        property.longStay ? (
                          <div className="flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5">
                            <span className="text-sm font-bold text-[#07574f]">{formatMoney(property.longStay.monthlyRent, property.longStay.currency)}</span>
                            <span className="text-[11px] text-[#49746b]">per month</span>
                          </div>
                        ) : <span className="text-xs text-slate-600">Monthly rent pending</span>
                      ) : displayBasePrice && (() => {
                        const commission = getPropertyCommission(property, systemCommission);
                        const finalPrice = calculatePriceWithCommission(displayBasePrice, commission);
                        return (
                          <div className="flex items-baseline gap-1">
                            <div className="text-sm font-bold text-slate-900">
                              {new Intl.NumberFormat(undefined, {
                                style: "currency",
                                currency: property.currency || "TZS",
                                maximumFractionDigits: 0,
                              }).format(finalPrice)}
                            </div>
                            <div className="text-[11px] text-slate-500">per night</div>
                          </div>
                        );
                      })()}

                      <div className="mt-2">
                        <div className="inline-flex items-center gap-2 w-full justify-center rounded-xl bg-[#02665e] text-white py-2.5 text-sm font-semibold transition-colors group-hover:bg-[#014e47]">
                          <ScanEye className="h-4 w-4" />
                          <span>Full Preview</span>
                        </div>
                      </div>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>

          {properties.length < total && (
            <div className="flex justify-center">
              <button
                type="button"
                onClick={() => setPage((p) => p + 1)}
                disabled={loading}
                className="inline-flex h-10 items-center gap-2 rounded-lg border border-solid border-slate-300 bg-white px-4 text-[13.5px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                Show more ({(total - properties.length).toLocaleString()} left)
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
