import { useCallback, useEffect, useState } from "react";

import type { MnoProvider } from "../../bookings";
import type { BankOtpCode } from "../../lib/bankOtp";
import { capTzPhoneInput, normalizeTzPhone } from "../../lib/phone";
import { fetchPaymentMethodAvailability, toAvailabilityMap } from "../../lib/serviceAvailability";
import { capTanzaniaMnoNationalInput, inspectTanzaniaMnoInput, withTanzaniaMnoCountryCode } from "../../payments";
import type { Channel } from "./ways";

const SHUT = "It is closed for now. Please choose another way.";

/** What the payer chose and typed, and which ways are open. Nothing is filled in for them: the number that pays may not be the one that booked. */
export function usePayFields() {
  const [channel, setChannel] = useState<Channel>("MNO");
  const [provider, setProvider] = useState<MnoProvider | null>(null);
  const [phone, typePhone] = useState("");
  const [bankCode, setBankCode] = useState<BankOtpCode | "">("");
  const [bankAccount, setBankAccount] = useState("");
  const [bankMobile, typeBankMobile] = useState("");
  const [bankOtp, setBankOtp] = useState("");
  // Switched on and off by the team. No answer leaves every way open; the server still refuses a closed one.
  const [gates, setGates] = useState<Map<string, { isEnabled: boolean; reason: string | null }>>(new Map());
  useEffect(() => {
    let alive = true;
    fetchPaymentMethodAvailability().then((rows) => { if (alive) setGates(toAvailabilityMap(rows)); }).catch(() => undefined);
    return () => { alive = false; };
  }, []);
  const isOpen = useCallback((key: string) => gates.get(key)?.isEnabled ?? true, [gates]);
  const whyShut = (key: string) => gates.get(key)?.reason?.trim() || SHUT;

  // A way closed after it was chosen is dropped, so the button never pays with it.
  useEffect(() => {
    if (provider && !isOpen(provider)) setProvider(null);
    if (bankCode && !isOpen(`BANK_${bankCode}`)) setBankCode("");
  }, [bankCode, isOpen, provider]);

  const number = inspectTanzaniaMnoInput(withTanzaniaMnoCountryCode(phone), provider);
  function setPhone(typed: string) {
    const next = capTanzaniaMnoNationalInput(typed);
    typePhone(next);
    // A full number says which wallet it is, so there is one thing less to choose.
    const owner = provider ? null : inspectTanzaniaMnoInput(withTanzaniaMnoCountryCode(next), null).detectedProvider;
    if (owner && isOpen(owner)) setProvider(owner);
  }
  const bankReady = Boolean(bankCode && bankAccount.trim() && normalizeTzPhone(bankMobile) && bankOtp.trim());
  const ready = channel === "BANK" ? bankReady && isOpen(`BANK_${bankCode}`) : channel === "CARD" ? isOpen("CARD") : Boolean(provider && number.canSubmit && isOpen(provider));
  return {
    channel, setChannel, provider, setProvider, phone, setPhone, number, bankCode, setBankCode, bankAccount, setBankAccount,
    bankMobile, setBankMobile: (typed: string) => typeBankMobile(capTzPhoneInput(typed)), bankOtp, setBankOtp, isOpen, whyShut, ready
  };
}
export type PayFields = ReturnType<typeof usePayFields>;
