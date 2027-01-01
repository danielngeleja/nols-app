"use client";

import Image from "next/image";
import { Check, CircleAlert, Smartphone } from "lucide-react";
import { tzSubscriberDigits } from "@/lib/tzMobileNetworks";
import { isFullPhone, numberFits, PAYMENT_METHODS, walletOfNumber, type PaymentMethod } from "./methods";
import PayButton from "./PayButton";
import css from "./pay.module.css";

/** A wallet and its number. Typing the number picks its wallet, and the two are checked against each other. */
export default function MobileMoney({ wallet, phone, moved, suggested, enabled, checking, disabled, retry, busy, wait, amount, onWallet, onPhone, onMoved, onPay }: {
  wallet: PaymentMethod | null; phone: string; /** The guest said this number moved to the chosen network. */ moved: boolean; /** The guest's own number, offered with one tap. */ suggested: string | null;
  enabled: (id: string) => boolean; checking: boolean; disabled: boolean; retry: boolean; busy: boolean; wait: number; amount: string;
  onWallet: (wallet: PaymentMethod) => void; onPhone: (phone: string) => void; onMoved: (moved: boolean) => void; onPay: () => void;
}) {
  const typed = phone.replace(/\D/g, "").replace(/^(255|0)/, "").length, full = isFullPhone(phone), fits = numberFits(wallet, phone), blocked = fits !== "OK" && !moved;
  const other = fits === "OTHER" ? walletOfNumber(phone) : null, otherOn = Boolean(other && enabled(other.id));
  const next = !wallet ? "Choose your wallet, or type its number" : !full ? (typed > 9 ? "That number is too long" : typed ? `${9 - Math.min(typed, 9)} more ${typed === 8 ? "digit" : "digits"}` : "Enter the number that pays") : blocked ? "Check that the wallet and the number match" : `We send a request to this ${wallet.name} number. You approve it with your PIN.`;
  return (
    <>
      <div className={css.wallets} role="radiogroup" aria-label="Mobile money wallet">
        {PAYMENT_METHODS.map((method) => {
          const on = enabled(method.id), chosen = on && wallet?.id === method.id;
          return (
            <button key={method.id} type="button" role="radio" aria-checked={chosen} disabled={!on} onClick={() => onWallet(method)}>
              <span className={css.logo}><Image src={method.icon} alt="" fill sizes="80px" /></span>
              <b>{method.name}</b>{on || checking ? null : <small>Not open now</small>}
              {chosen ? <i aria-hidden><Check /></i> : null}
            </button>
          );
        })}
      </div>
      <label className={css.field} data-state={blocked || typed > 9 ? "bad" : full ? "good" : undefined}>
        <span>{wallet ? `${wallet.name} number` : "Phone number that pays"}</span>
        <Smartphone aria-hidden />
        <input data-field-focus="" type="tel" inputMode="tel" autoComplete="tel" value={phone} maxLength={16} placeholder="07XX XXX XXX" aria-invalid={Boolean(typed) && (blocked || typed > 9)} onChange={(e) => onPhone(e.target.value.replace(/[^\d+\s]/g, ""))} />
        {full && !blocked ? <i aria-hidden><Check /></i> : null}
      </label>
      {!phone && suggested ? <button type="button" className={css.mine} onClick={() => onPhone(suggested)}>Use my number, {suggested}</button> : null}
      {fits !== "OK" && wallet ? (moved ? (
        <p className={css.moved} role="status"><Check aria-hidden /><span>Paying with {wallet.name}. You said this number moved networks.</span><button type="button" onClick={() => onMoved(false)}>Undo</button></p>
      ) : (
        <div className={css.clash} role="alert">
          <CircleAlert aria-hidden />
          <p><b>{other ? `This is ${/^[AEIOU]/.test(other.networkName ?? "") ? "an" : "a"} ${other.networkName} number` : `0${tzSubscriberDigits(phone).slice(0, 2)} is not a ${wallet.name} number`}</b>{other ? `A ${wallet.name} request will not reach it.` : "Check the number, or choose the wallet it belongs to."}</p>
          <div>
            {other ? <button type="button" data-main disabled={!otherOn} onClick={() => onWallet(other)}>{otherOn ? `Pay with ${other.name}` : `${other.name} is not open now`}</button> : null}
            <button type="button" onClick={() => onMoved(true)}>My number moved to {wallet.networkName}</button>
          </div>
        </div>
      )) : null}
      <PayButton amount={amount} next={next} ready={!disabled && Boolean(wallet) && full && !blocked} retry={retry} busy={busy ? "Sending the request" : null} wait={wait} onPay={onPay} />
    </>
  );
}
