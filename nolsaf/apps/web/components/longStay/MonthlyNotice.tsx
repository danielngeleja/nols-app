"use client";

/** A short answer in place of the monthly window: why it cannot open here. A small card, on a phone too. */
import { Building, Building2, CalendarRange, Hotel, House, MoonStar, TreePalm, Warehouse, X, type LucideIcon } from "lucide-react";
import pay from "@/components/owner-payouts/owner-payouts.module.css";
import css from "./monthly-notice.module.css";

const HOMES: Array<[string, LucideIcon]> = [["House", House], ["Apartment", Building2], ["Condo", Building], ["Villa", TreePalm], ["Townhouse", Hotel], ["Bungalow", Warehouse]];

export default function MonthlyNotice({ title, says, wrongType, onRetry, onClose }: { title: string; says: string; wrongType?: boolean; /** Set when it only failed to load. */ onRetry?: () => void; onClose: () => void }) {
  return (
    <div className={css.card}>
      <button type="button" className={css.close} onClick={onClose} aria-label="Close"><X aria-hidden /></button>
      <i aria-hidden>{wrongType ? <MoonStar /> : <CalendarRange />}</i>
      <p className={css.place}>{title}</p>
      <h2 id="monthly-addon-title">{wrongType ? "This one stays nightly" : onRetry ? "This did not load" : "Not open for you yet"}</h2>
      <p role="status">{wrongType ? "Only these homes can also rent by the month." : says}</p>
      {wrongType ? <ul>{HOMES.map(([name, Icon]) => <li key={name}><Icon aria-hidden />{name}</li>)}</ul> : null}
      <footer><button type="button" className={onRetry ? pay.ghost : pay.go} onClick={onClose}>{onRetry ? "Close" : "Got it"}</button>{onRetry ? <button type="button" className={pay.go} onClick={onRetry}>Try again</button> : null}</footer>
    </div>
  );
}
