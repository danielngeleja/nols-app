"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowLeft, Loader2, Send } from "lucide-react";
import apiClient from "@/lib/apiClient";
import PageProblem from "@/components/ui/PageProblem";
import { Agree, CLAIM_TIME, ClaimLine, ClaimStay } from "@/components/owner-payouts/ClaimParts";
import { formatTzs } from "@/components/owner-payouts/shared";
import stay from "@/components/owner/owner-stay.module.css";
import css from "@/components/owner-payouts/claim.module.css";

type Booking = {
  bookingReference: string; status: string; guestName: string | null; guestPhone: string | null;
  checkIn: string; checkOut: string; ownerBaseAmount: number | null; property: { title: string } | null;
};
const invoiceHref = (reference: string) => `/owner/invoices/${encodeURIComponent(reference)}`;

export default function NewInvoicePage() {
  const params = useSearchParams();
  const reference = String(params?.get("booking") ?? params?.get("bookingId") ?? "").trim();
  const router = useRouter();
  const [booking, setBooking] = useState<Booking | null>(null);
  const [problem, setProblem] = useState<unknown>(null);
  const [trouble, setTrouble] = useState<string | null>(null);
  const [agreed, setAgreed] = useState(false);
  const [sending, setSending] = useState(false);
  const [now, setNow] = useState(() => Date.now());

  const load = useCallback(async (alive: () => boolean = () => true) => {
    if (!reference) return;
    setProblem(null);
    try {
      const [{ data }, claim] = await Promise.all([
        apiClient.get<Booking>(`/api/owner/bookings/${encodeURIComponent(reference)}`),
        apiClient.get<{ exists: boolean; invoiceReference: string | null }>(`/api/owner/invoices/for-booking/${encodeURIComponent(reference)}`).catch(() => null),
      ]);
      if (!alive()) return;
      // One invoice for each stay: an existing one opens instead.
      if (claim?.data.exists && claim.data.invoiceReference) { router.replace(invoiceHref(claim.data.invoiceReference)); return; }
      setNow(Date.now());
      setBooking(data);
    } catch (err) {
      if (alive()) setProblem(err ?? true);
    }
  }, [reference, router]);
  useEffect(() => {
    let here = true;
    void load(() => here);
    return () => { here = false; };
  }, [load]);

  // One press makes the invoice and sends it. Both calls are safe to repeat.
  const send = async () => {
    if (!agreed || sending) return;
    setSending(true);
    setTrouble(null);
    let made: string | null = null;
    try {
      const { data } = await apiClient.post<{ invoiceReference?: string }>("/api/owner/invoices/from-booking", { bookingReference: reference });
      if (!data?.invoiceReference) throw new Error();
      made = data.invoiceReference;
      await apiClient.post(`/api/owner/invoices/${encodeURIComponent(made)}/submit`);
      router.replace(`${invoiceHref(made)}?sent=1`);
    } catch (err: any) {
      const said = err?.response?.data;
      // Stays on the withdrawal flow are taken out on Payouts, not claimed by invoice.
      if (said?.code === "USE_WITHDRAW") { router.push("/owner/payouts"); return; }
      // Made but not sent: the invoice page has its own Send button.
      if (made) { router.replace(`${invoiceHref(made)}?unsent=1`); return; }
      if (said?.invoiceReference) { router.replace(invoiceHref(said.invoiceReference)); return; }
      setTrouble("Nothing was sent. Check your connection and try again.");
      setSending(false);
    }
  };

  if (!reference) return <PageProblem what="stay" title="Choose a stay first" note="Open a guest who is in the house, then create the invoice from there." kind="missing" back={{ href: "/owner/bookings/checked-in", label: "Guests in the house" }} />;
  if (problem) return <PageProblem what="booking" cause={problem} back={{ href: "/owner/bookings", label: "Bookings" }} onRetry={() => void load()} />;
  if (!booking) return <div className="w-full pb-6"><div className={stay.card} role="status" aria-label="Loading the stay"><div className={stay.wait}><i /><i /><i /></div></div></div>;

  const back = `/owner/bookings/checked-in/${encodeURIComponent(booking.bookingReference)}`;
  const ready = booking.status === "CHECKED_IN";
  return (
    <div className="w-full pb-6">
      <article className={stay.card}>
        <div className={stay.lineTop}><Link href={back} className={stay.back}><ArrowLeft aria-hidden /> Back to the stay</Link></div>
        <header className={css.head}>
          <div>
            <h1>Claim this payout</h1>
            <p>Check the stay below. One press creates your invoice and sends it to our team. {CLAIM_TIME}</p>
          </div>
          <div className={css.sum}><span>You receive</span><b>{formatTzs(booking.ownerBaseAmount)}</b></div>
        </header>
        <ClaimLine at={0} now={now} />
        <ClaimStay
          guest={booking.guestName} home={booking.property?.title} checkIn={booking.checkIn} checkOut={booking.checkOut} now={now}
          from={{ name: "You" }} to={{ name: "NoLSAF", note: "Dar es Salaam, Tanzania" }}
        />
        {!ready && <p className={css.note}>An invoice can only be created while the guest is checked in. <Link href={back}>Open the stay</Link></p>}
        {trouble && <p className={css.note} role="alert">{trouble}</p>}
        <footer className={stay.end}>
          <Agree on={agreed} onChange={setAgreed} disabled={!ready || sending} />
          <div className={stay.buttons}>
            <Link href={back} className={stay.ghost}>Cancel</Link>
            <button type="button" className={`${stay.go} ${css.off}`} disabled={!ready || !agreed || sending} onClick={() => void send()}>
              {sending ? <><Loader2 className={css.spin} aria-hidden /> Sending</> : <><Send aria-hidden /> Create and send to NoLSAF</>}
            </button>
          </div>
        </footer>
      </article>
    </div>
  );
}
