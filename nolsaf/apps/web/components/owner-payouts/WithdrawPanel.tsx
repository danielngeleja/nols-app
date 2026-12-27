"use client";

import { useEffect, useState } from "react";
import { Fingerprint, Loader2, LockKeyhole, ShieldCheck } from "lucide-react";
import apiClient from "@/lib/apiClient";
import { passkeyErrorMessage, signWithPasskey } from "@/lib/passkeyConfirm";
import { formatEat, formatTzs } from "./shared";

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
  if (res.total <= 0) return `Your withdrawal request was received. The ready amount is being applied to an earlier refund.${recoveredNote}`;
  return `Your withdrawal request for ${formatTzs(res.total)} to ${res.destination} was received. ${res.queuedCount} payout(s) are being prepared. Delivery is not yet confirmed.${recoveredNote}`;
}

export default function WithdrawPanel({
  readyTotal,
  readyCount,
  recoveryDue,
  dailyLimit,
  dailyRemaining,
  dailyResetAt,
  destination,
  onDone,
}: {
  readyTotal: number;
  readyCount: number;
  recoveryDue: number;
  dailyLimit: number;
  dailyRemaining: number;
  dailyResetAt: string | null;
  /** "M-Pesa ***846", named on the button so the owner sees where money goes. */
  destination?: string | null;
  onDone: () => void;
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

  const maxToday = Math.max(0, Math.floor(Math.min(dailyRemaining, readyTotal - recoveryDue)));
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
      const res = await apiClient.post<Challenge>("/api/owner/payouts/withdraw/challenge", { amount: chosenAmount });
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
      setDone(confirmationText(res.data));
      onDone();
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
  // One quiet line under the button: what limits this withdrawal, if anything.
  const limitLine =
    maxToday > 0
      ? `${formatTzs(dailyRemaining)} left today`
      : recoveryDue >= readyTotal && readyTotal > 0
        ? "Held against an earlier refund"
        : `Daily limit reached${dailyResetAt ? ` · resets ${formatEat(dailyResetAt)}` : ""}`;

  return (
    <div className="space-y-3">
      {!challenge && (
        <div>
          <label htmlFor="withdrawal-amount" className="sr-only">Amount to withdraw (TZS)</label>
          <div className={`flex items-baseline gap-3 border-0 border-b border-solid pb-1.5 transition-colors ${nothingReady || maxToday <= 0 ? "border-slate-200" : "border-slate-300 focus-within:border-[#02665e]"}`}>
            <input
              id="withdrawal-amount"
              type="text"
              inputMode="numeric"
              autoComplete="off"
              placeholder="0"
              value={amount ? Number(amount).toLocaleString("en-US") : ""}
              onChange={(event) => setAmount(event.target.value.replace(/\D/g, "").slice(0, 12))}
              disabled={busy || nothingReady || maxToday <= 0}
              aria-describedby="withdrawal-amount-hint"
              className="min-w-0 flex-1 border-0 bg-transparent p-0 text-2xl font-semibold tabular-nums text-slate-900 outline-none placeholder:text-slate-300 disabled:text-slate-300"
            />
            {!nothingReady && maxToday > 0 && (
              <button type="button" onClick={() => setAmount(String(maxToday))} disabled={busy}
                className="cursor-pointer border-0 bg-transparent p-0 text-xs font-semibold text-[#02665e] hover:underline disabled:opacity-50">
                Max
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={requestCode}
            disabled={busy || nothingReady || !validAmount}
            className="mt-3 inline-flex h-11 w-full cursor-pointer items-center justify-center gap-2 rounded-md border-0 bg-[#02665e] px-4 text-sm font-semibold text-white transition-colors hover:bg-[#014d47] disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-400"
          >
            {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <LockKeyhole className="h-4 w-4" aria-hidden />}
            {busy ? "Preparing..." : nothingReady ? "Nothing to withdraw yet" : destination ? `Withdraw to ${destination}` : "Withdraw"}
          </button>
          <p id="withdrawal-amount-hint" className="m-0 mt-2 text-center text-[11px] text-slate-400">
            {nothingReady ? `Daily limit ${formatTzs(dailyLimit)}` : limitLine}
          </p>
        </div>
      )}

      {challenge && (
        <div className="rounded-md border border-solid border-slate-200 bg-slate-50/70 p-4">
          <div className="flex items-start gap-3">
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-[#02665e]/10 text-[#02665e]">
              {byPasskey ? <Fingerprint className="h-5 w-5" aria-hidden /> : <ShieldCheck className="h-5 w-5" aria-hidden />}
            </span>
            <div className="min-w-0 text-sm text-slate-700">
              <p className="m-0">
                Withdraw <strong className="text-slate-900">{formatTzs(challenge.total)}</strong> from {challenge.count} {challenge.count === 1 ? "stay" : "stays"} to{" "}
                <strong className="text-slate-900">{challenge.destination}</strong>
                {Number(challenge.recoveryDeduction ?? 0) > 0 && (
                  <> ({formatTzs(challenge.grossTotal)} ready, less {formatTzs(challenge.recoveryDeduction)} for an earlier refund)</>
                )}
                .
              </p>
              {byPasskey ? (
                <p id="withdrawal-code-hint" className="m-0 mt-1 text-xs text-slate-500">
                  Confirm with your passkey: your fingerprint, face or device PIN. It approves only this amount to this account,
                  and works until {formatEat(challenge.expiresAt)}. No code is sent.
                </p>
              ) : (
                <p id="withdrawal-code-hint" className="m-0 mt-1 text-xs text-slate-500">
                  Code sent by {challenge.channel === "SMS" ? "SMS" : "email"} to {challenge.sentTo}. It expires at {formatEat(challenge.expiresAt)}.
                  Never share it. NoLSAF staff will never ask for it.
                </p>
              )}
            </div>
          </div>
          {!byPasskey && <div className="mt-4">
            <label htmlFor="withdrawal-code" className="mb-2 block text-xs font-semibold text-slate-700">Enter the 6-digit code</label>
            <div className="relative w-full max-w-[18rem]">
              <div className="grid grid-cols-6 gap-1.5" aria-hidden>
                {Array.from({ length: 6 }, (_, index) => {
                  const digit = code[index];
                  const isCurrent = codeFocused && code.length < 6 && index === code.length;
                  return (
                    <span key={index} className={`grid h-11 min-w-0 place-items-center rounded-lg border border-solid bg-white font-mono text-lg font-bold tabular-nums transition-colors ${digit ? "border-[#02665e]/40 text-[#02665e]" : isCurrent ? "border-[#02665e] ring-2 ring-[#02665e]/15 text-slate-400" : "border-slate-300 text-slate-300"}`}>
                      {digit || "·"}
                    </span>
                  );
                })}
              </div>
              <input
                id="withdrawal-code"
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
                className="absolute inset-0 h-full w-full cursor-text border-0 bg-transparent p-0 text-transparent caret-transparent outline-none selection:bg-transparent"
              />
            </div>
          </div>}
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={confirm}
              disabled={busy || (!byPasskey && code.length !== 6)}
              className="inline-flex h-11 items-center gap-2 rounded-md border-0 bg-[#02665e] px-5 text-sm font-semibold text-white hover:bg-[#014d47] disabled:opacity-60"
            >
              {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : byPasskey ? <Fingerprint className="h-4 w-4" aria-hidden /> : null}
              {byPasskey ? "Confirm with passkey" : "Confirm withdrawal"}
            </button>
            {!byPasskey && (
              <button
                type="button"
                onClick={requestCode}
                disabled={busy || Date.now() - sentAt < RESEND_AFTER_MS}
                className="inline-flex h-11 items-center rounded-md border border-solid border-slate-300 bg-white px-4 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                Resend code
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setChallenge(null);
                setCode("");
                setError(null);
              }}
              className="inline-flex h-11 items-center rounded-md border-0 bg-transparent px-2 text-sm font-medium text-slate-500 hover:text-slate-800"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {done && (
        <p className="m-0 rounded-md border border-solid border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800" role="status">
          {done}
        </p>
      )}
      {error && (
        <p className="m-0 text-sm text-rose-700" role="alert">
          {error}{supportLocked && <> <a href="/owner/support" className="font-semibold underline">Contact NoLSAF support</a>.</>}
        </p>
      )}
    </div>
  );
}
