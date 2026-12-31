"use client";

import { useEffect, useState } from "react";
import { walletOfNumber, type Channel, type PaymentMethod } from "./methods";

type Gates = Record<string, { isEnabled: boolean; reason: string | null }>;

/** What a guest fills in to pay, and which ways to pay NoLSAF has open. `cardOnly` is for a price in another currency. */
export function usePayFields(cardOnly = false) {
  // Admin-controlled availability. A way that is not listed is open, matching the API's opt-out gate.
  const [gates, setGates] = useState<Gates | null>(null), [gatesFailed, setGatesFailed] = useState(false);
  const [channel, setChannel] = useState<Channel>("MNO");
  const [wallet, setWallet] = useState<PaymentMethod | null>(null), [phone, setPhone] = useState("");
  /** The wallet was picked by the guest, so typing a number does not change it. */
  const [byHand, setByHand] = useState(false);
  /** The guest confirmed the number moved to the chosen wallet's network. */
  const [moved, setMoved] = useState(false);
  const [bankCode, setBankCode] = useState(""), [bank, setBank] = useState({ account: "", phone: "", otp: "" });

  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        const res = await fetch("/api/public/service-availability/payment-methods", { cache: "no-store" });
        if (!res.ok) throw new Error("payment_gate_unavailable");
        const list = await res.json();
        if (!Array.isArray(list)) throw new Error("invalid_payment_gate_response");
        if (mounted) setGates(Object.fromEntries(list.map((pm) => [pm.provider, { isEnabled: !!pm.isEnabled, reason: pm.reason ?? null }])));
      } catch { if (mounted) setGatesFailed(true); }
    })();
    return () => { mounted = false; };
  }, []);

  const isOpen = (provider: string) => gates !== null && (gates[provider]?.isEnabled ?? true);
  useEffect(() => {
    if (cardOnly) return setChannel("CARD");
    if (!gates) return;
    const shut = (provider: string) => gates[provider]?.isEnabled === false;
    if (wallet && shut(wallet.id)) setWallet(null);
    if (bankCode && shut(`BANK_${bankCode}`)) setBankCode("");
    if (channel === "CARD" && shut("CARD")) setChannel("MNO");
  }, [gates, channel, bankCode, wallet, cardOnly]);

  const pickWallet = (next: PaymentMethod, hand = true) => { setWallet(next); setByHand(hand); setMoved(false); };
  return {
    cardOnly, isOpen, gatesFailed, checking: gates === null && !gatesFailed,
    whyShut: (provider: string) => gates?.[provider]?.reason || (gatesFailed ? "Availability could not be verified. Refresh and try again." : "Checking availability"),
    channel, setChannel, wallet, pickWallet, phone, moved, setMoved, bankCode, setBankCode, bank,
    changeBank: (change: Partial<typeof bank>) => setBank((now) => ({ ...now, ...change })),
    typePhone: (next: string) => {
      setPhone(next); setMoved(false);
      const owner = walletOfNumber(next);
      if (owner && isOpen(owner.id) && (!wallet || !byHand)) pickWallet(owner, false);
    },
  };
}
export type PayFields = ReturnType<typeof usePayFields>;
