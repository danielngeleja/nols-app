/* Nights or months for a home let both ways, and what the same 30 nights cost each way. */
import { CalendarDays, Moon } from "lucide-react";
import { money } from "./LeasePayments";
import { monthlySavingsPercent } from "./leaseSummary";
import css from "./stay-switch.module.css";

export default function StaySwitch({ by, onChange, nightly, sameHomeNightly, monthlyRent, currency, className = "" }: {
  by: "month" | "night"; onChange: (value: "month" | "night") => void;
  nightly: number | null;
  /** The nightly price of the very home let by the month; without it nothing is compared. */
  sameHomeNightly: number | null;
  monthlyRent: number; currency: string; className?: string;
}) {
  const saving = monthlySavingsPercent(sameHomeNightly, monthlyRent, currency), thirty = Math.round(sameHomeNightly ?? 0) * 30;
  const ways = [
    { key: "night" as const, name: "Nightly", Icon: Moon, price: nightly ? money(nightly, "TZS") : null, per: "a night" },
    { key: "month" as const, name: "Monthly", Icon: CalendarDays, price: monthlyRent > 0 ? money(monthlyRent, currency) : null, per: "a month" },
  ];
  return (
    <section aria-label="How you stay" className={`stay-edge ${css.box} ${className}`}>
      <div className={css.ways} role="group" aria-label="Nightly or monthly">
        {ways.map(({ key, name, Icon, price, per }) => (
          <button key={key} type="button" aria-pressed={by === key} onClick={() => onChange(key)}>
            <i><Icon aria-hidden /></i>
            <span><b>{name}</b>{price ? <strong>{price}</strong> : null}<small>{per}</small></span>
          </button>
        ))}
        <em className={css.under} data-month={by === "month" || undefined} aria-hidden />
      </div>
      {saving > 0 ? (
        <div className={css.compare}>
          <p data-way="night"><span>30 nights</span><i aria-hidden /><b>{money(thirty, "TZS")}</b></p>
          <p data-way="month"><span>1 month</span><i aria-hidden><u style={{ width: `${Math.max(4, Math.round(monthlyRent / thirty * 100))}%` }} /></i><b>{money(monthlyRent, currency)}</b></p>
          <p className={css.less}><b>{saving}% less</b> than 30 nights, before extra fees</p>
        </div>
      ) : null}
    </section>
  );
}
