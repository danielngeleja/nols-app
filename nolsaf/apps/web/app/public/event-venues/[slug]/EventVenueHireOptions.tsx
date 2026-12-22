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
      <h2 id="venue-packages" className="m-0 scroll-mt-24 text-2xl font-semibold tracking-tight text-slate-900">Hire options</h2>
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
                {(() => {
                  const charges = [
                    { tone: "hire", name: "Venue hire", value: clientPrice, amount: tsh(clientPrice), note: "Includes the NoLSAF service fee" },
                    ...(cleaning > 0 ? [{ tone: "cleaning", name: "Cleaning", value: cleaning, amount: tsh(cleaning), note: "After the event" }] : []),
                    {
                      tone: "deposit",
                      name: "Refundable deposit",
                      value: deposit ?? 0,
                      amount: deposit == null ? "To confirm" : deposit === 0 ? "None" : tsh(deposit),
                      note: deposit ? "Returned once the venue is checked" : "Held against damage",
                    },
                  ];
                  const totalText = total == null ? "To confirm" : tsh(total);
                  return (
                    <>
                      {/* Wide screens: one bar split by each charge's share, and a legend row ending in the total */}
                      <div className={styles.costSplit}>
                        <div className={styles.costBar} aria-hidden>
                          {charges.filter(c => c.value > 0).map(c => (
                            <span key={c.tone} data-tone={c.tone} style={{ flexGrow: c.value }} />
                          ))}
                        </div>
                        <dl className={styles.costLegend}>
                          {charges.map(c => (
                            <div key={c.tone} data-tone={c.tone}>
                              <dt><span className={styles.costSwatch} aria-hidden />{c.name}</dt>
                              <dd>{c.amount}</dd>
                            </div>
                          ))}
                          <div data-tone="total">
                            <dt>Total at checkout</dt>
                            <dd>{totalText}</dd>
                          </div>
                        </dl>
                        <p className={styles.costFootnote}>
                          Venue hire includes the NoLSAF service fee.{deposit ? " The deposit is returned once the venue is checked." : ""}
                        </p>
                      </div>

                      {/* Narrow screens: the vertical step line, ending at the total */}
                      <ol className={styles.packageCosts}>
                        {[...charges, { tone: "total", name: "Total at checkout", amount: totalText, note: "Due at checkout" }].map(step => (
                          <li key={step.tone} data-tone={step.tone}>
                            <span className={styles.costDot} aria-hidden />
                            <span className={styles.costName}>{step.name}</span>
                            <span className={styles.costAmount}>{step.amount}</span>
                            <span className={styles.costNote}>{step.note}</span>
                          </li>
                        ))}
                      </ol>
                    </>
                  );
                })()}
              </details>
            </li>
          );
        })}
      </ul>

    </section>
  );
}
