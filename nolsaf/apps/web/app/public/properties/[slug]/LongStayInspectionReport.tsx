"use client";

/*
 * One card for the whole life of an inspection: the ring has a piece for every check,
 * and the three stops carry the dates once they are known. The report itself opens in
 * the middle of the screen; before the visit the same window shows what we will check.
 */
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { ArrowRight, BadgeCheck, Bath, BrickWall, CalendarCheck, Camera, Check, ClipboardList, Droplets, Flame, House, IdCard, Lock, MapPin, Minus, Receipt, Route, ShieldCheck, Sofa, X, Zap, type LucideIcon } from "lucide-react";
import Popup from "@/components/ui/Popup";
import css from "./inspection-report.module.css";

type CheckResult = "PASS" | "FAIL" | "NA" | null;
type InspectionCheck = { key: string; label: string; required: boolean; result: CheckResult };

export type PublicInspectionReport = {
  status: "PENDING" | "IN_REVIEW" | "FOLLOW_UP" | "EXPIRED" | "PASSED";
  visitedOn: string | null;
  reviewedOn: string | null;
  validUntil: string | null;
  checks: InspectionCheck[];
};

const COPY = {
  PENDING: { title: "We visit this home first", detail: "Booking opens after it passes." },
  IN_REVIEW: { title: "We visited, now we review", detail: "Booking opens after it passes." },
  FOLLOW_UP: { title: "One more check is needed", detail: "Booking opens after a new visit passes." },
  EXPIRED: { title: "This home needs a new visit", detail: "The last inspection is over a year old." },
  PASSED: { title: "Checked in person by NoLSAF", detail: "" },
} as const;

/** The same words as the customer app's InspectionSeal: what we look at, and what we say once it passed. */
const POINTS: Record<string, { Icon: LucideIcon; look: string; good: string }> = {
  MATCHES_LISTING: { Icon: Camera, look: "Does it match the photos?", good: "It matches the photos" },
  LOCATION: { Icon: MapPin, look: "Is it where the map says?", good: "It is where the map says" },
  RIGHT_TO_LET: { Icon: IdCard, look: "May the owner rent it out?", good: "The owner may rent it out" },
  WATER: { Icon: Droplets, look: "Does the water run?", good: "The water runs" },
  POWER: { Icon: Zap, look: "Does the electricity work?", good: "The electricity works" },
  SANITATION: { Icon: Bath, look: "Is the bathroom clean?", good: "The bathroom is clean" },
  SECURITY: { Icon: Lock, look: "Do doors and windows lock?", good: "Doors and windows lock" },
  STRUCTURE: { Icon: BrickWall, look: "Any damage or damp?", good: "No serious damage or damp" },
  SAFETY: { Icon: Flame, look: "Any fire or health risk?", good: "No obvious fire risk" },
  ACCESS: { Icon: Route, look: "Can you reach it in the rains?", good: "You can reach it in the rains" },
  FURNISHING: { Icon: Sofa, look: "Is the furniture as listed?", good: "The furniture is as listed" },
  UTILITIES_AS_LISTED: { Icon: Receipt, look: "Are the bills as listed?", good: "The bills are as listed" },
};
const THEMES: Array<{ title: string; Icon: LucideIcon; keys: string[] }> = [
  { title: "Real and as listed", Icon: BadgeCheck, keys: ["MATCHES_LISTING", "LOCATION", "RIGHT_TO_LET"] },
  { title: "Water, power, bathroom", Icon: Droplets, keys: ["WATER", "POWER", "SANITATION"] },
  { title: "Safe and sound", Icon: Lock, keys: ["SECURITY", "STRUCTURE", "SAFETY"] },
  { title: "Living there", Icon: Sofa, keys: ["ACCESS", "FURNISHING", "UTILITIES_AS_LISTED"] },
];
/** Before a visit there is no record yet, only what will be looked at. */
const TO_COME: InspectionCheck[] = Object.entries(POINTS).map(([key, { look }]) => ({ key, label: look, required: true, result: null }));

export function inspectionScore(checks: InspectionCheck[]) {
  const applicable = checks.filter((check) => check.result !== "NA").length;
  const confirmed = checks.filter((check) => check.result === "PASS").length;
  const hasRecorded = checks.some((check) => check.result === "PASS" || check.result === "FAIL");
  const score = hasRecorded && applicable ? Math.round(confirmed / applicable * 100) : null;
  return { applicable, confirmed, score };
}
const grade = (score: number) => (score >= 100 ? "Excellent" : score >= 90 ? "Very good" : score >= 75 ? "Good" : "Fair");

const dayLabel = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const day = (value: string) => dayLabel.format(new Date(`${value}T00:00:00Z`));
const order = (i: number) => ({ "--i": i }) as CSSProperties;

/** A piece of the ring for each check that applies, filling one after the other. */
function Ring({ checks, score }: { checks: InspectionCheck[]; score: number | null }) {
  const parts = checks.filter(({ result }) => result !== "NA"), each = 360 / Math.max(1, parts.length);
  const point = (degrees: number) => { const a = ((degrees - 90) * Math.PI) / 180; return `${(50 + 44 * Math.cos(a)).toFixed(2)} ${(50 + 44 * Math.sin(a)).toFixed(2)}`; };
  return (
    <span className={css.ring} aria-hidden>
      <svg viewBox="0 0 100 100">
        {parts.map(({ key, result }, i) => {
          const d = `M${point(i * each + 3)}A44 44 0 ${each - 6 > 180 ? 1 : 0} 1 ${point((i + 1) * each - 3)}`;
          return <g key={key}><path d={d} />{result ? <path d={d} pathLength={1} data-result={result} style={order(i)} /> : null}</g>;
        })}
      </svg>
      {score === null ? <ShieldCheck /> : <span><b>{score}</b><small>of 100</small></span>}
    </span>
  );
}

function Stops({ status, report, validUntil }: { status: PublicInspectionReport["status"]; report: { visitedOn?: string | null; reviewedOn?: string | null }; validUntil?: string | null }) {
  const passed = status === "PASSED", active = passed ? 3 : status === "IN_REVIEW" ? 1 : 0;
  const stops = passed
    ? [{ label: "Visited", date: report.visitedOn, Icon: House }, { label: "Reviewed", date: report.reviewedOn, Icon: ShieldCheck }, { label: "Good until", date: validUntil, Icon: CalendarCheck }].filter(({ date }) => date)
    : [{ label: "Visit", date: null, Icon: House }, { label: "Review", date: null, Icon: ShieldCheck }, { label: "Report", date: null, Icon: ClipboardList }];
  if (!stops.length) return null;
  return (
    <ol className={css.stops} aria-label={passed ? "Inspection dates" : "Inspection progress"}>
      {stops.map(({ label, date, Icon }, i) => (
        <li key={label} data-state={i < active ? "done" : i === active ? "now" : undefined} aria-current={i === active ? "step" : undefined}>
          <i>{i < active && label !== "Good until" ? <Check aria-hidden /> : <Icon aria-hidden />}</i>{label}{date ? <time dateTime={date}>{day(date)}</time> : null}
        </li>
      ))}
    </ol>
  );
}

function Point({ check, passed, place }: { check: InspectionCheck; passed: boolean; place: number }) {
  const point = POINTS[check.key], Icon = point?.Icon ?? ClipboardList;
  const mark = !passed ? null : check.result === "PASS" ? { Icon: Check, said: "Passed" } : check.result === "FAIL" ? { Icon: X, said: "Not met" } : { Icon: Minus, said: check.result === "NA" ? "Does not apply" : "Not recorded" };
  return (
    <li data-result={passed ? check.result ?? "NONE" : undefined} style={order(place)}>
      <i aria-hidden><Icon />{mark ? <b><mark.Icon /></b> : null}</i>
      <span>{!passed ? point?.look ?? check.label : check.result === "PASS" ? point?.good ?? check.label : check.label}{mark ? <small className={check.result === "PASS" ? "sr-only" : undefined}>{mark.said}</small> : null}</span>
    </li>
  );
}

export default function LongStayInspectionReport({ report, inspected, inspector, home }: {
  report?: PublicInspectionReport | null;
  inspector?: { name: string | null; code: string } | null;
  inspected?: { inspectedOn: string | null; validUntil: string | null } | null;
  /** Whose report it is, on the report itself. */
  home?: string;
}) {
  const card = useRef<HTMLElement>(null), [seen, setSeen] = useState(false), [open, setOpen] = useState(false);
  useEffect(() => {
    const el = card.current;
    if (!el || typeof IntersectionObserver === "undefined") { setSeen(true); return; }
    const watch = new IntersectionObserver(([entry]) => { if (entry.isIntersecting) { setSeen(true); watch.disconnect(); } }, { threshold: 0.6 });
    watch.observe(el);
    return () => watch.disconnect();
  }, []);

  const status = report?.status ?? (inspected ? "PASSED" : "PENDING"), passed = status === "PASSED";
  const checks = passed ? report?.checks ?? [] : TO_COME;
  const { applicable, confirmed, score } = passed ? inspectionScore(checks) : { applicable: checks.length, confirmed: 0, score: null };
  const missed = checks.filter(({ result }) => result === "FAIL"), validUntil = report?.validUntil ?? inspected?.validUntil;
  const dates = { visitedOn: report?.visitedOn ?? inspected?.inspectedOn, reviewedOn: report?.reviewedOn };
  const known = new Set(THEMES.flatMap(({ keys }) => keys));
  const themes = [
    ...THEMES.map((theme) => ({ ...theme, checks: theme.keys.flatMap((key) => checks.find((check) => check.key === key) ?? []) })),
    { title: "Also checked", Icon: ClipboardList, checks: checks.filter(({ key }) => !known.has(key)) },
  ].filter((theme) => theme.checks.length);
  const passedLine = score === null ? "A NoLSAF Sales Partner went to this home." : `${confirmed} of ${applicable} checks passed.${missed.length ? ` ${missed.length} not met.` : ""}`;
  const who = inspector ? `${report?.visitedOn ? "Inspected by" : "Assigned to"} ${inspector.name ? `${inspector.name}, ${inspector.code}` : inspector.code}` : null;
  let place = 0;

  return (
    <section ref={card} id="long-stay-inspection" aria-labelledby="long-stay-inspection-title" className={`stay-edge ${css.card}`} data-status={status} data-wait={!seen || undefined}>
      <Ring checks={checks} score={score} />
      <div className={css.words}>
        <h2 id="long-stay-inspection-title">{COPY[status].title}</h2>
        <p>{passed ? passedLine : COPY[status].detail}</p>
        {who ? <p>{who}</p> : null}
        {checks.length ? <button type="button" className={css.open} onClick={() => { setSeen(true); setOpen(true); }}>{passed ? "Open the report" : "See what we check"}<ArrowRight aria-hidden /></button> : null}
      </div>
      <Stops status={status} report={dates} validUntil={validUntil} />

      <Popup wide open={open} onClose={() => setOpen(false)} title={passed ? "Inspection report" : "What we check"} note={passed ? home : `${checks.length} things, in person, before anyone can book.`}>
        <div className={css.report}>
          {passed ? (
            <div className={css.top}>
              <Ring checks={checks} score={score} />
              <div className={css.result}>
                {score === null ? null : <strong>{grade(score)}</strong>}
                <p>{passedLine}</p>
                {who ? <p>{who}</p> : null}
              </div>
              <span className={css.stamp} style={order(checks.length)} aria-hidden><ShieldCheck /><b>Passed</b><small>NoLSAF</small></span>
              <Stops status={status} report={dates} validUntil={validUntil} />
            </div>
          ) : null}
          {missed.length ? <p className={css.missed}><b>Not met: {missed.map(({ label }) => label).join("; ")}</b>{missed.every(({ required }) => !required) ? `${missed.length > 1 ? "These are" : "This is"} extra. Every required check passed.` : "Ask NoLSAF before you reserve."}</p> : null}
          <div className={css.themes}>
            {themes.map(({ title, Icon, checks: own }) => (
              <section key={title}>
                <h3><Icon aria-hidden />{title}</h3>
                <ul>{own.map((check) => <Point key={check.key} check={check} passed={passed} place={place++} />)}</ul>
              </section>
            ))}
          </div>
          <p className={css.how}>{passed ? "A NoLSAF Sales Partner visited, took photos at the home and answered each check. NoLSAF then reviewed the report. Homes are checked again every 12 months." : "A NoLSAF Sales Partner answers each one at the home, with photos and the location. NoLSAF reviews the report before booking opens."}</p>
        </div>
      </Popup>
    </section>
  );
}
