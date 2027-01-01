import { convertFromTzs, formatCurrency, useCurrency } from "../../currency";
import { money } from "../../events/eventWords";

/** Prices in the guest's own currency as a guide; `charged` is what is really paid, when that is another one. */
export function useGuidePrice() {
  const { currency, tzsPerUnit } = useCurrency();
  const own = (amount: number, kept: string) => (kept === "TZS" ? money(amount) : `${kept} ${amount.toLocaleString("en-US", { maximumFractionDigits: 2 })}`);
  const guide = (amount: number, kept: string) => {
    const other = kept === "TZS" && currency !== "TZS" ? convertFromTzs(amount, currency, tzsPerUnit) : null;
    return other == null ? null : formatCurrency(other, currency);
  };
  return {
    price: (amount: number, kept = "TZS") => guide(amount, kept) ?? own(amount, kept),
    charged: (amount: number, kept = "TZS") => (guide(amount, kept) ? own(amount, kept) : null)
  };
}
