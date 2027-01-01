"use client";

/*
 * The lease as three moments in the tenant's life, like the customer app: signing,
 * the keys, living there. The month blocks take the colour of the moment that pays them.
 */
import type { CSSProperties } from "react";
import { House, KeyRound, PenLine } from "lucide-react";
import { leaseSummary, type LeasePrice } from "./leaseSummary";
import css from "./request-card.module.css";

export function money(value: number, currency: string) {
  return `${currency === "TZS" ? "TSh" : currency} ${value.toLocaleString("en-US", { maximumFractionDigits: currency === "TZS" ? 0 : 2 })}`;
}
const many = (n: number) => `${n} month${n === 1 ? "" : "s"}`;

export default function LeasePayments({ price, months, currency, listedRent, depositMonths, customDepositAmount, discount }: {
  price: LeasePrice; months: number; currency: string; listedRent: number; depositMonths: number; customDepositAmount?: number | null; discount?: number;
}) {
  const plan = leaseSummary(price, currency, listedRent, months, depositMonths, customDepositAmount);
  const format = (value: number) => money(value, currency);
  const prepaid = Math.min(months, Math.max(1, price.upfrontMonths)), later = months - prepaid;
  const moments = [
    { key: "sign", Icon: PenLine, title: "You sign", amount: format(price.bookingAmount), to: "To NoLSAF",
      lines: [["First month", format(price.monthlyRent)], ["Service fee", format(price.tenantFee)]] },
    { key: "keys", Icon: KeyRound, title: "You get the keys", amount: plan.atMoveIn ? format(plan.atMoveIn) : "Nothing to pay", to: plan.atMoveIn ? "To the landlord, after you see the home" : "You see the home, then move in",
      lines: [...(price.balanceDue ? [[prepaid > 1 ? `Rent for ${prepaid - 1} more month${prepaid === 2 ? "" : "s"}` : "Remaining rent", format(price.balanceDue)]] : []), ["Deposit", plan.deposit ? format(plan.deposit) : "None"]] },
    { key: "live", Icon: House, title: "You live there", amount: later > 0 ? format(price.monthlyRent) : "Nothing to pay", to: later > 0 ? `Each month, for the other ${many(later)}` : `All ${many(months)} are paid`, lines: [] },
  ];
  return (
    <div className={css.plan}>
      <div className={css.span}>
        <p><b>{many(months)}</b><strong>{format(plan.termRent)}</strong></p>
        {plan.saved > 0 ? <p className={css.saved}>You save {format(plan.saved)}{discount ? ` (${discount}%)` : ""}</p> : null}
        <div className={css.months} style={{ "--across": Math.min(months, 12) } as CSSProperties} role="img" aria-label={`Month 1 is paid at signing${prepaid > 1 ? `, ${many(prepaid - 1)} with the keys` : ""}${later > 0 ? `, ${many(later)} while you live there` : ""}`}>
          {Array.from({ length: months }, (_, i) => <span key={i} data-paid={i < 1 ? "sign" : i < prepaid ? "keys" : "live"} style={{ "--i": i } as CSSProperties}>{i + 1}</span>)}
        </div>
      </div>
      <ol className={css.moments}>
        {moments.map(({ key, Icon, title, amount, to, lines }) => (
          <li key={key} data-at={key} data-paid={(key === "live" && !later) || undefined}>
            <i aria-hidden><Icon /></i>
            <div>
              <p className={css.moment}><b>{title}</b><strong>{amount}</strong></p>
              <p className={css.to}>{to}</p>
              {lines.length ? <dl>{lines.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl> : null}
            </div>
          </li>
        ))}
      </ol>
      <p className={css.total}><span>Total to move in</span><strong>{format(plan.throughMoveIn)}</strong></p>
    </div>
  );
}
