import Link from "next/link";
import { CalendarDays, ChevronDown, Clock3, Moon, Sun } from "lucide-react";
import { tsh } from "@/components/events/eventHireTypes";
import { eventVenueCheckoutTotal, eventVenueRequestHref, type PublicEventHire } from "@/lib/publicEventVenue";
import styles from "./event-venue-details.module.css";

const hireOptions = {
  HALF_DAY: { title: "Half day", duration: "Up to 5 hours", Icon: Clock3 },
  FULL_DAY: { title: "Full day", duration: "The whole event window", Icon: Sun },
  EVENING: { title: "Evening", duration: "From 5:00 PM, up to 6 hours", Icon: Moon },
};

export default function EventVenueHireOptions({ packages, cleaningFee, venueSlug, canRequest }: Pick<PublicEventHire, "packages" | "cleaningFee"> & {
  venueSlug: string;
  canRequest: boolean;
}) {
  if (packages.length === 0) return null;

  const cleaning = cleaningFee ?? 0;
  return (
    <section aria-labelledby="venue-packages" className={styles.packageSection}>
      <h2 id="venue-packages" className="m-0 text-2xl font-semibold tracking-tight text-slate-900">Hire options</h2>
      <p className="m-0 mt-1 text-sm leading-5 text-slate-600">Venue hire includes the NoLSAF service fee.</p>

      <ul className={styles.packageList}>
        {packages.map(({ key, clientPrice, deposit }) => {
          const { title, duration, Icon } = hireOptions[key];
          const total = eventVenueCheckoutTotal(clientPrice, cleaning, deposit);

          return (
            <li key={key} className={styles.packageRow}>
              <div className={styles.packageSummary}>
                <header className={styles.packageHeading}>
                  <span className={styles.packageIcon}><Icon className="h-5 w-5" aria-hidden /></span>
                  <div className="min-w-0">
                    <h3 className="m-0 text-base font-semibold leading-5 text-slate-900">{title}</h3>
                    <p className="m-0 mt-0.5 text-sm leading-5 text-slate-600">{duration}</p>
                  </div>
                </header>
                <dl className={styles.packageTotal}>
                  <dt>Total at checkout</dt>
                  <dd>{total == null ? "To confirm" : tsh(total)}</dd>
                </dl>
                {canRequest && total != null && (
                  <Link href={eventVenueRequestHref(venueSlug, key)} className={styles.packageBook}>
                    <CalendarDays className="h-4 w-4 shrink-0" aria-hidden /> Book {title.toLowerCase()}
                  </Link>
                )}
              </div>
              <details className={styles.packageBreakdown}>
                <summary aria-label={`${title} price breakdown`}>Price breakdown <ChevronDown className="h-4 w-4 shrink-0" aria-hidden /></summary>
                <dl className={styles.packageCosts}>
                  <div><dt>Venue hire</dt><dd>{tsh(clientPrice)}</dd></div>
                  {cleaning > 0 && <div><dt>Cleaning</dt><dd>{tsh(cleaning)}</dd></div>}
                  <div><dt>Refundable deposit</dt><dd>{deposit == null ? "To confirm" : deposit === 0 ? "None" : tsh(deposit)}</dd></div>
                </dl>
              </details>
            </li>
          );
        })}
      </ul>

    </section>
  );
}
