"use client";

/**
 * Driver statement: a sealed, printable record of one driver's account,
 * behaviour, trips, notices and every review or admin action. Same document
 * shape and seal as the owner statement, so every NoLSAF report prints alike.
 * Each print is recorded by /api/reports/seal (fails closed there).
 */
import apiClient from "@/lib/apiClient";
import { escapeHtml } from "@/utils/html";
import {
  adminReportPrintStyles,
  buildAdminReportFooter,
  buildAdminReportHeader,
  openAdminReportPrintWindow,
  renderAndPrintAdminReport,
  updateAdminReportPrintWindowStatus,
} from "@/lib/adminReportPrint";

type Statement = {
  generatedAt: string;
  generatedBy: { name: string | null; email: string | null };
  driver: {
    name: string | null; email: string | null; phone: string | null; createdAt: string; suspendedAt: string | null;
    kycStatus: string | null; vehicleType: string | null; plateNumber: string | null; licenseNumber: string | null;
    isVipDriver: boolean | null; region: string | null; district: string | null; operationArea: string | null;
  };
  lifetime: { trips: number; completed: number; driverCancelled: number; tripValue: number };
  offers: Record<string, number>;
  behaviour: {
    windowDays: number; score: number | null; grade: string;
    signals: Array<{ label: string; weight: number; score: number | null; value: string; detail: string }>;
    events: Array<{ at: string; title: string; detail: string | null }>;
  };
  trips: Array<{ tripCode: string | null; status: string; scheduledDate: string; from: string | null; to: string | null; amount: number; currency: string; paymentStatus: string | null; rating: number | null; cancelReason: string | null }>;
  reminders: Array<{ type: string; message: string; createdAt: string; read: boolean }>;
  reviewHistory: Array<{ action: string; note: string | null; createdAt: string; adminName: string | null }>;
  adminActions: Array<{ action: string; createdAt: string; adminName: string | null }>;
};

const EAT = "Africa/Dar_es_Salaam";
const day = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: EAT }) : "-";
const stamp = (iso: string | null | undefined) =>
  iso ? `${new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: EAT })} EAT` : "-";
const amount = (n: number) => new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 }).format(Number(n || 0));
const pretty = (code: string | null | undefined) => (code ? code.replace(/_/g, " ").toLowerCase().replace(/^\S/, (c) => c.toUpperCase()) : "-");
const title = (s: string | null | undefined) => String(s ?? "").toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());

const REVIEW_ACTIONS: Record<string, string> = {
  approve: "Approved", reject: "Rejected", request_info: "Changes requested", resubmitted: "Driver sent changes",
  submitted: "Application submitted", revoke: "Access revoked", unrevoke: "Access restored",
};

function stage(d: Statement["driver"]) {
  if (d.suspendedAt) return "Revoked";
  const s = String(d.kycStatus ?? "").toUpperCase();
  if (s === "APPROVED_KYC") return "Approved";
  if (s === "REJECTED_KYC") return "Rejected";
  if (s === "PENDING_KYC") return "In review";
  return "Not submitted";
}

function referenceKey(now: Date) {
  const p = new Intl.DateTimeFormat("en-GB", { year: "2-digit", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: EAT }).formatToParts(now);
  const g = (t: Intl.DateTimeFormatPartTypes) => p.find((x) => x.type === t)?.value ?? "00";
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = new Uint8Array(6);
  window.crypto.getRandomValues(bytes);
  const nonce = Array.from(bytes, (b) => alphabet[b % alphabet.length]).join("");
  return `DS-${g("year")}${g("month")}${g("day")}-${g("hour")}${g("minute")}-${nonce}`;
}

/** Call from a click handler: the print window must open synchronously. */
export async function printDriverStatement(driverId: number): Promise<string | null> {
  const printWindow = openAdminReportPrintWindow();
  if (!printWindow) return "Allow pop-ups for this site, then try again.";

  try {
    const r = await apiClient.get<Statement>(`/api/admin/drivers/insights/${driverId}/statement`);
    const data = r.data;
    const d = data.driver;
    const name = title(d.name) || "Driver";
    const generatedAt = new Date();
    let reportRef = referenceKey(generatedAt);
    const b = data.behaviour;
    const offersAccepted = data.offers.ACCEPTED ?? 0;
    const offersAnswered = offersAccepted + (data.offers.DECLINED ?? 0) + (data.offers.EXPIRED ?? 0);
    const from = day(d.createdAt);
    const to = day(generatedAt.toISOString());

    // Seal first; a print that cannot be recorded does not go ahead.
    updateAdminReportPrintWindowStatus(printWindow, "seal");
    const sealRes = await fetch("/api/reports/seal", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({
        kind: "DRIVER_STATEMENT",
        title: `Driver statement - ${name}`,
        ref: reportRef,
        from,
        to,
        figures: [
          { label: "Driver", value: name },
          { label: "Plate", value: d.plateNumber || "-" },
          { label: "Stage", value: stage(d) },
          { label: `Behaviour score (${b.windowDays} days)`, value: b.score === null ? "Not scored" : `${b.score} / 100, ${b.grade}` },
          ...b.signals.map((s) => ({ label: s.label, value: s.score === null ? s.value : `${s.score} / 100 (${s.value})` })),
          { label: "Trips, lifetime", value: String(data.lifetime.trips) },
          { label: "Completed", value: String(data.lifetime.completed) },
          { label: "Cancelled by driver", value: String(data.lifetime.driverCancelled) },
          { label: "Completed trip value (TZS)", value: amount(data.lifetime.tripValue) },
          { label: "Offers taken", value: `${offersAccepted} of ${offersAnswered}` },
          { label: "Notices on record", value: String(data.reminders.length) },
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
    const empty = (cols: number, text: string) => `<tr><td colspan="${cols}" class="emptyState">${e(text)}</td></tr>`;
    const preparedBy = data.generatedBy.email ? `${data.generatedBy.name || "Administrator"} · ${data.generatedBy.email}` : (data.generatedBy.name || "NoLSAF Administration");

    const signalRows = b.signals.map((s) => `
      <tr><td>${e(s.label)}</td><td class="num">${e(String(s.weight))}%</td><td>${e(s.value)}</td><td class="num">${e(s.score === null ? "Not measured" : String(s.score))}</td><td class="muted">${e(s.detail)}</td></tr>`).join("");

    const tripRows = data.trips.length
      ? data.trips.slice(0, 120).map((t) => `
        <tr>
          <td>${e(day(t.scheduledDate))}</td>
          <td>${e(t.tripCode || "-")}</td>
          <td>${e(t.from || "-")}<br /><span class="muted">to ${e(t.to || "-")}</span></td>
          <td>${e(String(t.status).toUpperCase() === "CANCELED" ? "Cancelled" : pretty(t.status))}${t.cancelReason ? `<br /><span class="muted">${e(t.cancelReason)}</span>` : ""}</td>
          <td>${e(pretty(t.paymentStatus))}</td>
          <td class="num">${e(amount(t.amount))}</td>
          <td class="num">${e(t.rating !== null ? t.rating.toFixed(1) : "-")}</td>
        </tr>`).join("")
      : empty(7, "This driver has no trips on record.");

    const eventRows = b.events.length
      ? b.events.map((ev) => `<tr><td>${e(day(ev.at))}</td><td>${e(ev.title)}</td><td class="muted">${e(ev.detail || "-")}</td></tr>`).join("")
      : empty(3, `No cancellations, poor ratings or notices in the last ${b.windowDays} days.`);

    const reminderRows = data.reminders.length
      ? data.reminders.map((r) => `<tr><td>${e(stamp(r.createdAt))}</td><td>${e(pretty(r.type))}</td><td class="muted">${e(String(r.message).slice(0, 220))}</td><td>${e(r.read ? "Read" : "Unread")}</td></tr>`).join("")
      : empty(4, "No notice or reminder has been sent to this driver.");

    const reviewRows = data.reviewHistory.length
      ? data.reviewHistory.map((h) => `<tr><td>${e(stamp(h.createdAt))}</td><td>${e(REVIEW_ACTIONS[h.action] ?? pretty(h.action))}</td><td>${e(h.adminName || "The driver")}</td><td class="muted">${e((h.note || "-").slice(0, 220))}</td></tr>`).join("")
      : empty(4, "No review decision is recorded.");

    const actionRows = data.adminActions.length
      ? data.adminActions.map((a) => `<tr><td>${e(stamp(a.createdAt))}</td><td>${e(pretty(a.action))}</td><td>${e(a.adminName || "Unknown")}</td></tr>`).join("")
      : empty(3, "No administrative action is recorded against this driver.");

    const html = `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>${e(`${name.replace(/[^a-z0-9]+/gi, "") || "Driver"}-${reportRef}`)}</title>
  <style>${adminReportPrintStyles("portrait")}</style>
</head>
<body>
  <div class="reportPage">
    <main class="reportDocument">
    ${buildAdminReportHeader({
      logoUrl: new URL("/assets/NoLS2025-04.png", window.location.origin).toString(),
      eyebrow: "NoLSAF driver account record",
      title: "Driver statement",
      description: `A complete record of ${name} on NoLSAF: account and review standing, behaviour score, trips, notices and every action taken on the account.`,
      reportId: generatedAt.toISOString(),
      reportRef,
      barcodeDataUrl,
      periodLabel: "Record covers",
      from,
      to,
      generatedAt: stamp(generatedAt.toISOString()),
      preparedBy,
      classification: "Driver conduct and dispute handling",
      scope: [
        { label: "Entity", value: "NoLS Africa Co Ltd" },
        { label: "Coverage", value: "One driver account, all recorded activity" },
        { label: "Behaviour window", value: `Last ${b.windowDays} days` },
      ],
    })}

    <div class="metricGrid">
      <div class="metricCard${b.score !== null && b.score < 50 ? " metricCardWarn" : b.score !== null ? " metricCardGood" : ""}"><span class="metricLabel">Behaviour score</span><strong>${e(b.score === null ? "Not scored" : `${b.score} / 100`)}</strong><small>${e(b.grade)}. Weighted across completion, customer rating, offers taken and rules, over the last ${e(String(b.windowDays))} days.</small></div>
      <div class="metricCard"><span class="metricLabel">Trips, lifetime</span><strong>${e(String(data.lifetime.trips))}</strong><small>${e(String(data.lifetime.completed))} completed, ${e(String(data.lifetime.driverCancelled))} cancelled by the driver.</small></div>
      <div class="metricCard"><span class="metricLabel">Completed trip value</span><strong>TZS ${e(amount(data.lifetime.tripValue))}</strong><small>Fare value of completed trips. Not the driver's payout.</small></div>
      <div class="metricCard"><span class="metricLabel">Trip offers taken</span><strong>${e(`${offersAccepted} of ${offersAnswered}`)}</strong><small>${e(String(data.offers.DECLINED ?? 0))} declined, ${e(String(data.offers.EXPIRED ?? 0))} left to expire.</small></div>
      <div class="metricCard${d.suspendedAt ? " metricCardWarn" : " metricCardGood"}"><span class="metricLabel">Account standing</span><strong>${e(stage(d))}</strong><small>${e(d.suspendedAt ? `Revoked on ${day(d.suspendedAt)}.` : "No revocation recorded.")} Joined ${e(day(d.createdAt))}.</small></div>
      <div class="metricCard${data.reminders.length ? " metricCardWarn" : ""}"><span class="metricLabel">Notices on record</span><strong>${e(String(data.reminders.length))}</strong><small>Warnings, policy, safety and document notices sent to the driver.</small></div>
    </div>

    <section class="reportSection">
      <div class="sectionHead"><span class="sectionNumber">01</span><div><h2>Driver identity</h2><p>Who this statement concerns and how they are recorded.</p></div></div>
      <div class="tableWrap"><table>
        <thead><tr><th>Field</th><th>Recorded value</th><th>Field</th><th>Recorded value</th></tr></thead>
        <tbody>
          <tr><td>Name</td><td>${e(name)}</td><td>Stage</td><td>${e(stage(d))}</td></tr>
          <tr><td>Email</td><td>${e(d.email || "Not provided")}</td><td>Phone</td><td>${e(d.phone || "Not provided")}</td></tr>
          <tr><td>Vehicle</td><td>${e(d.vehicleType === "Vehicle" ? "Car or van" : d.vehicleType || "Not set")}${d.isVipDriver ? " (VIP)" : ""}</td><td>Plate</td><td>${e(d.plateNumber || "Not set")}</td></tr>
          <tr><td>Licence number</td><td>${e(d.licenseNumber || "Not set")}</td><td>Area</td><td>${e([title(d.operationArea), title(d.district), title(d.region)].filter(Boolean).join(", ") || "Not set")}</td></tr>
        </tbody>
      </table></div>
    </section>

    <section class="reportSection">
      <div class="sectionHead"><span class="sectionNumber">02</span><div><h2>Behaviour score</h2><p>How the score of ${e(b.score === null ? "not scored" : `${b.score} / 100`)} is made up, last ${e(String(b.windowDays))} days.</p></div></div>
      <div class="tableWrap"><table class="details">
        <thead><tr><th>Signal</th><th style="text-align:right;">Weight</th><th>Measured</th><th style="text-align:right;">Score</th><th>Detail</th></tr></thead>
        <tbody>${signalRows}</tbody>
      </table></div>
      <div class="reportNote">Signals with nothing to measure are left out and the remaining weights are rescaled. Punctuality is not scored because trips do not record when the driver reached the pickup.</div>
    </section>

    <section class="reportSection">
      <div class="sectionHead"><span class="sectionNumber">03</span><div><h2>Behaviour events</h2><p>Cancellations, poor ratings, notices and revocations in the behaviour window.</p></div></div>
      <div class="tableWrap"><table class="details">
        <thead><tr><th>Date</th><th>Event</th><th>Detail</th></tr></thead>
        <tbody>${eventRows}</tbody>
      </table></div>
    </section>

    <section class="reportSection">
      <div class="sectionHead"><span class="sectionNumber">04</span><div><h2>Trip register</h2><p>The most recent trips, newest first. Amounts in TZS.</p></div></div>
      <div class="tableWrap"><table class="details">
        <thead><tr><th>Date</th><th>Trip code</th><th>Route</th><th>Status</th><th>Payment</th><th style="text-align:right;">Fare</th><th style="text-align:right;">Rating</th></tr></thead>
        <tbody>${tripRows}</tbody>
      </table></div>
      ${data.trips.length > 120 ? `<div class="reportNote">Showing the latest 120 of ${e(String(data.trips.length))} trips loaded.</div>` : ""}
    </section>

    <section class="reportSection">
      <div class="sectionHead"><span class="sectionNumber">05</span><div><h2>Notices and reminders</h2><p>Everything sent to the driver as a warning, notice or reminder.</p></div></div>
      <div class="tableWrap"><table class="details">
        <thead><tr><th>Sent</th><th>Type</th><th>Message</th><th>Seen</th></tr></thead>
        <tbody>${reminderRows}</tbody>
      </table></div>
    </section>

    <section class="reportSection">
      <div class="sectionHead"><span class="sectionNumber">06</span><div><h2>Review history</h2><p>Every vetting decision and the driver's answers.</p></div></div>
      <div class="tableWrap"><table class="details">
        <thead><tr><th>When</th><th>Decision</th><th>By</th><th>Note</th></tr></thead>
        <tbody>${reviewRows}</tbody>
      </table></div>
    </section>

    <section class="reportSection">
      <div class="sectionHead"><span class="sectionNumber">07</span><div><h2>Administrative actions</h2><p>Actions recorded against this driver in the admin audit log.</p></div></div>
      <div class="tableWrap"><table class="details">
        <thead><tr><th>When</th><th>Action</th><th>By</th></tr></thead>
        <tbody>${actionRows}</tbody>
      </table></div>
    </section>

    ${buildAdminReportFooter({
      qrDataUrl,
      reportRef,
      purpose: "This statement records the driver's standing, behaviour and activity on NoLSAF as at the time it was generated.",
      signatureLabel: "Reviewed by",
    })}
    </main>
  </div>
</body>
</html>`;

    await renderAndPrintAdminReport(printWindow, html);
    return null;
  } catch (err: any) {
    try { printWindow.close(); } catch { /* already closed */ }
    return err?.response?.data?.error || "The statement could not be prepared.";
  }
}
