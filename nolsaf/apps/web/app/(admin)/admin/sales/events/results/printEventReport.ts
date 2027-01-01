import { openAdminReportPrintWindow, renderAndPrintAdminReport, updateAdminReportPrintWindowStatus } from "@/lib/adminReportPrint";
import { eventReportHtml, type EventReport, type PrintDetails } from "@/lib/eventReport";

const REFUSED = "The report could not be sealed, so it was not printed. Try again.";

export const printEventReport = (report: EventReport) => sealAndPrint(report.sealTicket, `EVT-${(report.event.endsOn ?? "").replaceAll("-", "")}`, (details) => eventReportHtml(report, details));

/** Seals the server's own figures, which also records the print, then prints. Returns what went wrong, or null. */
export async function sealAndPrint(ticket: string, name: string, html: (details: PrintDetails) => string): Promise<string | null> {
  const page = openAdminReportPrintWindow();
  if (!page) return "Allow pop-ups for this site to print the report.";
  try {
    updateAdminReportPrintWindowStatus(page, "seal");
    const response = await fetch("/api/reports/seal", {
      method: "POST", credentials: "include", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ticket, ref: `${name}-${Date.now().toString(36).toUpperCase()}` }),
    });
    const seal = await response.json().catch(() => null);
    if (!response.ok || !seal?.token) throw new Error(seal?.error || REFUSED);
    updateAdminReportPrintWindowStatus(page, "verify");
    const [QR, Bars] = await Promise.all([import("qrcode") as Promise<any>, import("jsbarcode") as Promise<any>]);
    const qr: string = await (QR.toDataURL ?? QR.default.toDataURL)(`${window.location.origin}/verify?t=${encodeURIComponent(seal.token)}`, { margin: 1, width: 200, errorCorrectionLevel: "M" });
    const canvas = document.createElement("canvas");
    (Bars.default ?? Bars)(canvas, seal.ref, { format: "CODE128", width: 1.5, height: 36, displayValue: false, margin: 0 });
    updateAdminReportPrintWindowStatus(page, "preview");
    await renderAndPrintAdminReport(page, html({
      ref: seal.ref, logoUrl: `${window.location.origin}/assets/NoLS2025-04.png`, qr, barcode: canvas.toDataURL("image/png"), printedBy: seal.generatedBy, role: "Administrator",
      printedAt: `${new Date(seal.generatedAt).toLocaleString("en-GB", { timeZone: "Africa/Dar_es_Salaam", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })} EAT`,
    }));
    return null;
  } catch (cause) {
    page.close();
    return cause instanceof Error && cause.message ? cause.message : REFUSED;
  }
}
