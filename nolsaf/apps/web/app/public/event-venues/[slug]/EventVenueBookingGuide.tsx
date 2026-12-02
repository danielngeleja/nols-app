import Link from "next/link";
import { ChevronDown, ReceiptText, ShieldCheck, Undo2, Wallet, WalletCards } from "lucide-react";
import styles from "./event-venue-details.module.css";

const bookingSteps = [
  {
    Icon: WalletCards,
    title: "Confirm and pay",
    description: "Pay in TSh after the owner confirms your slot.",
  },
  {
    Icon: Wallet,
    title: "Deposit held",
    description: "NoLSAF keeps any deposit separate from the hire fee.",
  },
  {
    Icon: Undo2,
    title: "Deposit return",
    description: "The refundable balance is returned after the claim window and any review.",
  },
];

export default function EventVenueBookingGuide({ hasMultiDayRates }: { hasMultiDayRates: boolean }) {
  return (
    <section aria-labelledby="nolsaf-booking-guide" className="min-w-0 lg:col-span-2">
      <h2 id="nolsaf-booking-guide" className="m-0 mb-3 flex items-center gap-2 text-2xl font-semibold tracking-tight text-slate-900">
        <ShieldCheck className="h-5 w-5 shrink-0 text-[#02665e]" aria-hidden />
        What NoLSAF offers
      </h2>
      <div className={styles.bookingGuide}>
        <ol aria-label="How event payments work" className={styles.bookingGuideFlow}>
          {bookingSteps.map(({ Icon, title, description }) => (
            <li key={title} className={styles.bookingGuideStep}>
              <span className={styles.bookingGuideDetailIcon}><Icon className="h-5 w-5" aria-hidden /></span>
              <div>
                <h3>{title}</h3>
                <p>{description}</p>
              </div>
            </li>
          ))}
        </ol>
        <div className={styles.bookingGuideFooter}>
          <details className={styles.bookingGuidePolicy}>
            <summary>Payment and protection details <ChevronDown className="h-4 w-4 shrink-0" aria-hidden /></summary>
            <ul>
              <li>Review hire, cleaning and any deposit before you pay using the options shown at checkout.</li>
              <li>The owner has <strong>48 hours after the event</strong> to report damage. You can respond before NoLSAF reviews the claim.</li>
              <li>Use your booking to request a cancellation, report an issue or print your verified payment confirmation. Track approved refunds under <strong>Payments &amp; deposits</strong>.</li>
              {hasMultiDayRates && <li>For consecutive days, use the published total above and confirm date availability with NoLSAF.</li>}
            </ul>
          </details>
          <Link href="/account/event-requests?tab=bookings" className={styles.bookingGuideLink}><ReceiptText className="h-4 w-4 shrink-0" aria-hidden />My event bookings</Link>
        </div>
      </div>
    </section>
  );
}
