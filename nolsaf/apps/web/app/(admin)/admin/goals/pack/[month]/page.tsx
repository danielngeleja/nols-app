"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { useParams } from "next/navigation";
import { AlertTriangle, ArrowLeft, Download, Loader2, Printer, ShieldCheck } from "lucide-react";
import { FinanceLockedError, LockedCard, financeFetch } from "../../../expenses/_shared";
import { fmt, fmtSignalFigure, fmtValue, monthName, ruleText, type GoalRoute, type MetricDef, type Snapshot, type Unit } from "../../_ui";

const ROUTE_TEXT: Record<string, string> = { ON_ROUTE: "On route", AT_RISK: "At risk", OFF_ROUTE: "Off route", NO_FORECAST: "No forecast", MET: "Met", MISSED: "Missed", RETIRED: "Retired" };
const routeText = (r: GoalRoute | undefined, unit: Unit) => (r ? `${ROUTE_TEXT[r.status] ?? r.status}${r.atDeadline ? ` (${fmt(r.atDeadline.low, unit)} to ${fmt(r.atDeadline.high, unit)})` : ""}` : "");

/**
 * The monthly performance pack: built only from a seal, so a reprint is the
 * same document. The API records every print before serving it and refuses
 * when it cannot record it. Printed from the browser (A4), no slides.
 */

type Pack = { month: string; hash: string; intact: boolean; reason: string; sealedAt: string; sealedBy: string | null; printedAt: string; snapshot: Snapshot; catalogue: MetricDef[] };

const eatTime = (iso: string) => `${new Date(iso).toLocaleString("en-GB", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Africa/Dar_es_Salaam" })} EAT`;
const BASIS_LABEL: Record<string, string> = { RECORDED: "Recorded", ESTIMATED: "Estimated", DECLARED: "Declared", MISSING: "Missing" };

export default function PackPage() {
  const params = useParams<{ month: string }>();
  const month = String(params?.month ?? "");
  const [pack, setPack] = useState<Pack | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [locked, setLocked] = useState(false);
  const sheetRef = useRef<HTMLElement | null>(null);
  const [tiles, setTiles] = useState<{ count: number; height: number }>({ count: 1, height: 0 });
  const [saving, setSaving] = useState(false);
  const [pdfError, setPdfError] = useState<string | null>(null);

  // On screen the watermark repeats once per A4 page of the sheet, so what is
  // seen matches what the download and the print carry.
  useEffect(() => {
    const el = sheetRef.current;
    if (!el) return;
    const measure = () => {
      const height = el.offsetWidth * (297 / 210);
      setTiles({ count: Math.max(1, Math.ceil(el.offsetHeight / height)), height });
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [pack]);

  /**
   * A real PDF file, like the traveller receipt: the sheet is rendered onto A4
   * pages, then every page gets the NoLSAF watermark and a footer with the
   * seal reference and page number, drawn into the PDF itself.
   */
  const download = useCallback(async () => {
    const el = sheetRef.current;
    if (!el || !pack) return;
    setSaving(true);
    setPdfError(null);
    try {
      const mod: any = await import("html2pdf.js");
      const h2p = mod.default || mod;
      await h2p()
        .from(el)
        .set({
          filename: `NoLSAF-performance-pack-${pack.month}.pdf`,
          margin: [12, 0, 14, 0],
          image: { type: "jpeg", quality: 0.96 },
          jsPDF: { unit: "mm", format: "a4", orientation: "portrait" },
          html2canvas: { scale: 2, useCORS: true, logging: false, backgroundColor: "#ffffff", windowWidth: el.offsetWidth, ignoreElements: (node: Element) => (node as HTMLElement).dataset?.screenMark === "1", onclone: (doc: Document) => toPlainColors(doc) },
          pagebreak: { mode: ["css", "legacy"], before: ".pack-break", avoid: ["tr", "li", ".pack-avoid"] },
        })
        .toPdf()
        .get("pdf")
        .then((pdf: any) => {
          const pages: number = pdf.internal.getNumberOfPages();
          const w: number = pdf.internal.pageSize.getWidth();
          const h: number = pdf.internal.pageSize.getHeight();
          for (let i = 1; i <= pages; i += 1) {
            pdf.setPage(i);
            pdf.saveGraphicsState();
            pdf.setGState(new pdf.GState({ opacity: 0.06 }));
            pdf.setTextColor(2, 102, 94);
            pdf.setFont("helvetica", "bold");
            // Rotated text is placed from its start point, so centre it by hand.
            const centred = (text: string, size: number, cx: number, cy: number) => {
              pdf.setFontSize(size);
              const half = pdf.getTextWidth(text) / 2;
              const a = (32 * Math.PI) / 180;
              pdf.text(text, cx - half * Math.cos(a), cy + half * Math.sin(a), { angle: 32 });
            };
            centred("NoLSAF", 78, w / 2, h / 2);
            centred(`Sealed ${monthName(pack.month)} · internal`, 13, w / 2 + 8, h / 2 + 14);
            pdf.restoreGraphicsState();
            pdf.setFont("helvetica", "normal");
            pdf.setFontSize(7.5);
            pdf.setTextColor(120, 130, 128);
            pdf.text(`NoLSAF performance pack · ${monthName(pack.month)} · seal ${pack.hash.slice(0, 16)}`, 16, h - 7);
            pdf.text(`Page ${i} of ${pages}`, w - 16, h - 7, { align: "right" });
          }
        })
        .save();
    } catch (err) {
      console.error("Pack PDF failed", err);
      setPdfError("The PDF could not be built here. Use Print, then Save as PDF: it carries the same pages and watermark.");
    } finally {
      setSaving(false);
    }
  }, [pack]);

  useEffect(() => {
    let cancelled = false;
    const load = () => {
      financeFetch<Pack>(`/api/admin/goals/months/${encodeURIComponent(month)}/pack`)
        .then((p) => { if (!cancelled) { setPack(p); setLocked(false); setError(null); } })
        .catch((err) => { if (cancelled) return; if (err instanceof FinanceLockedError) setLocked(true); else setError(err?.message || "The pack could not be built."); });
    };
    load();
    window.addEventListener("finance-grant-granted", load);
    return () => { cancelled = true; window.removeEventListener("finance-grant-granted", load); };
  }, [month]);

  if (locked) return <div className="min-h-screen bg-neutral-100 p-6"><LockedCard what="The performance pack" /></div>;
  if (error) return <div className="min-h-screen bg-neutral-100 p-6"><p className="mx-auto mt-10 max-w-md rounded-xl border border-solid border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{error}</p></div>;
  if (!pack) return <div className="grid min-h-screen place-items-center bg-neutral-100 text-sm text-neutral-500"><span className="flex items-center gap-2"><Loader2 className="h-4 w-4 animate-spin" /> Building the pack from the seal...</span></div>;

  const s = pack.snapshot;
  const v = s.figures.values;
  const groups = [...new Set(pack.catalogue.map((m) => m.group))];
  const top = s.goals.filter((g) => !g.parentRef);
  const childrenOf = (ref: string) => s.goals.filter((g) => g.parentRef === ref);
  const settled = s.goals.filter((g) => g.deadlineMonth === s.month);
  const notRecorded = pack.catalogue.filter((m) => v[m.key] && v[m.key].basis !== "RECORDED");

  return (
    <div className="pack-root min-h-screen bg-neutral-200 py-6 print:bg-white print:py-0">
      <style>{"@page { size: A4; margin: 14mm; } .pack-print-mark { display: none; } @media print { body * { visibility: hidden !important; } .pack-root, .pack-root * { visibility: visible !important; -webkit-print-color-adjust: exact; print-color-adjust: exact; } .pack-root { position: absolute; left: 0; top: 0; width: 100%; } .pack-sheet { box-shadow: none !important; width: auto !important; padding: 0 !important; background: transparent !important; position: relative; z-index: 1; } .pack-break { break-before: page; } .pack-screen-mark { display: none !important; } .pack-print-mark { display: flex; position: fixed; inset: 0; z-index: 0; pointer-events: none; align-items: center; justify-content: center; -webkit-print-color-adjust: exact; print-color-adjust: exact; } }"}</style>
      {/* Printed pages: a fixed element repeats on every printed page. */}
      <div className="pack-print-mark" aria-hidden><Watermark month={pack.month} /></div>
      <div className="mx-auto mb-4 flex w-[210mm] max-w-full items-center gap-2 px-2 print:hidden">
        <Link href="/admin/goals/months" className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-solid border-neutral-300 bg-white px-3 text-xs font-semibold text-neutral-700 no-underline hover:no-underline"><ArrowLeft className="h-3.5 w-3.5" /> Months</Link>
        <span className="flex-1 text-xs text-neutral-500">{pdfError ? <span className="text-rose-700">{pdfError}</span> : <>This print was recorded at {eatTime(pack.printedAt)}.</>}</span>
        <button type="button" onClick={() => window.print()} className="inline-flex h-9 items-center gap-1.5 rounded-md border border-solid border-neutral-300 bg-white px-3 text-xs font-semibold text-neutral-700 hover:bg-neutral-50"><Printer className="h-3.5 w-3.5" /> Print</button>
        <button type="button" onClick={() => void download()} disabled={saving} className="inline-flex h-9 items-center gap-1.5 rounded-md border-0 bg-[#02665e] px-3.5 text-xs font-semibold text-white hover:bg-[#014d47] disabled:opacity-60">{saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />} {saving ? "Preparing PDF..." : "Download PDF"}</button>
      </div>

      <article ref={sheetRef} className="pack-sheet relative mx-auto box-border w-[210mm] max-w-full overflow-hidden bg-white px-[16mm] py-[14mm] text-neutral-900 shadow-xl [font-family:inherit]">
        {/* On screen: one watermark per A4 page. Left out of the PDF render, which draws its own. */}
        <div className="pack-screen-mark pointer-events-none absolute inset-0" data-screen-mark="1" aria-hidden>
          {tiles.height > 0 && Array.from({ length: tiles.count }, (_, i) => (
            <div key={i} className="absolute inset-x-0 flex items-center justify-center" style={{ top: i * tiles.height, height: tiles.height }}><Watermark month={pack.month} /></div>
          ))}
        </div>
        <div className="relative">
        <header className="flex items-start gap-4 border-0 border-b-2 border-solid border-[#02665e] pb-4">
          <Image src="/assets/NoLS2025-04.png" alt="NoLSAF" width={48} height={48} className="h-12 w-12 scale-[1.6] object-contain" />
          <div className="min-w-0 flex-1">
            <p className="m-0 text-[10px] font-semibold uppercase tracking-[0.2em] text-[#02665e]">Internal performance pack</p>
            <h1 className="m-0 mt-1 text-2xl font-bold tracking-tight">NoLSAF, {monthName(s.month)}</h1>
            <p className="m-0 mt-1 text-xs text-neutral-500">Sealed {eatTime(pack.sealedAt)}{pack.sealedBy ? ` by ${pack.sealedBy}` : ""}. Every figure is computed from the books; none is typed.</p>
          </div>
          <span className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-[10px] font-bold ${pack.intact ? "bg-emerald-50 text-emerald-800" : "bg-rose-50 text-rose-800"}`}>
            {pack.intact ? <ShieldCheck className="h-3.5 w-3.5" /> : <AlertTriangle className="h-3.5 w-3.5" />}{pack.intact ? "Seal verified" : "Seal does not match its hash"}
          </span>
        </header>

        <Section title="1. At a glance">
          <div className="grid grid-cols-4 gap-px overflow-hidden rounded-lg border border-solid border-neutral-200 bg-neutral-200">
            {[
              { label: "NoLSAF revenue", value: fmtValue(v.revenue, "TZS", true), basis: v.revenue?.basis },
              { label: "Net result", value: fmtValue(v.net, "TZS", true), basis: v.net?.basis },
              { label: "Revenue covers costs", value: fmtValue(v.coverage, "PERCENT"), basis: v.coverage?.basis },
              { label: "Runway", value: v.runwayMonths?.value != null ? fmt(v.runwayMonths.value, "MONTHS") : v.runwayMonths?.note ?? "Not available", basis: v.runwayMonths?.basis },
            ].map((f) => (
              <div key={f.label} className="bg-white px-3 py-2.5">
                <p className="m-0 text-[10px] text-neutral-500">{f.label}</p>
                <p className="m-0 mt-1 text-sm font-bold tabular-nums">{f.value}</p>
                <p className="m-0 mt-0.5 text-[9px] text-neutral-400">{BASIS_LABEL[f.basis ?? "MISSING"]}</p>
              </div>
            ))}
          </div>
          {settled.length ? (
            <p className="m-0 mt-3 text-xs text-neutral-700">Settled at this seal: {settled.map((g) => `${g.title} (${g.reached ? "met" : "missed"})`).join("; ")}.</p>
          ) : null}
        </Section>

        <Section title="2. Goals">
          {top.length === 0 ? <p className="m-0 text-xs text-neutral-500">No goals were in force.</p> : (
            <table className="w-full border-collapse text-[11px]">
              <thead><tr className="text-left text-[9px] uppercase tracking-[0.12em] text-neutral-500"><th className="py-1.5 font-semibold">Goal</th><th className="py-1.5 text-right font-semibold">Start</th><th className="py-1.5 text-right font-semibold">Now</th><th className="py-1.5 text-right font-semibold">Target</th><th className="py-1.5 text-right font-semibold">By</th><th className="py-1.5 text-right font-semibold">Progress</th>{s.routes ? <th className="py-1.5 text-right font-semibold">Route</th> : null}</tr></thead>
              <tbody>
                {top.flatMap((g) => [g, ...childrenOf(g.ref)]).map((g) => (
                  <tr key={g.ref} className="border-0 border-t border-solid border-neutral-200">
                    <td className={`py-1.5 pr-2 ${g.parentRef ? "pl-4 text-neutral-600" : "font-semibold"}`}>{g.title}<span className="block text-[9px] font-normal text-neutral-400">{g.metricLabel}</span></td>
                    <td className="py-1.5 text-right tabular-nums">{fmt(g.baseline, g.unit)}</td>
                    <td className="py-1.5 text-right tabular-nums">{fmt(g.actual, g.unit)}</td>
                    <td className="py-1.5 text-right tabular-nums">{g.direction === "AT_MOST" ? "≤ " : ""}{fmt(g.target, g.unit)}</td>
                    <td className="py-1.5 text-right">{monthName(g.deadlineMonth, true)}</td>
                    <td className={`py-1.5 text-right font-semibold tabular-nums ${g.reached ? "text-emerald-700" : ""}`}>{g.progress == null ? "" : `${Math.round(g.progress * 100)}%`}</td>
                    {s.routes ? <td className="py-1.5 text-right text-[10px]">{routeText(s.routes.find((r) => r.ref === g.ref), g.unit)}</td> : null}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Section>

        {groups.map((group, i) => (
          <Section key={group} title={`${3 + i}. ${group}`} breakBefore={i === 0}>
            <table className="w-full border-collapse text-[11px]">
              <tbody>
                {pack.catalogue.filter((m) => m.group === group).map((m) => (
                  <tr key={m.key} className="border-0 border-t border-solid border-neutral-200">
                    <td className="py-1.5 pr-2">{m.label}<span className="block text-[9px] text-neutral-400">{m.formula}</span></td>
                    <td className="w-20 py-1.5 text-[9px] text-neutral-500">{BASIS_LABEL[v[m.key]?.basis ?? "MISSING"]}</td>
                    <td className="w-48 py-1.5 text-right font-semibold tabular-nums">{fmtValue(v[m.key], m.unit, true)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Section>
        ))}

        <Section title={`${3 + groups.length}. Milestones`}>
          {!s.milestones ? <p className="m-0 text-xs text-neutral-500">This month was sealed before milestones existed.</p> : s.milestones.length === 0 ? <p className="m-0 text-xs text-neutral-500">No milestone was being tracked.</p> : (
            <table className="w-full border-collapse text-[11px]">
              <tbody>
                {s.milestones.map((m) => (
                  <tr key={m.ref} className="border-0 border-t border-solid border-neutral-200 align-top">
                    <td className={`w-24 py-1.5 font-semibold ${m.met ? "text-emerald-700" : "text-neutral-500"}`}>{m.met ? "Met here" : "Not yet"}</td>
                    <td className="py-1.5">{m.name}<span className="block text-[9px] text-neutral-500">{ruleText(m.rule, pack.catalogue.find((c) => c.key === m.rule.metric)?.label ?? m.rule.metric, pack.catalogue.find((c) => c.key === m.rule.metric)?.unit ?? "COUNT")}. {m.progress}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Section>

        <Section title={`${4 + groups.length}. Signals`}>
          {!s.signals ? <p className="m-0 text-xs text-neutral-500">This month was sealed before signal rules existed.</p> : s.signals.length === 0 ? <p className="m-0 text-xs text-neutral-500">No signal was raised by this month.</p> : (
            <table className="w-full border-collapse text-[11px]">
              <tbody>
                {s.signals.map((sig) => (
                  <tr key={sig.key} className="border-0 border-t border-solid border-neutral-200 align-top">
                    <td className="w-20 py-1.5 font-semibold">{sig.severity.charAt(0) + sig.severity.slice(1).toLowerCase()}</td>
                    <td className="py-1.5">
                      {sig.title}
                      <span className="block text-[9px] text-neutral-500">{sig.rule}: {sig.figures.map((f) => `${f.label} ${fmtSignalFigure(f)}`).join("; ")}</span>
                      {(s.recommendations ?? []).filter((r) => r.signalKey === sig.key).map((r, i) => (
                        <span key={i} className="mt-0.5 block text-[10px] text-neutral-800">Recommendation ({r.rule}): {r.text}</span>
                      ))}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Section>

        <Section title={`${5 + groups.length}. Restatements`}>
          {s.restatements.length === 0 ? <p className="m-0 text-xs text-neutral-500">No change to the month before since it was sealed.</p> : (
            <table className="w-full border-collapse text-[11px]">
              <tbody>
                {s.restatements.map((r) => (
                  <tr key={r.key} className="border-0 border-t border-solid border-neutral-200">
                    <td className="py-1.5">{r.label}, {monthName(r.month, true)}</td>
                    <td className="py-1.5 text-right tabular-nums text-neutral-500">{fmt(r.sealed, "TZS", true)} to {fmt(r.now, "TZS", true)}</td>
                    <td className="w-32 py-1.5 text-right font-semibold tabular-nums">{r.difference > 0 ? "+" : ""}{fmt(r.difference, "TZS", true)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Section>

        <Section title={`${6 + groups.length}. How much to trust these figures`}>
          {s.figures.quality.length === 0 && notRecorded.length === 0 ? <p className="m-0 text-xs text-neutral-500">Every figure is recorded.</p> : (
            <ul className="m-0 list-disc space-y-1 pl-4 text-[11px] text-neutral-700">
              {s.figures.quality.map((q) => <li key={q.key}>{q.detail}</li>)}
              {notRecorded.length ? <li>Not recorded: {notRecorded.map((m) => `${m.label} (${BASIS_LABEL[v[m.key].basis].toLowerCase()})`).join(", ")}.</li> : null}
            </ul>
          )}
          {s.facts.length ? (
            <p className="m-0 mt-2 text-[11px] text-neutral-600">Declared facts used: {s.facts.map((f) => `${f.kind === "CASH" ? `cash ${fmt(f.value, "TZS", true)}` : `valuation multiple ${f.low} to ${f.high}`} as of ${f.asOf.slice(0, 10)} (${f.evidence})`).join("; ")}.</p>
          ) : null}
        </Section>

        <footer className="mt-8 border-0 border-t border-solid border-neutral-300 pt-3 text-[9px] leading-relaxed text-neutral-500">
          <p className="m-0">Seal SHA-256 <span className="font-mono">{pack.hash}</span></p>
          <p className="m-0">Sealed {eatTime(pack.sealedAt)}. Reason: {pack.reason}. Printed {eatTime(pack.printedAt)}; every print is recorded. Internal to NoLSAF.</p>
        </footer>
        </div>
      </article>
    </div>
  );
}

function Section({ title, children, breakBefore = false }: { title: string; children: React.ReactNode; breakBefore?: boolean }) {
  return (
    <section className={`mt-6 ${breakBefore ? "pack-break" : ""}`}>
      <h2 className="m-0 mb-2 text-xs font-bold uppercase tracking-[0.14em] text-[#02665e]">{title}</h2>
      {children}
    </section>
  );
}

/** The NoLSAF mark across the page, as on the traveller and payout receipts. */
function Watermark({ month }: { month: string }) {
  return (
    <div className="flex -rotate-[32deg] select-none flex-col items-center text-[#02665e] opacity-[0.06]">
      <span className="text-[96px] font-bold leading-none tracking-tight">NoLSAF</span>
      <span className="mt-2 text-[15px] font-bold">Sealed {monthName(month)} · internal</span>
    </div>
  );
}

/**
 * html2canvas 1.4 cannot read the colour functions Tailwind 4 produces
 * (oklch, oklab, color-mix, color()). Before the sheet is drawn, every colour
 * in the cloned copy is rewritten as plain rgba, read back from a 1px canvas so
 * the browser itself does the conversion. Only the clone changes.
 */
const MODERN_COLOR = /(?:oklch|oklab|lab|lch|color-mix|color)\((?:[^()]|\([^()]*\))*\)/g;
const COLOR_PROPS = ["color", "background-color", "background-image", "border-top-color", "border-right-color", "border-bottom-color", "border-left-color", "outline-color", "text-decoration-color", "box-shadow", "fill", "stroke", "caret-color", "column-rule-color"];

function toPlainColors(doc: Document) {
  const canvas = doc.createElement("canvas");
  canvas.width = canvas.height = 1;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  const win = doc.defaultView;
  if (!ctx || !win) return;
  const cache = new Map<string, string>();
  const toRgba = (value: string) => {
    const hit = cache.get(value);
    if (hit) return hit;
    ctx.clearRect(0, 0, 1, 1);
    ctx.fillStyle = "#000";
    ctx.fillStyle = value;
    ctx.fillRect(0, 0, 1, 1);
    const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data;
    const out = `rgba(${r}, ${g}, ${b}, ${Math.round((a / 255) * 1000) / 1000})`;
    cache.set(value, out);
    return out;
  };
  for (const node of Array.from(doc.querySelectorAll<HTMLElement>("*"))) {
    const computed = win.getComputedStyle(node);
    for (const prop of COLOR_PROPS) {
      const value = computed.getPropertyValue(prop);
      if (!value || !MODERN_COLOR.test(value)) { MODERN_COLOR.lastIndex = 0; continue; }
      MODERN_COLOR.lastIndex = 0;
      node.style.setProperty(prop, value.replace(MODERN_COLOR, (m) => toRgba(m)), "important");
    }
  }
}
