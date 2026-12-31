"use client";
/* eslint-disable @next/next/no-img-element -- photos already come sized from the image host */
import { useEffect, useState, type ReactNode } from "react";
import apiClient from "@/lib/apiClient";
import {
  ArrowRight, BedDouble, Calendar, CalendarCheck, ChevronDown, CircleCheck, Clock, CreditCard, FileText, Home,
  KeyRound, MapPin, RotateCcw, Search, SlidersHorizontal, Star, X, XCircle, type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import DatePicker from "@/components/ui/DatePicker";
import DateTimeField from "@/components/ui/DateTimeField";
import BookingTypeNav from "@/components/longStay/BookingTypeNav";
import AccountCard, { CardLead, Go } from "@/components/account/AccountCard";
import { ago, leftOf } from "@/components/account/travel";
import MoneyLine, { type Stop } from "@/components/owner-payouts/MoneyLine";
import pay from "@/components/owner-payouts/owner-payouts.module.css";
import PageProblem from "@/components/ui/PageProblem";
import shared from "@/components/account/account.module.css";
import css from "./bookings.module.css";

const api = apiClient;
const PAGE_SIZE = 10;

/** Where a booking stands: unpaid, ahead, now, stayed, and the ones whose time to pay ran out. */
type Tab = "draft" | "active" | "now" | "completed" | "expired";

const BOOKING_SORTS = [
  { key: "smart", label: "What needs you first" },
  { key: "checkin-late", label: "Check-in, latest" },
  { key: "checkin-soon", label: "Check-in, soonest" },
  { key: "booked-new", label: "Newest booking" },
  { key: "amount-high", label: "Highest amount" },
  { key: "amount-low", label: "Lowest amount" },
] as const;
type BookingSort = (typeof BOOKING_SORTS)[number]["key"];

const NIGHT_OPTIONS = [
  { key: "any", label: "Any", min: 0, max: Infinity },
  { key: "short", label: "1-2", min: 1, max: 2 },
  { key: "mid", label: "3-6", min: 3, max: 6 },
  { key: "long", label: "7+", min: 7, max: Infinity },
] as const;
type NightsKey = (typeof NIGHT_OPTIONS)[number]["key"];

/** "2026-09-12" reads as "12 Sep 2026". */
function shortDay(iso: string): string {
  const d = new Date(`${iso}T00:00:00`);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}

/** "DAR-ES-SALAAM" and "dar es salaam" both read as "Dar Es Salaam". */
function tidy(value?: string | null): string {
  return String(value || "").replace(/[-_]+/g, " ").trim().toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
}

function FilterChip({ label, onClear }: { label: string; onClear: () => void }) {
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 py-0.5 pl-2.5 pr-1 text-[11.5px] font-semibold text-slate-700">
      {label}
      <button type="button" aria-label={`Remove ${label}`} onClick={onClear} className="inline-flex h-4 w-4 cursor-pointer items-center justify-center rounded-full border-0 bg-transparent p-0 text-slate-500 hover:bg-slate-200">
        <X className="h-3 w-3" />
      </button>
    </span>
  );
}

type Booking = {
  id: number;
  bookingReference: string;
  property: {
    id: number;
    title: string;
    type: string;
    regionName?: string;
    district?: string;
    city?: string;
    slug?: string;
    photo?: string | null;
  };
  checkIn: string;
  checkOut: string;
  status: string;
  totalAmount: number;
  roomType?: string;
  rooms?: number;
  /** How the stay is sold: by the room, the entire place, or separate units. */
  bookingStyle?: "ROOM" | "ENTIRE" | "UNITS";
  services?: any;
  isValid: boolean;
  isPaid: boolean;
  paymentProcessing?: boolean;
  paymentNeedsReview?: boolean;
  paymentOutcome?: "PROCESSING" | "SLOW" | "FAILED" | "NO_RESULT" | null;
  bookingCode: string | null;
  movedFrom?: { title: string; at: string | null } | null;
  /** NoLSAF is moving this stay: there may be a place to choose. */
  moving?: boolean;
  /** Booked for a sponsored event. `tickets` is set once entries are paid. */
  event?: { title: string; entries: number; amount: number; tickets: string | null } | null;
  paymentCase?: { reference?: string; status: string; resolution?: string | null; createdAt: string; updatedAt: string } | null;
  paymentReportEligibility?: { state: "CODE_AVAILABLE" | "READY" | "WAITING" | "UNVERIFIED"; availableAt: string | null };
  codeStatus: string | null;
  /** CAN_REVIEW once the stay is finished and not yet reviewed; REVIEWED after. */
  reviewState?: "CAN_REVIEW" | "REVIEWED" | null;
  invoice?: {
    invoiceNumber?: string;
    receiptNumber?: string;
    status?: string;
  };
  dashboardBucket?: "DRAFT" | "PAID" | string;
  draftExpiresAt?: string | null;
  draftExpiryStatus?: "ACTIVE" | "EXPIRED" | null;
  draftAvailability?: {
    available: boolean;
    status: "AVAILABLE" | "UNAVAILABLE" | "PROPERTY_UNAVAILABLE";
    reason: "AVAILABLE" | "BOOKED" | "BLOCKED" | "FULL" | "PROPERTY_UNAVAILABLE";
    message: string;
    checkedAt: string;
    requestedRooms: number;
    availableRooms: number;
    bookedRooms: number;
    blockedRooms: number;
    selectedRoomType: string | null;
  } | null;
  invoiceId?: number | null;
  invoiceAccessToken?: string | null;
  createdAt: string;
};

const isDraftBooking = (b: Booking) => String(b.dashboardBucket || "").toUpperCase() === "DRAFT";
const isExpiredDraftBooking = (b: Booking) =>
  isDraftBooking(b) && String(b.draftExpiryStatus || "").toUpperCase() === "EXPIRED";

function PaymentCasePanel({ booking, nowTick, onCreated }: { booking: Booking; nowTick: number; onCreated: (reference: string, paymentCase: NonNullable<Booking["paymentCase"]>) => void }) {
  const [open, setOpen] = useState(false);
  const [transactionReference, setTransactionReference] = useState("");
  const [paymentMethod, setPaymentMethod] = useState("");
  const [approximatePaidAt, setApproximatePaidAt] = useState("");
  const [payerPhoneLast4, setPayerPhoneLast4] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [tried, setTried] = useState(false);
  if (booking.bookingCode && !booking.paymentCase) return null;
  const paymentCase = booking.paymentCase;
  const eligibility = booking.paymentReportEligibility;
  const waiting = eligibility?.state === "WAITING" && Boolean(eligibility.availableAt) && new Date(eligibility.availableAt!).getTime() > nowTick;
  const unverified = eligibility?.state === "UNVERIFIED";
  // "YYYY-MM-DDTHH:mm" on the guest's own clock, for the last day and the first time offered.
  const localNow = new Date(nowTick - new Date(nowTick).getTimezoneOffset() * 60_000).toISOString();
  const halfHour = `${localNow.slice(11, 13)}:${Number(localNow.slice(14, 16)) < 30 ? "00" : "30"}`;
  // What still has to be filled, shown under each field once the guest tries to send.
  const missing = {
    method: unverified && !paymentMethod ? "Choose how you paid." : "",
    time: !unverified ? "" : !approximatePaidAt ? "Choose the date and time you paid." : new Date(approximatePaidAt).getTime() > nowTick + 60_000 ? "The payment time cannot be in the future." : "",
    phone: unverified && paymentMethod === "MOBILE_MONEY" && payerPhoneLast4.length !== 4 ? "Enter the last 4 digits of the phone that paid." : "",
  };
  const star = <span className="text-rose-600" aria-hidden>*</span>;
  const note = (id: string, text: string) => tried && text ? <span id={id} className="mt-1 block text-xs font-medium text-rose-700">{text}</span> : null;
  const edge = (text: string) => tried && text ? "border-rose-400" : "border-slate-300";
  const waitMinutes = waiting ? Math.max(1, Math.ceil((new Date(eligibility!.availableAt!).getTime() - nowTick) / 60_000)) : 0;
  const caseMessage = paymentCase?.status === "RESOLVED" && paymentCase.resolution === "NOT_PAID"
    ? "We checked with the payment provider and no payment reached NoLSAF, so no code was issued. If money left your account, contact NoLSAF support with your provider receipt."
    : paymentCase?.status === "RESOLVED"
    ? "Your confirmation was sent to your account and verified contact."
    : paymentCase?.status === "INVENTORY_CONFLICT" || paymentCase?.status === "REFUND_REQUIRED"
    ? "We verified the payment, but the original room needs a rebooking or refund decision. Our team is handling it."
    : paymentCase?.status === "CODE_READY"
    ? "Your code is ready. Our team is checking secure delivery."
    : paymentCase?.status === "UNVERIFIED_REPORT"
    ? "We have your payment details. Our team will check them with the provider before confirming the booking."
    : "Our team is checking the payment with the provider. Please do not pay again while this is open.";
  return (
    <div className={open || paymentCase || waiting ? css.case : css.ask}>
      {paymentCase ? (
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <strong className="text-teal-900">Payment help request</strong>
          <span>{caseMessage}</span>
        </div>
      ) : waiting ? (
        <div className="flex items-start gap-2"><Clock className="mt-0.5 h-4 w-4 shrink-0 text-teal-700" aria-hidden /><div><strong className="block text-teal-900">Payment is processing</strong><span>The provider may still confirm it automatically. If you have paid and no code arrives, you can report it in about {waitMinutes} {waitMinutes === 1 ? "minute" : "minutes"}.</span></div></div>
      ) : (
        <>
          <button type="button" onClick={() => setOpen((value) => !value)} className={shared.link}>
            Paid but got no code?
          </button>
          {open ? (
            <form noValidate className="mt-3 grid gap-3 sm:grid-cols-2" onSubmit={async (event) => {
              event.preventDefault();
              setError(""); setTried(true);
              if (missing.method || missing.time || missing.phone) return;
              setBusy(true);
              try {
                const paidAt = approximatePaidAt ? new Date(approximatePaidAt) : null;
                const response = await api.post("/api/customer/booking-payment-cases", {
                  bookingReference: booking.bookingReference,
                  transactionReference: transactionReference.trim() || undefined,
                  paymentMethod: paymentMethod || undefined,
                  approximatePaidAt: paidAt && Number.isFinite(paidAt.getTime()) ? paidAt.toISOString() : undefined,
                  payerPhoneLast4: paymentMethod === "MOBILE_MONEY" && payerPhoneLast4 ? payerPhoneLast4 : undefined,
                });
                onCreated(booking.bookingReference, response.data.paymentCase);
                setOpen(false);
              } catch (cause: any) {
                setError(cause?.response?.data?.error || "We could not send your report. Please try again.");
              } finally { setBusy(false); }
            }}>
              <p className="m-0 text-slate-600 sm:col-span-2">{unverified ? "We have no completed payment attempt on record. Please share details only if money left your account. We will verify with the provider before confirming your stay." : "Tell us if you paid and still have no code. We will check the provider result."}</p>
              <label className="min-w-0 font-medium text-slate-700">
                Transaction reference <span className="font-normal text-slate-500">(optional)</span>
                <input value={transactionReference} onChange={(event) => setTransactionReference(event.target.value)} maxLength={100} placeholder="From your payment message" className="mt-1 box-border block h-9 w-full min-w-0 max-w-full rounded-lg border border-solid border-slate-300 bg-white px-3 text-sm text-slate-900" />
              </label>
              {unverified ? <label className="min-w-0 font-medium text-slate-700">Payment method {star}
                <select required aria-invalid={tried && Boolean(missing.method)} aria-describedby="payment-method-note" value={paymentMethod} onChange={(event) => setPaymentMethod(event.target.value)} className={`mt-1 box-border block h-9 w-full min-w-0 max-w-full rounded-lg border border-solid ${edge(missing.method)} bg-white px-3 text-sm text-slate-900`}><option value="">Choose method</option><option value="MOBILE_MONEY">Mobile money</option><option value="CARD">Card</option><option value="BANK">Bank transfer</option><option value="OTHER">Other</option></select>
                {note("payment-method-note", missing.method)}
              </label> : null}
              {unverified ? <div className="min-w-0 font-medium text-slate-700">Approximate payment time {star}
                <div className="mt-1">
                  <DateTimeField
                    label="Approximate payment time, required"
                    value={approximatePaidAt}
                    onChangeAction={setApproximatePaidAt}
                    defaultTime={halfHour}
                    allowPast
                    maxDate={localNow.slice(0, 10)}
                    buttonClassName={`box-border h-9 rounded-lg border border-solid ${edge(missing.time)} bg-white text-sm text-slate-900 [font-family:inherit] hover:border-slate-400 focus:border-[#02665e] focus:ring-2 focus:ring-[#02665e]/15`}
                  />
                </div>
                {note("payment-time-note", missing.time)}
              </div> : null}
              {unverified && paymentMethod === "MOBILE_MONEY" ? <label className="min-w-0 font-medium text-slate-700">Payer phone last 4 digits {star}
                <input required aria-invalid={tried && Boolean(missing.phone)} aria-describedby="payment-phone-note" title="The last 4 digits of the phone that paid" inputMode="numeric" pattern="[0-9]{4}" value={payerPhoneLast4} onChange={(event) => setPayerPhoneLast4(event.target.value.replace(/\D/g, "").slice(0, 4))} placeholder="1234" className={`mt-1 box-border block h-9 w-full min-w-0 max-w-full rounded-lg border border-solid ${edge(missing.phone)} bg-white px-3 text-sm text-slate-900`} />
                {note("payment-phone-note", missing.phone)}
              </label> : null}
              <div className="flex items-end sm:col-span-2"><button type="submit" disabled={busy} className="h-9 cursor-pointer rounded-lg border-0 bg-teal-800 px-4 font-semibold text-white disabled:opacity-50">{busy ? "Sending…" : "Report payment"}</button></div>
            </form>
          ) : null}
          {error ? <p role="alert" className="m-0 mt-2 text-rose-700">{error}</p> : null}
        </>
      )}
    </div>
  );
}

function canRequestCancellation(b: Booking): boolean {
  if (!b.bookingCode) return false;
  if (b.status === "CANCELED") return false;
  if (b.codeStatus !== "ACTIVE") return false;
  const now = new Date();
  const checkIn = new Date(b.checkIn);
  return now < checkIn;
}

const ORDER: Tab[] = ["draft", "now", "active", "completed", "expired"];
const TITLES: Record<Tab, string> = { draft: "Waiting for your payment", active: "Coming up", now: "Staying now", completed: "Finished stays", expired: "Never paid" };
const EAT = "Africa/Dar_es_Salaam";
/** Whole days since 1970 for the Tanzania date of a moment. */
const dayOf = (at: string | number) => Math.round(Date.parse(new Intl.DateTimeFormat("en-CA", { timeZone: EAT }).format(new Date(at))) / 86_400_000);
const said = (iso: string, how: Intl.DateTimeFormatOptions) => new Date(iso).toLocaleDateString("en-GB", { timeZone: EAT, ...how });
/** "2 to 6 Jan 2027", or with both months when they differ. */
const span = (from: string, to: string) => `${said(from, { day: "numeric", ...(said(from, { month: "short", year: "numeric" }) === said(to, { month: "short", year: "numeric" }) ? {} : { month: "short" }) })} to ${said(to, { day: "numeric", month: "short", year: "numeric" })}`;
const many = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`;

export default function MyBookingsPage() {
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [loading, setLoading] = useState(true);
  /** The stop open on the line. Until one is touched, the first where something stands. */
  const [picked, setPicked] = useState<Tab | null | undefined>(undefined);
  const [showLost, setShowLost] = useState<boolean | undefined>(undefined);
  const [failed, setFailed] = useState<unknown>(null);
  const [page, setPage] = useState(1);
  const [query, setQuery] = useState("");
  const [sortBy, setSortBy] = useState<BookingSort>("smart");
  const [showFilters, setShowFilters] = useState(false);
  const [datePickerOpen, setDatePickerOpen] = useState(false);
  const [checkInFrom, setCheckInFrom] = useState("");
  const [checkInTo, setCheckInTo] = useState("");
  const [region, setRegion] = useState("");
  const [propertyType, setPropertyType] = useState("");
  const [nightsFilter, setNightsFilter] = useState<NightsKey>("any");
  const [nowTick, setNowTick] = useState(Date.now());

  useEffect(() => {
    loadBookings();
  }, []);

  useEffect(() => {
    const t = window.setInterval(() => setNowTick(Date.now()), 30_000);
    return () => window.clearInterval(t);
  }, []);

  const loadBookings = async () => {
    try {
      setLoading(true);
      setFailed(null);
      // The API already returns exactly what belongs here: unpaid drafts (NEW with an
      // unpaid invoice) + confirmed stays (CONFIRMED/CHECKED_IN/CHECKED_OUT with a code).
      // Keep them all so the count matches the dashboard, and so expired (checked-out)
      // stays still appear under the Expired tab. Cancelled bookings are excluded by the API.
      // The API serves at most 50 per page, so walk the pages: tabs and counts need the whole set.
      const items: Booking[] = [];
      for (let page = 1; page <= 20; page += 1) {
        const response = await api.get(`/api/customer/bookings?pageSize=50&page=${page}`);
        const batch: Booking[] = response.data.items || [];
        items.push(...batch);
        const total = Number(response.data.total || 0);
        if (batch.length < 50 || (total > 0 && items.length >= total)) break;
      }
      const visible = items.filter((b) => isDraftBooking(b) || Boolean(b?.isPaid) || Boolean(b?.bookingCode));
      setBookings(visible);
    } catch (err: any) {
      setFailed(err);
    } finally {
      setLoading(false);
    }
  };

  // Expired means: checkout date has passed (after a completed stay).
  const isExpired = (b: Booking) => {
    return b.status === "CHECKED_OUT" || dayOf(b.checkOut) < dayOf(nowTick);
  };

  // Confirmed paid stays (for the "next stay" line in the header)
  const paidStays = bookings.filter((b) => !isDraftBooking(b));

  // One home per booking.
  const tabOf = (b: Booking): Tab => {
    if (isExpiredDraftBooking(b)) return "expired";
    if (isDraftBooking(b)) return "draft";
    return isExpired(b) ? "completed" : b.status === "CHECKED_IN" ? "now" : "active";
  };
  // Choices come from the customer's own bookings, so every option returns something
  const regionOptions = Array.from(new Set(bookings.map((b) => tidy(b.property.regionName)).filter(Boolean))).sort();
  const typeOptions = Array.from(new Set(bookings.map((b) => tidy(b.property.type)).filter(Boolean))).sort();
  const filterCount = (checkInFrom ? 1 : 0) + (region ? 1 : 0) + (propertyType ? 1 : 0) + (nightsFilter !== "any" ? 1 : 0);
  const clearFinders = () => {
    setQuery("");
    setCheckInFrom("");
    setCheckInTo("");
    setRegion("");
    setPropertyType("");
    setNightsFilter("any");
    setPage(1);
  };
  const queryWords = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const fromMs = checkInFrom ? new Date(`${checkInFrom}T00:00:00`).getTime() : null;
  const toMs = checkInTo ? new Date(`${checkInTo}T23:59:59`).getTime() : null;
  const nightsRange = NIGHT_OPTIONS.find((o) => o.key === nightsFilter) || NIGHT_OPTIONS[0];
  const timeOf = (v?: string | null) => (v ? new Date(v).getTime() || 0 : 0);
  const at = (tab: Tab) => bookings.filter((b) => tabOf(b) === tab);
  const counts = Object.fromEntries(ORDER.map((tab) => [tab, at(tab).length])) as Record<Tab, number>;
  // Looking for something goes through every booking, wherever it stands.
  const finding = Boolean(query.trim()) || filterCount > 0;
  const sorted = bookings
    .filter((b) => {
      if (queryWords.length) {
        const bag = [b.property.title, b.property.type, b.property.regionName, b.property.district, b.property.city, b.bookingCode, b.bookingReference, b.roomType]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        if (!queryWords.every((w) => bag.includes(w))) return false;
      }
      const ci = timeOf(b.checkIn);
      if (fromMs != null && ci < fromMs) return false;
      if (toMs != null && ci > toMs) return false;
      if (region && tidy(b.property.regionName) !== region) return false;
      if (propertyType && tidy(b.property.type) !== propertyType) return false;
      if (nightsFilter !== "any") {
        const n = Math.round((timeOf(b.checkOut) - ci) / 86400000);
        if (n < nightsRange.min || n > nightsRange.max) return false;
      }
      return true;
    })
    .sort((a, b) => {
      if (sortBy === "smart") {
        const byGroup = ORDER.indexOf(tabOf(a)) - ORDER.indexOf(tabOf(b));
        // What is ahead starts with the nearest one. Everything behind starts with the latest.
        return byGroup || (tabOf(a) === "active" ? timeOf(a.checkIn) - timeOf(b.checkIn) : timeOf(b.checkIn) - timeOf(a.checkIn));
      }
      if (sortBy === "checkin-soon") return timeOf(a.checkIn) - timeOf(b.checkIn);
      if (sortBy === "booked-new") return timeOf(b.createdAt) - timeOf(a.createdAt);
      if (sortBy === "amount-high") return Number(b.totalAmount || 0) - Number(a.totalAmount || 0);
      if (sortBy === "amount-low") return Number(a.totalAmount || 0) - Number(b.totalAmount || 0);
      return timeOf(b.checkIn) - timeOf(a.checkIn);
    });

  const open = picked === undefined ? ORDER.find((tab) => tab !== "expired" && counts[tab]) ?? null : picked;
  const rows = finding ? sorted : sorted.filter((b) => tabOf(b) === open);
  const lost = sorted.filter((b) => tabOf(b) === "expired");
  // Somebody may have just paid for one of these, so it opens by itself while that is still fresh.
  const lostOpen = showLost ?? lost.some((b) => (b.paymentCase && b.paymentCase.status !== "RESOLVED") || nowTick - timeOf(b.draftExpiresAt) < 2 * 86_400_000);

  // Time-left helper for draft payment windows.
  const draftTimeLeft = (b: Booking): string | null => {
    if (!b.draftExpiresAt) return null;
    const until = new Date(b.draftExpiresAt).getTime();
    return until > nowTick ? leftOf(until, nowTick) : null;
  };

  const today = dayOf(nowTick);
  /** Where a paid stay is, in two or three words. */
  const whenOf = (b: Booking) => {
    const away = dayOf(b.checkIn) - today;
    return b.status === "CHECKED_IN" ? "Staying now" : isExpired(b) ? ago(b.checkOut) : away > 1 ? `In ${away} days` : away === 1 ? "Tomorrow" : away === 0 ? "Today" : "Not checked in yet";
  };
  const nextStay = paidStays.filter((b) => !isExpired(b)).sort((a, b) => Number(Boolean(b.moving)) - Number(Boolean(a.moving)) || timeOf(a.checkIn) - timeOf(b.checkIn))[0];
  const toPay = bookings.find((b) => tabOf(b) === "draft" && b.invoiceId && b.invoiceAccessToken && draftTimeLeft(b));
  const lastStay = at("completed").sort((a, b) => timeOf(b.checkOut) - timeOf(a.checkOut))[0], unrated = at("completed").find((b) => b.reviewState === "CAN_REVIEW");
  const openHref = (b: Booking) => `/account/bookings/${encodeURIComponent(b.bookingReference)}`;
  const addCase = (reference: string, paymentCase: NonNullable<Booking["paymentCase"]>) => setBookings((items) => items.map((item) => (item.bookingReference === reference ? { ...item, paymentCase } : item)));

  if (loading) return <div className={css.wait} role="status" aria-label="Loading your stays"><i /><i /><i /><i /></div>;

  const stop = (key: Tab, label: string, Icon: LucideIcon, more: Partial<Stop<Tab>> = {}): Stop<Tab> => ({ key, label, Icon, amount: counts[key], count: counts[key], ...more });
  const row = (b: Booking) => {
    const tab = tabOf(b);
    return tab === "expired" ? <Lost key={b.bookingReference} b={b} now={nowTick} onCase={addCase} /> : tab === "draft" ? <Unpaid key={b.bookingReference} b={b} now={nowTick} left={draftTimeLeft(b)} onCase={addCase} /> : <Stay key={b.bookingReference} b={b} when={whenOf(b)} over={tab === "completed"} href={openHref(b)} now={nowTick} onCase={addCase} />;
  };
  const cancellations = <Link href="/account/cancellations">Cancellations</Link>;
  const lead = failed ? null : toPay ? (
    <CardLead label="Left to pay" big={draftTimeLeft(toPay)!} says={[{ text: `${toPay.property.title}, ${span(toPay.checkIn, toPay.checkOut)}. The room is released if it is not paid.`, warm: true }]}><Go href={payHrefOf(toPay)} main><CreditCard aria-hidden />Pay now</Go></CardLead>
  ) : nextStay ? (
    <CardLead label={nextStay.moving ? "Your stay is being moved" : nextStay.status === "CHECKED_IN" ? "You are staying at" : "Your next stay"} big={nextStay.moving || nextStay.status === "CHECKED_IN" ? nextStay.property.title : whenOf(nextStay)} says={[{ text: nextStay.moving ? "Same dates, and nothing more to pay." : nextStay.status === "CHECKED_IN" ? `Until ${said(nextStay.checkOut, { day: "numeric", month: "long" })}.` : `${nextStay.property.title}, ${span(nextStay.checkIn, nextStay.checkOut)}.`, warm: nextStay.moving }]}><Go href={`${openHref(nextStay)}${nextStay.moving ? "#move" : ""}`} main>{nextStay.moving ? "See options" : "Open my pass"}</Go></CardLead>
  ) : lastStay ? (
    <CardLead label="Your last stay" big={ago(lastStay.checkOut)} says={[{ text: `${lastStay.property.title}, ${span(lastStay.checkIn, lastStay.checkOut)}.` }, ...(unrated ? [{ text: `${unrated.bookingReference === lastStay.bookingReference ? "It" : unrated.property.title} waits for your rating.`, warm: true }] : [])]}>{unrated ? <Go href={`${openHref(unrated)}#rate`}><Star aria-hidden />Rate it</Go> : null}<Go href="/public/properties" main><Search aria-hidden />Find a stay</Go></CardLead>
  ) : (
    <CardLead label="Your next stay" big="Where to next?" says={[{ text: "Your pass and check-in code show here once you book." }]}><Go href="/account/cancellations">Cancellations</Go><Go href="/public/properties" main><Search aria-hidden />Find a stay</Go></CardLead>
  );

  return (
    <div className={shared.page}>
      <AccountCard title="My stays" says={<p>From paying for a room to rating it.</p>} side={<BookingTypeNav current="nightly" />}>
        {failed ? <PageProblem what="page" title="Your stays did not open" cause={failed} onRetry={loadBookings} compact /> : lead}
        {!failed && bookings.length ? (
          <>
            <MoneyLine label="Your stays, step by step" open={finding ? null : open} onOpen={(key) => { clearFinders(); setPicked(key); }}
              stops={[stop("draft", "To pay", CreditCard, { held: true }), stop("active", "Coming up", CalendarCheck, { strong: true }), stop("now", "Staying now", BedDouble, { strong: true }), stop("completed", "Finished", CircleCheck)]} />

            <section className={pay.part} aria-label="Stays">
              <div className={css.top}>
                <h2>{finding ? `${rows.length} found` : open ? TITLES[open] : "Touch a stop to see its stays"}</h2>
                {cancellations}
                <div className={css.find}>
                  <label><Search aria-hidden /><input type="search" data-field-focus aria-label="Search your stays" placeholder="Place or booking code" value={query} onChange={(event) => { setQuery(event.target.value); setPage(1); }} /></label>
                  <button type="button" aria-expanded={showFilters} aria-controls="booking-filters" aria-label="Filters" title="Filters" data-on={showFilters || filterCount > 0 || undefined} onClick={() => setShowFilters((shown) => !shown)}><SlidersHorizontal aria-hidden />{filterCount || null}</button>
                </div>
              </div>
              {showFilters ? (
          <div id="booking-filters" className="mx-[14px] mt-1 grid gap-x-4 gap-y-3 rounded-lg border border-solid border-[#dfebe7] bg-[#f7fbf9] p-3 sm:mx-5 sm:grid-cols-2 sm:p-4 lg:grid-cols-5">
            {/* Every filter: a label on one line, then one 40px control */}
            <div className="relative min-w-0">
              <div className="text-[11.5px] font-bold text-slate-600">Check-in dates</div>
              <button
                type="button"
                aria-haspopup="dialog"
                aria-expanded={datePickerOpen}
                onClick={() => setDatePickerOpen((v) => !v)}
                className={`mt-1.5 flex h-10 w-full cursor-pointer items-center gap-2 rounded-md border border-solid bg-white px-3 text-left text-[13px] font-semibold transition-colors ${
                  checkInFrom || datePickerOpen ? "border-[#02665e] text-slate-900" : "border-[#a9cfc3] text-slate-500 hover:border-slate-400"
                }`}
              >
                <Calendar className={`h-4 w-4 flex-shrink-0 ${checkInFrom ? "text-[#02665e]" : "text-slate-400"}`} aria-hidden />
                <span className="min-w-0 flex-1 truncate">
                  {checkInFrom ? `${shortDay(checkInFrom)} to ${checkInTo ? shortDay(checkInTo) : "any"}` : "Any dates"}
                </span>
                {checkInFrom ? (
                  <span
                    role="button"
                    tabIndex={0}
                    aria-label="Clear dates"
                    onClick={(e) => {
                      e.stopPropagation();
                      setCheckInFrom("");
                      setCheckInTo("");
                      setPage(1);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        e.stopPropagation();
                        setCheckInFrom("");
                        setCheckInTo("");
                        setPage(1);
                      }
                    }}
                    className="inline-flex h-5 w-5 flex-shrink-0 items-center justify-center rounded-full text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                  >
                    <X className="h-3.5 w-3.5" />
                  </span>
                ) : null}
              </button>
              {datePickerOpen ? (
                <div className="absolute left-0 top-full z-50 mt-2 max-w-[calc(100vw-2rem)]">
                  <DatePicker
                    selected={checkInFrom ? (checkInTo ? [checkInFrom, checkInTo] : checkInFrom) : undefined}
                    allowRange
                    allowPast
                    resetRangeAnchor
                    onSelectAction={(value) => {
                      if (Array.isArray(value)) {
                        setCheckInFrom(value[0] || "");
                        setCheckInTo(value[value.length - 1] || "");
                        setDatePickerOpen(false);
                      } else {
                        setCheckInFrom(value);
                        setCheckInTo("");
                      }
                      setPage(1);
                    }}
                    onCloseAction={() => setDatePickerOpen(false)}
                  />
                </div>
              ) : null}
            </div>

            <label className="block min-w-0">
              <span className="block text-[11.5px] font-bold text-slate-600">Region</span>
              <span className="relative mt-1.5 block">
                <select
                  value={region}
                  onChange={(e) => {
                    setRegion(e.target.value);
                    setPage(1);
                  }}
                  className="h-10 w-full cursor-pointer appearance-none bg-none rounded-md border border-solid border-[#a9cfc3] bg-white pl-3 pr-9 text-[13px] font-semibold text-slate-800 transition-colors hover:border-slate-400 focus:border-[#02665e] focus:outline-none"
                >
                  <option value="">All regions</option>
                  {regionOptions.map((r) => (
                    <option key={r} value={r}>{r}</option>
                  ))}
                </select>
                <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden />
              </span>
            </label>

            <label className="block min-w-0">
              <span className="block text-[11.5px] font-bold text-slate-600">Property type</span>
              <span className="relative mt-1.5 block">
                <select
                  value={propertyType}
                  onChange={(e) => {
                    setPropertyType(e.target.value);
                    setPage(1);
                  }}
                  className="h-10 w-full cursor-pointer appearance-none bg-none rounded-md border border-solid border-[#a9cfc3] bg-white pl-3 pr-9 text-[13px] font-semibold text-slate-800 transition-colors hover:border-slate-400 focus:border-[#02665e] focus:outline-none"
                >
                  <option value="">All types</option>
                  {typeOptions.map((t) => (
                    <option key={t} value={t}>{t}</option>
                  ))}
                </select>
                <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden />
              </span>
            </label>

            <div className="min-w-0">
              <div className="text-[11.5px] font-bold text-slate-600">Nights</div>
              <div role="radiogroup" aria-label="Nights" className="mt-1.5 flex h-10 rounded-md bg-white p-1 ring-1 ring-[#a9cfc3]">
                {NIGHT_OPTIONS.map((o) => (
                  <button
                    key={o.key}
                    type="button"
                    role="radio"
                    aria-checked={nightsFilter === o.key}
                    onClick={() => {
                      setNightsFilter(o.key);
                      setPage(1);
                    }}
                    className={`h-full min-w-0 flex-1 cursor-pointer whitespace-nowrap rounded-lg border-0 px-1 text-[12.5px] font-semibold transition-colors ${
                      nightsFilter === o.key ? "bg-[#02665e] text-white shadow-sm" : "bg-transparent text-slate-600 hover:bg-slate-100"
                    }`}
                  >
                    {o.label}
                  </button>
                ))}
              </div>
            </div>

            <label className="block min-w-0">
              <span className="block text-[11.5px] font-bold text-slate-600">Order</span>
              <span className="relative mt-1.5 block">
                <select value={sortBy} onChange={(e) => { setSortBy(e.target.value as BookingSort); setPage(1); }} className="h-10 w-full cursor-pointer appearance-none bg-none rounded-md border border-solid border-[#a9cfc3] bg-white pl-3 pr-9 text-[13px] font-semibold text-slate-800 focus:border-[#02665e] focus:outline-none">
                  {BOOKING_SORTS.map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}
                </select>
                <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden />
              </span>
            </label>
          </div>
              ) : null}
              {finding ? (
                <div className={css.chips}>
                  {checkInFrom ? <FilterChip label={`${shortDay(checkInFrom)} to ${checkInTo ? shortDay(checkInTo) : "any"}`} onClear={() => { setCheckInFrom(""); setCheckInTo(""); setPage(1); }} /> : null}
                  {region ? <FilterChip label={region} onClear={() => { setRegion(""); setPage(1); }} /> : null}
                  {propertyType ? <FilterChip label={propertyType} onClear={() => { setPropertyType(""); setPage(1); }} /> : null}
                  {nightsFilter !== "any" ? <FilterChip label={`${NIGHT_OPTIONS.find((o) => o.key === nightsFilter)?.label} nights`} onClear={() => { setNightsFilter("any"); setPage(1); }} /> : null}
                  <button type="button" className={shared.link} onClick={clearFinders}>Clear all</button>
                </div>
              ) : null}
              {rows.length ? <div className={css.list}>{rows.slice(0, page * PAGE_SIZE).map(row)}</div> : finding ? <p className={pay.none}>Nothing matches. Try another word, or clear all.</p> : null}
              {rows.length > page * PAGE_SIZE ? <button type="button" className={pay.more} onClick={() => setPage(page + 1)}>Show {Math.min(PAGE_SIZE, rows.length - page * PAGE_SIZE)} more</button> : null}
            </section>

            {!finding && lost.length ? (
              <section className={pay.part}>
                <button type="button" className={css.fold} aria-expanded={lostOpen} onClick={() => setShowLost(!lostOpen)}><XCircle aria-hidden /><b>{many(lost.length, "booking")} never paid</b><span>Paid for one but got no code? Tell us here.</span><ChevronDown aria-hidden /></button>
                {lostOpen ? <div className={css.lostList}>{lost.map(row)}</div> : null}
              </section>
            ) : null}
          </>
        ) : null}
      </AccountCard>
    </div>
  );
}

type RowProps = { b: Booking; now: number; onCase: (reference: string, paymentCase: NonNullable<Booking["paymentCase"]>) => void };
const payHrefOf = (b: Booking) => `/public/booking/payment?invoiceId=${encodeURIComponent(String(b.invoiceId))}&accessToken=${encodeURIComponent(String(b.invoiceAccessToken))}`;
const againHref = (b: Booking) => (b.property.slug ? `/public/properties/${encodeURIComponent(b.property.slug)}` : "/public/properties");
const money = (n: number) => `TZS ${Number(n || 0).toLocaleString("en-US")}`;
const Photo = ({ src }: { src: string }) => <img src={src} alt="" loading="lazy" />;
const placeOf = (b: Booking) => [b.property.district, b.property.city, b.property.regionName].map(tidy).filter(Boolean).filter((p, i, all) => all.indexOf(p) === i).join(", ");
const roomOf = (b: Booking) => [tidy(b.roomType), b.bookingStyle === "ENTIRE" ? "Entire place" : b.rooms ? many(b.rooms, b.bookingStyle === "UNITS" ? "whole unit" : "room") : ""].filter(Boolean).join(", ");

function About({ b, href, chip }: { b: Booking; href: string | null; chip: ReactNode }) {
  const nights = Math.max(1, dayOf(b.checkOut) - dayOf(b.checkIn)), where = placeOf(b), room = roomOf(b);
  return (
    <>
      <div className={css.photo}>{b.property.photo ? <Photo src={b.property.photo} /> : <Home aria-hidden />}</div>
      <div className={css.about}>
        <div className={css.name}><h3>{href ? <Link href={href}>{b.property.title}</Link> : b.property.title}</h3>{chip}</div>
        <p className={css.dates}>{span(b.checkIn, b.checkOut)}<span>{many(nights, "night")}</span></p>
        {where || room ? <p>{where ? <span><MapPin aria-hidden />{where}</span> : null}{room ? <span><BedDouble aria-hidden />{room}</span> : null}</p> : null}
      </div>
    </>
  );
}

function Stay({ b, when, over, href, now, onCase }: RowProps & { when: string; over: boolean; href: string }) {
  return (
    <article className={css.card} data-over={over || undefined}>
      <About b={b} href={href} chip={<span className={css.chip} data-tone={b.moving ? "care" : over ? "past" : "good"}>{b.moving ? "Being moved" : when}</span>} />
      <div className={css.side}>
        <b>{money(b.totalAmount)}</b>
        {!over && b.bookingCode && b.codeStatus === "ACTIVE" ? <span className={css.code}><KeyRound aria-hidden />{b.bookingCode}</span> : null}
        <div className={css.acts}>
          {b.bookingCode ? <Link className={shared.quiet} href={`${href}/receipt`} title="Receipt" aria-label="Receipt"><FileText aria-hidden /></Link> : null}
          {canRequestCancellation(b) ? <Link className={shared.quiet} href={`/account/cancellations?stay=${encodeURIComponent(b.bookingReference)}`}>Cancel</Link> : null}
          {b.moving ? <Link className={shared.go} href={`${href}#move`}>See options</Link>
            : b.reviewState === "CAN_REVIEW" ? <Link className={css.rate} href={`${href}#rate`}><Star aria-hidden />Rate it</Link>
            : over ? <Link className={shared.quiet} href={againHref(b)}><RotateCcw aria-hidden />Book again</Link> : null}
          {b.moving ? null : <Link className={over ? shared.quiet : shared.go} href={href}>Open</Link>}
        </div>
      </div>
      {b.event?.tickets ? <p className={css.more}>{b.event.entries} {b.event.entries === 1 ? "entry" : "entries"} for {b.event.title}. <Link href={b.event.tickets}>Open the tickets</Link></p> : null}
      {b.movedFrom ? <p className={css.more}>Moved here from {b.movedFrom.title}{b.codeStatus === "ACTIVE" ? ". Use the new code" : ""}</p> : null}
      {!b.bookingCode || b.paymentCase ? <PaymentCasePanel booking={b} nowTick={now} onCreated={onCase} /> : null}
    </article>
  );
}

function Unpaid({ b, now, left, onCase }: RowProps & { left: string | null }) {
  const waiting = Boolean(b.paymentProcessing || b.paymentNeedsReview), taken = Boolean(b.draftAvailability && !b.draftAvailability.available);
  // A case NoLSAF closed as "not paid" no longer blocks paying again.
  const notPaid = b.paymentCase?.status === "RESOLVED" && b.paymentCase.resolution === "NOT_PAID", asked = Boolean(b.paymentCase) && !notPaid;
  const canPay = !asked && !taken && !waiting && Boolean(b.invoiceId && b.invoiceAccessToken);
  const [chip, note] = asked ? ["We are checking", "Your payment report is being checked. Do not pay again."]
    : b.paymentNeedsReview ? ["Payment being checked", "We are checking your payment. Do not pay again."]
    : b.paymentOutcome === "SLOW" ? ["Waiting for your network", "Your bank or mobile network has not answered yet. Do not pay again."]
    : b.paymentProcessing ? ["Payment on its way", "Please wait a moment. Do not pay again."]
    : taken ? ["Room taken", b.draftAvailability?.message || "Somebody else booked this room."]
    : notPaid ? ["No payment received", "No payment reached NoLSAF for this booking. You can pay again."]
    : b.paymentOutcome === "FAILED" ? ["Payment failed", "Your last payment did not go through. You can try again."]
    : b.paymentOutcome === "NO_RESULT" ? ["Payment not finished", "If money left your account, tell us below. If not, you can pay again."]
    : ["Not paid yet", "Pay to confirm the stay and get your check-in code."];
  return (
    <article className={css.card} data-care>
      <About b={b} href={null} chip={<span className={css.chip} data-tone="care">{waiting ? <Clock aria-hidden /> : null}{chip}</span>} />
      <div className={css.side}>
        <b>{money(b.totalAmount)}</b>
        {!waiting && !asked && left ? <span className={shared.care}><Clock aria-hidden />{left} left to pay</span> : null}
        <div className={css.acts}>{canPay ? <Link className={shared.go} href={payHrefOf(b)}><CreditCard aria-hidden />Pay now</Link> : asked || waiting ? null : <Link className={shared.quiet} href={againHref(b)}>{taken ? "Choose another room" : "Book again"}<ArrowRight aria-hidden /></Link>}</div>
      </div>
      <p className={css.more}>{note}</p>
      <PaymentCasePanel booking={b} nowTick={now} onCreated={onCase} />
    </article>
  );
}

/** Never paid, and the time to pay is over. One quiet line; touch it to book again or report a payment. */
function Lost({ b, now, onCase }: RowProps) {
  const closed = b.paymentCase?.status === "RESOLVED" && b.paymentCase.resolution === "NOT_PAID", asked = Boolean(b.paymentCase) && !closed;
  const [open, setOpen] = useState(asked);
  return (
    <article className={css.lost}>
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}><b>{b.property.title}</b><span>{span(b.checkIn, b.checkOut)}</span>{asked ? <em>We are checking</em> : null}<strong>{money(b.totalAmount)}</strong><ChevronDown aria-hidden /></button>
      {open ? <div>{asked ? null : <Link className={shared.quiet} href={againHref(b)}><RotateCcw aria-hidden />Book again</Link>}<PaymentCasePanel booking={b} nowTick={now} onCreated={onCase} /></div> : null}
    </article>
  );
}
