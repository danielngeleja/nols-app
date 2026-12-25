// apps/api/src/lib/reportSealTicket.ts
//
// Where the figures on a sealed report come from.
//
// "Genuine NoLSAF report" is only true if NoLSAF supplied the figures. So an
// owner, operator or sales partner never sends figures to the seal endpoint.
// The endpoint that builds their report from the database also signs a ticket
// holding the headline figures it just worked out, tied to that user. The seal
// endpoint accepts the ticket and nothing else from them.
//
// Tickets are not seals: they carry a different issuer and type, they expire,
// and the public check refuses them.

import jwt from "jsonwebtoken";
import { publicLinkSigningSecret, verifyWithAnyPublicLinkSecret } from "./publicLinkSecrets.js";
import type { ReportFigure } from "./reportSeal.js";

const ISSUER = "nolsaf-report-ticket";
const TYPE = "REPORT_SEAL_TICKET";
/** Long enough for a report left open during a working day. */
const TICKET_TTL = "12h";
const MAX_TICKET_LENGTH = 8192;

export const MAX_FIGURES = 24;

export type ReportTicketInput = {
  kind: string;
  title: string;
  from: string;
  to: string;
  figures: ReportFigure[];
};

export function signReportSealTicket(userId: number, report: ReportTicketInput): string {
  return jwt.sign(
    {
      typ: TYPE,
      kind: report.kind.slice(0, 40),
      title: report.title.slice(0, 120),
      from: report.from.slice(0, 40),
      to: report.to.slice(0, 40),
      figures: report.figures.slice(0, MAX_FIGURES).map((figure) => ({
        label: String(figure.label).slice(0, 60),
        value: String(figure.value).slice(0, 60),
      })),
    },
    publicLinkSigningSecret("report_seal_secret_missing"),
    { issuer: ISSUER, subject: String(userId), algorithm: "HS256", expiresIn: TICKET_TTL },
  );
}

/** The report inside a ticket, or null when it is forged, expired or another user's. */
export function readReportSealTicket(ticket: unknown, userId: number): ReportTicketInput | null {
  if (typeof ticket !== "string" || !ticket || ticket.length > MAX_TICKET_LENGTH) return null;
  if (!Number.isInteger(userId) || userId <= 0) return null;
  const decoded = verifyWithAnyPublicLinkSecret<ReportTicketInput & { typ?: string }>(ticket, {
    issuer: ISSUER,
    subject: String(userId),
    algorithms: ["HS256"],
  });
  if (!decoded || decoded.typ !== TYPE || !Array.isArray(decoded.figures)) return null;
  return { kind: decoded.kind, title: decoded.title, from: decoded.from, to: decoded.to, figures: decoded.figures };
}

// ---------- The headline figures of each report ----------

const whole = (value: unknown) => Math.round(Number(value) || 0).toLocaleString("en-US");
const count = (value: unknown) => String(Number(value) || 0);

/** Property stays report (/api/owner/reports/stays). */
export function ownerStaysTicket(userId: number, report: any): string | null {
  if (!report?.header?.from || !report?.header?.to) return null;
  const stats = report.stats ?? {};
  return signReportSealTicket(userId, {
    kind: "OWNER",
    title: "Property Stays Report",
    from: String(report.header.from).slice(0, 10),
    to: String(report.header.to).slice(0, 10),
    figures: [
      { label: "Property", value: report.header.property?.title ?? "All properties" },
      { label: "View", value: String(report.header.groupBy ?? "") },
      { label: "Revenue (TZS)", value: `TZS ${whole(stats.revenueTzs)}` },
      { label: "NoLSAF bookings", value: count(stats.nolsafBookings) },
      { label: "External reservations", value: count(stats.externalReservations) },
      { label: "Group stays received", value: count(stats.groupStaysReceived) },
      { label: "Auction claims submitted", value: count(stats.auctionClaimsSubmitted) },
      { label: "Auction claims accepted", value: count(stats.auctionClaimsAccepted) },
      { label: "Nights booked", value: count(stats.nightsBooked) },
      { label: "Nights blocked", value: count(stats.nightsBlocked) },
      { label: "Group stay nights", value: count(stats.groupStayNights) },
    ],
  });
}

/** Sales partner monthly statement (/api/sales/statements/:month). */
export function salesStatementTicket(userId: number, statement: any): string {
  const currency = String(statement.currency || "TZS");
  const money = (value: unknown) =>
    `${currency === "TZS" ? "TSh" : currency} ${(Number(value) || 0).toLocaleString("en-US", { maximumFractionDigits: 2 })}`;
  const [year, month] = String(statement.month).split("-").map(Number);
  const monthName = new Date(Date.UTC(year, month - 1, 15)).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });
  return signReportSealTicket(userId, {
    kind: "SALES_STATEMENT",
    title: "Sales Partner Monthly Statement",
    from: String(statement.period.from).slice(0, 10),
    to: String(statement.period.to).slice(0, 10),
    figures: [
      { label: "Partner", value: String(statement.partner.agentCode) },
      { label: "Month", value: monthName },
      { label: `Earned (${currency})`, value: money(statement.summary.earned) },
      { label: `Reversed (${currency})`, value: money(statement.summary.reversed) },
      { label: `Gross paid out (${currency})`, value: money(statement.summary.grossPaid) },
      { label: `Withholding tax (${currency})`, value: money(statement.summary.withholdingTax) },
      { label: `Net received (${currency})`, value: money(statement.summary.netReceived) },
    ],
  });
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** Tour operator earnings (/api/agent/revenues?from=&to=), days counted in EAT. */
export function operatorEarningsTicket(userId: number, items: any[], from: unknown, to: unknown): string | null {
  if (typeof from !== "string" || typeof to !== "string" || !DAY.test(from) || !DAY.test(to)) return null;
  const start = new Date(`${from}T00:00:00+03:00`).getTime();
  const end = new Date(`${to}T23:59:59.999+03:00`).getTime();
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return null;

  const rows = items.filter((item) => {
    const at = new Date(item.completedAt || item.createdAt || item.dateFrom || item.dateTo || Number.NaN).getTime();
    return Number.isFinite(at) && at >= start && at <= end;
  });
  const sum = (key: string) => rows.reduce((total, item) => total + (Number(item[key]) || 0), 0);
  const currency = String(rows[0]?.currency || "USD");
  const money = (value: number) => `${currency} ${whole(value)}`;

  const byType = new Map<string, number>(["SAFARI", "BEACH", "CULTURAL", "MOUNTAIN", "OTHER"].map((name) => [name, 0]));
  for (const item of rows) {
    const name = String(item.tripType || "OTHER").trim().toUpperCase() || "OTHER";
    byType.set(name, (byType.get(name) || 0) + (Number(item.agentEarning) || 0));
  }

  return signReportSealTicket(userId, {
    kind: "OPERATOR",
    title: "Operator Earnings Report",
    from,
    to,
    figures: [
      { label: "Operations", value: String(rows.length) },
      { label: `Total budget (${currency})`, value: money(sum("budget")) },
      { label: `Total commission (${currency})`, value: money(sum("commissionAmount")) },
      { label: `Total earning (${currency})`, value: money(sum("agentEarning")) },
      ...Array.from(byType.entries())
        .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
        .map(([name, value]) => ({ label: `Earning: ${name}`, value: money(value) })),
    ],
  });
}

function hotelMoney(currency: string): (value: unknown) => string {
  let format: Intl.NumberFormat;
  try {
    format = new Intl.NumberFormat("en-TZ", { style: "currency", currency, maximumFractionDigits: 0 });
  } catch {
    format = new Intl.NumberFormat("en-TZ", { maximumFractionDigits: 0 });
  }
  return (value) => format.format(Number(value) || 0);
}

/** Hotel performance report: one ticket for each currency the report covers. */
export function nrmsReportTickets(userId: number, report: any): Record<string, string> {
  const tickets: Record<string, string> = {};
  for (const item of report.currencies ?? []) {
    const currency = String(item.currency);
    const money = hotelMoney(currency);
    const inCurrency = (rows: any[]) => (rows ?? []).filter((row) => row.currency === currency);
    const sources = inCurrency(report.reservationSources);
    const checks = inCurrency(report.control.financialChecks);
    tickets[currency] = signReportSealTicket(userId, {
      kind: "NRMS_PROPERTY",
      title: "NRMS Property Performance Report",
      from: String(report.range.from),
      to: String(report.range.to),
      figures: [
        { label: "Property", value: String(report.property.title) },
        { label: "Currency", value: currency },
        { label: "Total revenue", value: money(item.summary.totalRevenue) },
        { label: "Total collected", value: money(item.summary.totalCollected) },
        { label: "Current-period collections", value: money(item.collectionTiming.currentPeriodCollections) },
        { label: "Prior-stay collections", value: money(item.collectionTiming.priorStayCollections) },
        { label: "Advance deposits", value: money(item.collectionTiming.advanceDeposits) },
        { label: "Amount due", value: money(item.summary.amountDue) },
        { label: "Occupancy", value: `${Number(report.occupancy.occupancyRate || 0).toFixed(1)}%` },
        { label: "Guest folios", value: String(inCurrency(report.guestBalances).length) },
        { label: "Outlet orders", value: String(inCurrency(report.outlets?.rows).length) },
        { label: "Active reservation channels", value: String(sources.filter((row) => row.reservations > 0).length) },
        { label: "Channel-attributed reservations", value: String(sources.reduce((total, row) => total + row.reservations, 0)) },
        { label: "Automated control status", value: String(report.control.status) },
        { label: "Financial checks passed", value: `${checks.filter((check) => check.passed).length}/${checks.length}` },
        { label: "Data-quality warnings", value: String(report.control.warnings.length) },
        { label: "Room revenue basis", value: "Stay-night allocation" },
      ],
    });
  }
  return tickets;
}
