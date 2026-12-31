"use client";

import { useEffect, useState } from "react";
import { Fingerprint, Home, Loader2, LockKeyhole, Wallet } from "lucide-react";
import apiClient from "@/lib/apiClient";
import { passkeyErrorMessage, signWithPasskey } from "@/lib/passkeyConfirm";
import { formatEat, formatTzs, readableDestination, type OwnerWithdrawal } from "./shared";
import css from "./owner-payouts.module.css";

/**
 * Withdraw with a passkey or a one-time code (Property Owner Disbursement
 * Policy 5.1.3). An owner with a passkey confirms on their own device, and no
 * code is sent; everyone else gets a code by SMS or email. Either way the
 * confirmation is requested only when the owner taps Withdraw and is bound to
 * this exact amount and payout account.
 */

type Challenge = {
  challengeRef: string;
  /** PASSKEY: confirm on this device. CODE: a code was sent. */
  method?: "PASSKEY" | "CODE";
  publicKey?: unknown;
  channel: "SMS" | "EMAIL" | "PASSKEY";
  sentTo: string | null;
  expiresAt: string;
  total: number;
  grossTotal?: number;
  recoveryDeduction?: number;
  destination: string;
  count: number;
};

type ConfirmResult = {
  total: number;
  destination: string;
  queuedCount: number;
  recoveryDeduction?: number;
};

const RESEND_AFTER_MS = 60_000;
const ENDS_REQUEST = ["CHANGED", "EXPIRED", "ALREADY_USED", "TOO_MANY_ATTEMPTS", "OTP_LOCKED", "NOT_FOUND", "SENDING_PAUSED", "DAILY_LIMIT", "LIMIT_UNAVAILABLE"];

function apiError(err: any, fallback: string): string {
  return err?.response?.data?.error || fallback;
}

function confirmationText(res: ConfirmResult): string {
  const recovered = Number(res.recoveryDeduction ?? 0);
  const recoveredNote = recovered > 0 ? ` ${formatTzs(recovered)} is planned to settle an earlier refund.` : "";
  if (res.total <= 0) return `Received. The ready amount is being applied to an earlier refund.${recoveredNote}`;
  // The trip under the balance says the rest.
  return recoveredNote.trim();
}

export default function WithdrawPanel({
  readyTotal,
  readyCount,
  recoveryDue,
  dailyLimit,
  dailyRemaining,
  dailyResetAt,
  paused,
  destination,
  balance,
  allReady = readyTotal,
  onDone,
}: {
  readyTotal: number;
  readyCount: number;
  recoveryDue: number;
  dailyLimit: number;
  dailyRemaining: number;
  dailyResetAt: string | null;
  /** Why withdrawing is paused for everyone, if it is. */
  paused?: string | null;
  /** "M-Pesa ***846", named on the button so the owner sees where money goes. */
  destination?: string | null;
  /** Which account's money this is, when there are several. */
  balance?: string;
  /** Everything ready, over all accounts: an earlier refund is kept back from it once. */
  allReady?: number;
  /** With the withdrawal when one was just confirmed, so the page can follow it. */
  onDone: (confirmed?: OwnerWithdrawal) => void;
}) {
  const [challenge, setChallenge] = useState<Challenge | null>(null);
  const [sentAt, setSentAt] = useState(0);
  const [code, setCode] = useState("");
  const [codeFocused, setCodeFocused] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [supportLocked, setSupportLocked] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const [, setTick] = useState(0);
  const [amount, setAmount] = useState("");

  const maxToday = Math.max(0, Math.floor(Math.min(dailyRemaining, readyTotal, allReady - recoveryDue)));
  useEffect(() => {
    setAmount((previous) => previous === "" ? (maxToday > 0 ? String(maxToday) : "") :
      Number(previous) > maxToday ? (maxToday > 0 ? String(maxToday) : "") : previous);
  }, [maxToday]);
  const chosenAmount = Number(amount);
  const validAmount = Number.isSafeInteger(chosenAmount) && chosenAmount > 0 && chosenAmount <= maxToday;

  const requestCode = async () => {
    if (!validAmount) {
      setError(`Enter a whole TZS amount from 1 to ${formatTzs(maxToday)}.`);
      return;
    }
    setBusy(true);
    setError(null);
    setSupportLocked(false);
    setDone(null);
    try {
      const res = await apiClient.post<Challenge>("/api/owner/payouts/withdraw/challenge", { amount: chosenAmount, ...(balance ? { balance } : {}) });
      setChallenge(res.data);
      setSentAt(Date.now());
      setCode("");
      // Re-render once the resend wait is over.
      setTimeout(() => setTick((t) => t + 1), RESEND_AFTER_MS);
    } catch (err: any) {
      setError(apiError(err, "Your withdrawal code could not be sent. Try again."));
      setSupportLocked(err?.response?.data?.code === "OTP_LOCKED");
      onDone();
    } finally {
      setBusy(false);
    }
  };

  const byPasskey = challenge?.method === "PASSKEY";

  const confirm = async () => {
    if (!challenge) return;
    if (!byPasskey && !/^\d{6}$/.test(code)) {
      setError("Enter the 6-digit code.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      // The device signs a challenge bound to this amount and account.
      const proof = byPasskey ? { passkey: await signWithPasskey(challenge.publicKey) } : { code };
      const res = await apiClient.post<ConfirmResult>("/api/owner/payouts/withdraw/confirm", {
        challengeRef: challenge.challengeRef,
        ...proof,
      });
      setChallenge(null);
      setCode("");
      setDone(confirmationText(res.data) || null);
      onDone(res.data.total > 0 ? {
        reference: challenge.challengeRef, amount: res.data.total, currency: "TZS", destination: res.data.destination, state: "PREPARING",
        requestedAt: new Date().toISOString(), checkedAt: null, sendingAt: null, paidAt: null, returnedAt: null,
      } : undefined);
    } catch (err: any) {
      // Cancelling the passkey prompt is not a failed attempt; nothing reached the server.
      const browserError = passkeyErrorMessage(err);
      if (browserError) {
        setError(browserError);
        return;
      }
      const remaining = err?.response?.data?.attemptsRemaining;
      const base = apiError(err, byPasskey ? "Your passkey could not confirm this withdrawal. Try again." : "That code could not be confirmed. Try again.");
      setError(Number.isInteger(remaining) ? `${base} ${remaining} attempt${remaining === 1 ? "" : "s"} left before withdrawals are locked.` : base);
      setSupportLocked(err?.response?.data?.code === "OTP_LOCKED");
      if (ENDS_REQUEST.includes(err?.response?.data?.code)) {
        setChallenge(null);
        setCode("");
        onDone();
      }
    } finally {
      setBusy(false);
    }
  };

  const nothingReady = readyTotal <= 0 && readyCount === 0;
  const off = busy || nothingReady || maxToday <= 0;
  // One quiet line under the button: what limits this withdrawal, if anything.
  const limitLine = paused
    ? paused
    : nothingReady
      ? `You can withdraw up to ${formatTzs(dailyLimit)} a day`
      : maxToday > 0
        ? `${formatTzs(dailyRemaining)} left to withdraw today`
        : recoveryDue >= allReady && readyTotal > 0
          ? "Held against an earlier refund"
          : `Daily limit reached${dailyResetAt ? `. Opens again ${formatEat(dailyResetAt)}` : ""}`;

  return (
    <div className={css.take}>
      {!challenge && (
        <>
          <label htmlFor="withdrawal-amount" className="sr-only">Amount to withdraw (TZS)</label>
          <div className={css.sum} data-off={nothingReady || maxToday <= 0 || undefined}>
            <span aria-hidden>TZS</span>
            <input
              id="withdrawal-amount"
              data-field-focus
              type="text"
              inputMode="numeric"
              autoComplete="off"
              placeholder="0"
              value={amount ? Number(amount).toLocaleString("en-US") : ""}
              onChange={(event) => setAmount(event.target.value.replace(/\D/g, "").slice(0, 12))}
              disabled={off}
              aria-describedby="withdrawal-amount-hint"
            />
            {!nothingReady && maxToday > 0 && (
              <button type="button" onClick={() => setAmount(String(maxToday))} disabled={busy}>All</button>
            )}
          </div>
          <button type="button" onClick={requestCode} disabled={busy || nothingReady || !validAmount} className={css.go}>
            {busy ? <Loader2 className={css.spin} aria-hidden /> : <LockKeyhole aria-hidden />}
            {busy ? "Preparing" : nothingReady ? "Nothing to withdraw yet" : destination ? `Withdraw to ${destination}` : "Withdraw"}
          </button>
          <p id="withdrawal-amount-hint" className={css.hint}>{limitLine}</p>
        </>
      )}

      {challenge && (
        <div className={css.proof}>
          <div className={css.path} aria-hidden>
            <i><Home /></i><span>{formatTzs(challenge.total)}</span><i><Wallet /></i>
          </div>
          <p>
            From {challenge.count} {challenge.count === 1 ? "stay" : "stays"} to <strong>{readableDestination(challenge.destination)}</strong>
            {Number(challenge.recoveryDeduction ?? 0) > 0 && (
              <>. {formatTzs(challenge.grossTotal)} was ready, less {formatTzs(challenge.recoveryDeduction)} for an earlier refund</>
            )}
            .
          </p>
          <p id="withdrawal-code-hint" className={css.hint}>
            {byPasskey
              ? <>Confirm with your fingerprint, face or device PIN before {formatEat(challenge.expiresAt)}. It approves only this amount to this account.</>
              : <>Code sent by {challenge.channel === "SMS" ? "SMS" : "email"} to {challenge.sentTo}. It ends at {formatEat(challenge.expiresAt)}. Never share it. NoLSAF staff will never ask for it.</>}
          </p>
          {!byPasskey && (
            <div className={css.code}>
              <div aria-hidden>
                {Array.from({ length: 6 }, (_, index) => (
                  <span key={index} data-now={(codeFocused && index === code.length) || undefined}>{code[index]}</span>
                ))}
              </div>
              <input
                id="withdrawal-code"
                data-field-focus
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                value={code}
                onChange={(event) => setCode(event.target.value.replace(/\D/g, "").slice(0, 6))}
                onPaste={(event) => {
                  event.preventDefault();
                  setCode(event.clipboardData.getData("text").replace(/\D/g, "").slice(0, 6));
                }}
                onFocus={() => setCodeFocused(true)}
                onBlur={() => setCodeFocused(false)}
                aria-label="6-digit withdrawal code"
                aria-describedby="withdrawal-code-hint"
                autoFocus
              />
            </div>
          )}
          <div className={css.acts}>
            <button type="button" onClick={confirm} disabled={busy || (!byPasskey && code.length !== 6)} className={css.go}>
              {busy ? <Loader2 className={css.spin} aria-hidden /> : byPasskey ? <Fingerprint aria-hidden /> : null}
              {byPasskey ? "Confirm with passkey" : "Confirm"}
            </button>
            {!byPasskey && (
              <button type="button" onClick={requestCode} disabled={busy || Date.now() - sentAt < RESEND_AFTER_MS} className={css.ghost}>
                Send again
              </button>
            )}
            <button
              type="button"
              className={css.plain}
              onClick={() => {
                setChallenge(null);
                setCode("");
                setError(null);
              }}
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {done && <p className={css.good} role="status">{done}</p>}
      {error && (
        <p className={css.bad} role="alert">
          {error}{supportLocked && <> <a href="/owner/support">Contact NoLSAF support</a>.</>}
        </p>
      )}
    </div>
  );
}
