"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { AlertTriangle, BedDouble, Car, Compass, KeyRound, PartyPopper, Printer, RefreshCw, Star, Users, X } from "lucide-react";

import Chart from "@/components/Chart";
import NoLSAFReportsFrame, { NoLSAFMuted, NoLSAFRegister, NoLSAFStack, NoLSAFStatusBadge } from "@/components/admin/reports/NoLSAFReportsFrame";
import BookingRoads, { type BookingKind, type Picked } from "@/components/admin/reports/BookingRoads";
import { bookingSteps } from "@/lib/reportMoney";
import css from "@/components/admin/reports/reports.module.css";
import ReportPeriodPicker from "@/components/admin/reports/ReportPeriodPicker";
import {
  adminReportPrintStyles,
  buildAdminReportFooter,
  buildAdminReportHeader,
  buildAdminReportWatermark,
  openAdminReportPrintWindow,
  renderAndPrintAdminReport,
} from "@/lib/adminReportPrint";
import { escapeAttr, escapeHtml } from "@/utils/html";

function formatDate(d: Date) {
  return d.toISOString().slice(0, 10);
}

function startOfTodayUtc() {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}

function addDaysUtc(dateUtc: Date, days: number): Date {
  return new Date(dateUtc.getTime() + days * 864e5);
}

async function safeJson(response: Response) {
  if (!response.ok) {
    const text = await response.text();
    throw new Error(`HTTP ${response.status}: ${text.substring(0, 160)}`);
  }
  const contentType = response.headers.get("content-type") || "";
  if (!contentType.includes("application/json")) {
    const text = await response.text();
    throw new Error(`Expected JSON but got ${contentType}: ${text.substring(0, 160)}`);
  }
  return response.json();
}

function fmtDateTime(isoOrDate: string | Date) {
  const d = typeof isoOrDate === "string" ? new Date(isoOrDate) : isoOrDate;
  if (Number.isNaN(d.getTime())) return String(isoOrDate);
  return d.toLocaleString(undefined, {
    year: "numeric",
    month: "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function fmtDateOnly(iso: string | Date | null | undefined) {
  if (!iso) return "—";
  const d = typeof iso === "string" ? new Date(iso) : iso;
  if (Number.isNaN(d.getTime())) return String(iso);
  return d.toLocaleDateString(undefined, { year: "numeric", month: "short", day: "2-digit" });
}

/** Register cell for a stay: check-in on top, check-out underneath. */
function stayCell(checkIn: string | null | undefined, checkOut: string | null | undefined) {
  if (!checkIn && !checkOut) return <NoLSAFMuted />;
  return <NoLSAFStack top={checkIn ? fmtDateOnly(checkIn) : "Not set"} bottom={`to ${checkOut ? fmtDateOnly(checkOut) : "not set"}`} strong={false} />;
}

type TotalsState = {
  single: {
    total: number | null;
    byStatus: Record<string, number | null>;
  };
  groupStays: {
    total: number | null;
    byStatus: Record<string, number | null>;
  };
  tourBookings: {
    total: number | null;
    byStatus: Record<string, number | null>;
  };
};

function pctOf(total: number, count: number) {
  if (!total) return 0;
  const v = Math.round((count / total) * 100);
  return Math.max(0, Math.min(100, v));
}

function numOrNull(v: unknown): number | null {
  if (v === null || v === undefined) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function fmtInt(n: number | null) {
  if (n === null) return "—";
  const v = Math.round(n);
  return String(v).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}

function fmtAmount(v: unknown) {
  const n = numOrNull(v);
  if (n === null) return "—";
  return n.toLocaleString(undefined, { minimumFractionDigits: 0, maximumFractionDigits: 2 });
}

function normalizeCount(v: number | null | undefined) {
  return Number.isFinite(Number(v)) ? Number(v) : 0;
}

async function fetchAllPages<T>(baseUrl: URL, maxItems = 20000): Promise<{ items: T[]; total: number }>
{
  const items: T[] = [];
  let page = 1;
  let total = 0;

  while (true) {
    const url = new URL(baseUrl.toString());
    url.searchParams.set("page", String(page));
    url.searchParams.set("pageSize", "100");

    const r = await fetch(url.toString(), { credentials: "include" });
    const j = (await safeJson(r)) as any;

    const pageItems = (Array.isArray(j?.items) ? j.items : []) as T[];
    total = Number(j?.total ?? total ?? 0);
    if (pageItems.length === 0) break;

    items.push(...pageItems);
    if (Number.isFinite(total) && total > 0 && items.length >= total) break;
    if (items.length >= maxItems) break;

    page += 1;
  }

  return { items, total: Number.isFinite(total) ? total : items.length };
}

function countByStatus(items: Array<{ status?: string | null }>) {
  const out: Record<string, number> = {};
  for (const it of items) {
    const s = String(it?.status ?? "").trim();
    if (!s) continue;
    out[s] = (out[s] ?? 0) + 1;
  }
  return out;
}

type OwnerBookingItem = {
  id: number;
  status: string;
  checkIn: string;
  checkOut: string;
  guestName: string | null;
  guestPhone?: string | null;
  sex?: string | null;
  nationality?: string | null;
  totalAmount: unknown;
  property?: { title?: string | null } | null;
  user?: { name?: string | null; phone?: string | null } | null;
  invoice?: { status?: string | null; total?: unknown; paidAt?: string | null } | null;
  payment?: { amount?: unknown; paidAt?: string | null } | null;
  review?: { rating?: number | null; createdAt?: string } | null;
};

type GroupStayItem = {
  id: number;
  status: string;
  checkIn: string | null;
  checkOut: string | null;
  acceptedTotalAmount?: unknown | null;
  confirmedTotalAmount?: unknown | null;
  totalAmount: unknown | null;
  currency?: string | null;
  user?: { name?: string | null; phone?: string | null } | null;
  leadPassenger?: { name?: string | null; phone?: string | null; gender?: string | null; nationality?: string | null } | null;
  confirmedProperty?: { title?: string | null } | null;
  acceptedProperty?: { title?: string | null } | null;
  acceptedAt?: string | null;
  confirmedAt?: string | null;
  createdAt?: string | null;
};

type TourBookingItem = {
  id: number;
  status: string;
  bookingCode?: string | null;
  operatorName?: string | null;
  tourTitle?: string | null;
  destination?: string | null;
  numberOfPeople?: number | null;
  grossAmount?: number | null;
  commissionAmount?: number | null;
  currency?: string | null;
  createdAt?: string | null;
};

/** Transport, long stays and event hire, as GET /api/admin/stats/bookings sends them. */
type KindBooking = { ref: string | null; who: string | null; what: string; when: string | null; amount: number | null; currency: string; status: string; createdAt: string };
type MoreKinds = { transport: KindBooking[]; longStays: KindBooking[]; eventHire: KindBooking[] };
const MORE_KINDS = [
  { key: "transport", name: "Transport", Icon: Car, what: "Trip", when: "Pick-up", amount: "Fare", order: [{ key: "PAYMENT_PENDING", label: "To be paid" }, { key: "PENDING_ASSIGNMENT", label: "Finding driver" }, { key: "CONFIRMED", label: "Driver set" }, { key: "IN_PROGRESS", label: "On the way" }, { key: "COMPLETED", label: "Completed" }, { key: "CANCELED", label: "Cancelled" }] },
  { key: "longStays", name: "Long stays", Icon: KeyRound, what: "Home", when: "Move-in", amount: "Rent a month", order: [{ key: "OFFERED", label: "Reserved" }, { key: "ACCEPTED", label: "Accepted" }, { key: "AWAITING_PAYMENT", label: "To be paid" }, { key: "RESERVED", label: "Paid" }, { key: "MOVE_IN", label: "Moving in" }, { key: "ACTIVE", label: "Living there" }, { key: "CANCELLED", label: "Cancelled" }] },
  { key: "eventHire", name: "Event hire", Icon: PartyPopper, what: "Venue", when: "Event day", amount: "Total", order: [{ key: "WAITING_OWNER", label: "Asked owner" }, { key: "OWNER_CONFIRMED", label: "Owner agreed" }, { key: "PAYMENT_PENDING", label: "To be paid" }, { key: "CONFIRMED", label: "Paid" }, { key: "COMPLETED", label: "Completed" }, { key: "CANCELLED", label: "Cancelled" }] },
] as const;

export default function BookingReportsClient() {
  const today = new Date();
  const [from, setFrom] = useState(() => formatDate(new Date(today.getFullYear(), today.getMonth(), 1)));
  const [to, setTo] = useState(() => formatDate(today));

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [totals, setTotals] = useState<TotalsState>({
    single: { total: null, byStatus: {} },
    groupStays: { total: null, byStatus: {} },
    tourBookings: { total: null, byStatus: {} },
  });

  const [ownerItems, setOwnerItems] = useState<OwnerBookingItem[]>([]);
  const [groupItems, setGroupItems] = useState<GroupStayItem[]>([]);
  const [tourItems, setTourItems] = useState<TourBookingItem[]>([]);
  /** Null when they could not be read. */
  const [more, setMore] = useState<MoreKinds | null>(null);
  /** The kind whose list is open, and the step it is narrowed to. */
  const [picked, setPicked] = useState<Picked>({ kind: "stays", step: null });

  const [ownerChartCanvas, setOwnerChartCanvas] = useState<HTMLCanvasElement | null>(null);
  const [tourChartCanvas, setTourChartCanvas] = useState<HTMLCanvasElement | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const start = from;
      const end = to;

      const ownerBase = new URL("/api/admin/bookings", window.location.origin);
      ownerBase.searchParams.set("start", start);
      ownerBase.searchParams.set("end", end);

      const groupBase = new URL("/api/admin/group-stays/bookings", window.location.origin);
      groupBase.searchParams.set("start", start);
      groupBase.searchParams.set("end", end);

      // Tour bookings: the overview endpoint returns ALL records (no server-side
      // date filter / pagination), so we fetch once and filter client-side by
      // createdAt within the selected range [start, end + 1 day).
      const tourUrl = new URL("/api/admin/tour-revenue/overview", window.location.origin);

      const [ownerRes, groupRes, tourRaw, moreKinds] = await Promise.all([
        fetchAllPages<OwnerBookingItem>(ownerBase),
        fetchAllPages<GroupStayItem>(groupBase),
        fetch(tourUrl.toString(), { credentials: "include" }).then(safeJson) as Promise<any>,
        fetch(`/api/admin/stats/bookings?from=${encodeURIComponent(start)}&to=${encodeURIComponent(end)}`, { credentials: "include" }).then(safeJson) as Promise<MoreKinds>,
      ]);

      const rangeStart = new Date(`${start}T00:00:00.000Z`).getTime();
      const rangeEndExclusive = new Date(`${end}T00:00:00.000Z`).getTime() + 864e5;
      const allTours: TourBookingItem[] = Array.isArray(tourRaw?.revenues) ? tourRaw.revenues : [];
      const tourItemsInRange = allTours.filter((t) => {
        // Only customer-paid tours count as bookings. DRAFT means the customer
        // has not paid yet, so it is not an active tour booking and is excluded.
        if (String(t?.status ?? "").toUpperCase() === "DRAFT") return false;
        if (!t?.createdAt) return false;
        const ts = new Date(t.createdAt).getTime();
        return Number.isFinite(ts) && ts >= rangeStart && ts < rangeEndExclusive;
      });

      setOwnerItems(ownerRes.items);
      setGroupItems(groupRes.items);
      setTourItems(tourItemsInRange);
      setMore(moreKinds);

      const ownerCounts = countByStatus(ownerRes.items);
      const groupCounts = countByStatus(groupRes.items);
      const tourCounts = countByStatus(tourItemsInRange);

      const ownerByStatus: Record<string, number | null> = {};
      for (const [k, v] of Object.entries(ownerCounts)) ownerByStatus[k] = numOrNull(v);

      const groupByStatus: Record<string, number | null> = {};
      for (const [k, v] of Object.entries(groupCounts)) groupByStatus[k] = numOrNull(v);

      const tourByStatus: Record<string, number | null> = {};
      for (const [k, v] of Object.entries(tourCounts)) tourByStatus[k] = numOrNull(v);

      setTotals({
        single: { total: numOrNull(ownerRes.total ?? ownerRes.items.length), byStatus: ownerByStatus },
        groupStays: { total: numOrNull(groupRes.total ?? groupRes.items.length), byStatus: groupByStatus },
        tourBookings: { total: numOrNull(tourItemsInRange.length), byStatus: tourByStatus },
      });
    } catch (e: any) {
      setError(e?.message ?? "Failed to load booking report totals");
      setTotals({
        single: { total: null, byStatus: {} },
        groupStays: { total: null, byStatus: {} },
        tourBookings: { total: null, byStatus: {} },
      });
      setOwnerItems([]);
      setGroupItems([]);
      setTourItems([]);
      setMore(null);
    } finally {
      setLoading(false);
    }
  }, [from, to]);

  useEffect(() => {
    void load();
  }, [load]);

  const kpiSingle = totals.single.total;
  const kpiGroup = totals.groupStays.total;
  const kpiTour = totals.tourBookings.total;

  const ownerStatusOrder = useMemo(
    () => [
      { key: "NEW", label: "New" },
      { key: "CONFIRMED", label: "Validated" },
      { key: "PENDING_CHECKIN", label: "Pending check-in" },
      { key: "CHECKED_IN", label: "Checked in" },
      { key: "CHECKED_OUT", label: "Checked out" },
      { key: "CANCELED", label: "Cancelled" },
    ],
    []
  );

  const tourStatusOrder = useMemo(
    () => [
      { key: "NEW", label: "New" },
      { key: "CLAIMED", label: "Claimed" },
      { key: "VERIFIED", label: "Verified" },
      { key: "APPROVED", label: "Approved" },
      { key: "DISBURSED", label: "Disbursed" },
      { key: "REJECTED", label: "Rejected" },
      { key: "CANCELLED", label: "Cancelled" },
    ],
    []
  );

  const rgbaRamp = useMemo(
    () =>
      (rgb: string, count: number, aMin = 0.22, aMax = 0.9) => {
        const safeCount = Math.max(1, count);
        const step = safeCount === 1 ? 0 : (aMax - aMin) / (safeCount - 1);
        return Array.from({ length: safeCount }, (_, i) => {
          const a = aMax - step * i;
          return `rgba(${rgb}, ${Math.max(0, Math.min(1, a)).toFixed(3)})`;
        });
      },
    []
  );

  const ownerStatusChartData = useMemo(
    () => ({
      labels: ownerStatusOrder.map((s) => s.label),
      datasets: [
        {
          label: "Owner bookings",
          data: ownerStatusOrder.map((s) => normalizeCount(totals.single.byStatus[s.key])),
          backgroundColor: rgbaRamp("2, 102, 94", ownerStatusOrder.length, 0.18, 0.85),
          borderColor: "rgba(255, 255, 255, 0.95)",
          borderWidth: 2,
        },
      ],
    }),
    [ownerStatusOrder, rgbaRamp, totals.single.byStatus]
  );

  const groupStayBars = useMemo(() => {
    const total = normalizeCount(kpiGroup);
    const by = totals.groupStays.byStatus;

    const spec = [
      { key: "PENDING", label: "Pending" },
      { key: "REVIEWING", label: "Reviewing" },
      { key: "PROCESSING", label: "Processing" },
      { key: "AWAITING_DEPOSIT", label: "Awaiting deposit" },
      { key: "CONFIRMED", label: "Confirmed" },
      { key: "COMPLETED", label: "Completed" },
      { key: "CANCELED", label: "Cancelled" },
    ] as const;

    return spec.map((s) => {
      const count = normalizeCount(by[s.key] ?? 0);
      return {
        key: s.key,
        label: s.label,
        count,
        pct: pctOf(total, count),
      };
    });
  }, [kpiGroup, totals.groupStays.byStatus]);

  const tourStatusChartData = useMemo(
    () => ({
      labels: tourStatusOrder.map((s) => s.label),
      datasets: [
        {
          label: "Tour bookings",
          data: tourStatusOrder.map((s) => normalizeCount(totals.tourBookings.byStatus[s.key])),
          backgroundColor: rgbaRamp("2, 102, 94", tourStatusOrder.length, 0.22, 0.9),
          borderColor: "rgba(255, 255, 255, 0.95)",
          borderWidth: 2,
        },
      ],
    }),
    [tourStatusOrder, rgbaRamp, totals.tourBookings.byStatus]
  );

  // All six kinds, in one shape for the roads, the printed table and the seal.
  const kinds: BookingKind[] = [
    { key: "stays", name: "Property stays", Icon: BedDouble, total: kpiSingle, order: ownerStatusOrder, byStatus: totals.single.byStatus },
    { key: "groupStays", name: "Group stays", Icon: Users, total: kpiGroup, order: groupStayBars, byStatus: totals.groupStays.byStatus },
    { key: "tours", name: "Tours", Icon: Compass, total: kpiTour, order: tourStatusOrder, byStatus: totals.tourBookings.byStatus },
    ...MORE_KINDS.map(({ key, name, Icon, order }) => ({ key, name, Icon, order, total: more ? more[key].length : null, byStatus: more ? countByStatus(more[key]) : {} })),
  ];
  const stepsOf = (kind: BookingKind) => bookingSteps(kind.order, kind.byStatus).filter((step) => step.count > 0);
  /** The open list, narrowed to the touched step. */
  const only = <T extends { status?: string | null }>(kind: string, rows: T[]) => (picked.kind === kind && picked.step ? rows.filter((row) => row.status === picked.step) : rows);
  const openKind = kinds.find((kind) => kind.key === picked.kind);
  const stepName = picked.step && openKind ? bookingSteps(openKind.order, openKind.byStatus).find((step) => step.key === picked.step)?.label : null;
  const narrowed = stepName ? <button type="button" onClick={() => setPicked({ ...picked, step: null })} aria-label={`Show every step, not only ${stepName}`}>{stepName}<X aria-hidden /></button> : null;
  const listKey = `${picked.kind}-${picked.step}-${from}-${to}`;

  async function printReport() {
    const printWindow = openAdminReportPrintWindow();
    if (!printWindow) {
      alert("Unable to open the report preview. Please allow popups and try again.");
      return;
    }
    const now = new Date();
    const reportId = now.toISOString();
    const pad2 = (value: number) => String(value).padStart(2, "0");
    const reportFilename = `NoLSAF-BOOKING-RPT-${now.getFullYear()}${pad2(now.getMonth() + 1)}${pad2(now.getDate())}-${pad2(now.getHours())}${pad2(now.getMinutes())}${pad2(now.getSeconds())}_${from}_${to}`;

    const ownerStatusImg = ownerChartCanvas ? ownerChartCanvas.toDataURL("image/png") : null;
    const tourStatusImg = tourChartCanvas ? tourChartCanvas.toDataURL("image/png") : null;

    // Seal the report server side, then encode the public verification URL as a
    // QR. Anyone can scan it to confirm the report is genuine without logging in.
    let reportRef = `BR-${from.replace(/-/g, "")}-${to.replace(/-/g, "")}-${reportId.slice(11, 19).replace(/:/g, "")}`;
    let verifyQrDataUrl: string | null = null;
    // The seal call is what records the export, so a failure here must stop the
    // print rather than quietly produce an unrecorded document.
    let sealedBy = "NoLSAF Administration";
    let sealedRole = "ADMIN";
    try {
      const sealRes = await fetch("/api/reports/seal", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          kind: "BOOKINGS",
          title: "Management Booking Reports",
          ref: reportRef,
          from,
          to,
          figures: [
            // The totals come first: a seal holds a limited number of figures.
            ...kinds.map((kind) => ({ label: `${kind.name} (total)`, value: fmtInt(kind.total) })),
            ...kinds.flatMap((kind) => stepsOf(kind).map((step) => ({ label: `${kind.name}: ${step.label}`, value: fmtInt(step.count) }))),
          ],
        }),
      });
      const sealJson: any = await safeJson(sealRes);
      if (!sealJson?.token) throw new Error("The report was not sealed.");
      if (sealJson?.token) {
        reportRef = String(sealJson.ref || reportRef);
        sealedBy = String(sealJson.generatedBy || sealedBy);
        sealedRole = String(sealJson.role || sealedRole);
        const verifyUrl = new URL("/verify", window.location.origin);
        verifyUrl.searchParams.set("t", String(sealJson.token));
        const QR: any = await import("qrcode");
        const toDataURL: any = QR?.toDataURL ?? QR?.default?.toDataURL;
        if (typeof toDataURL === "function") {
          verifyQrDataUrl = await toDataURL(verifyUrl.toString(), {
            margin: 1,
            width: 320,
            errorCorrectionLevel: "M",
          });
        }
      }
    } catch {
      printWindow.close();
      alert("This report was not printed because it could not be sealed and recorded. Please try again.");
      return;
    }

    const fmt = (n: number | null) => fmtInt(n);

    const ownerDetailHead =
      "<thead><tr>" +
      [
        "Name",
        "Gender",
        "Nationality",
        "Amount",
        "Paid at",
        "Property Name",
        "Check-in & out",
        "Rating",
      ]
        .map((h) => `<th>${escapeHtml(h)}</th>`)
        .join("") +
      "</tr></thead>";

    const groupOverviewHead =
      "<thead><tr>" +
      [
        "Name",
        "Phone",
        "Status",
        "Stay",
        "Accepted Property",
        "Confirmed Property",
        "Currency",
      ]
        .map((h) => `<th>${escapeHtml(h)}</th>`)
        .join("") +
      "</tr></thead>";

    const groupFinanceHead =
      "<thead><tr>" +
      [
        "Name",
        "Gender",
        "Nationality",
        "Accepted Amount",
        "Confirmed Amount",
        "Created",
        "Accepted",
        "Confirmed",
      ]
        .map((h) => `<th>${escapeHtml(h)}</th>`)
        .join("") +
      "</tr></thead>";

    const tourDetailHead =
      "<thead><tr>" +
      [
        "Booking code",
        "Operator",
        "Tour",
        "Destination",
        "Travelers",
        "Gross amount",
        "Commission",
        "Currency",
        "Status",
        "Created",
      ]
        .map((h) => `<th>${escapeHtml(h)}</th>`)
        .join("") +
      "</tr></thead>";

    const ownerDetailRows = ownerItems
      .map((b) => {
        const name = b.guestName || b.user?.name || "—";
        const gender = b.sex || "—";
        const nationality = b.nationality || "—";
        const amountCandidate = b.payment?.amount ?? b.invoice?.total ?? null;
        const paidAtCandidate = b.payment?.paidAt ?? b.invoice?.paidAt ?? null;
        const paidAmount = numOrNull(amountCandidate) === null ? "—" : fmtAmount(amountCandidate);
        const paidAt = paidAtCandidate ? fmtDateTime(paidAtCandidate) : "—";
        const property = b.property?.title || "—";
        const stay = `${fmtDateOnly(b.checkIn)} → ${fmtDateOnly(b.checkOut)}`;
        const rating = b.review?.rating ?? null;
        const ratingTxt = rating === null || rating === undefined ? "—" : String(rating);
        const cells = [name, gender, nationality, paidAmount, paidAt, property, stay, ratingTxt]
          .map((v) => `<td>${escapeHtml(String(v ?? "—"))}</td>`)
          .join("");
        return `<tr>${cells}</tr>`;
      })
      .join("\n");

    const groupOverviewRows = groupItems
      .map((b) => {
        const name = b.leadPassenger?.name || b.user?.name || "—";
        const phone = b.leadPassenger?.phone || b.user?.phone || "—";
        const status = b.status || "—";
        const currency = b.currency || "—";
        const acceptedProperty = b.acceptedProperty?.title || "—";
        const confirmedProperty = b.confirmedProperty?.title || "—";
        const stay = `${fmtDateOnly(b.checkIn)} → ${fmtDateOnly(b.checkOut)}`;
        const cells = [name, phone, status, stay, acceptedProperty, confirmedProperty, currency]
          .map((v) => `<td>${escapeHtml(String(v ?? "—"))}</td>`)
          .join("");
        return `<tr>${cells}</tr>`;
      })
      .join("\n");

    const groupFinanceRows = groupItems
      .map((b) => {
        const name = b.leadPassenger?.name || b.user?.name || "—";
        const gender = b.leadPassenger?.gender || "—";
        const nationality = b.leadPassenger?.nationality || "—";
        const acceptedAmount = fmtAmount(b.acceptedTotalAmount ?? null);
        const confirmedAmount = fmtAmount(b.confirmedTotalAmount ?? null);
        const created = b.createdAt ? fmtDateTime(b.createdAt) : "—";
        const accepted = b.acceptedAt ? fmtDateTime(b.acceptedAt) : "—";
        const confirmed = b.confirmedAt ? fmtDateTime(b.confirmedAt) : "—";
        const cells = [
          name,
          gender,
          nationality,
          acceptedAmount,
          confirmedAmount,
          created,
          accepted,
          confirmed,
        ]
          .map((v) => `<td>${escapeHtml(String(v ?? "—"))}</td>`)
          .join("");
        return `<tr>${cells}</tr>`;
      })
      .join("\n");

    const tourDetailRows = tourItems
      .map((b) => {
        const bookingCode = b.bookingCode || `#${b.id}`;
        const operator = b.operatorName || "—";
        const tour = b.tourTitle || "—";
        const destination = b.destination || "—";
        const travelers = b.numberOfPeople === null || b.numberOfPeople === undefined ? "—" : String(b.numberOfPeople);
        const gross = numOrNull(b.grossAmount) === null ? "—" : fmtAmount(b.grossAmount);
        const commission = numOrNull(b.commissionAmount) === null ? "—" : fmtAmount(b.commissionAmount);
        const currency = b.currency || "—";
        const status = b.status || "—";
        const created = b.createdAt ? fmtDateTime(b.createdAt) : "—";
        const cells = [
          bookingCode,
          operator,
          tour,
          destination,
          travelers,
          gross,
          commission,
          currency,
          status,
          created,
        ]
          .map((v) => `<td>${escapeHtml(String(v ?? "—"))}</td>`)
          .join("");
        return `<tr>${cells}</tr>`;
      })
      .join("\n");

    const logoUrl = new URL("/assets/NoLS2025-04.png", window.location.origin).toString();

    // CODE128 barcode of the report reference for the header band.
    let reportIdBarcode: string | null = null;
    try {
      const mod: any = await import("jsbarcode");
      const JsBarcode: any = mod?.default ?? mod;
      const svgNode = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      JsBarcode(svgNode, reportRef, {
        format: "CODE128",
        displayValue: false,
        margin: 0,
        width: 1.1,
        height: 30,
        background: "#ffffff",
        lineColor: "#0b1220",
      });
      const serialized = new XMLSerializer().serializeToString(svgNode);
      reportIdBarcode = `data:image/svg+xml;base64,${window.btoa(unescape(encodeURIComponent(serialized)))}`;
    } catch {
      reportIdBarcode = null;
    }

    const groupBarsHtml = (() => {
      const colorByKey: Record<string, string> = {
        PENDING: "#a855f7",
        PROCESSING: "#ec4899",
        CONFIRMED: "#0ea5e9",
        COMPLETED: "#2563eb",
        CANCELED: "#14b8a6",
      };
      const total = normalizeCount(kpiGroup);
      const rows = [
        { key: "PENDING", label: "Pending" },
        { key: "REVIEWING", label: "Reviewing" },
        { key: "PROCESSING", label: "Processing" },
        { key: "AWAITING_DEPOSIT", label: "Awaiting deposit" },
        { key: "CONFIRMED", label: "Confirmed" },
        { key: "COMPLETED", label: "Completed" },
        { key: "CANCELED", label: "Cancelled" },
      ] as const;
      const clip = "polygon(0 0, calc(100% - 14px) 0, 100% 50%, calc(100% - 14px) 100%, 0 100%)";

      return rows
        .map((r) => {
          const count = normalizeCount(totals.groupStays.byStatus[r.key] ?? 0);
          const pct = pctOf(total, count);
          const color = colorByKey[r.key] ?? "#334155";

          if (pct > 0) {
            return `
              <div style="display:flex;align-items:center;gap:8px;margin-top:5px;">
                <div style="width:86px;font-size:7.5px;font-weight:700;color:#334155;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(
                  r.label
                )}</div>
                <div style="flex:1;">
                  <div style="height:22px;background:#f3f4f6;border-radius:4px;overflow:hidden;">
                    <div style="height:22px;width:${pct}%;min-width:42px;background:${escapeAttr(
                      color
                    )};display:flex;align-items:center;justify-content:flex-end;">
                      <div style="height:22px;display:flex;align-items:center;padding:0 7px;color:#fff;font-size:7px;font-weight:900;border-left:1px solid rgba(255,255,255,0.85);clip-path:${escapeAttr(
                        clip
                      )};">${pct}%</div>
                    </div>
                  </div>
                </div>
              </div>`;
          }

          return `
            <div style="display:flex;align-items:center;gap:8px;margin-top:5px;">
              <div style="width:86px;font-size:7.5px;font-weight:700;color:#334155;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(
                r.label
              )}</div>
              <div style="flex:1;">
                <div style="height:22px;background:#f3f4f6;border-radius:4px;overflow:hidden;display:flex;align-items:center;padding:0 4px;">
                  <div style="height:16px;display:flex;align-items:center;padding:0 7px;background:#fff;border:1px solid #e5e7eb;color:#334155;font-size:7px;font-weight:900;clip-path:${escapeAttr(
                    clip
                  )};">0%</div>
                </div>
              </div>
            </div>`;
        })
        .join("\n");
    })();

    const html = `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(reportFilename)}</title>
  <style>
    :root { --ink:#0b1220; --muted:#5b6472; --line:#e5e7eb; --brand:#02665e; }
    * { box-sizing: border-box; }
    body { margin:0; font-family: ui-sans-serif, system-ui, -apple-system, Segoe UI, Roboto, Arial; color:var(--ink); background:#fff; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    .page { padding: 22px; }
    .sheet { border: 1px solid var(--line); border-radius: 16px; padding: 14px; }
    .company { display:flex; align-items:center; justify-content:space-between; gap:14px; border:1px solid var(--line); border-radius: 14px; padding: 12px 14px; }
    .company-left { display:flex; align-items:center; gap:12px; min-width:0; }
    .logo { width: 46px; height: 46px; object-fit: contain; }
    .co-name { font-weight: 900; letter-spacing: -0.02em; }
    .co-meta { margin-top: 2px; font-size: 11px; color: var(--muted); line-height: 1.35; }
    .idbar { height: 26px; width: auto; max-width: 190px; margin-top: 5px; display:inline-block; }
    .idbarRef { margin-top: 2px; font-size: 8px; font-weight: 700; letter-spacing: 0.04em; color: var(--muted); }
    .title { margin-top: 12px; display:flex; justify-content:space-between; align-items:flex-end; gap: 12px; }
    h1 { margin:0; font-size: 18px; letter-spacing: -0.02em; }
    .sub { margin-top: 4px; color: var(--muted); font-size: 11px; }
    .section { margin-top: 14px; }
    .section h2 { margin: 0 0 8px; font-size: 12px; letter-spacing: -0.01em; }
    .grid { display:grid; grid-template-columns: repeat(3, 1fr); gap: 10px; }
    .card { border:1px solid var(--line); border-radius: 14px; padding: 10px 12px; }
    .divider { height: 1px; background: var(--line); margin: 16px 0; }
    .chartImg { width: 100%; height: auto; border-radius: 12px; border:1px solid var(--line); background:#fff; }
    .kpiGrid { display:grid; grid-template-columns: repeat(2, 1fr); gap: 8px; }
    .kpiTile { border:1px solid var(--line); border-radius: 12px; padding: 8px 10px; }
    .kpiLabel { color: var(--muted); font-size: 10px; font-weight: 700; }
    .kpiValue { margin-top: 2px; font-weight: 900; color: var(--ink); font-size: 13px; }
    table { width:100%; border-collapse: collapse; border:1px solid var(--line); border-radius: 14px; overflow:hidden; }
    thead th { font-size: 10px; text-align:left; color: var(--muted); background:#f8fafc; padding: 9px 10px; border-bottom:1px solid var(--line); }
    tbody td { font-size: 11px; padding: 8px 10px; border-bottom: 1px solid rgba(229,231,235,0.8); }
    tbody tr:last-child td { border-bottom: none; }
    .verify { display:flex; gap: 18px; align-items:stretch; break-inside: avoid; page-break-inside: avoid; }
    .refBox { align-self:flex-start; display:inline-flex; flex-direction:column; align-items:center; gap: 6px; border:1px solid var(--line); border-radius: 12px; padding: 10px 12px; background:#fff; }
    .refBox img { width: 126px; height: 126px; display:block; }
    .refLabel { font-size: 10px; font-weight: 900; letter-spacing: 0.02em; color: var(--ink); }
    .verifyText { flex:1; min-width:0; border-left: 1px solid var(--line); padding-left: 18px; display:flex; flex-direction:column; justify-content:center; }
    .qrTitle { font-weight: 900; color: var(--ink); letter-spacing: 0.14em; text-transform: uppercase; font-size: 9px; }
    .qrNote { margin-top: 5px; color: var(--muted); font-size: 10px; max-width: 420px; line-height: 1.55; }
    @media print { @page { size: A4; margin: 12mm; } .page { padding: 0; } .sheet { border-radius: 14px; padding: 12px; } }
    ${adminReportPrintStyles("landscape")}
  </style>
</head>
<body>
  <div class="reportPage">
    ${buildAdminReportWatermark({
      printedBy: sealedBy,
      role: sealedRole,
      reportRef,
      printedAt: fmtDateTime(reportId),
      classification: "NoLSAF confidential",
    })}
    <main class="reportDocument">
      ${buildAdminReportHeader({
        logoUrl,
        eyebrow: "NoLSAF operations control",
        title: "Booking operations report",
        description: "Owner property bookings, group stays, and tour bookings presented as separate operational registers.",
        reportId,
        reportRef,
        barcodeDataUrl: reportIdBarcode,
        from,
        to,
        generatedAt: fmtDateTime(reportId),
        preparedBy: sealedBy,
        classification: "Operations and management use",
      })}

      <div class="metricGrid">
        <div class="metricCard metricCardGood"><span class="metricLabel">Owner bookings</span><strong>${escapeHtml(fmt(kpiSingle))}</strong><small>Standard bookings connected to NoLSAF properties.</small></div>
        <div class="metricCard"><span class="metricLabel">Group stays</span><strong>${escapeHtml(fmt(kpiGroup))}</strong><small>Group requests and confirmed group accommodation.</small></div>
        <div class="metricCard"><span class="metricLabel">Tour bookings</span><strong>${escapeHtml(fmt(kpiTour))}</strong><small>Booked tour activities recorded for this period.</small></div>
      </div>

      ${
        ownerStatusImg || tourStatusImg || true
          ? `
      <section class="reportSection">
        <div class="sectionHead"><span class="sectionNumber">01</span><div><h2>Booking flow summary</h2><p>Operational position across all six booking kinds.</p></div></div>
        <div class="panelGrid">
          <div class="reportPanel">
            <div class="panelTitle">Owner bookings by status</div><div class="panelBody">
            ${ownerStatusImg ? `<img class="chartImage" src="${escapeAttr(ownerStatusImg)}" alt="Owner bookings chart" />` : `<div class="emptyState">Owner booking chart is not available.</div>`}</div>
          </div>
          <div class="reportPanel">
            <div class="panelTitle">Group stays by status</div><div class="panelBody">
            ${groupBarsHtml}</div>
          </div>
          <div class="reportPanel">
            <div class="panelTitle">Tour bookings by status</div><div class="panelBody">
            ${tourStatusImg ? `<img class="chartImage" src="${escapeAttr(tourStatusImg)}" alt="Tour bookings chart" />` : `<div class="emptyState">Tour booking chart is not available.</div>`}</div>
          </div>
        </div>
        <div class="tableWrap" style="margin-top:8px"><table><thead><tr><th>Booking kind</th><th style="text-align:right;">Total</th><th>By step</th></tr></thead><tbody>${kinds.map((kind) => `<tr><td>${escapeHtml(kind.name)}</td><td style="text-align:right;">${escapeHtml(kind.total === null ? "Not read" : fmt(kind.total))}</td><td>${escapeHtml(stepsOf(kind).map((step) => `${step.label} ${step.count}`).join(", ") || "None")}</td></tr>`).join("")}</tbody></table></div>
      </section>`
          : ""
      }

      <section class="reportSection">
        <div class="sectionHead"><span class="sectionNumber">02</span><div><h2>Owner booking register</h2><p>Guest, stay, property, payment, and rating details for standard property bookings.</p></div></div>
        <div class="tableWrap"><table>${ownerDetailHead}<tbody>${ownerDetailRows || `<tr><td colspan="8" class="emptyState">No owner bookings were recorded in this period.</td></tr>`}</tbody></table></div>
      </section>

      <section class="reportSection">
        <div class="sectionHead"><span class="sectionNumber">03</span><div><h2>Group stay register</h2><p>Operational placement and financial progression are separated to keep every field readable.</p></div></div>
        <div class="reportPanel"><div class="panelTitle">Stay and property placement</div><div class="tableWrap"><table>${groupOverviewHead}<tbody>${groupOverviewRows || `<tr><td colspan="7" class="emptyState">No group stays were recorded in this period.</td></tr>`}</tbody></table></div></div>
        <div class="reportPanel" style="margin-top:8px"><div class="panelTitle">Value and workflow timeline</div><div class="tableWrap"><table>${groupFinanceHead}<tbody>${groupFinanceRows || `<tr><td colspan="8" class="emptyState">No group stay finance records were recorded in this period.</td></tr>`}</tbody></table></div></div>
      </section>

      <section class="reportSection">
        <div class="sectionHead"><span class="sectionNumber">04</span><div><h2>Tour booking register</h2><p>Operator, destination, traveler, value, commission, and status detail.</p></div></div>
        <div class="tableWrap"><table>${tourDetailHead}<tbody>${tourDetailRows || `<tr><td colspan="10" class="emptyState">No tour bookings were recorded in this period.</td></tr>`}</tbody></table></div>
      </section>

      <section class="reportSection">
        <div class="sectionHead"><span class="sectionNumber">05</span><div><h2>Transport, long stay and event hire register</h2><p>Customer, booking, date, value and status detail.</p></div></div>
        <div class="tableWrap"><table><thead><tr><th>Kind</th><th>Customer</th><th>Booking</th><th>Date</th><th style="text-align:right;">Amount</th><th>Status</th></tr></thead><tbody>${MORE_KINDS.flatMap((kind) => (more?.[kind.key] ?? []).map((row) => `<tr><td>${escapeHtml(kind.name)}</td><td>${escapeHtml(row.who || "Not named")}</td><td>${escapeHtml(row.ref ? `${row.what}, ${row.ref}` : row.what)}</td><td>${escapeHtml(row.when ? fmtDateOnly(row.when) : "Not set")}</td><td style="text-align:right;">${escapeHtml(row.amount === null ? "Not set" : `${row.currency} ${fmtAmount(row.amount)}`)}</td><td>${escapeHtml(row.status.replaceAll("_", " "))}</td></tr>`)).join("") || `<tr><td colspan="6" class="emptyState">${more ? "None were recorded in this period." : "These records could not be read."}</td></tr>`}</tbody></table></div>
      </section>

      ${buildAdminReportFooter({
        reportRef,
        qrDataUrl: verifyQrDataUrl,
        purpose: "Scan the QR code to confirm the sealed booking totals on the public NoLSAF verification page.",
        signatureLabel: "Operations authorization",
      })}
    </main>
  </div>
</body>
</html>`;

    await renderAndPrintAdminReport(printWindow, html);
  }

  return (
    <NoLSAFReportsFrame actions={<><button type="button" className={css.again} data-on={loading || undefined} onClick={() => void load()} aria-label="Read the bookings again"><RefreshCw aria-hidden /></button><button type="button" onClick={printReport} className={css.act} data-main><Printer aria-hidden />Print or PDF</button></>}>
      {error ? <p className={css.note} role="alert"><AlertTriangle aria-hidden />The bookings could not be read.<button type="button" className={css.act} onClick={() => void load()}>Try again</button></p> : null}
      <ReportPeriodPicker
        from={from}
        to={to}
        onChangeAction={(nextFrom, nextTo) => {
          setFrom(nextFrom);
          setTo(nextTo);
        }}
      />
      <BookingRoads loading={loading} kinds={kinds} picked={picked} onPick={setPicked} />
      {/* Only the printed report shows these two pictures. */}
      <div className={css.print} aria-hidden>
                <Chart
                  type="pie"
                  data={ownerStatusChartData as any}
                  options={{
                    responsive: true,
                    maintainAspectRatio: false,
                    plugins: {
                      legend: {
                        display: true,
                        position: "bottom",
                        labels: { color: "#4b5563", boxWidth: 10, boxHeight: 10, font: { size: 10 } },
                      },
                      tooltip: { enabled: true },
                    },
                  } as any}
                  height={190}
                  onCanvas={setOwnerChartCanvas}
                />
      </div>
      <div className={css.print} aria-hidden>
                <Chart
                  type="doughnut"
                  data={tourStatusChartData as any}
                  options={{
                    responsive: true,
                    maintainAspectRatio: false,
                    cutout: "62%",
                    plugins: {
                      legend: {
                        display: true,
                        position: "bottom",
                        labels: { color: "#4b5563", boxWidth: 10, boxHeight: 10, font: { size: 10 } },
                      },
                      tooltip: { enabled: true },
                    },
                  } as any}
                  height={190}
                  onCanvas={setTourChartCanvas}
                />
      </div>

          {picked.kind === "stays" ? (
          <NoLSAFRegister<OwnerBookingItem>
            key={listKey}
            right={narrowed}
            icon={BedDouble}
            title="Property stays"
            subtitle="Guest, property, stay, payment and rating for standard property bookings."
            rows={only("stays", ownerItems)}
            rowKey={(b) => `ob-${b.id}`}
            noun={["booking", "bookings"]}
            loading={loading}
            emptyTitle="No owner bookings"
            emptyText="No standard property bookings were recorded in this period."
            columns={[
              {
                key: "guest",
                label: "Guest",
                width: "15rem",
                render: (b) => (
                  <NoLSAFStack
                    top={b.guestName || b.user?.name || "Guest not named"}
                    bottom={[b.sex, b.nationality].filter(Boolean).join(" · ") || undefined}
                  />
                ),
              },
              { key: "property", label: "Property", width: "13rem", render: (b) => (b.property?.title ? <NoLSAFStack top={b.property.title} strong={false} /> : <NoLSAFMuted />) },
              { key: "stay", label: "Stay", width: "11rem", render: (b) => stayCell(b.checkIn, b.checkOut) },
              { key: "status", label: "Status", width: "8rem", render: (b) => <NoLSAFStatusBadge status={b.status} /> },
              {
                key: "amount",
                label: "Amount",
                width: "9rem",
                align: "right",
                render: (b) => {
                  const amount = b.payment?.amount ?? b.invoice?.total ?? null;
                  return numOrNull(amount) === null ? <NoLSAFMuted /> : <span className="font-bold text-neutral-900">{fmtAmount(amount)}</span>;
                },
              },
              {
                key: "paid",
                label: "Paid at",
                width: "10rem",
                render: (b) => {
                  const paidAt = b.payment?.paidAt ?? b.invoice?.paidAt ?? null;
                  return paidAt ? fmtDateTime(paidAt) : <NoLSAFMuted text="Not paid" />;
                },
              },
              {
                key: "rating",
                label: "Rating",
                width: "7rem",
                align: "right",
                render: (b) =>
                  typeof b.review?.rating === "number" ? (
                    <span className="inline-flex items-center gap-1 font-bold text-amber-600">
                      <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" aria-hidden />
                      {b.review.rating}
                    </span>
                  ) : (
                    <NoLSAFMuted text="No review" />
                  ),
              },
            ]}
          />
          ) : null}

          {picked.kind === "groupStays" ? (
          <NoLSAFRegister<GroupStayItem>
            key={listKey}
            right={narrowed}
            icon={Users}
            title="Group stays"
            subtitle="Lead guest, placement from accepted to confirmed, value and workflow timeline."
            rows={only("groupStays", groupItems)}
            rowKey={(b) => `gb-${b.id}`}
            noun={["group stay", "group stays"]}
            loading={loading}
            emptyTitle="No group stays"
            emptyText="No group stay requests were recorded in this period."
            columns={[
              {
                key: "lead",
                label: "Lead guest",
                width: "14rem",
                render: (b) => (
                  <NoLSAFStack
                    top={b.leadPassenger?.name || b.user?.name || "Guest not named"}
                    bottom={[b.leadPassenger?.phone || b.user?.phone, b.leadPassenger?.gender, b.leadPassenger?.nationality].filter(Boolean).join(" · ") || undefined}
                  />
                ),
              },
              { key: "status", label: "Status", width: "8rem", render: (b) => <NoLSAFStatusBadge status={b.status} /> },
              {
                key: "property",
                label: "Property",
                width: "14rem",
                render: (b) => {
                  const confirmed = b.confirmedProperty?.title;
                  const accepted = b.acceptedProperty?.title;
                  if (!confirmed && !accepted) return <NoLSAFMuted text="Not placed yet" />;
                  return <NoLSAFStack top={confirmed || accepted} bottom={confirmed ? (accepted && accepted !== confirmed ? `Accepted: ${accepted}` : "Confirmed") : "Accepted, awaiting confirmation"} strong={false} />;
                },
              },
              { key: "stay", label: "Stay", width: "11rem", render: (b) => stayCell(b.checkIn, b.checkOut) },
              {
                key: "amount",
                label: "Amount",
                width: "11rem",
                align: "right",
                render: (b) => {
                  const confirmed = numOrNull(b.confirmedTotalAmount);
                  const accepted = numOrNull(b.acceptedTotalAmount);
                  if (confirmed === null && accepted === null) return <NoLSAFMuted text="No quote yet" />;
                  const currency = b.currency || "";
                  return (
                    <NoLSAFStack
                      top={`${currency} ${fmtAmount(confirmed ?? accepted)}`.trim()}
                      bottom={confirmed !== null ? (accepted !== null && accepted !== confirmed ? `Accepted ${fmtAmount(accepted)}` : "Confirmed") : "Accepted"}
                    />
                  );
                },
              },
              {
                key: "timeline",
                label: "Timeline",
                width: "12rem",
                render: (b) => {
                  const step = b.confirmedAt ? ["Confirmed", b.confirmedAt] : b.acceptedAt ? ["Accepted", b.acceptedAt] : b.createdAt ? ["Created", b.createdAt] : null;
                  if (!step) return <NoLSAFMuted />;
                  return <NoLSAFStack top={step[0]} bottom={fmtDateTime(step[1] as string)} strong={false} />;
                },
              },
            ]}
          />
          ) : null}

          {picked.kind === "tours" ? (
          <NoLSAFRegister<TourBookingItem>
            key={listKey}
            right={narrowed}
            icon={Compass}
            title="Tours"
            subtitle="Operator, tour, travellers, value, commission and claim status."
            rows={only("tours", tourItems)}
            rowKey={(b) => `tb-${b.id}`}
            noun={["tour booking", "tour bookings"]}
            loading={loading}
            emptyTitle="No tour bookings"
            emptyText="No tour bookings were recorded in this period."
            columns={[
              {
                key: "code",
                label: "Booking",
                width: "12rem",
                render: (b) => <NoLSAFStack top={<span className="font-mono">{b.bookingCode || `#${b.id}`}</span>} bottom={b.createdAt ? fmtDateTime(b.createdAt) : undefined} />,
              },
              { key: "operator", label: "Operator", width: "12rem", render: (b) => (b.operatorName ? <NoLSAFStack top={b.operatorName} strong={false} /> : <NoLSAFMuted />) },
              {
                key: "tour",
                label: "Tour",
                width: "15rem",
                render: (b) => (b.tourTitle || b.destination ? <NoLSAFStack top={b.tourTitle || "Untitled tour"} bottom={b.destination || undefined} strong={false} /> : <NoLSAFMuted />),
              },
              {
                key: "travelers",
                label: "Travellers",
                width: "7rem",
                align: "right",
                render: (b) => (typeof b.numberOfPeople === "number" ? <span className="font-bold text-neutral-800">{b.numberOfPeople}</span> : <NoLSAFMuted />),
              },
              {
                key: "gross",
                label: "Gross",
                width: "10rem",
                align: "right",
                render: (b) => (numOrNull(b.grossAmount) === null ? <NoLSAFMuted /> : <span className="font-bold text-neutral-900">{`${b.currency || ""} ${fmtAmount(b.grossAmount)}`.trim()}</span>),
              },
              {
                key: "commission",
                label: "Commission",
                width: "10rem",
                align: "right",
                render: (b) => (numOrNull(b.commissionAmount) === null ? <NoLSAFMuted /> : <span className="font-bold text-emerald-700">{`${b.currency || ""} ${fmtAmount(b.commissionAmount)}`.trim()}</span>),
              },
              { key: "status", label: "Status", width: "8rem", render: (b) => <NoLSAFStatusBadge status={b.status} /> },
            ]}
          />
          ) : null}

          {MORE_KINDS.map((kind) => picked.kind === kind.key ? (
            <NoLSAFRegister<KindBooking>
              key={listKey}
              right={narrowed}
              icon={kind.Icon}
              title={kind.name}
              subtitle="Newest first."
              rows={only(kind.key, more?.[kind.key] ?? [])}
              rowKey={(b, index) => b.ref ?? index}
              noun={["booking", "bookings"]}
              loading={loading}
              emptyTitle={more ? "None in this period" : "Not read"}
              emptyText={more ? "They show here as soon as one is booked." : "Try again in a moment."}
              columns={[
                { key: "who", label: "Customer", width: "13rem", render: (b) => <NoLSAFStack top={b.who || "Not named"} bottom={b.ref ?? undefined} /> },
                { key: "what", label: kind.what, width: "17rem", render: (b) => <NoLSAFStack top={b.what} strong={false} /> },
                { key: "when", label: kind.when, width: "9rem", render: (b) => (b.when ? fmtDateOnly(b.when) : <NoLSAFMuted text="Not set" />) },
                { key: "status", label: "Status", width: "10rem", render: (b) => <NoLSAFStatusBadge status={b.status} /> },
                { key: "amount", label: kind.amount, width: "9rem", align: "right", render: (b) => (b.amount === null ? <NoLSAFMuted text="Not set" /> : `${b.currency} ${fmtAmount(b.amount)}`) },
                { key: "booked", label: "Booked", width: "10rem", render: (b) => fmtDateTime(b.createdAt) },
              ]}
            />
          ) : null)}

    </NoLSAFReportsFrame>
  );
}
