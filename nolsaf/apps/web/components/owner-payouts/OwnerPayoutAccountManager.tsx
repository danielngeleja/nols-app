"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { BadgeCheck, CalendarClock, Clock3, History, KeyRound, PenLine, UserCheck, Wallet } from "lucide-react";
import apiClient from "@/lib/apiClient";
import { PayoutLogo, canVerifyPayoutDestination } from "@/components/SecurePayoutPreferenceCard";
import PageProblem from "@/components/ui/PageProblem";
import AccountForm from "./AccountForm";
import { Wait } from "./parts";
import { PROVIDER_NAMES, formatEat, useNow } from "./shared";
import look from "./owner-payouts.module.css";
import css from "./payout-account.module.css";
import event from "./balances.module.css";
import { dayWords } from "@/lib/programmes";

/**
 * The owner's payout account, moved here from Profile so it sits with the
 * money. Same verification as before: the provider confirms the account holder
 * name (POST /api/account/payouts/verify), the owner confirms, and only then is
 * it saved (PUT /api/account/payouts).
 */

type Verification = {
  challengeToken: string;
  destination: { accountName: string };
};

type PayoutAccountRow = {
  id: number;
  type: string;
  provider: string;
  accountNumber: string;
  accountName: string;
  isVerified: boolean;
  isActive: boolean;
  isDefault: boolean;
  verifiedAt: string | null;
  lastVerifiedAt?: string | null;
  destinationChangedAt: string | null;
  createdAt: string;
};

const PAYOUT_KEYS = ["payoutPreferred", "bankName", "bankAccountName", "bankAccountNumber", "bankBranch", "mobileMoneyProvider", "mobileMoneyNumber"] as const;

function clean(value: unknown): string {
  return String(value ?? "").trim();
}

function maskedWallet(value: string): string {
  const lastFour = value.slice(-4);
  return lastFour ? `•••• ${lastFour}` : "Number unavailable";
}

export default function OwnerPayoutAccountManager() {
  const [saved, setSaved] = useState<Record<string, any>>({});
  const [form, setForm] = useState<Record<string, any>>({});
  const [accounts, setAccounts] = useState<PayoutAccountRow[]>([]);
  /** Accounts used only for a place that hosts a sponsored event, until its last day. */
  const [events, setEvents] = useState<Array<{ id: number; places: Array<{ title: string; event: string; until: string }> }>>([]);
  const [loaded, setLoaded] = useState(false);
  const [changing, setChanging] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [preview, setPreview] = useState<Verification | null>(null);
  const [securityWaitingHours, setSecurityWaitingHours] = useState(72);
  // From the API: when the active account can receive payouts (null = now). Undefined on an older API.
  const [activeUsableFrom, setActiveUsableFrom] = useState<string | null | undefined>(undefined);
  const [showAllHistory, setShowAllHistory] = useState(false);
  const now = useNow();

  const load = useCallback(async () => {
    try {
      const [me, rows] = await Promise.all([
        apiClient.get("/api/account/me"),
        apiClient.get<{ accounts: PayoutAccountRow[]; securityWaitingHours?: number }>("/api/owner/payouts/accounts"),
      ]);
      const user = (me as any)?.data?.data ?? (me as any)?.data ?? {};
      const payout = user?.payout && typeof user.payout === "object" ? user.payout : {};
      const values: Record<string, any> = {};
      for (const key of PAYOUT_KEYS) values[key] = clean(user[key] || payout[key]) || null;
      values.mobileMoneyAccountName = clean(payout.mobileMoneyAccountName) || null;
      setSaved(values);
      const list: PayoutAccountRow[] = (rows as any)?.data?.accounts ?? [];
      setForm(list.some((a) => a.isActive && a.isVerified) ? values : { ...values, bankAccountNumber: "", mobileMoneyNumber: "" });
      setAccounts(list);
      setEvents((rows as any)?.data?.events ?? []);
      const waitingHours = Number((rows as any)?.data?.securityWaitingHours);
      if (Number.isFinite(waitingHours) && waitingHours >= 24 && waitingHours <= 336) setSecurityWaitingHours(waitingHours);
      const usable = (rows as any)?.data?.activeUsableFrom;
      setActiveUsableFrom(usable === undefined ? undefined : typeof usable === "string" ? usable : null);
      setLoaded(true);
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const preferred = clean(form.payoutPreferred).toUpperCase();
  const detailsOk = canVerifyPayoutDestination(form);
  const changed = PAYOUT_KEYS.some((key) => clean(form[key]) !== clean(saved[key]));

  const active = useMemo(() => {
    const usable = accounts.filter((a) => a.isActive && a.isVerified);
    return usable.find((a) => a.isDefault) ?? usable[0];
  }, [accounts]);
  const history = useMemo(() => accounts
    .filter((account) => !account.isActive && account.isVerified && !events.some((e) => e.id === account.id))
    .sort((a, b) => new Date(b.destinationChangedAt ?? b.createdAt).getTime() - new Date(a.destinationChangedAt ?? a.createdAt).getTime()),
  [accounts, events]);
  const changedAt = active ? new Date(active.destinationChangedAt ?? active.createdAt) : null;
  const usableFrom = activeUsableFrom !== undefined
    ? activeUsableFrom ? new Date(activeUsableFrom) : null
    : changedAt ? new Date(changedAt.getTime() + securityWaitingHours * 60 * 60 * 1000) : null;
  const inWaitingPeriod = Boolean(usableFrom && usableFrom.getTime() > now);

  const verify = async () => {
    setError(null);
    setSuccess(null);
    setPreview(null);
    if (!detailsOk) {
      setError("Complete your payout account details.");
      return;
    }
    if (active && !changed) {
      setSuccess("This payout account is already saved.");
      return;
    }
    setBusy(true);
    try {
      const draft: Record<string, string> = preferred === "BANK" ? {
        payoutPreferred: "BANK", bankName: clean(form.bankName), bankAccountNumber: clean(form.bankAccountNumber),
        bankBranch: clean(form.bankBranch),
      } : {
        payoutPreferred: "MOBILE_MONEY",
        mobileMoneyProvider: clean(form.mobileMoneyProvider),
        mobileMoneyNumber: clean(form.mobileMoneyNumber),
      };
      const response = await apiClient.post("/api/account/payouts/verify", draft);
      const verification = (response as any)?.data?.data;
      if (!verification?.challengeToken || !verification?.destination?.accountName) {
        throw new Error("The provider did not confirm an account holder name.");
      }
      setPreview(verification);
    } catch (err: any) {
      const data = err?.response?.data;
      setError(
        data?.code === "PAYOUT_PROVIDER_NOT_CONFIGURED"
          ? "Payout verification is not available right now. Your current payout account is unchanged."
          : String(data?.error || data?.message || err?.message || "The account could not be verified. Your current payout account is unchanged.")
      );
    } finally {
      setBusy(false);
    }
  };

  const confirm = async () => {
    if (!preview) return;
    setBusy(true);
    setError(null);
    try {
      await apiClient.put("/api/account/payouts", { challengeToken: preview.challengeToken });
      const savedDestination = {
        ...form,
        ...(preferred === "BANK"
          ? { bankAccountName: preview.destination.accountName }
          : { mobileMoneyAccountName: preview.destination.accountName }),
      };
      setSaved(savedDestination);
      setForm(savedDestination);
      setPreview(null);
      setChanging(false);
      setSuccess("Saved. The provider confirmed the name on this account.");
      await load();
    } catch (err: any) {
      const data = err?.response?.data;
      if (data?.code === "PAYOUT_VERIFICATION_EXPIRED") {
        setPreview(null);
        setError("This confirmation expired or was already used. Verify the account again.");
      } else {
        setError(String(data?.error || data?.message || "The account could not be saved. Your current payout account is unchanged."));
      }
    } finally {
      setBusy(false);
    }
  };

  // Without this, a failed read would look like "no account" and an empty form.
  if (!loaded) return failed
    ? <PageProblem what="page" title="Your payout account did not open" kind="offline" onRetry={load} />
    : <Wait />;

  const name = (account: PayoutAccountRow) => PROVIDER_NAMES[account.provider.toLowerCase()] ?? account.provider;
  const openForm = () => {
    setError(null);
    setSuccess(null);
    setPreview(null);
    // The saved number is never put back into a box that can be edited.
    setForm({ ...saved, bankAccountNumber: "", mobileMoneyNumber: "" });
    setChanging(true);
  };
  const keep = () => {
    setError(null);
    setPreview(null);
    setForm(saved);
    setChanging(false);
  };
  const showForm = changing || !active;

  return (
    <>
      {active ? (
        <section className={css.lead} data-form={showForm || undefined}>
          <div className={css.pass}>
            <div>
              <span className={css.logo}><PayoutLogo provider={active.type === "BANK" ? "" : active.provider} /></span>
              <p data-wait={inWaitingPeriod || undefined}>{inWaitingPeriod ? "Waiting" : "In use"}</p>
            </div>
            <h2><span>You are paid to {name(active)}</span>{maskedWallet(active.accountNumber)}</h2>
            <p><b>{active.accountName}</b><span><BadgeCheck aria-hidden /> Name confirmed {formatEat(active.lastVerifiedAt ?? active.verifiedAt ?? active.createdAt, false)}</span></p>
          </div>
          {!showForm && (
            <ol className={css.road} aria-label="How each payout reaches this account safely">
              <li>
                <i aria-hidden><KeyRound /></i>
                <b>You confirm</b>
                <span>With your passkey or a one-time code</span>
              </li>
              <li>
                <i aria-hidden><UserCheck /></i>
                <b>Name checked again</b>
                <span>It must still match the name you confirmed</span>
              </li>
              <li data-wait={inWaitingPeriod || undefined}>
                <i aria-hidden><Clock3 /></i>
                <b>{inWaitingPeriod ? `Opens ${formatEat(usableFrom)}` : "No wait now"}</b>
                <span>{inWaitingPeriod ? "Because this account was changed" : "Starts if you change the account, phone or email"}</span>
              </li>
            </ol>
          )}
          <div className={css.acts}>
            {showForm
              ? <button type="button" className={look.ghost} onClick={keep} disabled={busy}>Keep this account</button>
              : <>
                <button type="button" className={look.ghost} onClick={openForm}><PenLine aria-hidden /> Change account</button>
                <Link href="/owner/payouts#withdraw" className={look.go}><Wallet aria-hidden /> Withdraw</Link>
              </>}
          </div>
        </section>
      ) : (
        <section className={css.ask}>
          <h2>Where should we pay you?</h2>
          <p>Choose your mobile money or bank. We check the name on it before saving.</p>
        </section>
      )}

      {success && <p className={css.saved} role="status">{success}</p>}

      {showForm && (
        <section className={css.form}>
          {active && (
            <p className={css.note}>
              Nothing changes until you save. A new account then waits {securityWaitingHours} hours before its first payout, to protect your money.
            </p>
          )}
          <AccountForm
            value={form}
            busy={busy}
            ready={detailsOk}
            same={Boolean(active) && detailsOk && !changed}
            error={error}
            holder={preview?.destination.accountName}
            onCheck={verify}
            onSave={confirm}
            onChange={(patch) => {
              setError(null);
              setPreview(null);
              setForm((current) => ({ ...current, ...patch }));
            }}
          />
        </section>
      )}

      {events.length > 0 && (
        <section className={event.also}>
          <h3>Only for an event</h3>
          <ul>{events.map((e) => { const account = accounts.find((a) => a.id === e.id); return account ? <li key={e.id}><i aria-hidden><CalendarClock /></i><p><b>{name(account)} {maskedWallet(account.accountNumber)}</b>{e.places.map((p) => <span key={p.title}>{p.title} is paid here until {dayWords(p.until)}, for {p.event}. It ends by itself.</span>)}</p></li> : null; })}</ul>
        </section>
      )}

      {history.length > 0 && (
        <section className={css.before}>
          <h3><History aria-hidden /> Used before</h3>
          <ul>
            {history.slice(0, showAllHistory ? undefined : 3).map((account) => (
              <li key={account.id}><b>{name(account)} {maskedWallet(account.accountNumber)}</b> since {formatEat(account.destinationChangedAt ?? account.createdAt, false)}</li>
            ))}
          </ul>
          {history.length > 3 && (
            <button type="button" onClick={() => setShowAllHistory((current) => !current)}>{showAllHistory ? "Show fewer" : `Show all ${history.length}`}</button>
          )}
        </section>
      )}
    </>
  );
}
