import { escapeAttr, escapeHtml } from "@/utils/html";
import { fmt, fmtSignalFigure, fmtValue, monthName, ruleText, type GoalRoute, type MetricDef, type Snapshot, type Unit } from "../../_ui";

/**
 * The monthly performance pack as a self-contained A4 HTML document, for the
 * shared DocumentViewer (print, save as PDF), laid out like the lease
 * (lib/leaseDocument.ts): the same letterhead, centred title block, part
 * dividers, clause headings and bordered fact grids, with one faint diagonal
 * NoLSAF mark per page. One flowing sheet; page numbers come from @page when
 * printed. Rows are blocks, not table rows, so the PDF page break moves a
 * whole row instead of pushing a whole table down.
 * The brand reads "NoLSAF"; no label containing it is uppercased.
 */

export type PackData = { month: string; hash: string; intact: boolean; reason: string; sealedAt: string; sealedBy: string | null; printedAt: string; snapshot: Snapshot; catalogue: MetricDef[] };

export const PACK_PDF_FLOW = {
  margin: [14, 0, 16, 0] as [number, number, number, number],
  avoid: [".row", ".clause", ".title", ".glance", ".seal", ".foot"],
};

/** Height of one PDF page's content in sheet millimetres (A4 minus the PDF margins above). */
const PAGE_MM = 297 - 14 - 16;

const e = escapeHtml;
const BASIS: Record<string, string> = { RECORDED: "Recorded", ESTIMATED: "Estimated", DECLARED: "Declared", MISSING: "Missing" };
const ROUTE: Record<string, string> = { ON_ROUTE: "On route", AT_RISK: "At risk", OFF_ROUTE: "Off route", NO_FORECAST: "No forecast", MET: "Met", MISSED: "Missed", RETIRED: "Retired" };
const eatTime = (iso: string) => `${new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Africa/Dar_es_Salaam" })} EAT`;
const cap = (s: string) => s.charAt(0) + s.slice(1).toLowerCase();

const STYLES = `
  * { box-sizing: border-box; }
  html, body { margin: 0; padding: 0; background: #e5e7eb; font-family: "Trebuchet MS", Arial, sans-serif; color: #1f2937; }
  .sheet { position: relative; overflow: hidden; width: 210mm; min-height: 297mm; margin: 0 auto 24px; padding: 16mm 18mm 20mm; background: #fff; }
  .sheet > * { position: relative; z-index: 1; }

  /* One diagonal mark per page. On screen and in the PDF: one per page height; when printed: fixed, so the browser repeats it on every page. */
  .wm { position: absolute; left: 0; right: 0; height: 0; z-index: 0; pointer-events: none; display: flex; justify-content: center; }
  .wm-print { display: none; }
  .mark { transform: translateY(-50%) rotate(-30deg); text-align: center; white-space: nowrap; color: rgba(2, 102, 94, 0.07); }
  .mark b { display: block; font-size: 112px; font-weight: 800; letter-spacing: 0.04em; line-height: 1; }
  .mark span { display: block; margin-top: 6px; font-size: 15px; font-weight: 700; letter-spacing: 0.3em; }

  .letterhead { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding-bottom: 10px; border-bottom: 2px solid #02665e; }
  .brand { display: flex; align-items: center; gap: 9px; }
  .brand img { width: 34px; height: 34px; object-fit: contain; }
  .brand strong { display: block; font-size: 16px; color: #02665e; }
  .brand span { display: block; font-size: 9.5px; color: #64748b; }
  .ref { text-align: right; font-size: 9.5px; line-height: 1.5; color: #475569; }
  .ref b { color: #0f172a; font-family: Consolas, "Courier New", monospace; font-weight: 700; }
  .seal-tag { display: inline-block; margin-bottom: 3px; padding: 1px 7px; border-radius: 3px; font-size: 9px; font-weight: 700; letter-spacing: 0.08em; }
  .seal-tag.ok { background: #ecfdf5; color: #065f46; }
  .seal-tag.bad { background: #fff1f2; color: #9f1239; }

  .title { text-align: center; margin: 16px 0 14px; }
  .title .state { font-size: 10.5px; font-weight: 700; letter-spacing: 0.24em; color: #475569; }
  .title h1 { margin: 6px 0 2px; font-size: 19px; letter-spacing: 0.06em; color: #0f172a; }
  .title .sub { font-size: 11.5px; color: #02665e; font-weight: 700; }
  .title .meta { margin-top: 4px; font-size: 9.5px; color: #64748b; }

  .glance { display: grid; grid-template-columns: repeat(4, 1fr); border: 1px solid #e2e8f0; border-radius: 6px; overflow: hidden; }
  .glance div { padding: 8px 10px; border-left: 1px solid #e2e8f0; }
  .glance div:first-child { border-left: 0; }
  .glance span { display: block; font-size: 9px; color: #64748b; }
  .glance b { display: block; margin-top: 3px; font-size: 14px; color: #0f172a; font-variant-numeric: tabular-nums; }
  .glance b.neg { color: #be123c; }
  .glance em { display: block; margin-top: 2px; font-style: normal; font-size: 8.5px; color: #94a3b8; }

  p { margin: 0 0 6px; font-size: 10.6px; line-height: 1.6; }
  .muted { color: #64748b; }
  .part { margin: 18px 0 8px; text-align: center; font-size: 10.5px; font-weight: 800; letter-spacing: 0.2em; color: #0f172a; }
  .part::before, .part::after { content: ""; display: inline-block; width: 22mm; height: 1px; margin: 0 8px; vertical-align: middle; background: #cbd5e1; }
  .clause { margin: 14px 0 6px; font-size: 11.5px; font-weight: 700; color: #02665e; }

  /* Rows are blocks, not table rows, so a page break moves one row cleanly. */
  .grid { border: 1px solid #e2e8f0; border-bottom: 0; font-size: 10.4px; }
  .row { display: grid; border-bottom: 1px solid #e2e8f0; }
  .row > div { padding: 5px 8px; line-height: 1.45; min-width: 0; }
  .row > div + div { border-left: 1px solid #e2e8f0; }
  .row.head > div { background: #f1f5f4; color: #334155; font-weight: 700; font-size: 9.5px; }
  .row .n { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
  .row small { display: block; margin-top: 1px; font-size: 9px; color: #64748b; }
  .row.child > div:first-child { padding-left: 18px; color: #334155; }
  .row.top > div:first-child { font-weight: 700; color: #0f172a; }
  .g-goals { grid-template-columns: 1fr 22mm 22mm 24mm 17mm 16mm 26mm; }
  .g-goals-noroute { grid-template-columns: 1fr 24mm 24mm 26mm 18mm 18mm; }
  .g-fig { grid-template-columns: 1fr 24mm 44mm; }
  .g-two { grid-template-columns: 24mm 1fr; }
  .g-rest { grid-template-columns: 1fr 30mm 30mm 30mm; }

  .tag { display: inline-block; padding: 1px 6px; border-radius: 3px; font-size: 8.5px; font-weight: 700; white-space: nowrap; }
  .t-ok { background: #ecfdf5; color: #065f46; }
  .t-warn { background: #fef3c7; color: #92400e; }
  .t-bad { background: #fff1f2; color: #9f1239; }
  .t-mute { background: #f1f5f9; color: #475569; }
  .t-crit { background: #9f1239; color: #fff; }
  .rec { display: block; margin-top: 3px; font-size: 9.5px; color: #065f46; }
  ul.trust { margin: 0; padding-left: 16px; font-size: 10.4px; line-height: 1.6; }

  .seal { margin-top: 14px; padding: 8px 10px; border-left: 3px solid #02665e; background: #f8fafc; font-size: 9.5px; line-height: 1.55; color: #475569; }
  .seal b { font-family: Consolas, "Courier New", monospace; color: #0f172a; word-break: break-all; }
  .foot { margin-top: 14px; padding-top: 6px; border-top: 1px solid #e2e8f0; display: flex; justify-content: space-between; gap: 8px; font-size: 8.5px; color: #94a3b8; }

  @page { size: A4 portrait; margin: 14mm 0 16mm; @bottom-center { content: "Page " counter(page) " of " counter(pages); font: 8.5px "Trebuchet MS", Arial, sans-serif; color: #94a3b8; } }
  @media print {
    html, body { background: #fff; }
    .sheet { width: auto; min-height: 0; margin: 0; padding: 0 18mm; overflow: visible; }
    .wm-page { display: none; }
    .wm-print { display: flex; position: fixed; top: 50%; }
    .row, .clause, .glance, .seal { break-inside: avoid; }
    .clause { break-after: avoid; }
    .glance, .row.head > div, .tag, .seal { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  }
`;

function mark(month: string) {
  return `<div class="mark"><b>NoLSAF</b><span>${e(`PERFORMANCE PACK  ·  ${monthName(month).toUpperCase()}`)}</span></div>`;
}

function routeTag(r: GoalRoute | undefined, unit: Unit) {
  if (!r) return "";
  const tone = r.status === "ON_ROUTE" || r.status === "MET" ? "t-ok" : r.status === "AT_RISK" ? "t-warn" : r.status === "OFF_ROUTE" || r.status === "MISSED" ? "t-bad" : "t-mute";
  const range = r.atDeadline ? `<small>${e(fmt(r.atDeadline.low, unit))} to ${e(fmt(r.atDeadline.high, unit))}</small>` : "";
  return `<span class="tag ${tone}">${e(ROUTE[r.status] ?? r.status)}</span>${range}`;
}

const SEV_TONE: Record<string, string> = { CRITICAL: "t-crit", HIGH: "t-bad", MEDIUM: "t-warn", LOW: "t-mute" };
const BASIS_TONE: Record<string, string> = { RECORDED: "t-ok", ESTIMATED: "t-warn", DECLARED: "t-mute", MISSING: "t-bad" };

export function packHtml(pack: PackData) {
  const origin = typeof window !== "undefined" ? window.location.origin : "https://nolsaf.com";
  const logoUrl = new URL("/assets/NoLS2025-04.png", origin).toString();
  const s = pack.snapshot;
  const v = s.figures.values;
  const groups = [...new Set(pack.catalogue.map((m) => m.group))];
  const top = s.goals.filter((g) => !g.parentRef);
  const childrenOf = (ref: string) => s.goals.filter((g) => g.parentRef === ref);
  const settled = s.goals.filter((g) => g.deadlineMonth === s.month);
  const notRecorded = pack.catalogue.filter((m) => v[m.key] && v[m.key].basis !== "RECORDED");
  const metric = (key: string) => pack.catalogue.find((c) => c.key === key);
  let n = 0;
  const clause = (title: string) => `<div class="clause">${++n}. ${e(title)}</div>`;
  const row = (cls: string, cells: string[]) => `<div class="row ${cls}">${cells.map((c) => `<div${c.startsWith("\u0001") ? ' class="n"' : ""}>${c.replace("\u0001", "")}</div>`).join("")}</div>`;
  const num = (html: string) => `\u0001${html}`;

  const glance = [
    { label: "NoLSAF revenue", value: fmtValue(v.revenue, "TZS", true), basis: v.revenue?.basis, neg: false },
    { label: "Net result", value: fmtValue(v.net, "TZS", true), basis: v.net?.basis, neg: (v.net?.value ?? 0) < 0 },
    { label: "Revenue covers costs", value: fmtValue(v.coverage, "PERCENT"), basis: v.coverage?.basis, neg: false },
    { label: "Runway", value: v.runwayMonths?.value != null ? fmt(v.runwayMonths.value, "MONTHS") : v.runwayMonths?.note ?? "Not available", basis: v.runwayMonths?.basis, neg: false },
  ];

  const gCls = s.routes ? "g-goals" : "g-goals-noroute";
  const goals = top.length === 0 ? `<p class="muted">No goals were in force.</p>` : `<div class="grid">${row(`head ${gCls}`, ["Goal", num("Start"), num("Now"), num("Target"), num("By"), num("Progress"), ...(s.routes ? ["Route"] : [])])}${top
    .flatMap((g) => [g, ...childrenOf(g.ref)])
    .map((g) => row(`${gCls} ${g.parentRef ? "child" : "top"}`, [
      `${e(g.title)}<small>${e(g.metricLabel)}</small>`,
      num(e(fmt(g.baseline, g.unit))),
      num(e(fmt(g.actual, g.unit))),
      num(`${g.direction === "AT_MOST" ? "&le; " : ""}${e(fmt(g.target, g.unit))}`),
      num(e(monthName(g.deadlineMonth, true))),
      num(g.progress == null ? "" : g.reached ? `<b style="color:#047857">${Math.round(g.progress * 100)}%</b>` : `${Math.round(g.progress * 100)}%`),
      ...(s.routes ? [routeTag(s.routes.find((r) => r.ref === g.ref), g.unit)] : []),
    ]))
    .join("")}</div>`;

  const milestones = !s.milestones ? `<p class="muted">This month was sealed before milestones existed.</p>` : s.milestones.length === 0 ? `<p class="muted">No milestone was being tracked.</p>` : `<div class="grid">${row("head g-two", ["State", "Milestone"])}${s.milestones
    .map((m) => {
      const def = metric(m.rule.metric);
      return row("g-two", [`<span class="tag ${m.met ? "t-ok" : "t-mute"}">${m.met ? "Met here" : "Not yet"}</span>`, `<b>${e(m.name)}</b><small>${e(ruleText(m.rule, def?.label ?? m.rule.metric, def?.unit ?? "COUNT"))}. ${e(m.progress)}</small>`]);
    })
    .join("")}</div>`;

  const signals = !s.signals ? `<p class="muted">This month was sealed before signal rules existed.</p>` : s.signals.length === 0 ? `<p class="muted">No signal was raised by this month.</p>` : `<div class="grid">${row("head g-two", ["Severity", "Signal"])}${s.signals
    .map((sig) => row("g-two", [
      `<span class="tag ${SEV_TONE[sig.severity] ?? "t-mute"}">${e(cap(sig.severity))}</span>`,
      `<b>${e(sig.title)}</b><small>${e(sig.rule)}${sig.figures.length ? `: ${e(sig.figures.map((f) => `${f.label} ${fmtSignalFigure(f)}`).join("; "))}` : ""}</small>${(s.recommendations ?? []).filter((r) => r.signalKey === sig.key).map((r) => `<span class="rec">Recommendation (${e(r.rule)}): ${e(r.text)}</span>`).join("")}`,
    ]))
    .join("")}</div>`;

  const figures = groups
    .map((group) => `${clause(group)}<div class="grid">${row("head g-fig", ["Measure", "Basis", num("Value")])}${pack.catalogue
      .filter((m) => m.group === group)
      .map((m) => {
        const basis = v[m.key]?.basis ?? "MISSING";
        return row("g-fig", [`${e(m.label)}<small>${e(m.formula)}</small>`, `<span class="tag ${BASIS_TONE[basis]}">${BASIS[basis]}</span>`, num(`<b>${e(fmtValue(v[m.key], m.unit, true))}</b>`)]);
      })
      .join("")}</div>`)
    .join("");

  const restatements = s.restatements.length === 0 ? `<p class="muted">No change to the month before since it was sealed.</p>` : `<div class="grid">${row("head g-rest", ["Figure", num("Sealed"), num("Now"), num("Difference")])}${s.restatements
    .map((r) => row("g-rest", [`${e(r.label)}, ${e(monthName(r.month, true))}`, num(e(fmt(r.sealed, "TZS", true))), num(e(fmt(r.now, "TZS", true))), num(`<b>${r.difference > 0 ? "+" : ""}${e(fmt(r.difference, "TZS", true))}</b>`)]))
    .join("")}</div>`;

  const trustItems = [
    ...s.figures.quality.map((q) => q.detail),
    ...(s.reconstructedMonths?.length ? [`Forecasts and route status at this seal also used ${s.reconstructedMonths.length} reconstructed month${s.reconstructedMonths.length === 1 ? "" : "s"} (${monthName(s.reconstructedMonths[0], true)} to ${monthName(s.reconstructedMonths[s.reconstructedMonths.length - 1], true)}), rebuilt from the books, not sealed at the time. Milestones and goal results use seals only.`] : []),
    ...(notRecorded.length ? [`Not recorded: ${notRecorded.map((m) => `${m.label} (${BASIS[v[m.key].basis].toLowerCase()})`).join(", ")}.`] : []),
    ...(s.facts.length ? [`Declared facts used: ${s.facts.map((f) => `${f.kind === "CASH" ? `cash ${fmt(f.value, "TZS", true)}` : `valuation multiple ${f.low} to ${f.high}`} as of ${f.asOf.slice(0, 10)} (${f.evidence})`).join("; ")}.`] : []),
  ];
  const trust = trustItems.length ? `<ul class="trust">${trustItems.map((t) => `<li>${e(t)}</li>`).join("")}</ul>` : `<p class="muted">Every figure is recorded.</p>`;

  // One mark per PDF page, centred on it; extra ones fall below the sheet and are clipped.
  const pageMarks = Array.from({ length: 12 }, (_, i) => `<div class="wm wm-page" style="top:${i * PAGE_MM + PAGE_MM / 2 - 14}mm" aria-hidden="true">${mark(s.month)}</div>`).join("");

  const sheet = `
  <section class="sheet">
    ${pageMarks}
    <div class="wm wm-print" aria-hidden="true">${mark(s.month)}</div>

    <div class="letterhead">
      <div class="brand"><img src="${escapeAttr(logoUrl)}" alt="NoLSAF" /><div><strong>NoLSAF</strong><span>NoLS Africa Co Ltd · Dar es Salaam</span></div></div>
      <div class="ref"><span class="seal-tag ${pack.intact ? "ok" : "bad"}">${pack.intact ? "SEAL VERIFIED" : "SEAL DOES NOT MATCH"}</span><br />Seal <b>${e(pack.hash.slice(0, 16))}</b><br />Printed ${e(eatTime(pack.printedAt))}</div>
    </div>

    <div class="title">
      <div class="state">INTERNAL</div>
      <h1>PERFORMANCE PACK</h1>
      <div class="sub">${e(monthName(s.month))}</div>
      <div class="meta">Sealed ${e(eatTime(pack.sealedAt))}${pack.sealedBy ? ` by ${e(pack.sealedBy)}` : ""}. Every figure is computed from the books; none is typed.</div>
    </div>

    <div class="part">AT A GLANCE</div>
    <div class="glance">${glance.map((f) => `<div><span>${e(f.label)}</span><b${f.neg ? ' class="neg"' : ""}>${e(f.value)}</b><em>${BASIS[f.basis ?? "MISSING"]}</em></div>`).join("")}</div>
    ${settled.length ? `<p style="margin-top:8px">Settled at this seal: ${e(settled.map((g) => `${g.title} (${g.reached ? "met" : "missed"})`).join("; "))}.</p>` : ""}

    <div class="part">THE ROUTE</div>
    ${clause("Goals")}${goals}
    ${clause("Milestones")}${milestones}
    ${clause("Signals")}${signals}

    <div class="part">THE FIGURES</div>
    ${figures}
    ${clause("Restatements")}${restatements}
    ${clause("How much to trust these figures")}${trust}

    <div class="seal">Seal SHA-256 <b>${e(pack.hash)}</b><br />Sealed ${e(eatTime(pack.sealedAt))}. Reason: ${e(pack.reason)}. Every print of this pack is recorded.</div>
    <div class="foot"><span>NoLSAF performance pack · ${e(monthName(s.month))}</span><span>Internal to NoLSAF. Not for distribution.</span></div>
  </section>`;

  return `<!doctype html><html><head><meta charset="utf-8" /><title>${e(`NoLSAF performance pack ${s.month}`)}</title><style>${STYLES}</style></head><body>${sheet}</body></html>`;
}
