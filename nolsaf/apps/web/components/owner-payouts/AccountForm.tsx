"use client";

import { useCallback, useEffect, useState } from "react";
import { BadgeCheck, Check, Hash, Landmark, Loader2, Smartphone, UserCheck } from "lucide-react";
import apiClient from "@/lib/apiClient";
import { TZ_MOBILE_PREFIXES } from "@/lib/tzMobileNetworks";
import {
  PayoutLogo,
  canonicalPayoutProvider,
  payoutProviders,
  tanzaniaWalletSubscriberDigits,
  toTanzaniaWalletNumber,
  type PayoutPreferenceValue,
} from "@/components/SecurePayoutPreferenceCard";
import look from "./owner-payouts.module.css";
import css from "./payout-account.module.css";

type Props = {
  value: PayoutPreferenceValue;
  busy: boolean;
  /** Enough is filled in for the provider to look the account up. */
  ready: boolean;
  /** The account typed is the one already saved. */
  same: boolean;
  error: string | null;
  /** The name the provider gave back, once checked. */
  holder?: string;
  onChange: (patch: Partial<PayoutPreferenceValue>) => void;
  onCheck: () => void;
  onSave: () => void;
};

/** One line, three stops: where the money goes, which number, whose name is on it. */
export default function AccountForm({ value, busy, ready, same, error, holder, onChange, onCheck, onSave }: Props) {
  const isBank = value.payoutPreferred === "BANK";
  const wallet = value.payoutPreferred === "MOBILE_MONEY" ? canonicalPayoutProvider(value.mobileMoneyProvider) : "";
  const digits = tanzaniaWalletSubscriberDigits(value.mobileMoneyNumber);
  const chosen = isBank ? Boolean(value.bankName) : Boolean(wallet);

  // Numbers can be moved between networks, so this only suggests and never blocks.
  const prefix = digits.slice(0, 2);
  const network = Object.entries(TZ_MOBILE_PREFIXES).find(([, list]) => (list as readonly string[]).includes(prefix))?.[0];
  const likely = payoutProviders.find((item) => item.value === network);
  const doubt = !isBank && wallet !== "azampesa" && digits.length >= 3 && network !== wallet;

  const kind = (bank: boolean) => {
    if (bank === isBank) return;
    onChange(bank
      ? { payoutPreferred: "BANK", mobileMoneyProvider: "", mobileMoneyNumber: "", mobileMoneyAccountName: "" }
      : { payoutPreferred: "MOBILE_MONEY", bankName: "", bankAccountName: "", bankAccountNumber: "", bankBranch: "" });
  };
  const pick = (provider: string) => onChange({ payoutPreferred: "MOBILE_MONEY", mobileMoneyProvider: provider });

  return (
    <form
      className={css.steps}
      onSubmit={(event) => {
        event.preventDefault();
        // Enter only checks. Saving always takes a press on its own button.
        if (ready && !same && !busy && !holder) onCheck();
      }}
    >
      <fieldset disabled={busy} data-done={chosen || undefined}>
        <legend><i aria-hidden>{chosen ? <Check /> : <Smartphone />}</i>Where</legend>
        <div className={css.kind}>
          <label data-on={!isBank || undefined}>
            <input type="radio" name="payout-kind" checked={!isBank} onChange={() => kind(false)} /><Smartphone aria-hidden />Mobile money
          </label>
          <label data-on={isBank || undefined}>
            <input type="radio" name="payout-kind" checked={isBank} onChange={() => kind(true)} /><Landmark aria-hidden />Bank account
          </label>
        </div>
        {isBank ? <BankChoice value={value} onChange={onChange} /> : (
          <div className={css.choices} role="radiogroup" aria-label="Mobile money company">
            {payoutProviders.map((item) => (
              <label key={item.value} data-on={wallet === item.value || undefined}>
                <input type="radio" name="payout-to" checked={wallet === item.value} onChange={() => pick(item.value)} />
                <span aria-hidden><PayoutLogo provider={item.value} /></span>
                {item.label}
              </label>
            ))}
          </div>
        )}
      </fieldset>

      <fieldset disabled={busy || !chosen} data-done={ready || undefined}>
        <legend><i aria-hidden>{ready ? <Check /> : <Hash />}</i>{isBank ? "Account number" : "Your number"}</legend>
        {isBank ? (
          <div className={css.bank}>
            <input
              data-field-focus
              aria-label="Bank account number"
              placeholder="Account number"
              autoComplete="off"
              spellCheck={false}
              value={value.bankAccountNumber || ""}
              onChange={(event) => onChange({ bankAccountNumber: event.target.value.replace(/[^A-Za-z0-9]/g, "").slice(0, 40) })}
            />
            <input
              data-field-focus
              aria-label="Branch, if you know it"
              placeholder="Branch, if you know it"
              autoComplete="off"
              maxLength={100}
              value={value.bankBranch || ""}
              onChange={(event) => onChange({ bankBranch: event.target.value })}
            />
          </div>
        ) : (
          <>
            <div className={css.phone}>
              <span aria-hidden>+255</span>
              <input
                type="tel"
                inputMode="numeric"
                data-field-focus
                aria-label="Mobile money number after 255"
                aria-describedby="payout-number-help"
                placeholder="7XX XXX XXX"
                autoComplete="tel-national"
                value={digits}
                onChange={(event) => onChange({ mobileMoneyNumber: toTanzaniaWalletNumber(event.target.value) })}
              />
            </div>
            <p id="payout-number-help" className={css.help} data-doubt={doubt || undefined} aria-live="polite">
              {!doubt ? "The number registered in your own name."
                : likely ? <>This looks like {likely.label}. <button type="button" onClick={() => pick(likely.value)}>Use {likely.label}</button></>
                : `We do not know the network 0${prefix}. Please check the number.`}
            </p>
          </>
        )}
      </fieldset>

      <fieldset data-done={holder ? true : undefined}>
        <legend><i aria-hidden>{holder ? <Check /> : <UserCheck />}</i>Name on it</legend>
        {holder ? (
          <div className={css.holder} role="status">
            <b><BadgeCheck aria-hidden />{holder}</b>
            <p>Is this you? Then save it.</p>
          </div>
        ) : (
          <p className={css.help}>{same ? "This is the account you already use." : "AzamPay tells us the name on the account. You check it before saving."}</p>
        )}
        {error && <p className={css.help} data-doubt role="alert">{error}</p>}
        {holder ? (
          <button key="save" type="button" className={look.go} onClick={onSave} disabled={busy}>{busy && <Loader2 className={css.turn} aria-hidden />}{busy ? "Saving" : "Save this account"}</button>
        ) : (
          <button key="check" type="submit" className={look.go} disabled={busy || !ready || same}>{busy && <Loader2 className={css.turn} aria-hidden />}{busy ? "Checking" : "Check the name"}</button>
        )}
      </fieldset>
    </form>
  );
}

function BankChoice({ value, onChange }: Pick<Props, "value" | "onChange">) {
  const [banks, setBanks] = useState<string[] | null>(null);
  const [failed, setFailed] = useState(false);
  const load = useCallback(() => {
    setFailed(false);
    apiClient.get<{ banks: string[] }>("/api/account/payouts/banks")
      .then(({ data }) => setBanks(data.banks ?? []))
      .catch(() => setFailed(true));
  }, []);
  useEffect(load, [load]);

  return (
    <div className={css.bank}>
      <select data-field-focus aria-label="Bank" value={value.bankName || ""} onChange={(event) => onChange({ bankName: event.target.value })}>
        <option value="" disabled>{banks ? "Choose your bank" : failed ? "Banks did not load" : "Loading banks"}</option>
        {/* A saved bank stays readable even when the list did not load. */}
        {value.bankName && !banks?.includes(value.bankName) && <option value={value.bankName}>{value.bankName}</option>}
        {banks?.map((bank) => <option key={bank} value={bank}>{bank}</option>)}
      </select>
      {failed && <p className={css.help} data-doubt>The bank list did not load. <button type="button" onClick={load}>Try again</button></p>}
      {banks?.length === 0 && <p className={css.help} data-doubt>No banks are open for payouts right now.</p>}
    </div>
  );
}
