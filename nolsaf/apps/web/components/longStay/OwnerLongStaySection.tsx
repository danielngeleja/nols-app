"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { CalendarDays, ChevronDown, ArrowUpRight, ClipboardCheck, SlidersHorizontal, Layers, KeyRound, House, MapPin, Search } from "lucide-react";
import { OwnerInspections } from "./InspectionHistory";
import apiClient from "@/lib/apiClient";
import { ownerPropertyRefOrId } from "@/lib/ownerPropertyRefs";
import OwnerProblemDesk, { type SupportBooking } from "./OwnerProblemDesk";
import MonthlyAddonDialog from "./MonthlyAddonDialog";
import OwnerPaymentLedger from "./OwnerPaymentLedger";


type Section = "homes" | "payments" | "problems";
type Home = {
  photos?: string[] | null;
  district?: string | null;
  regionName?: string | null;
  id: number | string;
  title: string;
  nrmsBookingKey: string;
  rentalMode?: "NIGHTLY" | "LONG_STAY";
  monthlyStatus?: string | null;
  longStay?: { monthlyRent: number; currency: string; minTermMonths: number } | null;
};

type HomesPage = { items: Home[]; total: number; pageSize: number };
type Booking = SupportBooking & {
  currency: string | null;
  landlordMoveInConfirmed?: boolean;
  landlordPayment?: { paidAt: string | null; balanceDue: number | null; payoutStatus: string | null; payoutAmount: number | null; releasedAt: string | null };
};

const homeColumns = "@4xl:grid-cols-[minmax(0,1.5fr)_minmax(8rem,0.65fr)_minmax(10rem,1fr)_19rem] @4xl:gap-x-4 @4xl:px-5";
const manageHome = "inline-flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-solid border-[#d5e3df] bg-white text-[#27534e] no-underline hover:border-teal-600 hover:bg-teal-50 focus-visible:outline-teal-700";

const action = "inline-flex min-h-9 items-center gap-1.5 rounded-md border border-solid border-slate-300 bg-white px-3 text-sm font-semibold text-[#02665e] no-underline hover:bg-[#edf7f3] focus-visible:ring-2 focus-visible:ring-[#02665e]";

function money(amount?: number | null, currency?: string | null) {
  return amount == null || !currency ? "—" : currency + " " + amount.toLocaleString("en-US", { maximumFractionDigits: 2 });
}

type Inspection = { status: string; validUntil?: string | null };
type HomeDetails = {
  inspection?: Inspection;
  availableFrom?: string | null;
  availability?: string;
  units?: { code: string; label: string; limit: number }[];
};

const INSPECTION_LABELS: Record<string, string> = {
  PASSED: "Passed", PENDING: "Pending", IN_REVIEW: "Under review", FOLLOW_UP: "Follow-up needed", EXPIRED: "Expired",
};

function homeDate(iso: string) {
  return iso === "9999-12-31" ? "To be confirmed" : new Date(iso + "T00:00:00Z").toLocaleDateString("en-GB", { dateStyle: "medium", timeZone: "UTC" });
}

function HomeCover({ home }: { home: Home }) {
  const [failed, setFailed] = useState(false);
  const photo = Array.isArray(home.photos) ? home.photos.find(src => typeof src === "string" && src.trim()) : undefined;
  return (
    <div className="relative size-12 shrink-0 overflow-hidden rounded-lg bg-[#edf4f2] @lg:w-16">
      {photo && !failed ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={photo} alt="" loading="lazy" onError={() => setFailed(true)} className="absolute inset-0 h-full w-full object-cover" />
      ) : (
        <div className="absolute inset-0 grid place-items-center text-[#79978d]" style={{ backgroundImage: "repeating-linear-gradient(135deg,transparent 0 13px,#dae4de 13px 14px)" }}>
          <House aria-hidden className="size-10" strokeWidth={1.25} />
        </div>
      )}
    </div>
  );
}

function HomeAvailability({ home }: { home: Home }) {

  const [details, setDetails] = useState<HomeDetails | null>(null);
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);

  useEffect(() => {

    const controller = new AbortController();
    setFailed(false);
    async function load() {
      try {
        if (home.rentalMode === "LONG_STAY") {
          const { data } = await apiClient.get<{
            longStayInspection?: Inspection;
            longStayAvailability?: { availableFrom: string; availableNow: boolean; reserved: boolean };
          }>("/api/owner/properties/" + encodeURIComponent(home.id), { signal: controller.signal });
          const availability = data.longStayAvailability;
          if (!controller.signal.aborted) setDetails({
            inspection: data.longStayInspection,
            availableFrom: availability?.availableFrom,
            availability: availability ? availability.availableNow ? "Available now" : availability.reserved ? "Reserved" : "See next available date" : undefined,
          });
        } else {
          const { data } = await apiClient.get<{
            inspection?: Inspection;
            rooms: { code: string; label: string }[];
            addon: { rooms: { roomCode: string; maxLeases: number }[] | null } | null;
          }>("/api/owner/long-stay/addon/" + encodeURIComponent(home.nrmsBookingKey), { params: { inspection: "1" }, signal: controller.signal });
          const units = data.addon?.rooms?.map(room => ({
            code: room.roomCode, label: data.rooms.find(unit => unit.code === room.roomCode)?.label ?? room.roomCode, limit: room.maxLeases,
          }));
          if (!controller.signal.aborted) setDetails({ inspection: data.inspection, units });
        }
      } catch {
        if (!controller.signal.aborted) setFailed(true);
      }
    }
    void load();
    return () => controller.abort();
  }, [home.id, home.nrmsBookingKey, home.rentalMode, retry]);

  return (
    <div className="border-0 border-t border-solid border-[#deebe6] bg-[#f2f8f6] px-4 py-3 @4xl:pl-[6rem] text-[13px] text-slate-700">
      {failed ? <p className="m-0 text-red-700">Could not load the details. <button type="button" className={action} onClick={() => setRetry(value => value + 1)}>Retry</button></p>
        : !details ? <p role="status" className="m-0">Loading details…</p>
        : <div className="flex flex-wrap gap-x-10 gap-y-2 leading-6">
          <p className="m-0"><strong>Inspection</strong> · {details.inspection ? INSPECTION_LABELS[details.inspection.status] ?? "Unknown" : "Status unavailable"}
            {details.inspection?.status === "PASSED" && details.inspection.validUntil ? " · Valid to " + homeDate(details.inspection.validUntil) : ""}</p>
          {details.availability && <p className="m-0"><strong>Availability</strong> · {details.availability}
            {details.availableFrom && details.availability !== "Available now" ? " · From " + homeDate(details.availableFrom) : ""}</p>}
          {details.units?.length ? <ul className="m-0 pl-4">
            {details.units.map(unit => <li key={unit.code}>{unit.label} · Up to {unit.limit} {unit.limit === 1 ? "unit" : "units"} configured for monthly stays</li>)}
          </ul> : null}
        </div>}
    </div>
  );
}

function HomeRow({ home, onManage }: { home: Home; onManage: () => void }) {
  const [expanded, setExpanded] = useState(false);
  const ref = encodeURIComponent(ownerPropertyRefOrId(home.id));
  const listing = home.rentalMode === "LONG_STAY";
  const terms = home.longStay;
  const status = home.monthlyStatus;
  const location = Array.from(new Set([home.district, home.regionName].filter(Boolean))).join(", ");
  const manageLabel = (listing ? "Manage listing for " : "Manage monthly add-on for ") + home.title;
  const manage = <SlidersHorizontal aria-hidden className="size-4" />;
  const TypeIcon = listing ? KeyRound : Layers;

  return (
    <li className="border-0 border-t border-solid border-[#e5ecea] transition-colors hover:bg-[#fafcfb] has-[[aria-expanded=true]]:bg-[#f5fbf9]">
      <div className={"grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 gap-y-2 px-3 py-3 @lg:px-5 " + homeColumns}>
        <div className="col-span-2 flex min-w-0 items-center gap-3 @4xl:col-span-1">
          <HomeCover home={home} />
          <div className="min-w-0">
            <h3 className="m-0 text-[15px] font-semibold leading-5 tracking-tight text-slate-950 [overflow-wrap:anywhere]">{home.title || "Home"}</h3>
            {location && <p className="mb-0 mt-1 flex items-start gap-1 text-xs leading-4 text-slate-500 [overflow-wrap:anywhere]">
              <MapPin aria-hidden className="mt-px size-3.5 shrink-0" />{location}
            </p>}
          </div>
        </div>
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 @lg:text-[13px]">
          <TypeIcon aria-hidden className={listing ? "size-4 text-[#02665e]" : "size-4 text-indigo-600"} />
          {listing ? "Monthly listing" : "Monthly add-on"}
        </span>
        <div className="flex flex-col items-end gap-0.5 text-right text-xs text-slate-500 @4xl:items-start @4xl:text-left">
          {terms && <>
            <span className="text-[13px] font-semibold tabular-nums text-slate-900">{money(terms.monthlyRent, terms.currency)} <span className="text-xs font-normal text-slate-500">/ mo</span></span>
            <span>{terms.minTermMonths} {terms.minTermMonths === 1 ? "month" : "months"} minimum</span>
          </>}
          {!listing && <span className={"inline-flex items-center gap-1.5 rounded-full px-2 py-1 font-medium capitalize " + (status === "APPROVED" ? "bg-emerald-50 text-emerald-800" : "bg-slate-100 text-slate-700")}>
            <span className="size-1.5 rounded-full bg-current" />{status?.replace(/_/g, " ").toLowerCase() || "Status unavailable"}
          </span>}
          {listing && !terms && "Terms unavailable"}
        </div>
        <div className="col-span-2 flex flex-wrap items-center justify-end gap-2 @4xl:col-span-1">
          <button type="button" aria-expanded={expanded} onClick={() => setExpanded(value => !value)}
            title="Availability and inspection" aria-label={"Details for " + home.title + ", availability and inspection"}
            className="mr-auto inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-md border-0 bg-transparent p-0 text-xs font-semibold text-[#075b50] hover:underline focus-visible:outline-teal-700 @4xl:mr-2">
            <ClipboardCheck className="size-4" aria-hidden />Details
            <ChevronDown className={expanded ? "size-3.5 rotate-180" : "size-3.5"} aria-hidden />
          </button>
          <Link className="inline-flex min-h-9 items-center justify-center gap-1.5 rounded-lg bg-[#02665e] px-3 text-[13px] font-semibold text-white no-underline hover:bg-[#014e47] hover:text-white focus-visible:outline-teal-700" href={"/owner/properties/" + ref + "/availability"} aria-label={"Calendar for " + home.title}>
            <CalendarDays className="size-4" aria-hidden />Calendar
          </Link>
          {listing ? <Link aria-label={manageLabel} title={manageLabel} className={manageHome} href={"/owner/properties/add?id=" + ref}>{manage}</Link>
            : home.nrmsBookingKey && <button aria-label={manageLabel} title={manageLabel} className={manageHome} type="button" onClick={onManage}>{manage}</button>}
        </div>
      </div>
      {expanded && <HomeAvailability home={home} />}
    </li>
  );
}

export default function OwnerLongStaySection({ section }: { section: Section }) {
  const [filter, setFilter] = useState<"all" | "listing" | "addon">("all");
  const [homes, setHomes] = useState<Home[]>([]);
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [query, setQuery] = useState("");
  const [monthlyHome, setMonthlyHome] = useState<Home | null>(null);


  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError(false);
    async function load() {
      try {
        if (section === "homes") {
          const loadHomes = (page: number) => apiClient.get<HomesPage>("/api/owner/properties/mine", {
            params: { status: "APPROVED", page, pageSize: 100 }, signal: controller.signal,
          }).then(response => response.data);
          const first = await loadHomes(1);
          const properties = [...first.items];
          const pages = Math.ceil(first.total / first.pageSize);
          for (let page = 2; page <= pages && !controller.signal.aborted; page++) {
            properties.push(...(await loadHomes(page)).items);
          }
          if (!controller.signal.aborted) setHomes(properties.filter(home => home.rentalMode === "LONG_STAY" || Boolean(home.monthlyStatus)));
        } else {
          const { data } = await apiClient.get<{ items: Booking[] }>("/api/owner/long-stay/tenancies", { params: { scope: section }, signal: controller.signal });
          if (!controller.signal.aborted) setBookings(data.items);
        }
      } catch {
        if (!controller.signal.aborted) setError(true);
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }
    void load();
    return () => controller.abort();
  }, [section, refresh]);

  if (section === "payments") {
    return <OwnerPaymentLedger bookings={bookings} loading={loading} error={error}
      refresh={() => { setError(false); setLoading(true); setRefresh(value => value + 1); }} />;
  }

  if (section === "problems") {
    return <OwnerProblemDesk bookings={bookings} loading={loading} error={error}
      refresh={() => { setError(false); setLoading(true); setRefresh(value => value + 1); }} />;
  }

  const search = query.trim().toLowerCase();
  const listings = homes.filter(home => home.rentalMode === "LONG_STAY").length;
  const visibleHomes = homes.filter(home =>
    (filter === "all" || (filter === "listing") === (home.rentalMode === "LONG_STAY")) &&
    [home.title, home.district, home.regionName].join(" ").toLowerCase().includes(search)
  );
  return (
    <section className="@container overflow-hidden rounded-xl border border-solid border-[#d7e4df] bg-white">
          <header className="flex flex-wrap items-center justify-between gap-2 px-3 pt-4 @lg:px-5">
            <div className="flex items-center gap-2.5">
              <span className="grid size-9 place-items-center rounded-lg bg-[#e9f4f0] text-[#02665e]"><House className="size-5" aria-hidden /></span>
              <h1 className="m-0 text-lg font-semibold tracking-tight text-slate-950 @lg:text-xl">Homes &amp; availability</h1>
            </div>
            <Link href="/owner/properties/approved" className="inline-flex min-h-8 items-center gap-1 text-xs font-semibold text-[#02665e] no-underline hover:underline @lg:text-[13px]">
              All properties <ArrowUpRight className="size-4" aria-hidden />
            </Link>
          </header>
          <OwnerInspections />
          <div className="mt-3 flex flex-col-reverse justify-between gap-1 px-3 @lg:px-5 @2xl:flex-row @2xl:items-center">
            <div role="group" aria-label="Monthly home type" className="flex flex-wrap gap-x-4 @lg:gap-x-6">
              {([["all", "All homes", homes.length], ["listing", "Listings", listings], ["addon", "Add-ons", homes.length - listings]] as const).map(([key, label, count]) => (
                <button type="button" key={key} aria-pressed={filter === key} onClick={() => setFilter(key)}
                  className="inline-flex min-h-12 cursor-pointer items-center gap-1.5 border-0 border-b-2 border-solid border-transparent bg-transparent px-0 text-xs font-semibold text-slate-500 hover:text-teal-900 focus-visible:outline-teal-700 aria-pressed:border-[#02665e] aria-pressed:text-[#02665e] @lg:text-[13px]">
                  {label}{!loading && !error && <span className={"rounded px-1.5 py-px text-[11px] tabular-nums " + (key === filter ? "bg-[#e5f3ee]" : "bg-slate-100")}>{count}</span>}
                </button>
              ))}
            </div>
            <label className="relative w-full @2xl:mb-2 @2xl:w-72">
              <span className="sr-only">Search by home or location</span>
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-500" aria-hidden />
              <input type="search" value={query} onChange={event => setQuery(event.target.value)} placeholder="Search by home or location" className="h-9 w-full rounded-lg border border-solid border-[#d7e4df] bg-white pl-9 pr-3 text-[13px] text-slate-900 placeholder:text-slate-500 focus-visible:outline-2 focus-visible:outline-[#02665e]" />
            </label>
          </div>
          <h2 className="sr-only" aria-live="polite">{!loading && !error && visibleHomes.length + " monthly homes shown"}</h2>

      {loading ? <p role="status" className="m-0 p-5 text-sm text-slate-600">Loading…</p>
        : error ? <div className="flex flex-wrap items-center gap-3 rounded-lg border border-solid border-red-200 bg-red-50 p-4">
          <p role="alert" className="m-0 text-sm text-red-800">Could not load this section.</p>
          <button type="button" className={action} onClick={() => setRefresh(value => value + 1)}>Retry</button>
        </div>
        : visibleHomes.length === 0 ? <p className="m-0 rounded-xl border border-solid border-slate-200 bg-white p-5 text-sm text-slate-600">
          {search ? "No records match your search." : filter !== "all" ? "No homes in this category. Select All homes to see every property." : "Your approved monthly homes will appear here."}
        </p>
        : (
          <div>
            <div aria-hidden className={"hidden items-center border-0 border-t border-solid border-[#e0ebe6] bg-[#f4f8f6] py-2.5 text-[11px] font-semibold uppercase tracking-[0.09em] text-[#506961] @4xl:grid " + homeColumns}>
              <span>Property</span><span>Rental type</span><span>Terms / status</span><span className="text-right">Actions</span>
            </div>
            <ul className="m-0 list-none p-0">
              {visibleHomes.map(home => <HomeRow key={home.id} home={home} onManage={() => setMonthlyHome(home)} />)}
            </ul>
          </div>
        )}
      {monthlyHome && <MonthlyAddonDialog propertyKey={monthlyHome.nrmsBookingKey} propertyTitle={monthlyHome.title} onClose={() => { setMonthlyHome(null); setRefresh(value => value + 1); }} />}
    </section>
  );
}
