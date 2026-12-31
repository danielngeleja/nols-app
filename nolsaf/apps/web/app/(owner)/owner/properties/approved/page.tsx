"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import apiClient from "@/lib/apiClient";
import { ownerPropertyRefOrId, useOwnerPropertyHref } from "@/lib/ownerPropertyRefs";
import OwnerPropertyView from "@/components/owner-property/OwnerPropertyView";
import { ArrowUpRight, BedDouble, Building2, CalendarCheck, CalendarRange, Eye, ImageIcon, Moon, MoreHorizontal, HandHeart, PartyPopper, Pencil, Plus, QrCode, Search, Star, Trees } from "lucide-react";
import PageProblem from "@/components/ui/PageProblem";
import { plural } from "@/components/owner/lineDays";
import shared from "@/components/owner/owner-stay.module.css";
import board from "@/components/owner/room-board.module.css";
import css from "@/components/owner/owner-properties.module.css";
import { canRentMonthly } from "@/lib/monthlyHomeTypes";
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

type Rating = { id: number; total: number; averageRating: number | null };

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
          .replace(/\bCbd\b/g, "CBD")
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
  // Guest ratings by home; null until read, and when they could not be read.
  const [ratings, setRatings] = useState<Map<number, Rating> | null>(null);
  const [query, setQuery] = useState("");
  const [kind, setKind] = useState<"all" | "nightly" | "monthly">("all");
  const [problem, setProblem] = useState<unknown>(null);
  /** Which places are in a sponsored event, and what each gives there. */
  const [events, setEvents] = useState<Map<number, { title: string; percent: number }>>(new Map());

  function normalizeItems(payload: any): any[] {
    if (Array.isArray(payload)) return payload;
    if (Array.isArray(payload?.items)) return payload.items;
    if (Array.isArray(payload?.data?.items)) return payload.data.items;
    if (Array.isArray(payload?.data)) return payload.data;
    return [];
  }

  useEffect(() => {
    let mounted = true;

    const timer = setTimeout(() => {
      if (!mounted) return;
    api.get<any>("/api/owner/properties/mine", { params: { status: "APPROVED", pageSize: 100 } })
      .then(r => {
        if (!mounted) return;
        const properties = normalizeItems(r.data);
          
          // Add slugs to properties
          const propertiesWithSlugs = properties.map((p: any) => ({
            ...p,
            slug: buildPropertySlug(p.title, p.nrmsBookingKey),
          }));
          
          setList(propertiesWithSlugs);
          setProblem(null);
      })
      .catch((e) => {
        if (mounted) setProblem(e);
      })
      .finally(() => {
        if (!mounted) return;
        setLoading(false);
      });
    // One answer covers every home; the cards still work without it.
    api.get<{ properties?: Rating[] }>("/api/owner/reviews")
      .then((r) => { if (mounted) setRatings(new Map((r.data?.properties ?? []).map((p) => [p.id, p]))); })
      .catch(() => { if (mounted) setRatings(null); });
    api.get<{ joined?: Array<{ propertyId: number; title: string; percent: number }> }>("/api/owner/programmes/joined")
      .then((r) => { if (mounted) setEvents(new Map((r.data?.joined ?? []).map((j) => [j.propertyId, j]))); })
      .catch(() => { /* The mark is only a reminder. */ });
    }, 100);

    return () => {
      mounted = false;
      clearTimeout(timer);
    };
  }, [revision]);

  // The open menu closes on Escape or a touch anywhere else.
  useEffect(() => {
    if (moreFor === null) return;
    const away = (e: Event) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !(e.target as Element | null)?.closest?.("[data-more]")) setMoreFor(null);
    };
    window.addEventListener("keydown", away);
    window.addEventListener("pointerdown", away);
    return () => { window.removeEventListener("keydown", away); window.removeEventListener("pointerdown", away); };
  }, [moreFor]);

  // If a property is selected, show PropertyPreview
  if (selectedPropertyId) {
    return (
      <OwnerPropertyView
        propertyId={selectedPropertyId}
        slug={list.find((p: any) => p.id === selectedPropertyId)?.slug ?? null}
        onBack={() => setSelectedPropertyId(null)}
        onUpdated={() => {
          // Reload properties after update
          api.get<any>("/api/owner/properties/mine", { params: { status: "APPROVED", pageSize: 100 } })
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

  if (loading || (problem !== null && !list.length)) {
    return (
      <div className="w-full pb-6">
        <section className={shared.card} aria-label="My properties" aria-busy={loading}>
          {loading
            ? <div className={css.wait} role="status" aria-label="Loading your properties">{Array.from({ length: 4 }, (_, i) => <i key={i} />)}</div>
            : <div className={shared.trouble}><PageProblem compact what="home" title="Your properties did not open" cause={problem} back={{ href: "/owner", label: "Home" }} onRetry={() => { setLoading(true); setRevision((n) => n + 1); }} /></div>}
        </section>
      </div>
    );
  }

  if (!list.length) {
    return (
      <div className="w-full pb-6">
        <section className={shared.card} aria-label="My properties">
          <div className={board.none}>
            <Building2 aria-hidden /><b>No property is live yet</b>
            <p className={shared.soft}>Send your first one and the NoLSAF team checks it, usually within 1 to 2 business days.</p>
            <div className={shared.buttons}>
              <Link href="/owner/properties/pending" className={shared.ghost}>Awaiting approval</Link>
              <Link href="/owner/properties/add" className={shared.go}><Plus aria-hidden />Add property</Link>
            </div>
          </div>
        </section>
      </div>
    );
  }

  const totalBookings = list.reduce((t, p) => t + Number((p as any)._count?.bookings ?? 0), 0);
  const rated = list.map((p) => ratings?.get(p.id)).filter((r): r is Rating => Boolean(r?.total && r.averageRating));
  const totalReviews = rated.reduce((t, r) => t + r.total, 0);
  const avgRating = totalReviews > 0 ? rated.reduce((t, r) => t + Number(r.averageRating) * r.total, 0) / totalReviews : null;
  const monthly = (p: Property) => p.rentalMode === "LONG_STAY";
  const kinds = ([["all", "All", list.length], ["nightly", "Nightly", list.filter((p) => !monthly(p)).length], ["monthly", "Monthly", list.filter(monthly).length]] as const);
  const mixed = kinds[1][2] > 0 && kinds[2][2] > 0;
  const q = query.trim().toLowerCase();
  const visible = list
    .filter((p) => !mixed || kind === "all" || monthly(p) === (kind === "monthly"))
    .filter((p) => !q || [p.title, p.type, p.city, p.district, p.regionName, p.ward].filter(Boolean).some((v) => String(v).toLowerCase().includes(q)));

  return (
    <div className="w-full pb-6">
      <section className={shared.card} aria-label="My properties">
        <header className={shared.top}>
          <div>
            <h1>My properties</h1>
            <p className={shared.soft}>{list.length} live, {plural(totalBookings, "booking", "bookings")} so far{avgRating ? `, rated ${avgRating.toFixed(1)} from ${plural(totalReviews, "review", "reviews")}` : ratings ? ", no guest reviews yet" : ""}.</p>
          </div>
          <Link href="/owner/properties/add" className={shared.go}><Plus aria-hidden />Add property</Link>
        </header>

        {list.length > 3 && (
          <div className={css.bar}>
            {mixed && <div className={board.tabs} role="group" aria-label="Kind of property">{kinds.map(([key, label, n]) => <button key={key} type="button" aria-pressed={kind === key} onClick={() => setKind(key)}>{label}<small>{n}</small></button>)}</div>}
            <label className={shared.search}><Search aria-hidden /><input type="search" value={query} maxLength={60} onChange={(e) => setQuery(e.target.value)} aria-label="Search your properties" placeholder="Name, type or area" /></label>
          </div>
        )}

        {!visible.length && <p className={css.nothing}>No property matches that search.</p>}
        <ul className={css.homes}>
          {visible.map((property) => {
            const location = tidyLocation([property.ward, property.district, property.city, property.regionName]);
            const photos = Array.isArray(property.photos) ? property.photos : [];
            const rating = ratings?.get(property.id);
            const isLongStay = monthly(property);
            const roomsSpec = Array.isArray(property.roomsSpec) ? property.roomsSpec : [];
            const base = Number(property.basePrice) || 0;
            const roomPrices = roomsSpec.map((r: any) => Number(r.pricePerNight) || 0).filter((v: number) => v > 0);
            const price = isLongStay ? Number(property.longStay?.monthlyRent) || 0 : base > 0 ? base : roomPrices.length ? Math.min(...roomPrices) : 0;
            const from = !isLongStay && base <= 0 && new Set(roomPrices).size > 1;
            const typeLabel = String(property.type ?? "").replace(/_/g, " ").toLowerCase().replace(/^\w/, (c) => c.toUpperCase());
            const booked = Number((property as any)._count?.bookings ?? 0), least = property.longStay?.minTermMonths;
            const ref = ownerPropertyRefOrId(property.id), more = moreFor === property.id;
            return (
              <li key={property.id}>
                <button type="button" className={css.photo} onClick={() => setSelectedPropertyId(property.id)} aria-label={`Preview ${property.title}`}>
                  {photos[0] ? <Image src={photos[0]} alt="" fill sizes="(min-width: 1200px) 25vw, (min-width: 1024px) 33vw, (min-width: 640px) 50vw, 100vw" /> : <ImageIcon aria-hidden />}
                  <span className={css.tags}>
                    {typeLabel && <span>{typeLabel}</span>}
                    {property.offersEventHire && !isLongStay && <span title="Also approved for event hire"><PartyPopper aria-hidden />Events</span>}
                  </span>
                  {photos.length > 0 && <span className={css.shots}><ImageIcon aria-hidden />{photos.length}</span>}
                </button>
                <div className={css.line}><i role="img" aria-label={isLongStay ? "Rented by the month" : "Rented by the night"} title={isLongStay ? "Rented by the month" : "Rented by the night"}>{isLongStay ? <CalendarRange aria-hidden /> : <Moon aria-hidden />}</i></div>
                <div className={css.about}>
                  <h2 title={property.title}>{property.title}</h2>
                  <p className={css.place} title={location}>{location || "Location not set"}</p>
                  <p className={css.price}>{price > 0 ? <><b>{fmtMoney(price, isLongStay ? property.longStay?.currency : property.currency)}</b><span>{from ? "lowest, " : ""}{isLongStay ? "a month" : "a night"}</span></> : <Link href={`/owner/properties/add?id=${ref}`}>Add a price</Link>}</p>
                </div>
                <ul className={css.facts}>
                  {ratings && <li className={css.rate}>{rating?.averageRating
                    ? <Link href={`/owner/reviews?home=${ref}`} title={`Read the reviews of ${property.title}`}><Star aria-hidden /><b>{rating.averageRating.toFixed(1)}</b>{plural(rating.total, "review", "reviews")}</Link>
                    : <><Star aria-hidden />No reviews yet</>}</li>}
                  {isLongStay
                    ? <li><CalendarCheck aria-hidden />{least ? `${least}-month minimum` : "Whole home"}</li>
                    : <><li><CalendarCheck aria-hidden />{plural(booked, "booking", "bookings")}</li>{roomsSpec.length > 0 && <li className={css.rooms}><BedDouble aria-hidden />{plural(roomsSpec.length, "room type", "room types")}</li>}</>}
                  {property.tourismSite?.name && <li className={css.wild} title={`${property.parkPlacement === "INSIDE" ? "Inside" : "Near"} ${property.tourismSite.name}`}><Trees aria-hidden /><span>{property.tourismSite.name}</span></li>}
                  {events.has(property.id) && <li className={css.hosting}><Link href="/owner/programmes" title={`In ${events.get(property.id)!.title}`}><HandHeart aria-hidden /><span>In {events.get(property.id)!.title}, {events.get(property.id)!.percent}%</span></Link></li>}
                </ul>
                <div className={css.acts}>
                  <button type="button" onClick={() => setSelectedPropertyId(property.id)}><Eye aria-hidden />Preview</button>
                  <Link href={`/owner/properties/add?id=${ref}`} aria-label={`Edit ${property.title}`}><Pencil aria-hidden /><span>Edit</span></Link>
                  <button type="button" data-more onClick={() => setMoreFor(more ? null : property.id)} aria-expanded={more} aria-controls={`more-${property.id}`} aria-label={`More for ${property.title}`} title="More"><MoreHorizontal aria-hidden /></button>
                </div>
                {more && (
                  <div id={`more-${property.id}`} className={css.more} data-more>
                    {property.slug && <Link href={`/public/properties/${property.slug}`} target="_blank" rel="noopener noreferrer"><ArrowUpRight aria-hidden />Public page</Link>}
                    <Link href={`/owner/properties/${ref}/sticker`}><QrCode aria-hidden />Booking sticker</Link>
                    {!isLongStay && <Link href={`/owner/properties/${ref}/events`}><PartyPopper aria-hidden />Hire for events</Link>}
                    {!isLongStay && (property.monthlyStatus || canRentMonthly(property.type)) && <button type="button" onClick={() => { setMoreFor(null); setMonthlyFor(property); }}><CalendarRange aria-hidden />{property.monthlyStatus ? `Monthly, ${property.monthlyStatus.toLowerCase().replace(/_/g, " ")}` : "Also rent monthly"}</button>}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </section>
      {monthlyFor ? (
        <MonthlyAddonDialog propertyKey={monthlyFor.nrmsBookingKey} propertyTitle={monthlyFor.title} onClose={() => { setMonthlyFor(null); setRevision(n => n + 1); }} />
      ) : null}
    </div>
  );
}
