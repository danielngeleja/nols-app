"use client";

import Image from "next/image";
import Link from "next/link";
import { CircleAlert, Clock3, CreditCard, House, Landmark, Smartphone } from "lucide-react";
import BankPay from "./BankPay";
import MobileMoney from "./MobileMoney";
import PayButton from "./PayButton";
import { Waiting } from "./States";
import { BANK_PROVIDERS, CARDS, type Channel, type PaymentStatus } from "./methods";
import type { PayFields } from "./usePayFields";
import css from "./pay.module.css";

const WAYS = [{ id: "MNO", label: "Mobile money", Icon: Smartphone }, { id: "BANK", label: "Bank", Icon: Landmark }, { id: "CARD", label: "Card", Icon: CreditCard }] as const;

/** The waiting view for whichever way was used. */
export function PayWaiting({ fields, seconds, all, reference, fallback }: { fields: PayFields; seconds: number; all: number; reference: string | null; /** The guest's own number, when none was typed. */ fallback: string | null }) {
  const { channel, wallet, phone, bankCode } = fields, bank = BANK_PROVIDERS.find((b) => b.code === bankCode);
  return <Waiting channel={channel} seconds={seconds} all={all} sent={channel === "CARD" || Boolean(reference)} reference={reference}
    from={channel === "MNO" ? phone || fallback : channel === "BANK" ? bank?.name ?? null : "Visa or Mastercard"} logo={channel === "MNO" ? wallet?.icon ?? null : channel === "BANK" ? bank?.logo ?? null : null} />;
}

/** Every way to pay, one problem at most, and one button. */
export default function PayForm({ fields, status, error, blocked, busy, wait, amount, suggested, bookings, onChannel, onPhone, onPay }: {
  fields: PayFields; status: PaymentStatus; error: string | null; /** Something else has to happen first. */ blocked: boolean; busy: boolean; wait: number; amount: string; suggested: string | null;
  /** Where a guest who already approved can look before paying again. */ bookings: { href: string; label: string }; onChannel: (channel: Channel) => void; onPhone: (phone: string) => void; onPay: Record<Channel, () => void>;
}) {
  const { channel, isOpen, checking, cardOnly } = fields, late = status === "timeout", failed = status === "failed";
  const disabled = busy || wait > 0 || blocked, retry = failed || late, same = { disabled, retry, wait, amount, enabled: isOpen, checking, busy };
  return (
    <>
      <h1>{cardOnly ? "Pay by card" : "How would you like to pay?"}</h1>
      {failed || late || error || fields.gatesFailed ? (
        <div className={css.note} data-late={late || undefined} role="alert">
          {late ? <Clock3 aria-hidden /> : <CircleAlert aria-hidden />}
          <p>
            {late ? <><b>Not confirmed yet</b>{channel === "MNO" ? "Did you miss the request? Send it again. If you already approved it, look" : "If you already approved it, look"} in <Link href={bookings.href}>{bookings.label}</Link> before you pay again.</>
              : failed ? <><b>{channel === "CARD" ? "The card payment did not go through" : "The payment did not go through"}</b>{error ? `${error} ` : ""}Your booking is saved.</>
              : error ?? "We could not check which ways to pay are open. Refresh the page and try again."}
          </p>
        </div>
      ) : null}
      {cardOnly ? null : (
        <div className={css.tabs} role="radiogroup" aria-label="How to pay">
          {WAYS.map(({ id, label, Icon }) => { const open = id !== "CARD" || isOpen("CARD"); return <button key={id} type="button" role="radio" aria-checked={channel === id} disabled={!open} title={open ? undefined : fields.whyShut(id)} onClick={() => { if (id !== channel) onChannel(id); }}><Icon aria-hidden /><span>{label}{open || checking ? null : <small>Not open now</small>}</span></button>; })}
        </div>
      )}
      <div className={css.form} key={channel}>
        {channel === "MNO" ? (
          <MobileMoney {...same} wallet={fields.wallet} phone={fields.phone} moved={fields.moved} suggested={suggested} onWallet={(w) => fields.pickWallet(w)} onPhone={onPhone} onMoved={fields.setMoved} onPay={onPay.MNO} />
        ) : channel === "BANK" ? (
          <BankPay {...same} code={fields.bankCode} values={fields.bank} onBank={fields.setBankCode} onChange={fields.changeBank} onPay={onPay.BANK} />
        ) : (
          <>
            <ul className={css.cards} aria-label="Cards we accept">{CARDS.map((card) => <li key={card.name}><span className={css.logo}><Image src={card.logo} alt="" fill sizes="90px" /></span><b>{card.name}</b></li>)}</ul>
            <ol className={css.trip}><li><i aria-hidden><CreditCard /></i><b>Card page</b><span>Type your card there</span></li><li><i aria-hidden><Landmark /></i><b>Your bank</b><span>{cardOnly ? "Converts and approves" : "Approves it"}</span></li><li><i aria-hidden><House /></i><b>Back here</b><span>Booked</span></li></ol>
            <PayButton amount={amount} verb="Continue," ready={!disabled && isOpen("CARD")} retry={retry} busy={busy ? "Opening the card page" : null} wait={wait} next={isOpen("CARD") || checking ? "NoLSAF never sees your card number." : fields.whyShut("CARD")} onPay={onPay.CARD} />
          </>
        )}
      </div>
      <p className={css.terms}>By paying you agree to the <Link href="/cancellation-policy" target="_blank" rel="noopener noreferrer">Cancellation policy</Link>, <Link href="/help/refunds" target="_blank" rel="noopener noreferrer">Refunds</Link> and <Link href="/terms" target="_blank" rel="noopener noreferrer">Booking terms</Link>.</p>
    </>
  );
}
