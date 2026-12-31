"use client";

/**
 * A nightly listing that also rents by the month (docs/LONG_STAY_RENTALS.md
 * section 16): the visitor picks nights or months, and the page and the price
 * card follow. Both read the same calendar, so a lease and a nightly stay can
 * never take the same room on the same night.
 */
import { type ReactNode } from "react";
import LongStayRequestCard, { type PublicLongStay } from "./LongStayRequestCard";
import StaySwitch from "./StaySwitch";
import UnitPicker from "./UnitPicker";

type MonthlyRoom = { code: string; label: string; total?: number; monthly?: number };

/** One unit type let by the month: its rent, its share of the calendar and its count. */
export type MonthlyOption = Partial<PublicLongStay> & { room: MonthlyRoom | null; monthlyRent: number };

export type PublicMonthlyAddon = PublicLongStay & {
  /** total: how many of this room or unit the listing has; monthly: how many may be let by the month at once. */
  room: MonthlyRoom | null;
  wholePlace: boolean;
  /** Every unit type let by the month (one entry for one type or the whole place). */
  options?: MonthlyOption[];
};

/** The add-on as the visitor sees it with one unit type picked (the first one by default). */
export function withMonthlyOption(monthly: PublicMonthlyAddon | null | undefined, code: string | null): PublicMonthlyAddon | null {
  if (!monthly) return null;
  const option = code ? monthly.options?.find((o) => o.room?.code === code) : null;
  return option ? { ...monthly, ...option, minimumLeasePrice: option.minimumLeasePrice ?? null } as PublicMonthlyAddon : monthly;
}

type Choice = {
  by: "month" | "night";
  onChange: (value: "month" | "night") => void;
  monthly: PublicMonthlyAddon | null | undefined;
  /** Several unit types let by the month: the visitor picks one. */
  options?: MonthlyOption[];
  onPick: (code: string) => void;
  /** Only a verified equivalent unit may supply the savings baseline. */
  comparisonNightly: number | null;
  nightlyFrom?: number | null;
};

/** Nights or months, then which home. In one column this stands on top of the page: what follows is about the choice. */
export function StayChoice({ by, onChange, monthly, options, onPick, comparisonNightly, nightlyFrom, className = "" }: Choice & { className?: string }) {
  if (!monthly) return null;
  return (
    <>
      <StaySwitch className={className} by={by} onChange={onChange} currency={monthly.currency} sameHomeNightly={comparisonNightly}
        nightly={comparisonNightly ?? nightlyFrom ?? null} monthlyRent={monthly.minimumLeasePrice?.monthlyRent ?? monthly.monthlyRent} />
      {by === "month" && monthly.room && options && options.length > 1
        ? <UnitPicker className={className} options={options} picked={monthly.room.code} currency={monthly.currency} onPick={onPick} /> : null}
    </>
  );
}

/** The side column: the same choice on a computer, then the card that prices it. */
export default function NightOrMonth({ propertySlug, propertyTitle, children, ...choice }: Choice & { propertySlug: string; propertyTitle: string; children: ReactNode }) {
  const { monthly, options, by } = choice;
  if (!monthly) return <>{children}</>;
  const several = (options?.length ?? 0) > 1;
  return (
    <div className="space-y-0 sm:space-y-3">
      <StayChoice {...choice} className="hidden lg:block" />
      {by === "night" ? children : (
        <LongStayRequestCard key={monthly.room?.code ?? "whole"} propertySlug={propertySlug} propertyTitle={propertyTitle} longStay={monthly} roomCode={monthly.room?.code ?? null}
          home={monthly.wholePlace ? "The whole place" : monthly.room?.label ?? "One room"} homeAlways={!several} />
      )}
    </div>
  );
}
