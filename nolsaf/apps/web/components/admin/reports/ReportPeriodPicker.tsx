"use client";

import { useMemo } from "react";
import type { ReactNode } from "react";
import { ChevronDown } from "lucide-react";

import DatePickerField from "@/components/DatePickerField";
import css from "./reports.module.css";

const DAY_MS = 864e5;

function pad2(value: number) {
  return String(value).padStart(2, "0");
}

function iso(date: Date) {
  return `${date.getUTCFullYear()}-${pad2(date.getUTCMonth() + 1)}-${pad2(date.getUTCDate())}`;
}

function parseIso(value: string): Date | null {
  const match = /^([0-9]{4})-([0-9]{2})-([0-9]{2})$/.exec(String(value || ""));
  if (!match) return null;
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  return Number.isNaN(date.getTime()) ? null : date;
}

function startOfTodayUtc() {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}

function addDaysUtc(date: Date, days: number) {
  return new Date(date.getTime() + days * DAY_MS);
}

function addMonthsUtc(date: Date, months: number) {
  const target = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + months, 1));
  const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(date.getUTCDate(), lastDay));
  return target;
}

function endOfMonthUtc(year: number, monthIndex: number) {
  return new Date(Date.UTC(year, monthIndex + 1, 0));
}

function daysInclusive(fromIso: string, toIso: string): number | null {
  const from = parseIso(fromIso);
  const to = parseIso(toIso);
  if (!from || !to) return null;
  return Math.round((to.getTime() - from.getTime()) / DAY_MS) + 1;
}

function monthName(monthIndex: number) {
  return new Date(Date.UTC(2020, monthIndex, 1)).toLocaleDateString(undefined, { month: "short", timeZone: "UTC" });
}

/** Ready ranges. Calendar months, so "3 months" means three months back, not 90 days. */
function readyRanges() {
  const end = startOfTodayUtc();
  const make = (key: string, label: string, from: Date) => ({ key, label, from: iso(from), to: iso(end) });
  return [
    make("today", "Today", end),
    make("7d", "7 days", addDaysUtc(end, -6)),
    make("30d", "30 days", addDaysUtc(end, -29)),
    make("3m", "3 months", addMonthsUtc(end, -3)),
    make("6m", "6 months", addMonthsUtc(end, -6)),
    make("ytd", "This year", new Date(Date.UTC(end.getUTCFullYear(), 0, 1))),
    make("12m", "12 months", addMonthsUtc(end, -12)),
  ];
}

/** Whole calendar months, newest first. The running month stops at today. */
function monthOptions(count = 24) {
  const today = startOfTodayUtc();
  const out: Array<{ key: string; label: string; from: string; to: string }> = [];
  for (let back = 0; back < count; back += 1) {
    const cursor = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - back, 1));
    const year = cursor.getUTCFullYear();
    const monthIndex = cursor.getUTCMonth();
    const end = endOfMonthUtc(year, monthIndex);
    const to = end.getTime() > today.getTime() ? today : end;
    out.push({
      key: `${year}-${pad2(monthIndex + 1)}`,
      label: `${monthName(monthIndex)} ${year}`,
      from: iso(cursor),
      to: iso(to),
    });
  }
  return out;
}

/** Whole calendar quarters, newest first. The running quarter stops at today. */
function quarterOptions(count = 8) {
  const today = startOfTodayUtc();
  const out: Array<{ key: string; label: string; from: string; to: string }> = [];
  let year = today.getUTCFullYear();
  let quarter = Math.floor(today.getUTCMonth() / 3);
  for (let i = 0; i < count; i += 1) {
    const startMonth = quarter * 3;
    const start = new Date(Date.UTC(year, startMonth, 1));
    const end = endOfMonthUtc(year, startMonth + 2);
    const to = end.getTime() > today.getTime() ? today : end;
    out.push({
      key: `${year}-Q${quarter + 1}`,
      label: `Q${quarter + 1} ${year}`,
      from: iso(start),
      to: iso(to),
    });
    quarter -= 1;
    if (quarter < 0) {
      quarter = 3;
      year -= 1;
    }
  }
  return out;
}

/** Whole calendar years, newest first. The running year stops at today. */
function yearOptions(count = 5) {
  const today = startOfTodayUtc();
  const out: Array<{ key: string; label: string; from: string; to: string }> = [];
  for (let back = 0; back < count; back += 1) {
    const year = today.getUTCFullYear() - back;
    const end = new Date(Date.UTC(year, 11, 31));
    const to = end.getTime() > today.getTime() ? today : end;
    out.push({
      key: String(year),
      label: String(year),
      from: iso(new Date(Date.UTC(year, 0, 1))),
      to: iso(to),
    });
  }
  return out;
}

export default function ReportPeriodPicker({
  from,
  to,
  onChangeAction,
  maxTo,
  maxDays,
  actions,
}: {
  from: string;
  to: string;
  onChangeAction: (from: string, to: string) => void;
  /** Latest selectable end date, when the report caps its own length. */
  maxTo?: string | null;
  /** Longest report the page will run, used for the near limit hint. */
  maxDays?: number;
  /** Extra controls for the header band, for example a refresh button. */
  actions?: ReactNode;
}) {
  const ranges = useMemo(() => readyRanges(), []);
  const whole = useMemo(() => [["Month", monthOptions()], ["Quarter", quarterOptions()], ["Year", yearOptions()]] as const, []);
  const periods = whole.flatMap(([, options]) => options);
  const days = daysInclusive(from, to);
  const current = periods.find((option) => option.from === from && option.to === to)?.key ?? "";

  return (
    <section className={css.period} aria-label="Reporting period">
      <div className={css.dates}>
        <div><DatePickerField label="From date" value={from} max={to} onChangeAction={(next) => onChangeAction(next, to)} widthClassName="w-full" size="sm" twoMonths={false} allowPast squared strongBorder /></div>
        to
        <div><DatePickerField label="To date" value={to} min={from} max={maxTo ?? undefined} onChangeAction={(next) => onChangeAction(from, next)} widthClassName="w-full" size="sm" twoMonths={false} allowPast squared strongBorder /></div>
      </div>
      <div className={css.ranges} role="group" aria-label="Ready ranges">
        {ranges.map((item) => <button key={item.key} type="button" aria-pressed={from === item.from && to === item.to} onClick={() => onChangeAction(item.from, item.to)}>{item.label}</button>)}
      </div>
      <label className={css.whole} data-on={current ? "" : undefined}>
        <span className="sr-only">A whole month, quarter or year</span>
        <select value={current} onChange={(event) => { const pick = periods.find((option) => option.key === event.target.value); if (pick) onChangeAction(pick.from, pick.to); }}>
          <option value="">Whole period</option>
          {whole.map(([label, options]) => <optgroup key={label} label={label}>{options.map((option) => <option key={option.key} value={option.key}>{option.label}</option>)}</optgroup>)}
        </select>
        <ChevronDown aria-hidden />
      </label>
      {days !== null && <p className={css.length}>{days} {days === 1 ? "day" : "days"}{typeof maxDays === "number" && days >= maxDays ? ", the longest report" : ""}</p>}
      {actions}
    </section>
  );
}
