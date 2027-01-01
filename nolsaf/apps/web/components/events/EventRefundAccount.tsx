"use client";

import { useEffect, useState } from "react";
import apiClient from "@/lib/apiClient";
import SecurePayoutPreferenceCard, { type PayoutPreferenceValue } from "@/components/SecurePayoutPreferenceCard";
import s from "./event-workspace.module.css";

/** Reuses NoLSAF's verified, one-time-confirmation payout destination flow.
 * Saving a destination never approves a refund or initiates a transfer. */
export default function EventRefundAccount({ open }: { open?: boolean }) {
  const [value, setValue] = useState<PayoutPreferenceValue>({}),
    [loading, setLoading] = useState(true),
    [busy, setBusy] = useState(false),
    [error, setError] = useState<string | null>(null),
    [success, setSuccess] = useState<string | null>(null);
  const [preview, setPreview] = useState<{
    challengeToken: string;
    destination: {
      accountName: string;
    };
  } | null>(null);
  useEffect(() => {
    let active = true;
    void apiClient.get("/api/account/me").then(r => {
      const user = r.data?.data ?? r.data;
      if (active) setValue({
        ...user?.payout,
        ...Object.fromEntries(["payoutPreferred", "bankName", "bankAccountName", "bankAccountNumber", "bankBranch", "mobileMoneyProvider", "mobileMoneyNumber"].filter(k => user?.[k] != null).map(k => [k, user[k]]))
      });
    }).catch(() => {
      if (active) setError("Your refund destination could not be loaded.");
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => {
      active = false;
    };
  }, []);
  const verify = async () => {
    setBusy(true);
    setError(null);
    setSuccess(null);
    setPreview(null);
    try {
      const body = value.payoutPreferred?.trim().toUpperCase() === "BANK" ? {
        payoutPreferred: "BANK",
        bankName: value.bankName,
        bankAccountNumber: value.bankAccountNumber,
        bankBranch: value.bankBranch || ""
      } : {
        payoutPreferred: "MOBILE_MONEY",
        mobileMoneyProvider: value.mobileMoneyProvider,
        mobileMoneyNumber: value.mobileMoneyNumber
      };
      const r = await apiClient.post("/api/account/payouts/verify", body),
        verification = r.data?.data;
      if (!verification?.challengeToken || !verification?.destination?.accountName) throw new Error("The provider did not verify the destination.");
      setPreview(verification);
    } catch (e: any) {
      setError(e?.response?.data?.error || e?.message || "Could not verify the refund destination.");
    } finally {
      setBusy(false);
    }
  };
  const confirm = async () => {
    if (!preview) return;
    setBusy(true);
    setError(null);
    try {
      await apiClient.put("/api/account/payouts", {
        challengeToken: preview.challengeToken
      });
      setValue(current => ({
        ...current,
        ...(current.payoutPreferred?.trim().toUpperCase() === "BANK"
          ? { bankAccountName: preview.destination.accountName }
          : { mobileMoneyAccountName: preview.destination.accountName }),
      }));
      setPreview(null);
      setSuccess("Refund destination verified and saved. Refunds are sent after review and security checks.");
    } catch (e: any) {
      if (e?.response?.data?.code === "PAYOUT_VERIFICATION_EXPIRED") setPreview(null);
      setError(e?.response?.data?.error || "Could not save the verified destination. Verify it again if the confirmation expired.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <details className={s.claimForm} open={open}>
      <summary>Where refunds are sent</summary>
      <p className={s.help}>NoLSAF uses your verified account for refundable deposit balances and approved cancellation refunds. Changes to this account are subject to a security waiting period.</p>
      {loading ? <p className={s.help}>Loading your account…</p> : (
        <SecurePayoutPreferenceCard
          purpose="refund"
          value={value}
          onChange={patch => {
            setValue(current => ({ ...current, ...patch }));
            setPreview(null);
            setError(null);
            setSuccess(null);
          }}
          verifiedAccountName={preview?.destination.accountName}
          onSave={preview ? confirm : verify}
          disabled={busy}
          saving={busy}
          saveError={error}
          saveSuccess={success}
        />
      )}
    </details>
  );
}
