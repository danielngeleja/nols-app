"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { AlertTriangle, Building2, Compass, Lock, Printer, ReceiptText, ShieldCheck, Wallet } from "lucide-react";

import Chart from "@/components/Chart";
import MoneyFlow from "@/components/admin/reports/MoneyFlow";
import css from "@/components/admin/reports/reports.module.css";
import { abroadSays, fullMoney, incomeOf, NO_MONEY, paidBy, SOURCES, type Abroad, type Money, type MoneyDay } from "@/lib/reportMoney";
import NoLSAFReportsFrame, { NoLSAFStatusBadge, ReportEmpty, ReportPanel, usePages } from "@/components/admin/reports/NoLSAFReportsFrame";
import ReportPeriodPicker from "@/components/admin/reports/ReportPeriodPicker";
import { fetchAccountSession } from "@/lib/accountSession";
import {
  adminReportPrintStyles,
  buildAdminReportFooter,
  buildAdminReportHeader,
  buildAdminReportWatermark,
  openAdminReportPrintWindow,
  renderAndPrintAdminReport,
} from "@/lib/adminReportPrint";
import { escapeAttr, escapeHtml } from "@/utils/html";

type Series = { labels: string[]; data: number[] };

type InvoiceStatusCounts = Record<string, number>;

type InvoiceRow = {
  id: number;
  invoiceNumber?: string | null;
  receiptNumber?: string | null;
  status?: string | null;
  issuedAt?: string | null;
  total?: number | null;
  netPayable?: number | null;
  booking?: {
    id?: number | null;
    property?: {
      id?: number | null;
      title?: string | null;
    } | null;
  } | null;
};

type TourRow = {
  id: number;
  bookingCode?: string | null;
  operatorName?: string | null;
  tourTitle?: string | null;
  destination?: string | null;
  numberOfPeople?: number | null;
  grossAmount?: number | null;
  commissionAmount?: number | null;
  currency?: string | null;
  status?: string | null;
  createdAt?: string | null;
};

type MeResponse = {
  fullName?: string;
  name?: string;
  email?: string;
  role?: string;
};

function formatDate(d: Date) {
  return d.toISOString().slice(0, 10);
}

function parseIsoDateOnly(iso: string): Date {
  const m = /^([0-9]{4})-([0-9]{2})-([0-9]{2})$/.exec(String(iso || ""));
  if (!m) return new Date(NaN);
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (!Number.isFinite(y) || !Number.isFinite(mo) || !Number.isFinite(d)) return new Date(NaN);
  return new Date(Date.UTC(y, mo - 1, d));
}

function addDaysUtc(dateUtc: Date, days: number): Date {
  return new Date(dateUtc.getTime() + days * 864e5);
}

const MAX_REPORT_DAYS_INCLUSIVE = 366;

function clampRangeToMax(fromIso: string, toIso: string) {
  const fromD = parseIsoDateOnly(fromIso);
  const toD = parseIsoDateOnly(toIso);
  if (Number.isNaN(fromD.getTime()) || Number.isNaN(toD.getTime())) {
    return { from: fromIso, to: toIso, clamped: false, maxTo: null as string | null };
  }

  let from = fromD;
  let to = toD;
  if (to.getTime() < from.getTime()) {
    const tmp = from;
    from = to;
    to = tmp;
  }

  const maxToDate = addDaysUtc(from, MAX_REPORT_DAYS_INCLUSIVE - 1);
  const clamped = to.getTime() > maxToDate.getTime();
  if (clamped) to = maxToDate;

  return {
    from: formatDate(from),
    to: formatDate(to),
    clamped,
    maxTo: formatDate(maxToDate),
  };
}

function startOfTodayUtc() {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}

function addMonthsUtc(dateUtc: Date, months: number) {
  const y = dateUtc.getUTCFullYear();
  const m = dateUtc.getUTCMonth();
  const d = dateUtc.getUTCDate();
  const target = new Date(Date.UTC(y, m + months, 1));
  const daysInTargetMonth = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(d, daysInTargetMonth));
  return target;
}

function firstOfYearUtc(dateUtc = startOfTodayUtc()) {
  return new Date(Date.UTC(dateUtc.getUTCFullYear(), 0, 1));
}

type QuickRangeKey = "today" | "7d" | "30d" | "3m" | "6m" | "ytd" | "12m";

function getQuickRange(key: QuickRangeKey) {
  const end = startOfTodayUtc();
  let start = end;

  if (key === "today") start = end;
  if (key === "7d") start = addDaysUtc(end, -6);
  if (key === "30d") start = addDaysUtc(end, -29);
  if (key === "3m") start = addMonthsUtc(end, -3);
  if (key === "6m") start = addMonthsUtc(end, -6);
  if (key === "12m") start = addMonthsUtc(end, -12);
  if (key === "ytd") start = firstOfYearUtc(end);

  const clamped = clampRangeToMax(formatDate(start), formatDate(end));
  return { from: clamped.from, to: clamped.to };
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

function sum(nums: unknown[]): number {
  return nums.reduce((acc: number, v) => acc + (Number(v) || 0), 0);
}

function fmtMoneyTZS(n: number) {
  try {
    return new Intl.NumberFormat(undefined, { maximumFractionDigits: 0 }).format(n);
  } catch {
    return String(Math.round(n));
  }
}

// Tours are USD-denominated; show 2 decimals to match foreign-currency money.
function fmtMoneyUSD(n: number) {
  try {
    return new Intl.NumberFormat(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n);
  } catch {
    return n.toFixed(2);
  }
}

function calcCommissionPct(total: unknown, netPayable: unknown): number | null {
  const t = Number(total);
  const net = Number(netPayable);
  if (!Number.isFinite(t) || t <= 0) return null;
  if (!Number.isFinite(net) || net < 0) return null;
  const comm = t - net;
  if (!Number.isFinite(comm) || comm < 0) return null;
  return (comm / t) * 100;
}

function calcCommissionAmount(total: unknown, netPayable: unknown): number | null {
  const t = Number(total);
  const net = Number(netPayable);
  if (!Number.isFinite(t) || t <= 0) return null;
  if (!Number.isFinite(net) || net < 0) return null;
  const comm = t - net;
  if (!Number.isFinite(comm) || comm < 0) return null;
  return comm;
}

function fmtPct(p: number | null, decimals = 1) {
  if (p === null) return "—";
  const n = Math.max(0, Math.min(100, p));
  const f = decimals <= 0 ? String(Math.round(n)) : n.toFixed(decimals);
  return `${f}%`;
}

export default function AdminReportsPage() {
  const today = new Date();
  const [from, setFrom] = useState(() => formatDate(new Date(today.getFullYear(), today.getMonth(), 1)));
  const [to, setTo] = useState(() => formatDate(today));

  const clampInfo = useMemo(() => clampRangeToMax(from, to), [from, to]);

  const applyRange = useCallback((nextFrom: string, nextTo: string) => {
    const clamped = clampRangeToMax(nextFrom, nextTo);
    setFrom(clamped.from);
    setTo(clamped.to);
  }, []);

  const [me, setMe] = useState<MeResponse | null>(null);

  const [revenueSeries, setRevenueSeries] = useState<Series>({ labels: [], data: [] });
  const [activePropsSeries, setActivePropsSeries] = useState<Series>({ labels: [], data: [] });
  const [revenueByType, setRevenueByType] = useState<Series>({ labels: [], data: [] });
  const [invoiceStatusCounts, setInvoiceStatusCounts] = useState<InvoiceStatusCounts>({});
  const [invoiceItems, setInvoiceItems] = useState<InvoiceRow[]>([]);
  /** True when the finance OTP grant is missing, so invoice level detail is withheld. */
  const [registerLocked, setRegisterLocked] = useState(false);
  /** Bumped when the finance grant is issued, to reload the gated sections. */
  const [grantKey, setGrantKey] = useState(0);

  /** What customers paid and what NoLSAF earned, from all seven sources; null when it could not be read. */
  const [money, setMoney] = useState<Money | null>(null);
  const [abroad, setAbroad] = useState<Abroad[]>([]);
  const [tourCommissionCurrency, setTourCommissionCurrency] = useState<string>("USD");
  const [tourRows, setTourRows] = useState<TourRow[]>([]);
  const [loading, setLoading] = useState(false);

  const [revCanvas, setRevCanvas] = useState<HTMLCanvasElement | null>(null);
  const [statusCanvas, setStatusCanvas] = useState<HTMLCanvasElement | null>(null);

  useEffect(() => {
    (async () => {
      try {
        const r = await fetchAccountSession();
        if (!r.ok) return;
        setMe((r.data || null) as MeResponse | null);
      } catch {
        // ignore
      }
    })();
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;

    (async () => {
      setLoading(true);
      try {
        const qs = `?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}&region=${encodeURIComponent("ALL")}`;

        const paid = (await safeJson(await fetch(`/api/admin/stats/money?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`, { credentials: "include", signal }))) as { days: MoneyDay[]; totals: Money; toursAbroad: Abroad[] };
        setMoney(paid.totals);
        setAbroad(paid.toursAbroad);
        setRevenueSeries({ labels: paid.days.map((day) => day.day), data: paid.days.map(paidBy) });

        const r2 = await fetch(`/admin/stats/active-properties-series${qs}`, { credentials: "include", signal });
        const ap = (await safeJson(r2)) as Series;
        setActivePropsSeries(ap || { labels: [], data: [] });

        const r3 = await fetch(`/admin/stats/revenue-by-type${qs}`, { credentials: "include", signal });
        const rbt = (await safeJson(r3)) as Series;
        setRevenueByType(rbt || { labels: [], data: [] });

        const r4 = await fetch(`/admin/stats/invoice-status?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`, {
          credentials: "include",
          signal,
        });
        const invs = (await safeJson(r4)) as InvoiceStatusCounts;
        setInvoiceStatusCounts(invs || {});

        // The invoice level register is read through the finance router, so it
        // needs the finance OTP grant and not merely an admin session.
        const invoicePage = (page: number) => fetch(
          `/api/admin/finance/invoice-register?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}&page=${page}&pageSize=200`,
          { credentials: "include", signal }
        );
        const r5 = await invoicePage(1);
        if (r5.status === 403) {
          setRegisterLocked(true);
          setInvoiceItems([]);
        } else {
          const first = (await safeJson(r5)) as any;
          const items: InvoiceRow[] = Array.isArray(first?.items) ? first.items : [];
          // More than one answer only in a very busy period; the rest is read page by page.
          for (let page = 2; items.length < Number(first?.total || 0) && page <= 25; page += 1) {
            const next = (await safeJson(await invoicePage(page))) as any;
            if (!next?.items?.length) break;
            items.push(...next.items);
          }
          setRegisterLocked(false);
          setInvoiceItems(items);
        }

        // The tour register. The overview endpoint returns every tour, so it is
        // filtered here by the day it was booked; totals come from the money source.
        const fetchTourRows = async (): Promise<{ rows: TourRow[]; currency: string }> => {
          const rr = await fetch(`/api/admin/tour-revenue/overview`, { credentials: "include", signal });
          const data = (await safeJson(rr)) as any;
          const rows: any[] = Array.isArray(data?.revenues) ? data.revenues : [];
          const rangeStart = new Date(`${from}T00:00:00.000Z`).getTime();
          const rangeEndExclusive = new Date(`${to}T00:00:00.000Z`).getTime() + 864e5;
          let currency = String(data?.agentCommissionCurrency || "").trim() || "USD";
          const inRange: TourRow[] = [];
          for (const row of rows) {
            // Unpaid checkouts and cancelled or refunded bookings earn no commission.
            if (["DRAFT", "CANCELLED"].includes(String(row?.status || "").toUpperCase())) continue;
            const ts = row?.createdAt ? new Date(row.createdAt).getTime() : NaN;
            if (!Number.isFinite(ts) || ts < rangeStart || ts >= rangeEndExclusive) continue;
            if (row?.currency) currency = String(row.currency);
            inRange.push({
              id: Number(row?.id),
              bookingCode: row?.bookingCode ?? null,
              operatorName: row?.operatorName ?? null,
              tourTitle: row?.tourTitle ?? null,
              destination: row?.destination ?? null,
              numberOfPeople: row?.numberOfPeople ?? null,
              grossAmount: row?.grossAmount ?? null,
              commissionAmount: row?.commissionAmount ?? null,
              currency: row?.currency ?? null,
              status: row?.status ?? null,
              createdAt: row?.createdAt ?? null,
            });
          }
          return { rows: inRange, currency };
        };

        const tourResult = await fetchTourRows().catch(() => null);
        setTourRows(tourResult ? tourResult.rows : []);
        if (tourResult?.currency) setTourCommissionCurrency(tourResult.currency);
      } catch (err: any) {
        if (String(err?.name) === "AbortError") return;
        console.error("Failed to load admin reports", err);
        setRevenueSeries({ labels: [], data: [] });
        setActivePropsSeries({ labels: [], data: [] });
        setRevenueByType({ labels: [], data: [] });
        setInvoiceStatusCounts({});
        setInvoiceItems([]);
        setMoney(null);
        setAbroad([]);
        setTourRows([]);
      } finally {
        setLoading(false);
      }
    })();

    return () => controller.abort();
  }, [from, to, grantKey]);

  // Reload once the finance OTP grant is issued, so the register fills in
  // without the admin having to change the period first.
  useEffect(() => {
    const onGranted = () => setGrantKey((k) => k + 1);
    window.addEventListener("finance-grant-granted", onGranted);
    return () => window.removeEventListener("finance-grant-granted", onGranted);
  }, []);

  const printedByName = (me?.fullName || me?.name || "Admin").toString();
  const printedByEmail = (me?.email || "").toString();

  const totalRevenue = useMemo(() => sum(revenueSeries.data || []), [revenueSeries.data]);
  const totalActive = useMemo(() => {
    const arr = activePropsSeries.data || [];
    return arr.length ? Number(arr[arr.length - 1]) || 0 : 0;
  }, [activePropsSeries.data]);

  const invoicesTotal = useMemo(() => sum(Object.values(invoiceStatusCounts || {})), [invoiceStatusCounts]);

  // One source for every figure on this page, the overview and the print.
  const totalNoLSAFRevenue = money ? incomeOf(money) : null;

  const chartPalette = useMemo(() => ["#02665e", "#7fcfb9", "#40564f", "#b4d3c9", "#0b3a35", "#a9b8b3"] as const, []);

  const revenueChartData = useMemo(() => {
    const labels = (revenueSeries.labels || []).map((x) => String(x ?? ""));
    const revenue = (revenueSeries.data || []).map((x) => Number(x) || 0);

    const windowSize = 7;
    const avg = revenue.map((_, idx) => {
      const start = Math.max(0, idx - (windowSize - 1));
      const slice = revenue.slice(start, idx + 1);
      const total = slice.reduce((acc, v) => acc + (Number(v) || 0), 0);
      return slice.length ? total / slice.length : 0;
    });

    return {
      labels,
      datasets: [
        {
          label: "Customers paid",
          data: revenue,
          backgroundColor: "#e9f6f1",
          borderColor: "#02665e",
          borderWidth: 2,
          tension: 0.35,
          fill: true,
          pointRadius: 0,
          pointHoverRadius: 0,
        },
        {
          label: "7-day average",
          data: avg,
          backgroundColor: "transparent",
          borderColor: "#7fcfb9",
          borderWidth: 2,
          tension: 0.35,
          fill: false,
          pointRadius: 0,
          pointHoverRadius: 0,
        },
      ],
    };
  }, [revenueSeries]);

  const invoiceStatusChartData = useMemo(() => {
    const entries = Object.entries(invoiceStatusCounts || {})
      .filter(([, v]) => Number(v) > 0)
      .sort((a, b) => a[0].localeCompare(b[0]));

    const labels = entries.map(([k]) => k);
    const data = entries.map(([, v]) => Number(v) || 0);
    const colors = labels.map((_, idx) => chartPalette[idx % chartPalette.length]);

    return {
      labels,
      datasets: [
        {
          label: "Invoice status",
          data,
          backgroundColor: colors,
          borderColor: "#ffffff",
          borderWidth: 2,
        },
      ],
    };
  }, [invoiceStatusCounts, chartPalette]);

  const revenueByTypeBreakdown = useMemo(() => {
    const labels = Array.isArray(revenueByType?.labels) ? revenueByType.labels : [];
    const data = Array.isArray(revenueByType?.data) ? revenueByType.data : [];

    const items = labels
      .map((label, idx) => ({
        label: String(label ?? "").trim() || "Other",
        value: Number(data[idx]) || 0,
      }))
      .filter((x) => x.value > 0);

    items.sort((a, b) => b.value - a.value);

    const greens = ["#02665e", "#7fcfb9", "#40564f", "#b4d3c9", "#0b3a35", "#a9b8b3"];
    const total = items.reduce((acc, it) => acc + (Number(it.value) || 0), 0);
    const withColors = items.map((it, idx) => ({
      ...it,
      color: greens[idx % greens.length],
      pct: total > 0 ? (it.value / total) * 100 : 0,
    }));

    return { items: withColors, total };
  }, [revenueByType]);

  async function printReport(mode: "full" | "revenueOnly" = "full") {
    const printWindow = openAdminReportPrintWindow();
    if (!printWindow) {
      alert("Unable to open the report preview. Please allow popups and try again.");
      return;
    }
    const now = new Date();
    const reportId = now.toISOString();
    const pad2 = (n: number) => String(n).padStart(2, "0");
    const reportFilename = `NoLSAF-RPT-${now.getFullYear()}${pad2(now.getMonth() + 1)}${pad2(now.getDate())}-${pad2(now.getHours())}${pad2(now.getMinutes())}${pad2(now.getSeconds())}_${from}_${to}`;

    // Seal the report server side, then encode the public verification URL as a
    // QR. Anyone can scan it to confirm the report is genuine without logging in.
    let reportRef = `RPT-${from.replace(/-/g, "")}-${to.replace(/-/g, "")}-${reportId.slice(11, 19).replace(/:/g, "")}`;
    let qrDataUrl: string | null = null;
    // The seal call is what records the export, so a failure here must stop the
    // print rather than quietly produce an unrecorded document.
    let sealedBy = printedByName;
    let sealedRole = "ADMIN";
    try {
      const sealRes = await fetch("/api/reports/seal", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          kind: "REVENUE",
          title: "NoLSAF Revenue Report",
          ref: reportRef,
          from,
          to,
          figures: [
            { label: "Gross payment (TZS)", value: `TZS ${fmtMoneyTZS(Math.round(totalRevenue))}` },
            ...SOURCES.map(({ key, label }) => ({ label: `NoLSAF from ${label} (TZS)`, value: money ? `TZS ${fmtMoneyTZS(Math.round(money.income[key]))}` : "n/a" })),
            { label: "Total NoLSAF (TZS)", value: totalNoLSAFRevenue === null ? "n/a" : `TZS ${fmtMoneyTZS(Math.round(totalNoLSAFRevenue))}` },
            { label: "Active properties", value: String(totalActive) },
            { label: "Invoices (all statuses)", value: String(invoicesTotal) },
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
          qrDataUrl = await toDataURL(verifyUrl.toString(), { margin: 1, width: 320, errorCorrectionLevel: "M" });
        }
      }
    } catch (err: any) {
      printWindow.close();
      const message = String(err?.message || "");
      alert(
        message.includes("503") || message.toLowerCase().includes("record")
          ? "This report was not printed because the export could not be recorded. Please try again."
          : "This report was not printed because it could not be sealed and recorded. Please try again."
      );
      return;
    }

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

    const revImg = revCanvas ? revCanvas.toDataURL("image/png") : null;
    const statusImg = statusCanvas ? statusCanvas.toDataURL("image/png") : null;
    const typeItems = revenueByTypeBreakdown.items || [];
    const typeTotal = revenueByTypeBreakdown.total || 0;

    const typeSegs = typeItems
      .map((it) => {
        const pct = Math.max(0, Math.min(100, it.pct || 0));
        return `<span class="typeSeg" style="width:${pct}%; background:${escapeAttr(it.color)}"></span>`;
      })
      .join("");

    const typeLegend = typeItems
      .slice(0, 10)
      .map((it) => {
        const pctText = typeTotal > 0 ? `${Math.round(it.pct)}%` : "0%";
        return `<div class="typeItem"><span class="dot" style="background:${escapeAttr(it.color)}"></span><div class="name">${escapeHtml(it.label)}</div><div class="pct">${escapeHtml(pctText)}</div><div class="val">TZS ${escapeHtml(fmtMoneyTZS(Number(it.value) || 0))}</div></div>`;
      })
      .join("");

    const invRows = Object.entries(invoiceStatusCounts || {})
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([k, v]) => {
        return `<tr><td>${escapeHtml(k)}</td><td style="text-align:right; font-weight:700;">${escapeHtml(String(v ?? 0))}</td></tr>`;
      })
      .join("\n");

    const totalText = totalNoLSAFRevenue === null ? "—" : `TZS ${fmtMoneyTZS(Math.round(totalNoLSAFRevenue))}`;

    const paidText = money ? `TZS ${fmtMoneyTZS(Math.round(paidBy(money)))}` : "Not read";
    const sourceRows = SOURCES.map(({ key, label }) => `<tr><td>${escapeHtml(label)}</td><td class="num">${money ? `TZS ${escapeHtml(fmtMoneyTZS(Math.round(money.paid[key])))}` : "Not read"}</td><td class="num">${money ? `TZS ${escapeHtml(fmtMoneyTZS(Math.round(money.income[key])))}` : "Not read"}</td></tr>`).join("");

    const revenueSourcesSection = `
    <section class="reportSection">
      <div class="sectionHead"><span class="sectionNumber">01</span><div><h2>NoLSAF revenue sources</h2><p>Platform earnings separated from customer payment volume.</p></div></div>
      <div class="tableWrap"><table>
        <thead><tr><th>Source</th><th style="text-align:right;">Customers paid</th><th style="text-align:right;text-transform:none;">NoLSAF revenue</th></tr></thead>
        <tbody>
          ${sourceRows}
          <tr><td style="border-left:3px solid #073c35;background:#eef5f3"><strong>Total NoLSAF revenue in TZS</strong></td><td class="num"><strong>${escapeHtml(paidText)}</strong></td><td class="num" style="color:#073c35"><strong>${escapeHtml(totalText)}</strong></td></tr>
        </tbody>
      </table></div>
      <div class="reportNote">Stays, tours, transport and NRMS plans count when paid, group stays at the deposit, long stays at move-in and event hire once settled. ${escapeHtml(abroadSays(abroad))}</div>
    </section>`;

    const detailRows = (invoiceItems || [])
      .slice(0, 60)
      .map((inv) => {
        const propTitle = inv?.booking?.property?.title || "—";
        const issued = inv?.issuedAt ? fmtDateTime(inv.issuedAt) : "—";
        const total = `TZS ${fmtMoneyTZS(Number(inv?.total || 0))}`;
        const net = `TZS ${fmtMoneyTZS(Number(inv?.netPayable || 0))}`;
        const commPct = fmtPct(calcCommissionPct(inv?.total, inv?.netPayable), 1);
        const commAmtRaw = calcCommissionAmount(inv?.total, inv?.netPayable);
        const commAmt = commAmtRaw === null ? "—" : `TZS ${fmtMoneyTZS(commAmtRaw)}`;
        const invNo = inv?.invoiceNumber || `#${inv?.id}`;
        const status = inv?.status || "—";

        return `\n<tr>\n  <td>${escapeHtml(String(invNo))}</td>\n  <td>${escapeHtml(String(status))}</td>\n  <td>${escapeHtml(String(issued))}</td>\n  <td>${escapeHtml(String(propTitle))}</td>\n  <td style=\"text-align:right;\">${escapeHtml(String(total))}</td>\n  <td style=\"text-align:right;\">${escapeHtml(String(net))}</td>\n  <td style=\"text-align:right; color: var(--brand); font-weight:400;\">${escapeHtml(String(commAmt))}</td>\n  <td style=\"text-align:right; font-weight:400;\">${escapeHtml(String(commPct))}</td>\n</tr>`;
      })
      .join("\n");

    // Tour activities (details): the description of tour activities undertaken.
    const tourDetailRows = (tourRows || [])
      .slice(0, 60)
      .map((t) => {
        const code = t?.bookingCode || `#${t?.id}`;
        const operator = t?.operatorName || "—";
        const activity = [t?.tourTitle || "—", t?.destination ? `· ${t.destination}` : ""].join(" ").trim();
        const travelers = t?.numberOfPeople === null || t?.numberOfPeople === undefined ? "—" : String(t.numberOfPeople);
        const cur = t?.currency || tourCommissionCurrency;
        const gross = t?.grossAmount === null || t?.grossAmount === undefined ? "—" : `${cur} ${fmtMoneyUSD(Number(t.grossAmount) || 0)}`;
        const comm = t?.commissionAmount === null || t?.commissionAmount === undefined ? "—" : `${cur} ${fmtMoneyUSD(Number(t.commissionAmount) || 0)}`;
        const status = t?.status || "—";
        const created = t?.createdAt ? fmtDateTime(t.createdAt) : "—";
        return `\n<tr>\n  <td>${escapeHtml(String(code))}</td>\n  <td>${escapeHtml(String(operator))}</td>\n  <td>${escapeHtml(String(activity))}</td>\n  <td style=\"text-align:right;\">${escapeHtml(String(travelers))}</td>\n  <td style=\"text-align:right;\">${escapeHtml(String(gross))}</td>\n  <td style=\"text-align:right; color: #b45309; font-weight:400;\">${escapeHtml(String(comm))}</td>\n  <td>${escapeHtml(String(status))}</td>\n  <td>${escapeHtml(String(created))}</td>\n</tr>`;
      })
      .join("\n");

    const tourDetailSection = `
    <section class="reportSection">
      <div class="sectionHead"><span class="sectionNumber">05</span><div><h2>Tour activity register</h2><p>Booked activities, operators, values, commission, and recorded status.</p></div></div>
      <div class="tableWrap"><table>
        <thead><tr>
          <th>Booking</th><th>Operator</th><th>Activity</th>
          <th style="text-align:right;">Travelers</th><th style="text-align:right;">Gross</th>
          <th style="text-align:right;">Commission</th><th>Status</th><th>Created</th>
        </tr></thead>
        <tbody>${tourRows && tourRows.length ? tourDetailRows : `<tr><td colspan="8" class="emptyState">No tour activities were recorded in this period.</td></tr>`}</tbody>
      </table></div>
    </section>`;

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
    .co-meta span { white-space: nowrap; }

    .title { margin-top: 12px; display:flex; justify-content:space-between; align-items:flex-end; gap: 12px; }
    h1 { margin:0; font-size: 18px; letter-spacing: -0.02em; }
    .sub { margin-top: 4px; color: var(--muted); font-size: 11px; }

    .meta { margin-top: 12px; display:grid; grid-template-columns: 1fr 1fr; gap: 10px; }
    .card { border:1px solid var(--line); border-radius: 14px; padding: 10px 12px; }
    .kv { display:grid; grid-template-columns: 120px 1fr; gap: 6px 10px; font-size: 11px; }
    .k { color: var(--muted); }
    .v { font-weight: 700; }

    .kpis { margin-top: 10px; display:grid; grid-template-columns: repeat(3, 1fr); gap: 10px; }
    .kpi { border:1px solid var(--line); border-radius: 14px; padding: 10px 12px; }
    .kpi .t { color: var(--muted); font-size: 10px; }
    .kpi .n { margin-top: 2px; font-size: 15px; font-weight: 900; }

    .section { margin-top: 14px; }
    .section h2 { margin: 0 0 8px; font-size: 12px; letter-spacing: -0.01em; }

    .charts { display:grid; grid-template-columns: repeat(3, 1fr); gap: 10px; }
    .chartTitle { margin: 0 0 6px; font-size: 11px; font-weight: 900; letter-spacing: -0.01em; }

    .chart { border:1px solid var(--line); border-radius: 14px; padding: 10px 12px; }
    .chart img { width: 100%; height: auto; display:block; border-radius: 10px; border: 1px solid rgba(229,231,235,0.8); }

    .typeLine { margin-top: 2px; height: 14px; border-radius: 999px; background: #f8fafc; border: 1px solid rgba(229,231,235,0.9); overflow:hidden; display:flex; }
    .typeSeg { height: 100%; display:block; }
    .typeLegend { margin-top: 10px; display:grid; grid-template-columns: 1fr; gap: 6px; }
    .typeItem { display:grid; grid-template-columns: 14px 1fr auto auto; gap: 8px; align-items:center; font-size: 10px; }
    .typeItem .dot { width: 10px; height: 10px; border-radius: 3px; display:inline-block; }
    .typeItem .name { color: var(--ink); font-weight: 700; min-width: 0; overflow:hidden; text-overflow: ellipsis; white-space: nowrap; }
    .typeItem .pct { color: var(--muted); font-weight: 700; }
    .typeItem .val { color: var(--ink); font-weight: 900; text-align:right; white-space: nowrap; }

    table { width:100%; border-collapse: collapse; border:1px solid var(--line); border-radius: 14px; overflow:hidden; }
    thead th { font-size: 10px; text-align:left; color: var(--muted); background:#f8fafc; padding: 9px 10px; border-bottom:1px solid var(--line); }
    tbody td { font-size: 11px; padding: 8px 10px; border-bottom: 1px solid rgba(229,231,235,0.8); }
    tbody tr:last-child td { border-bottom: none; }

    .details td, .details th { font-size: 10px; padding: 7px 8px; }
    .details td:nth-child(4) { max-width: 240px; }
    .details td:nth-child(1), .details td:nth-child(4) { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }

    .idbar { height: 26px; width: auto; max-width: 190px; margin-top: 5px; display:inline-block; }
    .idbarRef { margin-top: 2px; font-size: 8px; font-weight: 700; letter-spacing: 0.04em; color: var(--muted); }

    .footer { margin-top: 18px; padding-top: 12px; border-top: 2px solid var(--line); break-inside: avoid; page-break-inside: avoid; }
    .auditLine { font-size: 11px; color: var(--muted); margin-bottom: 12px; }
    .auditLine strong { color: var(--ink); }

    .footRow { display:flex; gap: 22px; align-items:stretch; }

    .refBox { flex-shrink: 0; display:flex; flex-direction:column; align-items:center; gap: 6px; border:1px solid var(--line); border-radius: 12px; padding: 10px 12px; background:#fff; align-self:flex-start; }
    .refBox img { width: 126px; height: 126px; display:block; }
    .refLabel { font-size: 9px; font-weight: 900; letter-spacing: 0.02em; color: var(--ink); }

    .compliance { flex: 1; min-width: 0; font-size: 9.5px; color: var(--muted); line-height: 1.55; }
    .compliance .cTitle { font-weight: 900; color: var(--ink); letter-spacing: 0.14em; text-transform: uppercase; font-size: 8.5px; margin-bottom: 4px; }

    .sealWrap { width: 210px; flex-shrink: 0; border-left: 1px solid var(--line); padding-left: 22px; display:flex; flex-direction:column; }
    .sigGap { flex: 1; min-height: 48px; }
    .sig { border-top: 1px solid #111827; padding-top: 6px; font-size: 11px; font-weight: 700; color: var(--ink); text-align:center; }
    .sigMeta { margin-top: 4px; font-size: 9px; color: var(--muted); text-align:center; line-height: 1.4; }

    @media print {
      @page { size: A4; margin: 12mm; }
      .page { padding: 0; }
      .sheet { border-radius: 14px; padding: 12px; }
    }
    ${adminReportPrintStyles(mode === "full" ? "landscape" : "portrait")}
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
      eyebrow: mode === "revenueOnly" ? "NoLSAF finance control" : "NoLSAF management reporting",
      title: mode === "revenueOnly" ? "Revenue summary" : "Finance and operations report",
      description: mode === "revenueOnly" ? "A focused statement of NoLSAF platform earnings and supporting payment volume." : "A consolidated view of platform revenue, invoices, transport, properties, and tour activity.",
      reportId,
      reportRef,
      barcodeDataUrl: reportIdBarcode,
      from,
      to,
      generatedAt: fmtDateTime(reportId),
      preparedBy: printedByEmail ? `${printedByName} · ${printedByEmail}` : printedByName,
      classification: "Finance and management use",
    })}

    <div class="metricGrid">
      <div class="metricCard metricCardGood"><span class="metricLabel">Gross payment volume</span><strong>TZS ${escapeHtml(fmtMoneyTZS(totalRevenue))}</strong><small>All seven sources together. This is turnover, not NoLSAF revenue.</small></div>
      <div class="metricCard"><span class="metricLabel">Active properties</span><strong>${escapeHtml(String(totalActive))}</strong><small>Latest active property count available for this report.</small></div>
      <div class="metricCard"><span class="metricLabel">Invoices recorded</span><strong>${escapeHtml(String(invoicesTotal))}</strong><small>All invoice statuses inside the selected reporting period.</small></div>
    </div>

    ${revenueSourcesSection}

    <section class="reportSection">
      <div class="sectionHead"><span class="sectionNumber">02</span><div><h2>Performance summary</h2><p>Revenue movement, invoice position, and property type contribution.</p></div></div>
      <div class="panelGrid">
        <div class="reportPanel">
          <div class="panelTitle">Revenue trend</div><div class="panelBody">
          ${revImg ? `<img class="chartImage" src="${escapeAttr(revImg)}" alt="Revenue chart" />` : `<div class="emptyState">Revenue chart is not available.</div>`}</div>
        </div>
        <div class="reportPanel">
          <div class="panelTitle">Invoices by status</div><div class="panelBody">
          ${statusImg ? `<img class="chartImage" src="${escapeAttr(statusImg)}" alt="Invoice status chart" />` : `<div class="emptyState">Invoice chart is not available.</div>`}</div>
        </div>
        <div class="reportPanel">
          <div class="panelTitle">Gross booking value by property type</div><div class="panelBody">
          <div class="typeLine">${typeSegs || ""}</div>
          <div class="typeLegend">
            ${typeLegend || `<div class="emptyState">No booking value data was recorded in this period.</div>`}
          </div></div>
        </div>
      </div>
    </section>

    <section class="reportSection">
      <div class="sectionHead"><span class="sectionNumber">03</span><div><h2>Invoice status control</h2><p>Count of invoices at each recorded workflow state.</p></div></div>
      <div class="tableWrap"><table>
        <thead><tr><th>Status</th><th style="text-align:right;">Count</th></tr></thead>
        <tbody>
          ${invRows || `<tr><td colspan="2" class="emptyState">No invoice data was recorded in this period.</td></tr>`}
        </tbody>
      </table></div>
    </section>

    ${
      mode === "revenueOnly"
        ? ""
        : `
    <section class="reportSection">
      <div class="sectionHead"><span class="sectionNumber">04</span><div><h2>Invoice revenue register</h2><p>Invoice value, partner net payable, and NoLSAF commission for reconciliation.</p></div></div>
      <div class="tableWrap"><table class="details">
        <thead>
          <tr>
            <th>Invoice</th>
            <th>Status</th>
            <th>Issued</th>
            <th>Property</th>
            <th style="text-align:right;">Total</th>
            <th style="text-align:right;">Net</th>
            <th style="text-align:right; color: var(--brand); font-weight: 400;">NoLSAF (TZS)</th>
            <th style="text-align:right;">NoLSAF %</th>
          </tr>
        </thead>
        <tbody>
          ${
            detailRows ||
            (registerLocked
              ? `<tr><td colspan="8" class="emptyState">Invoice level detail was withheld from this print: the finance verification code was not supplied.</td></tr>`
              : `<tr><td colspan="8" class="emptyState">No invoice rows were recorded in this period.</td></tr>`)
          }
        </tbody>
      </table></div>
      <div class="reportNote">This print register includes up to 60 invoice rows. Use the system export when the complete machine readable register is required.</div>
    </section>
    ${tourDetailSection}`
    }

    ${buildAdminReportFooter({
      reportRef,
      qrDataUrl,
      purpose: "Scan the QR code to confirm the sealed figures on the public NoLSAF verification page.",
      signatureLabel: "Finance authorization",
    })}
    </main>
  </div>
</body>
</html>`;

    await renderAndPrintAdminReport(printWindow, html);
  }

  const invoicePages = usePages(invoiceItems, "Invoices"), tourPages = usePages(tourRows, "Paid tours");
  const statuses = Object.values(invoiceStatusCounts || {}).some((count) => Number(count) > 0);
  const tzs = (value: number | null) => (value === null ? "Not read" : `TSh ${fullMoney(value)}`);

  return (
    <NoLSAFReportsFrame
      actions={
        <>
          <button type="button" onClick={() => printReport("full")} className={css.act}><Printer aria-hidden />Full report</button>
          <button type="button" onClick={() => printReport("revenueOnly")} className={css.act} data-main title="Print only NoLSAF revenue sources"><Printer aria-hidden />Revenue summary</button>
        </>
      }
    >
      {clampInfo.clamped ? <p className={css.note}><AlertTriangle aria-hidden />The longest report is {MAX_REPORT_DAYS_INCLUSIVE} days, so the end date was moved.</p> : null}
      <ReportPeriodPicker from={from} to={to} onChangeAction={applyRange} maxTo={clampInfo.maxTo} maxDays={MAX_REPORT_DAYS_INCLUSIVE} />

      <section className={css.card} aria-busy={loading}>
        <header>
          <h2>{money ? `NoLSAF earned ${tzs(totalNoLSAFRevenue)}` : loading ? "Reading the figures" : "The figures could not be read"}</h2>
          <p>{loading ? "Reading" : `${totalActive} approved ${totalActive === 1 ? "property" : "properties"} on the platform`}</p>
        </header>
        <MoneyFlow money={money ?? NO_MONEY} abroad={abroad} />
      </section>

      <ReportPanel title="How the money came in" note="What customers paid. NoLSAF keeps only its part of this.">
        <div className={css.charts}>
          <div>
            <h3>By day</h3>
            <div className={totalRevenue ? undefined : css.print} aria-hidden={!totalRevenue}>
              <Chart
                type="line"
                data={revenueChartData as any}
                options={{
                  responsive: true,
                  maintainAspectRatio: false,
                  plugins: {
                    legend: {
                      position: "bottom",
                      labels: { boxWidth: 10, boxHeight: 10 },
                    },
                  },
                  scales: {
                    x: { grid: { display: false }, ticks: { display: false } },
                    y: { grid: { display: false }, ticks: { display: false } },
                  },
                } as any}
                height={190}
                onCanvas={setRevCanvas}
              />
            </div>
            {totalRevenue ? null : <ReportEmpty icon={<Wallet aria-hidden />} title="No money came in" />}
          </div>
          <div>
            <h3>Stays by property type</h3>
            {revenueByTypeBreakdown.items.length ? (
              <ul className={css.types}>
                {revenueByTypeBreakdown.items.slice(0, 8).map((it) => (
                  <li key={it.label}><span>{it.label}</span><b>TSh {fullMoney(it.value)}</b><i aria-hidden><em style={{ width: `${it.pct}%` }} /></i></li>
                ))}
              </ul>
            ) : <ReportEmpty icon={<Building2 aria-hidden />} title="No stay was paid" />}
          </div>
          <div>
            <h3>Invoices by status</h3>
            {/* Always drawn, because the printed report carries this picture. */}
            <div className={statuses ? undefined : css.print} aria-hidden={!statuses}>
              <Chart
                type="doughnut"
                data={invoiceStatusChartData as any}
                options={{
                  responsive: true,
                  maintainAspectRatio: false,
                  plugins: {
                    legend: {
                      position: "bottom",
                      labels: { boxWidth: 10, boxHeight: 10 },
                    },
                  },
                  cutout: "62%",
                } as any}
                height={190}
                onCanvas={setStatusCanvas}
              />
            </div>
            {statuses ? null : <ReportEmpty icon={<ReceiptText aria-hidden />} title="No invoice was issued" />}
          </div>
        </div>
      </ReportPanel>

      <ReportPanel title="Invoices" bleed note={invoiceItems.length > 60 ? "The printed report carries the first 60." : undefined} right={registerLocked ? null : <span className={css.count}>{invoiceItems.length} {invoiceItems.length === 1 ? "invoice" : "invoices"}</span>}>
        {registerLocked ? (
          <div className={css.empty}>
            <Lock aria-hidden /><b>Each invoice needs the finance code</b><p>The totals above stay open without it.</p>
            <button type="button" className={css.act} data-main onClick={() => window.dispatchEvent(new CustomEvent("finance-grant-required"))}><ShieldCheck aria-hidden />Enter the code</button>
          </div>
        ) : invoiceItems.length ? (
          <div className={css.wrap} role="region" aria-label="Invoices" tabIndex={0}>
              <table style={{ minWidth: 820 }}>
                <thead>
                  <tr>
                    <th>Invoice</th>
                    <th>Status</th>
                    <th>Issued</th>
                    <th>Property</th>
                    <th style={{ textAlign: "right" }}>Total</th>
                    <th style={{ textAlign: "right" }}>Net</th>
                    <th style={{ textAlign: "right" }}>NoLSAF (TZS)</th>
                    <th style={{ textAlign: "right" }}>NoLSAF %</th>
                  </tr>
                </thead>
                <tbody>
                  {(
                    invoicePages.shown.map((inv) => (
                      <tr key={inv.id}>
                        <td style={{ whiteSpace: "nowrap" }}>
                          <b>{inv.invoiceNumber || "No number"}</b>
                        </td>
                        <td style={{ whiteSpace: "nowrap" }}>
                          <NoLSAFStatusBadge status={inv.status} />
                        </td>
                        <td style={{ whiteSpace: "nowrap" }}>
                          {inv.issuedAt ? fmtDateTime(inv.issuedAt) : "No date"}
                        </td>
                        <td style={{ maxWidth: 320, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                          {inv.booking?.property?.title || "No property"}
                        </td>
                        <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                          TZS {fmtMoneyTZS(Number(inv.total || 0))}
                        </td>
                        <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                          TZS {fmtMoneyTZS(Number(inv.netPayable || 0))}
                        </td>
                        <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                          {(() => {
                            const amt = calcCommissionAmount(inv.total, inv.netPayable);
                            return amt === null ? "No data" : `TZS ${fmtMoneyTZS(amt)}`;
                          })()}
                        </td>
                        <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                          {fmtPct(calcCommissionPct(inv.total, inv.netPayable), 1)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
          </div>
        ) : <ReportEmpty icon={<ReceiptText aria-hidden />} title={loading ? "Reading the records" : "No invoice in this period"} />}
        {registerLocked ? null : invoicePages.pager}
      </ReportPanel>

      <ReportPanel title="Paid tours" bleed note={tourRows.length > 60 ? "The printed report carries the first 60." : undefined} right={<span className={css.count}>{tourRows.length} {tourRows.length === 1 ? "tour" : "tours"}</span>}>
        {tourRows.length ? (
          <div className={css.wrap} role="region" aria-label="Paid tours" tabIndex={0}>
              <table style={{ minWidth: 900 }}>
                <thead>
                  <tr>
                    <th>Booking</th>
                    <th>Operator</th>
                    <th>Activity</th>
                    <th style={{ textAlign: "right" }}>Travelers</th>
                    <th style={{ textAlign: "right" }}>Gross</th>
                    <th style={{ textAlign: "right" }}>Commission</th>
                    <th>Status</th>
                    <th>Created</th>
                  </tr>
                </thead>
                <tbody>
                  {(
                    tourPages.shown.map((t) => {
                      const cur = t.currency || tourCommissionCurrency;
                      return (
                        <tr key={`tour-${t.id}`}>
                          <td style={{ whiteSpace: "nowrap" }}><b>{t.bookingCode || "No code"}</b></td>
                          <td style={{ whiteSpace: "nowrap" }}>{t.operatorName || "No operator"}</td>
                          <td style={{ maxWidth: 320, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                            {t.tourTitle || "No title"}
                            {t.destination ? <span> · {t.destination}</span> : null}
                          </td>
                          <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                            {t.numberOfPeople ?? "No data"}
                          </td>
                          <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                            {t.grossAmount === null || t.grossAmount === undefined ? "No data" : `${cur} ${fmtMoneyUSD(Number(t.grossAmount) || 0)}`}
                          </td>
                          <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                            {t.commissionAmount === null || t.commissionAmount === undefined ? "No data" : `${cur} ${fmtMoneyUSD(Number(t.commissionAmount) || 0)}`}
                          </td>
                          <td style={{ whiteSpace: "nowrap" }}>
                            <NoLSAFStatusBadge status={t.status} />
                          </td>
                          <td style={{ whiteSpace: "nowrap" }}>{t.createdAt ? fmtDateTime(t.createdAt) : "No date"}</td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
          </div>
        ) : <ReportEmpty icon={<Compass aria-hidden />} title={loading ? "Reading the records" : "No tour was paid in this period"} />}
        {tourPages.pager}
      </ReportPanel>
    </NoLSAFReportsFrame>
  );
}
