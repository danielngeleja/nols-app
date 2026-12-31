/*
 * How you pay. A long stay has two payees: NoLSAF takes the first payment, by card only
 * (api lib/longStay/payment.ts), and the landlord takes the rest by bank or mobile money, the only
 * ways the lease allows (api lib/longStay/listing.ts). Which of the two stays private until the lease.
 */
import Image from "next/image";
import { KeyRound, Landmark, PenLine, Wallet, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import css from "./payment-ways.module.css";

type Way = { name: string; logo?: string; /** The logo file has wide empty edges. */ crop?: boolean; Icon?: LucideIcon };
const CARDS: Way[] = [{ name: "Visa", logo: "/assets/visa_card.png" }, { name: "Mastercard", logo: "/assets/Mastercard_Logo.png" }];
const BANKS: Way[] = [{ name: "CRDB", logo: "/assets/NoLSAF_CRDB.png" }, { name: "NMB", logo: "/assets/NoLSAF_NMB.png", crop: true }];
const MOBILE: Way[] = [{ name: "M-Pesa", logo: "/assets/M-pesa.png" }, { name: "Mixx", logo: "/assets/mix%20by%20yas.png" }, { name: "Airtel", logo: "/assets/airtel_money.png" }, { name: "HaloPesa", logo: "/assets/halopesa.png" }];

function waysOf(mode: string): Way[] {
  const key = mode.toLowerCase().replace(/[^a-z]/g, "");
  if (key === "mobilemoney" || key === "momo") return MOBILE;
  if (key === "card" || key === "cards") return CARDS;
  // Every booking is paid on NoLSAF, so cash is never offered, even where an owner once ticked it.
  if (key.includes("cash")) return [];
  if (key === "banktransfer" || key === "bank") return BANKS;
  return [{ name: mode, Icon: Wallet }];
}

function Ways({ ways, label }: { ways: Way[]; label?: string }) {
  return (
    <ul className={css.ways} aria-label={label}>
      {ways.map(({ name, logo, crop, Icon = Wallet }) => <li key={name}><i aria-hidden>{logo ? <Image src={logo} alt="" width={40} height={28} data-crop={crop || undefined} /> : <Icon />}</i>{name}</li>)}
    </ul>
  );
}

export default function PaymentWays({ modes, longStay = false, className = "", children }: { modes: string[]; longStay?: boolean; className?: string; children?: ReactNode }) {
  const named = modes.flatMap(waysOf);
  const ways = [...new Map((named.length ? named : [...MOBILE, ...CARDS, ...BANKS]).map((way) => [way.name, way])).values()];
  return (
    <section aria-label="How you pay" className={`stay-edge ${css.card} ${className}`}>
      <h2>How you pay</h2>
      {longStay ? (
        <ol className={css.payees}>
          <li data-at="sign"><i aria-hidden><PenLine /></i><div><h3>First payment, to NoLSAF</h3><p>Here on NoLSAF, after you sign.</p><Ways ways={CARDS} /></div></li>
          <li data-at="keys"><i aria-hidden><KeyRound /></i><div><h3>The rest, to the landlord</h3><p>After you see the home, by bank or mobile money. Your lease says which.</p><Ways label="Bank" ways={[...BANKS, { name: "Other bank", Icon: Landmark }]} /><Ways label="Mobile money" ways={MOBILE} /></div></li>
        </ol>
      ) : <Ways ways={ways} />}
      {children}
    </section>
  );
}
