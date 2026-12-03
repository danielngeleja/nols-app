// Print-ready tour itinerary: the full package (facts, every day with its
// times, what is and is not covered, practical notes) on the shared NoLSAF
// report template, so a traveller can save it as a PDF and review it offline.
//
// It opens a print window; the browser's "Save as PDF" produces the file, the
// same way the other NoLSAF documents are made.

import { buildPdfDocument } from "@/lib/pdfReportTemplate";

export type TourPdfEvent = { startTime: string; endTime: string; activity: string; difficulty: string };
export type TourPdfDay = { n: number; title: string; description: string; events: TourPdfEvent[] };

export type TourPdfData = {
  name: string;
  operatorName: string;
  category: string;
  destination: string;
  duration: string;
  group: string;
  travel: string;
  stay: string;
  meals: string;
  difficulty: string;
  meetingPoint: string;
  priceText: string | null;
  discount: string | null;
  description: string;
  notes: string;
  included: string[];
  excluded: string[];
  tripDays: number;
  days: TourPdfDay[];
  pageUrl: string;
};

const e = (value: unknown) =>
  String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

function minutes(value: string): number | null {
  const m = String(value || "").match(/^(\d{1,2})[:.](\d{2})/);
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  return h < 24 && min < 60 ? h * 60 + min : null;
}

function lengthText(start: string, end: string): string {
  const a = minutes(start);
  const b = minutes(end);
  if (a == null || b == null || b <= a) return "";
  const total = b - a;
  const h = Math.floor(total / 60);
  const m = total % 60;
  if (!h) return `${m} min`;
  return m ? `${h} h ${m} min` : `${h} h`;
}

/** Extra rules for the day blocks, scoped to this document. */
const TOUR_CSS = `
  .tour-pdf .tour-overview { margin-top: 14px; padding: 12px 14px; border: 1px solid #e2e6e5; border-radius: 6px; background: #fafcfb; color: #3b4542; font-size: 9.6px; line-height: 1.65; white-space: pre-wrap; }
  .tour-pdf .tour-overview b { display: block; margin-bottom: 3px; color: #073c35; font-size: 9px; }
  .tour-pdf .tour-day { margin-top: 10px; overflow: hidden; border: 1px solid #e1e7e5; border-radius: 6px; break-inside: avoid; page-break-inside: avoid; }
  .tour-pdf .tour-day-head { display: flex; align-items: center; gap: 11px; padding: 10px 12px; background: #f4f8f7; }
  .tour-pdf .tour-day-num { display: grid; width: 34px; height: 34px; flex: none; place-items: center; border-radius: 999px; background: #02665e; color: #fff; text-align: center; line-height: 1; }
  .tour-pdf .tour-day-num small { display: block; font-size: 6.5px; font-weight: 700; opacity: .8; }
  .tour-pdf .tour-day-num strong { display: block; margin-top: 1px; font-size: 13px; }
  .tour-pdf .tour-day-head h3 { margin: 0; font-size: 11.5px; line-height: 1.25; }
  .tour-pdf .tour-day-head p { margin-top: 2px; color: #5b6763; font-size: 8.3px; }
  .tour-pdf .tour-day-desc { padding: 9px 12px 2px; color: #3b4542; font-size: 9.2px; line-height: 1.6; white-space: pre-wrap; }
  .tour-pdf .tour-day .pdf-table { margin-top: 6px; }
  .tour-pdf .tour-day .pdf-table th:first-child, .tour-pdf .tour-day .pdf-table td:first-child { padding-left: 12px; }
  .tour-pdf .tour-time { font-weight: 800; color: #073c35; white-space: nowrap; }
  .tour-pdf .tour-gap { margin-top: 10px; padding: 10px 12px; border: 1px dashed #cfd8d5; border-radius: 6px; color: #66726e; font-size: 9px; break-inside: avoid; }
  .tour-pdf .tour-list { list-style: none; margin: 0; padding: 6px 11px 9px; }
  .tour-pdf .tour-list li { display: flex; gap: 7px; padding: 3.5px 0; font-size: 9.4px; color: #2a3330; }
  .tour-pdf .tour-yes { color: #02665e; font-weight: 900; }
  .tour-pdf .tour-no { color: #c2414b; font-weight: 900; }

  .tour-pdf .tour-close { margin-top: 22px; overflow: hidden; border: 1px solid #cfe0db; border-radius: 8px; break-inside: avoid; page-break-inside: avoid; }
  .tour-pdf .tour-close-main { display: grid; grid-template-columns: minmax(0, 1fr) 132px; gap: 18px; align-items: center; padding: 16px 18px; background: #f3f9f7; }
  .tour-pdf .tour-close-kicker { color: #00785a; font-size: 7.6px; font-weight: 800; letter-spacing: 1.3px; text-transform: uppercase; }
  .tour-pdf .tour-close h2 { margin-top: 3px; color: #0f1a17; font-size: 15px; line-height: 1.2; letter-spacing: -.2px; }
  .tour-pdf .tour-steps { list-style: none; margin: 11px 0 0; padding: 0; display: grid; gap: 6px; }
  .tour-pdf .tour-steps li { display: flex; align-items: center; gap: 8px; color: #2d3835; font-size: 9.3px; }
  .tour-pdf .tour-steps b { display: grid; width: 16px; height: 16px; flex: none; place-items: center; border-radius: 999px; background: #02665e; color: #fff; font-size: 8px; }
  .tour-pdf .tour-link { margin-top: 10px; overflow-wrap: anywhere; color: #02665e; font-family: Consolas, "Courier New", monospace; font-size: 7.6px; }
  .tour-pdf .tour-qr { display: flex; flex-direction: column; align-items: center; padding: 10px 8px; border: 1px solid #d5e4df; border-radius: 6px; background: #fff; text-align: center; }
  .tour-pdf .tour-qr img { display: block; width: 92px; height: 92px; }
  .tour-pdf .tour-qr strong { margin-top: 6px; color: #073c35; font-size: 8.6px; }
  .tour-pdf .tour-qr span { margin-top: 1px; color: #6b7774; font-size: 7.2px; }
  .tour-pdf .tour-close-note { padding: 9px 18px; border-top: 1px solid #dbe7e3; background: #fff; color: #5d6965; font-size: 8px; line-height: 1.55; }
  .tour-pdf .tour-signoff { display: flex; align-items: center; justify-content: space-between; gap: 14px; margin-top: 12px; padding-top: 10px; border-top: 2px solid #073c35; color: #56615d; font-size: 7.8px; }
  .tour-pdf .tour-signoff-brand { display: flex; align-items: center; gap: 8px; }
  .tour-pdf .tour-signoff-brand i { display: grid; width: 20px; height: 20px; place-items: center; border-radius: 4px; background: #073c35; color: #fff; font-size: 9px; font-style: normal; font-weight: 900; }
  .tour-pdf .tour-signoff-brand strong { color: #0f1a17; font-size: 9px; }
`;

/**
 * A footer on every printed page: tour name, brand, and page numbers.
 * Uses CSS page margin boxes (Chrome and Edge); other browsers just skip it.
 */
function runningFooterCss(name: string): string {
  const safe = name.replace(/[\\"]/g, "").replace(/[\r\n]+/g, " ").slice(0, 70);
  const box = `font-family: "Trebuchet MS", Arial, sans-serif; font-size: 7.5pt; color: #6b7774;`;
  return `
    @page {
      margin: 8mm 10mm 14mm 10mm;
      @bottom-left { content: "${safe} · Tour itinerary"; ${box} }
      @bottom-center { content: "NoLSAF"; ${box} color: #073c35; font-weight: 700; }
      @bottom-right { content: "Page " counter(page) " of " counter(pages); ${box} }
    }
  `;
}

/**
 * Opens the itinerary in a print window. Call it straight from a click so the
 * window is not blocked. Returns false when the browser blocked the window.
 */
export async function printTourItinerary(data: TourPdfData): Promise<boolean> {
  const w = window.open("", "_blank");
  if (!w) return false;
  w.document.write(`<!doctype html><title>Preparing itinerary</title><p style="font-family:Arial,sans-serif;padding:24px;color:#4b5563">Preparing your itinerary…</p>`);

  let qrUrl = "";
  if (data.pageUrl) {
    try {
      const QR: any = await import("qrcode");
      const toDataURL: any = QR?.toDataURL ?? QR?.default?.toDataURL;
      if (typeof toDataURL === "function") qrUrl = await toDataURL(data.pageUrl, { margin: 1, width: 200, errorCorrectionLevel: "M" });
    } catch {
      qrUrl = "";
    }
  }

  const generated = `${new Date().toLocaleString("en-GB", {
    timeZone: "Africa/Dar_es_Salaam",
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  })} EAT`;

  const planned = data.days.length;
  const activities = data.days.reduce((sum, d) => sum + d.events.length, 0);
  const byDay = new Map(data.days.map((d) => [d.n, d]));
  const tripDays = Math.max(data.tripDays, planned, ...data.days.map((d) => d.n), 0);
  const subtitle = [data.operatorName ? `By ${data.operatorName}` : "", data.category, data.destination].filter(Boolean).join(" · ");

  const metaRows = [
    ["Duration", data.duration],
    ["Group size", data.group],
    ["Travel", data.travel],
    [data.stay ? "Stay" : "Meals", data.stay || data.meals],
    ["Difficulty", data.difficulty],
    ["Generated", generated],
  ]
    .filter(([, v]) => v)
    .map(([k, v]) => `<div><span>${e(k)}</span><strong>${e(v)}</strong></div>`)
    .join("");

  // Every day of the trip, in order; runs of unplanned days fold into one note.
  const dayBlocks: string[] = [];
  for (let n = 1; n <= tripDays; n++) {
    const day = byDay.get(n);
    if (!day) {
      let to = n;
      while (to + 1 <= tripDays && !byDay.has(to + 1)) to++;
      const label = to === n ? `Day ${n}` : to === n + 1 ? `Days ${n} and ${to}` : `Days ${n} to ${to}`;
      dayBlocks.push(`<div class="tour-gap"><strong>${e(label)}:</strong> the operator shares the plan for ${to === n ? "this day" : "these days"} when you book.</div>`);
      n = to;
      continue;
    }
    const events = [...day.events].sort((a, b) => (minutes(a.startTime) ?? 9999) - (minutes(b.startTime) ?? 9999));
    const starts = events.map((ev) => ev.startTime).filter(Boolean);
    const ends = events.map((ev) => ev.endTime).filter(Boolean);
    const span = starts.length ? `${starts[0]}${ends.length ? ` to ${ends[ends.length - 1]}` : ""}` : "";
    const rows = events
      .map(
        (ev) =>
          `<tr><td class="tour-time">${e(ev.startTime || "Any time")}${ev.endTime ? ` <span class="muted">to ${e(ev.endTime)}</span>` : ""}</td><td><strong>${e(ev.activity)}</strong></td><td class="muted">${e(lengthText(ev.startTime, ev.endTime))}</td><td class="muted">${e(ev.difficulty)}</td></tr>`,
      )
      .join("");
    dayBlocks.push(`
      <div class="tour-day">
        <div class="tour-day-head">
          <div class="tour-day-num"><div><small>Day</small><strong>${String(n).padStart(2, "0")}</strong></div></div>
          <div><h3>${e(day.title || `Day ${n}`)}</h3><p>${e([span, events.length ? `${events.length} activit${events.length === 1 ? "y" : "ies"}` : ""].filter(Boolean).join(" · ") || "Plan for the day")}</p></div>
        </div>
        ${day.description ? `<p class="tour-day-desc">${e(day.description)}</p>` : ""}
        ${rows ? `<table class="pdf-table"><colgroup><col style="width:22%" /><col style="width:48%" /><col style="width:14%" /><col style="width:16%" /></colgroup><thead><tr><th>Time</th><th>Activity</th><th>Length</th><th>Level</th></tr></thead><tbody>${rows}</tbody></table>` : ""}
      </div>`);
  }

  const listPanel = (title: string, items: string[], yes: boolean) =>
    `<div class="pdf-panel"><h3>${e(title)} · ${items.length}</h3>${
      items.length
        ? `<ul class="tour-list">${items.map((i) => `<li><span class="${yes ? "tour-yes" : "tour-no"}">${yes ? "&#10003;" : "&#10005;"}</span><span>${e(i)}</span></li>`).join("")}</ul>`
        : `<p class="pdf-empty">Not listed by the operator.</p>`
    }</div>`;

  const practical = [
    ["Meeting point", data.meetingPoint],
    ["Stay", data.stay],
    ["Meals", data.meals],
    ["Travel", data.travel],
    ["Saving", data.discount || ""],
    ["Operator note", data.notes && data.notes.trim() !== data.description.trim() ? data.notes : ""],
  ].filter(([, v]) => v);

  let section = 0;
  const num = () => String(++section).padStart(2, "0");

  const body = `
    <style>${TOUR_CSS}${runningFooterCss(data.name || "Tour")}</style>
    <header class="pdf-cover">
      <div class="pdf-cover-top">
        <div class="pdf-mark">
          <span class="pdf-logo">N</span>
          <div class="pdf-mark-copy">
            <p class="pdf-kicker">Tour itinerary</p>
            <h1>${e(data.name || "Tour")}</h1>
            ${subtitle ? `<p class="pdf-property">${e(subtitle)}</p>` : ""}
          </div>
        </div>
        <div class="pdf-report-meta">${metaRows}</div>
      </div>
      <div class="pdf-scope">
        <div><span>Price per person</span><strong>${e(data.priceText || "On request")}</strong></div>
        <div><span>Meeting point</span><strong>${e(data.meetingPoint || "Confirmed at booking")}</strong></div>
        <div><span>Listed on</span><strong>NoLSAF</strong></div>
      </div>
    </header>

    <div class="pdf-summary">
      <div class="pdf-metric pdf-metric-green"><p>Price per person</p><strong>${e(data.priceText || "On request")}</strong><small>${e(data.discount || "Before any group or early-booking saving")}</small></div>
      <div class="pdf-metric"><p>Trip length</p><strong>${e(data.duration || (tripDays ? `${tripDays} days` : "Flexible"))}</strong><small>${e(data.group || "Group size on request")}</small></div>
      <div class="pdf-metric"><p>Days planned</p><strong>${planned} of ${tripDays || planned}</strong><small>${planned < tripDays ? "The rest shared at booking" : "Every day planned"}</small></div>
      <div class="pdf-metric pdf-metric-amber"><p>Activities</p><strong>${activities}</strong><small>Scheduled across the trip</small></div>
    </div>

    ${data.description ? `<div class="tour-overview"><b>About this tour</b>${e(data.description)}</div>` : ""}

    <section class="pdf-section">
      <div class="pdf-section-title"><span>${num()}</span><div><h2>Day by day</h2><p>Every day of the trip with its times, as planned by the operator.</p></div></div>
      ${dayBlocks.join("") || `<div class="tour-gap">The operator shares the day-by-day plan when you book.</div>`}
    </section>

    ${
      data.included.length || data.excluded.length
        ? `<section class="pdf-section">
      <div class="pdf-section-title"><span>${num()}</span><div><h2>What the price covers</h2><p>Check what is included before you book, and budget for the rest.</p></div></div>
      <div class="pdf-grid-2">${listPanel("Included", data.included, true)}${listPanel("Not included", data.excluded, false)}</div>
    </section>`
        : ""
    }

    ${
      practical.length
        ? `<section class="pdf-section">
      <div class="pdf-section-title"><span>${num()}</span><div><h2>Good to know</h2><p>Practical details from the operator.</p></div></div>
      <div class="pdf-panel">${practical.map(([k, v]) => `<div class="pdf-list-row"><span>${e(k)}</span><strong>${e(v)}</strong></div>`).join("")}</div>
    </section>`
        : ""
    }

    <div class="tour-close">
      <div class="tour-close-main" ${qrUrl ? "" : 'style="grid-template-columns: minmax(0, 1fr)"'}>
        <div>
          <p class="tour-close-kicker">Ready to book</p>
          <h2>Book ${e(data.name || "this tour")} on NoLSAF</h2>
          <ol class="tour-steps">
            <li><b>1</b>${qrUrl ? "Scan the code or open the link below" : "Open the link below"}</li>
            <li><b>2</b>Choose your travellers and travel date</li>
            <li><b>3</b>Pay by mobile money, card or bank transfer</li>
          </ol>
          ${data.pageUrl ? `<p class="tour-link">${e(data.pageUrl)}</p>` : ""}
        </div>
        ${qrUrl ? `<div class="tour-qr"><img src="${e(qrUrl)}" alt="Scan to view and book this tour" /><strong>Scan to book</strong><span>Opens this tour</span></div>` : ""}
      </div>
      <p class="tour-close-note">Plan and price as listed on NoLSAF on ${e(generated)}${data.operatorName ? ` by ${e(data.operatorName)}` : ""}. The operator confirms final times, availability and the total for your group when you book. Book through NoLSAF so your payment is protected and your trip is tracked.</p>
    </div>

    <div class="tour-signoff">
      <span class="tour-signoff-brand"><i>N</i><span><strong>NoLSAF</strong><br />Tours and stays across Tanzania</span></span>
      <span>www.nolsaf.com</span>
      <span>Generated ${e(generated)}</span>
    </div>
  `;

  const html = buildPdfDocument({ title: `${data.name || "Tour"} itinerary`, rootId: "tour-itinerary-root", rootClass: "tour-pdf", bodyHtml: body });
  w.document.open();
  w.document.write(html);
  w.document.close();
  setTimeout(() => {
    w.focus();
    w.print();
  }, 350);
  return true;
}
