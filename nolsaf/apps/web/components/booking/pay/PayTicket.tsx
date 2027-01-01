"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Check, House, Lock, Wallet, type LucideIcon } from "lucide-react";
import { ticketArrive } from "@/components/booking/TicketLoader";
import BrandMark from "@/components/BrandMark";
import type { PaymentStatus } from "./methods";
import css from "./pay.module.css";

/** The frame of a payment page: a slim bar of its own instead of the site's menu. */
export function PayPage({ back, children }: { /** Where back leads, when it is not the page before. */ back?: string; children: ReactNode }) {
  const router = useRouter();
  return (
    <main className={css.page}>
      <header className={css.bar}>
        <div className="public-container">
          {back ? <Link href={back} aria-label="Go back" className={css.back}><ArrowLeft aria-hidden /></Link> : <button type="button" onClick={() => router.back()} aria-label="Go back" className={css.back}><ArrowLeft aria-hidden /></button>}
          <Link href="/public" aria-label="NoLSAF home"><BrandMark size={26} /><b>NoLSAF</b></Link>
          <span><Lock aria-hidden /><em>Secure<i> payment</i></em></span>
        </div>
      </header>
      {children}
    </main>
  );
}

const NOW: Record<PaymentStatus, [string, string]> = { idle: ["Payment", "now"], pending: ["Paying", "wait"], failed: ["Payment", "bad"], timeout: ["Payment", "late"], success: ["Paid", "done"] };

/** One ticket: the line of stops and what to do on the white part, the bill on the green part. */
export default function PayTicket({ first, status, bill, label: name = "Payment", children }: { first: { label: string; Icon: LucideIcon; /** It cannot be booked any more. */ gone?: boolean; /** Still being filled in, so paying comes after it. */ now?: boolean }; label?: string; status: PaymentStatus; bill: ReactNode; children: ReactNode }) {
  const [label, state] = NOW[status], paid = status === "success";
  const stops = [{ label: first.label, Icon: first.Icon, state: first.gone ? "bad" : first.now ? "now" : "done" }, { label, Icon: Wallet, state: first.gone || first.now ? "" : state }, { label: "Booked", Icon: House, state: paid ? "done" : "" }];
  return (
    <div className={`public-container ${css.hall} ${ticketArrive}`}>
      <div className={css.ticket}>
        <section className={css.pay} aria-label={name}>
          <ol className={css.way}>{stops.map((stop) => <li key={stop.label} data-state={stop.state || undefined} aria-current={stop.state && stop.state !== "done" ? "step" : undefined}><i aria-hidden>{stop.state === "done" ? <Check /> : <stop.Icon />}</i><b>{stop.label}</b></li>)}</ol>
          {children}
        </section>
        {bill}
      </div>
    </div>
  );
}
