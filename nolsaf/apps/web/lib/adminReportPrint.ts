import { escapeAttr, escapeHtml } from "@/utils/html";

export type AdminReportPrintOrientation = "portrait" | "landscape";

/**
 * Escapes text and keeps the brand as "NoLSAF" inside labels that the report
 * styles in capitals (eyebrows, the watermark): the brand is never uppercased.
 */
function escapeWithBrand(text: string) {
  return escapeHtml(text).replace(/NoLSAF/g, '<span class="brandName">NoLSAF</span>');
}

type ReportHeaderOptions = {
  logoUrl: string;
  eyebrow: string;
  title: string;
  description: string;
  reportId: string;
  reportRef: string;
  barcodeDataUrl?: string | null;
  from: string;
  to: string;
  generatedAt: string;
  preparedBy?: string;
  classification?: string;
  /** Label for the from/to row. Defaults to "Report period". */
  periodLabel?: string;
  /** The three cells under the cover. Defaults to the management reporting scope. */
  scope?: Array<{ label: string; value: string }>;
};

type ReportFooterOptions = {
  reportRef: string;
  qrDataUrl?: string | null;
  purpose: string;
  signatureLabel?: string;
  /** Who may read it. NoLSAF's own management unless said. */
  audience?: string;
};

export function adminReportPrintStyles(orientation: AdminReportPrintOrientation) {
  return `
    :root {
      --ink: #17201e;
      --muted: #596662;
      --line: #dce4e1;
      --line-soft: #e9eeec;
      --brand: #073c35;
      --accent: #00785a;
      --soft: #f4f8f6;
      --good: #006b4f;
      --warn: #8a4b00;
    }
    * { box-sizing: border-box; }
    html, body { margin: 0; padding: 0; background: #fff; }
    body {
      color: var(--ink);
      font-family: "Trebuchet MS", Arial, sans-serif;
      font-size: 9.5px;
      line-height: 1.45;
      text-rendering: optimizeLegibility;
      -webkit-font-smoothing: antialiased;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    h1, h2, h3, p { margin: 0; }
    .reportPage { width: 100%; padding: 18px; }
    .reportDocument { width: 100%; margin: 0 auto; }
    .reportCover { overflow: hidden; border: 1px solid #d6dfdc; border-radius: 8px; background: #fff; }
    .reportCoverTop { display: grid; grid-template-columns: minmax(0, 1fr) minmax(250px, 34%); gap: 26px; padding: 18px 21px 16px; background: linear-gradient(180deg, #fff 0%, #fafcfb 100%); }
    .reportBrand { display: flex; min-width: 0; align-items: flex-start; gap: 12px; }
    .reportLogo { width: 42px; height: 42px; flex: none; object-fit: contain; }
    .reportBrandCopy { min-width: 0; }
    .reportEyebrow { color: var(--accent); font-size: 7.5px; font-weight: 900; letter-spacing: 1.5px; text-transform: uppercase; }
    .reportCover h1 { margin-top: 4px; font-size: 22px; line-height: 1.1; letter-spacing: -.45px; }
    .reportDescription { margin-top: 5px; max-width: 540px; color: var(--muted); font-size: 9px; }
    .reportReference { max-width: 310px; margin-top: 11px; padding-top: 8px; border-top: 1px solid #e0e6e4; }
    .reportReferenceHead { display: flex; align-items: baseline; justify-content: space-between; gap: 10px; }
    .reportReferenceLabel { color: #51716a; font-size: 6.7px; font-weight: 900; letter-spacing: .75px; text-transform: uppercase; }
    .reportReferenceCode { color: var(--brand); font-family: Consolas, "Courier New", monospace; font-size: 7.5px; font-weight: 800; letter-spacing: .25px; white-space: nowrap; }
    .reportBarcode { display: block; width: 100%; height: 30px; margin-top: 4px; object-fit: fill; object-position: left center; background: #fff; }
    .reportMeta { min-width: 0; border-left: 1px solid var(--line); padding-left: 17px; }
    .reportMetaRow { display: flex; justify-content: space-between; gap: 14px; padding: 3px 0; }
    .reportMetaRow span { color: var(--muted); font-size: 7px; font-weight: 900; letter-spacing: .65px; text-transform: uppercase; }
    .reportMetaRow strong { color: #111816; font-size: 8px; text-align: right; overflow-wrap: anywhere; }
    .reportScope { display: grid; grid-template-columns: repeat(3, 1fr); background: #f5faf8; }
    .reportScope > div { padding: 10px 16px; border-right: 1px solid #dfeae6; }
    .reportScope > div:last-child { border-right: 0; }
    .reportScope span, .metricLabel { display: block; color: #56625e; font-size: 7px; font-weight: 900; letter-spacing: .65px; text-transform: uppercase; }
    .reportScope strong { display: block; margin-top: 3px; font-size: 9px; }
    .metricGrid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 7px; margin-top: 12px; }
    .metricCard { min-height: 70px; padding: 11px 12px; border: 1px solid #e2e6e5; border-radius: 6px; background: #fafafa; break-inside: avoid; page-break-inside: avoid; }
    .metricCard strong { display: block; margin-top: 5px; font-size: 15px; line-height: 1.05; letter-spacing: -.25px; }
    .metricCard small { display: block; margin-top: 6px; color: #545d5a; font-size: 7.5px; line-height: 1.35; }
    .metricCardGood { border-color: #bcebd9; background: #ecfbf5; color: var(--good); }
    .metricCardWarn { border-color: #f3dfa5; background: #fffae9; color: var(--warn); }
    .reportSection { margin-top: 16px; page-break-inside: auto; }
    .sectionHead { display: flex; align-items: flex-start; gap: 9px; margin-bottom: 8px; padding-bottom: 7px; border-bottom: 2px solid var(--brand); break-after: avoid; page-break-after: avoid; }
    .sectionNumber { display: grid; width: 22px; height: 22px; flex: none; place-items: center; border-radius: 5px; background: var(--brand); color: #fff; font-size: 8px; font-weight: 900; }
    .sectionHead h2 { font-size: 12px; line-height: 1.2; }
    .sectionHead p { margin-top: 2px; color: #505a57; font-size: 7.8px; }
    .panelGrid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; align-items: start; }
    .panelGridTwo { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    .reportPanel { overflow: hidden; border: 1px solid #e2e7e5; border-radius: 6px; background: #fff; break-inside: avoid; page-break-inside: avoid; }
    .panelTitle { padding: 8px 10px; border-bottom: 1px solid var(--line-soft); background: #f5f7f6; font-size: 8px; font-weight: 900; }
    .panelBody { padding: 9px 10px; }
    .chartImage { display: block; width: 100%; height: auto; max-height: 205px; object-fit: contain; background: #fff; }
    .emptyState { padding: 14px; color: #7b8581; text-align: center; }
    .typeLine { display: flex; height: 10px; overflow: hidden; border: 1px solid #e2e7e5; border-radius: 999px; background: #f5f7f6; }
    .typeSeg { display: block; height: 100%; }
    .typeLegend { display: grid; gap: 5px; margin-top: 8px; }
    .typeItem { display: grid; grid-template-columns: 10px minmax(0, 1fr) auto auto; gap: 6px; align-items: center; font-size: 7.6px; }
    .typeItem .dot { width: 7px; height: 7px; border-radius: 2px; }
    .typeItem .name { overflow: hidden; font-weight: 700; text-overflow: ellipsis; white-space: nowrap; }
    .typeItem .pct { color: var(--muted); }
    .typeItem .val { font-weight: 900; text-align: right; white-space: nowrap; }
    .tableWrap { overflow: hidden; border: 1px solid #e2e7e5; border-radius: 6px; }
    table { width: 100%; border-collapse: collapse; table-layout: fixed; }
    thead { display: table-header-group; }
    thead th { padding: 6px 7px; border-bottom: 0; background: #f0f3f2; color: #485652; font-size: 6.8px; font-weight: 900; letter-spacing: .45px; text-align: left; text-transform: uppercase; }
    tbody td { overflow-wrap: anywhere; padding: 6px 7px; border-top: 1px solid #e4e9e7; border-bottom: 0; color: #202624; vertical-align: top; font-size: 7.7px; }
    .details thead th, .details tbody td { padding: 6px 7px; font-size: 7.4px; }
    tr { break-inside: avoid; page-break-inside: avoid; }
    .num { font-variant-numeric: tabular-nums; font-weight: 700; text-align: right; }
    .muted { color: var(--muted); }
    .status { display: inline-block; border-radius: 999px; padding: 2px 5px; background: #eaf8f3; color: var(--good); font-size: 6.5px; font-weight: 900; text-transform: uppercase; }
    .reportNote { margin-top: 8px; padding: 9px 11px; border-left: 3px solid #32d29a; background: #f1f8f6; color: #50605c; font-size: 7.7px; break-inside: avoid; page-break-inside: avoid; }
    .reportCertification { margin-top: 18px; padding-top: 12px; border-top: 2px solid var(--brand); break-inside: avoid; page-break-inside: avoid; }
    .certificationGrid { display: grid; grid-template-columns: 112px minmax(0, 1fr) 190px; gap: 14px; align-items: stretch; }
    .verificationCard { display: flex; flex-direction: column; align-items: center; justify-content: center; padding: 9px; border: 1px solid var(--line); border-radius: 6px; text-align: center; }
    .verificationCard img { display: block; width: 84px; height: 84px; padding: 3px; border: 1px solid #d7e2de; border-radius: 4px; }
    .verificationCard strong { margin-top: 5px; color: var(--brand); font-size: 6.8px; text-transform: uppercase; }
    .verificationCard code { margin-top: 3px; color: #49605a; font-size: 6px; overflow-wrap: anywhere; }
    .certificationCopy { padding: 11px 12px; border: 1px solid #e4dfc4; border-radius: 6px; background: #fffbed; color: #5f5739; font-size: 7.8px; line-height: 1.55; }
    .certificationCopy strong { display: block; margin-bottom: 4px; color: #574a17; font-size: 8.5px; }
    .signatureCard { display: flex; min-height: 112px; flex-direction: column; padding: 11px 12px; border: 1px solid var(--line); border-radius: 6px; }
    .signatureCard span { color: var(--brand); font-size: 7px; font-weight: 900; letter-spacing: .55px; text-transform: uppercase; }
    .signatureSpace { flex: 1; min-height: 54px; }
    .signatureLine { padding-top: 4px; border-top: 1px solid #8d9693; color: var(--muted); font-size: 7px; text-align: center; }
    .documentFooter { display: flex; justify-content: space-between; gap: 20px; margin-top: 12px; padding-top: 8px; border-top: 1px solid var(--line); color: var(--muted); font-size: 6.8px; }
    /* Attribution that repeats on every sheet. A fixed element is painted once
       per printed page, so page two onward still names who took the export.
       It sits behind the content and is faint enough to read through. */
    .reportWatermark { position: fixed; top: 0; right: 0; bottom: 0; left: 0; z-index: 0; display: flex; align-items: center; justify-content: center; pointer-events: none; }
    .reportWatermark div { transform: rotate(-31deg); color: rgba(7, 60, 53, .075); font-size: 34px; font-weight: 900; letter-spacing: 1.5px; line-height: 1.35; text-align: center; text-transform: uppercase; }
    .reportWatermark div span { display: block; font-size: 15px; font-weight: 700; letter-spacing: 2.5px; }
    .reportWatermark div code { display: block; font-family: Consolas, "Courier New", monospace; font-size: 13px; font-weight: 700; letter-spacing: 1px; text-transform: none; }
    .reportDocument { position: relative; z-index: 1; }
    /* Inline, inheriting size and weight, so it also survives the watermark span rules. */
    .brandName, .reportWatermark div .brandName { display: inline; font-size: inherit; font-weight: inherit; letter-spacing: inherit; text-transform: none; }
    @media screen {
      body { background: #eef2f0; }
      .reportPage { max-width: ${orientation === "landscape" ? "1123px" : "794px"}; margin: 18px auto; background: #fff; box-shadow: 0 24px 70px rgba(7, 60, 53, .14); }
    }
    @page { size: A4 ${orientation}; margin: 9mm 10mm 11mm; }
    @media print {
      .reportPage { padding: 0; }
      .reportCover, .reportPanel, .tableWrap, .metricCard, .verificationCard, .certificationCopy, .signatureCard { border-radius: 0; }
    }
  `;
}

/**
 * A per page watermark naming the person who printed, when, and the sealed
 * reference. Put it inside `.reportPage`, before the `.reportDocument` main, so
 * every sheet of a financial export carries its own attribution instead of
 * relying on the certification block on the last page.
 */
export function buildAdminReportWatermark(options: {
  printedBy: string;
  role?: string;
  reportRef: string;
  printedAt: string;
  classification?: string;
}) {
  const who = options.role ? `${options.printedBy} · ${options.role}` : options.printedBy;
  return `
    <div class="reportWatermark" aria-hidden="true">
      <div>
        ${escapeWithBrand(options.classification || "NoLSAF confidential")}
        <span>Printed by ${escapeWithBrand(who)} · ${escapeHtml(options.printedAt)}</span>
        <code>${escapeHtml(options.reportRef)}</code>
      </div>
    </div>`;
}

export function buildAdminReportHeader(options: ReportHeaderOptions) {
  const preparedBy = options.preparedBy || "NoLSAF Administration";
  const classification = options.classification || "Management use";
  return `
    <header class="reportCover">
      <div class="reportCoverTop">
        <div class="reportBrand">
          <img class="reportLogo" src="${escapeAttr(options.logoUrl)}" alt="NoLSAF" />
          <div class="reportBrandCopy">
            <p class="reportEyebrow">${escapeWithBrand(options.eyebrow)}</p>
            <h1>${escapeHtml(options.title)}</h1>
            <p class="reportDescription">${escapeHtml(options.description)}</p>
            <div class="reportReference">
              <div class="reportReferenceHead"><span class="reportReferenceLabel">Report reference</span><span class="reportReferenceCode">${escapeHtml(options.reportRef)}</span></div>
              ${options.barcodeDataUrl ? `<img class="reportBarcode" src="${escapeAttr(options.barcodeDataUrl)}" alt="Report reference barcode" />` : ""}
            </div>
          </div>
        </div>
        <div class="reportMeta">
          <div class="reportMetaRow"><span>${escapeHtml(options.periodLabel || "Report period")}</span><strong>${escapeHtml(options.from)} to ${escapeHtml(options.to)}</strong></div>
          <div class="reportMetaRow"><span>Generated</span><strong>${escapeHtml(options.generatedAt)}</strong></div>
          <div class="reportMetaRow"><span>Prepared by</span><strong>${escapeHtml(preparedBy)}</strong></div>
          <div class="reportMetaRow"><span>Report ID</span><strong>${escapeHtml(options.reportId)}</strong></div>
          <div class="reportMetaRow"><span>Classification</span><strong>${escapeHtml(classification)}</strong></div>
        </div>
      </div>
      <div class="reportScope">
        ${(options.scope ?? [
          { label: "Entity", value: "NoLS Africa Co Ltd" },
          { label: "Coverage", value: "All selected NoLSAF records" },
          { label: "Control basis", value: "Recorded platform transactions and activity" },
        ]).map((cell) => `<div><span>${escapeHtml(cell.label)}</span><strong>${escapeWithBrand(cell.value)}</strong></div>`).join("")}
      </div>
    </header>`;
}

export function buildAdminReportFooter(options: ReportFooterOptions) {
  return `
    <section class="reportCertification">
      <div class="sectionHead"><span class="sectionNumber">✓</span><div><h2>Verification and authorization</h2><p>Document authenticity, intended use, and management approval.</p></div></div>
      <div class="certificationGrid">
        ${options.qrDataUrl ? `<div class="verificationCard"><img src="${escapeAttr(options.qrDataUrl)}" alt="Scan to verify this report" /><strong>Scan to verify</strong><code>${escapeHtml(options.reportRef)}</code></div>` : `<div class="verificationCard"><strong>Reference</strong><code>${escapeHtml(options.reportRef)}</code></div>`}
        <div class="certificationCopy"><strong>Authenticity and confidentiality</strong>${escapeHtml(options.purpose)} The verification reference identifies the sealed report figures. This document is confidential and intended only for ${escapeHtml(options.audience || "authorized NoLSAF management, finance, operations, audit, and compliance use")}.</div>
        <div class="signatureCard"><span>${escapeHtml(options.signatureLabel || "Authorized approval")}</span><div class="signatureSpace"></div><div class="signatureLine">Name, signature, and date</div></div>
      </div>
      <div class="documentFooter"><span>NoLSAF management reporting</span><span>${escapeHtml(options.reportRef)}</span></div>
    </section>`;
}

/** Loader copy can be changed for non-management documents, e.g. a guest data copy that is not sealed. */
export function openAdminReportPrintWindow(loader?: { eyebrow?: string; heading?: string; hideSteps?: boolean }) {
  const printWindow = window.open("", "_blank");
  if (!printWindow) return null;
  printWindow.document.open();
  printWindow.document.write(`<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>Preparing NoLSAF report</title>
  <style>
    :root { color-scheme: light; --brand:#073c35; --accent:#08a77a; --line:#dce7e3; --muted:#65736f; }
    * { box-sizing:border-box; }
    body { margin:0; display:grid; min-height:100vh; place-items:center; padding:24px; background:radial-gradient(circle at 50% 35%,#fff 0,#f4f8f6 52%,#eaf1ee 100%); color:var(--brand); font-family:Inter,"Segoe UI",Arial,sans-serif; }
    .loader { width:min(410px,100%); padding:27px 28px 25px; border:1px solid rgba(7,60,53,.12); border-radius:18px; background:rgba(255,255,255,.94); box-shadow:0 24px 70px rgba(7,60,53,.13); }
    .brand { display:flex; align-items:center; gap:11px; }
    .mark { display:grid; width:38px; height:38px; place-items:center; border-radius:11px; background:var(--brand); color:#fff; font-size:16px; font-weight:900; letter-spacing:-1px; box-shadow:0 8px 20px rgba(7,60,53,.2); }
    .eyebrow { color:#22816b; font-size:11px; font-weight:800; letter-spacing:.02em; }
    h1 { margin:4px 0 0; color:#10211d; font-size:17px; line-height:1.2; }
    .status { min-height:20px; margin:23px 0 9px; color:#344b45; font-size:13px; font-weight:650; }
    .track { overflow:hidden; height:6px; border-radius:999px; background:#e6eeeb; }
    .bar { width:18%; height:100%; border-radius:inherit; background:linear-gradient(90deg,var(--brand),#13bd89); box-shadow:0 0 14px rgba(19,189,137,.38); transition:width .45s cubic-bezier(.2,.8,.2,1); }
    .steps { display:flex; justify-content:space-between; gap:8px; margin-top:13px; color:#84918d; font-size:9px; font-weight:700; letter-spacing:.04em; text-transform:uppercase; }
    .steps span[data-state="active"] { color:var(--brand); }
    .steps span[data-state="done"] { color:var(--accent); }
    .hint { margin:19px 0 0; padding-top:15px; border-top:1px solid var(--line); color:var(--muted); font-size:11px; line-height:1.45; }
    .pulse { display:inline-block; width:6px; height:6px; margin-right:7px; border-radius:50%; background:var(--accent); box-shadow:0 0 0 0 rgba(8,167,122,.4); animation:pulse 1.4s infinite; vertical-align:1px; }
    @keyframes pulse { 70% { box-shadow:0 0 0 7px rgba(8,167,122,0); } 100% { box-shadow:0 0 0 0 rgba(8,167,122,0); } }
    @media (prefers-reduced-motion:reduce) { .bar { transition:none; } .pulse { animation:none; } }
  </style>
</head>
<body>
  <main class="loader" aria-busy="true" aria-labelledby="report-loader-title">
    <div class="brand"><div class="mark" aria-hidden="true">N</div><div><div class="eyebrow">${escapeHtml(loader?.eyebrow ?? "NoLSAF verified report")}</div><h1 id="report-loader-title">${escapeHtml(loader?.heading ?? "Building your report preview")}</h1></div></div>
    <div class="status" data-report-loader-status aria-live="polite"><span class="pulse" aria-hidden="true"></span>Preparing report data…</div>
    <div class="track" role="progressbar" aria-label="Report preparation progress" aria-valuemin="0" aria-valuemax="100" aria-valuenow="18"><div class="bar" data-report-loader-bar></div></div>
    <div class="steps" data-report-loader-steps${loader?.hideSteps ? " hidden" : ""}><span data-state="active">Prepare</span><span>Seal</span><span>Verify</span><span>Preview</span></div>
    <p class="hint">Keep this window open. The print dialog will appear automatically when the verified preview is ready.</p>
  </main>
</body>
</html>`);
  printWindow.document.close();
  return printWindow;
}

export type AdminReportLoadingStage = "prepare" | "seal" | "verify" | "preview";

const REPORT_LOADING_STAGES: Record<AdminReportLoadingStage, { message: string; progress: number; step: number }> = {
  prepare: { message: "Preparing report data…", progress: 18, step: 0 },
  seal: { message: "Sealing the report figures…", progress: 46, step: 1 },
  verify: { message: "Creating secure verification…", progress: 72, step: 2 },
  preview: { message: "Composing the print-ready preview…", progress: 92, step: 3 },
};

export function updateAdminReportPrintWindowStatus(printWindow: Window, stage: AdminReportLoadingStage) {
  if (printWindow.closed) return;
  const config = REPORT_LOADING_STAGES[stage];
  const status = printWindow.document.querySelector<HTMLElement>("[data-report-loader-status]");
  const bar = printWindow.document.querySelector<HTMLElement>("[data-report-loader-bar]");
  const track = bar?.parentElement;
  const steps = Array.from(printWindow.document.querySelectorAll<HTMLElement>("[data-report-loader-steps] span"));
  if (status) status.innerHTML = `<span class="pulse" aria-hidden="true"></span>${escapeHtml(config.message)}`;
  if (bar) bar.style.width = `${config.progress}%`;
  track?.setAttribute("aria-valuenow", String(config.progress));
  steps.forEach((step, index) => step.setAttribute("data-state", index < config.step ? "done" : index === config.step ? "active" : "pending"));
}

export async function printPreparedAdminReportWindow(printWindow: Window) {
  const images = Array.from(printWindow.document.images);
  await Promise.all(images.map((image) => {
    if (image.complete) return Promise.resolve();
    return new Promise<void>((resolve) => {
      image.addEventListener("load", () => resolve(), { once: true });
      image.addEventListener("error", () => resolve(), { once: true });
    });
  }));
  await new Promise<void>((resolve) => printWindow.requestAnimationFrame(() => printWindow.requestAnimationFrame(() => resolve())));
  printWindow.focus();
  printWindow.print();
}

export async function renderAndPrintAdminReport(printWindow: Window, html: string) {
  printWindow.document.open();
  printWindow.document.write(html);
  printWindow.document.close();
  await printPreparedAdminReportWindow(printWindow);
}
