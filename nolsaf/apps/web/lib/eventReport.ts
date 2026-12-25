/** The result of a finished event: what the server sends, its words, and the copy on paper. */
import { eventMoney } from "./eventStays";
import { sourceName, type InsightData } from "./eventGraphs";
import { adminReportPrintStyles, buildAdminReportFooter, buildAdminReportHeader, buildAdminReportWatermark } from "./adminReportPrint";
import { escapeAttr, escapeHtml as e } from "@/utils/html";

export type ReportCity = { region: string; venue: string | null; wanted: number; ready: number; hosted: number; stays: number; fromPage: number };
export type Lesson = { kind: string; region?: string; count: number; of: number };
export type EventReport = {
  event: { key: string; name: string; startsOn: string | null; endsOn: string | null; expected: string | null }; settled: boolean; settlesOn: string;
  insights: InsightData; commission: number; cities: ReportCity[];
  lead: { d60: number; d30: number; d14: number; d7: number; last: number; during: number };
  groups: { requests: number; people: number; answered: number; confirmed: number };
  before: { name: string; visited: number; paid: number; nights: number; value: InsightData["value"] } | null;
  lessons: Lesson[]; sealTicket: string;
};

const n = (value: number) => value.toLocaleString("en-US");
const some = (count: number, one: string, more: string) => `${n(count)} ${count === 1 ? one : more}`;
export const moneyIn = (list: InsightData["value"]) => list.map((m) => eventMoney(m.amount, m.currency)).join(" + ") || "TSh 0";
export const longDay = (day: string) => new Date(`${day}T00:00:00Z`).toLocaleDateString("en-GB", { timeZone: "UTC", day: "numeric", month: "long", year: "numeric" });

/** What happened, and what to do about it next time. */
export function lessonInWords({ kind, region = "", count, of }: Lesson): { saw: string; next: string } | null {
  switch (kind) {
    case "NO_PLACES": return { saw: `${region} had no place to sleep`, next: "Bring owners there before the page opens" };
    case "MORE_PLACES": return { saw: `${region} was almost full: ${n(count)} of ${n(of)} places had guests`, next: "Set a higher goal there and invite owners earlier" };
    case "EMPTY_PLACES": return { saw: `Only ${n(count)} of ${n(of)} places in ${region} had guests`, next: "Bring more guests there before more places" };
    case "FEW_VISITS": return { saw: count ? `Only ${some(count, "person", "people")} opened the event` : "Nobody opened the event", next: "Share it earlier and with more partners" };
    case "NOT_BOOKED": return { saw: `${n(of)} people looked at a stay and ${count ? `only ${n(count)}` : "nobody"} booked`, next: "Check the prices and that event nights are open" };
    case "NOT_PAID": return { saw: `${n(count)} of ${n(of)} people who booked never paid`, next: "Follow up unpaid bookings while rooms are still held" };
    case "GROUPS": return { saw: `${n(count)} of ${some(of, "group", "groups")} got no offer`, next: "Help owners answer groups in the first two days" };
    case "LATE": return { saw: `${n(count)} of ${n(of)} paid stays were booked in the last two weeks`, next: "Keep sharing, and keep rooms open, until the last day" };
    case "EARLY": return { saw: `${n(count)} of ${n(of)} paid stays were booked a month or more before`, next: "Open the next page and its rooms earlier" };
    case "ONE_PARTNER": return { saw: `One partner brought ${n(count)} of ${n(of)} stays that partners brought`, next: "Help more partners to share the next one" };
    default: return null;
  }
}

export const LEAD = [["d60", "60 days or more"], ["d30", "30 to 59 days"], ["d14", "14 to 29 days"], ["d7", "7 to 13 days"], ["last", "Last week"], ["during", "During"]] as const;

/** Up or down against the edition before. Null when there is nothing to compare with. */
export function change(now: number, before: number | undefined): { up: boolean; text: string } | null {
  if (!before || now === before) return before ? { up: true, text: "Same" } : null;
  return { up: now > before, text: `${n(Math.round((Math.abs(now - before) / before) * 100))}%` };
}
/** Two amounts are only compared in one and the same currency. */
export function valueChange(now: InsightData["value"], before?: InsightData["value"]) {
  return now.length === 1 && before?.length === 1 && now[0].currency === before[0].currency ? change(now[0].amount, before[0].amount) : null;
}

export type PrintDetails = { ref: string; logoUrl: string; printedAt: string; printedBy: string; role: string; qr: string | null; barcode: string | null };

export function eventReportHtml(report: EventReport, print: PrintDetails): string {
  const { event, insights: { steps: s, owners: o, nights, paidStays, value, earned, partners, sources, stays }, cities, lead, groups, before } = report;
  const card = (label: string, figure: string, note: string) => `<div class="metricCard"><span class="metricLabel">${e(label).replace("NoLSAF", '<span class="brandName">NoLSAF</span>')}</span><strong>${e(figure)}</strong><small>${e(note)}</small></div>`;
  let part = 0;
  const section = (title: string, note: string, body: string) => `<section class="reportSection"><div class="sectionHead"><span class="sectionNumber">${++part}</span><div><h2>${e(title)}</h2><p>${e(note)}</p></div></div>${body}</section>`;
  const table = (heads: string[], rows: Array<Array<string | number>>, none: string) => (rows.length
    ? `<div class="tableWrap"><table><thead><tr>${heads.map((h, i) => `<th${i ? ' style="text-align:right"' : ""}>${e(h)}</th>`).join("")}</tr></thead><tbody>${rows.map((row) => `<tr>${row.map((cell, i) => `<td${i ? ' class="num"' : ""}>${e(typeof cell === "number" ? n(cell) : cell)}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`
    : `<p class="emptyState">${e(none)}</p>`);
  const split = (rows: InsightData["stays"], say = (label: string) => label) => rows.map((r) => [say(r.label), r.people, r.paid]);
  const lessons = report.lessons.map(lessonInWords).filter((l) => l !== null);
  const versus = (count: number | undefined, word: string) => (before && count !== undefined ? `${n(count)} at ${before.name}` : word);
  return `<!doctype html><html lang="en"><head><meta charset="utf-8" /><title>${e(print.ref)}</title><style>${adminReportPrintStyles("portrait")}</style></head><body><div class="reportPage">
    ${buildAdminReportWatermark({ printedBy: print.printedBy, role: print.role, reportRef: print.ref, printedAt: print.printedAt })}
    <main class="reportDocument">
      ${buildAdminReportHeader({ logoUrl: print.logoUrl, eyebrow: "NoLSAF event result", title: event.name, description: "What the event brought to NoLSAF, from the first visit to the paid stay.", reportId: print.ref, reportRef: print.ref, barcodeDataUrl: print.barcode, from: longDay(event.startsOn!), to: longDay(event.endsOn!), generatedAt: print.printedAt, preparedBy: print.printedBy, periodLabel: "Event days", scope: [{ label: "Entity", value: "NoLS Africa Co Ltd" }, { label: "Coverage", value: "Guests and owners who came through this event" }, { label: "Money", value: report.settled ? "Final" : `May change until ${longDay(report.settlesOn)}` }] })}
      <div class="metricGrid">
        ${card("Paid stays", n(paidStays), versus(before?.paid, "Bookings that stand"))}${card("Nights", n(nights), versus(before?.nights, "In paid stays"))}${card("People", n(s.visited), versus(before?.visited, "Opened the event"))}
        ${card("Paid by guests", moneyIn(value), before ? `${moneyIn(before.value)} at ${before.name}` : "Bookings that stand")}${card("NoLSAF commission", eventMoney(report.commission, "TZS"), "Before partners' earnings")}${card("Earned by partners", moneyIn(earned), "For sharing this event")}
      </div>
      ${section("Guests, step by step", "One person is counted once.", table(["Step", "People"], [["Opened the event", s.visited], ["Viewed a stay", s.viewed], ["Booked", s.booked], ["Paid", s.paid], ["Booked, not paid", s.waiting], ["Cancelled", s.cancelled]], ""))}
      ${section("City by city", "Places near the venue, and paid guests there on event nights.", table(["City", "Goal", "Places ready", "Had guests", "All paid stays", "From this page"], cities.map((c) => [c.region, c.wanted, c.ready, c.hosted, c.stays, c.fromPage]), "No city where NoLSAF books stays."))}
      ${section("When guests booked", "Paid stays, by days before the first day.", table(["Before the event", "Paid stays"], LEAD.map(([key, label]) => [label, lead[key]]), ""))}
      ${section("What brought them", "People, and the paid stays they made.", `<div class="panelGrid panelGridTwo">${[["Link", split(sources, sourceName)], ["Partner", split(partners)], ["Stay", split(stays)]].map(([name, rows]) => table([name as string, "People", "Paid"], rows as Array<Array<string | number>>, `${name as string}: nothing recorded.`)).join("")}</div>`)}
      ${section("Owners and groups", "Owners who came through the event, and people travelling together.", table(["Owners", "Count"], [["Opened the owner page", o.opened], ["Asked for a visit or began listing", o.started], ["Visited or sent for approval", o.checked], ["Joined", o.joined], ["New places near the venues", o.newPlaces]], "") + (groups.requests ? `<p class="reportNote">${e(`${some(groups.requests, "group", "groups")} with ${some(groups.people, "person", "people")}: ${n(groups.answered)} got an offer, ${n(groups.confirmed)} confirmed.`)}</p>` : ""))}
      ${lessons.length ? section("Next time", "Found by the system in the figures above.", table(["What we saw", "What to do"], lessons.map((l) => [l.saw, l.next]), "").replaceAll(' class="num"', "").replaceAll(' style="text-align:right"', "")) : ""}
      ${buildAdminReportFooter({ reportRef: print.ref, qrDataUrl: print.qr ? escapeAttr(print.qr) : null, purpose: "This report shows what one event brought, from NoLSAF records at the time of printing." })}
    </main></div></body></html>`;
}
