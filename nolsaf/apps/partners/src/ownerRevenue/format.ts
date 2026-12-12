import { OwnerRevenueInvoice } from "./types";

export function toRevenueNumber(value: unknown): number {
  const n = Number(typeof value === "string" ? value.replace(/,/g, "") : value ?? 0);
  return Number.isFinite(n) ? n : 0;
}

export function invoicePayout(invoice: OwnerRevenueInvoice): number {
  const net = toRevenueNumber(invoice.netPayable);
  if (net > 0) return net;
  return toRevenueNumber(invoice.total);
}

export function formatTzs(value: unknown): string {
  const n = toRevenueNumber(value);
  if (!Number.isFinite(n) || n <= 0) return "TSh 0";
  return `TSh ${Math.round(n).toLocaleString("en-US")}`;
}

/** Short form: TSh 26.2M / TSh 836K / TSh 500 — use where space is tight */
export function formatTzsCompact(value: unknown): string {
  const n = toRevenueNumber(value);
  if (!Number.isFinite(n) || n <= 0) return "TSh 0";
  if (n >= 1_000_000) return `TSh ${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000)     return `TSh ${(n / 1_000).toFixed(0)}K`;
  return `TSh ${Math.round(n)}`;
}

export function formatRevenueDate(value: unknown): string {
  const d = new Date(String(value ?? ""));
  if (!Number.isFinite(d.getTime())) return "Not set";
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

export function formatRevenueDatetime(value: unknown): string {
  const d = new Date(String(value ?? ""));
  if (!Number.isFinite(d.getTime())) return "Not set";
  return d.toLocaleString("en-US", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" });
}

export function propertyTitle(invoice: OwnerRevenueInvoice): string {
  return invoice.booking?.property?.title || "Property";
}

export function bookingCode(invoice: OwnerRevenueInvoice): string {
  return invoice.booking?.code?.codeVisible || (invoice.booking?.id ? `Booking #${invoice.booking.id}` : "Booking");
}

export function displayStatus(invoice: OwnerRevenueInvoice): string {
  return invoicePresentation(invoice.status).label;
}

const invoiceStates = {
  DRAFT: { label: "Draft", message: "This invoice is ready to submit.", tone: "muted", step: 0 },
  REQUESTED: { label: "Submitted", message: "NoLSAF is reviewing this invoice.", tone: "warning", step: 1 },
  SUBMITTED: { label: "Submitted", message: "NoLSAF is reviewing this invoice.", tone: "warning", step: 1 },
  PENDING: { label: "Pending", message: "The invoice is awaiting an update.", tone: "warning", step: null },
  VERIFIED: { label: "Verified", message: "The invoice passed verification and is awaiting approval.", tone: "primary", step: 2 },
  APPROVED: { label: "Approved", message: "The payout has been approved for payment.", tone: "primary", step: 3 },
  PROCESSING: { label: "Sending", message: "The payout is being sent.", tone: "warning", step: 3 },
  PAID: { label: "Paid", message: "The payout has been sent.", tone: "primary", step: 4 },
  REJECTED: { label: "Rejected", message: "NoLSAF did not approve this invoice.", tone: "danger", step: null },
  CANCELLED: { label: "Cancelled", message: "This invoice was cancelled.", tone: "muted", step: null },
  CANCELED: { label: "Cancelled", message: "This invoice was cancelled.", tone: "muted", step: null },
  SETTLED: { label: "Applied to refund", message: "This payout was applied to a refund.", tone: "primary", step: null },
  FAILED: { label: "Payment failed", message: "The payout could not be completed.", tone: "danger", step: null },
} as const;

export function invoicePresentation(status: string | null | undefined) {
  const key = status?.trim().toUpperCase() ?? "";
  return Object.prototype.hasOwnProperty.call(invoiceStates, key)
    ? invoiceStates[key as keyof typeof invoiceStates]
    : { label: "Status unavailable", message: "The latest invoice status is unavailable.", tone: "muted", step: null } as const;
}

const payoutDate = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Africa/Dar_es_Salaam", day: "numeric", month: "short", year: "numeric",
});
const payoutTime = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Africa/Dar_es_Salaam", hour: "2-digit", minute: "2-digit", hour12: false,
});

export function formatPayoutDocumentDate(value?: string | null, time = true) {
  if (!value) return null;
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return null;
  return time ? `${payoutDate.format(date)} · ${payoutTime.format(date)} EAT` : payoutDate.format(date);
}

export function invoiceSearchText(invoice: OwnerRevenueInvoice): string {
  return [
    invoice.invoiceNumber,
    invoice.receiptNumber,
    invoice.paymentRef,
    invoice.status,
    invoice.booking?.id,
    invoice.bookingId,
    invoice.booking?.property?.title,
    invoice.booking?.guestName,
    invoice.booking?.guestPhone,
    invoice.booking?.code?.codeVisible
  ].join(" ").toLowerCase();
}
