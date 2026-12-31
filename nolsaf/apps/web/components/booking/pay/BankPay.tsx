"use client";

import Image from "next/image";
import { Check, CreditCard, KeyRound, Smartphone } from "lucide-react";
import { BANK_OTP_STEPS, BANK_PROVIDERS } from "./methods";
import PayButton from "./PayButton";
import css from "./pay.module.css";

type Values = { account: string; phone: string; otp: string };

/** Three stops on one line: the bank, the code from its menu, the details. */
export default function BankPay({ code, values, enabled, checking, disabled, retry, busy, wait, amount, onBank, onChange, onPay }: {
  code: string; values: Values; enabled: (id: string) => boolean; checking: boolean; disabled: boolean; retry: boolean; busy: boolean; wait: number; amount: string;
  onBank: (code: string) => void; onChange: (change: Partial<Values>) => void; onPay: () => void;
}) {
  const bank = BANK_PROVIDERS.find((b) => b.code === code && enabled(`BANK_${b.code}`)) ?? null;
  const ready = Boolean(bank && values.account.trim() && values.phone.trim() && values.otp.trim());
  const next = !bank ? "Choose your bank" : !values.account.trim() ? "Enter your account number" : !values.phone.trim() ? "Enter your SIM banking number" : !values.otp.trim() ? "Enter the code from your bank" : `Pays from your ${bank.name} account`;
  return (
    <>
      <ol className={css.steps}>
        <li data-done={bank ? "" : undefined}>
          <i aria-hidden>{bank ? <Check /> : 1}</i><h3>Your bank</h3>
          <div className={css.banks} role="radiogroup" aria-label="Bank">
            {BANK_PROVIDERS.map((b) => {
              const on = enabled(`BANK_${b.code}`), chosen = on && code === b.code;
              return <button key={b.code} type="button" role="radio" aria-checked={chosen} disabled={!on} onClick={() => onBank(b.code)}><span className={css.logo}><Image src={b.logo} alt="" fill sizes="90px" /></span><b>{b.name}</b>{on || checking ? null : <small>Not open now</small>}{chosen ? <i aria-hidden><Check /></i> : null}</button>;
            })}
          </div>
        </li>
        <li data-off={bank ? undefined : ""} data-done={values.otp.trim() ? "" : undefined}>
          <i aria-hidden>{values.otp.trim() ? <Check /> : 2}</i><h3>Get a code from your bank</h3>
          {bank ? <ol className={css.dial}>{BANK_OTP_STEPS[bank.code].map((step) => <li key={step}><span>{step.split(/(\*[\d*]+#)/g).map((p, n) => (/^\*[\d*]+#$/.test(p) ? <a key={n} href={`tel:${encodeURIComponent(p)}`} title="Tap to dial on your phone">{p}</a> : p))}</span></li>)}</ol> : <p>Dial it on the phone you use for SIM banking</p>}
        </li>
        <li data-off={bank ? undefined : ""} data-done={ready ? "" : undefined}>
          <i aria-hidden>{ready ? <Check /> : 3}</i><h3>Enter the same details</h3>
          <div className={css.pair}>
            <label className={css.field}><span>Account number</span><CreditCard aria-hidden /><input data-field-focus="" type="text" inputMode="numeric" value={values.account} maxLength={30} disabled={!bank} placeholder="0152XXXXXXXX" onChange={(e) => onChange({ account: e.target.value })} /></label>
            <label className={css.field}><span>SIM banking number</span><Smartphone aria-hidden /><input data-field-focus="" type="tel" inputMode="tel" value={values.phone} maxLength={16} disabled={!bank} placeholder="07XX XXX XXX" onChange={(e) => onChange({ phone: e.target.value.replace(/[^\d+\s]/g, "") })} /></label>
          </div>
          <label className={css.field}><span>Bank code<em>NoLSAF does not send it</em></span><KeyRound aria-hidden /><input data-field-focus="" type="text" inputMode="numeric" autoComplete="one-time-code" value={values.otp} maxLength={50} disabled={!bank} placeholder="The code you just got" onChange={(e) => onChange({ otp: e.target.value })} /></label>
        </li>
      </ol>
      <PayButton amount={amount} next={next} ready={!disabled && ready} retry={retry} busy={busy ? "Checking with your bank" : null} wait={wait} onPay={onPay} />
    </>
  );
}
