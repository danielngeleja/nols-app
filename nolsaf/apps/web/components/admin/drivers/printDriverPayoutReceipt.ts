"use client";

/**
 * Driver payout receipt: a sealed, printable record of what one trip earned a
 * driver and where that payout stands. Same document shell, seal, barcode and
 * verify QR as the driver statement, so every NoLSAF record prints alike.
 * Each print is recorded by /api/reports/seal (fails closed there).
 *
 * A payout that is not yet paid prints as a "payout advice", never as a
 * receipt, so the paper cannot be mistaken for proof of payment.
 */
import { escapeHtml } from "@/utils/html";
import {
  adminReportPrintStyles,
  buildAdminReportFooter,
  buildAdminReportHeader,
  openAdminReportPrintWindow,
  renderAndPrintAdminReport,
  updateAdminReportPrintWindowStatus,
} from "@/lib/adminReportPrint";

export type PayoutReceiptTrip = {
  id: number;
  tripCode: string;
  status: string;
  scheduledAt: string | null;
  pickupTime: string | null;
  dropoffTime: string | null;
  pickup: string;
  dropoff: string;
  vehicleType: string | null;
  amount: number;
  currency: string;
  paymentStatus: string | null;
  paymentMethod: string | null;
  paymentRef: string | null;
  user: { name: string; phone: string | null } | null;
  driver: { name: string; email: string; phone: string | null } | null;
  payout: {
    id: number;
    status: string;
    currency: string;
    grossAmount: number | null;
    commissionPercent: number | null;
    commissionAmount: number | null;
    netPaid: number | null;
    approvedAt: string | null;
    paidAt: string | null;
    paymentMethod: string | null;
    paymentRef: string | null;
    createdAt: string | null;
  } | null;
};

const EAT = "Africa/Dar_es_Salaam";
const day = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: EAT }) : "-";
const stamp = (iso: string | null | undefined) =>
  iso ? `${new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: EAT })} EAT` : "-";
const amount = (n: number) => new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 }).format(Math.round(Number(n || 0)));
const title = (s: string | null | undefined) => String(s ?? "").toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
const pretty = (code: string | null | undefined) => (code ? title(code.replace(/_/g, " ")) : "");

/** One reading of the payout used by the popup and the print, so both always agree. */
export function payoutFacts(t: PayoutReceiptTrip) {
  const p = t.payout;
  const currency = p?.currency || t.currency || "TZS";
  const gross = Number(p?.grossAmount ?? t.amount ?? 0);
  const pct = p?.commissionPercent != null ? Number(p.commissionPercent) : null;
  const commission = p?.commissionAmount != null ? Number(p.commissionAmount) : pct != null ? Math.round((gross * pct) / 100) : null;
  const net = p?.netPaid != null ? Number(p.netPaid) : commission != null ? gross - commission : null;
  const s = String(p?.status ?? "").toUpperCase();
  const tripDone = String(t.status).toUpperCase() === "COMPLETED";
  const paid = s === "PAID" || Boolean(p?.paidAt);
  const approved = paid || s === "APPROVED" || Boolean(p?.approvedAt);
  const stageLabel = paid ? "Paid" : approved ? "Approved, not paid yet" : p ? "Awaiting approval" : tripDone ? "Payout not raised yet" : "Trip not completed";
  const tone: "good" | "info" | "warn" | "muted" = paid ? "good" : approved ? "info" : p ? "warn" : "muted";
  return {
    currency, gross, pct, commission, net, paid, approved, tripDone, stageLabel, tone,
    method: p?.paymentMethod || null,
    ref: p?.paymentRef || null,
    steps: [
      { label: "Trip completed", done: tripDone, at: t.dropoffTime },
      { label: "Payout raised", done: Boolean(p), at: p?.createdAt ?? null },
      { label: "Approved", done: approved, at: p?.approvedAt ?? null },
      { label: "Paid to driver", done: paid, at: p?.paidAt ?? null },
    ],
  };
}

function referenceKey(now: Date, paid: boolean) {
  const parts = new Intl.DateTimeFormat("en-GB", { year: "2-digit", month: "2-digit", day: "2-digit", hourCycle: "h23", timeZone: EAT }).formatToParts(now);
  const g = (k: Intl.DateTimeFormatPartTypes) => parts.find((x) => x.type === k)?.value ?? "00";
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = new Uint8Array(6);
  window.crypto.getRandomValues(bytes);
  const nonce = Array.from(bytes, (b) => alphabet[b % alphabet.length]).join("");
  return `${paid ? "DR" : "DA"}-${g("year")}${g("month")}${g("day")}-${nonce}`;
}

/** Call from a click handler: the print window must open synchronously. */
export async function printDriverPayoutReceipt(t: PayoutReceiptTrip): Promise<string | null> {
  const printWindow = openAdminReportPrintWindow();
  if (!printWindow) return "Allow pop-ups for this site, then try again.";

  try {
    const f = payoutFacts(t);
    const driver = title(t.driver?.name) || "Unassigned";
    const docTitle = f.paid ? "Driver payout receipt" : "Driver payout advice";
    const generatedAt = new Date();
    let reportRef = referenceKey(generatedAt, f.paid);
    const tripDay = day(t.pickupTime || t.scheduledAt);

    updateAdminReportPrintWindowStatus(printWindow, "seal");
    const sealRes = await fetch("/api/reports/seal", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({
        kind: f.paid ? "DRIVER_PAYOUT_RECEIPT" : "DRIVER_PAYOUT_ADVICE",
        title: `${docTitle} - ${t.tripCode}`,
        ref: reportRef,
        from: tripDay,
        to: f.paid ? day(t.payout?.paidAt) : day(generatedAt.toISOString()),
        figures: [
          { label: "Trip", value: t.tripCode },
          { label: "Driver", value: driver },
          { label: "Payout stage", value: f.stageLabel },
          { label: `Trip fare (${f.currency})`, value: amount(f.gross) },
          { label: "Commission", value: f.commission != null ? `${amount(f.commission)}${f.pct != null ? ` (${f.pct}%)` : ""}` : "Not set" },
          { label: `Net to driver (${f.currency})`, value: f.net != null ? amount(f.net) : "Not set" },
          { label: "Paid on", value: f.paid ? stamp(t.payout?.paidAt) : "Not paid" },
          { label: "Method", value: f.method || "-" },
          { label: "Payment reference", value: f.ref || "-" },
        ],
      }),
    });
    const seal: any = await sealRes.json().catch(() => null);
    if (!sealRes.ok || !seal?.token) {
      printWindow.close();
      return seal?.error || "This print could not be recorded, so it was not produced.";
    }
    reportRef = String(seal.ref || reportRef);

    let qrDataUrl: string | null = null;
    try {
      updateAdminReportPrintWindowStatus(printWindow, "verify");
      const verifyUrl = new URL("/verify", window.location.origin);
      verifyUrl.searchParams.set("t", String(seal.token));
      const QR: any = await import("qrcode");
      const toDataURL: any = QR?.toDataURL ?? QR?.default?.toDataURL;
      if (typeof toDataURL === "function") qrDataUrl = await toDataURL(verifyUrl.toString(), { margin: 1, width: 320, errorCorrectionLevel: "M" });
    } catch { qrDataUrl = null; }

    let barcodeDataUrl: string | null = null;
    try {
      const mod: any = await import("jsbarcode");
      const JsBarcode: any = mod?.default ?? mod;
      const svgNode = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      JsBarcode(svgNode, reportRef, { format: "CODE128", displayValue: false, margin: 0, width: 1.1, height: 30, background: "#ffffff", lineColor: "#0b1220" });
      barcodeDataUrl = `data:image/svg+xml;base64,${window.btoa(unescape(encodeURIComponent(new XMLSerializer().serializeToString(svgNode))))}`;
    } catch { barcodeDataUrl = null; }

    updateAdminReportPrintWindowStatus(printWindow, "preview");

    const e = escapeHtml;
    const cur = e(f.currency);
    const vehicle = t.vehicleType ? (String(t.vehicleType).toUpperCase() === "VEHICLE" ? "Car or van" : pretty(t.vehicleType)) : "Not set";
    const share = f.net != null && f.gross > 0 ? Math.max(0, Math.min(100, Math.round((f.net / f.gross) * 100))) : null;

    const stepRows = f.steps.map((s, i) => `
      <tr><td class="num" style="text-align:left;width:28px;">${i + 1}</td><td>${e(s.label)}</td><td>${s.done ? "Done" : "Not yet"}</td><td>${e(s.done && s.at ? stamp(s.at) : "-")}</td></tr>`).join("");

    const html = `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>${e(`${f.paid ? "PayoutReceipt" : "PayoutAdvice"}-${t.tripCode}-${reportRef}`)}</title>
  <style>${adminReportPrintStyles("portrait")}
    .payBar { display:flex; height:10px; margin-top:8px; overflow:hidden; border-radius:999px; background:#eef1f0; }
    .payBar span { display:block; height:100%; }
    .payLegend { display:flex; gap:14px; margin-top:6px; font-size:7.6px; color:#505a57; }
    .payLegend i { display:inline-block; width:7px; height:7px; margin-right:4px; border-radius:2px; vertical-align:-1px; }
    .totalRow td { border-top:2px solid var(--brand) !important; font-weight:800; font-size:9px; }
  </style>
</head>
<body>
  <div class="reportPage">
    <main class="reportDocument">
    ${buildAdminReportHeader({
      logoUrl: new URL("/assets/NoLS2025-04.png", window.location.origin).toString(),
      eyebrow: "NoLSAF driver payout record",
      title: docTitle,
      description: f.paid
        ? `Proof that ${driver} was paid for trip ${t.tripCode}, with the fare, NoLSAF commission and the amount sent.`
        : `Where the payout to ${driver} for trip ${t.tripCode} stands. This is not proof of payment: nothing has been paid yet.`,
      reportId: generatedAt.toISOString(),
      reportRef,
      barcodeDataUrl,
      periodLabel: "Trip date to record date",
      from: tripDay,
      to: f.paid ? day(t.payout?.paidAt) : day(generatedAt.toISOString()),
      generatedAt: stamp(generatedAt.toISOString()),
      classification: "Driver payout and dispute handling",
      scope: [
        { label: "Entity", value: "NoLS Africa Co Ltd" },
        { label: "Trip", value: t.tripCode },
        { label: "Payout stage", value: f.stageLabel },
      ],
    })}

    <div class="metricGrid">
      <div class="metricCard"><span class="metricLabel">Trip fare</span><strong>${cur} ${e(amount(f.gross))}</strong><small>What the customer paid for this trip.</small></div>
      <div class="metricCard"><span class="metricLabel">NoLSAF commission</span><strong>${f.commission != null ? `${cur} ${e(amount(f.commission))}` : "Not set"}</strong><small>${f.pct != null ? `${e(String(f.pct))}% of the fare.` : "Set when the payout is raised."}</small></div>
      <div class="metricCard${f.paid ? " metricCardGood" : f.net != null ? " metricCardWarn" : ""}"><span class="metricLabel">${f.paid ? "Paid to driver" : "Due to driver"}</span><strong>${f.net != null ? `${cur} ${e(amount(f.net))}` : "Not set"}</strong><small>${f.paid ? `Sent ${e(stamp(t.payout?.paidAt))}.` : e(f.stageLabel) + "."}</small></div>
    </div>

    <section class="reportSection">
      <div class="sectionHead"><span class="sectionNumber">01</span><div><h2>Payout breakdown</h2><p>From the trip fare to the amount ${f.paid ? "sent to" : "due to"} the driver. Amounts in ${cur}.</p></div></div>
      <div class="tableWrap"><table>
        <thead><tr><th>Line</th><th>Basis</th><th style="text-align:right;">Amount</th></tr></thead>
        <tbody>
          <tr><td>Trip fare</td><td class="muted">Customer payment ${e(pretty(t.paymentStatus) || "not recorded")}</td><td class="num">${e(amount(f.gross))}</td></tr>
          <tr><td>Less NoLSAF commission</td><td class="muted">${f.pct != null ? `${e(String(f.pct))}% of the fare` : "Not set yet"}</td><td class="num">${f.commission != null ? `- ${e(amount(f.commission))}` : "-"}</td></tr>
          <tr class="totalRow"><td>${f.paid ? "Paid to driver" : "Due to driver"}</td><td class="muted">${f.paid ? e(`${f.method || "Method not recorded"}${f.ref ? `, ref ${f.ref}` : ""}`) : e(f.stageLabel)}</td><td class="num">${f.net != null ? e(amount(f.net)) : "-"}</td></tr>
        </tbody>
      </table></div>
      ${share != null ? `<div class="payBar"><span style="width:${share}%;background:#02665e"></span><span style="width:${100 - share}%;background:#c9d3d1"></span></div>
      <div class="payLegend"><span><i style="background:#02665e"></i>Driver ${share}%</span><span><i style="background:#c9d3d1"></i>NoLSAF ${100 - share}%</span></div>` : ""}
    </section>

    <section class="reportSection">
      <div class="sectionHead"><span class="sectionNumber">02</span><div><h2>Driver and trip</h2><p>Who was paid and for which journey.</p></div></div>
      <div class="tableWrap"><table>
        <thead><tr><th>Field</th><th>Recorded value</th><th>Field</th><th>Recorded value</th></tr></thead>
        <tbody>
          <tr><td>Driver</td><td>${e(driver)}</td><td>Trip code</td><td>${e(t.tripCode)}</td></tr>
          <tr><td>Phone</td><td>${e(t.driver?.phone || "Not provided")}</td><td>Vehicle</td><td>${e(vehicle)}</td></tr>
          <tr><td>Email</td><td>${e(t.driver?.email || "Not provided")}</td><td>Pickup time</td><td>${e(stamp(t.pickupTime || t.scheduledAt))}</td></tr>
          <tr><td>From</td><td colspan="3">${e(t.pickup || "Not recorded")}</td></tr>
          <tr><td>To</td><td colspan="3">${e(t.dropoff || "Not recorded")}</td></tr>
        </tbody>
      </table></div>
    </section>

    <section class="reportSection">
      <div class="sectionHead"><span class="sectionNumber">03</span><div><h2>Payout progress</h2><p>Each step the payout has passed, in EAT.</p></div></div>
      <div class="tableWrap"><table class="details">
        <thead><tr><th>#</th><th>Step</th><th>State</th><th>When</th></tr></thead>
        <tbody>${stepRows}</tbody>
      </table></div>
      ${f.paid ? "" : `<div class="reportNote">This advice is not a receipt. A payout receipt is issued only once the payout is marked paid.</div>`}
    </section>

    ${buildAdminReportFooter({
      qrDataUrl,
      reportRef,
      purpose: f.paid
        ? "This receipt records a payout made by NoLSAF to the driver named above for the trip named above."
        : "This advice records the state of a driver payout at the time it was generated. It is not proof of payment.",
      signatureLabel: f.paid ? "Paid by" : "Reviewed by",
    })}
    </main>
  </div>
</body>
</html>`;

    await renderAndPrintAdminReport(printWindow, html);
    return null;
  } catch (err: any) {
    try { printWindow.close(); } catch { /* already closed */ }
    return err?.response?.data?.error || "The receipt could not be prepared.";
  }
}
