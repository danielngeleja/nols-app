import type { ReactNode } from "react";
import Image from "next/image";
import Link from "next/link";
import { ArrowRight, Check, CreditCard, Landmark, ReceiptText, Smartphone, type LucideIcon } from "lucide-react";
import { formatCountdown, type Channel } from "./methods";
import css from "./pay.module.css";

const WORDS: Record<Channel, { title: string; text: string; steps: [string, string] }> = {
  MNO: { title: "Look at your phone", text: "Enter your PIN on the request we sent, and stay on this page.", steps: ["Request sent", "Approve with your PIN"] },
  BANK: { title: "Your bank is confirming", text: "We sent your code to the bank. Stay on this page.", steps: ["Code sent", "Bank confirms"] },
  CARD: { title: "Checking your card", text: "Your bank is checking the card. It usually takes a few seconds. Stay on this page.", steps: ["Card given", "Bank checks"] },
};

/** While a payment waits for an answer: the time left stands around the thing that has to answer. */
export function Waiting({ channel, seconds, all, from, logo, sent, reference }: { channel: Channel; seconds: number; all: number; /** The number or bank that pays. */ from: string | null; logo: string | null; sent: boolean; reference: string | null }) {
  const Icon = channel === "MNO" ? Smartphone : channel === "BANK" ? Landmark : CreditCard, { title, text, steps } = WORDS[channel];
  return (
    <div className={css.waiting} role="status">
      <div className={css.ring}>
        <svg viewBox="0 0 160 160" aria-hidden><circle cx="80" cy="80" r="74" /><circle cx="80" cy="80" r="74" pathLength={100} style={{ strokeDashoffset: 100 - Math.max(0, Math.min(1, seconds / all)) * 100 }} /></svg>
        <span><Icon aria-hidden /><b aria-hidden>{formatCountdown(seconds)}</b></span>
      </div>
      <div>
        <h1>{sent ? title : "Sending your request"}</h1><p>{text}</p>
        {from ? <p className={css.from}>{logo ? <span className={css.logo}><Image src={logo} alt="" fill sizes="56px" /></span> : null}<b>{from}</b></p> : null}
        <ol><li data-done={sent || undefined} data-now={!sent || undefined}><i aria-hidden>{sent ? <Check /> : null}</i>{steps[0]}</li><li data-now={sent || undefined}><i aria-hidden />{steps[1]}</li><li><i aria-hidden />Booked</li></ol>
        {reference ? <small>Reference {reference}</small> : null}
      </div>
    </div>
  );
}

/** Paid: the code to show, what else came with it, and where to find it all again. */
export function Paid({ text, code, codeNote, children, main, other, small }: { text: string; code?: string | null; codeNote: string; children?: ReactNode; main: { href: string; label: string }; other?: { href: string; label: string } | null; small?: string | null }) {
  return (
    <div className={css.paid} role="status">
      <i aria-hidden><Check /></i>
      <h1>You are booked</h1><p>{text}</p>
      {code ? <div className={css.code}><small>{codeNote}</small><b>{code}</b></div> : null}
      {children}
      <div className={css.after} data-one={other ? undefined : ""}><Link href={main.href} data-main><ReceiptText aria-hidden />{main.label}</Link>{other ? <Link href={other.href}>{other.label}</Link> : null}</div>
      {small ? <small>{small}</small> : null}
    </div>
  );
}

/** Something that goes with a paid booking, one line with its own way in. */
export function Extra({ Icon, title, text, link }: { Icon: LucideIcon; title: string; text: string; link?: { href: string; label: string } | null }) {
  return <div className={css.entries}><i aria-hidden><Icon /></i><p><b>{title}</b>{text}</p>{link ? <Link href={link.href}>{link.label}<ArrowRight aria-hidden /></Link> : null}</div>;
}
