"use client";

import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import apiClient from "@/lib/apiClient";
import DatePickerField from "@/components/DatePickerField";
import PaymentDeclarationModal, { type PaymentDeclaration } from "../../../_components/PaymentDeclarationModal";
import { ArrowLeft, BadgeCheck, BedDouble, CalendarDays, Check, CheckCircle2, Clock3, Download, FileCheck2, FileDown, FileText, Loader2, LockKeyhole, ReceiptText, Save, Search, ShieldCheck, Upload, UserRound, Users } from "lucide-react";
import PageProblem from "@/components/ui/PageProblem";

type Guest = {
  clientKey: string; id?: number; roomNumber: number; guestType: "ADULT" | "CHILD"; isLead: boolean;
  fullName: string; phone: string; email: string; nationality: string; dateOfBirth: string;
  documentType: "PASSPORT" | "NATIONAL_ID" | "OTHER"; documentNumber: string; documentExpiry: string;
  documentKey: string; documentMimeType: string; documentResourceType: "image" | "raw";
  status?: string; reviewNote?: string | null;
};
const CHARGE_CATEGORIES = ["RESTAURANT", "BAR", "LAUNDRY", "MINIBAR", "ROOM_SERVICE", "TRANSPORT", "DAMAGE", "OTHER"] as const;
const CATEGORY_LABELS: Record<string, string> = { RESTAURANT: "Restaurant", BAR: "Bar", LAUNDRY: "Laundry", MINIBAR: "Minibar", ROOM_SERVICE: "Room service", TRANSPORT: "Transport", DAMAGE: "Damage", OTHER: "Other" };
const CAP_BASES = [
  { value: "PER_TRAVELLER_PER_NIGHT", label: "per traveller, per night" },
  { value: "PER_TRAVELLER_STAY", label: "per traveller, whole stay" },
  { value: "BOOKING_TOTAL", label: "for the whole booking" },
] as const;
type IncidentalCover = {
  billing: "AGENCY" | "INDIVIDUAL_GUEST" | null;
  scope: "ALL" | "SELECTED" | null;
  categories: string[];
  capAmount: number | null;
  capBasis: string | null;
  headline: string;
  detail: string;
};
type CoverDraft = { billing: "AGENCY" | "INDIVIDUAL_GUEST"; scope: "ALL" | "SELECTED"; categories: string[]; capAmount: string; capBasis: string };

type RosterTraveller = {
  sourceId: string | null; fullName: string | null; nationality: string | null; phone: string | null; email: string | null;
  dateOfBirth: string | null; documentType: Guest["documentType"] | null; documentNumber: string | null; documentExpiry: string | null;
  guestType: Guest["guestType"] | null; documentOnFile: boolean; permitStatus: string | null; missing: string[];
};
type RosterPayload = {
  tour: { code: string; title: string; destination: string | null; startDate: string | null; endDate: string | null; travellerCount: number };
  travellers: RosterTraveller[];
  requiredGuests: number;
};
type Invoice = { id: number; number: string; revision: number; status: string; paymentStatus: string; currency: string; quotedTotal: number; paidNow: number; liveBalance: number; dueAt: string; sentAt: string | null; publicUrl?: string; payerMarkedPaidAt: string | null; payerPaymentReference: string | null; payerPaymentMethod: string | null; payerPaymentAccountName: string | null };
type Payload = {
  booking: { id: number; status: string; property: { title: string } | null; checkIn: string; checkOut: string; adults: number; children: number; rooms: number; receiptNumber: string | null; payment: null };
  commercial: { status: string; settled: boolean; received: number; invoice: Invoice | null; invoices: Invoice[]; payments: Array<{ id: number; amount: number; method: string; reference: string | null; receiptNumber: string; createdAt: string }> };
  manifest: { status: string; incidentalBilling: "AGENCY" | "INDIVIDUAL_GUEST"; incidentalCover: IncidentalCover; requiredGuests: number; guestsAdded: number; documentsUploaded: number; reviewNote: string | null };
  guests: Array<Omit<Guest, "clientKey">>;
  editable: boolean;
};

const blankGuest = (index: number, adults: number, rooms: number): Guest => ({
  clientKey: `${Date.now()}-${index}`, roomNumber: index < adults ? (index % rooms) + 1 : ((index - adults) % rooms) + 1,
  guestType: index < adults ? "ADULT" : "CHILD", isLead: index === 0, fullName: "", phone: "", email: "", nationality: "", dateOfBirth: "",
  documentType: "PASSPORT", documentNumber: "", documentExpiry: "", documentKey: "", documentMimeType: "", documentResourceType: "image",
});
const complete = (guest: Guest) => Boolean(guest.fullName.trim() && guest.nationality.trim() && guest.dateOfBirth && guest.documentNumber.trim() && guest.documentKey);

const METHOD_LABELS: Record<string, string> = { BANK: "Bank transfer", CARD: "Card", MOBILE: "Mobile money", CASH: "Cash" };
const methodLabel = (value: string | null) => (value ? METHOD_LABELS[value] ?? value : "Not stated");
const fmt = (value: string) => new Date(value).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
const money = (value: number) => Math.round(value).toLocaleString();
// dueAt is a date-only column, so compare the stored calendar date directly
// rather than building a Date that a timezone could shift a day either way.
const daysFromToday = (value: string) => {
  const [year, month, day] = String(value).slice(0, 10).split("-").map(Number);
  if (!year || !month || !day) return 0;
  const now = new Date();
  return Math.round((Date.UTC(year, month - 1, day) - Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())) / 86_400_000);
};

export default function AgentGuestManifestPage() {
  const params = useParams<{ id: string }>();
  const bookingId = Number(params.id);
  const [data, setData] = useState<Payload | null>(null);
  const [guests, setGuests] = useState<Guest[]>([]);
  const [cover, setCover] = useState<CoverDraft>({ billing: "INDIVIDUAL_GUEST", scope: "ALL", categories: [], capAmount: "", capBasis: "PER_TRAVELLER_PER_NIGHT" });
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [markingPaid, setMarkingPaid] = useState(false);
  const [declaring, setDeclaring] = useState(false);
  const [startingOnlinePayment, setStartingOnlinePayment] = useState(false);

  const [loadCause, setLoadCause] = useState<unknown>(null);
  const load = useCallback(async () => {
    try {
      const response = await apiClient.get<Payload>(`/api/agent-portal/bookings/${bookingId}/manifest`);
      const next = response.data;
      setData(next);
      const saved = next.manifest.incidentalCover;
      setCover({
        billing: next.manifest.incidentalBilling || "INDIVIDUAL_GUEST",
        scope: saved?.scope ?? "ALL",
        categories: saved?.categories ?? [],
        capAmount: saved?.capAmount != null ? String(saved.capAmount) : "",
        capBasis: saved?.capBasis ?? "PER_TRAVELLER_PER_NIGHT",
      });
      const loaded = next.guests.map((guest, index) => ({ ...guest, clientKey: `saved-${guest.id ?? index}`, fullName: guest.fullName ?? "", phone: guest.phone ?? "", email: guest.email ?? "", nationality: guest.nationality ?? "", dateOfBirth: guest.dateOfBirth ?? "", documentNumber: guest.documentNumber ?? "", documentKey: guest.documentKey ?? "", documentExpiry: guest.documentExpiry ?? "", documentMimeType: guest.documentMimeType ?? "" }));
      while (loaded.length < next.manifest.requiredGuests) loaded.push(blankGuest(loaded.length, next.booking.adults, next.booking.rooms));
      setGuests(loaded); setError(null);
    } catch (cause: any) { setLoadCause(cause); setError(cause?.response?.data?.error || "Traveller details could not be loaded"); }
  }, [bookingId]);
  useEffect(() => { if (Number.isInteger(bookingId) && bookingId > 0) void load(); }, [bookingId, load]);

  const completedCount = useMemo(() => guests.filter(complete).length, [guests]);
  const update = (key: string, patch: Partial<Guest>) => setGuests((current) => current.map((guest) => guest.clientKey === key ? { ...guest, ...patch } : guest));

  // Roster rows are matched to existing cards by document number first, then by
  // name, and only then dropped into a blank card. Nothing already typed is
  // overwritten with an empty value, and an uploaded document is never touched.
  const applyRoster = (travellers: RosterTraveller[]) => {
    const norm = (value: string | null | undefined) => String(value ?? "").trim().toLowerCase();
    const next = guests.map((guest) => ({ ...guest }));
    const claimed = new Set<string>();
    let filled = 0;
    let skipped = 0;
    for (const traveller of travellers) {
      const document = norm(traveller.documentNumber);
      const name = norm(traveller.fullName);
      let target = document ? next.find((guest) => !claimed.has(guest.clientKey) && norm(guest.documentNumber) === document) : undefined;
      if (!target && name) target = next.find((guest) => !claimed.has(guest.clientKey) && norm(guest.fullName) === name);
      if (!target) target = next.find((guest) => !claimed.has(guest.clientKey) && !guest.fullName.trim());
      if (!target) { skipped += 1; continue; }
      claimed.add(target.clientKey);
      target.fullName = traveller.fullName ?? target.fullName;
      target.nationality = traveller.nationality ?? target.nationality;
      target.phone = traveller.phone ?? target.phone;
      target.email = traveller.email ?? target.email;
      target.dateOfBirth = traveller.dateOfBirth ?? target.dateOfBirth;
      target.documentType = traveller.documentType ?? target.documentType;
      target.documentNumber = traveller.documentNumber ?? target.documentNumber;
      target.documentExpiry = traveller.documentExpiry ?? target.documentExpiry;
      if (traveller.guestType) target.guestType = traveller.guestType;
      filled += 1;
    }
    setGuests(next);
    setError(skipped > 0 ? `${skipped} traveller${skipped === 1 ? "" : "s"} from the trip did not fit this booking. It holds ${next.length} traveller record${next.length === 1 ? "" : "s"}.` : null);
    setNotice(filled > 0 ? `${filled} traveller${filled === 1 ? "" : "s"} filled from the tour booking. Add each date of birth, attach the identity documents, then save.` : "No traveller was filled. Every record already holds different details.");
  };

  const uploadDocument = async (guest: Guest, file: File | null) => {
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) { setError("Identity documents must be 2 MB or smaller"); return; }
    setUploading(guest.clientKey); setError(null);
    try {
      const folder = `agent-traveller-documents/booking-${bookingId}`;
      const form = new FormData(); form.append("file", file); form.append("folder", folder);
      const response = await apiClient.post<any>(`/api/uploads/cloudinary/upload?folder=${encodeURIComponent(folder)}`, form);
      const mime = file.type || "application/pdf";
      update(guest.clientKey, { documentKey: response.data?.public_id, documentMimeType: mime, documentResourceType: response.data?.resource_type === "raw" ? "raw" : "image" });
      setNotice("Protected identity document uploaded. Save the draft to attach it to this traveller.");
    } catch (cause: any) { setError(cause?.response?.data?.message || cause?.response?.data?.error || "The identity document could not be uploaded"); }
    finally { setUploading(null); }
  };

  const save = async (submit: boolean) => {
    if (!data) return;
    if (submit && guests.filter(complete).length !== data.manifest.requiredGuests) { setError(`Complete all ${data.manifest.requiredGuests} traveller records before submitting.`); return; }
    setBusy(true); setError(null); setNotice(null);
    try {
      const agencyCovers = cover.billing === "AGENCY";
      const capAmount = agencyCovers && cover.capAmount.trim() ? Number(cover.capAmount) : null;
      if (capAmount != null && (!Number.isFinite(capAmount) || capAmount < 0)) { setError("Enter a valid spending limit, or leave it blank for no limit."); setBusy(false); return; }
      if (agencyCovers && cover.scope === "SELECTED" && cover.categories.length === 0) { setError("Choose at least one category the agency covers."); setBusy(false); return; }
      const response = await apiClient.put<any>(`/api/agent-portal/bookings/${bookingId}/manifest`, {
        incidentalBilling: cover.billing,
        incidentalScope: agencyCovers ? cover.scope : null,
        incidentalCategories: agencyCovers && cover.scope === "SELECTED" ? cover.categories : [],
        incidentalCapAmount: capAmount,
        incidentalCapBasis: capAmount != null ? cover.capBasis : null,
        submit,
        guests: guests.map(({ clientKey: _clientKey, id: _id, status: _status, reviewNote: _reviewNote, ...guest }) => ({ ...guest, fullName: guest.fullName || null, phone: guest.phone || null, email: guest.email || null, nationality: guest.nationality || null, dateOfBirth: guest.dateOfBirth || null, documentNumber: guest.documentNumber || null, documentKey: guest.documentKey || null, documentExpiry: guest.documentExpiry || null, documentMimeType: guest.documentMimeType || null })),
      });
      setNotice(response.data?.message || (submit ? "Sent to the hotel for verification." : "Traveller details saved.")); await load();
    } catch (cause: any) { setError(cause?.response?.data?.error || "Traveller details could not be saved"); }
    finally { setBusy(false); }
  };

  const markInvoicePaid = async (declaration: PaymentDeclaration) => {
    const invoice = data?.commercial.invoice; if (!invoice) return;
    setMarkingPaid(true); setError(null); setNotice(null);
    try {
      const response = await apiClient.post(`/api/agent-portal/bookings/${bookingId}/invoices/${invoice.id}/mark-paid`, {
        reference: declaration.reference,
        method: declaration.method,
        ...(declaration.method === "CASH" ? {} : { accountName: declaration.accountName }),
      });
      setNotice(response.data?.message || "Payment declared to the hotel.");
      setDeclaring(false);
      await load();
    }
    catch (cause: any) { setError(cause?.response?.data?.error || "The payment declaration could not be saved"); }
    finally { setMarkingPaid(false); }
  };

  // Start the same NRMS master-folio checkout used by the Pro Forma page. The
  // API derives the payable amount from the live folio and reuses a valid link,
  // so this button cannot choose an amount or create competing checkouts.
  const payOnline = async () => {
    const publicUrl = data?.commercial.invoice?.publicUrl;
    if (!publicUrl || startingOnlinePayment) return;
    setStartingOnlinePayment(true); setError(null); setNotice(null);
    try {
      const path = new URL(publicUrl, window.location.origin).pathname.replace(/\/+$/, "");
      const token = path.match(/\/nrms\/agency\/pro-forma\/([A-Za-z0-9_-]{32,96})$/)?.[1];
      if (!token) throw new Error("invalid Pro Forma payment link");
      const response = await apiClient.post(`/api/public/nrms/pro-formas/${encodeURIComponent(token)}/pay-online`);
      const checkoutUrl = response.data?.paymentLink?.url;
      if (!checkoutUrl) throw new Error("missing checkout url");
      window.location.assign(checkoutUrl);
    } catch (cause: any) {
      if (cause?.response?.data?.code === "UNAVAILABLE") {
        try {
          const path = new URL(publicUrl, window.location.origin).pathname.replace(/\/+$/, "");
          const token = path.match(/\/nrms\/agency\/pro-forma\/([A-Za-z0-9_-]{32,96})$/)?.[1];
          if (!token) throw new Error("invalid Pro Forma payment link");
          const preview = await apiClient.post(`/api/public/nrms/pro-formas/${encodeURIComponent(token)}/pay-online?preview=true`);
          const previewUrl = preview.data?.paymentLink?.url;
          if (!previewUrl) throw new Error("missing preview url");
          window.location.assign(previewUrl);
          return;
        } catch (previewError: any) {
          setError(previewError?.response?.data?.error || "The checkout preview could not be opened.");
          setStartingOnlinePayment(false);
          return;
        }
      }
      setError(cause?.response?.data?.error || "The online payment could not be started. No charge was made.");
      setStartingOnlinePayment(false);
    }
  };

  if (!data && !error) return <div className="flex w-full items-center gap-2 rounded-2xl border border-solid border-neutral-200 bg-white p-8 text-sm text-neutral-500"><Loader2 className="h-4 w-4 animate-spin" /> Loading booking workspace…</div>;
  if (!data) return <PageProblem what="guest list" cause={loadCause} note={error} back={{ href: "/agent-portal/bookings", label: "Bookings" }} onRetry={load} />;
  const locked = !data.editable;
  const invoice = data.commercial.invoice;
  const manifestTone = data.manifest.status === "VERIFIED" ? "bg-emerald-50 text-emerald-700" : data.manifest.status === "CHANGES_REQUESTED" ? "bg-amber-50 text-amber-700" : "bg-neutral-100 text-neutral-600";
  const dueInDays = invoice ? daysFromToday(invoice.dueAt) : 0;
  const dueLabel = dueInDays === 0 ? "Falls due today" : dueInDays > 0 ? `${dueInDays} day${dueInDays === 1 ? "" : "s"} from today` : `Overdue by ${Math.abs(dueInDays)} day${Math.abs(dueInDays) === 1 ? "" : "s"}`;

  const nights = nightsBetween(data.booking.checkIn, data.booking.checkOut);
  const travellers = data.booking.adults + data.booking.children;
  const settled = data.commercial.settled;
  const declared = Boolean(invoice?.payerMarkedPaidAt) && !settled;
  const owing = invoice ? (invoice.liveBalance > 0 ? invoice.liveBalance : invoice.quotedTotal) : 0;
  const manifestWords: Record<string, string> = { NOT_STARTED: "Travellers not started", IN_PROGRESS: "Travellers in progress", SUBMITTED: "Travellers with the hotel", CHANGES_REQUESTED: "Corrections requested", VERIFIED: "Travellers verified" };
  const steps: Array<{ label: string; state: "done" | "current" | "waiting"; detail: string }> = [
    { label: "Hotel approval", state: data.booking.status === "CONFIRMED" ? "done" : "current", detail: data.booking.status === "CONFIRMED" ? "Approved" : "Waiting" },
    { label: "Invoice", state: invoice ? "done" : data.booking.status === "CONFIRMED" ? "current" : "waiting", detail: invoice ? invoice.number : "Not issued" },
    // Declaring is not receiving: a pending claim must never read as paid.
    { label: "Payment", state: settled ? "done" : invoice ? "current" : "waiting", detail: settled ? "Received" : declared ? "Hotel confirming" : invoice ? `Due ${fmt(invoice.dueAt)}` : "After invoice" },
    { label: "Travellers", state: data.manifest.status === "VERIFIED" ? "done" : settled ? "current" : "waiting", detail: settled ? `${data.manifest.guestsAdded} of ${data.manifest.requiredGuests} added` : "Opens after payment" },
  ];

  // pb-24 keeps the last card clear of the sticky action bar it scrolls under.
  return <div className="flex w-full min-w-0 flex-col gap-4 pb-24">
    <Link href="/agent-portal/bookings" className="inline-flex w-fit items-center gap-1.5 text-xs font-bold text-neutral-500 no-underline hover:text-neutral-900"><ArrowLeft className="h-4 w-4" /> My bookings</Link>

    <section className="overflow-hidden rounded-2xl border border-solid border-neutral-200 bg-white shadow-sm">
      {/* The booking in one line */}
      <div className="flex flex-col gap-3 px-5 pb-4 pt-5 sm:flex-row sm:items-start sm:justify-between sm:px-6">
        <div className="min-w-0">
          <p className="m-0 text-[11px] font-semibold uppercase tracking-[0.12em] text-emerald-700">Agent booking</p>
          <h1 className="m-0 mt-0.5 break-words text-2xl font-bold tracking-tight text-neutral-950">{data.booking.property?.title ?? "Hotel booking"}</h1>
          <p className="m-0 mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-neutral-600">
            <span className="inline-flex items-center gap-1.5"><CalendarDays className="h-4 w-4 text-neutral-400" />{fmt(data.booking.checkIn)} to {fmt(data.booking.checkOut)}</span>
            <span className="text-neutral-300">·</span><span>{nights} night{nights === 1 ? "" : "s"}</span>
            <span className="text-neutral-300">·</span><span className="inline-flex items-center gap-1.5"><BedDouble className="h-4 w-4 text-neutral-400" />{data.booking.rooms} room{data.booking.rooms === 1 ? "" : "s"}</span>
            <span className="text-neutral-300">·</span><span className="inline-flex items-center gap-1.5"><UserRound className="h-4 w-4 text-neutral-400" />{travellers} traveller{travellers === 1 ? "" : "s"}</span>
            <span className="text-neutral-300">·</span><span className="inline-flex items-center gap-1.5"><ReceiptText className="h-4 w-4 text-neutral-400" />Extras: {data.manifest.incidentalCover?.headline ?? "not declared"}</span>
          </p>
          {data.booking.receiptNumber ? <p className="m-0 mt-1 font-mono text-xs text-neutral-400">{data.booking.receiptNumber}</p> : null}
        </div>
        <div className="flex flex-none flex-wrap gap-1.5">
          <span className={`inline-flex items-center rounded-full px-3 py-1 text-xs font-bold ring-1 ${settled ? "bg-emerald-50 text-emerald-700 ring-emerald-200" : declared ? "bg-blue-50 text-blue-700 ring-blue-200" : invoice && daysFromToday(invoice.dueAt) < 0 ? "bg-red-50 text-red-700 ring-red-200" : "bg-amber-50 text-amber-800 ring-amber-200"}`}>
            {settled ? "Paid" : declared ? "Payment being confirmed" : invoice ? (daysFromToday(invoice.dueAt) < 0 ? "Payment overdue" : "Awaiting payment") : data.booking.status === "PENDING" ? "Awaiting approval" : "Invoice coming"}
          </span>
          {settled && <span className={`inline-flex items-center rounded-full px-3 py-1 text-xs font-bold ${manifestTone}`}>{manifestWords[data.manifest.status] ?? data.manifest.status.toLowerCase()}</span>}
        </div>
      </div>

      {/* Where the booking stands */}
      <ol className="m-0 grid list-none grid-cols-2 gap-px border-0 border-t border-solid border-neutral-200 bg-neutral-200 p-0 sm:grid-cols-4">
        {steps.map((step, index) => (
          <li key={step.label} className={`flex min-w-0 items-center gap-2.5 px-4 py-3 ${step.state === "current" ? "bg-emerald-50/50" : "bg-white"}`}>
            <span className={`grid h-6 w-6 flex-none place-items-center rounded-full text-[11px] font-bold ${step.state === "done" ? "bg-emerald-600 text-white" : step.state === "current" ? "bg-white text-emerald-700 ring-2 ring-emerald-500" : "bg-neutral-100 text-neutral-400"}`}>{step.state === "done" ? <Check className="h-3.5 w-3.5" /> : index + 1}</span>
            <span className="min-w-0">
              <span className={`block text-sm font-bold ${step.state === "waiting" ? "text-neutral-400" : "text-neutral-900"}`}>{step.label}</span>
              <span className={`block truncate text-xs ${step.state === "current" ? "font-semibold text-emerald-700" : "text-neutral-500"}`}>{step.detail}</span>
            </span>
          </li>
        ))}
      </ol>

      {/* Your next step: the one thing that matters on this page */}
      <div className="p-4 sm:p-5">
        {data.booking.status === "PENDING" ? (
          <NextStep tone="wait" icon={<Clock3 className="h-5 w-5" />} title="Waiting for the hotel to approve" detail="The hotel reviews your request first. Once approved, your invoice appears here." />
        ) : !invoice ? (
          <NextStep tone="wait" icon={<FileText className="h-5 w-5" />} title="The hotel is preparing your invoice" detail="You can pay as soon as it arrives. It will show here with the amount and due date." />
        ) : settled ? (
          <NextStep
            tone="done"
            icon={<ShieldCheck className="h-5 w-5" />}
            title={data.manifest.status === "VERIFIED" ? "All set for arrival" : "Payment confirmed. Add your travellers"}
            detail={data.manifest.status === "VERIFIED" ? "Every traveller is verified. Share the voucher with your guests." : `The hotel received your payment. Add all ${data.manifest.requiredGuests} travellers below and submit them for checking.`}
            actions={<>
              <a href={`/api/agent-portal/bookings/${bookingId}/voucher`} target="_blank" rel="noreferrer" className={primaryAction}><Download className="h-4 w-4" /> Booking voucher</a>
              <a href={`/api/agent-portal/bookings/${bookingId}/invoices/${invoice.id}/pdf`} target="_blank" rel="noreferrer" className={secondaryAction}><FileText className="h-4 w-4" /> Invoice</a>
            </>}
          />
        ) : declared ? (
          <NextStep
            tone="info"
            icon={<Clock3 className="h-5 w-5" />}
            title="The hotel is confirming your payment"
            detail={`You declared payment on ${fmt(invoice.payerMarkedPaidAt!)}. The hotel checks its own account, then releases your voucher. This is not a confirmation yet.`}
            facts={[
              { label: "Paid by", value: methodLabel(invoice.payerPaymentMethod) },
              ...(invoice.payerPaymentAccountName ? [{ label: "From account", value: invoice.payerPaymentAccountName }] : []),
              ...(invoice.payerPaymentReference ? [{ label: "Reference", value: invoice.payerPaymentReference, mono: true }] : []),
            ]}
            actions={<a href={`/api/agent-portal/bookings/${bookingId}/invoices/${invoice.id}/pdf`} target="_blank" rel="noreferrer" className={secondaryAction}><Download className="h-4 w-4" /> Invoice</a>}
          />
        ) : (
          <div className={`flex flex-col gap-4 rounded-xl border border-solid p-4 sm:p-5 lg:flex-row lg:items-center lg:justify-between ${dueInDays < 0 ? "border-red-200 bg-red-50/60" : "border-amber-200 bg-amber-50/60"}`}>
            <div className="min-w-0">
              <p className={`m-0 text-[11px] font-bold uppercase tracking-[0.1em] ${dueInDays < 0 ? "text-red-700" : "text-amber-800"}`}>Your next step</p>
              <p className="m-0 mt-1 text-base font-bold text-neutral-950">Pay invoice <span className="font-mono">{invoice.number}</span></p>
              <p className="m-0 mt-1 text-3xl font-bold tracking-tight tabular-nums text-neutral-950">{invoice.currency} {money(owing)}</p>
              <p className={`m-0 mt-1 text-sm font-semibold ${dueInDays < 0 ? "text-red-700" : dueInDays <= 3 ? "text-amber-800" : "text-neutral-600"}`}>Due {fmt(invoice.dueAt)} · {dueLabel.toLowerCase()}</p>
              {invoice.paidNow > 0 && <p className="m-0 mt-1 text-xs text-neutral-500">{invoice.currency} {money(invoice.paidNow)} already received of {invoice.currency} {money(invoice.quotedTotal)}.</p>}
            </div>
            <div className="flex flex-col gap-2 sm:flex-row lg:flex-col lg:items-stretch xl:flex-row">
              {invoice.publicUrl && <button type="button" onClick={() => void payOnline()} disabled={startingOnlinePayment} className={primaryAction}>{startingOnlinePayment ? <Loader2 className="h-4 w-4 animate-spin" /> : <LockKeyhole className="h-4 w-4" />} {startingOnlinePayment ? "Opening secure checkout…" : "Pay online"}</button>}
              {invoice.publicUrl && <a href={invoice.publicUrl} target="_blank" rel="noreferrer" className={secondaryAction}><FileText className="h-4 w-4" /> View invoice</a>}
              <a href={`/api/agent-portal/bookings/${bookingId}/invoices/${invoice.id}/pdf`} target="_blank" rel="noreferrer" className={secondaryAction}><Download className="h-4 w-4" /> Download invoice</a>
              {invoice.status === "SENT" && <button type="button" onClick={() => setDeclaring(true)} className={secondaryAction}><ReceiptText className="h-4 w-4" /> I have already paid</button>}
            </div>
          </div>
        )}
      </div>
    </section>

    {declaring && invoice ? <PaymentDeclarationModal invoiceNumber={invoice.number} currency={invoice.currency} amount={money(invoice.liveBalance > 0 ? invoice.liveBalance : invoice.quotedTotal)} dueLabel={`Due ${fmt(invoice.dueAt)}`} busy={markingPaid} onClose={() => setDeclaring(false)} onSubmit={(declaration) => void markInvoicePaid(declaration)} /> : null}
    {data.manifest.reviewNote ? <Alert tone="amber"><b>Hotel review:</b> {data.manifest.reviewNote}</Alert> : null}
    {notice ? <Alert tone="emerald">{notice}</Alert> : null}
    {error ? <Alert tone="red">{error}</Alert> : null}

    {!data.commercial.settled ? <section className="grid min-h-48 place-items-center rounded-2xl border border-dashed border-neutral-300 bg-white p-6 text-center sm:p-8"><div className="max-w-xl"><span className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-neutral-100 text-neutral-500"><LockKeyhole className="h-5 w-5" /></span><h2 className="m-0 mt-3 text-base font-extrabold text-neutral-900">Traveller information is protected until payment is received</h2><p className="m-0 mt-1 text-xs leading-5 text-neutral-500">Your rooms and traveller quantities are already secured in this booking. Names, identity documents and room assignments open automatically after the property records the invoice payment.</p></div></section> : <>
      <IncidentalCoverSection locked={locked} currency={invoice?.currency ?? "TZS"} travellers={data.manifest.requiredGuests} nights={nightsBetween(data.booking.checkIn, data.booking.checkOut)} cover={cover} setCover={setCover} />
      {!locked ? <TourRosterImport bookingId={bookingId} onApply={applyRoster} /> : null}
      <div className="grid min-w-0 gap-3 xl:grid-cols-2 2xl:grid-cols-3">{guests.map((guest, index) => <GuestCard key={guest.clientKey} guest={guest} index={index} locked={locked} checkIn={data.booking.checkIn} checkOut={data.booking.checkOut} uploading={uploading} update={update} setGuests={setGuests} uploadDocument={uploadDocument} />)}</div>
      <div className="sticky bottom-3 z-10 mt-1 flex flex-col gap-2 rounded-2xl border border-solid border-neutral-300 bg-white p-3 shadow-[0_-2px_24px_rgba(0,0,0,0.12)] sm:flex-row sm:items-center sm:justify-between"><p className="m-0 text-[11px] text-neutral-500"><b className="text-neutral-800">{completedCount} of {data.manifest.requiredGuests} complete.</b> The hotel verifies submitted identities before check-in.</p>{!locked ? <div className="flex gap-2"><button disabled={busy} onClick={() => void save(false)} className="inline-flex h-10 flex-1 items-center justify-center gap-1.5 rounded-lg border border-solid border-neutral-200 bg-white px-3 text-xs font-bold text-neutral-700 sm:flex-none"><Save className="h-4 w-4" /> Save draft</button><button disabled={busy || completedCount !== data.manifest.requiredGuests} onClick={() => void save(true)} className="inline-flex h-10 flex-1 items-center justify-center gap-1.5 rounded-lg border-0 bg-emerald-700 px-4 text-xs font-bold text-white disabled:bg-neutral-300 sm:flex-none">{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <BadgeCheck className="h-4 w-4" />} Submit to hotel</button></div> : <span className={`inline-flex items-center gap-1.5 text-xs font-bold ${data.manifest.status === "VERIFIED" ? "text-emerald-700" : data.manifest.status === "SUBMITTED" ? "text-blue-700" : "text-neutral-500"}`}><BadgeCheck className="h-4 w-4" /> {data.manifest.status === "VERIFIED" ? "Manifest verified and locked" : data.manifest.status === "SUBMITTED" ? "Submitted · awaiting hotel review" : "Traveller details are currently locked"}</span>}</div>
    </>}
  </div>;
}

// Three declarations, because "the agency pays" was never one thing: it can
// mean every extra, a named list, or a list with a ceiling. The hotel honours
// this at the desk, so vagueness here becomes an argument at checkout.
const nightsBetween = (checkIn: string, checkOut: string) =>
  Math.max(1, Math.round((new Date(checkOut).getTime() - new Date(checkIn).getTime()) / 86_400_000));

// The declaration in the agency's own words, rebuilt as it is edited. The hotel
// reads the same sentence on its side, so what is promised here is exactly what
// the front desk is told to honour.
function coverSentence(cover: CoverDraft, currency: string): string {
  if (cover.billing !== "AGENCY") return "Each traveller settles their own food, drinks and hotel services directly with the hotel.";
  const covered = cover.scope === "SELECTED"
    ? cover.categories.map((entry) => CATEGORY_LABELS[entry]).join(", ")
    : "every extra the hotel sells";
  const limit = Number(cover.capAmount);
  if (!cover.capAmount.trim() || !Number.isFinite(limit) || limit <= 0) {
    return `This agency settles ${covered}, with no spending limit.`;
  }
  const basis = CAP_BASES.find((entry) => entry.value === cover.capBasis)?.label ?? "for the whole booking";
  return `This agency settles ${covered}, up to ${currency} ${Math.round(limit).toLocaleString()} ${basis}.`;
}

/** What the agency could absorb if every traveller spends to the limit. */
function coverExposure(cover: CoverDraft, travellers: number, nights: number): number | null {
  const limit = Number(cover.capAmount);
  if (cover.billing !== "AGENCY" || !cover.capAmount.trim() || !Number.isFinite(limit) || limit <= 0) return null;
  if (cover.capBasis === "PER_TRAVELLER_PER_NIGHT") return limit * travellers * nights;
  if (cover.capBasis === "PER_TRAVELLER_STAY") return limit * travellers;
  return limit;
}

function IncidentalCoverSection({ locked, currency, travellers, nights, cover, setCover }: { locked: boolean; currency: string; travellers: number; nights: number; cover: CoverDraft; setCover: React.Dispatch<React.SetStateAction<CoverDraft>> }) {
  const choose = (billing: CoverDraft["billing"], scope: CoverDraft["scope"]) => setCover((current) => ({ ...current, billing, scope }));
  const selected = cover.billing === "INDIVIDUAL_GUEST" ? "GUEST" : cover.scope === "SELECTED" ? "SELECTED" : "ALL";
  const options = [
    { key: "GUEST", title: "Guests settle their own", copy: "Each traveller pays the hotel directly for anything outside the room.", apply: () => choose("INDIVIDUAL_GUEST", "ALL") },
    { key: "ALL", title: "Agency covers everything", copy: "Every extra the hotel sells is charged to this agency booking.", apply: () => choose("AGENCY", "ALL") },
    { key: "SELECTED", title: "Agency covers selected", copy: "Only the categories you name below are charged to the agency.", apply: () => choose("AGENCY", "SELECTED") },
  ] as const;
  const toggle = (category: string) => setCover((current) => ({
    ...current,
    categories: current.categories.includes(category) ? current.categories.filter((entry) => entry !== category) : [...current.categories, category],
  }));
  const exposure = coverExposure(cover, travellers, nights);
  const incomplete = selected === "SELECTED" && cover.categories.length === 0;

  return <section className="rounded-2xl border border-solid border-neutral-200 bg-white p-4 shadow-sm sm:p-5">
    <div className="flex items-start gap-2">
      <ShieldCheck className="mt-0.5 h-4 w-4 flex-none text-emerald-700" />
      <div>
        <h2 className="m-0 text-sm font-extrabold text-neutral-900">Food, drinks and hotel services</h2>
        <p className="m-0 mt-0.5 text-[11px] text-neutral-500">Declare who settles charges outside the room invoice.</p>
      </div>
    </div>
    <div className="mt-3 grid gap-2 sm:grid-cols-3">
      {options.map((option) => {
        const on = selected === option.key;
        return <label key={option.key} className={`box-border block rounded-xl border border-solid p-3 transition ${on ? "border-emerald-600 bg-emerald-50 ring-1 ring-emerald-600" : "border-neutral-200 hover:border-neutral-400"} ${locked ? "cursor-not-allowed opacity-70" : "cursor-pointer"}`}>
          <input disabled={locked} type="radio" name="incidentalCover" checked={on} onChange={option.apply} className="sr-only" />
          <span className="flex items-start gap-2">
            {/* Drawn rather than a native radio: with preflight disabled the
                browser control renders inconsistently across these cards. */}
            <span className={`mt-0.5 grid h-4 w-4 flex-none place-items-center rounded-full border border-solid ${on ? "border-emerald-600 bg-emerald-600" : "border-neutral-400 bg-white"}`}>{on ? <Check className="h-2.5 w-2.5 text-white" /> : null}</span>
            <span className="min-w-0">
              <span className="block text-xs font-bold text-neutral-900">{option.title}</span>
              <span className="mt-1 block text-[11px] leading-4 text-neutral-500">{option.copy}</span>
            </span>
          </span>
        </label>;
      })}
    </div>
    {selected === "SELECTED" ? <div className="mt-3 rounded-xl border border-solid border-neutral-200 p-3">
      <p className="m-0 mb-2 text-[9px] font-extrabold uppercase tracking-[0.12em] text-neutral-400">Covered by the agency{cover.categories.length ? ` · ${cover.categories.length} chosen` : ""}</p>
      <div className="flex flex-wrap gap-1.5">
        {CHARGE_CATEGORIES.map((category) => {
          const on = cover.categories.includes(category);
          return <button key={category} type="button" disabled={locked} onClick={() => toggle(category)} className={`box-border inline-flex h-8 items-center gap-1 rounded-full border border-solid px-3 text-[11px] font-bold transition ${on ? "border-emerald-600 bg-emerald-600 text-white" : "border-neutral-300 bg-white text-neutral-600 hover:border-neutral-400"}`}>{on ? <Check className="h-3 w-3" /> : null}{CATEGORY_LABELS[category]}</button>;
        })}
      </div>
    </div> : null}
    {selected !== "GUEST" ? <div className="mt-3 flex flex-col gap-2 rounded-xl border border-solid border-neutral-200 p-3 sm:flex-row sm:items-end">
      <label className="flex min-w-0 flex-1 flex-col gap-1.5 text-[9px] font-extrabold uppercase tracking-[0.08em] text-neutral-500">Spending limit ({currency}), optional
        <input disabled={locked} inputMode="numeric" value={cover.capAmount} onChange={(event) => setCover((current) => ({ ...current, capAmount: event.target.value.replace(/[^\d.]/g, "") }))} placeholder="No limit" className="box-border h-10 w-full rounded-lg border border-solid border-neutral-300 bg-white px-3 text-xs font-medium normal-case tracking-normal text-neutral-800 shadow-none outline-none placeholder:text-neutral-400 focus:border-neutral-600 focus:ring-0" />
      </label>
      <label className="flex min-w-0 flex-1 flex-col gap-1.5 text-[9px] font-extrabold uppercase tracking-[0.08em] text-neutral-500">Measured
        <select disabled={locked || !cover.capAmount.trim()} value={cover.capBasis} onChange={(event) => setCover((current) => ({ ...current, capBasis: event.target.value }))} className="box-border h-10 w-full rounded-lg border border-solid border-neutral-300 bg-white px-3 text-xs font-medium normal-case tracking-normal text-neutral-800 shadow-none outline-none focus:border-neutral-600 focus:ring-0 disabled:bg-neutral-50">
          {CAP_BASES.map((basis) => <option key={basis.value} value={basis.value}>{basis.label}</option>)}
        </select>
      </label>
    </div> : null}
    <div className={`mt-3 flex items-start gap-2 rounded-xl p-3 ${incomplete ? "bg-amber-50" : "bg-neutral-50"}`}>
      <ReceiptText className={`mt-0.5 h-4 w-4 flex-none ${incomplete ? "text-amber-600" : "text-neutral-400"}`} />
      <div className="min-w-0">
        <p className={`m-0 text-[11px] font-bold leading-4 ${incomplete ? "text-amber-900" : "text-neutral-800"}`}>
          {incomplete ? "Name at least one category, or the hotel treats every extra as the traveller's own bill." : coverSentence(cover, currency)}
        </p>
        {exposure != null ? <p className="m-0 mt-1 text-[11px] leading-4 text-neutral-500">At most {currency} {Math.round(exposure).toLocaleString()} across {travellers} traveller{travellers === 1 ? "" : "s"} and {nights} night{nights === 1 ? "" : "s"}, if everyone spends to the limit.</p> : null}
        {cover.billing === "AGENCY" && !incomplete ? <p className="m-0 mt-1 text-[11px] leading-4 text-neutral-500">Anything outside that stays the traveller&apos;s own bill at the hotel.</p> : null}
      </div>
    </div>
  </section>;
}

function TourRosterImport({ bookingId, onApply }: { bookingId: number; onApply: (travellers: RosterTraveller[]) => void }) {
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [roster, setRoster] = useState<RosterPayload | null>(null);
  const [picked, setPicked] = useState<string[]>([]);

  const keyOf = (traveller: RosterTraveller, index: number) => traveller.sourceId || `row-${index}`;

  const lookup = async () => {
    const trimmed = code.trim();
    if (!trimmed) return;
    setBusy(true); setFailure(null); setRoster(null);
    try {
      const response = await apiClient.post<RosterPayload>(`/api/agent-portal/bookings/${bookingId}/manifest/tour-roster`, { code: trimmed });
      setRoster(response.data);
      setPicked(response.data.travellers.map((traveller, index) => keyOf(traveller, index)));
      if (response.data.travellers.length === 0) setFailure("That trip has no travellers on its roster yet.");
    } catch (cause: any) { setFailure(cause?.response?.data?.error || "The tour roster could not be loaded"); }
    finally { setBusy(false); }
  };

  const chosen = (roster?.travellers ?? []).filter((traveller, index) => picked.includes(keyOf(traveller, index)));

  return <section className="rounded-2xl border border-solid border-emerald-200 bg-emerald-50/50 p-4 shadow-sm sm:p-5">
    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex min-w-0 items-center gap-2.5">
        <span className="grid h-9 w-9 flex-none place-items-center rounded-xl bg-emerald-700 text-white"><FileDown className="h-4 w-4" /></span>
        <div className="min-w-0">
          <h2 className="m-0 text-sm font-extrabold text-neutral-900">Import from a tour booking</h2>
          <p className="m-0 mt-0.5 text-[11px] font-semibold leading-4 text-emerald-800">Your own trips only.</p>
        </div>
      </div>
      <div className="flex flex-none items-center gap-2">
        <input value={code} onChange={(event) => setCode(event.target.value.toUpperCase())} onKeyDown={(event) => { if (event.key === "Enter") void lookup(); }} placeholder="TOUR-20260517-AB12" className="box-border h-11 w-full rounded-lg border border-solid border-emerald-300 bg-white px-3 font-mono text-sm font-bold uppercase tracking-wide text-neutral-900 shadow-none outline-none placeholder:font-sans placeholder:text-xs placeholder:font-medium placeholder:normal-case placeholder:tracking-normal placeholder:text-neutral-400 focus:border-emerald-600 focus:ring-0 sm:w-60" />
        <button disabled={busy || !code.trim()} onClick={() => void lookup()} className="inline-flex h-11 flex-none items-center justify-center gap-1.5 rounded-lg border-0 bg-emerald-700 px-5 text-xs font-bold text-white disabled:bg-emerald-700/40">{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />} Look up</button>
      </div>
    </div>
    {failure ? <p className="m-0 mt-3 rounded-lg bg-red-50 p-2.5 text-[11px] font-semibold text-red-700">{failure}</p> : null}
    {roster && roster.travellers.length > 0 ? <div className="mt-4 overflow-hidden rounded-xl border border-solid border-neutral-200">
      <div className="flex flex-wrap items-center justify-between gap-2 bg-neutral-50 px-3 py-2.5">
        <div className="min-w-0">
          <p className="m-0 truncate text-xs font-extrabold text-neutral-900">{roster.tour.title}</p>
          <p className="m-0 mt-0.5 text-[10px] font-semibold text-neutral-500">{roster.tour.code} · {roster.travellers.length} traveller{roster.travellers.length === 1 ? "" : "s"} · booking holds {roster.requiredGuests}</p>
        </div>
        <button onClick={() => setPicked(picked.length === roster.travellers.length ? [] : roster.travellers.map(keyOf))} className="inline-flex h-8 items-center rounded-lg border border-solid border-neutral-300 bg-white px-2.5 text-[11px] font-bold text-neutral-700">{picked.length === roster.travellers.length ? "Clear all" : "Select all"}</button>
      </div>
      <ul className="m-0 grid list-none gap-px border-0 border-t border-solid border-neutral-200 bg-neutral-200 p-0 sm:grid-cols-2">
        {roster.travellers.map((traveller, index) => {
          const key = keyOf(traveller, index);
          const on = picked.includes(key);
          return <li key={key} className="min-w-0 bg-white">
            <label className="flex min-w-0 cursor-pointer items-start gap-2.5 p-3">
              <input type="checkbox" checked={on} onChange={() => setPicked(on ? picked.filter((entry) => entry !== key) : [...picked, key])} className="mt-0.5 accent-emerald-700" />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-xs font-extrabold text-neutral-900">{traveller.fullName || "Unnamed traveller"}</span>
                <span className="mt-0.5 block truncate text-[10px] text-neutral-500">{[traveller.nationality, traveller.documentNumber].filter(Boolean).join(" · ") || "No identity details on the trip"}</span>
                <span className="mt-1 block text-[10px] font-semibold leading-4 text-amber-700">Needs: {traveller.missing.join(", ")}</span>
                {traveller.documentOnFile ? <span className="mt-0.5 block text-[10px] leading-4 text-neutral-500">Document held on the trip. Attach it again here.</span> : null}
              </span>
            </label>
          </li>;
        })}
      </ul>
      <div className="flex flex-wrap items-center justify-between gap-2 border-0 border-t border-solid border-neutral-200 bg-white px-3 py-2.5">
        <p className="m-0 text-[11px] text-neutral-500">{chosen.length} selected</p>
        <button disabled={chosen.length === 0} onClick={() => onApply(chosen)} className="inline-flex h-10 items-center justify-center gap-1.5 rounded-lg border-0 bg-emerald-700 px-4 text-xs font-bold text-white disabled:bg-neutral-300"><Users className="h-4 w-4" /> Fill traveller details</button>
      </div>
    </div> : null}
  </section>;
}

// Rooms are assigned by the hotel front desk, not by the agent, so the card
// carries roomNumber through untouched and never offers it as a choice.
function GuestCard({ guest, index, locked, checkIn, checkOut, uploading, update, setGuests, uploadDocument }: { guest: Guest; index: number; locked: boolean; checkIn: string; checkOut: string; uploading: string | null; update: (key: string, patch: Partial<Guest>) => void; setGuests: React.Dispatch<React.SetStateAction<Guest[]>>; uploadDocument: (guest: Guest, file: File | null) => Promise<void> }) {
  return <section className={`min-w-0 rounded-2xl border border-solid bg-white p-4 shadow-sm ${guest.reviewNote ? "border-amber-300" : "border-neutral-200"}`}>
    <div className="mb-4 flex items-center justify-between gap-3"><div className="flex min-w-0 items-center gap-2.5"><span className="grid h-8 w-8 flex-none place-items-center rounded-lg bg-neutral-100 text-xs font-extrabold text-neutral-700">{index + 1}</span><div className="min-w-0"><h2 className="m-0 truncate text-sm font-extrabold text-neutral-900">{guest.fullName || `${guest.guestType === "ADULT" ? "Adult" : "Child"} traveller`}</h2><span className="text-[10px] text-neutral-500">{guest.isLead ? "Lead guest" : guest.guestType === "ADULT" ? "Adult" : "Child"}</span></div></div>{complete(guest) ? <CheckCircle2 className="h-5 w-5 flex-none text-emerald-600" /> : <span className="text-[9px] font-extrabold text-amber-600">INCOMPLETE</span>}</div>
    {guest.reviewNote ? <div className="mb-3 rounded-lg bg-amber-50 p-2 text-[11px] text-amber-800">Hotel correction: {guest.reviewNote}</div> : null}
    <div className="flex flex-col gap-3.5">
      <FieldGroup title="Traveller">
        <Field label="Full legal name" className="sm:col-span-2"><input disabled={locked} value={guest.fullName} onChange={(event) => update(guest.clientKey, { fullName: event.target.value })} placeholder="As shown on identity document" /></Field>
        <Field label="Traveller type"><select disabled={locked} value={guest.guestType} onChange={(event) => update(guest.clientKey, { guestType: event.target.value as Guest["guestType"] })}><option value="ADULT">Adult</option><option value="CHILD">Child</option></select></Field>
        <CleanDateField label="Date of birth" value={guest.dateOfBirth} disabled={locked} max={checkIn.slice(0, 10)} placeholder="Choose birth date" onChange={(value) => update(guest.clientKey, { dateOfBirth: value })} />
        <Field label="Nationality"><input disabled={locked} value={guest.nationality} onChange={(event) => update(guest.clientKey, { nationality: event.target.value })} placeholder="Country of nationality" /></Field>
      </FieldGroup>
      <FieldGroup title="Contact" divided>
        <Field label="Phone"><input disabled={locked} value={guest.phone} onChange={(event) => update(guest.clientKey, { phone: event.target.value })} placeholder="Recommended" /></Field>
        <Field label="Email"><input disabled={locked} type="email" value={guest.email} onChange={(event) => update(guest.clientKey, { email: event.target.value })} placeholder="Optional" /></Field>
      </FieldGroup>
      <FieldGroup title="Identity document" divided>
        <Field label="Document type"><select disabled={locked} value={guest.documentType} onChange={(event) => update(guest.clientKey, { documentType: event.target.value as Guest["documentType"] })}><option value="PASSPORT">Passport</option><option value="NATIONAL_ID">National ID</option><option value="OTHER">Other ID</option></select></Field>
        <Field label="Document number"><input disabled={locked} value={guest.documentNumber} onChange={(event) => update(guest.clientKey, { documentNumber: event.target.value })} placeholder="Document reference" /></Field>
        <CleanDateField label="Document valid until" className="sm:col-span-2" value={guest.documentExpiry} disabled={locked} min={checkOut.slice(0, 10)} allowPast={false} placeholder="Choose expiry date" onChange={(value) => update(guest.clientKey, { documentExpiry: value })} />
        <label className={`flex min-h-12 cursor-pointer items-center justify-between gap-3 rounded-xl border border-dashed p-3 transition sm:col-span-2 ${guest.documentKey ? "border-emerald-300 bg-emerald-50" : "border-neutral-300 bg-neutral-50 hover:border-neutral-400"}`}><span className="flex min-w-0 items-center gap-2">{guest.documentKey ? <FileCheck2 className="h-4 w-4 flex-none text-emerald-700" /> : <Upload className="h-4 w-4 flex-none text-neutral-500" />}<span className="truncate text-[11px] font-semibold text-neutral-700">{guest.documentKey ? "Protected identity document attached" : "Upload passport or ID · PDF/image · max 2 MB"}</span></span>{uploading === guest.clientKey ? <Loader2 className="h-4 w-4 animate-spin" /> : null}<input disabled={locked || uploading === guest.clientKey} type="file" accept="image/jpeg,image/png,image/webp,application/pdf" className="sr-only" onChange={(event) => void uploadDocument(guest, event.target.files?.[0] ?? null)} /></label>
      </FieldGroup>
    </div>
    <label className="mt-3.5 flex w-full items-center gap-2 border-0 border-t border-solid border-neutral-100 pt-3 text-[11px] font-semibold text-neutral-700"><input disabled={locked || guest.guestType !== "ADULT"} type="radio" name="leadGuest" checked={guest.isLead} onChange={() => setGuests((current) => current.map((entry) => ({ ...entry, isLead: entry.clientKey === guest.clientKey })))} className="accent-emerald-700" /> Lead guest for this booking</label>
  </section>;
}

const primaryAction = "box-border inline-flex h-11 cursor-pointer items-center justify-center gap-2 whitespace-nowrap rounded-lg border-0 bg-emerald-700 px-5 text-sm font-bold text-white no-underline shadow-sm transition hover:bg-emerald-800 disabled:cursor-wait disabled:bg-emerald-600 disabled:opacity-80";
const secondaryAction = "box-border inline-flex h-11 cursor-pointer items-center justify-center gap-2 whitespace-nowrap rounded-lg border border-solid border-neutral-300 bg-white px-4 text-sm font-semibold text-neutral-700 no-underline transition hover:bg-neutral-50";

const NEXT_STEP_TONES = {
  wait: { box: "border-neutral-200 bg-neutral-50", icon: "bg-white text-neutral-500 ring-1 ring-neutral-200", label: "text-neutral-500" },
  info: { box: "border-blue-200 bg-blue-50/60", icon: "bg-blue-100 text-blue-700", label: "text-blue-700" },
  done: { box: "border-emerald-200 bg-emerald-50/60", icon: "bg-emerald-100 text-emerald-700", label: "text-emerald-700" },
} as const;

/** The booking's one current step, with its explanation and actions. */
function NextStep({ tone, icon, title, detail, facts, actions }: { tone: keyof typeof NEXT_STEP_TONES; icon: ReactNode; title: string; detail: string; facts?: Array<{ label: string; value: string; mono?: boolean }>; actions?: ReactNode }) {
  const style = NEXT_STEP_TONES[tone];
  return <div className={`flex flex-col gap-4 rounded-xl border border-solid p-4 sm:p-5 lg:flex-row lg:items-center lg:justify-between ${style.box}`}>
    <div className="flex min-w-0 items-start gap-3">
      <span className={`grid h-10 w-10 flex-none place-items-center rounded-xl ${style.icon}`}>{icon}</span>
      <div className="min-w-0">
        <p className={`m-0 text-[11px] font-bold uppercase tracking-[0.1em] ${style.label}`}>{tone === "wait" ? "Nothing to do yet" : "Your next step"}</p>
        <p className="m-0 mt-0.5 text-base font-bold text-neutral-950">{title}</p>
        <p className="m-0 mt-1 max-w-2xl text-sm leading-6 text-neutral-600">{detail}</p>
        {facts && facts.length > 0 && <dl className="m-0 mt-3 flex flex-wrap gap-x-6 gap-y-2">{facts.map((fact) => <div key={fact.label}><dt className="text-[11px] font-semibold uppercase tracking-[0.08em] text-neutral-400">{fact.label}</dt><dd className={`m-0 mt-0.5 text-sm font-semibold text-neutral-900 ${fact.mono ? "font-mono" : ""}`}>{fact.value}</dd></div>)}</dl>}
      </div>
    </div>
    {actions ? <div className="flex flex-none flex-wrap gap-2">{actions}</div> : null}
  </div>;
}

// Uses the shared DatePickerField popover calendar. The locked manifest has no
// picker to open, so it falls back to a plain read-only value box.
function CleanDateField({ label, value, onChange, disabled, min, max, placeholder, allowPast, className }: { label: string; value: string; onChange: (value: string) => void; disabled: boolean; min?: string; max?: string; placeholder: string; allowPast?: boolean; className?: string }) {
  // DatePickerField renders a rounded-xl button with shadow-sm, which does not
  // match the flat inputs beside it, so its trigger is restyled from here.
  const trigger = "[&_button]:box-border [&_button]:h-10 [&_button]:w-full [&_button]:rounded-lg [&_button]:border [&_button]:border-solid [&_button]:border-neutral-300 [&_button]:bg-white [&_button]:px-3 [&_button]:pl-9 [&_button]:text-xs [&_button]:font-medium [&_button]:text-neutral-800 [&_button]:shadow-none [&_button]:hover:bg-white [&_button]:focus:border-neutral-600 [&_button]:focus:ring-0";
  return <div className={`flex min-w-0 flex-col gap-1.5 ${disabled ? "" : trigger} ${className ?? ""}`}>
    <span className="text-[9px] font-extrabold uppercase tracking-[0.08em] text-neutral-500">{label}</span>
    {disabled
      ? <span className="box-border flex h-10 min-w-0 items-center gap-2 rounded-lg border border-solid border-neutral-200 bg-neutral-50 px-3"><CalendarDays className="h-4 w-4 flex-none text-neutral-400" /><span className="truncate text-xs font-medium text-neutral-400">{value ? fmt(`${value}T00:00:00.000Z`) : placeholder}</span></span>
      : <DatePickerField label={label} value={value} onChangeAction={onChange} min={min} max={max} size="sm" allowPast={allowPast} twoMonths={false} widthClassName="sm:w-full" />}
  </div>;
}
function FieldGroup({ title, divided, children }: { title: string; divided?: boolean; children: ReactNode }) {
  return <div className={`min-w-0 ${divided ? "border-0 border-t border-solid border-neutral-100 pt-3.5" : ""}`}>
    <p className="m-0 mb-2 text-[9px] font-extrabold uppercase tracking-[0.12em] text-neutral-400">{title}</p>
    <div className="grid min-w-0 gap-2.5 sm:grid-cols-2">{children}</div>
  </div>;
}
// The forms plugin gives every control a blue focus ring drawn as a box-shadow,
// so each control is flattened with shadow-none / focus:ring-0 here.
// box-border is not optional here: preflight is disabled project-wide, so
// without it h-10 is the content height and the padding lands outside it,
// leaving a 58px box with the text floating above centre.
const CONTROL_CLASS = "[&>input]:box-border [&>select]:box-border [&>input]:h-10 [&>input]:w-full [&>input]:rounded-lg [&>input]:border [&>input]:border-solid [&>input]:border-neutral-300 [&>input]:bg-white [&>input]:px-3 [&>input]:text-xs [&>input]:font-medium [&>input]:normal-case [&>input]:tracking-normal [&>input]:text-neutral-800 [&>input]:shadow-none [&>input]:outline-none [&>input]:placeholder:text-neutral-400 [&>input]:focus:border-neutral-600 [&>input]:focus:ring-0 [&>input:disabled]:border-neutral-200 [&>input:disabled]:bg-neutral-50 [&>select]:h-10 [&>select]:w-full [&>select]:rounded-lg [&>select]:border [&>select]:border-solid [&>select]:border-neutral-300 [&>select]:bg-white [&>select]:px-3 [&>select]:text-xs [&>select]:font-medium [&>select]:normal-case [&>select]:tracking-normal [&>select]:text-neutral-800 [&>select]:shadow-none [&>select]:outline-none [&>select]:focus:border-neutral-600 [&>select]:focus:ring-0 [&>select:disabled]:border-neutral-200 [&>select:disabled]:bg-neutral-50";
function Field({ label, className, children }: { label: string; className?: string; children: ReactNode }) { return <label className={`flex min-w-0 flex-col gap-1.5 text-[9px] font-extrabold uppercase tracking-[0.08em] text-neutral-500 ${className ?? ""}`}>{label}<span className={CONTROL_CLASS}>{children}</span></label>; }

function Alert({ tone, children }: { tone: "amber" | "emerald" | "red"; children: ReactNode }) { const styles = tone === "amber" ? "border-amber-200 bg-amber-50 text-amber-800" : tone === "emerald" ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-red-200 bg-red-50 text-red-700"; return <div className={`rounded-xl border border-solid p-3 text-sm ${styles}`}>{children}</div>; }
