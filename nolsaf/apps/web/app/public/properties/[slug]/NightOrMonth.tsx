"use client";

/**
 * A nightly listing that also rents by the month (docs/LONG_STAY_RENTALS.md
 * section 16): one booking card with a Nightly / Monthly choice on top.
 * Both sides read the same calendar, so a lease and a nightly stay can never
 * take the same room on the same night.
 *
 * The powered end of the connector follows the selected stay.
 */
import { type ReactNode } from "react";
import { CalendarRange, Moon, Zap } from "lucide-react";
import { monthlySavingsPercent } from "./leaseSummary";
import LongStayRequestCard, { type PublicLongStay } from "./LongStayRequestCard";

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

const amount = (value: number | null | undefined, currency: string) =>
  value != null && Number.isFinite(value) && value > 0
    ? `${currency === "TZS" ? "TSh" : currency} ${value.toLocaleString("en-US", { maximumFractionDigits: currency === "TZS" ? 0 : 2 })}`
    : null;

const SPRING = "cubic-bezier(0.34, 1.4, 0.55, 1)";

const STYLES = `
#night-or-month .nom-body #booking-card { border: 0 !important; border-radius: 0 !important; box-shadow: none !important; }
@keyframes nom-in-left { from { opacity: 0; transform: translateX(-16px); } to { opacity: 1; transform: none; } }
@keyframes nom-in-right { from { opacity: 0; transform: translateX(16px); } to { opacity: 1; transform: none; } }
#night-or-month .nom-switch { container-type: inline-size; }
#night-or-month .nom-track {
  position: absolute; inset: 30px 25% auto; height: 2px; background: #d6e3e4;
  pointer-events: none;
}
#night-or-month .nom-current {
  display: block; width: 50%; height: 100%; background: linear-gradient(90deg,#02665e,#21c5a1,#02665e);
  transition: transform 360ms ease-in-out;
}
#night-or-month .nom-track[data-month="true"] .nom-current { transform: translateX(100%); }
#night-or-month .nom-charge {
  position: absolute; top: -2px; left: -3px; width: 6px; height: 6px;
  border-radius: 50%; background: #52f5ca; box-shadow: 0 0 8px #09bd9c;
  transition: left 360ms ease-in-out;
}
#night-or-month .nom-track[data-month="true"] .nom-charge { left: calc(100% - 3px); }
#night-or-month .nom-node {
  display: grid; place-items: center; width: 36px; height: 36px; border-radius: 50%;
  background: #fff; color: #607285; box-shadow: inset 0 0 0 1px #d4e0e6;
  transition: background-color 240ms, color 240ms, box-shadow 240ms;
}
#night-or-month .nom-tab:hover .nom-node { box-shadow: 0 0 0 4px #e2f5f0; }
#night-or-month .nom-tab[aria-pressed="true"] .nom-node {
  background: #02665e; color: white; box-shadow: 0 0 0 4px #d2f5eb, 0 3px 10px #02665e30;
}
@container (max-width: 330px) {
  #night-or-month .nom-price { font-size: 11px; }
  #night-or-month .nom-saving { font-size: 10px; padding-inline: 4px; }
}
@media (prefers-reduced-motion: reduce) {
  #night-or-month .nom-switch * { transition: none !important; }
  #night-or-month .nom-body { animation: none !important; }
}
`;

export default function NightOrMonth({ monthly, options, onPick, propertySlug, propertyTitle, children, by, onChange, nightlyFrom, comparisonNightly }: {
  by: "month" | "night";
  onChange: (value: "month" | "night") => void;
  monthly: PublicMonthlyAddon | null | undefined;
  /** Several unit types let by the month: the visitor picks one. */
  options?: MonthlyOption[];
  onPick?: (code: string) => void;
  propertySlug: string;
  propertyTitle: string;
  /** Only a verified equivalent unit may supply the savings baseline. */
  comparisonNightly: number | null;
  nightlyFrom?: number | null;
  children: ReactNode;
}) {
  if (!monthly) return <>{children}</>;

  const monthRent = monthly.minimumLeasePrice?.monthlyRent ?? monthly.monthlyRent;
  const saving = monthlySavingsPercent(comparisonNightly, monthRent, monthly.currency);
  const tabs = [
    { key: "night" as const, label: "Nightly", Icon: Moon, price: amount(comparisonNightly ?? nightlyFrom, "TZS"), unit: "night", badge: null as string | null },
    { key: "month" as const, label: "Monthly", Icon: CalendarRange, price: amount(monthRent, monthly.currency), unit: "month", badge: saving > 0 ? `Save ${saving}%` : null },
  ];
  const at = by === "month" ? 1 : 0;

  return (
    <div id="night-or-month" className="stay-edge box-border overflow-hidden rounded-2xl border border-solid border-slate-200 bg-white shadow-[0_18px_40px_-24px_rgba(2,40,36,0.35)]">
      <style>{STYLES}</style>

      <div className="nom-switch relative grid grid-cols-2 border-0 border-b border-solid border-slate-100 bg-gradient-to-b from-slate-50 to-white" role="group" aria-label="How you stay">
        <div aria-hidden="true" className="nom-track" data-month={by === "month"}>
          <span className="nom-current" />
          <span className="nom-charge" />
          <span className="absolute left-1/2 top-1/2 grid size-5 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full bg-white text-[#02776d] ring-1 ring-[#c9e4df]">
            <Zap className="size-3 fill-current" />
          </span>
        </div>
        {tabs.map(({ key, label, Icon, price, unit, badge }) => {
          const on = by === key;
          return (
            <button
              key={key}
              type="button"
              aria-pressed={on}
              onClick={() => onChange(key)}
              className="nom-tab relative flex min-w-0 cursor-pointer flex-col items-center gap-1 rounded-xl border-0 bg-transparent px-1 pb-3 pt-[13px] text-center [font-family:inherit] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#02665e]"
            >
              <span className="nom-node mb-1 shrink-0" aria-hidden="true"><Icon className="size-[18px]" /></span>
              <span className="flex flex-wrap items-center justify-center gap-1">
                <span className={on ? "text-sm font-bold leading-5 text-[#015c54]" : "text-sm font-semibold leading-5 text-slate-600"}>{label}</span>
                {badge && <span title="Compared with 30 nights in the same unit type, before extra fees" className="nom-saving rounded-full bg-emerald-50 px-1.5 text-[10.5px] font-bold leading-[18px] text-emerald-800 ring-1 ring-inset ring-emerald-200">{badge}<span className="sr-only"> compared with 30 nights in the same unit type, before extra fees</span></span>}
              </span>
              {price && (
                <span className="nom-price text-[12px] leading-4 tabular-nums text-slate-600">
                  <span className={on ? "font-semibold text-slate-900" : "font-medium"}>{price}</span> / {unit}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {saving > 0 && (
        <p className="m-0 break-words px-4 pt-2 text-center text-[11px] leading-4 text-slate-600">
          {monthly.wholePlace ? "Entire home" : monthly.room?.label || monthly.room?.code} · Monthly rent vs. 30 nights, before extra fees
        </p>
      )}

      {/* The body enters from the side that was chosen */}
      <div key={by} className="nom-body" style={{ animation: `${at ? "nom-in-right" : "nom-in-left"} 420ms ${SPRING} both` }}>
        {by === "night" ? children : (
          <>
            {options && options.length > 1 ? (
              // One unit type per lease: pick it first, then the card prices and reserves that type.
              <div className="grid gap-1.5 px-5 pt-4" role="radiogroup" aria-label="Unit type">
                {options.map((o) => {
                  const on = o.room?.code === monthly.room?.code;
                  const left = o.room?.monthly ?? 1;
                  return (
                    <button key={o.room?.code} type="button" role="radio" aria-checked={on} onClick={() => o.room && onPick?.(o.room.code)}
                      className={`flex w-full min-w-0 cursor-pointer items-center gap-2.5 rounded-xl border border-solid px-3 py-2.5 text-left transition [font-family:inherit] ${on ? "border-[#02665e] bg-[#02665e]/[0.05] ring-1 ring-[#02665e]" : "border-slate-200 bg-white hover:border-slate-300"}`}>
                      <span className={`grid size-4 shrink-0 place-items-center rounded-full ring-1 ring-inset ${on ? "bg-[#02665e] ring-[#02665e]" : "bg-white ring-slate-300"}`} aria-hidden>
                        {on ? <span className="size-1.5 rounded-full bg-white" /> : null}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className={`block truncate text-[13px] font-semibold ${on ? "text-[#015c54]" : "text-slate-800"}`}>{o.room?.label}</span>
                        <span className="block text-[11.5px] text-slate-500">{o.open === false ? "No move-in soon" : `${left} by the month`}</span>
                      </span>
                      <span className="shrink-0 text-[13px] font-bold tabular-nums text-slate-900">{amount(o.minimumLeasePrice?.monthlyRent ?? o.monthlyRent, monthly.currency)}</span>
                    </button>
                  );
                })}
              </div>
            ) : (
              <p className="m-0 flex items-center gap-2 px-5 pt-4 text-[12.5px] text-slate-600">
                <CalendarRange className="h-3.5 w-3.5 shrink-0 text-[#02665e]" aria-hidden />
                {monthly.wholePlace ? "The whole place, let by the month" : `${monthly.room?.label ?? "One room"}, let by the month`}
              </p>
            )}
            <LongStayRequestCard key={monthly.room?.code ?? "whole"} propertySlug={propertySlug} propertyTitle={propertyTitle} longStay={monthly} roomCode={monthly.room?.code ?? null} />
          </>
        )}
      </div>
    </div>
  );
}
